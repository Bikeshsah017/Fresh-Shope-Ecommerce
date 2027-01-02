import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import axios from "axios";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { io, type Socket } from "socket.io-client";
import type { Account, Line } from "@fresh/contracts";
const staffApp = import.meta.env.VITE_APP_KIND === "staff";
export const authPath = staffApp ? "/auth/staff" : "/auth";
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api/v1",
  withCredentials: true,
  headers: {
    "X-Fresh-Request": "1",
    "X-Fresh-App": staffApp ? "staff" : "storefront",
  },
});
let portalLookup: Promise<string> | undefined;
export function storefrontOrigin() {
  if (import.meta.env.VITE_STOREFRONT_URL)
    return Promise.resolve(new URL(import.meta.env.VITE_STOREFRONT_URL).origin);
  return (portalLookup ??= api
    .get("/auth/portals")
    .then((r) => String(r.data.data.storefront))
    .catch((e) => {
      portalLookup = undefined;
      throw e;
    }));
}
async function sessionRequest(action: "refresh" | "logout") {
  if (!staffApp) return api.post(authPath + "/" + action);
  const store = new URL(await storefrontOrigin());
  // Local apps use two ports on one cookie host and each proxies the same API.
  const origin =
    store.hostname === location.hostname && store.protocol === location.protocol
      ? location.origin
      : store.origin;
  const base = new URL(import.meta.env.VITE_API_URL || "/api/v1", origin);
  return api.post(base.href.replace(/[/]$/, "") + authPath + "/" + action);
}
export function enterWorkspace(data: { workspace?: string; home?: string }) {
  if (!data.workspace) return false;
  const requested =
    new URLSearchParams(location.search).get("staffReturn") || "";
  const valid =
    /^[/](?:orders[/][a-f0-9]{24}|account|dashboard|admin)(?:[?#]|$)/.test(
      requested,
    );
  const route = valid ? requested : data.home || "/dashboard";
  location.assign(new URL(route.slice(1), data.workspace).href);
  return true;
}
let access = "";
let refreshing: Promise<any> | undefined;
api.interceptors.request.use((c) => {
  if (access) c.headers.Authorization = "Bearer " + access;
  return c;
});
export const refresh = () =>
  (refreshing ??= sessionRequest("refresh")
    .then((r) => {
      access = r.data.data.access;
      return r.data.data;
    })
    .catch((e) => {
      if (access && [401, 403].includes(e.response?.status)) {
        access = "";
        window.dispatchEvent(new Event("fresh-session-ended"));
      }
      throw e;
    })
    .finally(() => {
      refreshing = undefined;
    }));
api.interceptors.response.use(
  (r) => r,
  async (e) => {
    const c = e.config;
    if (
      e.response?.status === 401 &&
      access &&
      !c._retry &&
      !c.url.includes("/auth/")
    ) {
      c._retry = true;
      await refresh();
      return api(c);
    }
    throw e;
  },
);
export const get = async (path: string) => (await api.get(path)).data.data;
export function productImageUrl(image: string) {
  const prefix = "/api/v1/product-photos/";
  if (!image.startsWith(prefix)) return image;
  const apiBase = new URL(api.defaults.baseURL || "/api/v1", location.origin);
  return (
    apiBase.href.replace(/[/]$/, "") +
    "/product-photos/" +
    image.slice(prefix.length)
  );
}
export const err = (e: any) =>
  e.response?.data?.error || e.message || "Request failed.";
export const rs = (v: number, currency = "NPR") =>
  (currency === "NPR" ? "रु" : currency) +
  " " +
  (v / 100).toLocaleString("en-NP", { maximumFractionDigits: 2 });
type Cart = { lines: Line[]; saved: string[] };
const empty = (): Cart => ({ lines: [], saved: [] });
const productId = z.string().regex(/^[0-9a-f]{24}$/i);
const guestSchema = z.object({
  lines: z.array(z.object({product: productId, qty: z.number().int().min(1).max(99)}))
    .max(100).refine(rows => new Set(rows.map(row => row.product)).size === rows.length),
  saved: z.array(productId).max(500),
  key: z.string().uuid().catch(() => crypto.randomUUID()),
});
const guest = () => {
  try {
    const parsed = guestSchema.safeParse(JSON.parse(localStorage.getItem("fresh-guest") || "null"));
    if (parsed.success) return parsed.data;
  } catch {
    // A damaged local basket must not prevent sign-in.
  }
  return { ...empty(), key: crypto.randomUUID() };
};
type State = {
  user: Account | null;
  socket: Socket | null;
  ready: boolean;
  cart: Cart;
  savingBasket: boolean;
  update: (id: string, delta: number) => Promise<void>;
  save: (id: string) => Promise<void>;
  login: (v: any) => Promise<void>;
  saveProfile: (name: string) => Promise<void>;
  logout: () => Promise<void>;
  notify: (s: string) => void;
  message: string;
  sync: () => Promise<void>;
};
const Context = createContext<State>(null!);
export const useShop = () => useContext(Context);
export function Provider({ children }: { children: ReactNode }) {
  const cache = useQueryClient();
  const [pending, setPending] = useState(0);
  const [user, U] = useState<Account | null>(null),
    [ready, R] = useState(false),
    [cart, C] = useState<Cart>(staffApp ? empty : guest),
    [socket, S] = useState<Socket | null>(null),
    [message, M] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    current = useRef(cart),
    confirmed = useRef(cart),
    basketUnavailable = useRef(false),
    session = useRef(0),
    queue = useRef(Promise.resolve());
  function notify(s: string) {
    M(s);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => M(""), 3500);
  }
  function put(c: Cart) {
    current.current = c;
    C(c);
  }
  function clearSession() {
    session.current++;
    access = "";
    cache.clear();
    U(null);
    confirmed.current = empty();
    basketUnavailable.current = false;
    put(confirmed.current);
  }
  async function login(v: any) {
    const version = ++session.current;
    access = v.access;
    if (staffApp) {
      U(v.user);
      return;
    }
    const g = guest();
    let b: Cart | undefined;
    try {
      if (g.lines.length || g.saved.length) {
        b = (await api.post("/basket/merge", g)).data.data;
        localStorage.removeItem("fresh-guest");
      } else b = await get("/basket");
    } catch (error) {
      if (version !== session.current) throw error;
      // A basket outage must not turn a successful signup into a second registration.
      notify("Signed in. Refresh the page to reload your basket.");
    }
    if (version !== session.current) return;
    basketUnavailable.current = !b;
    confirmed.current = b ?? empty();
    put(confirmed.current);
    U(v.user);
  }
  async function saveProfile(name: string) {
    const { data } = await api.patch("/me", { name });
    const updated: Account = data.data;
    U(current => current?.id === updated.id ? updated : current);
  }
  useEffect(() => {
    const end = clearSession;
    window.addEventListener("fresh-session-ended", end);
    refresh()
      .then(login)
      .catch(() => {})
      .finally(() => R(true));
    return () => window.removeEventListener("fresh-session-ended", end);
  }, []);
  useEffect(() => {
    if (!user) return;
    const s = io(import.meta.env.VITE_SOCKET_URL || location.origin, {
      auth: (cb) => cb({ access }),
    });
    s.on("call:invite", (c: any) => {
      if (!location.pathname.includes(c.room.split(":")[1]))
        notify("Incoming call · open your order or support conversation");
    });
    s.on("notification", (n: any) => notify(n.text));
    s.on("disconnect", async (reason) => {
      if (reason === "io server disconnect") {
        try {
          await refresh();
          s.connect();
        } catch {
          notify("Please sign in again.");
        }
      }
    });
    S(s);
    return () => {
      s.disconnect();
      S(null);
    };
  }, [user]);
  async function change(c: Cart) {
    if (basketUnavailable.current) {
      notify("Refresh to load your saved basket before making changes.");
      return false;
    }
    if (c.lines.length > 100 || c.saved.length > 500) {
      notify(c.lines.length > 100 ? "Your basket holds up to 100 different products." : "Your wishlist holds up to 500 products.");
      return false;
    }
    if (!user) {
      try {
        localStorage.setItem("fresh-guest", JSON.stringify({ ...c, key: guest().key }));
        put(c);
        return true;
      } catch {
        notify("Could not save this basket on your device.");
        return false;
      }
    }
    const version = session.current;
    put(c);
    setPending(n => n+1);
    // Queue complete snapshots. A failed earlier write must not overwrite a newer edit.
    const task = queue.current.then(async () => {
      if (version !== session.current) return;
      await api.put("/basket", { lines: c.lines, saved: c.saved });
      if (version === session.current) confirmed.current = c;
    });
    queue.current = task.catch(() => {});
    try {
      await task;
      return version === session.current;
    } catch (e) {
      if (version === session.current) {
        if (current.current === c) put(confirmed.current);
        notify(err(e));
      }
      return false;
    } finally {
      setPending(n => n-1);
    }
  }
  async function sync() {
    const version = session.current;
    await queue.current;
    const snapshot = current.current;
    const basket = await get("/basket");
    if (version === session.current && current.current === snapshot) {
      confirmed.current = basket;
      put(basket);
    }
  }
  async function update(id: string, delta: number) {
    const c = current.current;
    const qty = Math.max(
      0,
      Math.min(99, (c.lines.find((l) => l.product === id)?.qty || 0) + delta),
    );
    const changed = await change({
      ...c,
      lines: [
        ...c.lines.filter((l) => l.product !== id),
        ...(qty ? [{ product: id, qty }] : []),
      ],
    });
    if (changed && delta > 0) notify("Added to your basket");
  }
  async function save(id: string) {
    const c = current.current;
    await change({
      ...c,
      saved: c.saved.includes(id)
        ? c.saved.filter((x) => x !== id)
        : [...c.saved, id],
    });
  }
  async function logout() {
    await queue.current;
    await sessionRequest("logout");
    clearSession();
  }
  return (
    <Context.Provider
      value={{
        user,
        ready,
        socket,
        cart,
        savingBasket: pending > 0,
        update,
        save,
        login,
        saveProfile,
        logout,
        notify,
        message,
        sync,
      }}
    >
      {children}
    </Context.Provider>
  );
}
