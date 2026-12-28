import { StaffRoles } from "./StaffRoles";
import flow from "../../shared/orderFlow.json";
import { Waste } from "../../frontend/src/Fulfillment";
import { Fleet, SalesMix } from "./OperationsOverview";
import { CatalogEditor } from "./CatalogEditor";
import { AdminTools } from "./AdminTools";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { useShop, api, get, rs } from "../../frontend/src/state";
import { Form, Field, Support } from "../../frontend/src/customer";
import { useProducts } from "../../frontend/src/Market";
export function Dashboard({ section }: { section?: string } = {}) {
  const { user, notify } = useShop();
  const role = user?.role;
  const [selectedTab, T] = useState("Orders");
  const tab = section || selectedTab;
  const [search, setSearch] = useState("");
  const orders = useQuery({
    queryKey: ["staff-orders", user?.id, role],
    queryFn: () => get("/orders"),
    enabled: !section,
    refetchInterval: 5000,
  });
  const stores = useQuery({
    queryKey: ["stores"],
    queryFn: () => get("/stores"),
    enabled: tab === "Inventory",
  });
  const [stockLocation, setStockLocation] = useState("");
  const store = stockLocation || stores.data?.[0]?.code || "market";
  const analytics = useQuery({
    queryKey: ["analytics", store],
    queryFn: () => get("/analytics?store=" + encodeURIComponent(store)),
    enabled: ["admin", "warehouse"].includes(role || ""),
  });
  const partners = useQuery({
    queryKey: ["partners"],
    queryFn: () => get("/partners"),
    enabled: role === "admin" || role === "dispatch",
  });
  const integrations = useQuery({
    queryKey: ["integrations"],
    queryFn: () => get("/integrations"),
  });
  const products = useProducts(store);
  if (role === "support") return <Support />;
  const a = analytics.data;
  const tabs =
    role === "delivery"
      ? ["Orders", "Availability"]
      : role === "admin"
        ? [
            "Orders",
            "Inventory",
            "Catalog",
            "Staff",
            "Integrations",
            "Administration",
            "Active deliveries",
            "Sales breakdown",
          ]
        : role === "dispatch"
          ? ["Orders", "Active deliveries"]
          : ["Orders", "Inventory", "Active deliveries"];
  const content = (
    <>
      {tab === "Orders" && (
        <>
          {orders.isLoading && <p>Loading orders...</p>}
          {orders.isError && <p role="alert">Could not load orders.</p>}
          {orders.data?.length === 0 && <p>No orders to display.</p>}
          <label>
            Find an order
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Order number or status"
            />
          </label>
          {orders.data
            ?.filter((o: any) =>
              (o._id + " " + o.status.replaceAll("_", " "))
                .toLowerCase()
                .includes(search.trim().toLowerCase()),
            )
            .map((o: any) => {
              const next: Record<string, string> = flow.next;
              const status = next[o.status];
              const permitted =
                role === "delivery"
                  ? ["PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"]
                  : role === "admin"
                    ? ["PREPARING", "PACKED", "PARTNER_ASSIGNED"]
                    : role === "dispatch"
                      ? ["PARTNER_ASSIGNED"]
                      : ["PREPARING", "PACKED"];
              return (
                <div className="ticket" key={o._id}>
                  <Link to={"/orders/" + o._id}>
                    <b>Order #{o._id.slice(-6)} ↗</b>
                  </Link>
                  <p>
                    {o.status} · {rs(o.total, o.currency || "INR")}
                  </p>
                  {role === "admin" && (
                    <>
                      <p>
                        {o.address.line}, {o.address.postcode}
                      </p>
                      <p>{o.slotLabel}</p>
                      <Link to={"/orders/" + o._id}>View order details</Link>
                      {flow.active.includes(o.status) && (
                        <p>
                          <Link to={"/orders/" + o._id + "#delivery-map"}>
                            View live location
                          </Link>
                        </p>
                      )}
                    </>
                  )}
                  {o.status === "PARTNER_ASSIGNED" &&
                    role === "delivery" &&
                    !o.accepted && (
                      <Form
                        label="Respond to assignment"
                        submit={async (v) => {
                          await api.post("/orders/" + o._id + "/assignment", {
                            accept: v.choice === "Accept",
                          });
                          await orders.refetch();
                        }}
                      >
                        <label>
                          Assignment
                          <select name="choice">
                            <option>Accept</option>
                            <option>Reject</option>
                          </select>
                        </label>
                      </Form>
                    )}
                  {(role === "admin" || role === "dispatch") &&
                    o.status === "PACKED" && (
                      <Form
                        label="Assign least-loaded partner"
                        submit={async () => {
                          await api.post("/orders/" + o._id + "/auto-assign");
                          await orders.refetch();
                        }}
                      />
                    )}
                  {role === "delivery" && flow.active.includes(o.status) && (
                    <Form
                      label="Report failed delivery"
                      submit={async () => {
                        if (
                          !window.confirm(
                            "Report a failed delivery and stop tracking this order?",
                          )
                        )
                          return;
                        await api.post("/orders/" + o._id + "/status", {
                          status: "DELIVERY_FAILED",
                        });
                        await orders.refetch();
                      }}
                    />
                  )}
                  {permitted.includes(status) &&
                    (status !== "PICKED_UP" || o.accepted) && (
                      <Form
                        label={
                          status === "PICKED_UP"
                            ? "Confirm pickup"
                            : status === "OUT_FOR_DELIVERY"
                              ? "Start delivery"
                              : status === "DELIVERED"
                                ? "Complete delivery"
                                : status.replaceAll("_", " ")
                        }
                        submit={async (v) => {
                          await api.post("/orders/" + o._id + "/status", {
                            ...v,
                            status,
                          });
                          await orders.refetch();
                        }}
                      >
                        {status === "PARTNER_ASSIGNED" && (
                          <label>
                            Delivery partner
                            <select required name="partner">
                              {partners.data?.map((p: any) => (
                                <option key={p._id} value={p._id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        {status === "DELIVERED" && (
                          <Field name="code" label="Customer delivery code" />
                        )}
                      </Form>
                    )}
                </div>
              );
            })}
          {a && a.sales.length > 0 && (
            <>
              <h3>Delivered sales (रु)</h3>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart
                  data={a.sales.map((d: any) => ({
                    day: d._id,
                    sales: d.value / 100,
                  }))}
                >
                  <XAxis dataKey="day" />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="sales" fill="#276c40" />
                </BarChart>
              </ResponsiveContainer>
            </>
          )}
        </>
      )}
      {tab === "Inventory" && <Waste store={store} />}
      {tab === "Inventory" && (
        <>
          <p>
            {a?.lowStock.length || 0} low-stock products · {a?.expiring || 0}{" "}
            expiring batches
          </p>
          <Form
            label="Adjust inventory"
            submit={async (v) => {
              await api.post("/inventory", {
                ...v,
                delta: Number(v.delta),
              });
              notify("Inventory updated");
              await analytics.refetch();
              await products.refetch();
            }}
          >
            <label>
              Product
              <select name="product">
                {products.data?.map((p) => (
                  <option value={p._id} key={p._id}>
                    {p.name} · {p.sku} · {p.stock} available
                  </option>
                ))}
              </select>
            </label>
            <label>
              Stock location
              <select
                name="store"
                required
                value={store}
                onChange={(e) => setStockLocation(e.target.value)}
              >
                {stores.data?.map((s: any) => (
                  <option value={s.code} key={s.code}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <Field name="code" label="Batch code" />
            <Field name="expires" type="date" label="Batch expiry" />
            <Field name="delta" type="number" label="Quantity adjustment" />
          </Form>
        </>
      )}
      {tab === "Catalog" && <CatalogEditor />}
      {tab === "Staff" && <StaffRoles />}
      {tab === "Availability" && (
        <Form
          label="Save availability"
          submit={async (v) => {
            await api.post("/availability", { online: v.online === "yes" });
            notify("Availability saved");
          }}
        >
          <label>
            Available for assignment
            <select name="online">
              <option value="yes">Online</option>
              <option value="no">Offline</option>
            </select>
          </label>
        </Form>
      )}
      {tab === "Administration" && <AdminTools />}
      {tab === "Active deliveries" && <Fleet />}
      {tab === "Sales breakdown" && <SalesMix />}
      {tab === "Integrations" &&
        Object.entries(integrations.data || {}).map(([k, v]) => (
          <p className="between" key={k}>
            {k}
            <b>{String(v)}</b>
          </p>
        ))}
    </>
  );
  if (section) return content;
  return (
    <>
      <div className="crumb">Operations / {role}</div>
      <h1>
        {role === "admin"
          ? "Market administration"
          : role === "warehouse"
            ? "Warehouse"
            : role === "dispatch"
              ? "Delivery management"
              : "Delivery partner"}
      </h1>
      {a && (
        <div className="metrics">
          {[
            ["Delivered revenue", rs(a.revenue)],
            ["Orders", a.orders],
            ["Customers", a.customers],
            ["Active deliveries", a.deliveries],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
      )}
      <div className="dashboard">
        <aside>
          {tabs.map((t) => (
            <button
              className={tab === t ? "selected" : ""}
              key={t}
              onClick={() => T(t)}
            >
              {t}
            </button>
          ))}
        </aside>
        <section className="panel">
          <h2>{tab}</h2>
          {content}
        </section>
      </div>
    </>
  );
}
