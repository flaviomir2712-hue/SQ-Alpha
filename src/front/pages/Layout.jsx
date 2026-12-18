import { Outlet, useLocation } from "react-router-dom";
import ScrollToTop from "../components/ScrollToTop";
import { Navbar } from "../components/Navbar";
// Batch 7H — Footer.jsx removed: it was a full profile editor (17KB,
// with fetches to /profile/me) that was imported here but NEVER
// rendered. The app's real footer is SiteFooter.
import { BottomNavbar } from "../components/ButtonNavbar";
import { SiteFooter } from "../components/SiteFooter";
import { Onboarding } from "../components/Onboarding";

// Base component that maintains the navbar and footer throughout the page
// and the scroll-to-top functionality.
//
// On the landing ("/") and the auth pages (/login, /register) we hide both
// navbars so each of those screens owns the whole viewport — the landing
// has its own black header, and the auth screens are fullscreen dark.
const NAV_FREE_PATHS = ["/", "/login", "/register"];

export const Layout = () => {
    const location = useLocation();
    // Batch 7E — /reset-password/<token> is another fullscreen auth
    // screen (it comes from the email link, with no session): it also
    // goes without navbars. startsWith because it carries the token in the path.
    const hideNav =
        NAV_FREE_PATHS.includes(location.pathname) ||
        // Batch 7H — no trailing slash: the token now goes in the query
        // string (the path is exactly /reset-password).
        location.pathname.startsWith("/reset-password");

    return (
        <ScrollToTop>
            {/* SEMANTICS: the Navbar is semantically a global <header>
                (we wrap it inside the Navbar component itself so it
                isn't duplicated here). Here we mark the main area with
                <main role="main"> — Google and screen readers jump
                straight to the content when the user hits "skip to
                content". ONE <main> per page is the HTML5 standard;
                that's why LandingPage turns its inner <main> into a
                <section>, so two <main>s aren't nested. */}
            {!hideNav && <Navbar />}
            <main id="main-content" role="main">
                <Outlet />
            </main>
            {/* SiteFooter: legal links (Terms / Privacy / Legal Notice)
                + copyright. Shows on every page EXCEPT:
                  - "/"      → the landing page has its own lp-footer
                  - "/app"   → fullscreen map, doesn't scroll
                  - "/map"   → same
                  - "/login", "/register" → fullscreen auth screens
                The component itself decides to hide on those routes via
                HIDE_ON_PATHS, so here we always mount it.
                The legal links are ALWAYS reachable from the Navbar's
                hamburger menu, even when the footer isn't rendered
                (map).                                                    */}
            <SiteFooter />
            {!hideNav && <BottomNavbar />}
            {/* Onboarding tour: ALWAYS mounted, but it decides
                internally when to show (logged in + not completed +
                suitable route). It also listens for the
                "sq:show-onboarding" event fired from the Navbar's
                menu so the user can replay the tour. */}
            <Onboarding />
        </ScrollToTop>
    );
};
