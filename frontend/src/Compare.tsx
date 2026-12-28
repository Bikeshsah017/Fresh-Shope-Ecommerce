import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { actions, prefs, usePrefs } from "./preferences";
import { Card, Empty } from "./ui";
import { useProducts, useDeliveryStore } from "./Market";
import { api, get, rs, useShop } from "./state";
import { Form, Field } from "./customer";
import type { Product } from "@fresh/contracts";
export function ProductOptions({ product }: { product: Product }) {
  const { compare } = usePrefs(),
    { user, notify } = useShop();
  const store = useDeliveryStore();
  const variants = useQuery<Product[]>({
    queryKey: ["variants", product._id, store],
    queryFn: () =>
      get("/variants/" + product._id + "?store=" + encodeURIComponent(store)),
  });
  const reviews = useQuery({
    queryKey: ["reviews", product._id],
    queryFn: () => get("/product-reviews/" + product._id),
  });
  useEffect(() => {
    prefs.dispatch(actions.view(product._id));
    const t = document.title;
    document.title = product.name + " · Fresh Shops";
    return () => {
      document.title = t;
    };
  }, [product._id, product.name]);
  return (
    <section className="panel product-options">
      <div className="links">
        {variants.data?.map((v) => (
          <Link to={"/product/" + v.slug} key={v._id}>
            {v.unit} · {rs(v.price)}
          </Link>
        ))}
        <button onClick={() => prefs.dispatch(actions.compare(product._id))}>
          {compare.includes(product._id)
            ? "Remove from comparison"
            : "Compare product"}
        </button>
        {compare.length > 0 && (
          <Link to="/compare">View comparison ({compare.length})</Link>
        )}
      </div>
      <h3>Customer reviews</h3>
      {reviews.data?.length ? (
        reviews.data.map((r: any) => (
          <p key={r._id}>
            {r.rating}/5 · {r.body}
          </p>
        ))
      ) : (
        <p>No reviews yet.</p>
      )}
      {user && (
        <details>
          <summary>Review a delivered purchase</summary>
          <Form
            label="Submit review"
            submit={async (v) => {
              await api.post("/reviews", {
                product: product._id,
                rating: Number(v.rating),
                body: v.body,
              });
              await reviews.refetch();
              notify("Review published");
            }}
          >
            <label>
              Rating
              <select name="rating">
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <Field name="body" label="Your review" />
          </Form>
        </details>
      )}
    </section>
  );
}
export function Compared() {
  const { data } = useProducts();
  const { compare } = usePrefs();
  const items = data?.filter((p) => compare.includes(p._id)) || [];
  return (
    <>
      <h1>Compare groceries</h1>
      {items.length ? (
        <div className="products">
          {items.map((p) => (
            <div key={p._id}>
              <Card p={p} />
              <p>
                {p.unit} · {p.stock} in stock ·{" "}
                {p.organic ? "Organic" : "Standard"}
              </p>
              <button onClick={() => prefs.dispatch(actions.compare(p._id))}>
                Remove
              </button>
            </div>
          ))}
        </div>
      ) : (
        <Empty
          title="No products selected"
          body="Choose Compare product on a product page."
        />
      )}
    </>
  );
}
export function RecentlyViewed() {
  const { data } = useProducts(),
    { recent } = usePrefs();
  const list = recent
    .map((id) => data?.find((p) => p._id === id))
    .filter((p): p is Product => !!p);
  return list.length ? (
    <>
      <div className="sectiontitle">
        <h2>Recently viewed</h2>
      </div>
      <div className="products">
        {list.slice(0, 4).map((p) => (
          <Card key={p._id} p={p} />
        ))}
      </div>
    </>
  ) : null;
}
