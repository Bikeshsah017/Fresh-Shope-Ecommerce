import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { get, rs } from "./state";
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
