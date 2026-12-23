import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useProducts } from "./Market";
import { Form, Field } from "./customer";
import { api, err, useShop } from "./state";
export function CatalogEditor() {
  const products = useProducts(),
    cache = useQueryClient(),
    { notify } = useShop();
  const [selected, S] = useState("");
  const p = products.data?.find((p) => p._id === selected);
  async function reload() {
    await cache.invalidateQueries({ queryKey: ["products"] });
    await cache.invalidateQueries({ queryKey: ["browse"] });
    await cache.invalidateQueries({ queryKey: ["product"] });
  }
  return (
    <details>
      <summary>Edit an existing SKU</summary>
      <label>
        SKU
        <select value={selected} onChange={(e) => S(e.target.value)}>
          <option value="">Select a SKU</option>
          {products.data?.map((p) => (
            <option key={p._id} value={p._id}>
              {p.name} · {p.unit}
            </option>
          ))}
        </select>
      </label>
      {p && (
        <div key={p._id}>
          <Form
            label="Save product changes"
            submit={async (v) => {
              await api.patch("/products/" + p._id, {
                ...v,
                price: Math.round(Number(v.price) * 100),
                original: Math.round(Number(v.original) * 100),
                organic: v.organic === "yes",
                featured: v.featured === "yes",
                seasonal:v.seasonal==="yes",
              });
              await reload();
              notify("Product updated");
            }}
          >
            <Field name="name" label="Product name" defaultValue={p.name} />
            <Field
              name="description"
              label="Description"
              defaultValue={p.description}
            />
            <Field name="category" label="Category" defaultValue={p.category} />
            <Field name="unit" label="Pack unit" defaultValue={p.unit} />
            <Field
              name="price"
              label="Selling price (रु)"
              defaultValue={String(p.price / 100)}
            />
            <Field
              name="original"
              label="Original price (रु)"
              defaultValue={String(p.original / 100)}
            />
            {(["organic", "featured","seasonal"] as const).map((k) => (
              <label key={k}>
                {k}
                <select name={k} defaultValue={p[k] ? "yes" : "no"}>
                  <option>yes</option>
                  <option>no</option>
                </select>
              </label>
            ))}
          </Form>
          <label>
            Product image{" "}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const data = new FormData();
                data.append("image", f);
                try {
                  await api.post("/products/" + p._id + "/image", data);
                  await reload();
                  notify("Image saved");
                } catch (x) {
                  notify(err(x));
                }
              }}
            />
          </label>
          <button
            onClick={async () => {
              if (!window.confirm("Archive " + p.name + " from the catalog?"))
                return;
              try {
                await api.delete("/products/" + p._id);
                await reload();
                S("");
              } catch (e) {
                notify(err(e));
              }
            }}
          >
            Archive SKU
          </button>
        </div>
      )}
    </details>
  );
}
