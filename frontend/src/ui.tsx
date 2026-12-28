import {
  Apple,
  Carrot,
  Leaf,
  Croissant,
  Cookie,
  Nut,
  CupSoda,
  Wheat,
  Heart,
  Plus,
  Minus,
  ShoppingBasket,
} from "lucide-react";
import { Link } from "react-router-dom";
import type { Product } from "@fresh/contracts";
import { useShop, rs, productImageUrl } from "./state";
export const departments = [
  { name: "Fresh Fruits", photo: "apples", Icon: Apple, color: "#fce7dc" },
  { name: "Vegetables", photo: "broccoli", Icon: Carrot, color: "#e4efd8" },
  { name: "Organic", photo: "organic-spinach", Icon: Leaf, color: "#dcefe3" },
  { name: "Bakery", photo: "bread", Icon: Croissant, color: "#fae8c9" },
  { name: "Healthy Snacks", photo: "cookies", Icon: Cookie, color: "#f7e2d9" },
  { name: "Dry Fruits", photo: "almonds", Icon: Nut, color: "#eee2d5" },
  { name: "Fresh Juices", photo: "juice", Icon: CupSoda, color: "#f9efc8" },
  { name: "Pantry", photo: "rolled-oats", Icon: Wheat, color: "#e8e5d9" },
];
export function Photo({ p }: { p: Product }) {
  const d = departments.find((x) => x.name === p.category) || departments[0];
  return p.image ? (
    <img src={productImageUrl(p.image)} alt={p.name} />
  ) : (
    <div
      className="placeholder"
      style={{ background: d.color }}
      aria-label={p.name + " category illustration"}
    >
      <d.Icon size={48} strokeWidth={1.2} />
      <small>Category illustration</small>
    </div>
  );
}
export function Card({ p }: { p: Product }) {
  const { cart, update, save } = useShop();
  const qty = cart.lines.find((l) => l.product === p._id)?.qty || 0;
  return (
    <article className="product">
      <div className="photo">
        <Link to={"/product/" + p.slug}>
          <Photo p={p} />
        </Link>
        {p.original > p.price && (
          <span className="discount">
            {Math.round(100 * (1 - p.price / p.original))}% OFF
          </span>
        )}
        <button
          className={"heart " + (cart.saved.includes(p._id) ? "on" : "")}
          aria-label={"Save " + p.name}
          aria-pressed={cart.saved.includes(p._id)}
          onClick={() => void save(p._id)}
        >
          <Heart size={16} />
        </button>
      </div>
      <div className="cardbody">
        <small>{p.category}</small>
        <Link to={"/product/" + p.slug}>
          <h3>{p.name}</h3>
        </Link>
        <p>{p.unit}</p>
        <div className="between">
          <div className="pack-price">
            <strong>{rs(p.price)}</strong>
            {p.original > p.price && <del>{rs(p.original)}</del>}
          </div>
          {qty ? (
            <div className="step">
              <button
                aria-label="Decrease quantity"
                onClick={() => void update(p._id, -1)}
              >
                <Minus size={14} />
              </button>
              {qty}
              <button
                aria-label="Increase quantity"
                disabled={qty >= Math.min(p.stock, 99)}
                onClick={() => void update(p._id, 1)}
              >
                <Plus size={14} />
              </button>
            </div>
          ) : (
            <button
              className="add"
              disabled={!p.stock}
              onClick={() => void update(p._id, 1)}
            >
              <Plus size={15} />
              {p.stock ? "Add" : "Sold out"}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
export function Empty({ title, body }: { title: string; body?: string }) {
  return (
    <div className="empty">
      <ShoppingBasket size={36} />
      <h2>{title}</h2>
      <p>{body}</p>
      <Link className="primary" to="/shop">
        Explore the market
      </Link>
    </div>
  );
}
