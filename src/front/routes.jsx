import {
  createBrowserRouter,
  createRoutesFromElements,
  Route,
} from "react-router-dom";

import { Layout } from "./pages/Layout";
import { LandingPage } from "./pages/LandingPage";
import { Home } from "./pages/Home";
import { Register } from "./pages/Register";
import { Login } from "./pages/Login";
import { Friends } from "./pages/Friends";
import { FriendProfile } from "./pages/FriendProfile";
import { EventsList } from "./pages/EventsList";
import { Discover } from "./pages/Discover";
// Phase 5a — management hub for business / influencer.
import { CompanyHub } from "./pages/CompanyHub";
// Phase 5b — accepting a team invitation.
import { TeamInvite } from "./pages/TeamInvite";
// Brought back from the business branch: public profiles + "Following".
import { BusinessProfile } from "./pages/BusinessProfile";
import { InfluencerProfile } from "./pages/InfluencerProfile";
import { Following } from "./pages/Following";
import Map from "./pages/Map";
import Messages from "./pages/Messages";
// Batch 4D — Legal pages (GDPR / LCEN / LSSI compliance).
// Public static pages, linked from SiteFooter and from the Navbar's
// hamburger menu.
import { Terms } from "./pages/Terms";
import { Privacy } from "./pages/Privacy";
import { LegalNotice } from "./pages/LegalNotice";
// Batch 7E — destination of the password-recovery link that arrives
// by email (signed token, expires in 1 h). Public page.
import { ResetPassword } from "./pages/ResetPassword";

export const router = createBrowserRouter(
  createRoutesFromElements(
    <Route
      path="/"
      element={<Layout />}
      errorElement={<h1>Not found!</h1>}
    >
      {/* Public landing page — first screen any visitor sees */}
      <Route path="/" element={<LandingPage />} />
      {/* The actual app (fullscreen map). Reached after login/register. */}
      <Route path="/app" element={<Home />} />
      <Route path="/register" element={<Register />} />
      <Route path="/login" element={<Login />} />
      {/* Batch 7E/7H — reset via email link (public, no session).
          The token travels in the QUERY STRING (?token=...) because it
          contains dots and Vite's dev server doesn't apply the SPA
          fallback to paths with "." (404). We also keep the /:token
          variant for compatibility with emails already sent (they expire in 1 h). */}
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/reset-password/:token" element={<ResetPassword />} />
      <Route path="/friends" element={<Friends />} />
      <Route path="/friends/:userId" element={<FriendProfile />} />
      <Route path="/events" element={<EventsList />} />
      {/* Discover as a full page — the MOBILE form. On desktop the same
          panel opens as an in-map overlay from Mapview; touch devices are
          routed here instead. */}
      <Route path="/discover" element={<Discover />} />
      {/* Phase 5a — management hub (business / influencer). The navbar
          entry is gated by account_type; for a person account with no
          team, /manage/scope answers type "none" (code
          not_pro_account) and CompanyHub shows the explanation. */}
      <Route path="/manage" element={<CompanyHub />} />
      {/* Phase 5b — destination of the team invitation link. */}
      <Route path="/team/invite/:token" element={<TeamInvite />} />
      {/* Brought back: public company / influencer profiles + "Following". */}
      <Route path="/business/:id" element={<BusinessProfile />} />
      <Route path="/influencer/:id" element={<InfluencerProfile />} />
      <Route path="/following" element={<Following />} />
      <Route path="/map" element={<Map />} />

      {/* Messages — page dedicated */}
      <Route path="/messages" element={<Messages />} />
      <Route path="/messages/:roomId" element={<Messages />} />

      {/* Legal — required by EU regulations (GDPR / LCEN / LSSI).
          Public (no auth) so search engines and unregistered users
          can see them. */}
      <Route path="/terms" element={<Terms />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/legal" element={<LegalNotice />} />
    </Route>
  )
);