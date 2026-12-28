import { useQuery } from "@tanstack/react-query";
import { api, get, useShop } from "./state";
import { Form, Field } from "./customer";
import { useProducts } from "./Market";
export function Replacements({ order }: { order: any }) {
  const { user } = useShop();
  const list = useQuery({
    queryKey: ["substitutions", order._id],
    queryFn: () => get("/orders/" + order._id + "/substitutions"),
    refetchInterval: 10000,
  });
  const products = useProducts(order.store);
  const staff = ["warehouse", "admin"].includes(user?.role || "");
  if (
    !list.data?.length &&
    (!staff ||
      order.status !== "PREPARING" ||
      order.substitution !== "Contact me")
  )
    return null;
  return (
    <section className="panel">
      <h2>Substitutions</h2>
      {list.data?.map((r: any) => (
        <div key={r._id}>
          <p>
            {order.items.find((l: any) => l.product === r.original)?.name} →{" "}
            {r.qty} × {r.name} · {r.status}
          </p>
          {r.status === "PROPOSED" &&
            order.status === "PREPARING" &&
            user?.role === "customer" && (
              <Form
                label="Confirm decision"
                submit={async (v) => {
                  await api.patch("/substitutions/" + r._id, {
                    accept: v.choice === "Accept",
                  });
                  await list.refetch();
                }}
              >
                <label>
                  Proposed replacement
                  <select name="choice">
                    <option>Decline</option>
                    <option>Accept</option>
                  </select>
                </label>
              </Form>
            )}
        </div>
      ))}
      {staff &&
        order.status === "PREPARING" &&
        order.substitution === "Contact me" && (
          <Form
            label="Request customer approval"
            submit={async (v) => {
              await api.post("/orders/" + order._id + "/substitutions", v);
              await list.refetch();
            }}
          >
            <label>
              Purchased SKU
              <select name="original">
                {order.items.map((l: any) => (
                  <option key={l.product} value={l.product}>
                    {l.name} · {l.unit}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Replacement of equal price and pack size
              <select name="alternative">
                {products.data?.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name} · {p.unit} · रु {p.price / 100}
                  </option>
                ))}
              </select>
            </label>
          </Form>
        )}
    </section>
  );
}
export function Waste({ store }: { store: string }) {
  const products = useProducts(store);
  const list = useQuery({
    queryKey: ["wastage"],
    queryFn: () => get("/wastage"),
  });
  return (
    <details>
      <summary>Record spoilage or damage ({store})</summary>
      <Form
        label="Record stock loss"
        submit={async (v) => {
          await api.post("/wastage", { ...v, store, qty: Number(v.qty) });
          await list.refetch();
          await products.refetch();
        }}
      >
        <label>
          SKU
          <select name="product">
            {products.data?.map((p) => (
              <option key={p._id} value={p._id}>
                {p.name} · {p.unit}
              </option>
            ))}
          </select>
        </label>
        <Field name="code" label="Batch code" />
        <Field name="qty" type="number" label="Lost packs" />
        <label>
          Reason
          <select name="reason">
            <option>Expired</option>
            <option>Spoilage</option>
            <option>Damaged</option>
          </select>
        </label>
      </Form>
      {list.data?.map((r: any) => (
        <p key={r._id}>
          {r.action} · {new Date(r.createdAt).toLocaleDateString()}
        </p>
      ))}
    </details>
  );
}
