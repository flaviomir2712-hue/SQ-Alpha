import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { Container, Spinner, Alert } from "react-bootstrap";
// Batch 7G2 — Migration from Leaflet to MapLibre GL.
//
// Why? The OpenStreetMap tiles Leaflet used are pre-rendered IMAGES:
// when the map rotated, street names rotated with it like a photo.
// MapLibre uses VECTOR tiles: labels are text the renderer keeps
// horizontal while you rotate or tilt — real "Google Maps style" rotation:
//   - two fingers on phone/tablet → rotate and tilt
//   - right click + drag (or Ctrl + drag) on desktop → rotate
//   - the navigation control's compass → click → north up
//
// Tiles: OpenFreeMap (https://openfreemap.org) — free, no API key.
// "liberty" style in the light theme (classic OSM look) and "dark" in
// the dark theme; see MAP_STYLES below.
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import { FiChevronLeft, FiChevronRight, FiGlobe, FiUsers, FiBriefcase } from "react-icons/fi";

import useGlobalReducer from "../hooks/useGlobalReducer";
import { createMarkerAvatarElement } from "./MarkerAvatar";
import { EventModal } from "./EventModal";
// Batch 7X — Discover panel (events around the world) that slides over the map.
import { DiscoverPanel } from "./DiscoverPanel";
// Batch 7F2 — the map refreshes in real time: the socket's "event:changed"
// ping (changes by any affected user) + a local DOM event (changes made
// in this browser from modals outside the map).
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
// BEHAVIOUR BY DEVICE:
//   Desktop (hover available):
//     - hover over a marker → tooltip visible
//     - click on a marker → opens the modal directly
//   Touch (phone/tablet — no hover):
//     - CSS :hover doesn't apply (we silence it below)
//     - 1st tap on a marker → JS adds .peeked to the wrapper → tooltip
//       visible (same effect as hover on desktop)
//     - 2nd tap on the SAME marker → opens the detail modal
//     - tap on the map → removes .peeked (peek reset)
//
// Mapview adds/removes the `.peeked` class via useEffect when the
// `peekedMarkerId` state changes. The wrapper is found by
// data-event-id (injected by createMarkerAvatarElement).
const MARKER_HOVER_CSS = `
.sq-marker-wrapper:hover .sq-marker-tip-floater {
  opacity: 1 !important;
  transform: translateX(-50%) translateY(-2px) !important;
}
@media (hover: none) {
  /* On touch we silence :hover (Safari/iOS fires it ghost-like
     after a tap) and let JS handle visibility via .peeked, which
     is stable and predictable. */
  .sq-marker-wrapper:hover .sq-marker-tip-floater { opacity: 0 !important; }
  .sq-marker-wrapper.peeked .sq-marker-tip-floater {
    opacity: 1 !important;
    transform: translateX(-50%) translateY(-2px) !important;
  }
}

/* Batch 7X — floating button that opens the Discover panel. Same
   glassmorphism language as the pill nav.
   Batch 7X7 — UX FIX (mobile): it used to be position:absolute (anchored
   to the map container); when a Bootstrap modal opened, that anchoring
   became fragile and the button jumped up, over the navbar. It's now
   position:fixed anchored to the VIEWPORT (always just below the navbar,
   top 68px = 56 navbar + 12), z-index BELOW the navbar (1030) and the
   modal backdrop (1040), and it hides while a modal is open — just like
   the pill at the bottom. */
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
/* Hidden while a modal is open (same rule as .sq-bottom-nav). */
body.modal-open .sq-discover-fab { display: none; }

/* Batch 7X7 — MapLibre controls (zoom +/− and the "back to north"
   compass): same treatment as the FAB. They used to be anchored to the
   map's corner (position:absolute) and got COVERED by the navbar /
   jumped around on mobile. Now position:fixed to the VIEWPORT, top 68px
   (= 56 navbar + 12) so they sit just below the navbar like the FAB,
   right 12px, z-index below the navbar (1030) and the modal backdrop
   (1040). The selector is scoped under .sq-map-wrapper to win
   specificity over MapLibre's default rule. */
.sq-map-wrapper .maplibregl-ctrl-top-right {
  position: fixed;
  top: calc(68px + env(safe-area-inset-top, 0px));
  right: 12px;
  z-index: 1020;
}
/* Hidden while a modal is open (same as the FAB and the pill). */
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
body.modal-open .sq-event-skipper { display: none; }
`;

// Detects whether the device has NO hover capability (phone/tablet).
const isTouchDevice = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(hover: none)").matches;

// Batch 7X4 — lightweight forward geocoding (Nominatim, same provider as
// EventModal/DiscoverPanel) for Discover cards WITHOUT coordinates
// (HasData/Google Events). With an in-memory cache: clicking the same card
// several times doesn't hit Nominatim again.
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

// Selectors that mean a Bootstrap overlay is open.
// Used to suppress the map click when the user clicks the map to
// close one of these overlays.
const OVERLAY_OPEN_SELECTOR =
  ".modal.show, .dropdown-menu.show, .offcanvas.show";
const hasOpenOverlay = () =>
  typeof document !== "undefined" &&
  (document.body.classList.contains("modal-open") ||
    !!document.querySelector(OVERLAY_OPEN_SELECTOR));

// Internal state in [lat, lng] (same as in the Leaflet era and the
// geolocation API). MapLibre works in [lng, lat] — converted ONLY at
// the boundary with maplibre, via toLngLat.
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

// Blue "you are here" dot with a soft pulsing ring — same HTML as the
// Leaflet version, now as a DOM element for maplibregl.Marker.
// NOTE: no inline `position` on the outer div — MapLibre applies
// .maplibregl-marker { position: absolute } and an inline position would
// override it, unanchoring the dot from its lat/lng (see MarkerAvatar.jsx).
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
  // Batch 7X — data of the external event picked in Discover, used to
  // prefill EventModal (title, summary, date, time, address…).
  const [prefillEvent, setPrefillEvent] = useState(null);
  const [showDiscover, setShowDiscover] = useState(false);
  // Temporary amber marker for the Discover result being previewed.
  const previewMarkerRef = useRef(null);

  // ── UX two-tap (touch devices) ─────────────────────────────
  const [peekedMarkerId, setPeekedMarkerId] = useState(null);

  // ── Suppress the map click when an overlay was open ───────
  const overlayWasOpenRef = useRef(false);

  // MapLibre is managed imperatively: the map, the user's dot and the
  // markers live in refs; React only decides WHICH markers exist.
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

  // The map/marker click handlers are registered ONCE on the imperative
  // map, but they close over React state that changes: refs are always
  // updated to the latest render (the standard pattern for integrating
  // imperative libraries).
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

  // Batch 7H — component-alive flag to cancel fetchEvents retries on
  // unmount, + a retry cap.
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

    // Batch 7H — retry with a CAP and cancellable (before: an infinite
    // for(;;) with no unmount flag — with the backend down it kept retrying
    // and calling setState on a dead component forever).
    let delay = 400;
    for (let attempt = 0; attempt <= MAX_FETCH_RETRIES; attempt++) {
      if (!aliveRef.current) return; // desmontado → abandonar en silencio
      try {
        // Batch 7D — authentication travels in the httpOnly cookie added
        // by the global fetch patch (services/auth.js).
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
    // Retries exhausted: nothing is cleared — the markers already on
    // screen stay; the socket or the next ping will retry.
    if (aliveRef.current) {
      setLoading(false);
      setError("Could not reach the server — showing the last loaded events.");
    }
  };

  // ── EFFECT: create the map ONCE ────────────────────────────
  useEffect(() => {
    if (mapRef.current || !containerRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: mapStyleFor(getTheme()),
      center: toLngLat(computeCenter(null)), // Madrid until the first GPS fix
      zoom: 13,
    });

    // Zoom +/-, compass (click → north up) and pitch. The compass
    // also works as a rotation indicator, like in Google Maps.
    map.addControl(
      new maplibregl.NavigationControl({ visualizePitch: true }),
      "top-right"
    );

    // Click on the map (clicks on markers do NOT reach here: markers
    // are DOM elements layered over the canvas).
    map.on("click", (e) => {
      handleMapClickRef.current({
        latitude: e.lngLat.lat,
        longitude: e.lngLat.lng,
      });
    });

    // Manual interaction → turns off GPS follow. Rotating/tilting
    // does NOT turn off follow (it doesn't change the centre).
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

  // ── EFFECT (Batch 7F2): real-time refresh of the events ──
  // 1. "event:changed" (socket): the backend emits it to the event's
  //    audience (creator, participants, invitees, friends if public)
  //    on create/edit/delete/respond/confirm → immediate refetch.
  // 2. EVENTS_CHANGED_EVENT (window): fired by local modals that don't
  //    live on the map (the pill nav's "+") → the newly created event
  //    shows up instantly even if the socket is down.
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

  // ── EFFECT: sync the event markers ─────────────────────────
  // Full rebuild on every change of visibleEvents: they're cheap DOM
  // elements (dozens, not thousands), and this way the content
  // (going count, tooltip, photo) is never stale.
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
      // stopPropagation: a tap on a marker must never also fire the
      // map click (which would open the create-event modal).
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

  // ── EFFECT: record whether an overlay was open on mousedown ──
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
  }, [peekedMarkerId, visibleEvents]); // visibleEvents → re-apply if the markers are repainted

  const recenterOnUser = () => {
    if (!mapRef.current) return;

    isProgrammaticMoveRef.current = true;
    setFollowUser(true);

    // 1) Immediate feedback with the cached fix (if any). While we're
    //    at it we turn north back up (bearing 0) — a Google Maps gesture.
    if (userCenter) {
      mapRef.current.flyTo({
        center: toLngLat(userCenter),
        zoom: 15,
        bearing: 0,
        pitch: 0,
        duration: 800,
      });
    }

    // 2) Background refresh with maximumAge:0 — watchPosition can
    //    freeze on mobile (screen asleep, tab in background); a
    //    getCurrentPosition forces a fresh reading.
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
    // ── SUPPRESS: if an overlay was open when the tap started,
    //   this click is used ONLY to close it.
    if (overlayWasOpenRef.current) {
      overlayWasOpenRef.current = false;
      return;
    }
    // We also clear any "peeked" marker.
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
        return;  // ← don't open the modal yet
      }
      // 2nd tap: clear the peek and fall through to the normal flow.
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

  // ── Batch 7X — Discover ────────────────────────────────────
  const clearPreviewMarker = () => {
    if (previewMarkerRef.current) {
      previewMarkerRef.current.remove();
      previewMarkerRef.current = null;
    }
  };

  // flyTo + temporary amber marker at the given coordinates.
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

  // Click on a panel card → flyTo + temporary amber marker.
  // Batch 7X4 — if the event has coordinates (Ticketmaster/PredictHQ)
  // we use them directly; if NOT (HasData/Google Events), we geocode
  // its address on the fly so the card also places the marker.
  const handleDiscoverPreview = async (ev) => {
    if (!mapRef.current) return;
    if (ev?.latitude != null && ev?.longitude != null) {
      placePreviewAt(ev.latitude, ev.longitude);
      return;
    }
    const query = (ev?.location || ev?.venue_name || "").trim();
    if (query.length < 3) return; // no usable address, no marker
    const hit = await geocodeAddress(query);
    if (hit) placePreviewAt(hit.lat, hit.lng);
  };

  const handleDiscoverClose = () => {
    setShowDiscover(false);
    clearPreviewMarker();
  };

  // "+ SideQuest" on a card → the external event becomes the draft of
  // your own quest: the usual EventModal, everything editable, with
  // friend invitations included.
  const handleCreateFromDiscover = (ev) => {
    // Batch 7X2 — the venue goes into the DETAILS, not the address field:
    // "Stadium X — Street Y, Madrid" broke EventModal's forward geocoding
    // (Nominatim doesn't understand the "—" or the venue name and sent the
    // pin into the sea). The location field carries ONLY the geocodable
    // address; if the provider didn't give one, the venue name as the
    // best approximation.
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

  // On mobile, Discover is a page (/discover): tapping "+ SideQuest" on an
  // external event saves it to sessionStorage and goes back to the map. We
  // pick it up ONCE on mount and open the same prefilled EventModal the
  // desktop in-map flow uses. (Without this, creating an event from
  // Discover was lost on mobile.)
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
