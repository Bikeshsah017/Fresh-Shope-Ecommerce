export type Role = "customer" | "admin" | "warehouse" | "delivery" | "support";
export type Account = { id: string; name: string; email: string; role: Role };
export type Product = {
  _id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  unit: string;
  price: number;
  original: number;
  image: string;
  organic: boolean;
  featured: boolean;
  stock: number;
  sku: string;
};
export type Line = { product: string; qty: number };
