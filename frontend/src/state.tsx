import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import axios from "axios";
import { io, type Socket } from "socket.io-client";
import type { Account, Line } from "@fresh/contracts";
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api/v1",
  withCredentials: true,
  headers: { "X-Fresh-Request": "1" },
});
let access = "";
let refreshing: Promise<any> | undefined;
api.interceptors.request.use((c) => {
  if (access) c.headers.Authorization = "Bearer " + access;
  return c;
});
// Coordinate refresh-cookie rotation across tabs without accepting replayed tokens.
const rotateSession = () => api.post("/auth/refresh");
export const refresh = () =>
  (refreshing ??= (
    navigator.locks
      ? navigator.locks.request("fresh-session-refresh", rotateSession)
      : rotateSession()
  )
    .then((r) => {
      access = r.data.data.access;
      return r.data.data;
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
export const err = (e: any) =>
  e.response?.data?.error || e.message || "Request failed.";
export const rs = (v: number, currency = "NPR") =>
  (currency === "NPR" ? "रु" : currency) +
  " " +
  (v / 100).toLocaleString("en-NP", { maximumFractionDigits: 2 });
type Cart = { lines: Line[]; saved: string[] };
const empty = (): Cart => ({ lines: [], saved: [] });
const guest = () => {
  try {
    return (
      JSON.parse(localStorage.getItem("fresh-guest") || "null") || {
        ...empty(),
        key: crypto.randomUUID(),
      }
    );
  } catch {
    return { ...empty(), key: crypto.randomUUID() };
  }
};
type State = {
  user: Account | null;
  socket: Socket | null;
  ready: boolean;
  cart: Cart;
  change: (c: Cart) => Promise<boolean>;
  update: (id: string, delta: number) => Promise<void>;
  save: (id: string) => Promise<void>;
  login: (v: any) => Promise<void>;
  logout: () => Promise<void>;
  notify: (s: string) => void;
  message: string;
  sync: () => Promise<void>;
};
const Context = createContext<State>(null!);
export const useShop = () => useContext(Context);
export function Provider({ children }: { children: ReactNode }) {
  const [user, U] = useState<Account | null>(null),
    [ready, R] = useState(false),
    [cart, C] = useState<Cart>(guest),
    [socket, S] = useState<Socket | null>(null),
    [message, M] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    current = useRef(cart),
    basketReady = useRef(false),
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
  async function loadBasket() {
    const g = guest();
    let b;
    if (g.lines.length || g.saved.length) {
      b = (await api.post("/basket/merge", g)).data.data;
      localStorage.removeItem("fresh-guest");
    } else b = await get("/basket");
    put(b);
    basketReady.current = true;
  }
  async function login(v: any) {
    access = v.access;
    basketReady.current = false;
    try {
      await loadBasket();
    } catch {
      // Do not overwrite a server basket with stale guest state.
      put(empty());
      notify("Signed in. Basket is temporarily unavailable; reload to retry.");
    }
    U(v.user);
  }
  useEffect(() => {
    refresh()
      .then(login)
      .catch(() => {})
      .finally(() => R(true));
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
    if (user && !basketReady.current) {
      try {
        await loadBasket();
        notify("Basket restored. Please retry your action.");
      } catch {
        notify("Basket is temporarily unavailable.");
      }
      return false;
    }
    put(c);
    if (user) {
      const task = queue.current.then(async () => {
        await api.put("/basket", { lines: c.lines, saved: c.saved });
      });
      queue.current = task.catch(() => {});
      try {
        await task;
      } catch (e) {
        try {
          put(await get("/basket"));
        } catch {
          basketReady.current = false;
        }
        notify(err(e));
        return false;
      }
    } else
      localStorage.setItem(
        "fresh-guest",
        JSON.stringify({ ...c, key: guest().key }),
      );
    return true;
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
    await api.post("/auth/logout");
    access = "";
    // Reload the public storefront after logout so a protected route cannot
    // race the redirect, and no previous account's cached data stays in memory.
    window.location.replace("/");
  }
  return (
    <Context.Provider
      value={{
        user,
        ready,
        socket,
        cart,
        change,
        update,
        save,
        login,
        logout,
        notify,
        message,
        sync: loadBasket,
      }}
    >
      {children}
    </Context.Provider>
  );
}
