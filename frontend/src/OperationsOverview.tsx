import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { get, err, rs } from "./state";

type Delivery = {
  id: string;
  status: string;
  slot: string;
  location: null | {
    point: { coordinates: [number, number] };
    at: string;
    accuracy: number;
    simulated: boolean;
  };
};
export function Fleet() {
  const query = useQuery<Delivery[]>({
    queryKey: ["active-deliveries"],
    queryFn: () => get("/active-deliveries"),
    refetchInterval: 5000,
  });
  const container = useRef<HTMLDivElement>(null),
    markers = useRef<L.LayerGroup | null>(null);
  useEffect(() => {
    const map = L.map(container.current!).setView([27.7172, 85.324], 13);
    L.tileLayer(
      import.meta.env.VITE_MAP_TILE_URL ||
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        attribution:
          import.meta.env.VITE_MAP_ATTRIBUTION ||
          "© OpenStreetMap contributors",
      },
    ).addTo(map);
    markers.current = L.layerGroup().addTo(map);
    return () => {
      map.remove();
      markers.current = null;
    };
  }, []);
  useEffect(() => {
    const layer = markers.current;
    if (!layer) return;
    layer.clearLayers();
    for (const delivery of query.data || []) {
      if (!delivery.location) continue;
      const [lng, lat] = delivery.location.point.coordinates;
      const stale = Date.now() - Date.parse(delivery.location.at) > 90000;
      L.circleMarker([lat, lng], {
        radius: 8,
        color: stale ? "#986509" : "#166534",
        fillOpacity: 0.9,
      })
        .addTo(layer)
        .bindTooltip("#" + delivery.id.slice(-6));
    }
  }, [query.data, query.dataUpdatedAt]);
  return (
    <>
      <div ref={container} className="map" aria-label="Active delivery map" />
      {query.error && <p role="alert">{err(query.error)}</p>}
      {query.data?.length === 0 && <p>No active deliveries.</p>}
      {query.data?.map((d) => (
        <Link className="listrow" key={d.id} to={"/orders/" + d.id}>
          <b>#{d.id.slice(-6)}</b>
          <span>{d.status.replaceAll("_", " ")}</span>
          <small>
            {d.location
              ? (d.location.simulated ? "Simulated · " : "GPS · ") +
                new Date(d.location.at).toLocaleTimeString()
              : "Awaiting location"}
          </small>
        </Link>
      ))}
    </>
  );
}

export function SalesMix() {
  const q = useQuery({
    queryKey: ["sales-mix"],
    queryFn: () => get("/sales-mix"),
  });
  if (q.error) return <p role="alert">{err(q.error)}</p>;
  if (!q.data) return <p>Loading sales…</p>;
  return (
    <>
      <h3>Category performance</h3>
      <p>Merchandise sales before discounts, tax and delivery fees.</p>
      {q.data.departments.length === 0 && <p>No delivered sales yet.</p>}
      {q.data.departments.map((d: any) => (
        <div className="listrow" key={d._id}>
          <b>{d._id}</b>
          <span>{d.units} packs</span>
          <strong>{rs(d.gross)}</strong>
        </div>
      ))}
      <h3>Top-selling products</h3>
      {q.data.products.map((p: any) => (
        <div className="listrow" key={p._id}>
          <b>{p.name}</b>
          <span>{p.units} packs</span>
          <strong>{rs(p.gross)}</strong>
        </div>
      ))}
    </>
  );
}
