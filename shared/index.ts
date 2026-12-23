export type Role =
  "customer" | "admin" | "warehouse" | "dispatch" | "delivery" | "support";
export type Account = { id: string; name: string; email: string; role: Role; verified: boolean };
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
  parent?: string;
  seasonal?: boolean;
  organic: boolean;
  featured: boolean;
  stock: number;
  sku: string;
};
export type Line = { product: string; qty: number };
