// ─────────────────────────────────────────────────────────────
// Appearance: System / Light / Dark
//
//   pref  = what the user chose: "system" | "light" | "dark"
//   theme = what is shown now:   "light" | "dark"
//           ("system" resolves to the phone/computer setting)
//
// The choice lives in two places:
//   - this device (localStorage "sq-theme") → applied before the first
//     paint by the inline script in index.html, so no white/black flash;
//   - the account (User.theme on the backend) → follows the user to
//     every device. On login / profile load the account value wins.
//
// The colours themselves live in theme.css. A map or anything else that
// can't read CSS variables listens for the "sq:theme" window event.
// ─────────────────────────────────────────────────────────────
import { useEffect, useState } from "react";

export const THEME_PREFS = ["system", "light", "dark"];
const KEY = "sq-theme";
const META_COLOR = { dark: "#0d0c15", light: "#f7f6fc" };

const mq =
  typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

export const getThemePref = () => {
  try {
    const v = localStorage.getItem(KEY);
    return THEME_PREFS.includes(v) ? v : "system";
  } catch {
    return "system";
  }
};

export const resolveTheme = (pref = getThemePref()) =>
  pref === "system" ? (mq && mq.matches ? "dark" : "light") : pref;

export const getTheme = () =>
  document.documentElement.dataset.theme || resolveTheme();

export const applyTheme = ({ animate = false } = {}) => {
  const pref = getThemePref();
  const theme = resolveTheme(pref);
  const root = document.documentElement;
  const changed = root.dataset.theme !== theme;

  if (animate && changed) {
    root.classList.add("sq-theme-anim");
    window.setTimeout(() => root.classList.remove("sq-theme-anim"), 300);
  }
  root.dataset.theme = theme;
  root.setAttribute("data-bs-theme", theme);

  // Browser chrome colour on phones (address bar / status bar).
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", META_COLOR[theme]);

  if (changed) {
    window.dispatchEvent(
      new CustomEvent("sq:theme", { detail: { theme, pref } })
    );
  }
  return theme;
};

// Save the choice on this device and show it. `animate` gives a short
// cross-fade when the user flips the switch (skipped on first paint).
export const setThemePref = (pref, { animate = true } = {}) => {
  if (!THEME_PREFS.includes(pref)) return;
  try {
    localStorage.setItem(KEY, pref);
  } catch {
    /* private mode: still apply for this session */
  }
  applyTheme({ animate });
  window.dispatchEvent(new CustomEvent("sq:theme-pref", { detail: { pref } }));
};

// Account → device: called when the backend sends the user (login,
// profile load). Never animates and never writes back to the server.
export const adoptAccountTheme = (user) => {
  const pref = user && user.theme;
  if (THEME_PREFS.includes(pref) && pref !== getThemePref()) {
    setThemePref(pref, { animate: false });
  }
};

// Follow the phone live while on "system".
if (mq) {
  const onSystemChange = () => {
    if (getThemePref() === "system") applyTheme({ animate: true });
  };
  if (mq.addEventListener) mq.addEventListener("change", onSystemChange);
  else if (mq.addListener) mq.addListener(onSystemChange);
}

// Another tab changed the choice → follow it here too.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) applyTheme({ animate: true });
  });
}

// React: re-render when the shown theme or the saved choice changes.
export const useTheme = () => {
  const [state, setState] = useState(() => ({
    theme: getTheme(),
    pref: getThemePref(),
  }));
  useEffect(() => {
    const sync = () => setState({ theme: getTheme(), pref: getThemePref() });
    window.addEventListener("sq:theme", sync);
    window.addEventListener("sq:theme-pref", sync);
    return () => {
      window.removeEventListener("sq:theme", sync);
      window.removeEventListener("sq:theme-pref", sync);
    };
  }, []);
  return state;
};

// Make sure the attribute is set even if index.html's script didn't run
// (e.g. tests, or an old cached index.html).
applyTheme();
