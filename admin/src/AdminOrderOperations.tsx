import flow from "../../shared/orderFlow.json";
import { Link } from "react-router-dom";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  api,
  get,
  err,
  rs,
  useShop,
  productImageUrl,
} from "../../frontend/src/state";
import { Form, Field } from "../../frontend/src/customer";
export function AdminOrderOperations({
  order: o,
  refresh,
}: {
  order: any;
  refresh: () => Promise<unknown>;
}) {
  const { user, notify } = useShop();
  const detail = useQuery({
    queryKey: ["admin-order", user?.id, o._id, o.status, o.partner],
    queryFn: () => get("/admin/orders/" + o._id),
  });
  const assignable = ["PACKED", "PARTNER_ASSIGNED"].includes(o.status);
  const partners = useQuery({
    queryKey: ["order-partners", user?.id],
    queryFn: () => get("/partners"),
    enabled: assignable,
  });
  const slots = useQuery<{ _id: string; store: string; label: string }[]>({
    queryKey: ["slots"],
    queryFn: () => get("/slots"),
    enabled: o.status === "DELIVERY_FAILED",
    refetchInterval: o.status === "DELIVERY_FAILED" ? 30000 : false,
  });
  const [contact, setContact] = useState<Record<string, string> | null>(null);
  const next = ["CONFIRMED", "PREPARING"].includes(o.status)
    ? (flow.next as Record<string, string>)[o.status]
    : undefined;
  async function change(path: string, data?: any) {
    await api.post("/orders/" + o._id + "/" + path, data);
    await refresh();
    notify("Order updated");
  }
  const d = detail.data;
  return (
    <section className="panel">
      <h2>Order management</h2>
      {o.status === "DELIVERY_FAILED" && (
        <Form
          label="Return to dispatch"
          submit={async (v) => {
            if (
              window.confirm(
                "Confirm that the packed goods are ready for another delivery attempt.",
              )
            )
              await change("retry-delivery", { slot: v.slot || undefined });
          }}
        >
          <label>
            Retry delivery slot
            <select
              name="slot"
              required={!!o.slotEnd && Date.parse(o.slotEnd) <= Date.now()}
            >
              <option value="">
                {o.slotEnd && Date.parse(o.slotEnd) <= Date.now()
                  ? "Choose another slot"
                  : "Keep current slot"}
              </option>
              {slots.data
                ?.filter(
                  (s) => s.store === (o.store || "market") && s._id !== o.slot,
                )
                .map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.label}
                  </option>
                ))}
            </select>
          </label>
          {slots.error && <p role="alert">{err(slots.error)}</p>}
        </Form>
      )}
      {next && (
        <Form
          label={next === "PREPARING" ? "Start preparing" : "Mark packed"}
          submit={async () => {
            if (
              window.confirm("Update this order to " + next.toLowerCase() + "?")
            )
              await change("status", { status: next });
          }}
        />
      )}
      {assignable && (
        <Form
          label={o.partner ? "Reassign partner" : "Assign partner"}
          submit={async (v) => {
            if (window.confirm("Assign this delivery to the selected partner?"))
              await change("status", {
                status: "PARTNER_ASSIGNED",
                partner: v.partner,
                expectedPartner: o.partner || null,
              });
          }}
        >
          <label>
            Online delivery partner
            <select name="partner" required defaultValue="">
              <option value="">Select a partner</option>
              {partners.data
                ?.filter((p: any) => p._id !== o.partner)
                .map((p: any) => (
                  <option key={p._id} value={p._id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
        </Form>
      )}
      {o.status === "PACKED" && (
        <Form
          label="Assign least-loaded partner"
          submit={async () => {
            if (window.confirm("Assign an available partner?"))
              await change("auto-assign");
          }}
        />
      )}
      {o.method === "RAZORPAY" && o.gatewayId && (
        <Form
          label="Reconcile provider payment"
          submit={async () => {
            await api.post("/admin/orders/" + o._id + "/reconcile");
            await refresh();
            notify("Payment reconciled");
          }}
        />
      )}
      {d &&
        (!d.refund ||
          (d.refund === "REJECTED" && o.status === "REFUND_PENDING")) &&
        o.paid &&
        ["DELIVERED", "REFUND_PENDING"].includes(o.status) && (
          <Form
            label="Request refund"
            submit={async (v) => {
              if (!window.confirm("Request a full refund for this order?"))
                return;
              await api.post("/admin/orders/" + o._id + "/refund", v);
              await detail.refetch();
            }}
          >
            <Field name="reason" label="Refund reason" />
          </Form>
        )}
      {detail.isError ? (
        <p role="alert">{err(detail.error)}</p>
      ) : d ? (
        <>
          <h3>Order contacts</h3>
          {d.customerId && (
            <Link to={"/admin?view=Orders&customer=" + d.customerId}>
              Customer order history ({d.orderCount})
            </Link>
          )}
          <p>
            Customer email · {contact?.email || d.email || "Unavailable"}
            <br />
            Customer phone · {contact?.phone || d.phone || "Unavailable"}
            <br />
            Courier business phone ·{" "}
            {contact?.businessPhone || d.businessPhone || "Unavailable"}
          </p>
          {contact ? (
            <button onClick={() => setContact(null)}>
              Hide contact details
            </button>
          ) : (
            <Form
              label="Reveal contact details"
              submit={async (v) =>
                setContact(
                  (
                    await api.post("/admin/orders/" + o._id + "/contact", {
                      reason: v.reason,
                    })
                  ).data.data,
                )
              }
            >
              <Field
                label="Reason for accessing contact details"
                name="reason"
              />
            </Form>
          )}
          <details>
            <summary>Fulfilment and verification</summary>
            <p>
              Destination ·{" "}
              {[o.address?.line, o.address?.city, o.address?.postcode]
                .filter(Boolean)
                .join(", ")}
              {o.address?.landmark && " · " + o.address.landmark}
              <br />
              Store · {d.store || o.store || "Market"}
              <br />
              Payment reference · {d.reference || "Unavailable"}
              <br />
              Refund · {d.refund || "None"}
              <br />
              Delivery verification ·{" "}
              {d.verifiedDelivery ? "Completed" : "Unconfirmed"}
            </p>
            {d.products.map((p: any) => (
              <p key={p.sku || p.name}>
                {p.image && (
                  <img
                    src={productImageUrl(p.image)}
                    width="48"
                    height="48"
                    alt=""
                  />
                )}{" "}
                {p.name} · {p.qty} × {p.unit} at{" "}
                {rs(p.price, o.currency || "INR")} ·{" "}
                {rs(p.price * p.qty, o.currency || "INR")} total · SKU{" "}
                {p.sku || "Unavailable"} · {p.stock} in stock
                {p.discount != null &&
                  " · Discount " + rs(p.discount, o.currency || "INR")}
              </p>
            ))}
            <ol>
              {d.timeline.map((t: any, i: number) => (
                <li key={i}>
                  {t.status} · {t.actor} · {new Date(t.at).toLocaleString()}
                </li>
              ))}
            </ol>
          </details>
        </>
      ) : (
        <p>Loading order records…</p>
      )}
    </section>
  );
}
