import { ProductOptions, RecentlyViewed } from "./Compare";
import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Leaf,
  Heart,
  ShoppingBasket,
  Tag,
  SlidersHorizontal,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import type { Product } from "@fresh/contracts";
import { api, get, rs, useShop, err } from "./state";
import { Card, departments, Empty, Photo } from "./ui";
export function useDeliveryStore() {
  const { user } = useShop();
  const customer = user?.role === "customer";
  const [preferred, setPreferred] = useState("");
  const [zone, setZone] = useState(localStorage.getItem("fresh-zone-np"));
  useEffect(() => {
    function update() {
      setZone(localStorage.getItem("fresh-zone-np"));
      setPreferred(localStorage.getItem("fresh-address:" + user?.id) || "");
    }
    update();
    window.addEventListener("fresh-address-confirmed", update);
    return () => window.removeEventListener("fresh-address-confirmed", update);
  }, [user?.id]);
  const { data: addresses } = useQuery<
    { _id: string; store?: string; postcode: string }[]
  >({
    queryKey: ["addresses", user?.id],
    queryFn: () => get("/addresses"),
    enabled: customer,
  });
  const { data: stores } = useQuery<{ code: string; postcodes: string[] }[]>({
    queryKey: ["stores"],
    queryFn: () => get("/stores"),
    enabled: customer || !!zone,
  });
  const supported = addresses?.filter((a) =>
    stores?.some((store) => store.postcodes.includes(a.postcode)),
  );
  const address = supported?.find((a) => a._id === preferred) ?? supported?.[0];
  const cityCodes: Record<string, string> = {
    Kathmandu: "30608",
    Lalitpur: "30802",
    Bhaktapur: "30702",
  };
  const postcode = address?.postcode || cityCodes[zone || ""];
  const eligible = stores?.filter((store) =>
    store.postcodes.includes(postcode),
  );
  return (
    eligible?.find((store) => store.code === address?.store)?.code ||
    eligible?.[0]?.code ||
    "market"
  );
}
export function useProducts(stockLocation?: string) {
  const deliveryStore = useDeliveryStore();
  const store = stockLocation || deliveryStore;
  return useQuery<Product[]>({
    queryKey: ["products", store],
    queryFn: async () => {
      const products: Product[] = [];
      for (let page = 1; ; page++) {
        const { data } = await api.get("/products", {
          params: { limit: 200, variants: true, store, page },
        });
        products.push(...data.data);
        if (!data.data.length || products.length >= data.meta.total)
          return products;
      }
    },
  });
}
export function Home() {
  const { data, error, isLoading } = useProducts();
  const [slide, setSlide] = useState(0);
  const bannerQuery = useQuery({
    queryKey: ["banners"],
    queryFn: () => get("/banners"),
  });
  const slides = bannerQuery.data?.map((r: { copy: string[] }) => r.copy);
  // A missing or unavailable promotion must never hide the catalog.
  const banners: string[][] = slides?.length ? slides : [[
    "Fresh Shops",
    "Your daily dose",
    "of fresh.",
    "Explore groceries and everyday essentials for your next delivery.",
    "Shop all",
    "/shop",
  ]];
  const featured = data?.filter((p) => p.featured);
  const favorites = featured?.length ? featured : data;
  const current = slide % banners.length;
  const b = banners[current];
  return (
    <>
      <section
        className={"hero feature-" + current}
        aria-label="Market highlights"
      >
        <svg
          aria-hidden="true"
          width="0"
          height="0"
          style={{ position: "absolute" }}
        >
          <defs>
            <clipPath id="market-wave" clipPathUnits="objectBoundingBox">
              <path d="M.18 0C.25 .32 -.08 .65 .07 1H1V0Z" />
            </clipPath>
          </defs>
        </svg>
        <div
          className={"heroimage slide" + current}
          role="img"
          aria-label={
            current === 0
              ? "Market bag filled with fresh vegetables"
              : current === 1
                ? "Fresh sourdough loaf"
                : "Pantry almonds"
          }
        />
        <svg className="market-stamp" viewBox="0 0 120 120" aria-hidden="true">
          <defs>
            <path id="seal-top" d="M 17,62 A 43 43 0 0 1 103,62" />
            <path id="seal-bottom" d="M 10,59 A 50 50 0 0 0 110,59" />
          </defs>
          <circle cx="60" cy="60" r="58" fill="#fff9e3" />
          <circle cx="60" cy="60" r="54" fill="none" stroke="currentColor" />
          <text>
            <textPath href="#seal-top" startOffset="50%">
              FRESH SHOPS
            </textPath>
          </text>
          <text>
            <textPath href="#seal-bottom" startOffset="50%">
              KATHMANDU
            </textPath>
          </text>
          <circle cx="14" cy="60" r="2.3" />
          <circle cx="106" cy="60" r="2.3" />
          <path d="M60 87Q62 57 83 42Q74 45 62 60Q55 37 94 32Q95 63 66 64L63 87ZM56 72Q30 72 29 46Q57 47 57 67L39 54Z" />
        </svg>
        <div className="herocopy" aria-live="polite">
          <span className="eyebrow">
            <Leaf size={15} />
            {b[0]}
          </span>
          <h1>
            {b[1]}
            <br />
            <em>
              {b[2]}
              <svg
                viewBox="0 0 260 16"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path d="M3 14Q86 -9 255 7Q262 9 253 11Q130 4 6 16Z" />
              </svg>
            </em>
          </h1>
          <p>{b[3]}</p>
          <Link className="primary" to={b[5]}>
            {b[4]}
            <ArrowRight size={17} />
          </Link>
        </div>
        {banners.length > 1 && (
          <>
            <div className="slide-dots">
              {banners.map((banner, i) => (
                <button
                  key={i}
                  aria-label={"Show " + banner[0]}
                  aria-pressed={current === i}
                  onClick={() => setSlide(i)}
                />
              ))}
            </div>
            <div className="slidecontrols">
              <button
                aria-label="Previous banner"
                onClick={() =>
                  setSlide((current + banners.length - 1) % banners.length)
                }
              >
                <ChevronLeft size={19} />
              </button>
              <button
                aria-label="Next banner"
                onClick={() => setSlide((current + 1) % banners.length)}
              >
                <ChevronRight size={19} />
              </button>
            </div>
          </>
        )}
      </section>
      <div className="sectiontitle">
        <h2>Shop by category</h2>
        <Link to="/shop">
          View all <ArrowRight size={15} />
        </Link>
      </div>
      <div className="departments">
        {departments.map((d) => (
          <Link
            key={d.name}
            to={"/shop?category=" + encodeURIComponent(d.name)}
          >
            <span style={{ background: d.color }}>
              <img src={"/images/" + d.photo + ".webp"} alt="" />
            </span>
            {d.name}
          </Link>
        ))}
      </div>
      <div className="sectiontitle">
        <div>
          <h2>Market favorites</h2>
        </div>
        <Link to="/shop">
          View all products <ArrowRight size={15} />
        </Link>
      </div>
      {error ? (
        <p role="alert">{err(error)}</p>
      ) : !isLoading && !favorites?.length ? (
        <p>Products are coming soon. Please check back later.</p>
      ) : (
        <div className="products">
          {isLoading
            ? Array.from({ length: 4 }, (_, i) => (
                <div className="skeleton" key={i} />
              ))
            : favorites
                ?.slice(0, 8)
                .map((p) => <Card p={p} key={p._id} />)}
        </div>
      )}
      <RecentlyViewed />
    </>
  );
}
export function Shop({
  saved = false,
  offers = false,
}: {
  saved?: boolean;
  offers?: boolean;
}) {
  const [params, set] = useSearchParams();
  const cat = params.get("category") || "",
    q = params.get("q") || "",
    sort = params.get("sort") || "featured";
  const pageNumber = Number(params.get("page"));
  const page =
    Number.isSafeInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1;
  const { cart } = useShop();
  const store = useDeliveryStore();
  const result = useQuery({
    queryKey: ["browse", store, cat, q, sort, page, saved, offers, saved ? cart.saved : null],
    queryFn: async () => {
      const params = {
        store, category: cat || undefined, q: q || undefined, sort, page,
        offers: offers || undefined, limit: 16,
      };
      const response = saved
        ? await api.post("/products/saved", { ids: cart.saved }, {params})
        : await api.get("/products", {params});
      return response.data;
    },
  });
  const rows: Product[] = result.data?.data ?? [];
  const count = result.data?.meta.total;
  useEffect(() => {
    if (count === undefined || page <= Math.max(1, Math.ceil(count / 16))) return;
    const next = new URLSearchParams(params);
    next.delete("page");
    set(next, {replace:true});
  }, [count, page, params, set]);
  const categories = useQuery<string[]>({
    queryKey: ["catalog-categories"],
    queryFn: () => get("/categories"),
  });
  const change = (key: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(key, v);
    else n.delete(key);
    if (key !== "page") n.delete("page");
    set(n);
  };
  return (
    <>
      <div className="crumb">
        <Link to="/">Market</Link> /{" "}
        {saved ? "Wishlist" : offers ? "Offers" : "Shop"}
      </div>
      <div className="browse-heading">
        <h1>
          {saved
            ? "Your wishlist"
            : offers
              ? "Fresh offers"
              : q
                ? "Results for “" + q + "”"
                : cat || "Shop all groceries"}
        </h1>
        {result.isSuccess && (
          <span aria-live="polite">
            {count} {count === 1 ? "product" : "products"}
          </span>
        )}
      </div>
      <div className="filters">
        <SlidersHorizontal size={18} />
        <select
          aria-label="Category"
          value={cat}
          onChange={(e) => change("category", e.target.value)}
        >
          <option value="">All categories</option>
          {(categories.data || departments.map((d) => d.name)).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <select
          aria-label="Sort"
          value={sort}
          onChange={(e) => change("sort", e.target.value)}
        >
          <option value="featured">Featured first</option>
          <option value="price">Price: low to high</option>
          <option value="-price">Price: high to low</option>
          <option value="name">Name</option>
        </select>
        {(q || cat || sort !== "featured") && (
          <button onClick={() => set({})}>Clear filters</button>
        )}
      </div>
      {result.isLoading ? (
        <p>Loading the market…</p>
      ) : result.error ? (
        <p role="alert">{err(result.error)}</p>
      ) : rows.length ? (
        <div className="products">
          {rows.map((p) => (
            <Card p={p} key={p._id} />
          ))}
        </div>
      ) : (
        <Empty
          title={saved && !cat && !q ? "Your wishlist is empty" : "No matching products"}
        />
      )}{" "}
      {count > 16 && (
        <div className="pager">
          <button
            disabled={page === 1}
            onClick={() => change("page", String(page - 1))}
          >
            Previous
          </button>{" "}
          Page {page} of {Math.ceil(count / 16)}{" "}
          <button
            disabled={page * 16 >= count}
            onClick={() => change("page", String(page + 1))}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}
export function Detail() {
  const { slug } = useParams();
  const store = useDeliveryStore();
  const { data: p, error } = useQuery<Product>({
    queryKey: ["product", slug, store],
    queryFn: () =>
      get("/products/" + slug + "?store=" + encodeURIComponent(store)),
  });
  const { update, save, cart } = useShop();
  const all = useProducts();
  if (error) return <Empty title="Product unavailable" />;
  if (!p) return <p>Loading product…</p>;
  const qty = cart.lines.find((line) => line.product === p._id)?.qty ?? 0;
  return (
    <>
      <div className="crumb">
        <Link to="/shop">Shop</Link> / {p.category}
      </div>
      <div className="detail">
        <div className="detailphoto">
          <Photo p={p} />
        </div>
        <div>
          <span className="eyebrow">
            <Tag size={14} />
            {p.category}
          </span>
          <h1>{p.name}</h1>
          <p>{p.description}</p>
          <h2>
            {rs(p.price)} {p.original > p.price && <del>{rs(p.original)}</del>}
          </h2>
          <p>
            {p.unit} · {p.stock} packs available
          </p>
          <button
            className="primary"
            disabled={qty >= p.stock || qty >= 99}
            onClick={() => void update(p._id, 1)}
          >
            {!p.stock
              ? "Sold out"
              : qty >= Math.min(p.stock, 99)
                ? "Limit reached"
                : "Add to basket"}{" "}
            <ShoppingBasket size={18} />
          </button>{" "}
          <button
            className="detail-save"
            aria-pressed={cart.saved.includes(p._id)}
            onClick={() => void save(p._id)}
          >
            <Heart size={17} />
            {cart.saved.includes(p._id)
              ? "Saved to wishlist"
              : "Save to wishlist"}
          </button>
        </div>
      </div>
      <ProductOptions product={p} />
      <h2>From the same aisle</h2>
      <div className="products">
        {all.data
          ?.filter((x) => x.category === p.category && x._id !== p._id)
          .slice(0, 4)
          .map((x) => (
            <Card key={x._id} p={x} />
          ))}
      </div>
    </>
  );
}
