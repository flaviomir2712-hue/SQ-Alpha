import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "react-router-dom";
import {
  FiSmile,
  FiPlusCircle,
  FiEdit2,
  FiUserPlus,
  FiCompass,
  FiGlobe,
  FiMessageSquare,
  FiCalendar,
  FiUser,
  FiBell,
  FiFilter,
  FiCheckCircle,
  FiChevronLeft,
  FiChevronUp,
  FiMinus,
  FiX,
} from "react-icons/fi";

// Batch 7D — session signal based on the persisted user (the JWT lives
// in an httpOnly cookie).
import { isLoggedIn } from "../services/auth";
import useGlobalReducer from "../hooks/useGlobalReducer";
// Bus of tour signals (real actions: create/edit an event, send a
// friend request, search in Discover, open notifications).
import { TOUR_ACTION_EVENT, TOUR_ACTIONS } from "../services/tour";
// The Navbar's "My Profile" menu fires this same event; we reuse it
// as the "opened the profile" signal (without touching anything else).
import { SHOW_PROFILE_EVENT } from "./ButtonNavbar.jsx";

// ════════════════════════════════════════════════════════════════
// Interactive onboarding — a guided walkthrough driven by ACTIONS
// ════════════════════════════════════════════════════════════════
//
// Unlike the previous tour (a slide carousel that only EXPLAINED),
// this engine discovers the app by DOING: it highlights the real
// button with a halo + a bubble with the instruction, and ONLY moves
// on when the user really performs the action.
//
// "Hybrid / non-blocking": the overlay is pointer-events:none except
// for the bubble itself, so the screen stays 100% usable. The halo
// casts a shadow (spotlight) that darkens the rest WITHOUT capturing clicks.
//
// AUTO-MINIMIZE: as soon as the user touches the highlighted button (or
// the Discover panel / a dropdown opens), the bubble shrinks to a pill
// in the bottom-right corner that stays out of the way — the halo keeps
// marking where to act. It reopens when moving to the next step, when the
// route changes or when the pill is tapped. There's also a manual
// minimise button.
//
// NOT MANDATORY: every action step can be skipped ("Skip this step")
// and shows a contextual hint for cases without data (e.g. a new
// user / the very first user with no friends to add, GPS denied, or
// no event to edit). The tour NEVER gets stuck.
//
// How each step is detected:
//   - real action  → window event "sq:tour-action" (services/tour.js)
//                    fired by EventModal / Friends / DiscoverPanel /
//                    NotificationBell.
//   - navigation   → the route changes to /messages or /events.
//   - profile      → the existing sq:show-profile event.
//   - filters      → the global store's mapFilter* values change.
//
// Persistence in localStorage (v3): marks the tour as completed and
// saves progress so it resumes where it was left. The Navbar's "Take
// the tour" item fires sq:show-onboarding and reopens it from the
// beginning.
//
// Mounted ONCE in Layout.jsx → present across the whole app. Internally
// it decides when to show (logged in + not completed + suitable route).
// ════════════════════════════════════════════════════════════════

const COMPLETED_KEY = "sq.onboarding.v3.completed";
const PROGRESS_KEY = "sq.onboarding.v3.step";

const TOUR_EVENT = "sq:show-onboarding";

// Non-modal surfaces (Discover panel, Bootstrap dropdowns) that, when
// opened, minimise the bubble so it doesn't cover what the user is about
// to use. Bootstrap modals already hide the WHOLE overlay via CSS
// (body.modal-open) — no need to detect them here.
const SURFACE_SELECTOR = ".sq-discover-panel, .dropdown-menu.show";

// Routes where the overlay must NOT be drawn (auth / landing / legal).
// Keeps the critical flows clean and respects that the legal pages are
// NOT part of the tour.
const HIDE_ON_PATHS = ["/", "/login", "/register", "/terms", "/privacy", "/legal"];

// ── Step definitions ────────────────────────────────────────────
// Each step:
//   icon       → small icon in the bubble header
//   title      → title
//   body       → instruction when the user is ALREADY where it happens
//   target     → CSS selector of the element to highlight (null = centred
//                bubble, no halo). Several candidates are separated by
//                commas: querySelector returns the 1st that exists
//                (trick used in Discover: closed FAB vs. the open
//                panel's toggle).
//   navHint    → { path, target, body } to show when the user is NOT
//                yet on the route where the action happens: highlights
//                the nav tab that leads there.
//   skipHint   → quiet line (optional) for cases without data, next to
//                the "Skip this step" button.
//   completeOn → how it's marked done:
//                  { kind: "manual" }            (Start / Finish button)
//                  { kind: "action", action }    (sq:tour-action bus)
//                  { kind: "path",  path }       (the route starts with path)
//                  { kind: "profile" }           (sq:show-profile event)
//                  { kind: "filters" }           (the filter store changes)
const STEPS = [
  {
    id: "welcome",
    icon: FiSmile,
    title: "Welcome to SideQuest",
    body: (
      <>
        The social network for the <strong>real world</strong>. Let's discover
        it together — I'll point you to each feature and we move on when you try
        it. Every step is optional; you can skip any of them.
      </>
    ),
    target: null,
    completeOn: { kind: "manual" },
    primaryLabel: "Let's start",
  },
  {
    id: "create",
    icon: FiPlusCircle,
    title: "Create your first quest",
    body: (
      <>
        Tap the glowing <strong>+</strong> button to open the event form. Set a
        title, date, time and place, then hit <strong>Create</strong>. (You can
        also tap any spot on the map to drop a pin.)
      </>
    ),
    target: ".sq-bottom-nav-create",
    completeOn: { kind: "action", action: TOUR_ACTIONS.EVENT_CREATED },
  },
  {
    id: "modify",
    icon: FiEdit2,
    title: "Edit an event",
    body: (
      <>
        Open an event you created (tap its pin on the map), change any field —
        title, time, photo… — and press <strong>Save changes</strong>.
      </>
    ),
    target: null,
    navHint: {
      path: "/app",
      target: 'a[href="/app"]',
      body: "First, head back to the map.",
    },
    skipHint: "No event to edit yet? Skip this step.",
    completeOn: { kind: "action", action: TOUR_ACTIONS.EVENT_UPDATED },
  },
  {
    id: "friend",
    icon: FiUserPlus,
    title: "Add a friend",
    body: (
      <>
        Type a username in the search box and tap <strong>Add</strong> to send a
        friend request. Friends see the public events you create.
      </>
    ),
    target: ".friends-page input",
    navHint: {
      path: "/friends",
      target: 'a[href="/friends"]',
      body: "Open Friends from the bottom bar.",
    },
    skipHint: "No one on SideQuest to add yet? Skip for now.",
    completeOn: { kind: "action", action: TOUR_ACTIONS.FRIEND_REQUESTED },
  },
  {
    id: "discover-near",
    icon: FiCompass,
    title: "Discover — around you",
    body: (
      <>
        Open <strong>Discover</strong>, keep the <strong>Near me</strong> tab
        and tap <strong>Search</strong> to find real-world events happening
        close to you, right now.
      </>
    ),
    target: ".sq-discover-fab, .sq-discover-mode button:nth-child(1)",
    navHint: {
      path: "/app",
      target: 'a[href="/app"]',
      body: "Open the map to reach Discover.",
    },
    skipHint: "Location off? Skip, or try City / trip next.",
    completeOn: { kind: "action", action: TOUR_ACTIONS.DISCOVER_NEAR },
  },
  {
    id: "discover-trip",
    icon: FiGlobe,
    title: "Discover — plan a trip",
    body: (
      <>
        Still in Discover, switch to <strong>City / trip</strong>, type a city
        (Madrid, Paris, Tokyo…) and <strong>Search</strong> — perfect to plan a
        getaway before you arrive.
      </>
    ),
    target: ".sq-discover-fab, .sq-discover-mode button:nth-child(2)",
    navHint: {
      path: "/app",
      target: 'a[href="/app"]',
      body: "Open the map to reach Discover.",
    },
    skipHint: "Can't search right now? Skip this step.",
    completeOn: { kind: "action", action: TOUR_ACTIONS.DISCOVER_TRIP },
  },
  {
    id: "messages",
    icon: FiMessageSquare,
    title: "Your messages",
    body: (
      <>
        Tap <strong>Chatroom</strong> to open your messages. Every event gets
        its own group chat, and you can DM any friend.
      </>
    ),
    target: 'a[href="/messages"]',
    completeOn: { kind: "path", path: "/messages" },
  },
  {
    id: "events",
    icon: FiCalendar,
    title: "Your events list",
    body: (
      <>
        Tap <strong>Events</strong> to see all your quests and the ones your
        friends invited you to, all in one place.
      </>
    ),
    target: 'a[href="/events"]',
    completeOn: { kind: "path", path: "/events" },
  },
  {
    id: "profile",
    icon: FiUser,
    title: "Your profile",
    body: (
      <>
        Open the <strong>menu</strong> (top-right) and tap{" "}
        <strong>My Profile</strong> to edit your photo, bio and see your
        activity.
      </>
    ),
    target: ".sq-menu-toggle",
    completeOn: { kind: "profile" },
  },
  {
    id: "notifications",
    icon: FiBell,
    title: "Notifications",
    body: (
      <>
        Tap the <strong>bell</strong>. Invites, friend requests, RSVPs and event
        reminders all land here.
      </>
    ),
    target: ".sq-bell-toggle",
    completeOn: { kind: "action", action: TOUR_ACTIONS.NOTIFICATIONS_OPEN },
  },
  {
    id: "filters",
    icon: FiFilter,
    title: "Filter the map",
    body: (
      <>
        Tap the <strong>funnel</strong> and pick any filter (time, visibility or
        your status) to narrow down what shows on the map.
      </>
    ),
    target: ".sq-filter-toggle",
    navHint: {
      path: "/app",
      target: 'a[href="/app"]',
      body: "Open the map to see the filters in action.",
    },
    completeOn: { kind: "filters" },
  },
  {
    id: "finish",
    icon: FiCheckCircle,
    title: "You're all set!",
    body: (
      <>
        That's the whole app. You can replay this tour any time from the menu →{" "}
        <strong>Take the tour</strong>. Now go make something happen.
      </>
    ),
    target: null,
    completeOn: { kind: "manual" },
    primaryLabel: "Finish",
  },
];

const ONB_CSS = `
.sq-tour-layer {
  position: fixed;
  inset: 0;
  z-index: 1041;            /* sobre navs (1040), bajo modales Bootstrap (1050) */
  pointer-events: none;     /* non-blocking: only the bubble/pill capture clicks */
}
/* While a Bootstrap modal is open (EventModal, profile, chat), the
   tour overlay hides so the darkening isn't doubled. */
body.modal-open .sq-tour-layer { display: none; }

/* Full-screen darkening for centred steps (no target). */
.sq-tour-dim {
  position: absolute;
  inset: 0;
  background: rgba(var(--sq-bg-rgb), 0.55);
}

/* Halo / spotlight around the highlighted element. The 2nd shadow
   (100vmax) darkens EVERYTHING else without capturing clicks
   (pointer-events none on the layer). */
.sq-tour-halo {
  position: fixed;
  border-radius: 14px;
  box-shadow:
    0 0 0 3px var(--sq-indigo),
    0 0 0 100vmax rgba(var(--sq-bg-rgb), 0.55);
  animation: sq-tour-pulse 1.8s ease-in-out infinite;
}
@keyframes sq-tour-pulse {
  0%, 100% { box-shadow: 0 0 0 3px rgba(var(--sq-indigo-rgb), 0.95), 0 0 0 100vmax rgba(var(--sq-bg-rgb), 0.55); }
  50%      { box-shadow: 0 0 0 6px rgba(var(--sq-indigo-rgb), 0.55), 0 0 0 100vmax rgba(var(--sq-bg-rgb), 0.55); }
}
/* When minimised, the halo stops darkening (ring only) so the
   screen stays free while the user acts. */
.sq-tour-halo.dimless {
  box-shadow: 0 0 0 3px var(--sq-indigo);
}

/* Globo / coach-mark */
.sq-tour-card {
  position: fixed;
  pointer-events: auto;
  background: var(--sq-surface);
  color: var(--sq-text);
  border: 1px solid var(--sq-line);
  border-radius: 16px;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.6);
  padding: 1rem 1.1rem 0.9rem;
  transition: top 0.2s ease, bottom 0.2s ease, left 0.2s ease;
}

.sq-tour-top {
  display: flex; align-items: center; justify-content: space-between;
  gap: 0.5rem; margin-bottom: 0.5rem;
}
.sq-tour-step-count {
  font-size: 0.72rem; font-weight: 700; letter-spacing: 0.05em;
  text-transform: uppercase; color: var(--sq-muted); margin-right: auto;
}
.sq-tour-iconbtn {
  background: transparent !important; border: none !important;
  color: var(--sq-text-2) !important; cursor: pointer;
  display: inline-flex; align-items: center; gap: 0.2rem;
  font-size: 0.78rem; padding: 0.1rem 0.25rem;
}
.sq-tour-iconbtn:hover { color: var(--sq-text-strong) !important; }

.sq-tour-head {
  display: flex; align-items: center; gap: 0.55rem; margin-bottom: 0.4rem;
}
.sq-tour-icon {
  width: 38px; height: 38px; border-radius: 50%; flex-shrink: 0;
  display: flex; align-items: center; justify-content: center; color: var(--sq-on-accent);
  background: linear-gradient(135deg, var(--sq-grad-b), var(--sq-grad-a));
  box-shadow: 0 6px 16px rgba(var(--sq-indigo-rgb), 0.4);
}
.sq-tour-title {
  font-size: 1.1rem; font-weight: 700; color: var(--sq-text-strong); margin: 0;
}
.sq-tour-body {
  color: var(--sq-text-2); font-size: 0.9rem; line-height: 1.5; margin: 0 0 0.6rem;
}
.sq-tour-body strong { color: var(--sq-text-strong); }

/* On gated steps, a reminder that the tour moves on by itself. */
.sq-tour-wait {
  display: flex; align-items: center; gap: 0.45rem;
  font-size: 0.78rem; color: var(--sq-text-2); font-style: italic; margin-bottom: 0.5rem;
}
.sq-tour-wait-dot {
  width: 8px; height: 8px; border-radius: 50%;
  background: var(--sq-indigo-strong); flex-shrink: 0;
  animation: sq-tour-blink 1.1s ease-in-out infinite;
}
@keyframes sq-tour-blink { 0%,100% { opacity: 0.35; } 50% { opacity: 1; } }

/* Contextual hint for cases without data (friend / GPS / no event) */
.sq-tour-skiphint {
  font-size: 0.74rem; color: var(--sq-muted); margin: 0 0 0.5rem;
}

/* Progress dots */
.sq-tour-dots { display: flex; gap: 0.3rem; margin: 0.2rem 0 0.7rem; flex-wrap: wrap; }
.sq-tour-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--sq-surface-2); }
.sq-tour-dot.done { background: var(--sq-indigo-strong); }
.sq-tour-dot.active { background: linear-gradient(135deg, var(--sq-grad-b), var(--sq-grad-a)); transform: scale(1.25); }

/* Footer */
.sq-tour-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;
}
.sq-tour-btn-back {
  background: var(--sq-surface-2) !important; border: 1px solid var(--sq-line) !important;
  color: var(--sq-text-2) !important; font-size: 0.82rem !important;
  border-radius: 8px; padding: 0.35rem 0.7rem; cursor: pointer;
  display: inline-flex; align-items: center; gap: 0.25rem;
}
.sq-tour-btn-back:hover { background: var(--sq-surface-2) !important; color: var(--sq-text-strong) !important; }
.sq-tour-btn-primary {
  background: linear-gradient(135deg, var(--sq-grad-b), var(--sq-indigo-strong)) !important;
  border: none !important; color: var(--sq-on-accent) !important; font-weight: 600;
  font-size: 0.85rem !important; border-radius: 8px;
  padding: 0.4rem 0.95rem; cursor: pointer;
}
.sq-tour-btn-primary:hover { background: linear-gradient(135deg, var(--sq-indigo-strong), var(--sq-indigo-strong)) !important; }
.sq-tour-skip {
  background: transparent !important; border: none !important;
  color: var(--sq-text-2) !important; font-size: 0.8rem !important; cursor: pointer;
  padding: 0.35rem 0.2rem; font-weight: 600;
}
.sq-tour-skip:hover { color: var(--sq-text-strong) !important; }

/* Pastilla minimizada — esquina inferior derecha, no estorba. */
.sq-tour-pill {
  position: fixed;
  right: 16px;
  bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  pointer-events: auto;
  display: inline-flex; align-items: center; gap: 0.5rem;
  max-width: 72vw;
  background: var(--sq-surface); border: 1px solid var(--sq-indigo);
  color: var(--sq-text); border-radius: 999px;
  padding: 0.4rem 0.7rem 0.4rem 0.5rem;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
  cursor: pointer; font-size: 0.8rem; font-weight: 600;
}
.sq-tour-pill:hover { background: var(--sq-surface-2); }
.sq-tour-pill-ic {
  width: 24px; height: 24px; border-radius: 50%; flex-shrink: 0;
  display: flex; align-items: center; justify-content: center; color: var(--sq-on-accent);
  background: linear-gradient(135deg, var(--sq-grad-b), var(--sq-grad-a));
}
.sq-tour-pill-step { color: var(--sq-text-2); font-weight: 700; }
.sq-tour-pill-tx { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`;

// Compares two rects (with tolerance) so sub-pixel differences in the
// tracking loop don't cause re-renders.
const rectsEqual = (a, b) => {
  if (a === b) return true;
  if (!a || !b) return false;
  const close = (x, y) => Math.abs(x - y) < 0.5;
  return (
    close(a.top, b.top) &&
    close(a.left, b.left) &&
    close(a.width, b.width) &&
    close(a.height, b.height)
  );
};

const CARD_W = 340;

// Bubble position based on the target's rect (null → centred).
const computeCardStyle = (rect) => {
  if (typeof window === "undefined") return {};
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(CARD_W, vw - 24);

  if (!rect) {
    return {
      width: w,
      left: "50%",
      top: "50%",
      transform: "translate(-50%, -50%)",
    };
  }

  const cx = rect.left + rect.width / 2;
  const left = Math.min(Math.max(cx - w / 2, 12), vw - w - 12);
  const placeAbove = rect.top > vh * 0.55;

  return placeAbove
    ? { width: w, left, bottom: vh - rect.top + 14 }
    : { width: w, left, top: rect.top + rect.height + 14 };
};

const HALO_PAD = 6;

export const Onboarding = () => {
  const location = useLocation();
  const { store } = useGlobalReducer();

  const [show, setShow] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState(null);
  // Bubble shrunk to the corner pill (stays out of the action's way).
  const [minimized, setMinimized] = useState(false);

  // Always-fresh refs for use inside listeners registered only once
  // (avoids stale closures).
  const showRef = useRef(false);
  const stepIdxRef = useRef(0);
  const surfaceOpenRef = useRef(false);
  useEffect(() => { showRef.current = show; }, [show]);
  useEffect(() => { stepIdxRef.current = stepIdx; }, [stepIdx]);

  const step = STEPS[stepIdx];

  // ── Avance / cierre ───────────────────────────────────────────
  const goNext = useCallback(() => {
    setStepIdx((i) => {
      const ni = Math.min(i + 1, STEPS.length - 1);
      try { localStorage.setItem(PROGRESS_KEY, String(ni)); } catch (_) {}
      return ni;
    });
  }, []);

  const goPrev = useCallback(() => {
    setStepIdx((i) => Math.max(0, i - 1));
  }, []);

  const finishTour = useCallback(() => {
    setShow(false);
    try {
      localStorage.setItem(COMPLETED_KEY, "true");
      localStorage.removeItem(PROGRESS_KEY);
    } catch (_) {
      /* localStorage can fail in private mode: not critical. */
    }
  }, []);

  // Only advances if the ACTIVE step satisfies the predicate (guard
  // against signals arriving during another step).
  const completeActive = useCallback(
    (predicate) => {
      if (!showRef.current) return;
      const s = STEPS[stepIdxRef.current];
      if (s && predicate(s)) goNext();
    },
    [goNext]
  );

  // ── Detection: real actions (sq:tour-action bus) ──────────────
  useEffect(() => {
    const onAction = (e) => {
      const action = e?.detail?.action;
      completeActive(
        (s) => s.completeOn.kind === "action" && s.completeOn.action === action
      );
    };
    window.addEventListener(TOUR_ACTION_EVENT, onAction);
    return () => window.removeEventListener(TOUR_ACTION_EVENT, onAction);
  }, [completeActive]);

  // ── Detection: opening the profile (existing event) ───────────
  useEffect(() => {
    const onProfile = () =>
      completeActive((s) => s.completeOn.kind === "profile");
    window.addEventListener(SHOW_PROFILE_EVENT, onProfile);
    return () => window.removeEventListener(SHOW_PROFILE_EVENT, onProfile);
  }, [completeActive]);

  // ── Detection: navigation (/messages, /events) ────────────────
  useEffect(() => {
    if (!show) return;
    if (
      step.completeOn.kind === "path" &&
      location.pathname.startsWith(step.completeOn.path)
    ) {
      goNext();
    }
  }, [show, stepIdx, location.pathname, step, goNext]);

  // ── Detection: map filters (store) ────────────────────────────
  // Snapshot when entering the step; if any value changes, it's done.
  const filterSnapRef = useRef(null);
  useEffect(() => {
    if (show && step.completeOn.kind === "filters") {
      filterSnapRef.current = JSON.stringify([
        store.mapFilterDays ?? null,
        store.mapFilterVisibility ?? "all",
        store.mapFilterStatus ?? "all",
      ]);
    } else {
      filterSnapRef.current = null;
    }
    // Only on step change / open: we do NOT depend on the values here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, stepIdx]);

  useEffect(() => {
    if (!show || step.completeOn.kind !== "filters" || filterSnapRef.current == null) return;
    const now = JSON.stringify([
      store.mapFilterDays ?? null,
      store.mapFilterVisibility ?? "all",
      store.mapFilterStatus ?? "all",
    ]);
    if (now !== filterSnapRef.current) goNext();
  }, [show, stepIdx, step, store.mapFilterDays, store.mapFilterVisibility, store.mapFilterStatus, goNext]);

  // ── Auto-apertura la primera vez ──────────────────────────────
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!isLoggedIn()) return;
    if (localStorage.getItem(COMPLETED_KEY) === "true") return;
    if (HIDE_ON_PATHS.includes(window.location.pathname)) return;

    const saved = parseInt(localStorage.getItem(PROGRESS_KEY) || "0", 10);
    const start = Number.isNaN(saved)
      ? 0
      : Math.min(Math.max(saved, 0), STEPS.length - 1);

    // Small delay so the page loads before the overlay.
    const t = setTimeout(() => {
      setStepIdx(start);
      setShow(true);
    }, 800);
    return () => clearTimeout(t);
    // Only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Replay from the "Take the tour" menu ──────────────────────
  useEffect(() => {
    const open = () => {
      setStepIdx(0);
      try { localStorage.setItem(PROGRESS_KEY, "0"); } catch (_) {}
      setShow(true);
    };
    window.addEventListener(TOUR_EVENT, open);
    return () => window.removeEventListener(TOUR_EVENT, open);
  }, []);

  // ── Close with Escape ─────────────────────────────────────────
  useEffect(() => {
    if (!show) return;
    const onKey = (e) => { if (e.key === "Escape") finishTour(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show, finishTour]);

  // When the step or route changes, the bubble reopens (re-orients).
  useEffect(() => {
    setMinimized(false);
    surfaceOpenRef.current = false;
  }, [stepIdx, location.pathname]);

  // ── Target tracking (RAF) ─────────────────────────────────────
  // Is the user where the action happens? If not, we highlight the
  // navHint tab that leads there.
  const onPath = !step.navHint || location.pathname.startsWith(step.navHint.path);
  const selector = onPath ? step.target : step.navHint?.target;

  useEffect(() => {
    if (!show) return;
    let raf;
    const tick = () => {
      // Halo position.
      let next = null;
      if (selector) {
        const el = document.querySelector(selector);
        if (el) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            next = { top: r.top, left: r.left, width: r.width, height: r.height };
          }
        }
      }
      setRect((prev) => (rectsEqual(prev, next) ? prev : next));

      // Auto-minimise when a surface opens (Discover panel / dropdown).
      // Only on the rising edge, so it doesn't fight the state.
      const surfaceOpen = !!document.querySelector(SURFACE_SELECTOR);
      if (surfaceOpen && !surfaceOpenRef.current) setMinimized(true);
      surfaceOpenRef.current = surfaceOpen;

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [show, selector]);

  // ── Auto-minimise when the highlighted button is touched ──────
  useEffect(() => {
    if (!show || !selector) return;
    const onDown = (e) => {
      const t = e.target;
      if (t && t.closest && t.closest(selector)) setMinimized(true);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [show, selector]);

  if (!show) return null;
  // On legal/auth routes we hide the overlay (it resumes on return).
  if (HIDE_ON_PATHS.includes(location.pathname)) return null;

  const isFirst = stepIdx === 0;
  const isManual = step.completeOn.kind === "manual";
  const IconCmp = step.icon;
  const bodyNode = onPath ? step.body : step.navHint.body;
  const cardStyle = computeCardStyle(rect);

  return (
    <>
      <style>{ONB_CSS}</style>

      <div className="sq-tour-layer" aria-live="polite">
        {/* Full-screen darkening only for centred steps and when the
            bubble is NOT minimised (if it is, the screen stays free). */}
        {!rect && !minimized && <div className="sq-tour-dim" />}

        {/* Halo: dims around it when open; ring only when minimised
            (so it doesn't darken while the user acts). */}
        {rect && (
          <div
            className={`sq-tour-halo ${minimized ? "dimless" : ""}`}
            style={{
              top: rect.top - HALO_PAD,
              left: rect.left - HALO_PAD,
              width: rect.width + HALO_PAD * 2,
              height: rect.height + HALO_PAD * 2,
            }}
          />
        )}

        {minimized ? (
          /* Minimised pill — tap to reopen the bubble. */
          <button
            type="button"
            className="sq-tour-pill"
            onClick={() => setMinimized(false)}
            aria-label={`Tour step ${stepIdx + 1} of ${STEPS.length}: ${step.title}. Tap to expand`}
            title="Expand the tour"
          >
            <span className="sq-tour-pill-ic" aria-hidden="true">
              <IconCmp size={14} />
            </span>
            <span className="sq-tour-pill-step">{stepIdx + 1}/{STEPS.length}</span>
            <span className="sq-tour-pill-tx">{step.title}</span>
            <FiChevronUp size={16} aria-hidden="true" />
          </button>
        ) : (
          <div
            className="sq-tour-card"
            style={cardStyle}
            role="dialog"
            aria-label={step.title}
          >
            <div className="sq-tour-top">
              <span className="sq-tour-step-count">
                Step {stepIdx + 1} of {STEPS.length}
              </span>
              {/* Manual minimise: tuck the bubble into the corner without advancing. */}
              <button
                type="button"
                className="sq-tour-iconbtn"
                onClick={() => setMinimized(true)}
                aria-label="Minimize tour"
                title="Minimize"
              >
                <FiMinus size={16} />
              </button>
              <button
                type="button"
                className="sq-tour-iconbtn"
                onClick={finishTour}
                aria-label="Skip tour"
                title="Skip tour"
              >
                Skip tour <FiX size={14} />
              </button>
            </div>

            <div className="sq-tour-head">
              <div className="sq-tour-icon" aria-hidden="true">
                <IconCmp size={20} />
              </div>
              <h2 className="sq-tour-title">{step.title}</h2>
            </div>

            <p className="sq-tour-body">{bodyNode}</p>

            {/* On gated steps, a reminder that the tour moves on by itself. */}
            {!isManual && (
              <div className="sq-tour-wait">
                <span className="sq-tour-wait-dot" />
                {onPath
                  ? "Do the action to continue…"
                  : "Tap the highlighted button to go there…"}
              </div>
            )}

            {/* Contextual hint for cases without data (friend / GPS / no event). */}
            {!isManual && step.skipHint && onPath && (
              <p className="sq-tour-skiphint">{step.skipHint}</p>
            )}

            <div className="sq-tour-dots" aria-hidden="true">
              {STEPS.map((_, i) => (
                <span
                  key={i}
                  className={`sq-tour-dot ${
                    i === stepIdx ? "active" : i < stepIdx ? "done" : ""
                  }`}
                />
              ))}
            </div>

            <div className="sq-tour-foot">
              {!isFirst ? (
                <button type="button" className="sq-tour-btn-back" onClick={goPrev}>
                  <FiChevronLeft size={14} /> Back
                </button>
              ) : (
                <span />
              )}

              {isManual ? (
                <button
                  type="button"
                  className="sq-tour-btn-primary"
                  onClick={stepIdx === STEPS.length - 1 ? finishTour : goNext}
                >
                  {step.primaryLabel || "Next"}
                </button>
              ) : (
                <button type="button" className="sq-tour-skip" onClick={goNext}>
                  Skip this step →
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
};

// We re-export the event name so the Navbar fires the replay
// without duplicating the string (same contract as the previous version).
export const SHOW_ONBOARDING_EVENT = TOUR_EVENT;

export default Onboarding;
