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
import "./storefront.css";
import { CategoryMenu } from "./CategoryMenu";
import { Provider, useShop, get, productImageUrl } from "./state";
import { Home, Shop, Detail } from "./Market";
import type { Product } from "@fresh/contracts";
import { LocationPicker } from "./LocationPicker";
import { VoiceSearch } from "./VoiceSearch";
import { Compared } from "./Compare";
import { Activity } from "./Extras";
import {
  AuthPage,
  Account,
  Orders,
  OrderPage,
  BasketPage,
  Checkout,
  Assistant,
  Support,
  Notifications,
  Addresses,
} from "./customer";
import { Empty } from "./ui";
const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 10000 } },
});
function Gate({ children }: { children: ReactNode }) {
  const { user, ready } = useShop();
  if (!ready) return <p>Loading account…</p>;
  if (!user)
    return (
      <Navigate
        to="/login"
        state={{ from: window.location.pathname + window.location.search + window.location.hash }}
        replace
      />
    );
  return children;
}
function StaffBookmark() {
  const url =
    import.meta.env.VITE_ADMIN_URL ||
    (import.meta.env.DEV
      ? location.protocol + "//" + location.hostname + ":5174"
      : "");
  useEffect(() => {
    if (url) {
      const destination = new URL(url);
      destination.pathname = location.pathname.startsWith("/dashboard")
        ? "/dashboard"
        : "/admin";
      destination.search = location.search;
      location.replace(destination.href);
    }
  }, [url]);
  return (
    <section className="panel narrow">
      <h1>Staff portal moved</h1>
      <p>
        {url
          ? "Opening the staff portal…"
          : "Use your organization's staff portal address."}
      </p>
      <Link to="/">Return to shop</Link>
    </section>
  );
}
function Brand() {
  return (
    <Link to="/" className="brand" aria-label="Fresh Shops home">
      <span className="brand-symbol">
        <img src="/images/fresh-shops-logo.jpg" alt="" />
      </span>
      <span>
        Fresh<span>Shops</span>
      </span>
    </Link>
  );
}
function Frame() {
  const { user, cart, message } = useShop(),
    nav = useNavigate(),
    location = useLocation();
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
      <div className="market-strip">
        <div className="wrap">
          <span>
            <Truck size={16} />
            Free delivery from <strong>रु 798.40</strong>
          </span>
          <nav className="service-links" aria-label="Store services">
            <NavLink to="/track">
              <MapPin size={15} />
              Track order
            </NavLink>
            <NavLink to="/contact">
              <Phone size={15} />
              Contact us
            </NavLink>
          </nav>
        </div>
      </div>
      <header>
        <div className="top wrap">
          <Brand />
          <button
            className="location"
            aria-label={"Delivering to " + zone + ". Choose delivery location"}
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
              placeholder="Search fresh groceries…"
              value={q}
              onFocus={() => F(true)}
              maxLength={80}
              onChange={(e) => {
                Q(e.target.value);
                F(true);
              }}
            />
            {q && (
              <button
                type="button"
                className="clear-search"
                aria-label="Clear search"
                onClick={(event) => {
                  Q("");
                  event.currentTarget.form?.querySelector("input")?.focus();
                }}
              >
                <X size={16} />
              </button>
            )}
            <VoiceSearch onResult={search} />
            {focused && term && !suggestions.data?.length && (
              <div className="suggest search-feedback" role="status">
                {suggestions.isFetching
                  ? "Searching…"
                  : suggestions.error
                    ? "Suggestions unavailable. Press Enter to search."
                    : "No matches. Try another product."}
              </div>
            )}
            {focused && term && !!suggestions.data?.length && (
              <div className="suggest">
                {suggestions.data.map((p) => (
                  <Link
                    key={p._id}
                    to={"/product/" + p.slug}
                    onClick={() => F(false)}
                  >
                    {p.image && <img src={productImageUrl(p.image)} alt="" />}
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
            <span>{user ? user.name.split(" ")[0] : "Sign in"}</span>
          </Link>
          <button className="cartbutton" onClick={() => D(true)}>
            <ShoppingBasket size={18} />
            <span>My basket</span>
            <b>{n}</b>
          </button>
        </div>
        <div className="navborder">
          <nav className="wrap navbar">
            <CategoryMenu />
            <NavLink end to="/">
              Fresh Market
            </NavLink>
            <NavLink to="/shop">Shop all</NavLink>
            <NavLink to="/offers">
              <Tag size={15} />
              Offers
            </NavLink>
            <NavLink to="/orders">My orders</NavLink>
            <NavLink className="wishlink" to="/wishlist">
              <Heart size={16} /> Wishlist
            </NavLink>
          </nav>
        </div>
      </header>
      <main className="wrap">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/shop" element={<Shop />} />
          <Route path="/offers" element={<Shop offers />} />
          <Route path="/wishlist" element={<Shop saved />} />
          <Route path="/product/:slug" element={<Detail />} />
          <Route path="/compare" element={<Compared />} />
          <Route path="/cart" element={<BasketPage />} />
          <Route
            path="/register"
            element={<Navigate replace to="/login?mode=signup" />}
          />
          {["login", "forgot", "reset", "verify"].map((p) => (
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
          <Route path="/admin/*" element={<StaffBookmark />} />
          <Route path="/dashboard" element={<StaffBookmark />} />
          {["about", "faq", "contact", "privacy", "terms"].map((p) => (
            <Route key={p} path={"/" + p} element={<Info page={p} />} />
          ))}
          <Route
            path="/unauthorized"
            element={<Empty title="Access restricted" />}
          />
          <Route path="*" element={<Empty title="Page not found" />} />
        </Routes>
      </main>

      <footer>
        <div className="wrap">
          <div>
            <Brand />
            <p>Freshness Delivered to Your Doorstep.</p>
          </div>
          <div className="footlinks">
            {["about", "faq", "contact", "privacy", "terms", "assistant"].map(
              (p) => (
                <Link to={"/" + p} key={p}>
                  {p}
                </Link>
              ),
            )}
            <button onClick={() => K(!dark)} aria-label="Switch color theme">
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </div>
      </footer>
      <div className="mobilebar">
        <NavLink to="/">
          <House />
          Market
        </NavLink>
        <NavLink to="/shop">
          <LayoutGrid />
          Shop
        </NavLink>
        <NavLink to="/wishlist">
          <Heart />
          Wishlist
        </NavLink>
        <button onClick={() => D(true)}>
          <ShoppingBasket />
          Basket ({n})
        </button>
      </div>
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
            {drawer ? (
              <BasketPage close={() => D(false)} />
            ) : (
              <LocationPicker
                confirm={(name) => {
                  Z(name);
                  localStorage.setItem("fresh-zone-np", name);
                  window.dispatchEvent(new Event("fresh-address-confirmed"));
                  P(false);
                }}
              />
            )}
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
