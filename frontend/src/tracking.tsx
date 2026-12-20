import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { get, useShop, err } from "./state";
export function Tracking({ order }: { order: any }) {
  const { socket, user, notify } = useShop();
  const root = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    marker = useRef<L.CircleMarker | null>(null),
    watch = useRef<number | undefined>(undefined);
  const [eta, E] = useState("");
  const [tileError, setTileError] = useState(false);
  const [point, P] = useState<any>(null),
    [sharing, S] = useState(false),
    [now, N] = useState(Date.now());
  useEffect(() => {
    const m = L.map(root.current!).setView([27.7172, 85.324], 14);
    map.current = m;
    L.tileLayer(
      import.meta.env.VITE_MAP_TILE_URL ||
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        attribution:
          import.meta.env.VITE_MAP_ATTRIBUTION ||
          "© OpenStreetMap contributors",
      },
    ).on("tileerror", () => setTileError(true)).on("tileload", () => setTileError(false)).addTo(m);
    L.circleMarker([27.7172, 85.324], { color: "#166534" })
      .addTo(m)
      .bindTooltip("Kathmandu market (demo dispatch point)");
    if (order.address.lat != null && order.address.lng != null)
      L.circleMarker([order.address.lat, order.address.lng], {
        color: "#c46b18",
      })
        .addTo(m)
        .bindTooltip("Destination");
    let live = true;
    const load = () =>
      get("/tracking/" + order._id)
        .then((p) => {
          if (live) P(p);
        })
        .catch((e) => notify(err(e)));
    void load();
    if (window.location.hash === "#delivery-map") {
      document.getElementById("delivery-map")?.scrollIntoView();
    }
    const staffPoll = user?.role === "admin" || user?.role === "warehouse"
      ? window.setInterval(load, 5000) : undefined;
    const listener = (p: any) => {
      if (p.order === order._id) P(p);
    };
    socket?.on("tracking:point", listener);
    socket?.on("connect", load);
    const interval = setInterval(() => N(Date.now()), 10000);
    return () => {
      live = false;
      socket?.off("tracking:point", listener);
      socket?.off("connect", load);
      clearInterval(interval);
      window.clearInterval(staffPoll);
      if (watch.current !== undefined)
        navigator.geolocation.clearWatch(watch.current);
      m.remove();
      map.current = null;
      marker.current = null;
    };
  }, [order._id, socket, user?.role]);
  useEffect(() => {
    if (!point || !map.current) return;
    const [lng, lat] = point.point.coordinates;
    if (marker.current) marker.current.setLatLng([lat, lng]);
    else
      marker.current = L.circleMarker([lat, lng], {
        color: "#2148a0",
        fillOpacity: 1,
        radius: 9,
      })
        .addTo(map.current)
        .bindTooltip("Delivery partner");
    map.current.panTo([lat, lng]);
  }, [point]);
  useEffect(() => {
    let live = true;
    let poly: L.Polyline | undefined;
    async function route() {
      try {
        const r = await get("/routing/" + order._id);
        if (!live || !map.current || !r) return;
        poly?.remove();
        poly = L.polyline(
          r.geometry.coordinates.map(([lng, lat]: number[]) => [lat, lng]),
          { color: "#426d47" },
        ).addTo(map.current);
        E(
          (r.distance / 1000).toFixed(1) +
            " km · " +
            Math.ceil(r.duration / 60) +
            " min estimated",
        );
      } catch {
        if (live) E("Road routing unavailable");
      }
    }
    void route();
    const interval = setInterval(route, 60000);
    return () => {
      live = false;
      clearInterval(interval);
      poly?.remove();
    };
  }, [order._id]);
  function stop() {
    if (watch.current !== undefined)
      navigator.geolocation.clearWatch(watch.current);
    watch.current = undefined;
    S(false);
  }
  function start() {
    if (!navigator.geolocation) {
      notify("Geolocation unavailable.");
      return;
    }
    watch.current = navigator.geolocation.watchPosition(
      (p) =>
        socket?.emit(
          "tracking:update",
          {
            order: order._id,
            lat: p.coords.latitude,
            lng: p.coords.longitude,
            accuracy: p.coords.accuracy,
            at: Math.round(p.timestamp),
          },
          (r: any) => {
            if (!r.ok) {
              notify(r.error);
              stop();
            }
          },
        ),
      (e) => {
        notify(e.message);
        if (e.code === e.PERMISSION_DENIED) stop();
      },
      { enableHighAccuracy: true, timeout: 20000 },
    );
    S(true);
  }
  return (
    <section id="delivery-map" className="panel">
      <h2>Live delivery tracking</h2>
      <div className="map" ref={root} />
      {tileError && <p>Street map tiles are unavailable. The markers still show the latest positions.</p>}
      {eta && <p>{eta}</p>}
      <p>
        {point
          ? (point.simulated ? "Simulated location" : "GPS update") +
            " · " +
            new Date(point.at).toLocaleTimeString("en-NP", {
              timeZone: "Asia/Kathmandu",
            }) +
            " NPT" +
            " · ±" +
            Math.round(point.accuracy) +
            " m at " +
            point.point.coordinates[1].toFixed(5) + ", " + point.point.coordinates[0].toFixed(5) +
            (now - Date.parse(point.at) > 90000 ? " · Stale location" : "")
          : "Waiting for the delivery partner to share a location."}
      </p>
      {user?.role === "delivery" && (
        <button onClick={sharing ? stop : start}>
          {sharing ? "Stop sharing" : "Share GPS for this delivery"}
        </button>
      )}
      {user?.role === "delivery" && import.meta.env.DEV && (
        <button
          onClick={() => {
            socket?.emit(
              "tracking:update",
              {
                order: order._id,
                lat: 27.7172 + Math.random() / 1000,
                lng: 85.324 + Math.random() / 1000,
                accuracy: 15,
                at: Date.now(),
                simulated: true,
              },
              (r: any) => notify(r.ok ? "Simulated point sent" : r.error),
            );
          }}
        >
          Send simulated route point
        </button>
      )}
    </section>
  );
}
