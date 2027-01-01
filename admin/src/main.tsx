import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { Moon, Sun, ExternalLink } from "lucide-react";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/poppins/600.css";
import "@fontsource/poppins/700.css";
import "../../frontend/src/style.css";
import {
  Provider,
  storefrontOrigin,
  err,
  useShop,
} from "../../frontend/src/state";
import { OrderPage } from "../../frontend/src/customer";
import AdminConsole from "./AdminConsole";
import { AdminOrderOperations } from "./AdminOrderOperations";
import { Dashboard } from "./staff";
const cache = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 10000 } },
});
const roleNames: Record<string, string> = {
  admin: "Administrator",
  dispatch: "Delivery manager",
  delivery: "Delivery partner",
  support: "Support agent",
  warehouse: "Warehouse",
};
function MainLogin() {
  const loc = useLocation(),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    storefrontOrigin()
      .then((origin) => {
        if (!active) return;
        const url = new URL("/login", origin);
        if (!["/", "/login"].includes(loc.pathname))
          url.searchParams.set(
            "staffReturn",
            loc.pathname + loc.search + loc.hash,
          );
        location.replace(url.href);
      })
      .catch((e) => setError(err(e)));
    return () => {
      active = false;
    };
  }, [loc.pathname, loc.search, loc.hash]);
  return error ? (
    <p role="alert">
      {error} <button onClick={() => location.reload()}>Retry</button>
    </p>
  ) : (
    <p role="status">Opening Fresh Shops sign-in…</p>
  );
}
function Profile() {
  const { user, logout, notify } = useShop(),
    nav = useNavigate(),
    client = useQueryClient();
  return (
    <section className="panel narrow">
      <h1>Staff account</h1>
      <p>{user?.name}</p>
      <p>{user?.email}</p>
      <p>{roleNames[user!.role]}</p>
      <button
        onClick={async () => {
          try {
            await logout();
            client.clear();
            nav("/login", { replace: true });
          } catch (e) {
            notify(err(e));
          }
        }}
      >
        Sign out
      </button>
    </section>
  );
}
function Portal() {
  const { user, ready, message } = useShop();
  const [storeUrl, setStoreUrl] = useState("");
  useEffect(() => {
    storefrontOrigin().then(setStoreUrl).catch(() => setStoreUrl(""));
  }, []);
  const loc=useLocation();
  const [dark, setDark] = useState(
    localStorage.getItem("staff-theme") === "dark",
  );
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("staff-theme", dark ? "dark" : "light");
  }, [dark]);
  const admin = user?.role === "admin";
  const home = admin ? "/admin" : "/dashboard";
  return (
    <>
      <header className="operations-bar">
        <Link className="brand" to="/">
          <img
            className="fresh-shops-logo"
            src="/images/fresh-shops-logo.jpg"
            alt="Fresh Shops home"
          />
        </Link>
        <span>Staff portal</span>
        {storeUrl && (
          <a href={storeUrl}>
            View storefront <ExternalLink size={15} />
          </a>
        )}
        {user && <Link to="/account">My account</Link>}
        <button aria-label="Switch color theme" onClick={() => setDark(!dark)}>
          {dark ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </header>
      <main className="operations-wrap">
        {!ready ? (
          <p role="status">Loading staff session…</p>
        ) : !user ? (
          <MainLogin />
        ) : (
          <Routes>
            <Route path="/login" element={<Navigate replace to={home} />} />
            <Route
              path="/"
              element={<Navigate replace to={home + loc.search} />}
            />
            <Route
              path="/admin"
              element={
                admin ? <AdminConsole /> : <Navigate replace to="/dashboard" />
              }
            />
            <Route
              path="/dashboard"
              element={admin ? <Navigate replace to="/admin" /> : <Dashboard />}
            />
            <Route
              path="/orders/:id"
              element={
                <OrderPage
                  operations={admin ? AdminOrderOperations : undefined}
                  back={home}
                />
              }
            />
            <Route path="/account" element={<Profile />} />
            <Route
              path="*"
              element={
                <section className="panel">
                  <h1>Page unavailable</h1>
                  <Link to={home}>Back to dashboard</Link>
                </section>
              }
            />
          </Routes>
        )}
      </main>
      {message && (
        <div role="status" className="toast">
          {message}
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={cache}>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "") || "/"}>
      <Provider>
        <Portal />
      </Provider>
    </BrowserRouter>
  </QueryClientProvider>,
);
