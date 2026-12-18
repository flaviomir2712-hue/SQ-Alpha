// src/front/services/tour.js
//
// Interactive onboarding — a tiny "action bus".
//
// Same bump-and-listen pattern as announceEventsChanged (socket.js):
// components announce that the user DID one of the tour's actions
// (created an event, sent a friend request, searched in Discover…)
// and <Onboarding/> listens for a SINGLE window event and advances.
//
// One DOM event type ("sq:tour-action") with the action in
// `detail.action`, so event names don't multiply per step. Actions
// detected by ROUTE (/messages, /events), by the profile's existing
// event (sq:show-profile) or by the store (map filters) do NOT use
// this bus — the engine watches them on its own.

export const TOUR_ACTION_EVENT = "sq:tour-action";

// Action names — one per step "gated by a real action". Imported by
// the engine and by every component that fires the signal, so loose
// strings aren't duplicated.
export const TOUR_ACTIONS = {
  EVENT_CREATED:      "event-created",
  EVENT_UPDATED:      "event-updated",
  FRIEND_REQUESTED:   "friend-requested",
  DISCOVER_NEAR:      "discover-near",
  DISCOVER_TRIP:      "discover-trip",
  NOTIFICATIONS_OPEN: "notifications-open",
};

// Fires a tour action signal. No-op outside the browser
// (SSR / tests) — same as announceEventsChanged.
export const announceTourAction = (action) => {
  if (!action) return;
  try {
    window.dispatchEvent(
      new CustomEvent(TOUR_ACTION_EVENT, { detail: { action } })
    );
  } catch (_) {
    /* no window: nothing to do */
  }
};
