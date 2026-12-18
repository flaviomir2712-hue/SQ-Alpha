// src/front/services/auth.js
//
// Batch 7D — Session based on httpOnly cookies.
//
// The JWT is NO longer stored in localStorage (where any XSS could
// read it). It now lives in an httpOnly cookie (sq_access_token) that
// the browser attaches on its own and JS can't read. localStorage only
// keeps:
//   - "user"        → the user object (UI data, not a credential)
//   - "csrf_token"  → double-submit anti-CSRF; worthless without the cookie
//
// This module also patches window.fetch ONCE so that every call to
// the backend (the project has inline fetch helpers spread across
// many components) goes out with:
//   - credentials: "include"      → the browser attaches the cookie
//   - X-CSRF-TOKEN: <csrf_token>  → required by the backend on POST/PUT/
//                                   PATCH/DELETE with a cookie session
//   - no legacy Authorization     → old "Bearer null" headers are removed
//     (so a cookie failure produces a clean 401, never a 422)
//
// IMPORTANT: import this module BEFORE rendering the app — main.jsx
// imports it on its first services line.

import { adoptAccountTheme } from "./theme";

const BASE = import.meta.env.VITE_BACKEND_URL || "";

export const getStoredUser = () => {
  try {
    const raw = localStorage.getItem("user");
    // Literal "undefined": leftover from old versions that did
    // setItem(key, undefined). Treated as "no session".
    if (!raw || raw === "undefined") return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

// "Is there a session?" — the httpOnly cookie can't be read from JS, so
// the UI signal is the presence of the persisted user. If the real
// cookie died (expired / was cleared), the first backend call returns
// 401 and api.js clears the local session and redirects to /login.
export const isLoggedIn = () => !!getStoredUser();

export const getCsrfToken = () => {
  try {
    return localStorage.getItem("csrf_token") || null;
  } catch {
    return null;
  }
};

export const setSession = (user, csrfToken) => {
  if (user && typeof user === "object") {
    localStorage.setItem("user", JSON.stringify(user));
    // The account's appearance choice follows the user to this device.
    adoptAccountTheme(user);
  }
  if (typeof csrfToken === "string" && csrfToken) {
    localStorage.setItem("csrf_token", csrfToken);
  }
};

export const clearSession = () => {
  localStorage.removeItem("user");
  localStorage.removeItem("csrf_token");
  // Clean up the legacy token from sessions before Batch 7D.
  localStorage.removeItem("token");
};

// ── Global fetch patch ───────────────────────────────────────
// Only touches calls to OUR backend; map tiles, Nominatim, etc.
// pass through untouched. The existing inline helpers build headers
// as plain objects, which is why the spread is enough.
let patched = false;

export const installFetchPatch = () => {
  if (patched || typeof window === "undefined" || !window.fetch) return;
  patched = true;
  const originalFetch = window.fetch.bind(window);

  window.fetch = (input, init = {}) => {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    if (!BASE || !url.startsWith(BASE)) {
      return originalFetch(input, init);
    }

    const headers = { ...(init.headers || {}) };
    // The old helpers sent "Bearer null" once the token disappeared
    // from localStorage — always stripped.
    delete headers.Authorization;
    const csrf = getCsrfToken();
    if (csrf) headers["X-CSRF-TOKEN"] = csrf;

    return originalFetch(input, { ...init, headers, credentials: "include" });
  };
};

installFetchPatch();
