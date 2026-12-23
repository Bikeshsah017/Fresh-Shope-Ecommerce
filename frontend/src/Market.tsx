import { ProductOptions, RecentlyViewed } from "./Compare";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Leaf,
  Truck,
  ShoppingBasket,
  Tag,
  SlidersHorizontal,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import type { Product } from "@fresh/contracts";
import { api, get, rs, useShop, err } from "./state";
import { Card, departments, Empty, Photo } from "./ui";
export function useProducts() {
  return useQuery<Product[]>({
    queryKey: ["products"],
    queryFn: () => get("/products?limit=200&variants=true"),
  });
}
export function Home() {
  const { data, error, isLoading } = useProducts();
  const [slide, setSlide] = useState(0);
  const bannerQuery = useQuery({
    queryKey: ["banners"],
    queryFn: () => get("/banners"),
  });
  const banners: string[][] =
    bannerQuery.data?.map((r: { copy: string[] }) => r.copy) || [];
  if (!banners.length)
    return (
      <p>
        {bannerQuery.error
          ? err(bannerQuery.error)
          : bannerQuery.isLoading
            ? "Loading the market…"
            : "Market catalog has not been seeded."}
      </p>
    );
  const b = banners[slide];
  return (
    <>
      <section className="hero">
        <div
          className={"heroimage slide" + slide}
          role="img"
          aria-label={
            slide === 0
              ? "Market bag filled with fresh vegetables"
              : slide === 1
                ? "Fresh sourdough loaf"
                : "Pantry almonds"
          }
        />
        <div className="herocopy">
          <span className="eyebrow">
            <Leaf size={15} />
            {b[0]}
          </span>
          <h1>
            {b[1]}
            <br />
            <em>{b[2]}</em>
          </h1>
          <p>{b[3]}</p>
          <Link className="primary" to={b[5]}>
            {b[4]}
            <ArrowRight size={17} />
          </Link>
        </div>
        <div className="slidecontrols">
          <button
            aria-label="Previous banner"
            onClick={() => setSlide((slide + 2) % 3)}
          >
            <ChevronLeft size={16} />
          </button>
          <span>0{slide + 1} / 03</span>
          <button
            aria-label="Next banner"
            onClick={() => setSlide((slide + 1) % 3)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </section>
      <div className="perks">
        <span>
          <Truck />
          Free delivery over रु 798.40
        </span>
        <span>
          <Leaf />
          Seasonal market picks
        </span>
        <span>
          <ShoppingBasket />
          Choose your delivery slot
        </span>
      </div>
      <div className="sectiontitle">
        <h2>Shop by category</h2>
        <Link to="/shop">
          Explore all <ArrowRight size={15} />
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
      ) : (
        <div className="products">
          {isLoading
            ? Array.from({ length: 4 }, (_, i) => (
                <div className="skeleton" key={i} />
              ))
            : data
                ?.filter((p) => p.featured)
                .slice(0, 8)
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
  const page = Number.isSafeInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1;
  const { cart } = useShop();
  const result = useQuery({
    queryKey: ["browse", cat, q, sort, page, saved, offers, saved ? cart.saved : null],
    queryFn: async () => {
      const filters = {
        category: cat || undefined,
        q: q || undefined,
        sort,
      };
      if (!saved)
        return (await api.get("/products", {
          params: { ...filters, offers: offers ? "true" : undefined, page, limit: 16 },
        })).data;
      // Include variants, and fetch only the saved IDs in bounded batches.
      const ids = [...new Set(cart.saved)];
      const batches = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) =>
        ids.slice(i * 100, (i + 1) * 100),
      );
      const pages = await Promise.all(batches.map(async (batch) =>
        (await api.get("/products", {
          params: { ...filters, variants: "true", ids: batch.join(","), limit: 100 },
        })).data.data as Product[],
      ));
      const products = pages.flat().sort((a, b) =>
        sort === "price" ? a.price - b.price :
        sort === "-price" ? b.price - a.price :
        sort === "name" ? a.name.localeCompare(b.name) :
        Number(b.featured) - Number(a.featured) || a.sku.localeCompare(b.sku),
      );
      return { data: products.slice((page - 1) * 16, page * 16), meta: { total: products.length } };
    },
  });
  const rows: Product[] = result.data?.data || [];
  const categories=useQuery<string[]>({queryKey:["catalog-categories"],queryFn:()=>get("/categories")});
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
      <h1>
        {saved
          ? "Your wishlist"
          : offers
            ? "Fresh offers"
            : q
              ? "Results for “" + q + "”"
              : cat || "Shop all groceries"}
      </h1>
      <div className="filters">
        <SlidersHorizontal size={18} />
        <select
          aria-label="Category"
          value={cat}
          onChange={(e) => change("category", e.target.value)}
        >
          <option value="">All categories</option>
          {(categories.data||departments.map(d=>d.name)).map((name) => (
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
          title={saved ? "Your wishlist is empty" : "No matching products"}
        />
      )}{" "}
      {result.data?.meta.total > 16 && (
        <div className="pager">
          <button disabled={page === 1} onClick={() => change("page", String(page - 1))}>
            Previous
          </button>{" "}
          Page {page}{" "}
          <button
            disabled={page * 16 >= result.data.meta.total}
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
  const { data: p, error } = useQuery<Product>({
    queryKey: ["product", slug],
    queryFn: () => get("/products/" + slug),
  });
  const { update, save } = useShop();
  const all = useProducts();
  if (error) return <Empty title="Product unavailable" />;
  if (!p) return <p>Loading product…</p>;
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
            {rs(p.price)} <del>{rs(p.original)}</del>
          </h2>
          <p>
            {p.unit} · {p.stock} packs available
          </p>
          <button
            className="primary"
            disabled={!p.stock}
            onClick={() => void update(p._id, 1)}
          >
            Add to basket <ShoppingBasket size={18} />
          </button>{" "}
          <button onClick={() => void save(p._id)}>Toggle wishlist</button>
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
