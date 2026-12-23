import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import L from "leaflet";
import {
  MapContainer,
  Marker,
  CircleMarker,
  Tooltip,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { api, get, err, useShop } from "./state";
type Point = { lat: number; lng: number };
type Place = Point & { line: string; city: string; postcode: string };
const pin = L.divIcon({
  className: "destination-pin",
  html: "",
  iconSize: [20, 20],
  iconAnchor: [10, 10],
});
function SelectPin({
  point,
  select,
}: {
  point: Point | null;
  select: (p: Point) => void;
}) {
  const map = useMap();
  useMapEvents({ click: (e) => select(e.latlng) });
  useEffect(() => {
    if (point) map.panTo(point);
  }, [point, map]);
  return point ? (
    <Marker
      position={point}
      icon={pin}
      draggable
      eventHandlers={{ dragend: (e) => select(e.target.getLatLng()) }}
    />
  ) : null;
}
export function LocationPicker({
  confirm,
}: {
  confirm: (name: string) => void;
}) {
  const { user } = useShop(),
    cache = useQueryClient();
  const [point, setPoint] = useState<Point | null>(null),
    [line, setLine] = useState(""),
    [city, C] = useState("Kathmandu"),
    [postcode, Z] = useState(""),
    [label, T] = useState("Home"),
    [landmark, M] = useState("");
  const [query, Q] = useState(""),
    [matches, H] = useState<Place[]>([]),
    [message, S] = useState(""),
    [busy, B] = useState(false);
  const version = useRef(0);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  const { data: store } = useQuery({
    queryKey: ["nearest-store", postcode, point?.lat, point?.lng],
    queryFn: async () =>
      (await api.post("/geo/service", { postcode, point: point || undefined }))
        .data.data,
    enabled: !!user && /^\d{5}(?:\d{2})?$/.test(postcode),
  });
  const saved = useQuery({
    queryKey: ["addresses", user?.id],
    queryFn: () => get("/addresses"),
    enabled: !!user,
  });
  useEffect(() => {
    if (query.trim().length < 3 || !user) {
      H([]);
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await api.post(
          "/geo/search",
          { q: query },
          { signal: abort.signal },
        );
        H(r.data.data);
        S(
          r.data.data.length
            ? ""
            : "No addresses found. Enter your street address below.",
        );
      } catch {
        if (!abort.signal.aborted)
          S("Search unavailable. Enter your street address below.");
      }
    }, 450);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, user]);
  async function select(p: Point) {
    const seq = ++version.current;
    setPoint({ lat: p.lat, lng: p.lng });
    S("Looking up this pin...");
    try {
      const { data } = await api.post("/geo/reverse", {
        lat: p.lat,
        lng: p.lng,
      });
      if (seq !== version.current) return;
      const a = data.data[0];
      if (a) {
        setLine(a.line);
        if (a.city) C(a.city);
        if (a.postcode) Z(a.postcode);
      }
      S(
        a
          ? "Check the address before confirming."
          : "Pin selected. Enter your address below.",
      );
    } catch {
      if (seq === version.current) S("Pin selected. Enter your address below.");
    }
  }
  function detect() {
    if (!navigator.geolocation) {
      S("GPS unavailable. Select a map point or enter an address.");
      return;
    }
    const seq = ++version.current;
    S("Waiting for device permission...");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (version.current === seq)
          void select({ lat: p.coords.latitude, lng: p.coords.longitude });
      },
      (e) => {
        if (version.current === seq)
          S(
            e.code === 1
              ? "Permission denied. Enter an address or select a map point."
              : "GPS unavailable. Enter an address or select a map point.",
          );
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }
  function remember(a: any) {
    localStorage.setItem("fresh-address:" + user!.id, a._id);
    window.dispatchEvent(new Event("fresh-address-confirmed"));
    confirm(a.city || a.label);
  }
  if (!user)
    return (
      <>
        <h2>Delivery location</h2>
        <p>We deliver in Kathmandu, Lalitpur and Bhaktapur.</p>
        {["Kathmandu", "Lalitpur", "Bhaktapur"].map((name) => (
          <button key={name} onClick={() => confirm(name)}>
            {name}
          </button>
        ))}
        <p>
          <Link className="primary" to="/login">
            Sign in to save a delivery address
          </Link>
        </p>
      </>
    );
  return (
    <>
      <h2>Delivery location</h2>
      {saved.data?.length > 0 && (
        <label>
          Saved addresses
          <select
            defaultValue=""
            onChange={async (e) => {
              const a = saved.data.find((x: any) => x._id === e.target.value);
              if (!a) return;
              try {
                const r = await api.post("/geo/service", {
                  postcode: a.postcode,
                });
                if (!r.data.data) {
                  S("This address is outside our service area.");
                  return;
                }
                remember(a);
              } catch (error) {
                S(err(error));
              }
            }}
          >
            <option value="">Choose a saved address</option>
            {saved.data.map((a: any) => (
              <option key={a._id} value={a._id}>
                {a.label} - {a.line}
              </option>
            ))}
          </select>
        </label>
      )}
      <button type="button" onClick={detect}>
        Detect current location
      </button>
      <small>Uses GPS once. You can also type your address.</small>
      <label>
        Search for an address
        <input
          value={query}
          maxLength={180}
          onChange={(e) => Q(e.target.value)}
        />
      </label>
      {matches.map((m, i) => (
        <button
          className="listrow"
          key={i}
          onClick={() => {
            version.current++;
            Q("");
            setPoint({ lat: m.lat, lng: m.lng });
            setLine(m.line);
            C(m.city);
            Z(m.postcode);
            S("");
          }}
        >
          {m.line}
        </button>
      ))}
      <MapContainer
        className="address-map"
        center={[27.7172, 85.324]}
        zoom={13}
        scrollWheelZoom={false}
      >
        <TileLayer
          url={
            import.meta.env.VITE_MAP_TILE_URL ||
            "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          }
          attribution={
            import.meta.env.VITE_MAP_ATTRIBUTION ||
            "© OpenStreetMap contributors"
          }
        />
        {store?.point && (
          <CircleMarker
            center={[store.point.coordinates[1], store.point.coordinates[0]]}
            radius={7}
          >
            <Tooltip>{store.name}</Tooltip>
          </CircleMarker>
        )}
        <SelectPin point={point} select={select} />
      </MapContainer>
      {store && <p>Delivery from {store.name}</p>}
      {point && (
        <button
          onClick={() => {
            version.current++;
            setPoint(null);
          }}
        >
          Remove map pin
        </button>
      )}
      <form
        className="address-fields"
        onSubmit={async (e) => {
          e.preventDefault();
          B(true);
          try {
            const service = (
              await api.post("/geo/service", {
                postcode,
                point: point || undefined,
              })
            ).data.data;
            if (!service) {
              S("This postcode is outside our delivery area.");
              return;
            }
            const a = (
              await api.post("/addresses", {
                label,
                line,
                city,
                postcode,
                landmark,
                store: service.code,
                ...point,
              })
            ).data.data;
            await cache.invalidateQueries({ queryKey: ["addresses"] });
            remember(a);
          } catch (error) {
            S(err(error));
          } finally {
            B(false);
          }
        }}
      >
        <label>
          Address type
          <select value={label} onChange={(e) => T(e.target.value)}>
            {["Home", "Work", "Other"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Street address
          <input
            required
            minLength={6}
            maxLength={300}
            value={line}
            onChange={(e) => {
              version.current++;
              setLine(e.target.value);
            }}
          />
        </label>
        <label>
          City
          <input
            required
            maxLength={100}
            value={city}
            onChange={(e) => C(e.target.value)}
          />
        </label>
        <label>
          Postal code
          <input
            required
            pattern="[0-9]{5}([0-9]{2})?"
            value={postcode}
            onChange={(e) => Z(e.target.value.trim())}
          />
        </label>
        <label>
          Landmark (optional)
          <input
            value={landmark}
            maxLength={160}
            onChange={(e) => M(e.target.value)}
          />
        </label>
        <button className="primary" disabled={busy}>
          Confirm location
        </button>
      </form>
      <p role="status">{message}</p>
    </>
  );
}
