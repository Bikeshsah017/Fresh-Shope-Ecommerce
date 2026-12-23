import { useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  NavLink,
  Navigate,
  useNavigate,
  useLocation,
} from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  MapPin,
  Phone,
  Shield,
  ChevronDown,
  Search,
  UserRound,
  ShoppingBasket,
  Heart,
  Truck,
  LayoutGrid,
  Tag,
  X,
  Leaf,
  Moon,
  Sun,
  House,
  ArrowRight,
} from "lucide-react";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/poppins/600.css";
import "@fontsource/poppins/700.css";
import "./style.css";
import { Provider, useShop, get } from "./state";
import { Home, Shop, Detail } from "./Market";
import type { Product } from "@fresh/contracts";
import { VoiceSearch } from "./VoiceSearch";
import { Compared } from "./Compare";
import { lazy, Suspense } from "react";
const LocationPicker = lazy(() => import("./LocationPicker").then(m => ({default: m.LocationPicker})));
const Activity = lazy(() => import("./Extras").then(m => ({default: m.Activity})));
const AuthPage = lazy(() => import("./customer").then(m => ({default: m.AuthPage})));
const Account = lazy(() => import("./customer").then(m => ({default: m.Account})));
const Orders = lazy(() => import("./customer").then(m => ({default: m.Orders})));
const OrderPage = lazy(() => import("./customer").then(m => ({default: m.OrderPage})));
const BasketPage = lazy(() => import("./customer").then(m => ({default: m.BasketPage})));
const Checkout = lazy(() => import("./customer").then(m => ({default: m.Checkout})));
const Assistant = lazy(() => import("./customer").then(m => ({default: m.Assistant})));
const Support = lazy(() => import("./customer").then(m => ({default: m.Support})));
const Notifications = lazy(() => import("./customer").then(m => ({default: m.Notifications})));
const Addresses = lazy(() => import("./customer").then(m => ({default: m.Addresses})));
const AdminConsole = lazy(() => import("./AdminConsole"));
const Dashboard = lazy(() =>
  import("./staff").then((m) => ({ default: m.Dashboard })),
);
import { Empty } from "./ui";
const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 10000 } },
});
function Gate({
  children,
  staff = false,
  admin = false,
}: {
  children: ReactNode;
  staff?: boolean;
  admin?: boolean;
}) {
  const { user, ready } = useShop();
  const location = useLocation();
  if (!ready) return <p>Loading account…</p>;
  if (!user)
    return (
      <Navigate
        to="/login"
        state={{ from: location.pathname + location.search + location.hash }}
        replace
      />
    );
  if (admin && user.role !== "admin")
    return (
      <section className="panel narrow">
        <h1>Admin panel</h1>
        <p>
          This account has the {user.role} role. Sign out from your account and
          sign in with a Fresh Shops administrator account to view all orders
          and courier locations.
        </p>
        <Link className="primary" to="/account">
          Open my account
        </Link>
      </section>
    );
  if (staff && user.role === "customer")
    return <Navigate to="/unauthorized" replace />;
  return children;
}
function Brand() {
  return (
    <Link to="/" className="brand">
      <img
        className="fresh-shops-logo"
        src="/images/fresh-shops-logo.jpg"
        alt="Fresh Shops"
      />
    </Link>
  );
}
function Frame() {
  const { user, cart, message } = useShop(),
    nav = useNavigate(),
    location = useLocation();
  const adminView =
    location.pathname.replace(/\/$/, "") === "/admin" && user?.role === "admin";
  const routeQuery = new URLSearchParams(location.search).get("q") || "";
  const [q, Q] = useState(routeQuery),
    [focused, F] = useState(false),
    [drawer, D] = useState(false),
    [place, P] = useState(false),
    [zone, Z] = useState(localStorage.getItem("fresh-zone-np") || "Kathmandu"),
    [dark, K] = useState(localStorage.getItem("fresh-theme") === "dark");
  const term = q.trim();
  const suggestions = useQuery<Product[]>({
    queryKey: ["search-suggestions", term],
    queryFn: () => get("/products?limit=5&q=" + encodeURIComponent(term)),
    enabled: focused && !!term,
  });
  function search(value: string) {
    const query = value.trim();
    Q(query);
    F(false);
    nav(query ? "/shop?q=" + encodeURIComponent(query) : "/shop");
  }
  useEffect(() => {
    Q(routeQuery);
    F(false);
  }, [location.pathname, routeQuery]);
  useEffect(() => {
    D(false);
    P(false);
    window.scrollTo(0, 0);
  }, [location.pathname, location.search]);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("fresh-theme", dark ? "dark" : "light");
  }, [dark]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        P(false);
        D(false);
        F(false);
      }
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  const n = cart.lines.reduce((a, l) => a + l.qty, 0);
  return (
    <>
      {adminView ? (
        <div className="operations-bar">
          <Brand />
          <span>Administration</span>
          <Link to="/">
            View storefront <ArrowRight size={15} />
          </Link>
          <button aria-label="Switch color theme" onClick={() => K(!dark)}>
            {dark ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>
      ) : (
        <>
          <div className="announcement">
            <Truck size={14} /> Free delivery on orders over रु 798.40{" "}
            <span>·</span> <b>Freshness Delivered to Your Doorstep.</b>
          </div>
          <header>
            <div className="top wrap">
              <Brand />
              <button
                className="location"
                aria-label={
                  "Delivering to " + zone + ". Choose delivery location"
                }
                onClick={() => P(true)}
              >
                <MapPin size={20} />
                <span>
                  <small>Delivering to</small>
                  <b>{zone}</b>
                </span>
                <ChevronDown size={13} />
              </button>
              <form
                className="search global"
                role="search"
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget)) F(false);
                }}
                onSubmit={(e) => {
                  e.preventDefault();
                  search(q);
                }}
              >
                <button
                  className="submit-search"
                  type="submit"
                  aria-label="Search products"
                >
                  <Search size={19} />
                </button>
                <input
                  aria-label="Search groceries"
                  placeholder="Search fruits, vegetables, groceries…"
                  value={q}
                  onFocus={() => F(true)}
                  maxLength={80}
                  onChange={(e) => {
                    Q(e.target.value);
                    F(true);
                  }}
                />
                <VoiceSearch onResult={search} />
                {focused && term && !!suggestions.data?.length && (
                  <div className="suggest">
                    {suggestions.data.map((p) => (
                      <Link
                        key={p._id}
                        to={"/product/" + p.slug}
                        onClick={() => F(false)}
                      >
                        {p.image && <img src={p.image} alt="" />}
                        <span>
                          {p.name}
                          <small>{p.category}</small>
                        </span>
                        <ArrowRight size={13} />
                      </Link>
                    ))}
                  </div>
                )}
              </form>
              <Link className="accountlink" to={user ? "/account" : "/login"}>
                <UserRound size={19} />
                {user ? user.name.split(" ")[0] : "Sign in"}
              </Link>
              <button className="cartbutton" onClick={() => D(true)}>
                <ShoppingBasket size={18} />
                <span>My basket</span>
                <b>{n}</b>
              </button>
            </div>
            <div className="navborder">
              <nav className="wrap navbar">
                <Link className="allcat" to="/shop">
                  <LayoutGrid size={16} />
                  All categories
                </Link>
                <NavLink end to="/">
                  Fresh Market
                </NavLink>
                <NavLink to="/shop">Shop all</NavLink>
                <NavLink to="/offers">
                  <Tag size={15} />
                  Offers
                </NavLink>
                <Link to="/orders">My orders</Link>
                {user && !["customer", "admin"].includes(user.role) && (
                  <Link to="/dashboard">Dashboard</Link>
                )}
                <Link className="wishlink" to="/wishlist">
                  <Heart size={16} /> Wishlist
                </Link>
              </nav>
            </div>
            <nav className="service-links wrap" aria-label="Store services">
              <NavLink to="/track">
                <MapPin size={15} />
                Track order
              </NavLink>
              <NavLink to="/contact">
                <Phone size={15} />
                Contact us
              </NavLink>
              {user?.role === "admin" && (
                <NavLink to="/admin">
                  <Shield size={15} />
                  Admin panel
                </NavLink>
              )}
            </nav>
          </header>
        </>
      )}
      <main className={adminView ? "operations-wrap" : "wrap"}>
        <Suspense fallback={<p role="status">Loading page…</p>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/shop" element={<Shop />} />
          <Route path="/offers" element={<Shop offers />} />
          <Route path="/wishlist" element={<Shop saved />} />
          <Route path="/product/:slug" element={<Detail />} />
          <Route path="/compare" element={<Compared />} />
          <Route path="/cart" element={<BasketPage />} />
          {["login", "register", "forgot", "reset", "verify"].map((p) => (
            <Route key={p} path={"/" + p} element={<AuthPage />} />
          ))}
          {Object.entries({
            activity: <Activity />,
            checkout: <Checkout />,
            account: <Account />,
            addresses: <Addresses />,
            orders: <Orders />,
            "orders/:id": <OrderPage />,
            assistant: <Assistant />,
            support: <Support />,
            notifications: <Notifications />,
          }).map(([p, el]) => (
            <Route key={p} path={"/" + p} element={<Gate>{el}</Gate>} />
          ))}
          <Route
            path="/track"
            element={
              <Gate>
                <Orders tracking />
              </Gate>
            }
          />
          <Route
            path="/admin"
            element={
              <Gate admin>
                <Suspense fallback={<p>Loading admin panel...</p>}>
                  <AdminConsole />
                </Suspense>
              </Gate>
            }
          />
          <Route
            path="/dashboard"
            element={
              <Gate staff>
                <Suspense fallback={<p>Loading dashboard…</p>}>
                  <Dashboard />
                </Suspense>
              </Gate>
            }
          />
          {["about", "faq", "contact", "privacy", "terms"].map((p) => (
            <Route key={p} path={"/" + p} element={<Info page={p} />} />
          ))}
          <Route
            path="/unauthorized"
            element={<Empty title="Access restricted" />}
          />
          <Route path="*" element={<Empty title="Page not found" />} />
        </Routes>
        </Suspense>
      </main>
      {!adminView && (
        <>
          <footer>
            <div className="wrap">
              <div>
                <Brand />
                <p>Freshness Delivered to Your Doorstep.</p>
              </div>
              <div className="footlinks">
                {[
                  "about",
                  "faq",
                  "contact",
                  "privacy",
                  "terms",
                  "assistant",
                ].map((p) => (
                  <Link to={"/" + p} key={p}>
                    {p}
                  </Link>
                ))}
                <button
                  onClick={() => K(!dark)}
                  aria-label="Switch color theme"
                >
                  {dark ? <Sun size={17} /> : <Moon size={17} />}
                </button>
              </div>
            </div>
          </footer>
          <div className="mobilebar">
            <Link to="/">
              <House />
              Market
            </Link>
            <Link to="/shop">
              <LayoutGrid />
              Shop
            </Link>
            <Link to="/wishlist">
              <Heart />
              Wishlist
            </Link>
            <button onClick={() => D(true)}>
              <ShoppingBasket />
              Basket ({n})
            </button>
          </div>
        </>
      )}
      {message && (
        <div role="status" className="toast">
          <Leaf size={16} />
          {message}
        </div>
      )}
      {(drawer || place) && (
        <div
          className="scrim"
          onClick={() => {
            D(false);
            P(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={drawer ? "Basket" : "Delivery location"}
            className={drawer ? "drawer" : "modal address-picker"}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="close"
              autoFocus
              aria-label="Close dialog"
              onClick={() => {
                D(false);
                P(false);
              }}
            >
              <X size={18} />
            </button>
            <Suspense fallback={<p role="status">Loading…</p>}>
            {drawer ? (
              <BasketPage close={() => D(false)} />
            ) : (
              <LocationPicker
                confirm={(name) => {
                  Z(name);
                  localStorage.setItem("fresh-zone-np", name);
                  P(false);
                }}
              />
            )}
            </Suspense>
          </section>
        </div>
      )}
    </>
  );
}
function Info({ page }: { page: string }) {
  const copy: Record<string, [string, string]> = {
    about: [
      "About Fresh Shope",
      "Our neighborhood market brings fruit, vegetables, bakery, snacks and pantry essentials together for scheduled grocery delivery.",
    ],
    faq: [
      "Frequently asked questions",
      "Delivery costs रु 46.40, with free delivery on orders of रु 798.40 or more. Select an available delivery slot at checkout. You can cancel a confirmed order before preparation begins.",
    ],
    contact: [
      "Contact the market",
      "Open a support ticket to contact the market team about a delivery, product or return.",
    ],
    privacy: [
      "Privacy policy",
      "The market stores your account, addresses, orders and support conversations to provide service. Assigned partners can share location during an active delivery. Location records expire after one day. Calls are not recorded.",
    ],
    terms: [
      "Terms of service",
      "Prices are shown in Nepali rupees. Stock and delivery slots are confirmed at checkout. Simulated payments are for development. Return requests are reviewed by the market team.",
    ],
  };
  return (
    <section className="panel narrow">
      <h1>{copy[page][0]}</h1>
      <p>{copy[page][1]}</p>
      {page === "contact" && (
        <dl className="contact-details">
          <dt>Phone</dt>
          <dd>
            <a href="tel:+9779818178964">9818178964</a>
          </dd>
          <dt>Delivery area</dt>
          <dd>Kathmandu, Lalitpur and Bhaktapur</dd>
        </dl>
      )}
      <Link to="/support">Contact support →</Link>
    </section>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <Provider>
        <Frame />
      </Provider>
    </BrowserRouter>
  </QueryClientProvider>,
);
if (import.meta.env.PROD && "serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js").catch(() => {});
