import { BannerEditor } from "./BannerEditor";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api, err, get, rs, useShop } from "./state";
import { Form, Field } from "./customer";
export function Activity() {
  const { data: payments } = useQuery({
    queryKey: ["payments"],
    queryFn: () => get("/payments"),
  });
  const rewards = useQuery({
    queryKey: ["loyalty"],
    queryFn: () => get("/loyalty"),
  });
  const calls = useQuery({
    queryKey: ["calls"],
    queryFn: () => get("/history/calls"),
  });
  return (
    <>
      <h1>Account activity</h1>
      <section className="panel">
        <h2>Loyalty points</h2>
        <strong>{rewards.data?.points || 0} points</strong>
        <p>Earn one point per रु 160 in delivered purchases.</p>
      </section>
      <section className="panel">
        <h2>Payment history</h2>
        {payments?.length ? (
          payments.map((p: any) => (
            <Link className="listrow" to={"/orders/" + p._id} key={p._id}>
              {p.method} · {p.paid ? "Paid" : "Unpaid"} <b>{rs(p.total, p.currency || "INR")}</b>
            </Link>
          ))
        ) : (
          <p>No payments yet.</p>
        )}
      </section>
      <section className="panel">
        <h2>Call history</h2>
        {calls.data?.length ? (
          calls.data.map((c: any) => (
            <p key={c._id}>
              {c.video ? "Video" : "Voice"} · {c.status} ·{" "}
              {new Date(c.createdAt).toLocaleString()}
            </p>
          ))
        ) : (
          <p>No calls yet.</p>
        )}
      </section>
    </>
  );
}
export function AdminTools({refundsOnly=false}:{refundsOnly?:boolean}={}) {
  const { notify } = useShop();
  const refunds = useQuery({
    queryKey: ["refunds"],
    queryFn: () => get("/refunds"),
  });
  const reviews = useQuery({
    queryKey: ["moderation"],
    queryFn: () => get("/reviews"),
  });
  const sales = useQuery({
    queryKey: ["forecast"],
    queryFn: () => get("/forecast"),
  });
  const audits = useQuery({
    queryKey: ["audit"],
    queryFn: () => get("/audit"),
  });
  return (
    <>
      {!refundsOnly && <BannerEditor />}
      <h3>Returns & refunds</h3>
      {refunds.data?.length ? (
        refunds.data.map((r: any) => (
          <div className="ticket" key={r._id}>
            {r.reason} · {r.status}
            {["REQUESTED", "APPROVED"].includes(r.status) && (
              <Form
                label="Update request"
                submit={async (v) => {
                  await api.patch("/refunds/" + r._id, v);
                  await refunds.refetch();
                }}
              >
                <label>
                  Decision
                  <select name="status">
                    {(r.status === "REQUESTED"
                      ? ["APPROVED", "REJECTED"]
                      : ["REFUNDED"]
                    ).map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
              </Form>
            )}
          </div>
        ))
      ) : (
        <p>No refund requests.</p>
      )}
      {!refundsOnly && <><h3>Coupon campaign</h3>
      <Form
        label="Create coupon"
        submit={async (v) => {
          await api.post("/coupons", {
            code: v.code,
            percent: Number(v.percent),
            minimum: Math.round(Number(v.minimum) * 100),
          });
          notify("Coupon created");
        }}
      >
        <Field name="code" label="Coupon code" />
        <Field type="number" name="percent" label="Percentage discount" />
        <Field type="number" name="minimum" label="Minimum subtotal (रु)" />
      </Form>
      <h3>Review moderation</h3>
      {reviews.data?.map((r: any) => (
        <p key={r._id}>
          {r.rating}/5 · {r.body}{" "}
          <button
            onClick={async () => {
              await api.delete("/reviews/" + r._id);
              await reviews.refetch();
            }}
          >
            Remove review
          </button>
        </p>
      ))}
      <h3>Weekly demand forecast</h3>
      {sales.data?.length ? (
        sales.data.map((r: any) => (
          <p key={r.name}>
            {r.name} · {r.next7Days} packs
          </p>
        ))
      ) : (
        <p>Awaiting delivered sales.</p>
      )}
      <button
        onClick={async () => {
          try {
            const r = await api.get("/reports/orders.csv", {
              responseType: "blob",
            });
            const a = document.createElement("a");
            a.href = URL.createObjectURL(r.data);
            a.download = "orders.csv";
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 500);
          } catch (e) {
            notify(err(e));
          }
        }}
      >
        Export order CSV
      </button>
      <h3>Audit trail</h3>
      {audits.data?.map((r: any) => (
        <p key={r._id}>
          {r.action} · {new Date(r.createdAt).toLocaleString()}
        </p>
      ))}</>}
    </>
  );
}
