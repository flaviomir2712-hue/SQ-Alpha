// src/front/services/socket.js
//
// Batch 7F — Socket.IO client (singleton).
//
// The handshake is authenticated by the httpOnly cookie sq_access_token
// (Batch 7D): withCredentials makes the browser attach it on its own.
// With no session, getSocket() returns null and consumers simply don't
// subscribe (their fallback polling stays active).
//
// Events the backend emits to the personal room user_<id>:
//   "notification:new"  {type}     → refetch /notifications
//   "chat:message"      {room_id}  → refetch rooms / messages
//
// Ping→refetch pattern: the socket only ANNOUNCES; data is always
// requested through the normal REST API. A single source of truth.

import { io } from "socket.io-client";
import { isLoggedIn } from "./auth";

const BASE = import.meta.env.VITE_BACKEND_URL || "";

let socket = null;

export const getSocket = () => {
  if (!isLoggedIn() || !BASE) return null;
  if (socket) return socket;
  socket = io(BASE, {
    // Adjunta la cookie httpOnly en el handshake (polling y upgrade).
    withCredentials: true,
    // Tries WebSocket first; if the proxy/worker doesn't support it,
    // socket.io falls back to long-polling automatically.
    transports: ["websocket", "polling"],
  });
  return socket;
};

// Call on logout: closes the connection and forgets the singleton so
// the next login creates a connection with the new cookie.
export const disconnectSocket = () => {
  if (socket) {
    try { socket.disconnect(); } catch (_) { /* ignore */ }
    socket = null;
  }
};

// ─────────────────────────────────────────────────────────────
// Batch 7F2 — local DOM event "the events changed".
//
// Complements the socket's "event:changed" ping: when THIS browser
// creates/edits an event from a modal that doesn't live on the map
// (e.g. the pill nav's "+", whose EventModal is in ButtonNavbar), this
// window event fires and Mapview refetches instantly — guaranteed even
// if the socket is down. Same bump-and-listen pattern as
// SHOW_PROFILE_EVENT / SHOW_ONBOARDING_EVENT.
export const EVENTS_CHANGED_EVENT = "sq:events-changed";

export const announceEventsChanged = () => {
  try {
    window.dispatchEvent(new Event(EVENTS_CHANGED_EVENT));
  } catch (_) { /* SSR/tests: no window, no problem */ }
};

// ─────────────────────────────────────────────────────────────
// Batch 7T — Typing indicator. Called from each chat input's
// onChange; throttled to once every 2 s per room so typing fast
// doesn't fire an event per keystroke. The server validates
// membership and forwards "chat:typing" {room_id, user_id, username}
// to the other members, who show it for ~3 s.
const TYPING_THROTTLE_MS = 2000;
const lastTypingSentAt = {};

export const sendTypingPing = (roomId) => {
  if (!roomId) return;
  const socket = getSocket();
  if (!socket) return;
  const now = Date.now();
  if (lastTypingSentAt[roomId] && now - lastTypingSentAt[roomId] < TYPING_THROTTLE_MS) {
    return;
  }
  lastTypingSentAt[roomId] = now;
  try {
    socket.emit("chat:typing", { room_id: Number(roomId) });
  } catch (_) { /* best-effort */ }
};
