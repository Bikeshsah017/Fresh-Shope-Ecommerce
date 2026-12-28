import flow from "../../shared/orderFlow.json";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  LayoutDashboard,
  PackagePlus,
  Receipt,
  MapPin,
  Users,
  Truck,
  Package,
  Tags,
  Warehouse,
  Wallet,
  RotateCcw,
  MessagesSquare,
  Headphones,
  ChartColumn,
  Bell,
  Settings,
  History,
  PanelLeft,
  Search,
  UserRound,
  CircleCheck,
  ChevronDown,
  BarChart3,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  CartesianGrid,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { api, get, err, rs, useShop } from "../../frontend/src/state";
import { Dashboard } from "./staff";
import { Support, Form, Field } from "../../frontend/src/customer";
import { Fleet } from "./OperationsOverview";
import { Room } from "../../frontend/src/room";
import { AdminTools } from "./AdminTools";
import "./admin.css";
const nav = [
  ["Dashboard", LayoutDashboard],
  ["Orders", Receipt],
  ["Live Deliveries", MapPin],
  ["Customers", Users],
  ["Delivery Partners", Truck],
  ["Products", Package],
  ["Categories", Tags],
  ["Inventory", Warehouse],
  ["Payments", Wallet],
  ["Refunds", RotateCcw],
  ["Messages", MessagesSquare],
  ["Support", Headphones],
  ["Analytics", ChartColumn],
  ["Notifications", Bell],
  ["Settings", Settings],
  ["Audit Logs", History],
] as const;
const {states,active:live}=flow;
const when = (v: string) =>
  v
    ? new Date(v).toLocaleString("en-GB", {
        timeZone: "Asia/Kathmandu",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
function params(values: Record<string, string>) {
  return new URLSearchParams(
    Object.entries(values).filter(([, v]) => v),
  ).toString();
}
function useRows(url: string) {
  const { user } = useShop();
  return useQuery({
    queryKey: ["admin-console", user?.id, url],
    queryFn: () => get(url),
    refetchInterval: 15000,
  });
}
function Result({ q, children }: { q: any; children: (d: any) => ReactNode }) {
  if (q.isError)
    return (
      <p role="alert">
        {err(q.error)} <button onClick={() => q.refetch()}>Retry</button>
      </p>
    );
  if (!q.data)
    return (
      <div className="skeleton" role="status" aria-label="Loading records" />
    );
  return <>{children(q.data)}</>;
}
function Grid({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return rows.length ? (
    <div className="admin-scroll">
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p>No matching records.</p>
  );
}
function Badge({ value }: { value: string }) {
  return (
    <span className="admin-badge" data-status={value}>
      {value.replaceAll("_", " ").toLowerCase()}
    </span>
  );
}
function Pages({
  p,
  total,
  move,
}: {
  p: number;
  total: number;
  move: (n: number) => void;
}) {
  return (
    <div className="admin-pager">
      <button disabled={p <= 1} onClick={() => move(p - 1)}>
        Previous
      </button>
      <span>
        Page {p} of {Math.max(1, Math.ceil(total / 20))}
      </span>
      <button disabled={p * 20 >= total} onClick={() => move(p + 1)}>
        Next
      </button>
    </div>
  );
}
function Download({ url, name }: { url: string; name: string }) {
  const { notify } = useShop();
  return (
    <button
      onClick={async () => {
        try {
          const r = await api.get(url, { responseType: "blob" }),
            a = document.createElement("a");
          a.href = URL.createObjectURL(r.data);
          a.download = name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        } catch (e) {
          notify(err(e));
        }
      }}
    >
      {name.endsWith("pdf") ? "Download PDF" : "Export CSV"}
    </button>
  );
}
function Chart({
  title,
  rows,
  x,
  y,
}: {
  title: string;
  rows: any[];
  x: string;
  y: string;
}) {
  return (
    <section className="panel">
      <h3>{title}</h3>
      {rows.length ? (
        <ResponsiveContainer width="100%" height={205}>
          <BarChart
            data={rows}
            margin={{ top: 12, right: 12, left: 0, bottom: 0 }}
          >
            <CartesianGrid
              vertical={false}
              stroke="var(--line)"
              strokeDasharray="3 5"
            />
            <XAxis
              dataKey={x}
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: "var(--muted)" }}
            />
            <YAxis
              width={54}
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: "var(--muted)" }}
            />
            <Tooltip
              cursor={{ fill: "var(--soft)" }}
              contentStyle={{
                background: "var(--paper)",
                borderColor: "var(--line)",
                borderRadius: 10,
              }}
            />
            <Bar
              dataKey={y}
              maxBarSize={50}
              fill="var(--chart-green)"
              radius={[4, 4, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <p>No records in this period.</p>
      )}
    </section>
  );
}
const metricNames: Record<string, string> = {
  buyers: "Customers ordering in period",
  repeat: "Repeat customers in period",
  orders: "Total orders",
  today: "Today’s orders",
  pending: "Pending payment",
  confirmed: "Confirmed",
  active: "Active deliveries",
  delivered: "Delivered",
  cancelled: "Cancelled",
  customers: "Customers",
  partners: "Online couriers",
  products: "Active products",
  low: "Low-stock products",
  expiring: "Expiring batches",
  refunds: "Pending refunds",
  revenue: "Delivered revenue",
  completion: "Completion rate",
};
function Overview({
  dates,
  analytics,
}: {
  dates: Record<string, string>;
  analytics: boolean;
}) {
  const [interval, I] = useState("day");
  const query = params({ ...dates, interval });
  const q = useRows("/admin/dashboard?" + query);
  return (
    <Result q={q}>
      {(d) => (
        <>
          <div className="admin-metrics">
            {(
              [
                ["revenue", Wallet],
                ["orders", Receipt],
                ["active", Truck],
                ["completion", CircleCheck],
              ] as const
            ).map(([key, Icon]) => (
              <div key={key} className={"metric-" + key}>
                <div className="metric-label">
                  <Icon size={17} />
                  <span>{metricNames[key]}</span>
                </div>
                <strong>
                  {key === "revenue"
                    ? rs(d.metrics[key])
                    : key === "completion"
                      ? d.metrics[key] + "%"
                      : d.metrics[key]}
                </strong>
              </div>
            ))}
          </div>
          <details className="metric-breakdown">
            <summary>
              <BarChart3 size={16} /> Operational metrics{" "}
              <ChevronDown size={16} />
            </summary>
            <dl>
              {Object.entries(metricNames)
                .filter(
                  ([key]) =>
                    !["revenue", "orders", "active", "completion"].includes(
                      key,
                    ),
                )
                .map(([key, label]) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>{d.metrics[key]}</dd>
                  </div>
                ))}
            </dl>
          </details>
          <div className="admin-tools">
            <label>
              Chart interval
              <select value={interval} onChange={(e) => I(e.target.value)}>
                {["day", "week", "month", "year"].map((i) => (
                  <option key={i}>{i}</option>
                ))}
              </select>
            </label>
            <Download
              url={"/admin/reports?format=pdf&" + query}
              name="market-report.pdf"
            />
          </div>
          <div className="admin-charts">
            <Chart
              title="Revenue (NPR)"
              rows={d.trend.map((r: any) => ({
                ...r,
                period: when(r._id).split(",")[0],
                sales: r.revenue / 100,
              }))}
              x="period"
              y="sales"
            />
            <Chart
              title="Order trend"
              rows={d.trend.map((r: any) => ({
                ...r,
                period: when(r._id).split(",")[0],
              }))}
              x="period"
              y="orders"
            />
            {analytics && (
              <>
                <Chart
                  title="Category performance"
                  rows={d.categories.map((v: any) => ({
                    ...v,
                    sales: v.revenue / 100,
                  }))}
                  x="_id"
                  y="sales"
                />
                <Chart
                  title="Top-selling products"
                  rows={d.products}
                  x="_id"
                  y="units"
                />
                <Chart
                  title="Payment methods"
                  rows={d.methods}
                  x="_id"
                  y="count"
                />
                <Chart
                  title="Delivery timing"
                  rows={d.deliveryPerformance}
                  x="_id"
                  y="count"
                />
                <Chart
                  title="Refund requests by status"
                  rows={d.refundStats}
                  x="_id"
                  y="count"
                />
                <Chart
                  title="Fulfilment status"
                  rows={d.statuses}
                  x="_id"
                  y="count"
                />
              </>
            )}
          </div>
          <h3>Recent orders</h3>
          <Grid
            headers={["Order", "Created (NPT)", "Status", "Total"]}
            rows={d.recent.map((o: any) => [
              <Link to={"/orders/" + o._id}>#{o._id.slice(-8)}</Link>,
              when(o.createdAt),
              <Badge value={o.status} />,
              rs(o.total, o.currency || "INR"),
            ])}
          />
        </>
      )}
    </Result>
  );
}
function PersonFilter({
  label,
  role,
  value,
  change,
}: {
  label: string;
  role: string;
  value: string;
  change: (v: string) => void;
}) {
  const [search, setSearch] = useState("");
  const q = useRows("/admin/people-options?" + params({ role, q: search }));
  return (
    <fieldset>
      <legend>{label}</legend>
      <input
        aria-label={"Search " + label.toLowerCase() + " names"}
        value={search}
        placeholder="Search names"
        onChange={(e) => setSearch(e.target.value)}
      />
      <select
        aria-label={label}
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        <option value="">All</option>
        {value && !q.data?.some((s: any) => s._id === value) && (
          <option value={value}>{value}</option>
        )}
        {q.data?.map((s: any) => (
          <option key={s._id} value={s._id}>
            {s.name}
          </option>
        ))}
      </select>
    </fieldset>
  );
}
function OrderTable({
  dates,
  search,
  customer,
  partner,
  initialStatus,
  payments = false,
}: {
  dates: Record<string, string>;
  search: string;
  customer?: string;
  partner?: string;
  initialStatus?: string;
  payments?: boolean;
}) {
  const [page, P] = useState(1),
    [status, S] = useState(initialStatus || ""),
    [paid, Y] = useState(""),
    [store, T] = useState(""),
    [courier, C] = useState(partner || ""),
    [buyer, B] = useState(customer || ""),
    [sort, O] = useState("newest");
  const stores = useRows("/stores");
  const f = params({
    ...dates,
    q: search,
    status,
    paid,
    store,
    partner: courier,
    customer: buyer,
    sort,
  });
  const q = useRows(
    "/admin/" + (payments ? "payments" : "orders") + "?" + f + "&page=" + page,
  );
  function filter(update: (v: string) => void, v: string) {
    P(1);
    update(v);
  }
  return (
    <>
      <div className="admin-tools">
        <label>
          Status
          <select value={status} onChange={(e) => filter(S, e.target.value)}>
            <option value="">All statuses</option>
            {states.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Payment
          <select value={paid} onChange={(e) => filter(Y, e.target.value)}>
            <option value="">All payments</option>
            <option value="paid">Paid</option>
            <option value="unpaid">Unpaid</option>
          </select>
        </label>
        <label>
          Store
          <select value={store} onChange={(e) => filter(T, e.target.value)}>
            <option value="">All stores</option>
            {stores.data?.map((s: any) => (
              <option key={s.code} value={s.code}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <PersonFilter
          label="Partner"
          role="delivery"
          value={courier}
          change={(v) => filter(C, v)}
        />
        <PersonFilter
          label="Customer"
          role="customer"
          value={buyer}
          change={(v) => filter(B, v)}
        />
        <label>
          Sort
          <select value={sort} onChange={(e) => filter(O, e.target.value)}>
            {["newest", "oldest", "highest", "lowest"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <Download url={"/admin/reports?format=csv&" + f} name="orders.csv" />
      </div>
      <Result q={q}>
        {(d) => (
          <>
            <Grid
              headers={[
                "Order / customer",
                "Created (NPT)",
                "Units",
                "Amount",
                "Payment",
                "Status",
                ...(payments
                  ? ["Transaction", "Payment date", "Refund", "Refund amount"]
                  : ["Courier"]),
                "ETA (NPT)",
                "Actions",
              ]}
              rows={d.rows.map((r: any) => [
                <>
                  <b>#{r.ref.slice(-8)}</b>
                  <small>{r.name || "Unavailable"}</small>
                </>,
                when(r.createdAt),
                r.units,
                rs(r.total, r.currency),
                r.method + " · " + (r.paid ? "Paid" : "Unpaid"),
                <Badge value={r.status} />,
                ...(payments
                  ? [
                      r.paymentId || "—",
                      when(r.paidAt),
                      r.refund || "None",
                      rs(r.refund === "REFUNDED" ? r.total : 0, r.currency),
                    ]
                  : [r.partnerName || "Unassigned"]),
                when(r.estimatedArrival),
                <>
                  <Link to={"/orders/" + r._id}>View order details</Link>
                  {live.includes(r.status) && (
                    <Link to={"/orders/" + r._id + "#delivery-map"}>
                      View live location
                    </Link>
                  )}
                </>,
              ])}
            />
            <Pages p={page} total={d.total} move={P} />
          </>
        )}
      </Result>
    </>
  );
}
function CustomerContact({
  id,
  maskedEmail,
}: {
  id: string;
  maskedEmail: string;
}) {
  const [contact, setContact] = useState<{
    email: string;
    addresses: {
      _id: string;
      label: string;
      line: string;
      city?: string;
      postcode: string;
    }[];
  } | null>(null);
  if (!contact)
    return (
      <>
        <p>{maskedEmail}</p>
        <Form
          label="View contact and delivery addresses"
          submit={async (v) =>
            setContact(
              (
                await api.post("/admin/customers/" + id + "/contact", {
                  reason: v.reason,
                })
              ).data.data,
            )
          }
        >
          <Field name="reason" label="Reason for access" minLength={4} />
        </Form>
      </>
    );
  return (
    <>
      <p>{contact.email}</p>
      <h4>Saved delivery addresses</h4>
      {contact.addresses.length ? (
        <ul>
          {contact.addresses.map((a) => (
            <li key={a._id}>
              <b>{a.label}</b>{" "}
              {[a.line, a.city, a.postcode].filter(Boolean).join(", ")}
            </li>
          ))}
        </ul>
      ) : (
        <p>No saved delivery addresses.</p>
      )}
      <button onClick={() => setContact(null)}>Hide contact details</button>
    </>
  );
}
function People({
  partner,
  search,
  open,
}: {
  partner: boolean;
  search: string;
  open: (k: string, v: string) => void;
}) {
  const [p, P] = useState(1),
    [selected, S] = useState("");
  const { notify } = useShop();
  const q = useRows(
    "/admin/" +
      (partner ? "delivery-partners" : "customers") +
      "?" +
      params({ q: search, page: String(p) }),
  );
  const detail = useQuery({
    queryKey: ["admin-customer", selected],
    enabled: !!selected && !partner,
    queryFn: () => get("/admin/customers/" + selected),
  });
  return (
    <>
      {partner && (
        <details>
          <summary>Add delivery partner</summary>
          <Form
            label="Create delivery account"
            submit={async (v) => {
              await api.post("/admin/delivery-partners", {
                ...v,
                businessPhone: v.businessPhone || undefined,
              });
              notify("Courier account created");
              await q.refetch();
            }}
          >
            <Field name="name" label="Name" />
            <Field name="email" label="Account email" type="email" />
            <Field
              name="businessPhone"
              label="Business phone (optional)"
              required={false}
            />
            <Field
              name="password"
              label="Initial password"
              type="password"
              minLength={12}
            />
          </Form>
        </details>
      )}
      <Result q={q}>
        {(d) => (
          <>
            <Grid
              headers={[
                "Name / ID",
                "Account email",
                partner ? "Verification" : "Registered",
                partner ? "Deliveries" : "Orders",
                partner ? "Earnings" : "Purchases",
                "Status",
                "Actions",
              ]}
              rows={d.rows.map((u: any) => [
                <>
                  {u.profileImage && (
                    <img width={32} src={u.profileImage} alt="" />
                  )}
                  <b>{u.name}</b>
                  <small>{u._id}</small>
                </>,
                <>
                  {u.email}
                  {partner && (
                    <small>
                      {u.businessPhone || "Business phone unavailable"}
                    </small>
                  )}
                </>,
                partner
                  ? u.verified
                    ? "Verified"
                    : "Unverified"
                  : when(u.createdAt),
                partner
                  ? (u.stats.active || 0) +
                    " active · " +
                    (u.stats.completed || 0) +
                    " completed"
                  : u.stats.orders || 0,
                rs(partner ? u.earnings : u.stats.purchases || 0),
                partner
                  ? u.online
                    ? "Online"
                    : "Offline"
                  : u.restricted
                    ? "Restricted"
                    : "Active",
                <>
                  <button
                    onClick={() =>
                      open(partner ? "partner" : "customer", u._id)
                    }
                  >
                    Order history
                  </button>
                  {!partner && (
                    <button onClick={() => S(u._id)}>Customer details</button>
                  )}
                  <button
                    onClick={async () => {
                      if (
                        !window.confirm(
                          "Update account status for " + u.name + "?",
                        )
                      )
                        return;
                      try {
                        await api.patch(
                          "/admin/people/" + u._id,
                          partner
                            ? { online: !u.online }
                            : { restricted: !u.restricted },
                        );
                        await q.refetch();
                        notify("Account updated");
                      } catch (e) {
                        notify(err(e));
                      }
                    }}
                  >
                    {partner
                      ? u.online
                        ? "Set offline"
                        : "Set online"
                      : u.restricted
                        ? "Restore"
                        : "Restrict"}
                  </button>
                </>,
              ])}
            />
            <Pages p={p} total={d.total} move={P} />
          </>
        )}
      </Result>
      {selected && !partner && (
        <Result q={detail}>
          {(u) => (
            <section className="panel">
              <h3>{u.name}</h3>
              <p>
                {u.restricted ? "Restricted" : "Active"} · Registered{" "}
                {when(u.createdAt)}
              </p>
              <CustomerContact key={u.id} id={u.id} maskedEmail={u.email} />
              <h4>Recent orders</h4>
              <Grid
                headers={["Order", "Status", "Total"]}
                rows={u.orders.map((o: any) => [
                  <Link to={"/orders/" + o._id}>{o._id}</Link>,
                  o.status,
                  rs(o.total, o.currency || "INR"),
                ])}
              />
              <h4>Support history</h4>
              <Grid
                headers={["Subject", "Status", "Priority"]}
                rows={u.tickets.map((t: any) => [
                  t.subject,
                  t.status,
                  t.priority,
                ])}
              />
              <button onClick={() => S("")}>Close details</button>
            </section>
          )}
        </Result>
      )}
    </>
  );
}
function Inbox() {
  const [page, P] = useState(1),
    q = useRows("/admin/notifications?page=" + page),
    cache = useQueryClient(),
    { notify } = useShop();
  return (
    <Result q={q}>
      {(d) => (
        <>
          <Grid
            headers={["Notification", "Time", "Read status"]}
            rows={d.rows.map((r: any) => [
              r.text,
              when(r.createdAt),
              <button
                onClick={async () => {
                  try {
                    await api.patch("/admin/notifications/" + r._id, {
                      read: !r.read,
                    });
                    await cache.invalidateQueries({
                      queryKey: ["admin-console"],
                    });
                  } catch (e) {
                    notify(err(e));
                  }
                }}
              >
                {r.read ? "Mark unread" : "Mark read"}
              </button>,
            ])}
          />
          <Pages p={page} total={d.total} move={P} />
        </>
      )}
    </Result>
  );
}
function Records({ tab }: { tab: string }) {
  const endpoint: Record<string, string> = {
    Categories: "/admin/categories",
    "Audit Logs": "/audit",
    Messages: "/admin/conversations",
  };
  const q = useRows(endpoint[tab]);
  const [room, R] = useState("");
  return (
    <Result q={q}>
      {(rows) => (
        <>
          {tab === "Messages" ? (
            <>
              {rows.map((r: any) => (
                <button key={r.room} onClick={() => R(r.room)}>
                  {r.name} · {r.unread} unread
                </button>
              ))}
              {!rows.length && <p>No assigned conversations.</p>}
              {room && <Room key={room} room={room} />}
            </>
          ) : tab === "Categories" ? (
            <>
              <Grid
                headers={["Category", "Products"]}
                rows={rows.map((r: any) => [r._id, r.products])}
              />
              <Form
                label="Rename category"
                submit={async (v) => {
                  if (
                    !window.confirm("Rename this category across its products?")
                  )
                    return;
                  await api.patch("/admin/categories", v);
                  await q.refetch();
                }}
              >
                <label>
                  Category
                  <select name="from">
                    {rows.map((r: any) => (
                      <option key={r._id}>{r._id}</option>
                    ))}
                  </select>
                </label>
                <Field name="to" label="New category name" />
              </Form>
            </>
          ) : (
            <Grid
              headers={["Action", "Time (NPT)", "Actor", "Record"]}
              rows={rows.map((r: any) => [
                r.action,
                when(r.createdAt),
                String(r.actor || "System"),
                r.target,
              ])}
            />
          )}
        </>
      )}
    </Result>
  );
}
function Inventory() {
  const [p, P] = useState(1),
    q = useRows("/admin/inventory?page=" + p);
  return (
    <>
      <Dashboard section="Inventory" />
      <Result q={q}>
        {(d) => (
          <>
            <h3>Stock by store and batch</h3>
            <Grid
              headers={["Product", "Store", "Batch", "Quantity", "Expires"]}
              rows={d.rows.map((r: any) => [
                r.name,
                r.store,
                r.code,
                r.qty,
                when(r.expires),
              ])}
            />
            <Pages p={p} total={d.total} move={P} />
            <h3>Recent stock adjustments</h3>
            <Grid
              headers={["Movement", "Batch ID", "When"]}
              rows={d.movements.map((r: any) => [
                r.action,
                r.target,
                when(r.createdAt),
              ])}
            />
          </>
        )}
      </Result>
    </>
  );
}
export default function AdminConsole() {
  const [url, U] = useSearchParams(),
    [collapsed, C] = useState(false),
    [search, S] = useState(url.get("q") || ""),
    [from, F] = useState(""),
    [to, T] = useState("");
  const { user, socket } = useShop(),
    cache = useQueryClient();
  const notices = useRows("/admin/notifications?page=1");
  const view = url.get("view") || "Dashboard",
    dates = { from, to },
    q = url.get("q") || "";
  useEffect(() => {
    const refresh = () => {
      void cache.invalidateQueries({ queryKey: ["admin-console"] });
    };
    socket?.on("notification", refresh);
    return () => {
      socket?.off("notification", refresh);
    };
  }, [socket, cache]);
  function go(view: string, extra: Record<string, string> = {}) {
    U({ view, ...extra });
    S(extra.q || "");
  }
  return (
    <div className={"admin-layout " + (collapsed ? "compact" : "")}>
      <aside className="admin-side">
        <button
          aria-label="Toggle admin sidebar"
          aria-expanded={!collapsed}
          onClick={() => C(!collapsed)}
        >
          <PanelLeft /> <span>Administration</span>
        </button>
        <nav aria-label="Administration">
          {nav.map(([name, Icon]) => (
            <button
              aria-label={name}
              title={name}
              aria-current={name === view ? "page" : undefined}
              key={name}
              onClick={() => go(name)}
            >
              <Icon size={17} />
              <span>{name}</span>
            </button>
          ))}
        </nav>
      </aside>
      <div className="admin-main">
        <header className="admin-head">
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              go(
                ["Customers", "Delivery Partners", "Payments"].includes(view)
                  ? view
                  : "Orders",
                { q: search.trim() },
              );
            }}
          >
            <Search size={17} />
            <input
              aria-label="Find an order"
              placeholder="Search orders or customers"
              value={search}
              onChange={(e) => S(e.target.value)}
            />
            <button>Search</button>
          </form>
          <button
            aria-label="Open notifications"
            onClick={() => go("Notifications")}
          >
            <Bell size={17} />
            <span className="notice-count">{notices.data?.unread || 0}</span>
          </button>
          <details>
            <summary aria-label="Admin profile">
              <UserRound size={16} /> {user?.name} <ChevronDown size={14} />
            </summary>
            <Link to="/account">Account details</Link>
            <button
              onClick={() =>
                document
                  .querySelector<HTMLButtonElement>(
                    '[aria-label="Switch color theme"]',
                  )
                  ?.click()
              }
            >
              Switch theme
            </button>
          </details>
        </header>
        <motion.section
          key={view}
          initial={{ opacity: 0.6 }}
          animate={{ opacity: 1 }}
        >
          <div
            className={
              "admin-titlebar " + (view === "Dashboard" ? "overview-title" : "")
            }
          >
            <h1>{view}</h1>
            {view === "Dashboard" && (
              <>
              <time>
                {new Intl.DateTimeFormat("en-GB", {
                  timeZone: "Asia/Kathmandu",
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                }).format(new Date())}{" "}
                &middot; Kathmandu
              </time>
              <div className="admin-shortcuts">
                <button onClick={() => go("Orders")}><Receipt size={16}/>Manage orders</button>
                <button onClick={() => go("Products")}><PackagePlus size={16}/>Add product</button>
                <button onClick={() => go("Live Deliveries")}><MapPin size={16}/>Track deliveries</button>
              </div>
              </>
            )}
          </div>
          {["Dashboard", "Orders", "Analytics", "Payments"].includes(view) && (
            <div className="admin-tools">
              <label>
                From
                <input
                  type="date"
                  max={to || undefined}
                  value={from}
                  onChange={(e) => F(e.target.value)}
                />
              </label>
              <label>
                Through
                <input
                  type="date"
                  min={from || undefined}
                  value={to}
                  onChange={(e) => T(e.target.value)}
                />
              </label>
              {(from || to) && (
                <button type="button" onClick={() => {F(""); T("");}}>Clear dates</button>
              )}
            </div>
          )}
          {["Dashboard", "Analytics"].includes(view) && (
            <Overview dates={dates} analytics={view === "Analytics"} />
          )}
          {["Orders", "Payments"].includes(view) && (
            <OrderTable
              key={url.toString() + from + to}
              dates={dates}
              payments={view === "Payments"}
              initialStatus={url.get("status") || ""}
              search={q}
              customer={url.get("customer") || ""}
              partner={url.get("partner") || ""}
            />
          )}
          {view === "Live Deliveries" && (
            <>
              <Fleet />
              <button onClick={() => go("Orders", { status: "PACKED" })}>
                Pending assignments
              </button>
            </>
          )}
          {["Customers", "Delivery Partners"].includes(view) && (
            <People
              key={view + q}
              partner={view === "Delivery Partners"}
              search={q}
              open={(k, v) => go("Orders", { [k]: v })}
            />
          )}
          {view === "Notifications" && <Inbox />}
          {["Categories", "Audit Logs", "Messages"].includes(view) && (
            <Records key={view} tab={view} />
          )}
          {view === "Products" && <Dashboard section="Catalog" />}
          {view === "Inventory" && <Inventory />}
          {view === "Support" && <Support />}
          {view === "Refunds" && <AdminTools refundsOnly />}
          {view === "Settings" && (
            <>
              <Dashboard section="Staff" />
              <Dashboard section="Integrations" />
              <AdminTools />
            </>
          )}
        </motion.section>
      </div>
    </div>
  );
}
