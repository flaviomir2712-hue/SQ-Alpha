import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Form, Spinner, Badge } from "react-bootstrap";
import {
  FiCompass, FiX, FiSearch, FiMapPin, FiCalendar,
  FiExternalLink, FiPlus, FiNavigation, FiStar, FiBriefcase,
} from "react-icons/fi";

import { api } from "../services/api";
// Onboarding interactivo — señal "buscó en Discover" (near me / city).
import { announceTourAction, TOUR_ACTIONS } from "../services/tour";

// ════════════════════════════════════════════════════════════════
// DiscoverPanel — Tanda 7X
// ════════════════════════════════════════════════════════════════
//
// Panel desplegable SOBRE el mapa (no es una página): muestra eventos
// del mundo real (Ticketmaster hoy; más proveedores mañana — el backend
// normaliza todo a un esquema común en /api/discover/events).
//
//   - Modo "Near me": usa el GPS del mapa (prop userCenter) + radio.
//   - Modo "City":    búsqueda por ciudad → planear viajes.
//   - Filtros: keyword, categoría, fechas, precio máx (client-side).
//   - Click en una card  → onPreview(ev)    → el mapa hace flyTo.
//   - Botón "+ SideQuest" → onCreateFrom(ev) → abre el EventModal de
//     siempre PRE-RELLENADO (título, resumen, fecha, hora, dirección,
//     coordenadas, imagen) — el usuario edita lo que quiera e invita
//     a sus friends. El evento externo se convierte en quest propio.
//
// Desktop: drawer lateral izquierdo. Móvil: full-screen bajo el navbar.
// Styles mirror EventModal (same dark-mode tokens: var(--sq-surface) / var(--sq-line) /
// var(--sq-bg-2) / var(--sq-indigo) / var(--sq-text-2) / var(--sq-text)).
// ════════════════════════════════════════════════════════════════

const PANEL_CSS = `
.sq-discover-panel {
  position: absolute;
  top: 12px; left: 12px; bottom: 12px;
  width: min(400px, calc(100vw - 24px));
  z-index: 1035;                      /* sobre el mapa, bajo modales (1050) */
  display: flex; flex-direction: column;
  background: rgba(var(--sq-bg-rgb), 0.97); /* matches EventModal var(--sq-surface), frosted over the map */
  border: 1px solid var(--sq-line);
  border-radius: 14px;                /* matches EventModal border-radius */
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.6);
  -webkit-backdrop-filter: blur(18px) saturate(160%);
          backdrop-filter: blur(18px) saturate(160%);
  color: var(--sq-text);
  overflow: hidden;
}
/* ── Mobile — full-screen bottom-sheet anchored to the viewport ──
   position: fixed (not absolute) so the panel is always relative to
   the viewport, never to the map container. This prevents:
     • the double top-offset (map already starts below the navbar)
     • the bottom-clip caused by browser chrome / address bar shrinking
   top = navbar height. If your navbar is a different height, adjust
   the --sq-navbar-h custom property in your root CSS instead of here.
   padding-bottom = safe-area-inset-bottom covers the iPhone home bar.
   border-radius flat on the bottom → feels like a native bottom-sheet. */
@media (max-width: 575.98px) {
  .sq-discover-panel {
    position: fixed;
    top: 56px;
    left: 0;
    right: 0;
    bottom: 0;
    width: 100%;
    height: auto;
    border-radius: 16px 16px 0 0;
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }
}
body.sq-discover-open .sq-bottom-nav { display: none; }

/* ── Page variant — embedded in the full /discover page (not over the map) ── */
.sq-discover-panel.as-page {
  position: static;
  inset: auto;
  width: 100%;
  max-width: 760px;
  margin: 0 auto;
  height: auto;
  background: transparent;
  border: none;
  border-radius: 0;
  box-shadow: none;
  -webkit-backdrop-filter: none;
          backdrop-filter: none;
}
@media (max-width: 575.98px) {
  .sq-discover-panel.as-page {
    position: static;
    top: auto;
    border-radius: 0;
  }
}

/* ── Header ── */
.sq-discover-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 0.8rem 1rem 0.6rem;
  border-bottom: 1px solid var(--sq-line);
}
.sq-discover-title {
  font-weight: 700; color: var(--sq-text-strong); font-size: 1rem;
  display: flex; align-items: center; gap: 0.45rem;
}
.sq-discover-close {
  background: transparent !important; border: none !important;
  color: var(--sq-text-2) !important; padding: 0.15rem 0.35rem !important;
}
.sq-discover-close:hover { color: var(--sq-text-strong) !important; }

/* ── Filters ── */
.sq-discover-filters { padding: 0.7rem 1rem 0.5rem; border-bottom: 1px solid var(--sq-line); }

/* Form labels — matches EventModal .form-label */
.sq-discover-filters .form-label {
  color: var(--sq-text-2);
  font-size: 0.78rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

/* Inputs / selects — matches EventModal */
.sq-discover-filters .form-control,
.sq-discover-filters .form-select {
  background-color: var(--sq-bg-2) !important;
  color: var(--sq-text) !important;
  border-color: var(--sq-line) !important;
  font-size: 0.84rem;
  box-shadow: none;
}
.sq-discover-filters .form-control::placeholder { color: var(--sq-muted); }

/* Mini-labels above the date-range / price inputs (so touch users can
   tell From / To / Price apart — native date inputs show no placeholder). */
.sq-discover-field { display: flex; flex-direction: column; min-width: 0; }
.sq-discover-minilabel {
  font-size: 0.62rem; font-weight: 700; text-transform: uppercase;
  letter-spacing: 0.04em; color: var(--sq-text-2); margin-bottom: 0.15rem;
  padding-left: 0.1rem;
}

/* ── Mode toggle: Near me / City ── */
.sq-discover-mode {
  display: flex; gap: 0.35rem; margin-bottom: 0.55rem;
}
.sq-discover-mode button {
  flex: 1;
  background: var(--sq-bg-2) !important; color: var(--sq-text-2) !important;
  border: 1px solid var(--sq-line) !important;
  font-size: 0.78rem !important; font-weight: 600;
  padding: 0.3rem 0.4rem !important;
  border-radius: 8px !important;
  display: inline-flex; align-items: center; justify-content: center; gap: 0.3rem;
  transition: all 0.12s ease;
}
.sq-discover-mode button.active {
  background: rgba(var(--sq-indigo-rgb), 0.18) !important;
  border-color: var(--sq-indigo) !important; color: var(--sq-text-strong) !important;
}

/* ── Search button — matches EventModal primary gradient ── */
.sq-discover-search-btn {
  background: linear-gradient(135deg, var(--sq-grad-b), var(--sq-indigo-strong)) !important;
  border: none !important; font-weight: 600;
  font-size: 0.84rem !important;
}

/* ── Results list ── */
.sq-discover-results { flex: 1; overflow-y: auto; padding: 0.6rem 0.8rem 0.8rem; }
.sq-discover-results::-webkit-scrollbar { width: 0; }
.sq-discover-results { scrollbar-width: none; }
/* Events / Creators view toggle + creator cards (dark) */
.sq-discover-view { display: flex; gap: 6px; margin-bottom: 0.6rem; }
.sq-discover-view button {
  flex: 1; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--sq-line);
  background: var(--sq-bg-2); color: var(--sq-text-2); font-size: 0.82rem; font-weight: 600; cursor: pointer;
}
.sq-discover-view button.active { background: rgba(var(--sq-indigo-rgb), 0.18); border-color: var(--sq-indigo); color: var(--sq-text-strong); }
.sq-discover-creators-search .form-control {
  background-color: var(--sq-bg-2); color: var(--sq-text); border-color: var(--sq-line);
}
.sq-discover-creators-search .form-control::placeholder { color: var(--sq-muted); }
.sq-creator-card {
  display: flex; align-items: center; gap: 0.6rem;
  background: var(--sq-surface); border: 1px solid var(--sq-line); border-radius: 12px;
  padding: 0.6rem 0.7rem; margin-bottom: 0.5rem; cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.sq-creator-card:hover { border-color: var(--sq-line-2); background: var(--sq-surface); }
.sq-creator-avatar, .sq-creator-avatar-fallback {
  width: 42px; height: 42px; border-radius: 50%; object-fit: cover; flex-shrink: 0;
  border: 1px solid var(--sq-line); background: var(--sq-bg-2);
  display: flex; align-items: center; justify-content: center; color: var(--sq-indigo);
}
.sq-creator-body { flex: 1; min-width: 0; }
.sq-creator-title { color: var(--sq-text-strong); font-weight: 600; font-size: 0.9rem; }
.sq-creator-sub { color: var(--sq-text-2); font-size: 0.78rem; }
.sq-creator-kind {
  flex-shrink: 0; font-size: 0.66rem; font-weight: 700; text-transform: uppercase;
  color: var(--sq-text-2); background: var(--sq-bg-2); border: 1px solid var(--sq-line);
  border-radius: 999px; padding: 2px 8px;
}

/* ── Event card — matches EventModal panel/card surfaces ── */
.sq-discover-card {
  background: var(--sq-surface); border: 1px solid var(--sq-line); border-radius: 12px;
  margin-bottom: 0.6rem; overflow: hidden; cursor: pointer;
  transition: transform 0.14s ease, border-color 0.14s ease;
}
.sq-discover-card:hover { transform: translateY(-2px); border-color: var(--sq-indigo); }
.sq-discover-card img.cover { width: 100%; height: 110px; object-fit: cover; display: block; }
.sq-discover-card-body { padding: 0.6rem 0.7rem 0.7rem; }
.sq-discover-card-title {
  font-weight: 700; color: var(--sq-text-strong); font-size: 0.9rem; line-height: 1.25;
  margin-bottom: 0.25rem;
}
.sq-discover-meta {
  color: var(--sq-text-2); font-size: 0.75rem; display: flex; align-items: center;
  gap: 0.3rem; margin-bottom: 0.15rem;
}
.sq-discover-badges { display: flex; flex-wrap: wrap; gap: 0.3rem; margin: 0.4rem 0 0.55rem; }
.sq-discover-actions { display: flex; gap: 0.4rem; }
.sq-discover-actions .btn {
  flex: 1; font-size: 0.74rem !important; font-weight: 600;
  padding: 0.28rem 0.4rem !important;
  display: inline-flex; align-items: center; justify-content: center; gap: 0.3rem;
}

/* ── Empty / error state ── */
.sq-discover-empty {
  color: var(--sq-muted); font-style: italic; font-size: 0.85rem;
  text-align: center; padding: 1.8rem 1rem;
}

/* ── Load-more pill ── */
.sq-discover-load-more {
  width: 100%;
  background: transparent !important; color: var(--sq-text-2) !important;
  border: 1px solid var(--sq-line) !important; font-size: 0.78rem !important;
  border-radius: 999px !important;
}
.sq-discover-load-more:hover { color: var(--sq-text-strong) !important; border-color: var(--sq-indigo) !important; }
`;

const CATEGORIES = [
  { value: "", label: "All categories" },
  { value: "music", label: "Music" },
  { value: "sports", label: "Sports" },
  { value: "arts", label: "Arts & Theatre" },
  { value: "film", label: "Film" },
  { value: "misc", label: "Other" },
];

const fmtPrice = (ev) => {
  if (ev.price_min == null) return null;
  const cur = ev.currency || "";
  if (ev.price_max && ev.price_max !== ev.price_min) {
    return `${ev.price_min}–${ev.price_max} ${cur}`;
  }
  return `${ev.price_min} ${cur}`;
};

const fmtWhen = (ev) =>
  [ev.date, ev.time].filter(Boolean).join(" · ") || "Date TBA";

// ── Tanda 7X2 — Geocodificación ligera vía Nominatim (mismo proveedor
// que ya usa EventModal). Resuelve:
//   - ciudad → coordenadas + país  (modo viaje: habilita PredictHQ y
//     los festivos del país de destino)
//   - coords → país               (modo near me: festivos locales)
const geocodeCity = async (name) => {
  try {
    const res = await fetch(
      "https://nominatim.openstreetmap.org/search?format=json&limit=1&addressdetails=1&q=" +
      encodeURIComponent(name)
    );
    const data = await res.json();
    const hit = Array.isArray(data) ? data[0] : null;
    if (!hit) return null;
    return {
      lat: parseFloat(hit.lat),
      lng: parseFloat(hit.lon),
      country: (hit.address?.country_code || "").toUpperCase() || null,
    };
  } catch {
    return null;
  }
};

// Tanda 7X3 — además del país, el NOMBRE de la ciudad: lo necesita
// HasData/Google Events (búsqueda textual "events in <place>") en modo
// near-me, donde no hay ciudad tecleada. zoom=10 para acertar la ciudad.
const reverseGeo = async (lat, lng) => {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&zoom=10&lat=${lat}&lon=${lng}`
    );
    const data = await res.json();
    const a = data?.address || {};
    return {
      country: (a.country_code || "").toUpperCase() || null,
      place: a.city || a.town || a.village || a.municipality || a.state || null,
    };
  } catch {
    return { country: null, place: null };
  }
};

export const DiscoverPanel = ({
  show,
  onClose,
  userCenter,          // [lat, lng] | null — GPS que ya gestiona Mapview
  onPreview,           // (ev) => void — el mapa hace flyTo + marcador
  onCreateFrom,        // (ev) => void — abre EventModal pre-rellenado
  variant = "overlay", // "overlay" (sobre el mapa) | "page" (full /discover)
}) => {
  const [mode, setMode] = useState(userCenter ? "near" : "city");
  const [city, setCity] = useState("");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [radius, setRadius] = useState(40);
  const [maxPrice, setMaxPrice] = useState("");
  // Tanda 7X5 — los eventos sin fecha (sobre todo de Google) llegan
  // marcados `incomplete` por el backend; ocultos por defecto, visibles
  // con este toggle ("missed details").
  const [showIncomplete, setShowIncomplete] = useState(false);

  const [results, setResults] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const didAutoSearchRef = useRef(false);

  // Creators view — recupera el acceso a los perfiles públicos de
  // business / influencer (que se había ido al quitar el toggle).
  const navigate = useNavigate();
  const [view, setView] = useState("events");            // "events" | "creators"
  const [creatorQ, setCreatorQ] = useState("");
  const [creatorKind, setCreatorKind] = useState("all"); // all | place | influencer
  const [creatorResults, setCreatorResults] = useState([]);
  const [creatorLoading, setCreatorLoading] = useState(false);
  const [creatorSearched, setCreatorSearched] = useState(false);
  const creatorDebounceRef = useRef(null);

  // Tanda 7X2 — cachés de geocodificación (una llamada a Nominatim por
  // ciudad/posición, no una por búsqueda).
  const cityGeoCacheRef = useRef({});
  const nearGeoRef = useRef(null);

  // Tanda 7X2 — mientras el panel está abierto, ocultamos la pill nav
  // (mismo patrón que body.modal-open de los modales Bootstrap).
  useEffect(() => {
    if (!show || variant !== "overlay") return;
    document.body.classList.add("sq-discover-open");
    return () => document.body.classList.remove("sq-discover-open");
  }, [show, variant]);

  const resolveGeo = async () => {
    if (mode === "city") {
      const key = city.trim().toLowerCase();
      if (!cityGeoCacheRef.current[key]) {
        cityGeoCacheRef.current[key] = await geocodeCity(city.trim());
      }
      const g = cityGeoCacheRef.current[key];
      // place = lo tecleado (HasData busca "events in <ciudad>").
      return g ? { ...g, place: city.trim() } : { place: city.trim() };
    }
    if (userCenter) {
      if (!nearGeoRef.current) {
        nearGeoRef.current = await reverseGeo(userCenter[0], userCenter[1]);
      }
      return {
        lat: userCenter[0],
        lng: userCenter[1],
        country: nearGeoRef.current?.country || null,
        place: nearGeoRef.current?.place || null,
      };
    }
    return null;
  };

  const buildQuery = (pageN, geo) => {
    const p = new URLSearchParams();
    if (mode === "city" && city.trim()) {
      p.set("city", city.trim());
      // Coordenadas geocodificadas: habilitan PredictHQ en modo viaje
      // (Ticketmaster sigue usando `city`, que le funciona mejor).
      if (geo?.lat != null) {
        p.set("lat", geo.lat);
        p.set("lng", geo.lng);
        p.set("radius", radius || 40);
      }
    } else if (userCenter) {
      p.set("lat", userCenter[0]);
      p.set("lng", userCenter[1]);
      p.set("radius", radius || 40);
    }
    if (geo?.country) p.set("country", geo.country);
    if (geo?.place) p.set("place", geo.place);   // HasData/Google Events
    if (q.trim()) p.set("q", q.trim());
    if (category) p.set("category", category);
    if (dateFrom) p.set("start", dateFrom);
    if (dateTo) p.set("end", dateTo);
    p.set("page", pageN);
    return p.toString();
  };

  const search = async (pageN = 0) => {
    if (mode === "city" && !city.trim()) {
      setError("Type a city to search.");
      return;
    }
    if (mode === "near" && !userCenter) {
      setError("Location not available yet — try City mode.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const geo = await resolveGeo(); // best-effort: null no bloquea
      const data = await api.get(`/discover/events?${buildQuery(pageN, geo)}`);
      const list = data.events || [];
      setResults((prev) => (pageN === 0 ? list : [...prev, ...list]));
      setTotal(data.total || list.length);
      setPage(pageN);
      // Onboarding: una búsqueda lograda en cada modo cumple su paso del tour.
      announceTourAction(
        mode === "near" ? TOUR_ACTIONS.DISCOVER_NEAR : TOUR_ACTIONS.DISCOVER_TRIP
      );
    } catch (e) {
      setError(e.message || "Search failed");
    } finally {
      setLoading(false);
    }
  };

  // Al abrir con GPS: por defecto modo "Near me" (una vez por sesión de panel).
  // La búsqueda en sí la dispara el efecto de auto-búsqueda de abajo.
  useEffect(() => {
    if (!show) {
      didAutoSearchRef.current = false;
      return;
    }
    if (didAutoSearchRef.current) return;
    if (userCenter) {
      didAutoSearchRef.current = true;
      setMode("near");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, userCenter]);

  // Sin botón Search: auto-búsqueda (debounced) al cambiar filtros o modo —
  // igual en overlay (desktop) y en página (móvil). Solo dispara con destino
  // válido: GPS para "Near me", una ciudad escrita para "City / trip".
  useEffect(() => {
    if (!show || view !== "events") return;
    if (mode === "near" && !userCenter) return;
    if (mode === "city" && !city.trim()) return;
    const t = setTimeout(() => search(0), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, view, mode, q, dateFrom, dateTo, category, radius, city, userCenter]);

  // Búsqueda de creators (debounced) por nombre + tipo.
  useEffect(() => {
    if (view !== "creators") return;
    if (creatorDebounceRef.current) clearTimeout(creatorDebounceRef.current);
    creatorDebounceRef.current = setTimeout(async () => {
      setCreatorLoading(true);
      try {
        const p = new URLSearchParams();
        if (creatorQ.trim()) p.set("q", creatorQ.trim());
        if (creatorKind !== "all") p.set("type", creatorKind);
        const data = await api.get(`/discover/creators?${p.toString()}`);
        setCreatorResults(data.results || []);
      } catch {
        setCreatorResults([]);
      } finally {
        setCreatorLoading(false);
        setCreatorSearched(true);
      }
    }, 350);
    return () => { if (creatorDebounceRef.current) clearTimeout(creatorDebounceRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, creatorQ, creatorKind]);

  if (!show) return null;

  // Filtros client-side (los proveedores no filtran por precio ni por
  // completitud en servidor):
  //   - precio: oculta lo que SUPERA el máximo; lo sin precio se queda.
  //   - incompletos (sin fecha): ocultos salvo que el toggle esté ON.
  const incompleteCount = results.filter((ev) => ev.incomplete).length;
  const visible = results.filter((ev) => {
    if (!showIncomplete && ev.incomplete) return false;
    if (maxPrice && !(ev.price_min == null || ev.price_min <= Number(maxPrice))) return false;
    return true;
  });

  return (
    <div className={`sq-discover-panel ${variant === "page" ? "as-page" : ""}`} role="dialog" aria-label="Discover events">
      <style>{PANEL_CSS}</style>

      {variant === "overlay" && (
        <div className="sq-discover-header">
          <div className="sq-discover-title">
            <FiCompass /> Discover events
          </div>
          <Button className="sq-discover-close" onClick={onClose} aria-label="Close">
            <FiX size={20} />
          </Button>
        </div>
      )}

      <div className="sq-discover-filters">
        {/* Events / Creators view toggle */}
        <div className="sq-discover-view">
          <button type="button" className={view === "events" ? "active" : ""} onClick={() => setView("events")}>
            Events
          </button>
          <button type="button" className={view === "creators" ? "active" : ""} onClick={() => setView("creators")}>
            Creators
          </button>
        </div>

        {view === "events" && (<>
        <div className="sq-discover-mode">
          <button
            type="button"
            className={mode === "near" ? "active" : ""}
            onClick={() => setMode("near")}
            disabled={!userCenter}
            title={userCenter ? "Events around you" : "Waiting for GPS…"}
          >
            <FiNavigation size={13} /> Near me
          </button>
          <button
            type="button"
            className={mode === "city" ? "active" : ""}
            onClick={() => setMode("city")}
          >
            <FiMapPin size={13} /> City / trip
          </button>
        </div>

        {mode === "city" && (
          <Form.Control
            className="mb-2"
            placeholder="City — Madrid, Paris, Tokyo…"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") search(0); }}
          />
        )}

        <Form.Control
          className="mb-2"
          placeholder="Keyword (artist, team, festival…)"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") search(0); }}
        />

        <div className="d-flex gap-2 mb-2">
          <Form.Select value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </Form.Select>
          {mode === "near" && (
            <Form.Select
              value={radius}
              onChange={(e) => setRadius(Number(e.target.value))}
              style={{ maxWidth: 110 }}
              title="Radius"
            >
              <option value={10}>10 km</option>
              <option value={40}>40 km</option>
              <option value={100}>100 km</option>
              <option value={300}>300 km</option>
            </Form.Select>
          )}
        </div>

        {/* Date-range + price filters. `type="date"` inputs ignore
            `placeholder` and their `title` tooltip never shows on touch
            devices, so on a phone you can't tell which field is which.
            Visible mini-labels fix that (clear on mobile, harmless on
            desktop). */}
        <div className="d-flex gap-2 mb-2 align-items-end">
          <div className="sq-discover-field flex-fill">
            <label className="sq-discover-minilabel" htmlFor="sq-date-from">From</label>
            <Form.Control
              id="sq-date-from"
              type="date" value={dateFrom} title="From date"
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>
          <div className="sq-discover-field flex-fill">
            <label className="sq-discover-minilabel" htmlFor="sq-date-to">To</label>
            <Form.Control
              id="sq-date-to"
              type="date" value={dateTo} title="To date"
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
          <div className="sq-discover-field" style={{ maxWidth: 90 }}>
            <label className="sq-discover-minilabel" htmlFor="sq-max-price">Price</label>
            <Form.Control
              id="sq-max-price"
              type="number" min="0" placeholder="Max €"
              value={maxPrice} title="Max price"
              onChange={(e) => setMaxPrice(e.target.value)}
            />
          </div>
        </div>

        {/* Sin botón Search: la búsqueda es automática (onChange + clic de modo).
            Solo dejamos un indicador de carga para la primera página. */}
        {loading && page === 0 && (
          <div className="text-center py-2"><Spinner size="sm" animation="border" /></div>
        )}

        {/* Tanda 7X5 — "missed details": mostrar eventos sin fecha
            (sobre todo de Google). Solo aparece si los hay. */}
        {incompleteCount > 0 && (
          <Form.Check
            type="switch"
            id="sq-discover-incomplete"
            className="mt-2 small text-secondary"
            label={`Show ${incompleteCount} event${incompleteCount > 1 ? "s" : ""} missing a date`}
            checked={showIncomplete}
            onChange={(e) => setShowIncomplete(e.target.checked)}
          />
        )}
        </>)}

        {view === "creators" && (
          <div className="sq-discover-creators-search">
            <Form.Control
              value={creatorQ}
              onChange={(e) => setCreatorQ(e.target.value)}
              placeholder="Search businesses & influencers…"
              autoFocus
            />
            <div className="sq-discover-mode mt-2">
              <button type="button" className={creatorKind === "all" ? "active" : ""} onClick={() => setCreatorKind("all")}>All</button>
              <button type="button" className={creatorKind === "place" ? "active" : ""} onClick={() => setCreatorKind("place")}>Businesses</button>
              <button type="button" className={creatorKind === "influencer" ? "active" : ""} onClick={() => setCreatorKind("influencer")}>Influencers</button>
            </div>
          </div>
        )}
      </div>

      <div className="sq-discover-results">
        {view === "creators" ? (
          <>
            {creatorLoading && (
              <div className="text-center py-3"><Spinner size="sm" animation="border" /></div>
            )}
            {!creatorLoading && creatorSearched && creatorResults.length === 0 && (
              <div className="sq-discover-empty">No creators found. Try another name.</div>
            )}
            {creatorResults.map((r) => (
              <div
                key={`${r.kind}-${r.id}`}
                className="sq-creator-card"
                onClick={() => navigate(r.link)}
                title="View profile"
              >
                {r.picture ? (
                  <img className="sq-creator-avatar" src={r.picture} alt=""
                    onError={(e) => { e.currentTarget.style.display = "none"; }} />
                ) : (
                  <div className="sq-creator-avatar-fallback">
                    {r.kind === "influencer" ? <FiStar /> : <FiBriefcase />}
                  </div>
                )}
                <div className="sq-creator-body">
                  <div className="sq-creator-title text-truncate">{r.title}</div>
                  <div className="sq-creator-sub text-truncate">
                    {r.subtitle}
                    {r.rating != null && (<> · <FiStar size={12} style={{ color: "var(--sq-gold)" }} /> {r.rating}</>)}
                  </div>
                </div>
                <span className="sq-creator-kind">
                  {r.kind === "influencer" ? "Influencer" : "Business"}
                </span>
              </div>
            ))}
          </>
        ) : (
        <>
        {error && <div className="sq-discover-empty">{error}</div>}

        {!error && !loading && visible.length === 0 && (
          <div className="sq-discover-empty">
            No events found — try a wider radius, other dates or another city.
          </div>
        )}

        {visible.map((ev) => (
          <div
            key={ev.id}
            className="sq-discover-card"
            onClick={() => onPreview && onPreview(ev)}
            title={ev.latitude != null ? "Show on map" : undefined}
          >
            {ev.image && (
              <img className="cover" src={ev.image} alt="" loading="lazy"
                onError={(e) => { e.currentTarget.style.display = "none"; }} />
            )}
            <div className="sq-discover-card-body">
              <div className="sq-discover-card-title">{ev.title}</div>
              <div className="sq-discover-meta">
                <FiCalendar size={12} /> {fmtWhen(ev)}
              </div>
              {(ev.venue_name || ev.location) && (
                <div className="sq-discover-meta">
                  <FiMapPin size={12} />
                  <span className="text-truncate">
                    {[ev.venue_name, ev.location].filter(Boolean).join(" — ")}
                  </span>
                </div>
              )}

              <div className="sq-discover-badges">
                {ev.category && <Badge bg="secondary">{ev.category}</Badge>}
                {fmtPrice(ev) && <Badge bg="info" text="dark">{fmtPrice(ev)}</Badge>}
                <Badge bg="dark" style={{ border: "1px solid var(--sq-line)" }}>
                  {ev.source}
                </Badge>
              </div>

              <div className="sq-discover-actions">
                {ev.url && (
                  <Button
                    variant="outline-light" size="sm" as="a"
                    href={ev.url} target="_blank" rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <FiExternalLink /> Tickets
                  </Button>
                )}
                <Button
                  variant="primary" size="sm"
                  onClick={(e) => { e.stopPropagation(); onCreateFrom && onCreateFrom(ev); }}
                  title="See full details and create a SideQuest event here to invite your friends"
                >
                  {/* "(infos)" avisa de que al abrir se ven más detalles
                      (la descripción completa, no cabe en la card). */}
                  <FiPlus /> SideQuest <span className="opacity-75">(infos)</span>
                </Button>
              </div>
            </div>
          </div>
        ))}

        {!loading && visible.length > 0 && results.length < total && (
          <Button className="sq-discover-load-more" onClick={() => search(page + 1)}>
            Load more ({results.length}/{total})
          </Button>
        )}
        {loading && page > 0 && (
          <div className="text-center py-2"><Spinner size="sm" animation="border" /></div>
        )}
        </>
        )}
      </div>
    </div>
  );
};

export default DiscoverPanel;