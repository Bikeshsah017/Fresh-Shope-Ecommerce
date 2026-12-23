import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import {
  MapContainer,
  TileLayer,
  CircleMarker,
  Tooltip,
  Marker,
  Polyline,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { get, useShop } from "./state";
type XY = [number, number];
type Sample = {
  order: string;
  point: { coordinates: XY };
  at: string;
  accuracy: number;
  simulated: boolean;
};
type Route = {
  distance: number;
  duration: number;
  arrival: string;
  geometry: { coordinates: XY[] };
  steps: string[];
  nearDestination: boolean;
};
const vehicle = L.divIcon({
  html: "&#128666;",
  className: "courier-marker",
  iconSize: [34, 34],
  iconAnchor: [17, 17],
});
export function Tracking({ order }: { order: any }) {
  const { socket, user, notify } = useShop();
  const panel = useRef<HTMLElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [point, P] = useState<Sample | null>(null),
    [route, R] = useState<Route | null>(null),
    [routeState, RS] = useState("Checking road route..."),
    [attempt, retry] = useState(0);
  const [connected, C] = useState(!!socket?.connected),
    [tileError, T] = useState(false),
    [now, N] = useState(Date.now());
  const [mode, M] = useState<"off" | "gps" | "simulation">("off"),
    [speed, S] = useState(1),
    progress = useRef(0);
  const firstFix = useRef(false);
  const driver = user?.role === "delivery" && user.id === String(order.partner);
  const pickup: XY = order.pickupLocation?.coordinates || [85.324, 27.7172];
  const destination: XY | null =
    order.address.lng != null && order.address.lat != null
      ? [order.address.lng, order.address.lat]
      : null;
  const coords = (xy: XY): L.LatLngTuple => [xy[1], xy[0]];
  function fit() {
    const positions: L.LatLngTuple[] = [coords(pickup)];
    if (destination) positions.push(coords(destination));
    if (point) positions.push(coords(point.point.coordinates));
    if (route) positions.push(...route.geometry.coordinates.map(coords));
    map?.fitBounds(L.latLngBounds(positions), {
      padding: [30, 30],
      maxZoom: 16,
    });
  }
  useEffect(() => {
    if (!map) return;
    fit();
    if (location.hash === "#delivery-map") panel.current?.scrollIntoView();
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  useEffect(() => {
    let alive = true;
    const receive = (p: Sample | null) => {
      if (alive && p && p.order === order._id)
        P((old) => (!old || Date.parse(old.at) <= Date.parse(p.at) ? p : old));
    };
    const load = () =>
      get("/tracking/" + order._id)
        .then(receive)
        .catch(() => {});
    const join = () => {
      C(true);
      socket?.emit(
        "tracking:subscribe",
        { deliveryId: order._id },
        (ack: any) => {
          if (alive && ack.ok) void load();
        },
      );
    };
    const disconnect = () => {
      C(false);
      M("off");
    };
    const eta = (e: any) => {
      if (e.deliveryId === order._id)
        R((r) => (r ? { ...r, arrival: e.arrival, distance: e.distance } : r));
    };
    const stopped = (e: any) => {
      if (e.deliveryId === order._id) {
        M("off");
        P(null);
        R(null);
      }
    };
    const routed = (e: Route & { deliveryId: string }) => {
      if (e.deliveryId === order._id) {
        R(e);
        RS("");
      }
    };
    void load();
    if (socket?.connected) join();
    socket
      ?.on("connect", join)
      .on("disconnect", disconnect)
      .on("delivery:location:received", receive)
      .on("delivery:eta:update", eta)
      .on("delivery:route:update", routed)
      .on("delivery:tracking:stopped", stopped);
    const timer = setInterval(() => N(Date.now()), 5000);
    return () => {
      alive = false;
      clearInterval(timer);
      socket
        ?.off("connect", join)
        .off("disconnect", disconnect)
        .off("delivery:location:received", receive)
        .off("delivery:eta:update", eta)
        .off("delivery:route:update", routed)
        .off("delivery:tracking:stopped", stopped);
      if (socket?.connected)
        socket.emit("tracking:unsubscribe", { deliveryId: order._id });
    };
  }, [socket, order._id, order.partner]);
  useEffect(() => {
    if (map && point && !firstFix.current) {
      firstFix.current = true;
      map.panTo(coords(point.point.coordinates));
    }
  }, [map, point]);
  useEffect(() => {
    let alive = true;
    async function refresh() {
      try {
        const r = await get("/routing/" + order._id);
        if (alive) {
          R(r);
          RS(r ? "" : "Road route and ETA unavailable.");
        }
      } catch {
        if (alive) {
          R(null);
          RS("Road routing unavailable.");
        }
      }
    }
    void refresh();
    const timer = setInterval(refresh, 60000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [order._id, order.partner, attempt, !!point]);
  useEffect(() => {
    if (!driver || !socket?.connected || mode === "off") return;
    let watch: number | undefined,
      alive = true,
      lastSent = 0,
      latest: GeolocationPosition | null = null;
    function send(
      lat: number,
      lng: number,
      accuracy: number,
      at: number,
      heading: number | null,
      speed: number | null,
      simulated: boolean,
    ) {
      if (!alive || !socket?.connected) return;
      socket.emit(
        "delivery:location:update",
        {
          deliveryId: order._id,
          latitude: lat,
          longitude: lng,
          accuracy,
          timestamp: Math.round(at),
          heading,
          speed,
          simulated,
        },
        (ack: any) => {
          if (alive && !ack.ok) {
            notify(ack.error);
            M("off");
          }
        },
      );
    }
    function tick() {
      if (
        mode === "gps" &&
        latest &&
        latest.timestamp > lastSent &&
        Date.now() - latest.timestamp < 90000
      ) {
        lastSent = latest.timestamp;
        const v = latest.coords;
        send(
          v.latitude,
          v.longitude,
          v.accuracy,
          lastSent,
          v.heading,
          v.speed,
          false,
        );
      }
      if (mode === "simulation" && import.meta.env.DEV) {
        const end = destination || [pickup[0] + 0.012, pickup[1] + 0.008];
        const points = simulationPath.current || [pickup, end];
        const t = progress.current * (points.length - 1),
          i = Math.floor(t),
          j = Math.min(i + 1, points.length - 1);
        send(
          points[i][1] + (points[j][1] - points[i][1]) * (t - i),
          points[i][0] + (points[j][0] - points[i][0]) * (t - i),
          12,
          Date.now(),
          null,
          null,
          true,
        );
        if (progress.current >= 1) M("off");
        progress.current = Math.min(1, progress.current + 0.05 * speed);
      }
    }
    if (mode === "gps") {
      if (!navigator.geolocation) {
        notify("GPS unavailable.");
        M("off");
        return;
      }
      watch = navigator.geolocation.watchPosition(
        (p) => {
          latest = p;
          if (!lastSent) tick();
        },
        (e) => {
          notify(e.message);
          if (e.code === 1) M("off");
        },
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
      );
    } else tick();
    const timer = setInterval(tick, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
    };
  }, [driver, socket, mode, speed, order._id]);
  const simulationPath = useRef<XY[] | null>(null);
  return (
    <section className="panel tracking-panel" id="delivery-map" ref={panel}>
      <div className="between">
        <h2>Live delivery tracking</h2>
        <span>{connected ? "Connected" : "Reconnecting..."}</span>
      </div>
      <div role="region" aria-label="Delivery tracking map">
        <MapContainer
          className="map"
          center={coords(pickup)}
          zoom={14}
          ref={setMap}
        >
          <TileLayer
            url={
              import.meta.env.VITE_MAP_TILE_URL ||
              "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            }
            attribution={
              import.meta.env.VITE_MAP_ATTRIBUTION ||
              "\u00a9 OpenStreetMap contributors"
            }
            eventHandlers={{
              tileerror: () => T(true),
              tileload: () => T(false),
            }}
          />
          <CircleMarker
            center={coords(pickup)}
            pathOptions={{ color: "#166534" }}
          >
            <Tooltip>Pickup store</Tooltip>
          </CircleMarker>
          {destination && (
            <CircleMarker
              center={coords(destination)}
              pathOptions={{ color: "#c46b18" }}
            >
              <Tooltip>Delivery destination</Tooltip>
            </CircleMarker>
          )}
          {route && (
            <Polyline
              className="delivery-road"
              positions={route.geometry.coordinates.map(coords)}
              pathOptions={{
                color: "#337a52",
                weight: 4,
              }}
            />
          )}
          {point && (
            <Marker
              position={coords(point.point.coordinates)}
              icon={vehicle}
              title="Delivery partner"
            />
          )}
        </MapContainer>
      </div>
      <div className="track-actions">
        <button onClick={fit}>Fit route</button>
        <button
          onClick={async () => {
            try {
              if (document.fullscreenElement) await document.exitFullscreen();
              else await panel.current?.requestFullscreen();
            } catch {
              notify("Full screen unavailable.");
            }
          }}
        >
          Full screen
        </button>
      </div>
      {tileError && (
        <p>Street tiles unavailable. GPS coordinates appear below.</p>
      )}
      {route ? (
        <>
          <p>
            {(route.distance / 1000).toFixed(1)} km remaining · Estimated
            arrival in{" "}
            {Math.max(0, Math.ceil((Date.parse(route.arrival) - now) / 60000))}{" "}
            min{route.nearDestination ? " · Near destination" : ""}
          </p>
          {driver && (
            <details>
              <summary>Navigation directions</summary>
              <ol>
                {route.steps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            </details>
          )}
        </>
      ) : (
        <p>
          {routeState}{" "}
          <button onClick={() => retry((x) => x + 1)}>Retry route</button>
        </p>
      )}
      <p>
        {point
          ? (point.simulated ? "Simulated location" : "GPS update") +
            " · " +
            new Date(point.at).toLocaleTimeString("en-NP", {
              timeZone: "Asia/Kathmandu",
            }) +
            " NPT · ±" +
            Math.round(point.accuracy) +
            " m at " +
            point.point.coordinates[1].toFixed(5) +
            ", " +
            point.point.coordinates[0].toFixed(5) +
            (now - Date.parse(point.at) > 90000 ? " · Stale location" : "")
          : "Waiting for the delivery partner to share a location."}
      </p>
      {driver && (
        <button
          disabled={!connected}
          onClick={() => M(mode === "gps" ? "off" : "gps")}
        >
          {mode === "gps" ? "Stop sharing" : "Share GPS for this delivery"}
        </button>
      )}
      {driver && import.meta.env.DEV && (
        <details>
          <summary>Development GPS simulation</summary>
          <p>
            Uses a road route when available, otherwise a sample path from
            pickup. All updates are marked simulated.
          </p>
          <label>
            Simulation speed
            <select value={speed} onChange={(e) => S(Number(e.target.value))}>
              {[1, 2, 4].map((x) => (
                <option key={x} value={x}>
                  {x}×
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={!connected}
            onClick={() => {
              if (mode === "simulation") M("off");
              else {
                if (!progress.current)
                  simulationPath.current = route?.geometry.coordinates || null;
                M("simulation");
              }
            }}
          >
            {mode === "simulation"
              ? "Pause simulation"
              : progress.current
                ? "Resume simulation"
                : "Start simulation"}
          </button>
          <button
            onClick={() => {
              M("off");
              progress.current = 0;
              simulationPath.current = null;
            }}
          >
            Reset simulation
          </button>
        </details>
      )}
    </section>
  );
}
