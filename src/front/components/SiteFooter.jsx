import { Link, useLocation } from "react-router-dom";

// ════════════════════════════════════════════════════════════════
// SiteFooter — compact footer with the required legal links
// ════════════════════════════════════════════════════════════════
//
// Mounted in Layout.jsx after <main>. Shows on every page EXCEPT:
//   - "/"            → the landing page has its own footer (lp-footer)
//   - "/app", "/map" → the map is fullscreen, so the footer would
//                     always be off-screen; the legal links are
//                     reachable from the Navbar's hamburger menu
//                     on those views.
//
// The footer sits BELOW the scrollable content. The bottom-nav pill
// (.sq-bottom-nav, position:fixed) floats on top, but since pages
// with a footer already reserve padding-bottom for the pill,
// there's no collision.
// ════════════════════════════════════════════════════════════════

const FOOTER_CSS = `
.sq-site-footer {
  background: var(--sq-bg-2);
  border-top: 1px solid var(--sq-line);
  color: var(--sq-text-2);
  padding: 1.25rem 1rem;
  /* Bottom margin so the floating bottom-nav pill (with
     bottom: 1rem + safe-area) doesn't cover the copyright. */
  margin-bottom: calc(90px + env(safe-area-inset-bottom));
  font-size: 0.82rem;
}
.sq-site-footer-inner {
  max-width: 1100px;
  margin: 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem 1.5rem;
}
.sq-site-footer-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem 0.9rem;
  list-style: none;
  margin: 0;
  padding: 0;
}
.sq-site-footer-links a {
  color: var(--sq-text-2);
  text-decoration: none;
  transition: color 0.15s;
}
.sq-site-footer-links a:hover,
.sq-site-footer-links a:focus {
  color: var(--sq-text-strong);
  text-decoration: underline;
}
.sq-site-footer-sep {
  color: var(--sq-line-2);
  user-select: none;
}
.sq-site-footer-brand {
  color: var(--sq-muted);
  font-size: 0.78rem;
}

@media (max-width: 575.98px) {
  .sq-site-footer-inner {
    flex-direction: column;
    align-items: flex-start;
    text-align: left;
  }
}
`;

// Routes where we hide the footer (fullscreen map + landing).
// The landing page has its own footer. The map doesn't scroll; the
// legal links are reachable from the Navbar's hamburger menu.
const HIDE_ON_PATHS = ["/", "/app", "/map"];

export const SiteFooter = () => {
  const location = useLocation();
  if (HIDE_ON_PATHS.includes(location.pathname)) return null;

  const year = new Date().getFullYear();

  return (
    <>
      <style>{FOOTER_CSS}</style>

      {/* SEMANTICS: <footer role="contentinfo"> is the standard pattern
          for a website's footer. Assistive tech announces it as
          "footer" or "content information". */}
      <footer className="sq-site-footer" role="contentinfo" aria-label="Site footer">
        <div className="sq-site-footer-inner">
          <ul className="sq-site-footer-links">
            <li>
              <Link to="/terms">Terms of Service</Link>
            </li>
            <li aria-hidden="true" className="sq-site-footer-sep">·</li>
            <li>
              <Link to="/privacy">Privacy Policy</Link>
            </li>
            <li aria-hidden="true" className="sq-site-footer-sep">·</li>
            <li>
              <Link to="/legal">Legal Notice</Link>
            </li>
          </ul>

          <div className="sq-site-footer-brand">
            © {year} SideQuest. All rights reserved.
          </div>
        </div>
      </footer>
    </>
  );
};

export default SiteFooter;
