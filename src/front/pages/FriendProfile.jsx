import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  Container,
  Button,
  Badge,
  Spinner,
  Alert,
  Modal,
  Dropdown,
} from "react-bootstrap";
import {
  FiArrowLeft,
  FiUserPlus,
  FiUserCheck,
  FiUserX,
  FiTrash2,
  FiClock,
  FiMessageSquare,
  FiStar,
  FiPlus,
  FiMoreHorizontal,
} from "react-icons/fi";

// =============================================================
// INLINE API HELPERS
// =============================================================
import { api } from "../services/api";
import { EventModal } from "../components/EventModal";
import {
  ProfileStyles, ExpRing, ActivityChip, InlineStats, LastEventCard, InviteSheet,
} from "../components/ProfileParts";



const apiGetUserProfile = (userId) =>
  api.get(`/profile/${userId}`);

const apiSendRequest = (payload) =>
  api.post(`/friends/requests`, payload);

const apiAcceptRequest = (id) =>
  api.put(`/friends/requests/${id}/accept`);

const apiRefuseRequest = (id) =>
  api.put(`/friends/requests/${id}/refuse`);

const apiCancelRequest = (id) =>
  api.del(`/friends/requests/${id}`);

const apiUnfriend = (userId) =>
  api.del(`/friends/${userId}`);

// Create a DM with this user, or return the existing one. The backend
// (/chat/dm) is idempotent: it returns the existing room if there is one,
// or creates a new room otherwise. Either way we get back room.id.
const apiCreateOrGetDm = (userId) =>
  api.post(`/chat/dm`, { user_id: userId });

// =============================================================
// INLINE STYLES (reuses Friends page palette)
// =============================================================
const PROFILE_CSS = `
.friend-profile-page {
  min-height: 100vh;
  background:
    radial-gradient(1200px 600px at 10% -10%, rgba(var(--sq-indigo-rgb), 0.15), transparent 60%),
    radial-gradient(900px 500px at 100% 10%, rgba(var(--sq-pink-rgb), 0.10), transparent 60%),
    var(--sq-bg);
  color: var(--sq-text);
  padding-top: 80px;
}
.fp-dots { color: var(--sq-text-2) !important; padding: 2px 6px !important; text-decoration: none; }
.fp-dots::after { display: none; }
.fp-together { font-size: 0.92rem; margin-top: 8px; }
.fp-together b { font-size: 1.15rem; color: var(--sq-text-strong); }
.fp-together span { color: var(--sq-text-2); }
`;

// =============================================================
// HELPERS
// =============================================================
const initials = (user) => {
  if (!user) return "?";
  const f = (user.first_name || "").trim().charAt(0);
  const l = (user.last_name || "").trim().charAt(0);
  if (f || l) return `${f}${l}`.toUpperCase();
  return (user.username || "?").charAt(0).toUpperCase();
};

const fullName = (user) => {
  if (!user) return "";
  const n = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
  return n || user.username || "(no name)";
};

// =============================================================
// MAIN
// =============================================================
export const FriendProfile = () => {
  const { userId } = useParams();
  const navigate = useNavigate();

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  // Profile D — the "Invite <friend> to…" list and the New plan modal.
  const [showInvite, setShowInvite] = useState(false);
  const [newPlanOpen, setNewPlanOpen] = useState(false);

  const reload = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiGetUserProfile(userId);
      setProfile(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setShowInvite(false);
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const showToast = (text, variant = "success") => {
    setToast({ text, variant });
    setTimeout(() => setToast(null), 2200);
  };

  // ---- actions ----
  const handleAdd = async () => {
    setBusy(true);
    try {
      await apiSendRequest({ user_id: profile.id });
      showToast("Friend request sent");
      await reload();
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setBusy(false);
    }
  };

  const handleAccept = async () => {
    setBusy(true);
    try {
      await apiAcceptRequest(profile.friendship_id);
      showToast("Friend request accepted");
      await reload();
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setBusy(false);
    }
  };

  const handleRefuse = async () => {
    setBusy(true);
    try {
      await apiRefuseRequest(profile.friendship_id);
      showToast("Friend request refused");
      await reload();
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    try {
      await apiCancelRequest(profile.friendship_id);
      showToast("Friend request cancelled");
      await reload();
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setBusy(false);
    }
  };

  const handleUnfriend = async () => {
    setBusy(true);
    try {
      await apiUnfriend(profile.id);
      showToast("Friend removed");
      setConfirmRemove(false);
      await reload();
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setBusy(false);
    }
  };

  // Open the DM with this friend — creates it if it doesn't exist yet,
  // then jumps to the full chat page for that room.
  const handleMessage = async () => {
    if (!profile) return;
    setBusy(true);
    try {
      const data = await apiCreateOrGetDm(profile.id);
      const roomId = data?.room?.id;
      if (roomId) {
        navigate(`/messages/${roomId}`);
      } else {
        navigate("/messages");
      }
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setBusy(false);
    }
  };

  // =====================================================
  // RENDER
  // =====================================================
  const renderActionButton = () => {
    if (!profile) return null;
    const status = profile.friendship_status;
    const dir = profile.friendship_direction;

    if (status === "self") return null;

    // Friends get Invite + Message (and Remove in the ⋯ menu) instead.
    if (status === "accepted") return null;

    if (status === "pending" && dir === "outgoing") {
      return (
        <Button variant="outline-warning" disabled={busy} onClick={handleCancel}>
          <FiClock className="me-1" /> Cancel request
        </Button>
      );
    }

    if (status === "pending" && dir === "incoming") {
      return (
        <div className="d-flex gap-2">
          <Button variant="success" disabled={busy} onClick={handleAccept}>
            <FiUserCheck className="me-1" /> Accept
          </Button>
          <Button variant="outline-danger" disabled={busy} onClick={handleRefuse}>
            <FiUserX className="me-1" /> Refuse
          </Button>
        </div>
      );
    }

    // none or refused
    return (
      <Button variant="primary" disabled={busy} onClick={handleAdd}>
        <FiUserPlus className="me-1" /> Add friend
      </Button>
    );
  };

  const stats = profile?.stats;
  const isFriend = profile?.friendship_status === "accepted";
  const name = profile ? fullName(profile) : "";
  const handle = profile
    ? [profile.username && name !== profile.username ? `@${profile.username}` : null, profile.city]
        .filter(Boolean).join(" · ")
    : "";
  const shortName = profile?.first_name || profile?.username || "them";

  return (
    <div className="friend-profile-page">
      <style>{PROFILE_CSS}</style>
      <ProfileStyles />

      <Container className="py-5">
        <div className="pd-wrap">
          {/* TOP BAR — back, and for friends a ⋯ menu holding Remove friend */}
          <div className="d-flex align-items-center justify-content-between mb-3">
            <Button variant="outline-light" size="sm" onClick={() => navigate(-1)}>
              <FiArrowLeft className="me-1" /> Back
            </Button>
            {isFriend && (
              <Dropdown align="end">
                <Dropdown.Toggle variant="link" className="fp-dots" aria-label="More options">
                  <FiMoreHorizontal size={22} />
                </Dropdown.Toggle>
                <Dropdown.Menu variant="dark">
                  <Dropdown.Item className="text-danger" onClick={() => setConfirmRemove(true)}>
                    <FiTrash2 className="me-2" /> Remove friend
                  </Dropdown.Item>
                </Dropdown.Menu>
              </Dropdown>
            )}
          </div>

          {toast && <Alert variant={toast.variant}>{toast.text}</Alert>}
          {error && (
            <Alert variant="danger" onClose={() => setError(null)} dismissible>
              {error}
            </Alert>
          )}

          {loading && (
            <div className="text-center py-5 text-secondary">
              <Spinner animation="border" />
            </div>
          )}

          {!loading && profile && (
            <>
              {/* HERO — the same pieces as "My profile" (ProfileParts) */}
              <ExpRing
                pictureUrl={profile.profile_picture_url}
                fallback={initials(profile)}
                exp={profile.exp}
              />
              <div className="pd-name">{name}</div>
              {handle && <div className="pd-handle">{handle}</div>}
              <div className="pd-chips">
                <ActivityChip level={stats?.activity_level} />
                {profile.is_pro && <span className="pd-chip pd-pro"><FiStar /> Pro</span>}
                {profile.is_premium && <span className="pd-chip pd-pro"><FiStar /> Premium</span>}
                {(profile.premium_coins || 0) > 0 && (
                  <span className="pd-chip pd-pro" title="Premium coins">
                    <FiStar /> {profile.premium_coins}
                  </span>
                )}
              </div>
              {profile.bio && <p className="pd-bio">{profile.bio}</p>}
              {/* RGPD: never another user's email or phone on their page. */}

              <InlineStats stats={stats} />

              {/* ACTIONS — friends: Invite + Message. Others: the request flow. */}
              {isFriend ? (
                <>
                  <div className="pd-actions">
                    <Button
                      className="pd-btn-grad"
                      disabled={busy}
                      onClick={() => setShowInvite((v) => !v)}
                      aria-expanded={showInvite}
                    >
                      <FiPlus className="me-1" /> Invite
                    </Button>
                    <Button variant="outline-light" disabled={busy} onClick={handleMessage}>
                      <FiMessageSquare className="me-1" /> Message
                    </Button>
                  </div>
                  {showInvite && (
                    <InviteSheet
                      friendId={profile.id}
                      friendName={shortName}
                      onNewPlan={() => { setShowInvite(false); setNewPlanOpen(true); }}
                    />
                  )}

                  <div className="pd-card">
                    <div className="pd-card-head">
                      <span className="pd-label">You &amp; {shortName}</span>
                      <span className="pd-chip pd-fr"><FiUserCheck /> Friends</span>
                    </div>
                    <div className="fp-together">
                      <b>{profile.exp_with_you ?? 0}</b> <span>EXP together</span>
                    </div>
                    <LastEventCard
                      bare
                      label="Last event together"
                      event={profile.last_event_together}
                      emptyText={`No events together yet. Invite ${shortName} to one.`}
                    />
                  </div>
                </>
              ) : profile.friendship_status !== "self" && (
                <div className="d-flex align-items-center justify-content-center gap-2 flex-wrap mt-3">
                  {profile.friendship_status === "pending" && (
                    <Badge bg="warning" text="dark">
                      {profile.friendship_direction === "outgoing"
                        ? "Request sent"
                        : "Awaiting your reply"}
                    </Badge>
                  )}
                  {profile.friendship_status === "refused" && (
                    <Badge bg="secondary">Previously refused</Badge>
                  )}
                  {renderActionButton()}
                </div>
              )}
            </>
          )}
        </div>
      </Container>

      {/* NEW PLAN WITH THIS FRIEND — Create Event with them already picked */}
      <EventModal
        show={newPlanOpen}
        onHide={() => setNewPlanOpen(false)}
        eventId={null}
        prefillCoords={null}
        prefillInviteIds={profile ? [profile.id] : null}
        currentUser={JSON.parse(localStorage.getItem("user") || "null")}
        onSaved={() => {
          setNewPlanOpen(false);
          showToast(`Plan created. ${shortName} is invited.`);
        }}
      />

      {/* CONFIRM UNFRIEND */}
      <Modal
        show={confirmRemove}
        onHide={() => setConfirmRemove(false)}
        centered
        contentClassName="bg-dark text-light border border-secondary"
      >
        <Modal.Header closeButton closeVariant="white">
          <Modal.Title>Remove friend?</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          Remove <strong>{fullName(profile)}</strong> from your friends? You will
          need to send a new request to reconnect.
        </Modal.Body>
        <Modal.Footer className="border-secondary">
          <Button variant="outline-light" onClick={() => setConfirmRemove(false)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={handleUnfriend} disabled={busy}>
            <FiTrash2 className="me-1" /> Remove
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
};

export default FriendProfile;
