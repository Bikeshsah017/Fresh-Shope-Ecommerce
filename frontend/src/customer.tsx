import flow from "../../shared/orderFlow.json";
import { Replacements } from "./Fulfillment";
import { Push } from "./Push";
import { Button } from "./components/ui/button";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Minus, ArrowRight, Trash2, Eye, EyeOff, Truck, MapPin, ReceiptText, CheckCircle2 } from "lucide-react";
import { api, get, err, rs, useShop, enterWorkspace, storefrontOrigin } from "./state";
import { useDeliveryStore, useProducts } from "./Market";
import { Empty, Photo } from "./ui";
import { Room } from "./room";
import { Tracking } from "./tracking";
export function Form({
  children,
  submit,
  label,
  disabled = false,
}: {
  children?: React.ReactNode;
  submit: (v: Record<string, string>) => Promise<void>;
  label: string;
  disabled?: boolean;
}) {
  const [busy, B] = useState(false),
    [error, E] = useState("");
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || disabled) return;
    B(true);
    E("");
    try {
      await submit(
        Object.fromEntries(new FormData(e.currentTarget)) as Record<
          string,
          string
        >,
      );
    } catch (x) {
      E(err(x));
    } finally {
      B(false);
    }
  }
  return (
    <form className="form" onSubmit={send} onInput={() => { if (error) E(""); }}>
      {children}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <Button disabled={busy || disabled}>
        {busy ? "Please wait…" : label}
      </Button>
    </form>
  );
}
export function Field({
  name,
  label,
  type = "text",
  required = true,
  defaultValue,
  minLength,
  maxLength,
  autoComplete,
}: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  defaultValue?: string;
  minLength?: number;
  maxLength?: number;
  autoComplete?: string;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        required={required}
        defaultValue={defaultValue}
        minLength={minLength}
        maxLength={maxLength}
        autoComplete={autoComplete}
      />
    </label>
  );
}
export function AuthPage() {
  const loc = useLocation();
  const signup = new URLSearchParams(loc.search).get("mode") === "signup";
  const { login, ready } = useShop();
  const nav = useNavigate();
  const action = signup ? "register" : "login";
  // Render accepts credentials only from the configured storefront origin.
  const portal = useQuery({
    queryKey: ["storefront-origin"],
    queryFn: storefrontOrigin,
    enabled: window.location.hostname.endsWith(".vercel.app"),
    staleTime: Infinity,
  });
  const destination = portal.data;
  useEffect(() => {
    if (!destination || destination === window.location.origin) return;
    const url = new URL("/login", destination);
    if (signup) url.searchParams.set("mode", "signup");
    const staffReturn = new URLSearchParams(loc.search).get("staffReturn");
    if (staffReturn) url.searchParams.set("staffReturn", staffReturn);
    window.location.replace(url.href);
  }, [destination, loc.search, signup]);
  if (portal.isLoading || (destination && destination !== window.location.origin))
    return <p role="status">Opening the sign-in page…</p>;
  return (
    <section className="auth-layout">
      <div className="auth-photo" aria-hidden="true" />
      <div className="auth-fields">
        <img
          className="fresh-shops-logo"
          src="/images/fresh-shops-logo.jpg"
          alt="Fresh Shops"
        />
        <h1>{signup ? "Create your account" : "Welcome back"}</h1>
        <p>
          {signup
            ? "Save your addresses, track orders and reorder favorites."
            : "Sign in to shop or open your staff workspace."}
        </p>
        <Form
          key={action}
          label={signup ? "Create your account" : "Sign in"}
          disabled={!ready}
          submit={async ({ name, email, password }) => {
            const display = name?.trim();
            if (signup && name && (!display || display.length < 2))
              throw new Error("Enter at least two characters or leave the display name blank.");
            const response = await api.post("/auth/" + action, {
              email: email.trim(),
              password,
              ...(signup && display ? { name: display } : {}),
            }).catch(error => {
              if (signup && error.response?.status === 409)
                throw new Error("An account with this email already exists. Please sign in.");
              throw error;
            });
            const session = response.data.data;
            if (enterWorkspace(session)) return;
            await login(session);
            nav(loc.state?.from || "/", { replace: true });
          }}
        >
          {signup && (
            <Field name="name" label="Display name (optional)" required={false}
              minLength={2} maxLength={80} autoComplete="nickname" />
          )}
          <Field name="email" label="Email address" type="email" autoComplete="username" />
          <PasswordField signingIn={!signup} />
        </Form>
        <div className="links">
          {signup ? "Already have an account?" : "New to Fresh Shops?"}
          <Link state={loc.state} to={signup ? "/login" : "/login?mode=signup"}>
            {signup ? "Sign in" : "Create account"}
          </Link>
        </div>
      </div>
    </section>
  );
}
export function PasswordField({ signingIn }: { signingIn: boolean }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="password-field">
      <label htmlFor="account-password">Password</label>
      <div className="password-control">
        <input
          id="account-password"
          name="password"
          type={visible ? "text" : "password"}
          required
          minLength={signingIn ? 1 : 10}
          maxLength={128}
          autoComplete={signingIn ? "current-password" : "new-password"}
        />
        <button
          type="button"
          aria-label={visible ? "Hide password" : "Show password"}
          aria-controls="account-password"
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {!signingIn && <small>Use at least 10 characters.</small>}
    </div>
  );
}
const freeDeliveryMinimum = 79840;
export function BasketPage({ close }: { close?: () => void }) {
  const { cart, update } = useShop();
  const { data } = useProducts();
  const rows = cart.lines.map((l) => ({
    id:l.product,
    p: data?.find((x) => x._id === l.product),
    qty: l.qty,
  }));
  const total = rows.reduce((a, r) => a + (r.p?.price || 0) * r.qty, 0);
  return (
    <>
      <h1>Your basket</h1>
      {data && rows.length > 0 && (
        <div className="delivery-progress">
          <div>{total >= freeDeliveryMinimum ? <CheckCircle2 size={19}/> : <Truck size={19}/>}
            {total >= freeDeliveryMinimum ? "Your basket qualifies for free delivery" : "Add " + rs(freeDeliveryMinimum - total) + " for free delivery"}
          </div>
          <progress value={Math.min(freeDeliveryMinimum,total)} max={freeDeliveryMinimum} aria-label="Free delivery progress" />
        </div>
      )}
      {!rows.length ? (
        <Empty
          title="Your basket is empty"
          body="Choose something fresh to get started."
        />
      ) : (
        <>
          {rows.map(
            ({ p, qty, id }) =>
              p ? (
                <div key={p._id} className="basketline">
                  <div className="thumb">
                    <Photo p={p} />
                  </div>
                  <div>
                    <strong>{p.name}</strong>
                    <small>
                      {p.unit} · {rs(p.price)}
                    </small>
                  </div>
                  <div className="step">
                    <button
                      aria-label="Decrease quantity"
                      onClick={() => void update(p._id, -1)}
                    >
                      <Minus size={13} />
                    </button>
                    {qty}
                    <button
                      aria-label="Increase quantity"
                      disabled={qty >= Math.min(p.stock, 99)}
                      onClick={() => void update(p._id, 1)}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                  <b>{rs(p.price * qty)}</b>
                  <button
                    aria-label="Remove item"
                    onClick={() => void update(p._id, -qty)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ) : data && (
                <div key={id} className="between">
                  <span>This item is no longer available.</span>
                  <button onClick={()=>void update(id,-qty)}>Remove unavailable item</button>
                </div>
              ),
          )}
          <div className="summary">
            <h3>
              Subtotal <span>{rs(total)}</span>
            </h3>
            <p>Delivery and discounts are calculated at checkout.</p>
            <Link onClick={close} className="primary" to="/checkout">
              Continue to checkout <ArrowRight size={16} />
            </Link>
          </div>
        </>
      )}
    </>
  );
}
export function Addresses() {
  const { user, notify } = useShop();
  const list = useQuery({
    queryKey: ["addresses", user?.id],
    queryFn: () => get("/addresses"),
  });
  return (
    <div className="panel">
      <h2>Delivery addresses</h2>
      {list.data?.map((a: any) => (
        <p key={a._id}>
          <strong>{a.label}</strong> · {a.line}, {a.postcode}{" "}
          <button
            aria-label="Delete address"
            onClick={async () => {
              try {
                await api.delete("/addresses/" + a._id);
                const key = "fresh-address:" + user?.id;
                if (localStorage.getItem(key) === a._id) {
                  localStorage.removeItem(key);
                  window.dispatchEvent(new Event("fresh-address-confirmed"));
                }
                await list.refetch();
                notify("Address removed");
              } catch (e) {
                notify(err(e));
              }
            }}
          >
            <Trash2 size={14} />
          </button>
        </p>
      ))}
      <Form
        label="Save address"
        submit={async (v) => {
          await api.post("/addresses", {
            ...v,
            lat: v.lat ? Number(v.lat) : undefined,
            lng: v.lng ? Number(v.lng) : undefined,
          });
          await list.refetch();
          notify("Address saved");
        }}
      >
        <Field name="label" label="Address label" defaultValue="Home" />
        <Field name="line" label="Street address" />
        <Field name="postcode" label="Postcode" />
        <Field name="lat" label="Map latitude (optional)" required={false} />
        <Field name="lng" label="Map longitude (optional)" required={false} />
      </Form>
    </div>
  );
}
type CheckoutAddress = {
  store?: string;
  _id: string;
  label: string;
  line: string;
  postcode: string;
};
export function Checkout() {
  const { cart, sync, user, notify, savingBasket } = useShop();
  const { data: products } = useProducts();
  const nav = useNavigate();
  const cache = useQueryClient();
  const addresses = useQuery<CheckoutAddress[]>({
    queryKey: ["addresses", user?.id],
    queryFn: () => get("/addresses"),
  });
  const slots = useQuery<{ _id: string; label: string; store: string }[]>({
    queryKey: ["slots"],
    queryFn: () => get("/slots"),
    refetchOnMount: "always",
    refetchInterval: 60_000,
  });
  const stores = useQuery<{ code: string; name:string; postcodes: string[] }[]>({
    queryKey: ["stores"],
    queryFn: () => get("/stores"),
  });
  const status = useQuery({
    queryKey: ["integrations"],
    queryFn: () => get("/integrations"),
  });
  const [choice, setChoice] = useState<string>();
  useEffect(() => {
    const reset = () => setChoice(undefined);
    window.addEventListener("fresh-address-confirmed", reset);
    return () => window.removeEventListener("fresh-address-confirmed", reset);
  }, []);
  const [postcode, setPostcode] = useState("");
  const [coupon, setCoupon] = useState("");
  const [slotChoice,setSlotChoice]=useState("");
  const storageKey = "checkout-key:" + user?.id;
  const [key] = useState(
    () => sessionStorage.getItem(storageKey) || crypto.randomUUID(),
  );
  const areas = stores.data?.flatMap((s) => s.postcodes) || [];
  const saved = addresses.data || [];
  const selected =
    (choice === "new" || saved.some(a => a._id === choice) ? choice : undefined) ??
    saved.find(
      (a) =>
        a._id === localStorage.getItem("fresh-address:" + user?.id) &&
        areas.includes(a.postcode),
    )?._id ??
    saved.find((a) => areas.includes(a.postcode))?._id ??
    "new";
  const deliveryPostcode =
    selected === "new"
      ? postcode
      : saved.find((a) => a._id === selected)?.postcode || "";
  const chosenStore = saved.find((a) => a._id === selected)?.store;
  const serviceCodes =
    stores.data
      ?.filter((s) => s.postcodes.includes(deliveryPostcode))
      .map((s) => s.code) || [];
  const availableSlots = slots.data?.filter(
    (s) =>
      !deliveryPostcode ||
      (serviceCodes.includes(s.store) &&
        (!chosenStore || chosenStore === s.store)),
  );
  const slot = slotChoice
    ? availableSlots?.find((s) => s._id === slotChoice)
    : availableSlots?.[0];
  const quote = useQuery({
    queryKey: ["quote", user?.id, coupon, cart.lines,slot?._id],
    enabled: !savingBasket && !!slot && cart.lines.length > 0,
    staleTime: 0,
    queryFn: async () => (await api.post("/quote", { coupon,slot:slot?._id })).data.data,
    retry: false,
  });
  const outside =
    deliveryPostcode.length >= 5 &&
    stores.isSuccess &&
    !areas.includes(deliveryPostcode);
  const ready =
    !savingBasket &&
    addresses.isSuccess &&
    stores.isSuccess &&
    areas.includes(deliveryPostcode) &&
    !!slot &&
    quote.isSuccess &&
    !quote.isFetching;
  if (!cart.lines.length) return <Empty title="Your basket is empty" />;
  return (
    <>
      <div className="crumb"><Link to="/cart">Your basket</Link> / Checkout</div>
      <h1>Checkout</h1>
      <Form
        label="Place order"
        disabled={!ready}
        submit={async (v) => {
          const address =
            selected === "new"
              ? {
                  label: v.label.trim(),
                  line: v.line.trim(),
                  postcode,
                  lat: v.lat ? Number(v.lat) : undefined,
                  lng: v.lng ? Number(v.lng) : undefined,
                }
              : selected;
          sessionStorage.setItem(storageKey, key);
          let order;
          try {
            order = (
              await api.post("/orders", {
                address,
                slot: v.slot,
                method: v.method,
                notes: v.notes,
                phone: v.phone?.trim() || undefined,
                substitution: v.substitution,
                expected: {lines: cart.lines, total: quote.data.total},
                coupon,
                key,
              })
            ).data.data;
          } catch (error) {
            void slots.refetch();
            if (!savingBasket) {
              await sync().catch(() => notify("Refresh to check your basket."));
              void cache.invalidateQueries({queryKey:["quote",user?.id]});
              void cache.invalidateQueries({queryKey:["products"]});
            }
            throw error;
          }
          sessionStorage.removeItem(storageKey);
          const addressId=order.address?.addressId || (selected!=="new"?selected:undefined);
          if(addressId)localStorage.setItem("fresh-address:"+user?.id,addressId);
          window.dispatchEvent(new Event("fresh-address-confirmed"));
          void cache.invalidateQueries({ queryKey: ["addresses"] });
          void cache.invalidateQueries({ queryKey: ["orders"] });
          nav("/orders/" + order._id, { replace: true });
          await sync().catch(() =>
            notify("Order placed. Refresh to update your basket."),
          );
        }}
      >
        <div className="columns checkout-columns">
          <section className="panel checkout-section">
            <h2><MapPin size={21}/>Delivery address</h2>
            {stores.isSuccess && (
              <details className="postcode-guide">
                <summary>Delivery postcodes for Kathmandu Valley</summary>
                <p>Kathmandu 30608 (wards 01–32), Lalitpur 30802 (01–29), Bhaktapur 30702 (01–10).</p>
                <p>Enter the city code or append your two-digit ward. We also accept 44600, 44700 and 44800.</p>
              </details>
            )}
            {addresses.isLoading && <p>Loading saved addresses…</p>}
            {saved.length > 0 && (
              <label>
                Use an address
                <select
                  value={selected}
                  onChange={(e) => setChoice(e.target.value)}
                >
                  {saved.map((a) => (
                    <option key={a._id} value={a._id}>
                      {a.label} · {a.line}, {a.postcode}
                    </option>
                  ))}
                  <option value="new">Add a new address</option>
                </select>
              </label>
            )}
            {addresses.isSuccess && selected === "new" && (
              <>
                <p>This address will be saved when you place your order.</p>
                <label>
                  Address label
                  <input
                    required
                    name="label"
                    maxLength={60}
                    defaultValue="Home"
                  />
                </label>
                <label>
                  Street address
                  <input
                    required
                    name="line"
                    autoComplete="street-address"
                    minLength={6}
                    maxLength={300}
                  />
                </label>
                <label>
                  Postcode
                  <input
                    required
                    name="postcode"
                    autoComplete="postal-code"
                    inputMode="numeric"
                    pattern="[0-9]{5}([0-9]{2})?"
                    maxLength={7}
                    value={postcode}
                    onChange={(e) => setPostcode(e.target.value.trim())}
                  />
                </label>
                <details>
                  <summary>Add map coordinates (optional)</summary>
                  <label>
                    Latitude
                    <input
                      name="lat"
                      type="number"
                      step="any"
                      min="-90"
                      max="90"
                    />
                  </label>
                  <label>
                    Longitude
                    <input
                      name="lng"
                      type="number"
                      step="any"
                      min="-180"
                      max="180"
                    />
                  </label>
                </details>
              </>
            )}
            {outside && (
              <p className="error" role="alert">
                This postcode is outside the delivery area. Check the postcode guide above.
              </p>
            )}
            <label>
              Delivery slot
              <select
                name="slot"
                required
                disabled={!availableSlots?.length}
                value={slot?._id || ""}
                onChange={(event) => setSlotChoice(event.target.value)}
              >
                {!!availableSlots?.length && !slot && (
                  <option value="" disabled>Choose another delivery slot</option>
                )}
                {!availableSlots?.length && (
                  <option value="">
                    {slots.isLoading
                      ? "Loading slots…"
                      : "No delivery slots available"}
                  </option>
                )}
                {availableSlots?.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.label} {serviceCodes.length>1&&stores.data?.find(store=>store.code===s.store)?.name}
                  </option>
                ))}
              </select>
            </label>
            {slots.isSuccess && !availableSlots?.length && !outside && (
              <button
                type="button"
                disabled={slots.isFetching}
                onClick={() => void slots.refetch()}
              >
                {slots.isFetching ? "Checking delivery slots…" : "Check for available slots"}
              </button>
            )}
            {[addresses, stores, slots].map(
              (q, i) =>
                q.isError && (
                  <p key={i} className="error" role="alert">
                    {err(q.error)}{" "}
                    <button type="button" onClick={() => void q.refetch()}>
                      Retry
                    </button>
                  </p>
                ),
            )}
          </section>
          <section className="panel checkout-section">
            <h2><ReceiptText size={21}/>Order summary</h2>
            {cart.lines.map((line) => {
              const p = products?.find((item) => item._id === line.product);
              return (
                <div className="between checkout-line" key={line.product}>
                  {p && <div className="thumb"><Photo p={p} /></div>}
                  <span>
                    {p?.name || "Basket item"} × {line.qty}
                  </span>
                  {p && <strong>{rs(p.price * line.qty)}</strong>}
                </div>
              );
            })}
            <label>
              Coupon code (optional)
              <input
                name="coupon"
                maxLength={30}
                value={coupon}
                onChange={(e) => setCoupon(e.target.value.trim().toUpperCase())}
              />
            </label>
            {quote.data && (
              <div className="checkout-totals">
                {[
                  ["Subtotal", quote.data.subtotal],
                  ["Delivery", quote.data.fee],
                  ["Discount", -quote.data.discount || 0],
                  ["Tax", quote.data.tax],
                  ["Total", quote.data.total],
                ].map(([label, amount]) => (
                  <div key={label} className="between">
                    <span>{label}</span>
                    <strong>{rs(Number(amount))}</strong>
                  </div>
                ))}
              </div>
            )}
            {(savingBasket || quote.isFetching) && <small>Updating total…</small>}
            {quote.error && (
              <p className="error" role="alert">
                {err(quote.error)}
              </p>
            )}
            <label>
              Payment
              <select name="method">
                <option value="COD">Cash on delivery</option>
                {status.data?.payments?.includes("simulation") && (
                  <option value="SIMULATED">
                    Simulated payment · development only
                  </option>
                )}
                {status.data?.payments?.includes("Razorpay") && (
                  <option value="RAZORPAY">{status.data.payments === "Razorpay live" ? "Pay online with Razorpay" : "Razorpay test checkout"}</option>
                )}
              </select>
            </label>
            <details>
              <summary>Order notes &amp; substitutions</summary>
              <Field
                name="phone"
                type="tel"
                label="Delivery contact number (optional)"
                required={false}
              />
              <label>
                Order notes
                <textarea name="notes" maxLength={500} />
              </label>
              <label>
                Substitutions
                <select name="substitution">
                  <option>No substitutions</option>
                  <option>Contact me</option>
                </select>
              </label>
            </details>
          </section>
        </div>
      </Form>
    </>
  );
}
export function Orders({ tracking = false }: { tracking?: boolean }) {
  const { user } = useShop();
  const r = useQuery({
    queryKey: ["orders", user?.id, user?.role],
    queryFn: () => get("/orders"),
    refetchInterval: 10000,
  });
  return (
    <>
      <h1>{tracking ? "Track your order" : "Your orders"}</h1>
      {tracking && (
        <p>
          Choose an order to see its delivery status. The live map appears when
          a courier is assigned and updates when they share GPS.
        </p>
      )}
      {r.error ? (
        <p>{err(r.error)}</p>
      ) : r.data?.length ? (
        r.data.map((o: any) => {
          const live =
            tracking &&
            flow.active.includes(
              o.status,
            );
          return (
            <Link
              className="listrow"
              to={"/orders/" + o._id + (live ? "#delivery-map" : "")}
              key={o._id}
            >
              <strong>Order #{o._id.slice(-6)}</strong>
              <span>{o.status.replaceAll("_", " ")}</span>
              <b>{rs(o.total, o.currency || "INR")}</b>
              {live && <span>View live map</span>}
              <ArrowRight size={16} />
            </Link>
          );
        })
      ) : (
        <Empty title={r.isLoading ? "Loading orders…" : "No orders yet"} />
      )}
    </>
  );
}
export function OrderPage({
  operations: Operations,
  back = "/orders",
}: {
  operations?: React.ComponentType<{
    order: any;
    refresh: () => Promise<unknown>;
  }>;
  back?: string;
} = {}) {
  const { id } = useParams();
  const { user, notify, socket, sync } = useShop();
  const r = useQuery({
    queryKey: ["order", id, user?.id, user?.role],
    queryFn: () => get("/orders/" + id),
    refetchInterval: 5000,
  });
  const [channel, Channel] = useState("order");
  useEffect(() => {
    const refresh = (e: any) => {
      if (e.deliveryId === id) void r.refetch();
    };
    socket?.on("delivery:status:update", refresh);
    return () => {
      socket?.off("delivery:status:update", refresh);
    };
  }, [socket, id]);
  const o = r.data;
  if (!o || r.isError)
    return <p>{r.error ? err(r.error) : "Loading order…"}</p>;
  const active = flow.active.includes(
    o.status,
  );
  async function pay() {
    try {
      if (!(window as any).Razorpay)
        await new Promise<void>((resolve, reject) => {
          const el = document.createElement("script");
          el.src = "https://checkout.razorpay.com/v1/checkout.js";
          el.onload = () => resolve();
          el.onerror = () => reject(Error("Gateway unavailable"));
          document.head.appendChild(el);
        });
      const options = (await api.post("/orders/" + id + "/payment")).data.data;
      new (window as any).Razorpay({
        ...options,
        name: options.key.startsWith("rzp_live_") ? "Fresh Shope" : "Fresh Shope · Test payment",
        handler: async (v: any) => {
          try {
            await api.post("/orders/" + id + "/verify-payment", v);
            await r.refetch();
          } catch (e) {
            notify(err(e));
          }
        },
      }).open();
    } catch (e) {
      notify(err(e));
    }
  }
  return (
    <>
      <div className="crumb">
        <Link to={back}>
          {back === "/admin"
            ? "Admin panel"
            : back === "/dashboard"
              ? "Staff dashboard"
              : "Orders"}
        </Link>{" "}
        / Details
      </div>
      <h1>Order #{o._id.slice(-6)}</h1>
      {user?.role === "admin" && Operations && (
        <Operations
          key={o._id + user.id}
          order={o}
          refresh={() => r.refetch()}
        />
      )}
      <div className="columns">
        <section className="panel">
          <h2>{o.status.replaceAll("_", " ")}</h2>
          {o.items.map((i: any) => (
            <p className="between" key={i.product}>
              {i.qty} × {i.name}{" "}
              <b>{rs(i.price * i.qty, o.currency || "INR")}</b>
            </p>
          ))}
          <hr />
          {["subtotal", "discount", "fee", "tax", "total"].map((k) => (
            <p className="between capitalize" key={k}>
              {k}
              <b>{rs(o[k], o.currency || "INR")}</b>
            </p>
          ))}
          {user?.role === "customer" && (
            <button
              onClick={async () => {
                try {
                  await api.post("/orders/" + id + "/reorder");
                  await sync();
                  notify("Order items added to basket");
                } catch (e) {
                  notify(err(e));
                }
              }}
            >
              Add these items to basket
            </button>
          )}
          <p>
            {o.method} · {o.paid ? "Paid" : "Unpaid"}
          </p>
          {user?.role === "customer" && o.status === "PENDING_PAYMENT" && (
            <button className="primary" onClick={() => void pay()}>
              {o.gatewayMode === "live" ? "Pay online" : "Open test payment"}
            </button>
          )}
          {(user?.role === "customer" || user?.role === "admin") && (
            <button
              onClick={async () => {
                try {
                  const b = await api.get("/orders/" + id + "/invoice", {
                    responseType: "blob",
                  });
                  const url = URL.createObjectURL(b.data);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "invoice-" + id + ".txt";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                } catch (e) {
                  notify(err(e));
                }
              }}
            >
              Download invoice
            </button>
          )}
        </section>
        <section className="panel">
          <h2>Delivery</h2>
          {user?.role === "admin" && (
            <dl>
              <dt>Customer</dt>
              <dd>{o.customerName || "Unavailable"}</dd>
              <dt>Delivery partner</dt>
              <dd>
                {o.partnerName || (o.partner ? "Unavailable" : "Unassigned")}
              </dd>
              {o.notes && (
                <>
                  <dt>Order notes</dt>
                  <dd>{o.notes}</dd>
                </>
              )}
            </dl>
          )}
          <p>
            {o.address.line}, {o.address.postcode}
          </p>
          {o.address.landmark && <p>Landmark: {o.address.landmark}</p>}
          {active && user?.role === "customer" && (
            <p>Courier: {o.partnerName || "Assigned delivery partner"}</p>
          )}
          <p>{o.slotLabel}</p>
          {active && <a href="#delivery-map">Track delivery on the map</a>}
          {o.timeline.map((t: any) => (
            <p key={t.at}>
              <b>{t.status.replaceAll("_", " ")}</b>
              <small>{new Date(t.at).toLocaleString()}</small>
            </p>
          ))}
          {user?.role==="customer"&&o.status==="OUT_FOR_DELIVERY"&&!o.deliveryCode&&
            <Form label="Get a new delivery code" submit={async()=>{
              await api.post("/orders/"+id+"/delivery-code");
              await r.refetch();
            }}><p>Your previous delivery code expired or was locked.</p></Form>}
          {o.refundStatus&&<p>Refund · {o.refundStatus.toLowerCase()}</p>}
          {o.deliveryCode && <h3>Delivery code · {o.deliveryCode}</h3>}
          {(user?.role === "customer" || user?.role === "admin") &&
            flow.cancellable.includes(o.status) && (
              <Form
                label="Cancel order"
                submit={async () => {
                  if (
                    user?.role === "admin" &&
                    !window.confirm(
                      "Cancel this order and release its reserved stock?",
                    )
                  )
                    return;
                  await api.post("/orders/" + id + "/status", {
                    status: "CANCELLED",
                  });
                  await r.refetch();
                }}
              />
            )}
          {o.status === "DELIVERED" && !o.refundStatus && user?.role === "customer" && (
            <Form
              label="Request return"
              submit={async (v) => {
                await api.post("/refunds", { ...v, order: id });
                await r.refetch();
                notify("Return request submitted");
              }}
            >
              <Field name="reason" label="Return reason" />
            </Form>
          )}
        </section>
      </div>
      <Replacements order={o} />
      {active && <Tracking key={o._id + ":" + o.partner} order={o} />}
      {active && socket && (
        <>
          {(user?.role === "delivery" ||
            user?.role === "customer" ||
            user?.id === o.dispatcher) && (
            <label>
              Conversation
              <select value={channel} onChange={(e) => Channel(e.target.value)}>
                {user?.role === "delivery" ? (
                  <>
                    <option value="order">Customer</option>
                    <option value="dispatch">Assigned dispatcher</option>
                  </>
                ) : user?.role === "customer" ? (
                  <>
                    <option value="order">Courier</option>
                    {o.dispatcher && (
                      <option value="service">Assigned dispatcher</option>
                    )}
                  </>
                ) : (
                  <>
                    <option value="order">Courier</option>
                    <option value="service">Customer</option>
                    {o.packer && o.packer !== o.dispatcher && (
                      <option value="packing">Packing staff</option>
                    )}
                  </>
                )}
              </select>
            </label>
          )}
          {(user?.role === "customer" ||
            user?.role === "delivery" ||
            user?.id === o.dispatcher ||
            user?.id === o.packer) && (
            <Room
              key={channel}
              room={
                (user?.id === o.dispatcher && channel === "order"
                  ? "dispatch"
                  : user?.id === o.packer && user?.id !== o.dispatcher
                    ? "packing"
                    : channel) +
                ":" +
                id
              }
            />
          )}
        </>
      )}
    </>
  );
}
export function Support() {
  const { user } = useShop();
  const [room, R] = useState("");
  const list = useQuery({
    queryKey: ["tickets",user?.id],
    queryFn: () => get("/tickets"),
    refetchInterval: 5000,
  });
  return (
    <>
      <h1>Customer support</h1>
      <div className="columns">
        <div className="panel">
          <h2>Support tickets</h2>
          {list.data?.map((t: any) => (
            <div className="ticket" key={t._id}>
              <b>{t.subject}</b>
              <small>
                {t.status} · {t.priority}
              </small>
              <p>{t.body}</p>
              {t.status === "OPEN" &&
                ((user?.role === "support" || user?.role === "admin") &&
                !t.agent ? (
                  <Form
                    label="Accept ticket"
                    submit={async () => {
                      await api.patch("/tickets/" + t._id, { status: "OPEN" });
                      await list.refetch();
                    }}
                  />
                ) : (
                  <button
                    disabled={user?.id !== t.agent && user?.id !== t.user}
                    onClick={() => R("ticket:" + t._id)}
                  >
                    Open conversation
                  </button>
                ))}
              {t.agent === user?.id && t.status === "OPEN" && (
                <Form
                  label="Resolve ticket"
                  submit={async (v) => {
                    await api.patch("/tickets/" + t._id, {
                      status: "RESOLVED",
                      ...v,
                    });
                    R("");
                    await list.refetch();
                  }}
                >
                  <Field name="note" label="Internal resolution note" />
                </Form>
              )}
            </div>
          ))}
          {!list.data?.length && <p>No support tickets.</p>}
        </div>
        <div className="panel">
          <h2>New ticket</h2>
          <Form
            label="Send to support"
            submit={async (v) => {
              await api.post("/tickets", v);
              await list.refetch();
            }}
          >
            <Field name="subject" label="Subject" />
            <label>
              How can we help?
              <textarea required name="body" minLength={4} />
            </label>
          </Form>
        </div>
      </div>
      {room && <Room key={room} room={room} />}
    </>
  );
}
export function Assistant() {
  const store = useDeliveryStore();
  const [answer, A] = useState<any>();
  return (
    <section className="panel narrow">
      <h1>Market assistant</h1>
      <p>Find groceries, check your latest order, or ask about delivery.</p>
      <Form
        label="Ask assistant"
        submit={async (v) => A((await api.post("/assistant", {...v,store})).data.data)}
      >
        <Field name="question" label="Your question" />
      </Form>
      {answer && (
        <div className="reply">
          <small>{answer.mode}</small>
          <p>{answer.answer}</p>
        </div>
      )}
      <Link to="/support">Speak to customer support</Link>
    </section>
  );
}
export function Account() {
  const { user, logout, notify, saveProfile } = useShop();
  const nav = useNavigate();
  const qc = useQueryClient();
  return (
    <>
      <h1>My account</h1>
      <div className="columns">
        <div className="panel account-profile">
          <h2>{user?.name}</h2>
          <p>{user?.email}</p>
          <div className="links">
            {[
              "orders",
              "wishlist",
              "activity",
              "notifications",
              "assistant",
              "support",
            ].map((p) => (
              <Link key={p} to={"/" + p}>
                {p}
              </Link>
            ))}
          </div>
          <Form
            label="Save profile"
            submit={async ({ name }) => {
              if (name.trim().length < 2) throw new Error("Enter at least two characters.");
              await saveProfile(name.trim());
              notify("Profile saved");
            }}
          >
            <Field key={user?.name} name="name" label="Display name" defaultValue={user?.name}
              minLength={2} maxLength={80} autoComplete="nickname" />
          </Form>
          <button
            onClick={async () => {
              await logout();
              qc.clear();
              nav("/");
            }}
          >
            Sign out
          </button>
        </div>
        <Addresses />
      </div>
    </>
  );
}
export function Notifications() {
  const { user } = useShop();
  const r = useQuery({
    queryKey: ["notifications",user?.id],
    queryFn: () => get("/notifications"),
    refetchInterval: 5000,
  });
  return (
    <>
      <h1>Notifications</h1>
      <Push />
      {r.data?.length ? (
        r.data.map((n: any) => (
          <div className="listrow" key={n._id}>
            {n.text}
            <small>{new Date(n.createdAt).toLocaleString()}</small>
          </div>
        ))
      ) : (
        <p>No notifications yet.</p>
      )}
    </>
  );
}
