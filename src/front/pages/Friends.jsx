import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Container,
  Row,
  Col,
  Card,
  Button,
  Form,
  InputGroup,
  Badge,
  Tabs,
  Tab,
  Spinner,
  Alert,
  ListGroup,
  Modal,
} from "react-bootstrap";
import {
  FiUserPlus,
  FiUserCheck,
  FiUserX,
  FiUsers,
  FiSearch,
  FiTrash2,
  FiSend,
  FiClock,
  FiInbox,
  FiStar,
} from "react-icons/fi";

import useGlobalReducer from "../hooks/useGlobalReducer";
import { UpgradePro } from "../components/UpgradePro";
import { getStoredUser } from "../services/auth";
// Interactive onboarding — "sent a friend request" signal.
import { announceTourAction, TOUR_ACTIONS } from "../services/tour";

// =============================================================
// API HELPERS (inlined — no external service file needed)
// =============================================================
const API = import.meta.env.VITE_BACKEND_URL;

const authHeaders = () => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${localStorage.getItem("token")}`,
});

const handle = async (res) => {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.msg || `Request failed (${res.status})`);
  return data;
};

const apiFetchFriends = () =>
  fetch(`${API}/api/friends`, { headers: authHeaders() }).then(handle);

const apiFetchRequests = (direction = "incoming") =>
  fetch(`${API}/api/friends/requests?direction=${direction}`, {
    headers: authHeaders(),
  }).then(handle);

const apiSendRequest = (payload) =>
  fetch(`${API}/api/friends/requests`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(payload),
  }).then(handle);

const apiAcceptRequest = (requestId) =>
  fetch(`${API}/api/friends/requests/${requestId}/accept`, {
    method: "PUT",
    headers: authHeaders(),
  }).then(handle);

const apiRefuseRequest = (requestId) =>
  fetch(`${API}/api/friends/requests/${requestId}/refuse`, {
    method: "PUT",
    headers: authHeaders(),
  }).then(handle);

const apiCancelRequest = (requestId) =>
  fetch(`${API}/api/friends/requests/${requestId}`, {
    method: "DELETE",
    headers: authHeaders(),
  }).then(handle);

const apiUnfriend = (userId) =>
  fetch(`${API}/api/friends/${userId}`, {
    method: "DELETE",
    headers: authHeaders(),
  }).then(handle);

const apiSearchUsers = (q) =>
  fetch(`${API}/api/friends/search?q=${encodeURIComponent(q)}`, {
    headers: authHeaders(),
  }).then(handle);

// "Closest people" suggestions + the current friend count / cap.
const apiSuggestions = () =>
  fetch(`${API}/api/friends/suggestions`, {
    headers: authHeaders(),
  }).then(handle);

// =============================================================
// INLINE STYLES (no external CSS file needed)
// =============================================================
const FRIENDS_CSS = `
.friends-page {
  min-height: 100vh;
  background:
    radial-gradient(1200px 600px at 10% -10%, rgba(var(--sq-indigo-rgb), 0.15), transparent 60%),
    radial-gradient(900px 500px at 100% 10%, rgba(var(--sq-pink-rgb), 0.10), transparent 60%),
    var(--sq-bg);
  color: var(--sq-text);
  padding-top: 80px;
}
.friends-card {
  background: var(--sq-surface);
  border: 1px solid var(--sq-line);
  border-radius: 14px;
  color: var(--sq-text);
  transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}
.friends-card:hover {
  border-color: var(--sq-line-2);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  transform: translateY(-2px);
}
.friends-page .form-control,
.friends-page .form-control:focus {
  background-color: var(--sq-bg-2) !important;
  color: var(--sq-text) !important;
  border-color: var(--sq-line) !important;
  box-shadow: none;
}
.friends-page .form-control::placeholder { color: var(--sq-muted); }
.friends-tabs { border-bottom: 1px solid var(--sq-line); }
.friends-tabs .nav-link {
  color: var(--sq-text-2);
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  padding: 0.85rem 1rem;
  font-weight: 500;
}
.friends-tabs .nav-link:hover {
  color: var(--sq-text-strong);
  background: rgba(var(--sq-ink-rgb), 0.03);
}
.friends-tabs .nav-link.active {
  color: var(--sq-text-strong);
  background: transparent;
  border-bottom: 2px solid var(--sq-indigo);
}
.friends-page .list-group-item { padding: 1rem 1.25rem; }
.friends-page .min-w-0 { min-width: 0; }
.friends-card-clickable { cursor: pointer; }
.friends-card-clickable .stretched-link::after {
  border-radius: 14px;
}
.friend-row-link {
  color: inherit;
  text-decoration: none;
  flex: 1;
  min-width: 0;
  /* Clip any child that overflows. The text column is truncated below. */
  overflow: hidden;
}
.friend-row-link:hover { color: var(--sq-text-strong); }

/* ── FIX bug #4 — Request status overlaps the info ────────────
   Each incoming/outgoing row is:
     <ListGroup.Item d-flex flex-wrap justify-content-between>
       <Link friend-row-link d-flex align-items-center gap-3>
         <div style={avatarStyle(...)}>   ← avatar (inline style)
         <div>                            ← text column
           <div>{email}</div>             ← not truncated
           <div>Sent/Waiting {date}</div> ← not truncated
         </div>
       </Link>
       <Button>Cancel</Button>            ← outgoing
       or
       <div d-flex gap-2>                 ← incoming (Accept + Refuse)
         <Button>Accept</Button>
         <Button>Refuse</Button>
       </div>
     </ListGroup.Item>
   The problem:
     - Text column without min-width:0 → the email does NOT shrink.
     - Email/date without white-space:nowrap+ellipsis → spills sideways.
     - Actions without flex-shrink:0 → when space is tight they
       visually overlap the end of the text.
   Fix:
     - The text column (the one WITHOUT an inline style) gets
       min-width:0 + flex:1 so it shrinks properly.
     - Both inner lines truncate with an ellipsis.
     - The actions cluster (single button or a div with several) gets
       flex-shrink:0 so it never squeezes.
   ─────────────────────────────────────────────────────────────── */
.friend-row-link > div:not([style]) {
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
}
.friend-row-link > div:not([style]) > div {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
.friends-page .list-group-item > .d-flex.gap-2,
.friends-page .list-group-item > .btn {
  flex-shrink: 0;
}
`;

// =============================================================
// HELPERS
// =============================================================
// Builds 1-2 letters from the username (or the email, as a legacy
// fallback). The param used to be called "email" because it
// originally received the address; it now receives the username but
// the logic still works because .split("@")[0] on a username changes
// nothing (usernames have no "@"). Renamed for clarity.
const initials = (nameOrEmail = "") =>
  nameOrEmail
    .split("@")[0]
    .split(/[._-]/)
    .map((s) => s.charAt(0).toUpperCase())
    .join("")
    .slice(0, 2) || "?";

// ── Friend search HARDENING (GDPR + anti-scraping) ────────────
// MIN_SEARCH_CHARS: minimum characters before the search fires.
// With 2 chars you could list large chunks of the user base; with
// 3 chars the space of possible searches grows massively and the
// scraping risk drops.
// MAX_SEARCH_RESULTS: cap on the results we SHOW the user
// (client-side slice). The backend probably returns more; ideally
// it should also be limited in routes.py (LIMIT 20 in the SQL
// query), but that's backend.
const MIN_SEARCH_CHARS = 3;
const MAX_SEARCH_RESULTS = 20;

const avatarStyle = (seed) => ({
  width: 44,
  height: 44,
  borderRadius: "50%",
  background: `linear-gradient(135deg, hsl(${seed % 360},70%,40%), hsl(${(seed * 7) % 360},70%,25%))`,
  color: "var(--sq-text-strong)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontWeight: 700,
  flexShrink: 0,
});

// Batch 7A — Real avatar (profile_picture_url) on the friend cards.
// Same dimensions as avatarStyle so the cards don't jump when some
// friends have a photo and others don't.
const avatarImgStyle = {
  width: 44,
  height: 44,
  borderRadius: "50%",
  objectFit: "cover",
  flexShrink: 0,
};

// Batch 7A — First sentence of the friend's bio (up to the first
// . ! ? or line break). Returns null if there's no bio; the card
// then doesn't render that line.
const firstSentence = (bio) => {
  const text = (bio || "").trim();
  if (!text) return null;
  const match = text.match(/^[^.!?\n]+[.!?]?/);
  return match ? match[0].trim() : null;
};

// Batch 7C — Activity reward: the friend's avatar ring takes the
// colour of their level (sent by /friends as friend.activity_level).
// Same palette as the profile's activity bar: grey / cyan / green.
const RING_COLORS = {
  "Low activity": "var(--sq-muted)",
  "Active":       "var(--sq-info)",
  "Very active":  "var(--sq-success)",
};
const ringStyle = (level) => ({
  border: `3px solid ${RING_COLORS[level] || RING_COLORS["Low activity"]}`,
});

// =============================================================
// MAIN COMPONENT
// =============================================================
export const Friends = () => {
  const { store, dispatch } = useGlobalReducer();
  const [tab, setTab] = useState("friends");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [toast, setToast] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(null);

  const [searchQ, setSearchQ] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  // "Closest people" suggestions + friend count/cap (from the backend).
  const [suggestions, setSuggestions] = useState([]);
  const [sugMeta, setSugMeta] = useState(null); // {friend_count, friend_cap, cap_reached, basis, city}
  const [me, setMe] = useState(getStoredUser());
  const handleUpgraded = (u) => { setMe(u); loadSuggestions(); };

  // ---- initial load ----
  const reload = async () => {
    setLoading(true);
    setError(null);
    try {
      const [friends, incoming, outgoing] = await Promise.all([
        apiFetchFriends(),
        apiFetchRequests("incoming"),
        apiFetchRequests("outgoing"),
      ]);
      dispatch({ type: "set_friends", payload: friends });
      dispatch({ type: "set_incoming_requests", payload: incoming });
      dispatch({ type: "set_outgoing_requests", payload: outgoing });
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
    loadSuggestions();
  };

  // "Closest people" + friend count/cap. Best-effort: a failure here never
  // blocks the page (the friends list still loads).
  const loadSuggestions = async () => {
    try {
      const data = await apiSuggestions();
      setSuggestions(data.suggestions || []);
      setSugMeta({
        friend_count: data.friend_count,
        friend_cap: data.friend_cap,
        cap_reached: data.cap_reached,
        basis: data.basis,
        city: data.city,
      });
    } catch {
      /* non-fatal */
    }
  };

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- debounced search ----
  useEffect(() => {
    // HARDENING: we require MIN_SEARCH_CHARS (=3) before hitting
    // the backend. Drastically reduces the surface for automated
    // scraping (with 2 chars a bot needed 26²+26·10+10² ≈ 1300
    // queries to sweep; with 3 chars it's ~46k queries — much
    // more expensive and detectable by rate limiting).
    if (searchQ.trim().length < MIN_SEARCH_CHARS) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const r = await apiSearchUsers(searchQ.trim());
        // HARDENING: besides the minimum chars, we cut to 20
        // visible results. If the backend returns 200, the
        // user only sees the first 20 + a message asking
        // them to narrow the search.
        const limited = Array.isArray(r) ? r.slice(0, MAX_SEARCH_RESULTS) : [];
        // We keep the real total to show the indicator.
        limited.__total = Array.isArray(r) ? r.length : 0;
        setSearchResults(limited);
      } catch (e) {
        setError(e.message);
      } finally {
        setSearching(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [searchQ]);

  const showToast = (text, variant = "success") => {
    setToast({ text, variant });
    setTimeout(() => setToast(null), 2500);
  };

  // ---- actions ----
  const handleSend = async (target) => {
    setBusy(`send-${target.id}`);
    try {
      const { friendship } = await apiSendRequest({ user_id: target.id });
      dispatch({ type: "add_outgoing_request", payload: friendship });
      showToast(`Request sent to ${target.username}`);
      // Onboarding: the user has just sent a friend request.
      announceTourAction(TOUR_ACTIONS.FRIEND_REQUESTED);
      setSearchResults((rs) =>
        rs.map((r) =>
          r.id === target.id
            ? { ...r, status: "pending", direction: "outgoing", friendship_id: friendship.id }
            : r
        )
      );
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setBusy(null);
    }
  };

  // Add a friend straight from the suggestions list. On the friend-cap 403
  // the backend's message ("…Upgrade to premium…") is shown via the toast.
  const handleSendSuggestion = async (target) => {
    setBusy(`sug-${target.id}`);
    try {
      const { friendship } = await apiSendRequest({ user_id: target.id });
      dispatch({ type: "add_outgoing_request", payload: friendship });
      showToast(`Request sent to ${target.username}`);
      setSuggestions((s) => s.filter((u) => u.id !== target.id));
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setBusy(null);
    }
  };

  const handleAccept = async (req) => {
    setBusy(`acc-${req.id}`);
    try {
      const { friendship } = await apiAcceptRequest(req.id);
      dispatch({ type: "remove_incoming_request", payload: req.id });
      dispatch({ type: "add_friend", payload: friendship });
      showToast(`You are now friends with ${req.friend.username}`);
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setBusy(null);
    }
  };

  const handleRefuse = async (req) => {
    setBusy(`ref-${req.id}`);
    try {
      await apiRefuseRequest(req.id);
      dispatch({ type: "remove_incoming_request", payload: req.id });
      showToast(`Request from ${req.friend.username} refused`);
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setBusy(null);
    }
  };

  const handleCancel = async (req) => {
    setBusy(`can-${req.id}`);
    try {
      await apiCancelRequest(req.id);
      dispatch({ type: "remove_outgoing_request", payload: req.id });
      showToast(`Request to ${req.friend.username} cancelled`);
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setBusy(null);
    }
  };

  const handleUnfriend = async () => {
    if (!confirmRemove) return;
    const target = confirmRemove;
    setBusy(`del-${target.friend.id}`);
    try {
      await apiUnfriend(target.friend.id);
      dispatch({ type: "remove_friend", payload: target.friend.id });
      showToast(`${target.friend.username} removed from friends`);
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setBusy(null);
      setConfirmRemove(null);
    }
  };

  // ---- derived ----
  const incomingCount = store.incomingRequests?.length || 0;
  const friendsCount = store.friends?.length || 0;
  const outgoingCount = store.outgoingRequests?.length || 0;

  const filteredFriends = useMemo(() => {
    if (!searchQ || tab !== "friends") return store.friends || [];
    const q = searchQ.toLowerCase();
    return (store.friends || []).filter((f) =>
      f.friend?.username?.toLowerCase().includes(q)
    );
  }, [store.friends, searchQ, tab]);

  // ----------------------------------------------------------------------
  return (
    <div className="friends-page">
      <style>{FRIENDS_CSS}</style>

      <Container className="py-5">
        {/* HEADER */}
        <div className="d-flex align-items-center justify-content-between flex-wrap gap-3 mb-4">
          <div>
            <h1 className="text-light mb-1 d-flex align-items-center gap-2">
              <FiUsers /> Friends
            </h1>
            <p className="text-secondary mb-0">
              Manage your connections, requests and find new people.
            </p>
          </div>
          <Button variant="outline-light" onClick={reload} disabled={loading}>
            {loading ? <Spinner size="sm" animation="border" /> : "Refresh"}
          </Button>
        </div>

        {/* FRIEND COUNT / CAP */}
        {sugMeta && (
          <Card className="friends-card mb-4">
            <Card.Body className="d-flex align-items-center justify-content-between flex-wrap gap-3">
              <div>
                <div className="text-light fw-semibold d-flex align-items-center gap-2">
                  <FiUsers /> {sugMeta.friend_count} / {sugMeta.friend_cap} friends
                </div>
                <div className="small text-secondary">
                  {sugMeta.cap_reached
                    ? "You've reached your friend limit."
                    : `${Math.max(0, sugMeta.friend_cap - sugMeta.friend_count)} slots left.`}
                </div>
              </div>
              {sugMeta.cap_reached && me?.account_type === "person" && !me?.is_premium && (
                <UpgradePro user={me} onUpgraded={handleUpgraded} />
              )}
            </Card.Body>
          </Card>
        )}

        {/* TOAST */}
        {toast && (
          <Alert variant={toast.variant} className="shadow-sm">
            {toast.text}
          </Alert>
        )}

        {error && (
          <Alert variant="danger" onClose={() => setError(null)} dismissible>
            {error}
          </Alert>
        )}

        {/* SEARCH BAR */}
        <Card className="friends-card mb-4">
          <Card.Body>
            <InputGroup>
              <InputGroup.Text className="bg-dark border-secondary text-light">
                <FiSearch />
              </InputGroup.Text>
              <Form.Control
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={`Search people by username (min. ${MIN_SEARCH_CHARS} chars)...`}
                className="bg-dark border-secondary text-light"
                aria-label="Search people by username"
              />
              {searchQ && (
                <Button variant="outline-secondary" onClick={() => setSearchQ("")}>
                  Clear
                </Button>
              )}
            </InputGroup>

            {/* Tip if the user is between 1 and MIN_SEARCH_CHARS-1 chars */}
            {searchQ.trim().length > 0 && searchQ.trim().length < MIN_SEARCH_CHARS && (
              <div className="mt-2 small text-secondary">
                Type at least {MIN_SEARCH_CHARS} characters to search.
              </div>
            )}

            {/* search results — visible on every tab */}
            {searchQ.trim().length >= MIN_SEARCH_CHARS && (
              <div className="mt-3">
                <div className="small text-uppercase text-secondary mb-2 fw-semibold">
                  People found
                </div>
                {searching ? (
                  <div className="text-secondary small d-flex align-items-center gap-2">
                    <Spinner animation="border" size="sm" /> Searching...
                  </div>
                ) : searchResults.length === 0 ? (
                  <div className="text-secondary small">No matches.</div>
                ) : (
                  <ListGroup variant="flush">
                    {searchResults.map((u) => (
                      <ListGroup.Item
                        key={u.id}
                        className="bg-transparent text-light border-secondary d-flex justify-content-between align-items-center"
                      >
                        <div className="d-flex align-items-center gap-3">
                          <div style={avatarStyle(u.id)}>{initials(u.username)}</div>
                          <div>
                            <div className="fw-semibold">{u.username}</div>
                            <div className="small text-secondary">
                              {u.status === "none" && "Not connected"}
                              {u.status === "pending" &&
                                (u.direction === "outgoing"
                                  ? "Request sent"
                                  : "Wants to be your friend")}
                              {u.status === "accepted" && "Already friends"}
                              {u.status === "refused" && "Previously refused"}
                            </div>
                          </div>
                        </div>
                        <div>
                          {u.status === "none" || u.status === "refused" ? (
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={busy === `send-${u.id}`}
                              onClick={() => handleSend(u)}
                            >
                              <FiUserPlus className="me-1" /> Add
                            </Button>
                          ) : u.status === "pending" && u.direction === "outgoing" ? (
                            <Badge bg="warning" text="dark">
                              <FiClock className="me-1" /> Pending
                            </Badge>
                          ) : u.status === "pending" && u.direction === "incoming" ? (
                            <Badge bg="info">Awaiting your reply</Badge>
                          ) : (
                            <Badge bg="success">Friends</Badge>
                          )}
                        </div>
                      </ListGroup.Item>
                    ))}
                  </ListGroup>
                )}

                {/* "X of Y" indicator when the backend returns more
                    than we show. Nudges the user to narrow the query
                    instead of infinite-scrolling a partial list. */}
                {!searching &&
                  searchResults.__total > searchResults.length && (
                  <div className="mt-2 small text-secondary fst-italic">
                    Showing first {searchResults.length} of {searchResults.__total} matches —
                    type more characters to narrow down.
                  </div>
                )}
              </div>
            )}
          </Card.Body>
        </Card>

        {/* SUGGESTIONS — "closest people" (same city). Hidden while the cap
            is reached or when there's nothing to suggest. */}
        {!sugMeta?.cap_reached && suggestions.length > 0 && (
          <Card className="friends-card mb-4">
            <Card.Body>
              <div className="small text-uppercase text-secondary mb-2 fw-semibold d-flex align-items-center gap-2">
                <FiUsers /> People near you
                {sugMeta?.basis === "city" && sugMeta?.city && (
                  <span className="text-secondary text-lowercase">· {sugMeta.city}</span>
                )}
              </div>
              <ListGroup variant="flush">
                {suggestions.map((u) => (
                  <ListGroup.Item
                    key={u.id}
                    className="bg-transparent text-light border-secondary d-flex justify-content-between align-items-center"
                  >
                    <Link
                      to={`/friends/${u.id}`}
                      className="d-flex align-items-center gap-3 text-decoration-none text-light"
                    >
                      <div style={avatarStyle(u.id)}>{initials(u.username)}</div>
                      <div>
                        <div className="fw-semibold d-flex align-items-center gap-2">
                          {u.username}
                          {u.is_premium && (
                            <Badge bg="warning" text="dark">
                              <FiStar style={{ verticalAlign: "-2px" }} /> Premium
                            </Badge>
                          )}
                        </div>
                        {(u.premium_coins || 0) > 0 && (
                          <div className="small" style={{ color: "var(--sq-gold)" }}>
                            <FiStar style={{ verticalAlign: "-2px", color: "var(--sq-gold)" }} /> {u.premium_coins}
                          </div>
                        )}
                      </div>
                    </Link>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => handleSendSuggestion(u)}
                      disabled={busy === `sug-${u.id}`}
                    >
                      {busy === `sug-${u.id}`
                        ? <Spinner size="sm" animation="border" />
                        : <><FiUserPlus className="me-1" /> Add</>}
                    </Button>
                  </ListGroup.Item>
                ))}
              </ListGroup>
            </Card.Body>
          </Card>
        )}

        {/* TABS */}
        <Tabs
          activeKey={tab}
          onSelect={(k) => setTab(k)}
          className="friends-tabs mb-3"
          fill
        >
          <Tab
            eventKey="friends"
            title={
              <span>
                <FiUsers className="me-1" /> Friends{" "}
                <Badge bg="secondary">{friendsCount}</Badge>
              </span>
            }
          >
            {loading ? (
              <LoadingBlock />
            ) : filteredFriends.length === 0 ? (
              <EmptyState
                icon={<FiUsers size={42} />}
                title="No friends yet"
                hint="Search for a user above to send your first request."
              />
            ) : (
              <Row className="g-3 mt-1">
                {filteredFriends.map((f) => {
                  // Batch 7A — first sentence of the friend's description
                  // (the backend now includes bio in /friends).
                  const bioLine = firstSentence(f.friend?.bio);
                  return (
                  <Col md={6} lg={4} key={f.id}>
                    <Card className="friends-card friends-card-clickable h-100">
                      <Card.Body className="d-flex align-items-center gap-3 position-relative">
                        {/* Full-card link (sits behind the Remove button) */}
                        <Link
                          to={`/friends/${f.friend.id}`}
                          className="stretched-link"
                          aria-label={`Open ${f.friend.username}'s profile`}
                        />
                        {/* Real avatar if the friend uploaded a photo; if
                            not, initials on a gradient as before.
                            Batch 7C: the ring takes the colour of the
                            friend's activity level (visible reward). */}
                        {f.friend.profile_picture_url ? (
                          <img
                            src={f.friend.profile_picture_url}
                            alt=""
                            style={{ ...avatarImgStyle, ...ringStyle(f.friend.activity_level) }}
                            onError={(e) => { e.currentTarget.style.display = "none"; }}
                          />
                        ) : (
                          <div style={{ ...avatarStyle(f.friend.id), ...ringStyle(f.friend.activity_level) }}>
                            {initials(f.friend.username)}
                          </div>
                        )}
                        <div className="flex-grow-1 min-w-0">
                          <div className="text-light fw-semibold text-truncate">
                            {f.friend.username}
                          </div>
                          {bioLine && (
                            <div className="small text-secondary fst-italic text-truncate">
                              {bioLine}
                            </div>
                          )}
                          <div className="small text-secondary">
                            Friends since{" "}
                            {new Date(f.updated_at).toLocaleDateString()}
                          </div>
                        </div>
                        <Button
                          variant="outline-danger"
                          size="sm"
                          disabled={busy === `del-${f.friend.id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setConfirmRemove(f);
                          }}
                          title="Remove friend"
                          className="position-relative"
                          style={{ zIndex: 2 }}
                        >
                          <FiTrash2 />
                        </Button>
                      </Card.Body>
                    </Card>
                  </Col>
                  );
                })}
              </Row>
            )}
          </Tab>

          <Tab
            eventKey="incoming"
            title={
              <span>
                <FiInbox className="me-1" /> Incoming{" "}
                <Badge bg={incomingCount ? "danger" : "secondary"}>
                  {incomingCount}
                </Badge>
              </span>
            }
          >
            {loading ? (
              <LoadingBlock />
            ) : incomingCount === 0 ? (
              <EmptyState
                icon={<FiInbox size={42} />}
                title="No incoming requests"
                hint="When someone sends you a request, it will appear here."
              />
            ) : (
              <ListGroup className="mt-2">
                {store.incomingRequests.map((req) => (
                  <ListGroup.Item
                    key={req.id}
                    className="bg-transparent border-secondary text-light d-flex justify-content-between align-items-center flex-wrap gap-2"
                  >
                    <Link to={`/friends/${req.friend.id}`} className="friend-row-link d-flex align-items-center gap-3">
                      <div style={avatarStyle(req.friend.id)}>
                        {initials(req.friend.username)}
                      </div>
                      <div>
                        <div className="fw-semibold">{req.friend.username}</div>
                        <div className="small text-secondary">
                          Sent {new Date(req.created_at).toLocaleString()}
                        </div>
                      </div>
                    </Link>
                    <div className="d-flex gap-2">
                      <Button
                        variant="success"
                        size="sm"
                        disabled={busy === `acc-${req.id}`}
                        onClick={() => handleAccept(req)}
                      >
                        <FiUserCheck className="me-1" /> Accept
                      </Button>
                      <Button
                        variant="outline-danger"
                        size="sm"
                        disabled={busy === `ref-${req.id}`}
                        onClick={() => handleRefuse(req)}
                      >
                        <FiUserX className="me-1" /> Refuse
                      </Button>
                    </div>
                  </ListGroup.Item>
                ))}
              </ListGroup>
            )}
          </Tab>

          <Tab
            eventKey="outgoing"
            title={
              <span>
                <FiSend className="me-1" /> Sent{" "}
                <Badge bg="secondary">{outgoingCount}</Badge>
              </span>
            }
          >
            {loading ? (
              <LoadingBlock />
            ) : outgoingCount === 0 ? (
              <EmptyState
                icon={<FiSend size={42} />}
                title="No pending sent requests"
                hint="Use the search bar above to find someone to add."
              />
            ) : (
              <ListGroup className="mt-2">
                {store.outgoingRequests.map((req) => (
                  <ListGroup.Item
                    key={req.id}
                    className="bg-transparent border-secondary text-light d-flex justify-content-between align-items-center flex-wrap gap-2"
                  >
                    <Link to={`/friends/${req.friend.id}`} className="friend-row-link d-flex align-items-center gap-3">
                      <div style={avatarStyle(req.friend.id)}>
                        {initials(req.friend.username)}
                      </div>
                      <div>
                        <div className="fw-semibold">{req.friend.username}</div>
                        <div className="small text-secondary">
                          <FiClock className="me-1" />
                          Waiting since{" "}
                          {new Date(req.created_at).toLocaleString()}
                        </div>
                      </div>
                    </Link>
                    <Button
                      variant="outline-warning"
                      size="sm"
                      disabled={busy === `can-${req.id}`}
                      onClick={() => handleCancel(req)}
                    >
                      Cancel request
                    </Button>
                  </ListGroup.Item>
                ))}
              </ListGroup>
            )}
          </Tab>
        </Tabs>
      </Container>

      {/* CONFIRM UNFRIEND */}
      <Modal
        show={!!confirmRemove}
        onHide={() => setConfirmRemove(null)}
        centered
        contentClassName="bg-dark text-light border border-secondary"
      >
        <Modal.Header closeButton closeVariant="white">
          <Modal.Title>Remove friend?</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          Are you sure you want to remove{" "}
          <strong>{confirmRemove?.friend?.username}</strong> from your friends? This
          cannot be undone &mdash; you will need to send a new request to
          reconnect.
        </Modal.Body>
        <Modal.Footer className="border-secondary">
          <Button variant="outline-light" onClick={() => setConfirmRemove(null)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={handleUnfriend}>
            <FiTrash2 className="me-1" /> Remove
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
};

// =============================================================
// SMALL PRESENTATIONAL COMPONENTS
// =============================================================
const LoadingBlock = () => (
  <div className="text-center py-5 text-secondary">
    <Spinner animation="border" />
    <div className="mt-2">Loading...</div>
  </div>
);

const EmptyState = ({ icon, title, hint }) => (
  <div className="text-center py-5 text-secondary">
    <div className="mb-2">{icon}</div>
    <h5 className="text-light">{title}</h5>
    <div className="small">{hint}</div>
  </div>
);

export default Friends;
