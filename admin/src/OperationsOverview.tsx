import flow from "../../shared/orderFlow.json";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { api, get, err, rs, useShop } from "../../frontend/src/state";

type Delivery = {
  id: string;
  status: string;
  slot: string;
  store: string;
  partner: string;
  eta?: string;
  delayed?: boolean;
  issue?: string;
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
  const { user, notify } = useShop();
  const [search, Q] = useState(""),
    [status, S] = useState(""),
    [store, C] = useState("");
  const partners = useQuery({
    queryKey: ["partners"],
    queryFn: () => get("/partners"),
    enabled: user?.role === "admin" || user?.role==="dispatch",
  });
  const filtered = (query.data || []).filter(
    (d) =>
      d.id.includes(search.trim().replace(/^#/, "")) &&
      (!store || d.store === store) &&
      (!status || d.status === status),
  );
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
    for (const delivery of filtered) {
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
  }, [query.data, query.dataUpdatedAt, search, status, store]);
  return (
    <>
      <p>
        {query.data?.length || 0} active deliveries
        {partners.data && " · " + partners.data.length + " partners online"}
      </p>
      <div className="filters">
        <label>
          Order search
          <input value={search} onChange={(e) => Q(e.target.value)} />
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => S(e.target.value)}>
            <option value="">All statuses</option>
            {flow.active.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Store
          <select value={store} onChange={(e) => C(e.target.value)}>
            <option value="">All stores</option>
            {[...new Set(query.data?.map((x) => x.store))].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      </div>
      <div ref={container} className="map" aria-label="Active delivery map" />
      {query.error && <p role="alert">{err(query.error)}</p>}
      {query.data?.length === 0 && <p>No active deliveries.</p>}
      {filtered.map((d) => (
        <div key={d.id}>
          <Link className="listrow" key={d.id} to={"/orders/" + d.id}>
            <b>#{d.id.slice(-6)}</b>
            <span>{d.status.replaceAll("_", " ")}</span>
            <small>
              {d.delayed && "Delayed · "}
              {d.eta &&
                "Estimated " + new Date(d.eta).toLocaleTimeString() + " · "}
              {d.location &&
                Date.now() - Date.parse(d.location.at) > 90000 &&
                "Stale · "}
              {d.location
                ? (d.location.simulated ? "Simulated · " : "GPS · ") +
                  new Date(d.location.at).toLocaleTimeString()
                : "Awaiting location"}
            </small>
          </Link>
          {(user?.role === "admin" || user?.role==="dispatch") && (
            <details>
              <summary>Manage delivery</summary>
              {d.status === "PARTNER_ASSIGNED" && (
                <select
                  aria-label="Reassign courier"
                  value={d.partner}
                  onChange={async (e) => {
                    try {
                      await api.post("/orders/" + d.id + "/status", {
                        status: "PARTNER_ASSIGNED",
                        partner: e.target.value, expectedPartner:d.partner,
                      });
                      await query.refetch();
                    } catch (error) {
                      notify(err(error));
                    }
                  }}
                >
                  {partners.data?.map((p: any) => (
                    <option key={p._id} value={p._id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const issue = new FormData(e.currentTarget).get("issue");
                  try {
                    await api.put("/delivery-issues/" + d.id, { issue });
                    await query.refetch();
                    notify("Delivery issue saved");
                  } catch (error) {
                    notify(err(error));
                  }
                }}
              >
                <label>
                  Delivery issue
                  <input name="issue" defaultValue={d.issue} maxLength={400} />
                </label>
                <button>Save issue</button>
              </form>
            </details>
          )}
        </div>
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
