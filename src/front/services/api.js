import { clearSession } from "./auth";

const BASE = import.meta.env.VITE_BACKEND_URL;

// Batch 7D — authentication no longer travels in a Bearer header built
// here: the httpOnly cookie and the X-CSRF-TOKEN header are added by the
// global fetch patch (services/auth.js). Only Content-Type is left here.
const buildHeaders = (extra = {}) => ({
  "Content-Type": "application/json",
  ...extra,
});

const handleResponse = async (res) => {
  if (res.status === 401) {
    // The session cookie expired or was revoked — clear the local
    // session (user + csrf) and send the user to login.
    clearSession();
    if (!window.location.pathname.includes("/login")) {
      window.location.href = "/login";
    }
    throw new Error("Session expired");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.msg || `Error ${res.status}`);
  return data;
};

export const api = {
  get:  (path)         => fetch(`${BASE}/api${path}`, { headers: buildHeaders() }).then(handleResponse),
  post: (path, body)   => fetch(`${BASE}/api${path}`, { method: "POST",   headers: buildHeaders(), body: JSON.stringify(body || {}) }).then(handleResponse),
  put:  (path, body)   => fetch(`${BASE}/api${path}`, { method: "PUT",    headers: buildHeaders(), body: JSON.stringify(body || {}) }).then(handleResponse),
  del:  (path)         => fetch(`${BASE}/api${path}`, { method: "DELETE", headers: buildHeaders() }).then(handleResponse),
};
