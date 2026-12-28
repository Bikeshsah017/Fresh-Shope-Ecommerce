import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Product } from "@fresh/contracts";
import { api, err, productImageUrl, useShop } from "../../frontend/src/state";

type CatalogProduct = Product & { active: boolean };
function ProductForm({
  item,
  products,
  saved,
}: {
  item?: CatalogProduct;
  products: Product[];
  saved: (id: string) => Promise<void>;
}) {
  const [includeStock, setIncludeStock] = useState(false);
  const stores = useQuery<{ code: string; name: string }[]>({
    queryKey: ["stores"],
    queryFn: async () => (await api.get("/stores")).data.data,
    enabled: includeStock,
  });
  const [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [name, setName] = useState(item?.name || ""),
    [slug, setSlug] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const image = preview || (item?.image ? productImageUrl(item.image) : "");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const v = new FormData(e.currentTarget);
      const price = Math.round(Number(v.get("price")) * 100);
      const fields = {
        parent: v.get("parent") || (item ? null : undefined),
        ...(item?.active === false ? { active: true } : {}),
        name: name.trim(),
        category: String(v.get("category")).trim(),
        description: String(v.get("description")).trim(),
        unit: String(v.get("unit")).trim(),
        price,
        original: v.get("original")
          ? Math.round(Number(v.get("original")) * 100)
          : price,
        organic: v.has("organic"),
        featured: v.has("featured"),
        seasonal: v.has("seasonal"),
        ...(!item
          ? {
              sku: String(v.get("sku")).trim(),
              slug: v.get("slug"),
              ...(includeStock
                ? {
                    openingStock: {
                      store: v.get("store"),
                      qty: Number(v.get("qty")),
                      code: v.get("code"),
                      expires: v.get("expires"),
                    },
                  }
                : {}),
              image: "",
            }
          : {}),
      };
      if (!item && !file) throw Error("Choose a product photo.");
      const form = new FormData();
      form.append("product", JSON.stringify(fields));
      if (file) form.append("image", file);
      const response = item
        ? await api.patch("/products/" + item._id, form)
        : await api.post("/products", form);
      await saved(response.data.data._id);
    } catch (ex) {
      setError(err(ex));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel form catalog-form" onSubmit={submit}>
      <h2>{item ? "Edit product" : "Add product"}</h2>
      <fieldset disabled={busy}>
        <div className="catalog-upload">
          <div>
            <label>
              Product photo
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                required={!item}
                onChange={(e) => {
                  const f = e.currentTarget.files?.[0];
                  e.currentTarget.setCustomValidity("");
                  if (
                    f &&
                    (f.size > 2 * 1024 * 1024 ||
                      !["image/jpeg", "image/png", "image/webp"].includes(
                        f.type,
                      ))
                  ) {
                    const message =
                      "Choose a JPEG, PNG or WebP photo up to 2 MB.";
                    e.currentTarget.setCustomValidity(message);
                    setFile(null);
                    setError(message);
                    return;
                  }
                  setFile(f || null);
                  setError("");
                }}
              />
            </label>
            <small>JPEG, PNG or WebP · up to 2 MB</small>
          </div>
          {image && (
            <img
              className="catalog-preview"
              src={image}
              alt="Product photo preview"
            />
          )}
        </div>
        <label className="catalog-wide">
          Product name
          <input
            name="name"
            required
            minLength={2}
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {!item && (
          <>
            <label>
              URL slug
              <input
                name="slug"
                required
                pattern="(?:[a-z0-9]|-)+"
                value={
                  slug ??
                  name
                    .toLowerCase()
                    .trim()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/^-|-$/g, "")
                }
                onChange={(e) => setSlug(e.target.value)}
              />
            </label>
            <label>
              SKU
              <input
                name="sku"
                required
                maxLength={30}
                placeholder="e.g. MOMO-VEG-10"
                aria-describedby="sku-help"
              />
            </label>
            <small id="sku-help">
              Use a unique SKU for each pack size. For example, MOMO-VEG-10
              identifies a 10-piece pack of vegetable momo.
            </small>
          </>
        )}
        <label className="catalog-wide">
          Pack variant of
          <select
            defaultValue={item?.parent || ""}
            name="parent"
            aria-describedby="pack-variant-help"
          >
            <option value="">Standalone product</option>
            {products
              .filter((p) => !p.parent && p._id !== item?._id)
              .map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        <small id="pack-variant-help">
          Choose Standalone product to list this item in shop search. Select
          another product only for a different pack size of that same item.
        </small>
        <label>
          Category
          <input
            name="category"
            required
            maxLength={50}
            list="catalog-categories"
            defaultValue={item?.category}
          />
        </label>
        <datalist id="catalog-categories">
          {[...new Set(products.map((p) => p.category))].sort().map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <label>
          Pack unit
          <input
            name="unit"
            required
            maxLength={30}
            placeholder="e.g. 500 g"
            defaultValue={item?.unit}
          />
        </label>
        <label className="catalog-wide">
          Description
          <textarea
            name="description"
            required
            minLength={1}
            maxLength={2000}
            defaultValue={item?.description}
          />
        </label>
        <label>
          Selling price (रु)
          <input
            name="price"
            type="number"
            min="0.01"
            step="0.01"
            required
            defaultValue={item ? item.price / 100 : undefined}
          />
        </label>
        <label>
          Original price (रु, optional)
          <input
            name="original"
            type="number"
            min="0.01"
            step="0.01"
            defaultValue={item ? item.original / 100 : undefined}
          />
        </label>
        <div className="catalog-flags">
          {(["organic", "featured", "seasonal"] as const).map((k) => (
            <label key={k}>
              <input type="checkbox" name={k} defaultChecked={item?.[k]} />
              {k}
            </label>
          ))}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!item && (
          <section>
            <div className="catalog-flags">
              <label>
                <input
                  type="checkbox"
                  checked={includeStock}
                  onChange={(event) => setIncludeStock(event.target.checked)}
                />
                Add opening stock
              </label>
            </div>
            {includeStock ? (
              <fieldset>
                <label>
                  Stock location
                  <select required name="store">
                    {stores.data?.map((store) => (
                      <option key={store.code} value={store.code}>
                        {store.name}
                      </option>
                    ))}
                  </select>
                </label>
                {stores.error && <p role="alert">{err(stores.error)}</p>}
                <label>
                  Number of packs
                  <input
                    required
                    name="qty"
                    type="number"
                    min="1"
                    max="10000"
                  />
                </label>
                <label>
                  Batch code
                  <input required name="code" maxLength={60} />
                </label>
                <label>
                  Batch expiry
                  <input required name="expires" type="date" />
                </label>
              </fieldset>
            ) : (
              <small>
                Without opening stock, the product will show as sold out until
                you add a batch in Inventory.
              </small>
            )}
          </section>
        )}
        <button className="primary" type="submit">
          {busy
            ? "Saving…"
            : item?.active === false
              ? "Restore product"
              : item
                ? "Save product changes"
                : "Create product"}
        </button>
      </fieldset>
    </form>
  );
}
async function loadCatalog(path: string) {
  const rows: CatalogProduct[] = [];
  for (let page = 1; ; page++) {
    const { data } = await api.get(path, {
      params: { variants: true, page, limit: 200 },
    });
    rows.push(...data.data);
    if (!data.data.length || rows.length >= data.meta.total) return rows;
  }
}
export function CatalogEditor() {
  const cache = useQueryClient(),
    { notify } = useShop(),
    [mode, M] = useState<"add" | "edit" | "archived">("add"),
    [id, S] = useState(""),
    [version, V] = useState(0);
  const products = useQuery({
    queryKey: ["catalog-editor"],
    queryFn: () => loadCatalog("/products"),
  });
  const archived = useQuery({
    queryKey: ["catalog-editor", "archived"],
    queryFn: () => loadCatalog("/archived-products"),
    enabled: mode === "archived",
  });
  const selected = mode === "archived" ? archived : products;
  async function refresh() {
    await Promise.all(
      [
        "catalog-editor",
        "products",
        "browse",
        "product",
        "catalog-categories",
        "admin-console",
      ].map((key) => cache.invalidateQueries({ queryKey: [key] })),
    );
  }
  const rows = selected.data || [],
    item = rows.find((p) => p._id === id);
  return (
    <>
      <div className="admin-tools catalog-modes">
        <button aria-pressed={mode === "add"} onClick={() => M("add")}>
          Add product
        </button>
        <button aria-pressed={mode === "edit"} onClick={() => M("edit")}>
          Edit an existing SKU
        </button>
        <button
          aria-pressed={mode === "archived"}
          onClick={() => {
            S("");
            M("archived");
          }}
        >
          Archived products
        </button>
      </div>
      {mode === "archived" && archived.isSuccess && !rows.length && (
        <p>No archived products.</p>
      )}
      {selected.isError && (
        <p role="alert">
          {err(selected.error)}{" "}
          <button onClick={() => selected.refetch()}>Retry</button>
        </p>
      )}
      {mode !== "add" && (
        <label>
          Choose product
          <select value={id} onChange={(e) => S(e.target.value)}>
            <option value="">Select a SKU</option>
            {rows.map((p) => (
              <option key={p._id} value={p._id}>
                {p.name} · {p.unit} · {p.sku}
              </option>
            ))}
          </select>
        </label>
      )}
      {(mode === "add" || item) && (
        <ProductForm
          key={mode + id + version}
          item={mode !== "add" ? item : undefined}
          products={products.data || []}
          saved={async (savedId) => {
            await refresh();
            S(savedId);
            M("edit");
            V((n) => n + 1);
            notify(
              mode === "add"
                ? "Product created"
                : mode === "archived"
                  ? "Product restored"
                  : "Product updated",
            );
          }}
        />
      )}
      {mode === "edit" && item && (
        <button
          onClick={async () => {
            if (
              !window.confirm(
                "Archive " +
                  item.name +
                  "? Customers will no longer see it in the shop or search results.",
              )
            )
              return;
            try {
              await api.delete("/products/" + id);
              S("");
              await refresh();
            } catch (ex) {
              notify(err(ex));
            }
          }}
        >
          Archive SKU
        </button>
      )}
    </>
  );
}
