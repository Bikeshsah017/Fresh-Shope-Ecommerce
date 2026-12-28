import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, LayoutGrid, ArrowRight, Package } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { get } from "./state";
import { departments } from "./ui";

export function CategoryMenu() {
  const menu = useRef<HTMLDetailsElement>(null);
  const location = useLocation();
  const { data } = useQuery<string[]>({
    queryKey: ["catalog-categories"],
    queryFn: () => get("/categories"),
  });
  useEffect(() => {
    const panel = menu.current!;
    panel.open = false;
    function outside(event: Event) {
      if (!panel.contains(event.target as Node)) panel.open = false;
    }
    function dismiss(event: KeyboardEvent) {
      if (event.key === "Escape" && panel.open) {
        panel.open = false;
        panel.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", dismiss);
    };
  }, [location]);
  return (
    <details ref={menu} className="category-menu">
      <summary>
        <LayoutGrid size={17} />
        All categories
        <ChevronDown size={15} />
      </summary>
      <div>
        {(data ?? departments.map((d) => d.name)).map((name) => {
          const Icon =
            departments.find((d) => d.name === name)?.Icon ?? Package;
          return (
            <Link key={name} to={"/shop?category=" + encodeURIComponent(name)}>
              <Icon size={18} />
              {name}
            </Link>
          );
        })}
        <Link to="/shop">
          Shop all groceries <ArrowRight size={16} />
        </Link>
      </div>
    </details>
  );
}
