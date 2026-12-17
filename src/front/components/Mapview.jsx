import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { Container, Spinner, Alert } from "react-bootstrap";
// Tanda 7G2 — Migración Leaflet → MapLibre GL.
//
// ¿Por qué? Los tiles de OpenStreetMap que usaba Leaflet son IMÁGENES
// ya renderizadas: al rotar el mapa, los nombres de calles giraban con
// él como una foto. MapLibre usa tiles VECTORIALES: las etiquetas son
// texto que el renderizador mantiene siempre horizontal mientras giras
// o inclinas — la rotación "como Google Maps" de verdad:
//   - dos dedos en móvil/tablet → rota e inclina
//   - click derecho + arrastrar (o Ctrl + arrastrar) en desktop → rota
//   - brújula del control de navegación → click → norte arriba
//
// Tiles: OpenFreeMap (https://openfreemap.org) — gratuito, sin API key,
// estilo "liberty" (aspecto OSM clásico, coherente con el mapa anterior).
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import { FiCompass, FiChevronLeft, FiChevronRight, FiGlobe, FiUsers, FiBriefcase } from "react-icons/fi";

import useGlobalReducer from "../hooks/useGlobalReducer";
import { createMarkerAvatarElement } from "./MarkerAvatar";
import { EventModal } from "./EventModal";
// Tanda 7X — panel Discover (eventos del mundo) desplegable sobre el mapa.
import { DiscoverPanel } from "./DiscoverPanel";
// Tanda 7F2 — el mapa se refresca en tiempo real: ping "event:changed"
// del socket (cambios de cualquier usuario afectado) + evento DOM local
// (cambios hechos en este navegador desde modales fuera del mapa).
import { getSocket, EVENTS_CHANGED_EVENT } from "../services/socket";
import "./mapview.css";
import { getTheme } from "../services/theme";

// Map style follows the app theme. "dark" is OpenFreeMap's dark style;
// if it ever fails to load we fall back to the light "liberty" style.
const MAP_STYLES = {
  light: "https://tiles.openfreemap.org/styles/liberty",
  dark: "https://tiles.openfreemap.org/styles/dark",
};
const mapStyleFor = (theme) => MAP_STYLES[theme] || MAP_STYLES.light;

// Hover rule for the marker tooltip — has to live in a stylesheet (CSS
// rules don't run inline), so we inject it once via a <style> tag at the
// top of the rendered tree. Everything else about the marker is inline
// inside createMarkerAvatarElement to avoid cascade fights.
//
// COMPORTAMIENTO POR DISPOSITIVO:
//   Desktop (hover disponible):
//     - hover sobre marker → tooltip visible
//     - click sobre marker → abre modal directo
//   Touch (móvil/tablet — sin hover):
//     - el :hover CSS no se aplica (lo silenciamos abajo)
//     - 1er tap sobre marker → JS añade .peeked al wrapper → tooltip
//       visible (mismo efecto que hover en desktop)
//     - 2º tap sobre el MISMO marker → abre modal de detalle
//     - tap en mapa → quita .peeked (reset peek)
//
// La clase `.peeked` la añade/quita Mapview vía useEffect cuando
// cambia el estado `peekedMarkerId`. Se busca el wrapper por
// data-event-id (inyectado por createMarkerAvatarElement).
const MARKER_HOVER_CSS = `
.sq-marker-wrapper:hover .sq-marker-tip-floater {
  opacity: 1 !important;
  transform: translateX(-50%) translateY(-2px) !important;
}
@media (hover: none) {
  /* En táctil silenciamos el :hover (Safari/iOS lo dispara
     fantasmagóricamente tras el tap) y dejamos que el JS gestione
     la visibilidad vía .peeked, que es estable y predecible. */
  .sq-marker-wrapper:hover .sq-marker-tip-floater { opacity: 0 !important; }
  .sq-marker-wrapper.peeked .sq-marker-tip-floater {
    opacity: 1 !important;
    transform: translateX(-50%) translateY(-2px) !important;
  }
}

/* Tanda 7X — botón flotante que despliega el panel Discover. Mismo
   lenguaje glassmorphism que la pill nav.
   Tanda 7X7 — FIX UX (móvil): antes era position:absolute (anclado al
   contenedor del mapa); al abrir un modal de Bootstrap ese anclaje se
   volvía frágil y el botón saltaba arriba, sobre el navbar. Ahora es
   position:fixed anclado al VIEWPORT (siempre justo debajo del navbar,
   top 68px = 56 navbar + 12), z-index por DEBAJO del navbar (1030) y
   del backdrop de modales (1040), y se oculta mientras hay un modal
   abierto — igual que la pill de abajo. */
.sq-discover-fab {
  position: fixed;
  top: 68px; left: 12px;
  z-index: 1020;
  display: inline-flex; align-items: center; gap: 0.4rem;
  padding: 0.45rem 0.85rem;
  background: rgba(var(--sq-bg-rgb), 0.82);
  border: 1px solid rgba(var(--sq-ink-rgb), 0.1);
  border-radius: 999px;
  color: var(--sq-text); font-weight: 600; font-size: 0.85rem;
  cursor: pointer;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
          backdrop-filter: blur(16px) saturate(160%);
  transition: border-color 0.15s ease, color 0.15s ease, transform 0.12s ease;
}
.sq-discover-fab:hover { border-color: var(--sq-indigo); color: var(--sq-text-strong); }
.sq-discover-fab:active { transform: scale(0.96); }
/* Fuera mientras hay un modal abierto (mismo criterio que .sq-bottom-nav). */
body.modal-open .sq-discover-fab { display: none; }

/* Tanda 7X7 — Controles de MapLibre (zoom +/− y brújula "volver al
   norte"): mismo tratamiento que el FAB. Antes estaban anclados a la
   esquina del mapa (position:absolute) y quedaban TAPADOS por el navbar
   / saltaban en móvil. Ahora position:fixed al VIEWPORT, top 68px (=56
   navbar + 12) para que queden justo debajo del navbar como el FAB,
   right 12px, z-index por debajo del navbar (1030) y del backdrop de
   modales (1040). El selector va scopeado bajo .sq-map-wrapper para
   ganar especificidad sobre la regla por defecto de MapLibre. */
.sq-map-wrapper .maplibregl-ctrl-top-right {
  position: fixed;
  top: calc(68px + env(safe-area-inset-top, 0px));
  right: 12px;
  z-index: 1020;
}
/* Fuera mientras hay un modal abierto (igual que el FAB y la pill). */
body.modal-open .maplibregl-ctrl-top-right { display: none; }

/* #2 — Event skipper: sits just under the Discover pill. ‹ mode › lets you
   step through events on the map; the centre circle toggles all/friends/
   business. */
.sq-event-skipper {
  position: fixed;
  top: calc(68px + env(safe-area-inset-top, 0px)); left: 12px;
  z-index: 1000;
  display: flex; align-items: center; gap: 4px;
  background: rgba(var(--sq-bg-rgb), 0.92);
  border: 1px solid var(--sq-line); border-radius: 999px;
  padding: 4px;
  box-shadow: 0 4px 14px rgba(0,0,0,0.45);
  -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
}
.sq-skip-arrow {
  width: 30px; height: 30px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  background: transparent; border: none; color: var(--sq-text); cursor: pointer;
}
.sq-skip-arrow:hover { background: rgba(var(--sq-ink-rgb), 0.08); color: var(--sq-text-strong); }
.sq-skip-arrow:disabled { opacity: 0.35; cursor: default; }
.sq-skip-mode {
  min-width: 34px; height: 34px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center; gap: 3px;
  background: linear-gradient(135deg,var(--sq-grad-b),var(--sq-grad-a)); border: none;
  color: var(--sq-on-accent); cursor: pointer; font-size: 0.62rem; font-weight: 700;
  padding: 0 6px;
}
.sq-skip-mode:hover { filter: brightness(1.08); }
.sq-skip-count {
  font-size: 0.6rem; color: var(--sq-text-2); padding: 0 4px; min-width: 30px; text-align: center;
}
body.modal-open .sq-event-skipper { display: none; }
`;

// Detecta si el dispositivo NO tiene capacidad de hover (móvil/tablet).
const isTouchDevice = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(hover: none)").matches;

// Tanda 7X4 — forward-geocode ligero (Nominatim, mismo proveedor que
// EventModal/DiscoverPanel) para las cards de Discover SIN coordenadas
// (HasData/Google Events). Con caché en memoria: clicar la misma card
// varias veces no repega a Nominatim.
const _geocodeCache = {};
const geocodeAddress = async (query) => {
  const key = query.trim().toLowerCase();
  if (key in _geocodeCache) return _geocodeCache[key];
  try {
    const params = new URLSearchParams({ format: "json", q: query.trim(), limit: "1" });
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?${params.toString()}`,
      { headers: { Accept: "application/json" } }
    );
    const arr = res.ok ? await res.json() : [];
    const hit = Array.isArray(arr) && arr[0]
      ? { lat: parseFloat(arr[0].lat), lng: parseFloat(arr[0].lon) }
      : null;
    _geocodeCache[key] = hit;
    return hit;
  } catch {
    return null;
  }
};

// Selectores que indican que hay un overlay de Bootstrap abierto.
// Usado para suprimir el map-click cuando el usuario hace clic en el
// mapa para cerrar uno de estos overlays.
const OVERLAY_OPEN_SELECTOR =
  ".modal.show, .dropdown-menu.show, .offcanvas.show";
const hasOpenOverlay = () =>
  typeof document !== "undefined" &&
  (document.body.classList.contains("modal-open") ||
    !!document.querySelector(OVERLAY_OPEN_SELECTOR));

// Estado interno en [lat, lng] (igual que la era Leaflet y que la API
// de geolocalización). MapLibre trabaja en [lng, lat] — se convierte
// SOLO en la frontera con maplibre via toLngLat.
const MADRID = [40.4168, -3.7038];
const computeCenter = (userCenter) => userCenter || MADRID;
const toLngLat = ([lat, lng]) => [lng, lat];

const startOfDay = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

const daysUntilEvent = (event) => {
  if (!event?.date) return null;
  const evDate = new Date(event.date);
  if (Number.isNaN(evDate.getTime())) return null;
  const today = startOfDay(new Date());
  const ev = startOfDay(evDate);
  return Math.round((ev.getTime() - today.getTime()) / 86400000);
};

const formatDaysUntil = (n) => {
  if (n === null) return "";
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n < 0) return `${-n} day${n === -1 ? "" : "s"} ago`;
  return `in ${n} day${n === 1 ? "" : "s"}`;
};

const formatTooltip = (event) => {
  const title = event.title || "Event";
  const when = formatDaysUntil(daysUntilEvent(event));
  const time = event.time || "";
  return [title, when, time].filter(Boolean).join(" · ");
};

// Blue "you are here" dot with a soft pulsing ring — mismo HTML que la
// versión Leaflet, ahora como elemento DOM para maplibregl.Marker.
// OJO: sin `position` inline en el div exterior — MapLibre le aplica
// .maplibregl-marker { position: absolute } y un position inline lo
// pisaría, desanclando el dot de su lat/lng (ver MarkerAvatar.jsx).
const createUserDotElement = () => {
  const host = document.createElement("div");
  host.innerHTML =
    `<div style="width:22px;height:22px;">` +
    `<div style="position:absolute;inset:-12px;border-radius:50%;` +
    `background:rgba(66,133,244,0.18);` +
    `animation:sq-user-pulse 2s ease-out infinite;` +
    `pointer-events:none;"></div>` +
    `<div style="position:absolute;top:50%;left:50%;` +
    `transform:translate(-50%,-50%);` +
    `width:16px;height:16px;` +
    `background:#4285f4;` +
    `border:3px solid #fff;border-radius:50%;` +
    `box-shadow:0 2px 6px rgba(0,0,0,0.45);` +
    `"></div>` +
    `</div>`;
  return host.firstElementChild;
};

// Predicate: does this event pass the current status filter?
//
// "all"        → legacy behaviour: hide pending invitations.
// "pending"    → show ONLY pending invitations (inverts the legacy hide).
// "created"    → only events I created.
// "going" / "maybe" / "not_going" → match against my_rsvp.
const matchesStatusFilter = (event, statusFilter, myId) => {
  switch (statusFilter) {
    case "pending":
      return event.my_status === "pending";
    case "created":
      return myId != null && event.creator_id === myId;
    case "going":
    case "maybe":
    case "not_going":
      // Pending invitations don't have an rsvp yet — exclude them.
      if (event.my_status === "pending") return false;
      return event.my_rsvp === statusFilter;
    case "all":
    default:
      return event.my_status !== "pending";
  }
};

// Three levels: private / friends (the old is_public) / public (anyone).
const visibilityOf = (event) =>
  event.visibility || (event.is_public ? "friends" : "private");

const matchesVisibilityFilter = (event, visibilityFilter) => {
  switch (visibilityFilter) {
    case "public":
    case "friends":
    case "private":
      return visibilityOf(event) === visibilityFilter;
    case "all":
    default: return true;
  }
};

// #4 — is a business open right now, per its weekly hours?
// hours = { mon: {open:"09:00", close:"18:00"}, ... }. Missing/blank day = closed.
// Best-effort using the viewer's local time (business timezone unknown).
const BIZ_DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const isBusinessOpen = (hours) => {
  if (!hours || typeof hours !== "object") return false;
  const now = new Date();
  const day = hours[BIZ_DAY_KEYS[now.getDay()]];
  if (!day || !day.open || !day.close) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  const toMin = (s) => {
    const [h, m] = String(s).split(":").map((n) => parseInt(n, 10));
    return (isNaN(h) ? 0 : h) * 60 + (isNaN(m) ? 0 : m);
  };
  const open = toMin(day.open);
  const close = toMin(day.close);
  if (close <= open) return cur >= open || cur < close; // overnight (e.g. 20:00–02:00)
  return cur >= open && cur < close;
};

// #5/#4 — pin for a followed business. Same 56px footprint as the event
// avatar (one marker size everywhere); BLACK ring distinguishes businesses
// from events; an "Open" pill mirrors the event "going" badge.
const createBusinessMarkerElement = (biz, size = 56) => {
  const wrap = document.createElement("div");
  wrap.setAttribute("data-business-id", String(biz.id));
  // No inline position (MapLibre owns it); overflow visible so the pill escapes.
  wrap.style.cssText =
    `width:${size}px;height:${size}px;display:flex;` +
    `align-items:flex-start;justify-content:center;cursor:pointer;overflow:visible;`;

  const circle = document.createElement("div");
  circle.style.cssText =
    `width:${size}px;height:${size}px;border-radius:50%;overflow:hidden;` +
    `border:3px solid #000;box-shadow:0 2px 8px rgba(0,0,0,0.45);` +
    `background:linear-gradient(135deg,var(--sq-grad-b),var(--sq-grad-a));` +
    `display:flex;align-items:center;justify-content:center;` +
    `font-size:1.4rem;box-sizing:border-box;`;
  if (biz.profile_picture_url) {
    const img = document.createElement("img");
    img.src = biz.profile_picture_url;
    img.alt = biz.name || "";
    img.style.cssText = "width:100%;height:100%;object-fit:cover;display:block;";
    img.onerror = () => { img.remove(); circle.textContent = "🏬"; };
    circle.appendChild(img);
  } else {
    circle.textContent = "🏬";
  }
  wrap.appendChild(circle);

  const badge = document.createElement("span");
  badge.style.cssText =
    `position:absolute;left:50%;top:100%;transform:translate(-50%,-50%);` +
    `background:linear-gradient(135deg,var(--sq-success),var(--sq-success));color:var(--sq-on-accent);` +
    `font-size:0.66rem;font-weight:700;padding:2px 8px;border-radius:999px;` +
    `white-space:nowrap;border:2px solid var(--sq-bg);box-shadow:0 1px 4px rgba(0,0,0,0.5);` +
    `pointer-events:none;line-height:1.15;z-index:5;`;
  badge.textContent = "Open";
  wrap.appendChild(badge);

  wrap.title = biz.name || "Business";
  return wrap;
};

export const Mapview = ({ onMapClick, onMarkerClick, onSaved }) => {
  const { store } = useGlobalReducer();
  const mapFilterDays = store?.mapFilterDays ?? null;
  const mapFilterVisibility = store?.mapFilterVisibility ?? "all";
  const mapFilterStatus = store?.mapFilterStatus ?? "all";
  const recenterMapNonce = store?.recenterMapNonce ?? 0;

  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [userCenter, setUserCenter] = useState(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [activeEventId, setActiveEventId] = useState(null);
  const [prefillCoords, setPrefillCoords] = useState(null);
  // Tanda 7X — datos del evento externo elegido en Discover con los que
  // pre-rellenar el EventModal (título, resumen, fecha, hora, dirección…).
  const [prefillEvent, setPrefillEvent] = useState(null);
  const [showDiscover, setShowDiscover] = useState(false);
  // Marcador ámbar temporal del resultado de Discover en preview.
  const previewMarkerRef = useRef(null);

  // ── UX two-tap (touch devices) ─────────────────────────────
  const [peekedMarkerId, setPeekedMarkerId] = useState(null);

  // ── Suppress map-click cuando había overlay abierto ───────
  const overlayWasOpenRef = useRef(false);

  // MapLibre se gestiona imperativamente: el mapa, el dot del usuario
  // y los markers viven en refs; React solo decide QUÉ markers existen.
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);
  const businessMarkersRef = useRef([]);
  const userMarkerRef = useRef(null);

  // #5 — businesses the user follows → persistent pins on the map.
  const [followedBiz, setFollowedBiz] = useState([]);
  // #2 — event skipper: mode toggle + current index + friend ids.
  const [skipMode, setSkipMode] = useState("all"); // all | friends | business
  const [skipIndex, setSkipIndex] = useState(-1);
  const [friendIds, setFriendIds] = useState(() => new Set());

  const [followUser, setFollowUserState] = useState(true);
  const followUserRef = useRef(true);
  const setFollowUser = (v) => {
    followUserRef.current = v;
    setFollowUserState(v);
  };

  const isProgrammaticMoveRef = useRef(false);
  const hasAutoCenteredRef = useRef(false);

  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const pendingFocusIdRef = useRef(null);
  const [forceShowEventId, setForceShowEventId] = useState(null);

  // Los handlers de click del mapa/markers se registran UNA vez sobre
  // el mapa imperativo, pero cierran sobre estado de React que cambia:
  // refs siempre actualizadas al último render (patrón estándar para
  // integrar librerías imperativas).
  const handleMapClickRef = useRef(() => {});
  const handleMarkerClickRef = useRef(() => {});
  const handleUserInteractRef = useRef(() => {});

  useEffect(() => {
    const raw = searchParams.get("event");
    if (!raw) return;
    const id = parseInt(raw, 10);
    if (!Number.isNaN(id)) pendingFocusIdRef.current = id;
  }, [searchParams]);

  const currentUser = JSON.parse(localStorage.getItem("user") || "null");
  const myId = currentUser?.id ?? null;

  // Tanda 7H — flag de vida del componente para cancelar los reintentos
  // de fetchEvents al desmontar, + tope de reintentos.
  const MAX_FETCH_RETRIES = 4;
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const fetchEvents = async () => {
    const apiUrl = import.meta.env.VITE_BACKEND_URL;
    if (!apiUrl) {
      setError("VITE_BACKEND_URL is missing from the frontend .env");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);

    // Tanda 7H — retry con TOPE y cancelable (antes: for(;;) infinito
    // sin flag de desmontaje — con el backend caído seguía reintentando
    // y haciendo setState sobre un componente muerto para siempre).
    let delay = 400;
    for (let attempt = 0; attempt <= MAX_FETCH_RETRIES; attempt++) {
      if (!aliveRef.current) return; // desmontado → abandonar en silencio
      try {
        // Tanda 7D — la autenticación viaja en la cookie httpOnly que
        // añade el parche global de fetch (services/auth.js).
        const res = await fetch(`${apiUrl}/api/events`);
        if (!aliveRef.current) return;
        if (!res.ok) {
          setError(`Failed to fetch events (${res.status})`);
          setLoading(false);
          return;
        }
        const data = await res.json();
        if (!aliveRef.current) return;
        const normalized = data
          .filter((e) => e.latitude != null && e.longitude != null)
          .map((e) => ({ ...e, position: [e.latitude, e.longitude] }));
        setEvents(normalized);
        setLoading(false);
        return;
      } catch (_) {
        await new Promise((r) => setTimeout(r, delay));
        delay = Math.min(delay * 2, 4000);
      }
    }
    // Reintentos agotados: NO se vacía nada — los markers que ya estaban
    // siguen en pantalla; el socket o el próximo aviso reintentarán.
    if (aliveRef.current) {
      setLoading(false);
      setError("Could not reach the server — showing the last loaded events.");
    }
  };

  // ── EFFECT: crear el mapa UNA vez ──────────────────────────
  useEffect(() => {
    if (mapRef.current || !containerRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: mapStyleFor(getTheme()),
      center: toLngLat(computeCenter(null)), // Madrid hasta el primer fix GPS
      zoom: 13,
    });

    // Zoom +/- , brújula (click → norte arriba) y pitch. La brújula
    // también sirve de indicador de rotación, como en Google Maps.
    map.addControl(
      new maplibregl.NavigationControl({ visualizePitch: true }),
      "top-right"
    );

    // Click en el mapa (los clicks sobre markers NO llegan aquí: los
    // markers son elementos DOM superpuestos al canvas).
    map.on("click", (e) => {
      handleMapClickRef.current({
        latitude: e.lngLat.lat,
        longitude: e.lngLat.lng,
      });
    });

    // Interacción manual → desactiva el follow del GPS. Rotar/inclinar
    // NO desactiva el follow (no cambia el centro).
    map.on("dragstart", () => handleUserInteractRef.current());
    map.on("zoomstart", () => {
      if (!isProgrammaticMoveRef.current) handleUserInteractRef.current();
    });

    // Theme switch (phone setting or the Appearance switch) → swap the
    // map style. Markers are DOM elements, so they survive setStyle.
    let currentStyle = mapStyleFor(getTheme());
    const onTheme = (e) => {
      const next = mapStyleFor(e.detail && e.detail.theme);
      if (next === currentStyle) return;
      currentStyle = next;
      map.setStyle(next);
    };
    window.addEventListener("sq:theme", onTheme);
    // The dark style failing (network, removed upstream) → light map
    // instead of a blank one. Only style-level errors, not tile hiccups.
    map.on("error", (e) => {
      const failedStyle = !map.isStyleLoaded() && currentStyle === MAP_STYLES.dark;
      if (failedStyle && !(e && e.tile)) {
        currentStyle = MAP_STYLES.light;
        map.setStyle(MAP_STYLES.light);
      }
    });

    mapRef.current = map;
    return () => {
      window.removeEventListener("sq:theme", onTheme);
      map.remove();
      mapRef.current = null;
      markersRef.current = [];
      userMarkerRef.current = null;
    };
  }, []);

  // geolocation: watchPosition + one-time auto-center on first fix
  useEffect(() => {
    fetchEvents();

    if (!navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const next = [pos.coords.latitude, pos.coords.longitude];
        setUserCenter(next);

        if (!hasAutoCenteredRef.current && mapRef.current) {
          isProgrammaticMoveRef.current = true;
          mapRef.current.flyTo({ center: toLngLat(next), zoom: 14, duration: 800 });
          hasAutoCenteredRef.current = true;
          setTimeout(() => { isProgrammaticMoveRef.current = false; }, 900);
        }
      },
      () => { /* permission denied / unavailable -> fallback Madrid */ },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 10000,
      }
    );

    return () => navigator.geolocation.clearWatch(watchId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // deep-link focus: when ?event=<id> is set, fly to that event
  useEffect(() => {
    const targetId = pendingFocusIdRef.current;
    if (!targetId || events.length === 0 || !mapRef.current) return;

    const target = events.find((e) => e.id === targetId);
    if (!target || target.latitude == null || target.longitude == null) {
      pendingFocusIdRef.current = null;
      if (searchParams.get("event")) {
        searchParams.delete("event");
        setSearchParams(searchParams, { replace: true });
      }
      return;
    }

    setFollowUser(false);
    isProgrammaticMoveRef.current = true;
    mapRef.current.flyTo({
      center: [target.longitude, target.latitude],
      zoom: 15,
      duration: 1000,
    });
    setTimeout(() => { isProgrammaticMoveRef.current = false; }, 1100);

    setForceShowEventId(targetId);

    pendingFocusIdRef.current = null;
    if (searchParams.get("event")) {
      searchParams.delete("event");
      setSearchParams(searchParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);

  // follow effect: pan to the user on each GPS update (follow ON only).
  useEffect(() => {
    if (!followUser || !userCenter || !mapRef.current) return;
    if (!hasAutoCenteredRef.current) return;
    if (isProgrammaticMoveRef.current) return;
    mapRef.current.panTo(toLngLat(userCenter), { duration: 500 });
  }, [userCenter, followUser]);

  // ── EFFECT: dot azul "you are here" ────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!userCenter) {
      if (userMarkerRef.current) {
        userMarkerRef.current.remove();
        userMarkerRef.current = null;
      }
      return;
    }
    if (!userMarkerRef.current) {
      userMarkerRef.current = new maplibregl.Marker({
        element: createUserDotElement(),
        anchor: "center",
      })
        .setLngLat(toLngLat(userCenter))
        .addTo(map);
    } else {
      userMarkerRef.current.setLngLat(toLngLat(userCenter));
    }
  }, [userCenter]);

  // Listen for "recenter" requests from the pill-nav Home button.
  useEffect(() => {
    if (!recenterMapNonce) return;
    recenterOnUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenterMapNonce]);

  // ── EFFECT (Tanda 7F2): refresco en tiempo real de los eventos ──
  // 1. "event:changed" (socket): el backend lo emite a la audiencia del
  //    evento (creador, participantes, invitados, amigos si es público)
  //    al crear/editar/borrar/responder/confirmar → refetch inmediato.
  // 2. EVENTS_CHANGED_EVENT (window): disparado por modales locales que
  //    no viven en el mapa (el "+" del pill nav) → el evento recién
  //    creado aparece al instante aunque el socket esté caído.
  useEffect(() => {
    const refresh = () => fetchEvents();

    window.addEventListener(EVENTS_CHANGED_EVENT, refresh);
    const socket = getSocket();
    if (socket) socket.on("event:changed", refresh);

    return () => {
      window.removeEventListener(EVENTS_CHANGED_EVENT, refresh);
      if (socket) socket.off("event:changed", refresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Combined filter pipeline. `forceShowEventId` always wins so the deep-link
  // ?event=<id> can never be hidden by the navbar filters.
  const visibleEvents = useMemo(() => {
    return events.filter((e) => {
      if (e.id === forceShowEventId) return true;

      // Time window — past is always hidden, future is capped by mapFilterDays.
      const days = daysUntilEvent(e);
      if (days !== null) {
        if (days < 0) return false;
        if (mapFilterDays !== null && days > mapFilterDays) return false;
      }

      if (!matchesVisibilityFilter(e, mapFilterVisibility)) return false;
      if (!matchesStatusFilter(e, mapFilterStatus, myId)) return false;

      return true;
    });
  }, [
    events,
    mapFilterDays,
    mapFilterVisibility,
    mapFilterStatus,
    myId,
    forceShowEventId,
  ]);

  // ── EFFECT: sincronizar markers de eventos ─────────────────
  // Reconstrucción completa en cada cambio de visibleEvents: son
  // elementos DOM baratos (decenas, no miles) y así el contenido
  // (going count, tooltip, foto) nunca queda desactualizado.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    visibleEvents.forEach((event) => {
      const el = createMarkerAvatarElement(
        event,
        56,
        event.going_count || 0,
        formatTooltip(event)
      );
      // stopPropagation: que el tap en un marker jamás dispare también
      // el click del mapa (que abriría el modal de crear evento).
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        handleMarkerClickRef.current(event);
      });

      const marker = new maplibregl.Marker({ element: el, anchor: "bottom" })
        .setLngLat([event.longitude, event.latitude])
        .addTo(map);
      markersRef.current.push(marker);
    });
  }, [visibleEvents]);

  // #5 — fetch the businesses the user follows once, then keep their pins.
  useEffect(() => {
    const apiUrl = import.meta.env.VITE_BACKEND_URL;
    if (!apiUrl) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${apiUrl}/api/businesses/following`);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setFollowedBiz(Array.isArray(data) ? data : []);
      } catch { /* pins are best-effort */ }
    })();
    return () => { cancelled = true; };
  }, []);

  // #5 — render followed-business pins (event-sized, black ring).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    businessMarkersRef.current.forEach((m) => m.remove());
    businessMarkersRef.current = [];
    followedBiz
      .filter((b) => b.latitude != null && b.longitude != null && isBusinessOpen(b.hours))
      .forEach((b) => {
        const el = createBusinessMarkerElement(b, 56);
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          navigate(`/business/${b.id}`);
        });
        const marker = new maplibregl.Marker({ element: el, anchor: "bottom" })
          .setLngLat([b.longitude, b.latitude])
          .addTo(map);
        businessMarkersRef.current.push(marker);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followedBiz]);

  const handleUserInteract = () => {
    if (followUserRef.current) setFollowUser(false);
  };

  // #2 — fetch friend ids once (for the skipper's "friends" mode).
  useEffect(() => {
    const apiUrl = import.meta.env.VITE_BACKEND_URL;
    if (!apiUrl) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${apiUrl}/api/friends`);
        if (!res.ok) return;
        const data = await res.json();
        const ids = (Array.isArray(data) ? data : [])
          .map((d) => d?.friend?.id)
          .filter((x) => x != null);
        if (!cancelled) setFriendIds(new Set(ids));
      } catch { /* best-effort */ }
    })();
    return () => { cancelled = true; };
  }, []);

  // #2 — events the skipper can step through, per the centre-circle mode.
  const followedBizIds = useMemo(
    () => new Set(followedBiz.map((b) => b.id)),
    [followedBiz]
  );
  const skipEvents = useMemo(() => {
    const withCoords = visibleEvents.filter(
      (e) => e.latitude != null && e.longitude != null
    );
    if (skipMode === "friends") return withCoords.filter((e) => friendIds.has(e.creator_id));
    if (skipMode === "business") return withCoords.filter(
      (e) => e.business_id != null && followedBizIds.has(e.business_id)
    );
    return withCoords;
  }, [visibleEvents, skipMode, friendIds, followedBizIds]);

  // Reset the cursor whenever the working set changes.
  useEffect(() => { setSkipIndex(-1); }, [skipMode]);

  const cycleSkipMode = () =>
    setSkipMode((m) => (m === "all" ? "friends" : m === "friends" ? "business" : "all"));

  const skipTo = (dir) => {
    if (!mapRef.current || skipEvents.length === 0) return;
    const n = skipEvents.length;
    const next = ((skipIndex + dir) % n + n) % n;
    setSkipIndex(next);
    const ev = skipEvents[next];
    if (ev?.latitude != null && ev?.longitude != null) {
      setFollowUser(false);
      isProgrammaticMoveRef.current = true;
      mapRef.current.flyTo({
        center: [ev.longitude, ev.latitude],
        zoom: Math.max(mapRef.current.getZoom(), 15),
        essential: true,
      });
    }
  };

  const SKIP_MODE_META = {
    all:      { icon: <FiGlobe size={15} />,     label: "All" },
    friends:  { icon: <FiUsers size={15} />,     label: "Friends" },
    business: { icon: <FiBriefcase size={15} />, label: "Biz" },
  };

  handleUserInteractRef.current = handleUserInteract;

  // ── EFFECT: capturar si había overlay abierto al mousedown ──
  useEffect(() => {
    const capture = () => {
      overlayWasOpenRef.current = hasOpenOverlay();
    };
    document.addEventListener("mousedown", capture, true);   // capture phase
    document.addEventListener("touchstart", capture, true);
    return () => {
      document.removeEventListener("mousedown", capture, true);
      document.removeEventListener("touchstart", capture, true);
    };
  }, []);

  // ── EFFECT: aplicar/quitar la clase .peeked al marker DOM ──
  useEffect(() => {
    document.querySelectorAll(".sq-marker-wrapper.peeked")
      .forEach((el) => el.classList.remove("peeked"));
    if (peekedMarkerId != null) {
      const el = document.querySelector(
        `.sq-marker-wrapper[data-event-id="${peekedMarkerId}"]`
      );
      if (el) el.classList.add("peeked");
    }
  }, [peekedMarkerId, visibleEvents]); // visibleEvents → re-aplica si los markers se re-pintan

  const recenterOnUser = () => {
    if (!mapRef.current) return;

    isProgrammaticMoveRef.current = true;
    setFollowUser(true);

    // 1) Feedback inmediato con el fix cacheado (si lo hay). De paso
    //    devolvemos el norte arriba (bearing 0) — gesto Google Maps.
    if (userCenter) {
      mapRef.current.flyTo({
        center: toLngLat(userCenter),
        zoom: 15,
        bearing: 0,
        pitch: 0,
        duration: 800,
      });
    }

    // 2) Refresco en segundo plano con maximumAge:0 — watchPosition se
    //    puede quedar congelado en móvil (pantalla dormida, pestaña en
    //    background); un getCurrentPosition fuerza lectura fresca.
    if (!navigator.geolocation) {
      setTimeout(() => { isProgrammaticMoveRef.current = false; }, 900);
      return;
    }

    const hadCache = !!userCenter;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = [pos.coords.latitude, pos.coords.longitude];
        setUserCenter(next);
        if (mapRef.current) {
          if (hadCache) {
            mapRef.current.panTo(toLngLat(next), { duration: 400 });
          } else {
            mapRef.current.flyTo({
              center: toLngLat(next),
              zoom: 15,
              bearing: 0,
              pitch: 0,
              duration: 800,
            });
          }
        }
        setTimeout(() => { isProgrammaticMoveRef.current = false; }, 900);
      },
      (err) => {
        console.warn("[Mapview] recenter getCurrentPosition failed:", err?.message || err);
        setTimeout(() => { isProgrammaticMoveRef.current = false; }, 900);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 5000,
      }
    );
  };

  const handleMapClick = (coords) => {
    // ── SUPPRESS: si había un overlay abierto al iniciar el tap,
    //   este click se usa SOLO para cerrarlo.
    if (overlayWasOpenRef.current) {
      overlayWasOpenRef.current = false;
      return;
    }
    // También limpiamos cualquier marker "peeked".
    if (peekedMarkerId != null) setPeekedMarkerId(null);

    setActiveEventId(null);
    setPrefillCoords(coords);
    setModalOpen(true);
    onMapClick && onMapClick(coords);
  };
  handleMapClickRef.current = handleMapClick;

  const handleMarkerClick = (event) => {
    // ── TWO-TAP en touch devices ──
    if (isTouchDevice()) {
      const alreadyPeeked = peekedMarkerId === event.id;
      if (!alreadyPeeked) {
        setPeekedMarkerId(event.id);
        onMarkerClick && onMarkerClick(event);
        return;  // ← no abrimos modal todavía
      }
      // 2º tap: limpiamos el peek y caemos al flujo normal.
      setPeekedMarkerId(null);
    }

    setActiveEventId(event.id);
    setPrefillCoords(null);
    setModalOpen(true);
    onMarkerClick && onMarkerClick(event);
  };
  handleMarkerClickRef.current = handleMarkerClick;

  const handleClose = () => {
    setModalOpen(false);
    setActiveEventId(null);
    setPrefillCoords(null);
    setPrefillEvent(null);
  };

  // ── Tanda 7X — Discover ────────────────────────────────────
  const clearPreviewMarker = () => {
    if (previewMarkerRef.current) {
      previewMarkerRef.current.remove();
      previewMarkerRef.current = null;
    }
  };

  // flyTo + marcador ámbar temporal en unas coordenadas dadas.
  const placePreviewAt = (lat, lng) => {
    if (!mapRef.current) return;
    setFollowUser(false);
    isProgrammaticMoveRef.current = true;
    mapRef.current.flyTo({ center: [lng, lat], zoom: 14, duration: 800 });
    setTimeout(() => { isProgrammaticMoveRef.current = false; }, 900);

    clearPreviewMarker();
    const host = document.createElement("div");
    host.innerHTML =
      `<div style="width:18px;height:18px;border-radius:50%;` +
      `background:var(--sq-gold);border:3px solid var(--sq-bg);` +
      `box-shadow:0 0 14px rgba(var(--sq-gold-rgb), 0.8);"></div>`;
    previewMarkerRef.current = new maplibregl.Marker({
      element: host.firstElementChild,
      anchor: "center",
    }).setLngLat([lng, lat]).addTo(mapRef.current);
  };

  // Click en una card del panel → flyTo + marcador ámbar temporal.
  // Tanda 7X4 — si el evento trae coordenadas (Ticketmaster/PredictHQ)
  // las usamos directas; si NO (HasData/Google Events), geocodificamos
  // su dirección al vuelo para que la card también ponga el marcador.
  const handleDiscoverPreview = async (ev) => {
    if (!mapRef.current) return;
    if (ev?.latitude != null && ev?.longitude != null) {
      placePreviewAt(ev.latitude, ev.longitude);
      return;
    }
    const query = (ev?.location || ev?.venue_name || "").trim();
    if (query.length < 3) return; // sin dirección usable, no hay marcador
    const hit = await geocodeAddress(query);
    if (hit) placePreviewAt(hit.lat, hit.lng);
  };

  const handleDiscoverClose = () => {
    setShowDiscover(false);
    clearPreviewMarker();
  };

  // "+ SideQuest" en una card → el evento externo se convierte en el
  // borrador de un quest propio: mismo EventModal de siempre, todo
  // editable, con invitación a friends incluida.
  const handleCreateFromDiscover = (ev) => {
    // Tanda 7X2 — el venue va a los DETALLES, no al campo dirección:
    // "Estadio X — Calle Y, Madrid" rompía el forward-geocode del
    // EventModal (Nominatim no entiende el "—" ni el nombre del recinto
    // y mandaba el pin al mar). El campo location lleva SOLO la
    // dirección geocodificable; si el proveedor no la dio, el nombre
    // del venue como mejor aproximación.
    const details = [
      ev.venue_name ? `Venue: ${ev.venue_name}` : null,
      ev.description,
      ev.url ? `Tickets / info: ${ev.url}` : null,
    ].filter(Boolean).join("\n\n");

    setShowDiscover(false);
    clearPreviewMarker();
    setActiveEventId(null);
    setPrefillCoords(
      ev.latitude != null && ev.longitude != null
        ? { latitude: ev.latitude, longitude: ev.longitude }
        : null
    );
    setPrefillEvent({
      title:    ev.title || "",
      details,
      date:     ev.date || "",
      time:     ev.time || "",
      location: ev.location || ev.venue_name || "",
      image:    ev.image || "",
    });
    setModalOpen(true);
  };

  // En móvil, Discover es una página (/discover): al tocar "+ SideQuest"
  // sobre un evento externo, éste se guarda en sessionStorage y se vuelve
  // al mapa. Lo recogemos UNA vez al montar y abrimos el mismo EventModal
  // prellenado que usa el flujo in-map del desktop. (Sin esto, en móvil se
  // perdía la creación del evento desde Discover.)
  useEffect(() => {
    let raw = null;
    try { raw = sessionStorage.getItem("sq_discover_prefill"); } catch { raw = null; }
    if (!raw) return;
    try { sessionStorage.removeItem("sq_discover_prefill"); } catch { /* ignore */ }
    try {
      const ev = JSON.parse(raw);
      if (ev && typeof ev === "object") handleCreateFromDiscover(ev);
    } catch { /* ignore malformed */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaved = (eventOrNull) => {
    fetchEvents();
    onSaved && onSaved(eventOrNull);
  };

  return (
    <Container fluid className="map-page p-0">
      <style>{MARKER_HOVER_CSS}</style>
      {loading && (
        <div className="text-center py-3">
          <Spinner animation="border" size="sm" />
        </div>
      )}

      {error && (
        <Alert variant="danger" className="m-3">{error}</Alert>
      )}

      <div
        className="sq-map-wrapper"
        style={{
          height: "calc(100dvh - 56px - env(safe-area-inset-top, 0px))",
          marginTop: "calc(56px + env(safe-area-inset-top, 0px))",
          width: "100%",
        }}
      >
        <div
          ref={containerRef}
          className="sq-maplibre-container"
          style={{ height: "100%", width: "100%" }}
        />

        {/* #2 — the floating "Discover" pill was removed: Discover now lives
            in the bottom navbar. The event skipper takes its top-left spot. */}

        {/* #2 — Event skipper, just under the Discover pill. Arrows step
            through events on the map; the centre circle toggles the set. */}
        {!showDiscover && (
          <div className="sq-event-skipper" role="group" aria-label="Skip through events">
            <button
              type="button"
              className="sq-skip-arrow"
              onClick={() => skipTo(-1)}
              disabled={skipEvents.length === 0}
              aria-label="Previous event"
            >
              <FiChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="sq-skip-mode"
              onClick={cycleSkipMode}
              title={`Showing: ${SKIP_MODE_META[skipMode].label}${skipEvents.length ? ` (${skipEvents.length})` : ""}`}
              aria-label={`Event set: ${SKIP_MODE_META[skipMode].label}. Tap to change.`}
            >
              {SKIP_MODE_META[skipMode].icon}
            </button>
            <button
              type="button"
              className="sq-skip-arrow"
              onClick={() => skipTo(1)}
              disabled={skipEvents.length === 0}
              aria-label="Next event"
            >
              <FiChevronRight size={18} />
            </button>
          </div>
        )}
        <DiscoverPanel
          show={showDiscover}
          onClose={handleDiscoverClose}
          userCenter={userCenter}
          onPreview={handleDiscoverPreview}
          onCreateFrom={handleCreateFromDiscover}
        />
      </div>

      <EventModal
        show={modalOpen}
        onHide={handleClose}
        eventId={activeEventId}
        prefillCoords={prefillCoords}
        prefillEvent={prefillEvent}
        currentUser={currentUser}
        onSaved={handleSaved}
        onDeleted={() => fetchEvents()}
      />
    </Container>
  );
};

export default Mapview;
