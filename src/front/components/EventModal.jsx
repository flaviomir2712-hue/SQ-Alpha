import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Modal,
  Button,
  Form,
  Tab,
  Tabs,
  Spinner,
  Alert,
  ListGroup,
  Badge,
  InputGroup,
} from "react-bootstrap";
import {
  FiCalendar,
  FiClock,
  FiMapPin,
  FiImage,
  FiSend,
  FiUsers,
  FiTrash2,
  FiMessageSquare,
  FiEdit2,
  FiSave,
  FiMic,
  FiSquare,
  FiCheck,
  FiX,
  FiCheckCircle,
  FiHelpCircle,
  FiXCircle,
  FiLogOut,
  FiUserCheck,
  FiGlobe,
  FiLock,
  FiMaximize2,
  FiTag,
  FiBriefcase,
  FiSearch,
  FiChevronDown,
  FiChevronUp,
} from "react-icons/fi";

// Tanda 7H — tiempo real para el chat de la pestaña (ping chat:message).
// Tanda 7T — + typing indicator (sendTypingPing, con throttle interno).
import { getSocket, sendTypingPing } from "../services/socket";
import { UpgradePro } from "./UpgradePro";
import { setSession } from "../services/auth";
// Onboarding interactivo — señal "creó/editó un evento" para que el tour avance.
import { announceTourAction, TOUR_ACTIONS } from "../services/tour";

// =============================================================
// INLINE API
// =============================================================
import { api } from "../services/api";

// Same window the backend enforces (15 min). Keeping it identical
// avoids showing an Edit button that would 409 server-side.
const CHAT_EDIT_WINDOW_MS = 15 * 60 * 1000;



const apiGetEvent       = async (id) => await api.get(`/events/${id}`);
const apiCreateEvent    = (body) => api.post(`/events`, body);
const apiUpdateEvent    = (id, body) => api.put(`/events/${id}`, body);
const apiDeleteEvent    = (id) => api.del(`/events/${id}`);
// Phase 5b — role gating + deletion approval.
const apiManageScope     = () => api.get(`/manage/scope`);
const apiApproveDeletion = (id) => api.post(`/events/${id}/deletion/approve`);
const apiCancelDeletion  = (id) => api.post(`/events/${id}/deletion/cancel`);

// Multi-invite (back-compat: array of user ids in one call)
const apiInviteBatch    = (id, userIds) =>
  api.post(`/events/${id}/invite`, { user_ids: userIds });

const apiRemoveMember   = (id, userId) => api.del(`/events/${id}/participants/${userId}`);

// Unified response (going / maybe / not_going) — works for both invitees
// (joins them or declines) and participants (just updates rsvp).
const apiRespond        = (id, response) =>
  api.put(`/events/${id}/respond`, { response });

// Leave event (non-creator participants)
const apiLeaveEvent     = (id) =>
  api.del(`/events/${id}/leave`);

// Invite suggestions (a participant proposes; the creator approves)
const apiSuggestInvite      = (id, userIds) =>
  api.post(`/events/${id}/suggest-invite`, { user_ids: userIds });
const apiListSuggestions    = (id) =>
  api.get(`/events/${id}/suggestions`);
const apiApproveSuggestion  = (id, sid) =>
  api.put(`/events/${id}/suggestions/${sid}/approve`);
const apiRefuseSuggestion   = (id, sid) =>
  api.put(`/events/${id}/suggestions/${sid}/refuse`);
const apiApproveAllSuggestions = (id) =>
  api.put(`/events/${id}/suggestions/approve-all`);
const apiRefuseAllSuggestions  = (id) =>
  api.put(`/events/${id}/suggestions/refuse-all`);

// Chat — legacy event-scoped endpoints (text + media supported server-side)
const apiGetMessages    = (roomId) => api.get(`/chat/rooms/${roomId}/messages`);
const apiPostMessage    = (roomId, body) => api.post(`/chat/rooms/${roomId}/messages`, body);

// Chat — room-scoped endpoints (needed for edit + mark-read)
const apiEditMessage    = (roomId, msgId, text) =>
  api.put(`/chat/rooms/${roomId}/messages/${msgId}`, { text });
const apiMarkRoomRead   = (roomId) =>
  api.put(`/chat/rooms/${roomId}/read`);

const apiListFriends    = () => api.get(`/friends`);

// =============================================================
// HELPERS
// =============================================================
// Tanda 7B — Un evento es "pasado" cuando su fecha+hora quedó atrás.
// Mismo formato string que guarda el backend ("YYYY-MM-DD", "HH:MM").
// El backend es la fuente de verdad (DELETE devuelve 409 igualmente);
// esto solo evita ofrecer un botón que va a fallar.
const eventIsPast = (date, time) => {
  if (!date) return false;
  const dt = new Date(`${date}T${(time || "00:00").slice(0, 5)}`);
  if (Number.isNaN(dt.getTime())) return false;
  return dt < new Date();
};

// =============================================================
// INLINE STYLES (dark mode, consistent with Friends / Profile)
// =============================================================
const EVENT_CSS = `
.event-modal .modal-content {
  background: var(--sq-surface);
  color: var(--sq-text);
  border: 1px solid var(--sq-line);
  border-radius: 14px;
}
.event-modal .modal-header,
.event-modal .modal-footer { border-color: var(--sq-line); }
.event-modal .form-control,
.event-modal .form-select,
.event-modal .form-control:focus {
  background-color: var(--sq-bg-2) !important;
  color: var(--sq-text) !important;
  border-color: var(--sq-line) !important;
  box-shadow: none;
}
.event-modal .form-control::placeholder { color: var(--sq-muted); }
.event-modal .form-label {
  color: var(--sq-text-2);
  font-size: 0.78rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.event-modal .nav-tabs { border-bottom: 1px solid var(--sq-line); }
.event-modal .nav-tabs .nav-link {
  color: var(--sq-text-2);
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
}
.event-modal .nav-tabs .nav-link.active {
  color: var(--sq-text-strong);
  background: transparent;
  border-bottom: 2px solid var(--sq-indigo);
}

/* Tab content min-height — keeps the modal the same height no matter
   which tab is active. The Details tab is the tallest, so we pin every
   tab pane to that floor and let the modal stop "jumping" between
   Details / Participants / Suggestions / Chat. */
.event-modal .tab-content {
  min-height: 520px;
}

.sq-pro-lock {
  display: flex; align-items: center; justify-content: space-between;
  gap: 0.75rem; flex-wrap: wrap;
  background: var(--sq-bg-2); border: 1px dashed var(--sq-gold-tint); border-radius: 10px;
  padding: 0.6rem 0.75rem;
}
.sq-pro-lock-text { color: var(--sq-gold); font-size: 0.85rem; }
.sq-price-readonly {
  display: inline-block; font-weight: 700; color: var(--sq-text);
  background: var(--sq-surface); border: 1px solid var(--sq-line); border-radius: 8px;
  padding: 0.35rem 0.7rem;
}

/* Chat box */
.chat-box {
  background: var(--sq-bg-2);
  border: 1px solid var(--sq-line);
  border-radius: 12px;
  height: 280px;
  overflow-y: auto;
  padding: 0.75rem;
}
.chat-msg { margin-bottom: 0.6rem; position: relative; }
.chat-msg .bubble {
  display: inline-block; padding: 0.4rem 0.7rem;
  border-radius: 10px; max-width: 80%;
  background: var(--sq-surface-2); color: var(--sq-text);
  text-align: left;
}
.chat-msg.mine { text-align: right; }
.chat-msg.mine .bubble {
  background: linear-gradient(135deg, var(--sq-grad-b), var(--sq-indigo-strong)); color: var(--sq-on-accent);
}
.chat-msg .meta { font-size: 0.72rem; color: var(--sq-muted); }
.chat-msg .meta-edited {
  font-size: 0.68rem; color: var(--sq-muted); font-style: italic;
  margin-left: 0.3rem;
}
.chat-msg .chat-img {
  display: block; max-width: 220px; max-height: 220px;
  border-radius: 8px; object-fit: cover;
}
.chat-msg .chat-audio { display: block; max-width: 240px; }

/* Edit-in-place */
.chat-edit-btn {
  background: transparent !important; border: none !important;
  color: var(--sq-text-2) !important;
  font-size: 0.7rem !important;
  padding: 0 0.25rem !important;
  margin-left: 0.25rem;
  vertical-align: middle;
}
.chat-edit-btn:hover { color: var(--sq-text-strong) !important; }
.chat-edit-form {
  display: inline-flex; gap: 0.3rem; align-items: center;
  max-width: 90%;
}
.chat-edit-input {
  background: var(--sq-bg-2) !important; color: var(--sq-text) !important;
  border: 1px solid var(--sq-indigo) !important;
  font-size: 0.85rem !important;
  padding: 0.3rem 0.5rem !important;
  min-width: 180px;
}
.chat-edit-input:focus {
  box-shadow: 0 0 0 0.15rem rgba(var(--sq-indigo-rgb), 0.25) !important;
}
.chat-edit-save {
  background: var(--sq-indigo-strong) !important; border: none !important; color: var(--sq-on-accent) !important;
  font-size: 0.78rem !important; padding: 0.25rem 0.45rem !important;
}
.chat-edit-cancel {
  background: var(--sq-surface-2) !important; border: 1px solid var(--sq-line) !important; color: var(--sq-text-2) !important;
  font-size: 0.78rem !important; padding: 0.25rem 0.45rem !important;
}

/* Media buttons */
.chat-media-btn {
  background: var(--sq-surface-2) !important; color: var(--sq-text-2) !important;
  border: 1px solid var(--sq-line) !important;
}
.chat-media-btn:hover { background: var(--sq-surface-2) !important; color: var(--sq-text-strong) !important; }
.chat-media-btn.recording {
  background: var(--sq-danger-strong) !important; color: var(--sq-on-accent) !important;
  border-color: var(--sq-danger) !important;
  animation: sq-pulse 1s ease-in-out infinite;
}
@keyframes sq-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(var(--sq-danger-rgb), 0.6); }
  50%      { box-shadow: 0 0 0 6px rgba(var(--sq-danger-rgb), 0); }
}

.event-participant-row {
  background: transparent !important;
  border-color: var(--sq-line) !important;
  color: var(--sq-text) !important;
  /* Bloquear scroll horizontal en la fila aunque haya un email largo. */
  overflow: hidden;
}

/* ── FIX bug #10 — Email largo + badge "Creator" desborda ────────
   El JSX de cada participante es:
     <ListGroup.Item class="event-participant-row d-flex ...">
       <div class="d-flex align-items-center gap-2">   ← (A)
         <img/avatar />                                 ← fixed size
         <span>{email}</span>                           ← (B) crece sin freno
         <Badge>Creator</Badge>                         ← (C) badge
         <Badge class="sq-rsvp-pill">Going</Badge>      ← (D) badge
       </div>
       <Button trash />                                 ← (E)
     </ListGroup.Item>
   Con email largo, (B) empujaba a (C) y (D) fuera del row.
   - (A) recibe min-width:0 + flex:1 para poder encoger.
   - (B) primer <span> dentro recibe truncate con ellipsis.
   - (C) y (D) flex-shrink:0 para que NUNCA se compriman ni salgan.
   ───────────────────────────────────────────────────────────────── */
.event-participant-row > div:first-child {
  min-width: 0;
  flex: 1 1 auto;
}
.event-participant-row > div:first-child > span {
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.event-participant-row .badge {
  flex-shrink: 0;
}

body.modal-open .bottom-navbar { display: none; }

/* ── RESPONSE BAR (Going / Maybe / Not going) ── */
.sq-response-bar {
  display: flex; gap: 6px; padding: 10px;
  background: var(--sq-bg-2); border: 1px solid var(--sq-line); border-radius: 12px;
  margin-bottom: 1rem;
}
.sq-response-btn {
  flex: 1;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  padding: 7px 8px;
  border-radius: 8px;
  border: 1px solid var(--sq-line);
  background: var(--sq-surface);
  color: var(--sq-text-2);
  font-size: 0.84rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}
.sq-response-btn:hover { background: var(--sq-surface-2); color: var(--sq-text-strong); }
.sq-response-btn.active-going     { background: rgba(var(--sq-info-rgb), 0.18); border-color: var(--sq-info); color: var(--sq-info); }
.sq-response-btn.active-maybe     { background: rgba(var(--sq-gold-rgb), 0.18); border-color: var(--sq-gold); color: var(--sq-gold); }
.sq-response-btn.active-not_going { background: rgba(var(--sq-danger-rgb), 0.18);  border-color: var(--sq-danger); color: var(--sq-danger); }
.sq-response-btn:disabled { opacity: 0.5; pointer-events: none; }

/* RSVP pill next to participant name */
.sq-rsvp-pill {
  font-size: 0.6rem !important;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 2px 8px !important;
  border-radius: 999px !important;
}
.sq-rsvp-pill.going     { background: rgba(var(--sq-info-rgb), 0.2)  !important; color: var(--sq-info) !important; }
.sq-rsvp-pill.maybe     { background: rgba(var(--sq-gold-rgb), 0.2)  !important; color: var(--sq-gold) !important; }
.sq-rsvp-pill.not_going { background: rgba(var(--sq-danger-rgb), 0.2)   !important; color: var(--sq-danger) !important; }
.sq-rsvp-pill.none      { background: var(--sq-surface-2) !important; color: var(--sq-muted) !important; }

/* Creator avatar in header */
.sq-creator-row {
  display: flex; align-items: center; gap: 0.6rem;
  padding: 0.5rem 0;
  border-bottom: 1px solid var(--sq-line);
  margin-bottom: 0.75rem;
}
.sq-creator-avatar {
  width: 36px; height: 36px; border-radius: 50%;
  object-fit: cover; border: 2px solid var(--sq-indigo);
  background: var(--sq-bg-2);
}

/* Suggestion row (creator's "Suggestions" tab) */
.sq-suggestion-row {
  display: flex; align-items: center; gap: 0.6rem;
  background: var(--sq-bg-2); border: 1px solid var(--sq-line); border-radius: 10px;
  padding: 0.6rem 0.75rem; margin-bottom: 0.5rem;
}
.sq-suggestion-avatar {
  width: 36px; height: 36px; border-radius: 50%;
  object-fit: cover; flex-shrink: 0;
  border: 1px solid var(--sq-line); background: var(--sq-surface-2);
}
.sq-suggestion-body { flex: 1; min-width: 0; }
.sq-suggestion-from {
  font-size: 0.72rem; color: var(--sq-muted); margin-top: 2px;
}

/* Friend checkbox list (multi-invite / multi-suggest)
   Cursor is 'default' because the row itself is no longer the click
   target — only the inline Form.Check toggles selection. The hover
   background stays as a passive visual grouping cue. */
.sq-friend-checkbox-row {
  display: flex; align-items: center; gap: 0.6rem;
  padding: 0.4rem 0.6rem; border-radius: 8px;
  cursor: default; transition: background 0.12s;
}
.sq-friend-checkbox-row:hover { background: var(--sq-surface-2); }
.sq-friend-checkbox-row.selected { background: rgba(var(--sq-indigo-rgb), 0.12); }
.sq-friend-checkbox-row .form-check { cursor: pointer; margin-bottom: 0; }
.sq-friend-checkbox-row .form-check-input { cursor: pointer; }

/* Hint shown next to the section title when there are pending selections
   that will be sent via "Save changes". */
.sq-selection-hint {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--sq-indigo);
  text-transform: none;
  letter-spacing: 0;
}

/* Create / edit form — place-first layout */
.sq-ev-head { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
.sq-ev-cover {
  width: 56px; height: 56px; border-radius: 50%; flex-shrink: 0; padding: 0;
  display: flex; align-items: center; justify-content: center; overflow: hidden;
  background: var(--sq-bg-2); border: 1.5px dashed var(--sq-line-2); color: var(--sq-muted); cursor: pointer;
}
.sq-ev-cover.has-img { border: 2px solid var(--sq-line); }
.sq-ev-cover img { width: 100%; height: 100%; object-fit: cover; }
.sq-ev-cover:disabled { cursor: default; }
.event-modal .sq-ev-title.form-control {
  font-size: 1.2rem; font-weight: 700; padding: 6px 2px;
  background-color: transparent !important; border: none !important;
  border-bottom: 1px solid var(--sq-line) !important; border-radius: 0;
}
.sq-ev-label {
  display: flex; align-items: center; gap: 5px; margin-bottom: 5px;
  color: var(--sq-text-2); font-size: 0.72rem; font-weight: 600;
  text-transform: uppercase; letter-spacing: 0.05em;
}
.sq-ev-field { margin-bottom: 14px; position: relative; }
.sq-ev-hint { display: block; margin-top: 6px; font-size: 0.75rem; color: var(--sq-text-2); }
.sq-ev-place {
  display: flex; gap: 12px; align-items: center; margin-bottom: 14px;
  background: var(--sq-bg-2); border: 1px solid var(--sq-line); border-radius: 14px; padding: 10px;
}
.sq-ev-map {
  width: 60px; height: 60px; border-radius: 10px; flex-shrink: 0; position: relative; overflow: hidden;
  background-color: var(--sq-bg-2);
  background-image: linear-gradient(var(--sq-surface-2) 1px, transparent 1px), linear-gradient(90deg, var(--sq-surface-2) 1px, transparent 1px);
  background-size: 12px 12px;
}
.sq-ev-map .road { position: absolute; background: var(--sq-surface-2); }
.sq-ev-map .road.h { left: 0; right: 0; top: 20px; height: 5px; }
.sq-ev-map .road.v { top: 0; bottom: 0; left: 36px; width: 5px; }
.sq-ev-map .pin {
  position: absolute; left: 50%; top: 46%; width: 16px; height: 16px;
  transform: translate(-50%, -50%) rotate(-45deg);
  border-radius: 50% 50% 50% 0;
  background: linear-gradient(135deg, var(--sq-grad-b), var(--sq-grad-a));
  box-shadow: 0 0 0 3px rgba(var(--sq-pink-rgb), 0.25);
}
.sq-ev-place-txt { min-width: 0; flex: 1; }
.sq-ev-place-txt .name { font-weight: 700; color: var(--sq-text-strong); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sq-ev-place-txt .addr { font-size: 0.78rem; color: var(--sq-text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sq-ev-place-txt .actions { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-top: 4px; font-size: 0.75rem; }
.sq-ev-place-txt .from { color: var(--sq-text-2); }
.sq-link {
  background: none; border: none; padding: 0; color: var(--sq-indigo-soft); font-size: 0.78rem;
  display: inline-flex; align-items: center; gap: 5px; cursor: pointer;
}
.sq-link:hover { color: var(--sq-indigo-soft); }
.sq-ev-when { display: grid; grid-template-columns: 1.4fr 1fr 0.8fr; gap: 8px; margin-bottom: 14px; }
.sq-ev-when > div { min-width: 0; }
.sq-ev-seg { display: flex; gap: 4px; background: var(--sq-bg-2); border: 1px solid var(--sq-line); border-radius: 10px; padding: 3px; }
.sq-ev-seg button {
  flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  border: none; background: transparent; color: var(--sq-text-2); font-size: 0.85rem;
  padding: 7px 0; border-radius: 7px; cursor: pointer;
}
.sq-ev-seg button.on { background: linear-gradient(135deg, var(--sq-grad-b), var(--sq-grad-a)); color: var(--sq-on-accent); font-weight: 600; }
.sq-ev-seg button:disabled { cursor: not-allowed; }
.sq-ev-seg button:disabled:not(.on) { opacity: 0.5; }
.sq-ev-divider {
  display: flex; align-items: center; gap: 10px; margin: 18px 0 10px;
  font-size: 0.72rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--sq-text-2);
}
.sq-ev-divider::after { content: ""; flex: 1; height: 1px; background: var(--sq-surface-2); }
.sq-ev-faces { display: flex; gap: 10px; overflow-x: auto; padding: 2px 0 4px; }
.sq-ev-face {
  background: none; border: none; padding: 0; width: 54px; flex-shrink: 0;
  text-align: center; color: var(--sq-text-2); cursor: pointer;
}
.sq-ev-face .ring {
  width: 46px; height: 46px; margin: 0 auto 4px; border-radius: 50%; overflow: hidden;
  display: flex; align-items: center; justify-content: center;
  background: var(--sq-bg-2); border: 2px solid var(--sq-line); font-size: 0.85rem; font-weight: 700; color: var(--sq-text-2);
}
.sq-ev-face .ring img { width: 100%; height: 100%; object-fit: cover; }
.sq-ev-face.sel .ring { border-color: var(--sq-pink); box-shadow: 0 0 0 2px rgba(var(--sq-pink-rgb), 0.35); }
.sq-ev-face.sel .ring.initials { background: linear-gradient(135deg, var(--sq-grad-b), var(--sq-grad-a)); color: var(--sq-on-accent); }
.sq-ev-face .ring.add { border-style: dashed; border-color: var(--sq-line-2); color: var(--sq-text-2); }
.sq-ev-face small { display: block; font-size: 0.68rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sq-ev-face.sel small { color: var(--sq-text-strong); }
.sq-ev-search { margin-top: 10px; }
.sq-ev-search .list-group { max-height: 220px; overflow-y: auto; }
.sq-ev-more {
  width: 100%; display: flex; align-items: center; justify-content: space-between; text-align: left;
  background: var(--sq-bg-2); border: 1px solid var(--sq-line); border-radius: 12px; padding: 10px 14px;
  color: var(--sq-text); font-size: 0.9rem; margin-top: 16px; cursor: pointer;
}
.sq-ev-more small { display: block; font-size: 0.72rem; color: var(--sq-text-2); }
.sq-ev-more-body { margin-top: 12px; }
.event-modal .modal-footer .btn-primary {
  background: linear-gradient(135deg, var(--sq-grad-b), var(--sq-grad-a)); border: none; font-weight: 600;
}
.event-modal .modal-footer .btn-primary:hover:not(:disabled) { filter: brightness(1.08); }
.event-modal .sq-ev-when .form-control { padding-left: 8px; padding-right: 8px; }
`;

// =============================================================
// HELPERS
// =============================================================
// Default "when" for a new event: today at the next round hour (rolls over
// to tomorrow after 23:00). Local time, matching the date/time inputs.
const defaultWhen = () => {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  const pad = (n) => String(n).padStart(2, "0");
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:00`,
  };
};
const DEFAULT_DURATION_MIN = 120;

// Duration is stored in minutes but typed in hours ("2", "1.5", "1,5").
const hoursText = (min) =>
  min === "" || min == null ? "" : String(+(Number(min) / 60).toFixed(2));

// "Kafana Pod Lozom, Njegoševa 12, Podgorica, Montenegro" →
// name "Kafana Pod Lozom", rest "Njegoševa 12, Podgorica".
const placeParts = (loc = "") => {
  const parts = loc.split(",").map((s) => s.trim()).filter(Boolean);
  return { name: parts[0] || loc, rest: parts.slice(1, 3).join(", ") };
};

// Three visibility levels. "friends" = the old is_public (all friends are
// invited); "public" = also anyone can find it on the map (pro accounts).
const VIS_META = {
  friends: { label: "Friends", icon: <FiUsers />, hint: "All your friends are invited and notified." },
  public:  { label: "Public",  icon: <FiGlobe />, hint: "Your friends are invited, and anyone can find it on the map and join." },
  private: { label: "Private", icon: <FiLock />,  hint: "Only the friends you pick are invited." },
};

// How many friend faces to show before the "+N more" bubble.
const FACE_LIMIT = 7;

const initials = (email = "") =>
  email.split("@")[0].split(/[._-]/).map((s) => s.charAt(0).toUpperCase()).join("").slice(0, 2) || "?";

const avatarStyle = (seed) => ({
  width: 36, height: 36, borderRadius: "50%",
  background: `linear-gradient(135deg, hsl(${seed % 360},70%,40%), hsl(${(seed * 7) % 360},70%,25%))`,
  color: "var(--sq-text-strong)",
  display: "flex", alignItems: "center", justifyContent: "center",
  fontWeight: 700, flexShrink: 0,
});

// convert a File / Blob to base64 data URL
const fileToBase64 = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

// Can the current user edit this chat message right now?
// Sender + has text + within the 15-min window.
const canEditChatMessage = (m, currentUserId) => {
  if (!currentUserId) return false;
  if (m.sender_id !== currentUserId) return false;
  if (!m.text) return false;
  const t = new Date(m.created_at).getTime();
  if (Number.isNaN(t)) return false;
  return Date.now() - t < CHAT_EDIT_WINDOW_MS;
};

// reverse geocode lat/lng via Nominatim (no API key)
const reverseGeocode = async (lat, lng) => {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=0`,
      { headers: { "Accept": "application/json" } }
    );
    const d = await res.json();
    return d.display_name || "";
  } catch {
    return "";
  }
};

// Forward geocode (address -> suggestions) for the location autocomplete.
// Returns up to 5 hits with display_name + lat/lng. Debounced by the caller.
const searchAddress = async (query) => {
  if (!query || query.trim().length < 3) return [];
  try {
    const params = new URLSearchParams({
      format: "json",
      q: query.trim(),
      limit: "5",
      addressdetails: "0",
    });
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?${params.toString()}`,
      { headers: { "Accept": "application/json" } }
    );
    if (!res.ok) return [];
    const arr = await res.json();
    return arr.map((item) => ({
      label: item.display_name,
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
    }));
  } catch {
    return [];
  }
};

// =============================================================
// MAIN
// =============================================================
//   props:
//     show              -> boolean
//     onHide            -> close handler
//     eventId           -> when provided: view/edit mode. when null: create mode.
//     prefillCoords     -> { latitude, longitude } when opening from a map click
//     currentUser       -> { id, email } of the logged user (from localStorage)
//     onSaved           -> callback after create/update (refresh map etc.)
//     onDeleted         -> not used yet
export const EventModal = ({
  show,
  onHide,
  eventId = null,
  prefillCoords = null,
  // Tanda 7X — borrador procedente de Discover (evento del mundo real):
  // { title, details, date, time, location, image }. Solo aplica en modo
  // creación; todo queda 100% editable por el usuario.
  prefillEvent = null,
  currentUser = null,
  // Phase 5a/b — al crear desde el hub de una empresa, ata el evento a ella.
  businessId = null,
  // Commit 2 — when creating from an influencer's event ("based on your
  // suggestion"), tags the new event so the influencer is notified/credited.
  suggestedById = null,
  // Profile D — "New plan with <friend>": these friend ids start selected.
  prefillInviteIds = null,
  onSaved = () => {},
  onDeleted = () => {},
}) => {
  const isEditMode = !!eventId;
  const [tab, setTab] = useState("details");
  const navigate = useNavigate();

  // Local copy of the current user so an in-modal upgrade (Go Pro) flips
  // is_pro immediately without remounting. Kept in sync with the prop.
  const [meUser, setMeUser] = useState(currentUser);
  useEffect(() => { setMeUser(currentUser); }, [currentUser]);
  const canSetPrice = meUser?.account_type === "business" || meUser?.account_type === "influencer";
  const isPro = !!meUser?.is_pro;
  const handleUpgraded = (u) => { setMeUser(u); setSession(u); };

  // Phase 5b — the current user's role on the event's COMPANY (null for
  // non-business events or non-members): owner | manager | editor | viewer.
  const [myBizRole, setMyBizRole] = useState(null);

  // Location autocomplete state. The search is driven by the input's own
  // onChange (handleLocationChange), so the dropdown only opens when the
  // user is actively typing — hydrate, reverseGeocode and suggestion picks
  // all go through setForm directly and never trigger it.
  const [addressSuggestions, setAddressSuggestions] = useState([]);
  const [showAddressDropdown, setShowAddressDropdown] = useState(false);
  const [addressSearching, setAddressSearching] = useState(false);
  const locationDebounceRef = useRef(null);

  // --- form state ---
  const [form, setForm] = useState({
    title: "",
    date: "",
    time: "",
    location: "",
    details: "",
    image: "",
    price: "",
    duration_min: "",
    visibility: "private",
    latitude: null,
    longitude: null,
  });

  // Place-first layout: the location shows as a card; "Change" (or typing)
  // swaps it for the address search. Duration is typed in hours as text so
  // "1,5" / "1." work mid-typing; duration_min is derived from it.
  const [editingPlace, setEditingPlace] = useState(false);
  const [durationText, setDurationText] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [showAllFriends, setShowAllFriends] = useState(false);
  const [friendQuery, setFriendQuery] = useState("");

  const [eventData, setEventData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving]   = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError]     = useState(null);
  const [toast, setToast]     = useState(null);

  // --- friends + invitations ---
  const [friends, setFriends] = useState([]);
  const [invitedIds, setInvitedIds] = useState([]);

  // --- chat ---
  const [messages, setMessages] = useState([]);
  const [chatText, setChatText] = useState("");
  // Tanda 7T — typing indicator de otros participantes del evento.
  const [typingUser, setTypingUser] = useState(null);
  const typingTimerRef = useRef(null);
  const chatBoxRef = useRef(null);

  // chat: edit-in-place
  const [editingMsgId, setEditingMsgId] = useState(null);
  const [editText, setEditText] = useState("");

  // chat: image input
  const chatImageInputRef = useRef(null);

  // chat: audio recorder
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);

  const fileInputRef = useRef(null);

  // --- batch selections (sent via the unified "Save changes" button) ---
  // pendingInviteIds      → invitations the creator just dispatched in
  //                         this session; rendered as a "Pending" badge so
  //                         the row no longer offers a checkbox.
  // pendingSuggestionIds  → same idea but for the non-creator's suggestion
  //                         flow. Local-only — on modal reopen the backend
  //                         deduplicates (skipped[]) so a re-suggest is a
  //                         no-op.
  const [pendingInviteIds, setPendingInviteIds]         = useState([]);
  const [pendingSuggestionIds, setPendingSuggestionIds] = useState([]);

  // Multi-select state for the "Invite" list (creator) and the "Suggest"
  // list (non-creator participant). Each is a Set of user ids.
  const [selectedToInvite, setSelectedToInvite]   = useState(() => new Set());
  const [selectedToSuggest, setSelectedToSuggest] = useState(() => new Set());

  // Suggestions tab state (creator only)
  const [suggestions, setSuggestions] = useState([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsBusy, setSuggestionsBusy] = useState(false);

  // Response (going/maybe/not_going) saving state
  const [respondBusy, setRespondBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);

  // =====================================================
  // LOAD on open
  // =====================================================
  useEffect(() => {
    if (!show) return;

    setTab("details");
    setError(null);
    setToast(null);
    // Create mode can open with friends already picked ("New plan with tuc").
    setInvitedIds(!eventId && Array.isArray(prefillInviteIds) ? prefillInviteIds : []);
    setMessages([]);
    setSelectedToInvite(new Set());
    setSelectedToSuggest(new Set());
    setPendingInviteIds([]);
    setPendingSuggestionIds([]);
    setEditingPlace(false);
    setShowMore(false);
    setShowAllFriends(false);
    setFriendQuery("");
    cancelEdit();
    stopRecording(true);

    // Tanda 7H — en fallo transitorio conservamos la última lista de
    // amigos (antes: setFriends([]) → un blip de red dejaba la pestaña
    // de invitar "sin amigos" hasta reabrir el modal).
    apiListFriends().then(setFriends).catch(() => {});

    if (isEditMode) {
      hydrate();
    } else {
      // Tanda 7X — si venimos de Discover, el borrador llega pre-rellenado
      // (título, resumen, fecha, hora, dirección, imagen). Sin prefill,
      // comportamiento de siempre (formulario vacío + coords del click).
      // Pre-filled "when" (today, next round hour, 2 h) so a plan can be
      // made in two taps; anything Discover sends wins over the defaults.
      const when = defaultWhen();
      const durationMin = prefillEvent?.duration_min ?? DEFAULT_DURATION_MIN;
      setForm({
        title:     prefillEvent?.title    || "",
        date:      prefillEvent?.date     || when.date,
        time:      prefillEvent?.time     || when.time,
        location:  prefillEvent?.location || "",
        details:   prefillEvent?.details  || "",
        image:     prefillEvent?.image    || "",
        price:     prefillEvent?.price ?? "",
        duration_min: durationMin,
        visibility: "private",
        latitude:  prefillCoords?.latitude ?? null,
        longitude: prefillCoords?.longitude ?? null,
      });
      setDurationText(hoursText(durationMin));
      // Discover drafts arrive with details — don't hide them behind "More".
      setShowMore(!!prefillEvent?.details);
      setEventData(null);

      // El reverse-geocode solo cuando NO traemos ya una dirección del
      // proveedor — la suya suele ser más precisa que la inversa.
      if (
        !prefillEvent?.location &&
        prefillCoords?.latitude && prefillCoords?.longitude
      ) {
        reverseGeocode(prefillCoords.latitude, prefillCoords.longitude).then((addr) => {
          if (addr) setForm((f) => ({ ...f, location: addr }));
        });
      }
    }
    // Clear any stale dropdown when the modal reopens.
    setAddressSuggestions([]);
    setShowAddressDropdown(false);
    setAddressSearching(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, eventId]);

  // Tanda 7X4 — Auto-geocodificar la dirección al abrir desde Discover.
  // Los eventos de HasData/Google Events llegan CON dirección textual
  // pero SIN coordenadas → sin esto el pin caería en (0,0)/el mar.
  // En vez de pedir al usuario que reescriba la dirección, al abrir
  // lanzamos el MISMO autocompletado que usa al teclear y
  // autoseleccionamos la primera sugerencia (el pin cae solo en el
  // sitio). Si hay varias coincidencias dejamos el desplegable abierto
  // para que pueda elegir otra sede. Solo aplica en modo creación y
  // cuando hay dirección pero NO coordenadas (los demás proveedores ya
  // las traen).
  useEffect(() => {
    if (!show || isEditMode) return;
    const loc = prefillEvent?.location;
    const hasCoords =
      prefillCoords?.latitude != null && prefillCoords?.longitude != null;
    if (!loc || hasCoords) return;

    let cancelled = false;
    (async () => {
      const results = await searchAddress(loc);
      if (cancelled || !results.length) return;
      const first = results[0];
      setForm((f) => ({
        ...f,
        location:  first.label,
        latitude:  first.lat,
        longitude: first.lng,
      }));
      // Una sola coincidencia → la damos por buena en silencio.
      // Varias → mostramos el desplegable para que el usuario elija.
      if (results.length > 1) {
        setAddressSuggestions(results);
        setShowAddressDropdown(true);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, eventId]);

  // Cancel a pending location search when the modal closes so an in-flight
  // request can't pop the dropdown after the user already left.
  useEffect(() => {
    if (show) return;
    if (locationDebounceRef.current) {
      clearTimeout(locationDebounceRef.current);
      locationDebounceRef.current = null;
    }
  }, [show]);

  const hydrate = async () => {
    setLoading(true);
    try {
      const data = await apiGetEvent(eventId);
      setEventData(data);
      // Phase 5b — resolve my role on this event's company (for role-gating).
      if (data.business_id) {
        try {
          const scope = await apiManageScope();
          const b = (scope.businesses || []).find((x) => x.id === data.business_id);
          setMyBizRole(b ? b.role : null);
        } catch (_) { setMyBizRole(null); }
      } else {
        setMyBizRole(null);
      }
      setForm({
        title:     data.title || "",
        date:      data.date  || "",
        time:      data.time  || "",
        location:  data.location  || "",
        details:   data.details   || "",
        image:     data.image     || "",
        price:     data.price ?? "",
        duration_min: data.duration_min ?? "",
        visibility: data.visibility || (data.is_public ? "friends" : "private"),
        latitude:  data.latitude,
        longitude: data.longitude,
      });
      setDurationText(hoursText(data.duration_min));
      // Chat is participants-only on the backend — a pending invitee or a
      // stranger on a Public event would get a 403, which must not break
      // the whole modal.
      if (data.chat_room_id && (data.is_creator || data.my_status === "accepted")) {
        try {
          const m = await apiGetMessages(data.chat_room_id);
          setMessages(m.messages || []);
        } catch (_) {
          setMessages([]);
        }
      }
      // Load pending suggestions if I'm the creator (silently no-op otherwise).
      if (data.is_creator) {
        try {
          const s = await apiListSuggestions(eventId);
          setSuggestions(Array.isArray(s) ? s : []);
        } catch (_) { /* ignore */ }
      } else {
        setSuggestions([]);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (tab === "chat" && chatBoxRef.current) {
      chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight;
    }
  }, [tab, messages]);

  // Mark the room as read when the chat tab is opened, so the navbar
  // unread badge drops immediately.
  useEffect(() => {
    if (tab !== "chat") return;
    const rid = eventData?.chat_room_id;
    if (!rid) return;
    apiMarkRoomRead(rid).catch(() => {});
  }, [tab, eventData?.chat_room_id]);

  // Chat de la pestaña — Tanda 7H: era el último chat SIN tiempo real
  // (poll de 4s incluso con la pestaña del navegador en background).
  // Ahora escucha el ping "chat:message" del socket (filtrado por la
  // room de este evento) y el poll baja a 20s como red de seguridad.
  useEffect(() => {
    if (!isEditMode || tab !== "chat") return;
    const rid = eventData?.chat_room_id;
    const load = async () => {
      if (!rid) return;
      try {
        const m = await apiGetMessages(rid);
        setMessages(m.messages || []);
        // Tanda 7T — la pestaña está ABIERTA: lo cargado queda leído.
        // El backend emite chat:read y el resto de superficies (badges
        // del Navbar/pill, columna de Messages) sincronizan al momento.
        if (rid) apiMarkRoomRead(rid).catch(() => {});
      } catch (_) { /* transitorio: conservamos lo visible */ }
    };
    const t = setInterval(load, 20000);

    const socket = getSocket();
    const onChatPing = (p) => {
      if (p && rid && Number(p.room_id) === Number(rid)) {
        load();
        setTypingUser(null);
      }
    };
    if (socket) socket.on("chat:message", onChatPing);

    // Tanda 7T — "is typing…" de otros participantes de este evento.
    const onTyping = (p) => {
      if (!p || !rid || Number(p.room_id) !== Number(rid)) return;
      setTypingUser(p.username || "Someone");
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => setTypingUser(null), 3000);
    };
    if (socket) socket.on("chat:typing", onTyping);

    return () => {
      clearInterval(t);
      if (socket) {
        socket.off("chat:message", onChatPing);
        socket.off("chat:typing", onTyping);
      }
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      setTypingUser(null);
    };
  }, [tab, isEditMode, eventId, eventData?.chat_room_id]);

  // =====================================================
  // HANDLERS
  // =====================================================
  const showToast = (text, variant = "success") => {
    setToast({ text, variant });
    setTimeout(() => setToast(null), 2200);
  };

  const handleField = (e) => {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
  };

  // Address input typing handler — debounced forward-geocode that opens the
  // suggestions dropdown only while the user types in the location bar.
  const handleLocationChange = (e) => {
    const newValue = e.target.value;
    // Keep the search open while typing — the place card must not pop up
    // over the input mid-word.
    setEditingPlace(true);
    setForm((f) => ({ ...f, location: newValue }));

    if (locationDebounceRef.current) {
      clearTimeout(locationDebounceRef.current);
      locationDebounceRef.current = null;
    }

    const q = newValue.trim();
    if (q.length < 3) {
      setAddressSuggestions([]);
      setShowAddressDropdown(false);
      setAddressSearching(false);
      return;
    }

    setAddressSearching(true);
    locationDebounceRef.current = setTimeout(async () => {
      const results = await searchAddress(q);
      setAddressSuggestions(results);
      setShowAddressDropdown(results.length > 0);
      setAddressSearching(false);
      locationDebounceRef.current = null;
    }, 400);
  };

  // User picked one of the autocomplete suggestions — commit lat/lng so the
  // marker lands exactly on the chosen address.
  const handlePickAddress = (sug) => {
    setForm((f) => ({
      ...f,
      location:  sug.label,
      latitude:  sug.lat,
      longitude: sug.lng,
    }));
    setAddressSuggestions([]);
    setShowAddressDropdown(false);
    setAddressSearching(false);
    setEditingPlace(false);
    if (locationDebounceRef.current) {
      clearTimeout(locationDebounceRef.current);
      locationDebounceRef.current = null;
    }
  };

  // Duration typed in hours; accepts "2", "1.5" and "1,5". Empty clears it.
  const handleDuration = (e) => {
    const text = e.target.value;
    setDurationText(text);
    const h = parseFloat(text.replace(",", "."));
    setForm((f) => ({
      ...f,
      duration_min: Number.isFinite(h) && h > 0 ? Math.round(h * 60) : "",
    }));
  };

  const handleImage = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // No hard size cap — compressImage shrinks an event cover to ~300-500 KB.
    // Tanda 7V — compressAndUpload sube la portada a Cloudinary y devuelve
    // la URL hosteada (fallback automático a base64 si la subida falla):
    // la base guarda ~100 bytes en vez de medio mega por evento.
    let imageValue;
    try {
      const { compressAndUpload } = await import("../utils/uploadImage");
      imageValue = await compressAndUpload(file, "event");
    } catch (compressErr) {
      console.error("Compression failed, falling back to raw base64:", compressErr);
      imageValue = await fileToBase64(file);
    }
    try {
      setForm((f) => ({ ...f, image: imageValue }));
      if (isEditMode) {
        const data = await apiUpdateEvent(eventId, { image: imageValue });
        setEventData(data.event);
        showToast("Photo updated");
        onSaved(data.event);
      }
    } catch {
      showToast("Failed to read file", "danger");
    }
  };

  const toggleInvite = (id) => {
    setInvitedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  // Toggle a friend in the creator's "Invite" multi-select.
  const toggleSelectedInvite = (id) => {
    setSelectedToInvite((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Toggle a friend in the non-creator's "Suggest" multi-select.
  const toggleSelectedSuggest = (id) => {
    setSelectedToSuggest((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // ---------------------------------------------------------------
  // UNIFIED SAVE
  // ---------------------------------------------------------------
  // "Save changes" is the ONLY action that mutates the event from the
  // modal body. It handles three distinct flows in a single click:
  //
  //   1. Create mode (no eventId): POST /api/events with the form +
  //      invited friend ids — same payload as before.
  //   2. Edit mode + creator: PUT /api/events/:id with the form, then,
  //      if any friends are selected in the "Invite" list, POST
  //      /api/events/:id/invite to send them as a single batch.
  //   3. Edit mode + non-creator participant: POST
  //      /api/events/:id/suggest-invite for the selected friends.
  //
  // We deliberately avoid a dedicated "Invite" or "Suggest" button —
  // the unified Save matches the user's mental model ("changes happen
  // when I click Save") and removes UX clutter.
  const handleSave = async () => {
    // Field validation only matters for the creator path (which is the
    // only one that mutates event details). A non-creator with selected
    // suggestions skips this check entirely.
    if (canEdit && (!form.date || !form.time || !form.location)) {
      showToast("date, time and location are required", "danger");
      return;
    }

    // Nothing to send for a viewer/participant without a pending suggestion —
    // shouldn't reach here (the button is hidden) but guard anyway.
    if (!canEdit && selectedToSuggest.size === 0) {
      showToast("Select at least one friend to suggest", "danger");
      return;
    }

    setSaving(true);
    setError(null);

    try {
      // ─── CREATE MODE ───
      if (!isEditMode) {
        const data = await apiCreateEvent({
          title:     form.title,
          date:      form.date,
          time:      form.time,
          location:  form.location,
          details:   form.details,
          image:     form.image || null,
          visibility: form.visibility,
          is_public: form.visibility !== "private",
          latitude:  form.latitude,
          longitude: form.longitude,
          // Optional event duration in minutes (not pro-gated).
          duration_min: form.duration_min === "" ? null : Number(form.duration_min),
          invitedFriends: invitedIds,
          // Tie the event to a company when created from its hub.
          ...(businessId ? { business_id: businessId } : {}),
          ...(suggestedById ? { suggested_by_id: suggestedById } : {}),
          // Pro-only: only send price when the creator can actually set one,
          // so non-pro accounts never hit the backend's 403.
          ...(isPro ? { price: form.price === "" ? null : Number(form.price) } : {}),
        });
        showToast("Event created");
        // Onboarding: el usuario acaba de crear su primer evento.
        announceTourAction(TOUR_ACTIONS.EVENT_CREATED);
        onSaved(data.event);
        onHide();
        return;
      }

      // ─── EDIT MODE / CREATOR or EDITOR+ ───
      if (canEdit) {
        // 1. Save the event details first.
        const data = await apiUpdateEvent(eventId, {
          title:     form.title,
          date:      form.date,
          time:      form.time,
          location:  form.location,
          details:   form.details,
          visibility: form.visibility,
          is_public: form.visibility !== "private",
          latitude:  form.latitude,
          longitude: form.longitude,
          duration_min: form.duration_min === "" ? null : Number(form.duration_min),
          ...(isPro ? { price: form.price === "" ? null : Number(form.price) } : {}),
        });
        setEventData(data.event);
        onSaved(data.event);
        // Onboarding: el creador/editor acaba de guardar una edición.
        announceTourAction(TOUR_ACTIONS.EVENT_UPDATED);

        // 2. If the creator selected friends in the "Invite" list,
        //    send them as one batch. A failure here doesn't roll back
        //    the saved event — surface the error via toast.
        const inviteIds = Array.from(selectedToInvite);
        if (inviteIds.length > 0) {
          try {
            const inv = await apiInviteBatch(eventId, inviteIds);
            setEventData(inv.event);
            setPendingInviteIds((prev) => [...prev, ...inviteIds]);
            setSelectedToInvite(new Set());
            const sent    = (inv.invitations || []).length;
            const skipped = (inv.skipped || []).length;
            showToast(
              skipped > 0
                ? `Saved. ${sent} invitation(s) sent, ${skipped} skipped`
                : sent > 0
                  ? `Saved. ${sent} invitation(s) sent`
                  : "Event updated"
            );
            onSaved(inv.event);
          } catch (inviteErr) {
            showToast(`Saved, but invite failed: ${inviteErr.message}`, "danger");
          }
        } else {
          showToast("Event updated");
        }
        return;
      }

      // ─── EDIT MODE / NON-CREATOR PARTICIPANT ───
      // Only the suggestion batch is sent — non-creators can't edit
      // event details, and "Save changes" is the single entry point.
      const suggestIds = Array.from(selectedToSuggest);
      const sug = await apiSuggestInvite(eventId, suggestIds);
      setPendingSuggestionIds((prev) => [...prev, ...suggestIds]);
      setSelectedToSuggest(new Set());
      const sent    = (sug.suggestions || []).length;
      const skipped = (sug.skipped || []).length;
      showToast(
        skipped > 0
          ? `${sent} suggestion(s) sent, ${skipped} skipped`
          : `${sent} suggestion(s) sent`
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  // Creator: pull pending suggestions and refresh after each action.
  const reloadSuggestions = async () => {
    if (!eventId) return;
    setSuggestionsLoading(true);
    try {
      const data = await apiListSuggestions(eventId);
      setSuggestions(Array.isArray(data) ? data : []);
    } catch (e) {
      // 403 if not creator — fine, just empty list
      setSuggestions([]);
    } finally {
      setSuggestionsLoading(false);
    }
  };

  const handleApproveSuggestion = async (sid) => {
    if (suggestionsBusy) return;
    setSuggestionsBusy(true);
    try {
      const data = await apiApproveSuggestion(eventId, sid);
      setEventData(data.event);
      await reloadSuggestions();
      showToast("Suggestion approved — invitation sent");
      onSaved(data.event);
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setSuggestionsBusy(false);
    }
  };

  const handleRefuseSuggestion = async (sid) => {
    if (suggestionsBusy) return;
    setSuggestionsBusy(true);
    try {
      const data = await apiRefuseSuggestion(eventId, sid);
      setEventData(data.event);
      await reloadSuggestions();
      showToast("Suggestion declined");
      onSaved(data.event);
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setSuggestionsBusy(false);
    }
  };

  const handleApproveAllSuggestions = async () => {
    if (suggestionsBusy) return;
    setSuggestionsBusy(true);
    try {
      const data = await apiApproveAllSuggestions(eventId);
      setEventData(data.event);
      await reloadSuggestions();
      const n = (data.invitations || []).length;
      showToast(`${n} suggestion(s) approved`);
      onSaved(data.event);
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setSuggestionsBusy(false);
    }
  };

  const handleRefuseAllSuggestions = async () => {
    if (suggestionsBusy) return;
    setSuggestionsBusy(true);
    try {
      const data = await apiRefuseAllSuggestions(eventId);
      setEventData(data.event);
      await reloadSuggestions();
      showToast("Suggestions declined");
      onSaved(data.event);
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setSuggestionsBusy(false);
    }
  };

  // Unified response (going/maybe/not_going). Works for invitees and participants.
  const handleRespond = async (response) => {
    if (respondBusy || !eventId) return;
    // IDEMPOTENCIA cliente: si el usuario clica la misma opción que
    // ya tiene activa, no llamamos al backend (evita notifs
    // duplicadas al creador). Excepción: invitación pendiente —
    // ahí cualquier click marca la transición.
    const currentRsvp = eventData?.my_rsvp;
    const isPending = eventData?.my_status === "pending";
    if (!isPending && currentRsvp === response) return;
    setRespondBusy(true);
    try {
      const data = await apiRespond(eventId, response);
      setEventData(data.event);
      showToast(
        response === "going" ? "Going" :
        response === "maybe" ? "Maybe" :
        "Not going"
      );
      onSaved(data.event);
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setRespondBusy(false);
    }
  };

  // Leave event entirely (non-creator only)
  const handleLeave = async () => {
    if (leaving || !eventId) return;
    if (!window.confirm("Leave this event? You will lose access to the chat.")) return;
    setLeaving(true);
    try {
      await apiLeaveEvent(eventId);
      showToast("You left the event");
      onSaved({ id: eventId, removed: true });
      onHide();
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setLeaving(false);
    }
  };

  const handleRemoveMember = async (userId) => {
    try {
      const data = await apiRemoveMember(eventId, userId);
      setEventData(data.event);
      showToast("Participant removed");
      onSaved(data.event);
    } catch (e) {
      showToast(e.message, "danger");
    }
  };

  // Phase 5b — manager/owner approves a pending deletion (the 2nd confirmation).
  const handleApproveDeletion = async () => {
    setDeleting(true);
    try {
      await apiApproveDeletion(eventId);
      onDeleted(eventId);
      onHide();
    } catch (e) {
      showToast(e.message, "danger");
    } finally {
      setDeleting(false);
    }
  };

  // Cancel a pending deletion request (the requester or a manager/owner).
  const handleCancelDeletion = async () => {
    try {
      await apiCancelDeletion(eventId);
      const data = await apiGetEvent(eventId);
      setEventData(data);
      showToast("Deletion request cancelled");
      onSaved(data);
    } catch (e) {
      showToast(e.message, "danger");
    }
  };

  const handleDelete = async () => {
    if (!isEditMode) return;
    const ok = window.confirm(
      "Delete this event? This will also remove its chat and all participants. This cannot be undone."
    );
    if (!ok) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await apiDeleteEvent(eventId);
      // Phase 5b — an editor / non-manager creator on a company event gets a
      // pending deletion REQUEST (202) instead of an immediate delete.
      if (res && res.code === "pending_approval") {
        showToast("Deletion requested — pending a manager's approval", "warning");
        if (res.event) setEventData(res.event);
        onSaved(res.event || { id: eventId });
      } else {
        onDeleted(eventId);
        onHide();
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setDeleting(false);
    }
  };

  // ----- chat: send text -----
  const handleSendMessage = async () => {
    const text = chatText.trim();
    const rid = eventData?.chat_room_id;
    if (!text || !rid) return;
    try {
      await apiPostMessage(rid, { text });
      setChatText("");
      const m = await apiGetMessages(rid);
      setMessages(m.messages || []);
    } catch (e) {
      showToast(e.message, "danger");
    }
  };

  // ----- chat: send image -----
  const handlePickChatImage = () => {
    if (chatImageInputRef.current) chatImageInputRef.current.click();
  };

  const handleChatImageChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    // No hard size cap — compressImage handles large phone photos.
    // Tanda 7V — la foto se sube a Cloudinary y el mensaje guarda solo
    // la URL (fallback automático a base64 si la subida falla).
    let mediaUrl;
    try {
      const { compressAndUpload } = await import("../utils/uploadImage");
      mediaUrl = await compressAndUpload(file, "chat");
    } catch (compressErr) {
      console.error("Compression failed, sending raw:", compressErr);
      mediaUrl = await fileToBase64(file);
    }
    const rid = eventData?.chat_room_id;
    if (!rid) return;
    try {
      await apiPostMessage(rid, {
        media_url: mediaUrl,
        media_type: "image",
      });
      const m = await apiGetMessages(rid);
      setMessages(m.messages || []);
    } catch (err) {
      showToast(err.message || "Failed to send image", "danger");
    }
  };

  // ----- chat: record + send audio -----
  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast("Audio recording not supported in this browser", "danger");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (audioChunksRef.current.length === 0) return;
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        audioChunksRef.current = [];
        try {
          // Tanda 7V — el audio se sube a Cloudinary (resource_type
          // auto) y el mensaje guarda la URL; si la subida falla, se
          // envía el base64 como antes.
          const dataUrl = await fileToBase64(blob);
          let mediaUrl = dataUrl;
          try {
            const { uploadMedia } = await import("../utils/uploadImage");
            mediaUrl = await uploadMedia(dataUrl, "audio");
          } catch (_) { /* fallback base64 */ }
          const rid = eventData?.chat_room_id;
          if (!rid) return;
          await apiPostMessage(rid, {
            media_url: mediaUrl,
            media_type: "audio",
          });
          const m = await apiGetMessages(rid);
          setMessages(m.messages || []);
        } catch (err) {
          showToast(err.message || "Failed to send audio", "danger");
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch (err) {
      showToast("Microphone access denied", "danger");
    }
  };

  const stopRecording = (cancel = false) => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (cancel) audioChunksRef.current = [];
    if (rec.state !== "inactive") {
      try { rec.stop(); } catch (_) { /* ignore */ }
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
  };

  const toggleRecording = () => {
    if (isRecording) stopRecording(false);
    else startRecording();
  };

  // ----- chat: edit -----
  const beginEdit = (m) => {
    setEditingMsgId(m.id);
    setEditText(m.text || "");
  };

  const cancelEdit = () => {
    setEditingMsgId(null);
    setEditText("");
  };

  const saveEdit = async () => {
    if (!editingMsgId) return;
    const rid = eventData?.chat_room_id;
    if (!rid) {
      showToast("Chat room unavailable", "danger");
      return;
    }
    const trimmed = editText.trim();
    if (!trimmed) return;
    try {
      await apiEditMessage(rid, editingMsgId, trimmed);
      cancelEdit();
      const m = await apiGetMessages(rid);
      setMessages(m.messages || []);
    } catch (err) {
      showToast(err.message || "Failed to edit message", "danger");
      cancelEdit();
    }
  };

  // =====================================================
  // DERIVED
  // =====================================================
  const isCreator = eventData?.is_creator ?? !isEditMode;
  // Phase 5b — team role gating. Editor+ (or the creator) may edit the event;
  // viewers are read-only. (myBizRole = my role on the event's company.)
  const eventBizId = eventData?.business_id ?? null;
  const isMgrOrOwner = ["owner", "manager"].includes(myBizRole);
  const canEdit = !isEditMode || isCreator ||
    (!!eventBizId && ["owner", "manager", "editor"].includes(myBizRole));
  // Tanda 7B/7C — Los eventos pasados no pueden borrarse NUNCA: ocultamos
  // el botón Delete del footer. El backend es quien manda (DELETE → 409);
  // esto solo evita ofrecer una acción que va a fallar. Los eventos que el
  // creador marca como "no realizados" desaparecen de las listas (los
  // filtra el backend) pero se conservan en la base como dato.
  const isPastEvent = isEditMode && eventIsPast(eventData?.date, eventData?.time);
  const canDeleteEvent = isEditMode && !isPastEvent &&
    (isCreator || ["owner", "manager", "editor"].includes(myBizRole));
  // Phase 5b — a deletion awaiting manager approval (double-confirm).
  const hasPendingDelete = isEditMode && !!eventData?.pending_delete;
  const canApproveDelete = hasPendingDelete && isMgrOrOwner;
  const participants = eventData?.participants || [];
  const participantIds = new Set(participants.map((p) => p.id));

  const friendsAvailable = friends
    .map((f) => f.friend)
    .filter((u) => u && !participantIds.has(u.id));

  // The event chat is participants-only on the backend (_can_access_room).
  const canChat = isEditMode && (isCreator || eventData?.my_status === "accepted");

  // ---- place-first form ----
  const detailsLocked = isEditMode && !canEdit;
  // True Public is for business / influencer accounts and company events —
  // the backend enforces the same rule. Keep "public" listed if the event
  // already is public, so viewers still see its real setting.
  const canMakePublic = canSetPrice || !!businessId || !!eventBizId;
  const visibilityOptions = (canMakePublic || form.visibility === "public")
    ? ["friends", "public", "private"]
    : ["friends", "private"];
  const place = placeParts(form.location);
  // "From your map tap" only while the pin is still the one that was tapped.
  const placeFromMap = !isEditMode && prefillCoords != null &&
    form.latitude === prefillCoords.latitude &&
    form.longitude === prefillCoords.longitude;

  // Friend faces: the first FACE_LIMIT in list order, plus anyone picked
  // from the search list further down (so selected faces never vanish and
  // tapping a face never makes the row jump).
  const friendUsers = friends.map((f) => f.friend).filter(Boolean);
  const faceFriends = [
    ...friendUsers.slice(0, FACE_LIMIT),
    ...friendUsers.slice(FACE_LIMIT).filter((u) => invitedIds.includes(u.id)),
  ];
  const hiddenFriendsCount = friendUsers.length - faceFriends.length;
  const q = friendQuery.trim().toLowerCase();
  const searchedFriends = q
    ? friendUsers.filter((u) =>
        [u.username, u.first_name, u.last_name]
          .filter(Boolean)
          .some((s) => s.toLowerCase().includes(q)))
    : friendUsers;

  const title = isEditMode
    ? (eventData?.title || "Event")
    : "Create event";

  // Whether the footer's "Save changes" / "Create" button should render
  // for the current user. Non-creators only see it once they've picked
  // at least one friend in the Suggest list — otherwise there is
  // literally nothing for them to save.
  const showSaveButton =
    !isEditMode ||                       // create mode → always
    canEdit ||                           // creator / editor+ edit mode → always
    selectedToSuggest.size > 0;          // viewer/participant with a suggestion

  // =====================================================
  // FORM (place-first): cover + title → place → when (one line) →
  // visibility → who's coming (create only) → more options.
  // Create mode renders it on its own; edit mode puts it in the Details tab.
  // =====================================================
  const detailsAndPrice = (
    <>
      <div className="sq-ev-field">
        <label className="sq-ev-label">Details</label>
        <Form.Control
          as="textarea"
          rows={3}
          name="details"
          value={form.details}
          onChange={handleField}
          placeholder="What's the plan?"
          disabled={detailsLocked}
        />
      </div>

      {/* PRO: ticket price — business / influencer accounts get the editable
          (Pro) or locked (free) control; everyone else only SEES a price. */}
      {canSetPrice ? (
        <div className="sq-ev-field">
          <label className="sq-ev-label">
            <FiTag /> Ticket price <span className="text-secondary" style={{ textTransform: "none" }}>(optional)</span>
          </label>
          {isPro ? (
            <>
              <InputGroup>
                <InputGroup.Text>€</InputGroup.Text>
                <Form.Control
                  type="number"
                  min="0"
                  step="0.01"
                  name="price"
                  value={form.price}
                  onChange={handleField}
                  placeholder="Free"
                  disabled={detailsLocked}
                />
              </InputGroup>
              <small className="sq-ev-hint">Leave empty for a free event.</small>
            </>
          ) : (
            <div className="sq-pro-lock">
              <div className="sq-pro-lock-text">
                <FiLock className="me-1" />
                Add an entry/ticket price with <strong>Pro</strong>.
              </div>
              <UpgradePro user={meUser} onUpgraded={handleUpgraded} />
            </div>
          )}
        </div>
      ) : (form.price !== "" && form.price != null) ? (
        <div className="sq-ev-field">
          <label className="sq-ev-label"><FiTag /> Price</label>
          <div className="sq-price-readonly">€ {Number(form.price).toFixed(2)}</div>
        </div>
      ) : null}
    </>
  );

  const detailsForm = (
    <div>
      {/* COVER (tiny circle) + TITLE */}
      <div className="sq-ev-head">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleImage}
          style={{ display: "none" }}
        />
        <button
          type="button"
          className={`sq-ev-cover${form.image ? " has-img" : ""}`}
          onClick={() => fileInputRef.current?.click()}
          disabled={!(isCreator || !isEditMode)}
          aria-label={form.image ? "Change cover photo" : "Add cover photo"}
          title={form.image ? "Change cover photo" : "Add cover photo"}
        >
          {form.image ? <img src={form.image} alt="" /> : <FiImage size={20} />}
        </button>
        <Form.Control
          className="sq-ev-title"
          name="title"
          value={form.title}
          onChange={handleField}
          placeholder="Name your plan…"
          aria-label="Title"
          disabled={detailsLocked}
        />
      </div>

      {/* PLACE — a card when known (usually from the map tap), the address
          search when empty or when the user taps "Change". */}
      {form.location && !editingPlace ? (
        <div className="sq-ev-place">
          <div className="sq-ev-map" aria-hidden="true">
            <span className="road h" />
            <span className="road v" />
            <span className="pin" />
          </div>
          <div className="sq-ev-place-txt">
            <div className="name">{place.name}</div>
            {place.rest && <div className="addr">{place.rest}</div>}
            <div className="actions">
              {placeFromMap && <span className="from">From your map tap</span>}
              {!detailsLocked && (
                <button type="button" className="sq-link" onClick={() => setEditingPlace(true)}>
                  Change
                </button>
              )}
              {isEditMode && form.latitude != null && form.longitude != null && (
                <button
                  type="button"
                  className="sq-link"
                  onClick={() => {
                    onHide();
                    navigate(`/map?event=${eventId}`);
                  }}
                >
                  <FiMapPin /> View on map
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="sq-ev-field">
          <label className="sq-ev-label"><FiMapPin /> Location</label>
          <Form.Control
            name="location"
            value={form.location}
            onChange={handleLocationChange}
            onBlur={() => {
              // Delay closing so a click on a suggestion fires first.
              setTimeout(() => setShowAddressDropdown(false), 150);
            }}
            placeholder="Start typing the address..."
            autoComplete="off"
            autoFocus={editingPlace}
            disabled={detailsLocked}
          />
          {showAddressDropdown && addressSuggestions.length > 0 && (
            <div
              style={{
                position: "absolute",
                zIndex: 1100,
                left: 0, right: 0,
                marginTop: 2,
                background: "var(--sq-bg-2)",
                border: "1px solid var(--sq-line)",
                borderRadius: 8,
                maxHeight: 240,
                overflowY: "auto",
                boxShadow: "0 8px 20px rgba(0,0,0,0.5)",
              }}
            >
              {addressSuggestions.map((sug, i) => (
                <div
                  key={`${sug.lat},${sug.lng},${i}`}
                  onMouseDown={(e) => {
                    // onMouseDown fires before onBlur — commit the pick
                    // before the input closes the dropdown.
                    e.preventDefault();
                    handlePickAddress(sug);
                  }}
                  style={{
                    padding: "8px 10px",
                    cursor: "pointer",
                    color: "var(--sq-text)",
                    fontSize: "0.85rem",
                    borderBottom: i < addressSuggestions.length - 1 ? "1px solid var(--sq-line)" : "none",
                    transition: "background 0.12s",
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = "var(--sq-surface-2)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                >
                  <FiMapPin className="me-2" style={{ color: "var(--sq-indigo)" }} />
                  {sug.label}
                </div>
              ))}
            </div>
          )}
          {addressSearching && <small className="sq-ev-hint">Searching addresses...</small>}
          {editingPlace && form.location && !addressSearching && (
            <button type="button" className="sq-link mt-1" onClick={() => setEditingPlace(false)}>
              Done
            </button>
          )}
        </div>
      )}

      {/* WHEN — date, time and duration on one line */}
      <div className="sq-ev-when">
        <div>
          <label className="sq-ev-label"><FiCalendar /> Date</label>
          <Form.Control
            type="date"
            name="date"
            value={form.date}
            onChange={handleField}
            disabled={detailsLocked}
          />
        </div>
        <div>
          <label className="sq-ev-label"><FiClock /> Time</label>
          <Form.Control
            type="time"
            name="time"
            value={form.time}
            onChange={handleField}
            disabled={detailsLocked}
          />
        </div>
        <div>
          <label className="sq-ev-label">Hours</label>
          <Form.Control
            type="text"
            inputMode="decimal"
            value={durationText}
            onChange={handleDuration}
            placeholder="2"
            aria-label="Duration in hours"
            disabled={detailsLocked}
          />
        </div>
      </div>

      {/* VISIBILITY — Friends / Public / Private (Public: pro accounts) */}
      <div className="sq-ev-field">
        <label className="sq-ev-label">Visibility</label>
        <div className="sq-ev-seg" role="radiogroup" aria-label="Visibility">
          {visibilityOptions.map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={form.visibility === v}
              className={form.visibility === v ? "on" : ""}
              onClick={() => setForm((f) => ({ ...f, visibility: v }))}
              disabled={detailsLocked}
            >
              {VIS_META[v].icon} {VIS_META[v].label}
            </button>
          ))}
        </div>
        {!detailsLocked && (
          <small className="sq-ev-hint">{VIS_META[form.visibility]?.hint}</small>
        )}
      </div>

      {/* WHO'S COMING — create mode. Tap faces to invite; the search list
          covers the long tail. Friends / Public invite everyone anyway. */}
      {!isEditMode && (
        <>
          <div className="sq-ev-divider">Who's coming</div>
          {friendUsers.length === 0 ? (
            <small className="sq-ev-hint" style={{ marginTop: 0 }}>
              You don't have any friends yet. Add some on the Friends page.
            </small>
          ) : form.visibility !== "private" ? (
            <small className="sq-ev-hint" style={{ marginTop: 0 }}>
              All {friendUsers.length} of your friends will be invited.
            </small>
          ) : (
            <>
              <div className="sq-ev-faces">
                {faceFriends.map((u) => {
                  const sel = invitedIds.includes(u.id);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      className={`sq-ev-face${sel ? " sel" : ""}`}
                      onClick={() => toggleInvite(u.id)}
                      aria-pressed={sel}
                      title={u.username}
                    >
                      {u.profile_picture_url ? (
                        <span className="ring"><img src={u.profile_picture_url} alt="" /></span>
                      ) : (
                        <span className="ring initials">{initials(u.username)}</span>
                      )}
                      <small>{u.username}</small>
                    </button>
                  );
                })}
                {hiddenFriendsCount > 0 && (
                  <button
                    type="button"
                    className="sq-ev-face"
                    onClick={() => setShowAllFriends(true)}
                    title="Show all friends"
                  >
                    <span className="ring add">+{hiddenFriendsCount}</span>
                    <small>more</small>
                  </button>
                )}
              </div>
              <button
                type="button"
                className="sq-link mt-1"
                onClick={() => setShowAllFriends((s) => !s)}
              >
                <FiSearch /> {showAllFriends ? "Hide search" : "Search all friends"}
              </button>
              {showAllFriends && (
                <div className="sq-ev-search">
                  <Form.Control
                    value={friendQuery}
                    onChange={(e) => setFriendQuery(e.target.value)}
                    placeholder="Search by name"
                    aria-label="Search friends"
                  />
                  {searchedFriends.length === 0 ? (
                    <small className="sq-ev-hint">No friends match "{friendQuery.trim()}".</small>
                  ) : (
                    <ListGroup className="mt-2">
                      {searchedFriends.map((u) => (
                        <ListGroup.Item
                          key={u.id}
                          className="event-participant-row d-flex align-items-center justify-content-between"
                        >
                          <div className="d-flex align-items-center gap-2">
                            {u.profile_picture_url ? (
                              <img
                                src={u.profile_picture_url}
                                alt={u.username}
                                style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover", border: "1px solid var(--sq-line)" }}
                              />
                            ) : (
                              <div style={avatarStyle(u.id)}>{initials(u.username)}</div>
                            )}
                            <span>{u.username}</span>
                          </div>
                          <Form.Check
                            type="checkbox"
                            aria-label={`Invite ${u.username}`}
                            checked={invitedIds.includes(u.id)}
                            onChange={() => toggleInvite(u.id)}
                          />
                        </ListGroup.Item>
                      ))}
                    </ListGroup>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* MORE OPTIONS — collapsed when creating; always open when viewing an
          existing event (its details are information for the invitees). */}
      {isEditMode ? (
        <div className="mt-2">{detailsAndPrice}</div>
      ) : (
        <>
          <button
            type="button"
            className="sq-ev-more"
            onClick={() => setShowMore((s) => !s)}
            aria-expanded={showMore}
          >
            <span>
              More options
              <small>{canSetPrice ? "Details · ticket price" : "Details"}</small>
            </span>
            {showMore ? <FiChevronUp /> : <FiChevronDown />}
          </button>
          {showMore && <div className="sq-ev-more-body">{detailsAndPrice}</div>}
        </>
      )}
    </div>
  );

  // =====================================================
  // RENDER
  // =====================================================
  return (
    <Modal
      show={show}
      onHide={onHide}
      centered
      size="lg"
      dialogClassName="event-modal"
    >
      <style>{EVENT_CSS}</style>

      <Modal.Header closeButton closeVariant="white">
        <Modal.Title className="d-flex align-items-center gap-2">
          {isEditMode ? <FiEdit2 /> : <FiCalendar />} {title}
        </Modal.Title>
      </Modal.Header>

      <Modal.Body>
        {loading && (
          <div className="text-center py-4">
            <Spinner animation="border" />
          </div>
        )}

        {error && (
          <Alert variant="danger" onClose={() => setError(null)} dismissible>{error}</Alert>
        )}
        {toast && <Alert variant={toast.variant}>{toast.text}</Alert>}

        {/* CREATOR ROW — visible at the top so you always know whose event it is */}
        {!loading && isEditMode && eventData && (
          <div className="sq-creator-row">
            {eventData.creator_picture ? (
              <img
                src={eventData.creator_picture}
                alt={eventData.creator_username}
                className="sq-creator-avatar"
              />
            ) : (
              <div
                className="sq-creator-avatar"
                style={{
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 14, fontWeight: 700, color: "var(--sq-on-accent)",
                  background: "linear-gradient(135deg, var(--sq-grad-b), var(--sq-grad-a))",
                }}
              >
                {initials(eventData.creator_username || "")}
              </div>
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: "0.78rem", color: "var(--sq-muted)" }}>Created by</div>
              <strong style={{ color: "var(--sq-text)", fontSize: "0.9rem" }}>
                {eventData.creator_username || eventData.creator_username}
              </strong>
              {eventData.business_id && (
                <div style={{ marginTop: 2 }}>
                  <a
                    href={`/business/${eventData.business_id}`}
                    onClick={(ev) => { ev.preventDefault(); onHide(); navigate(`/business/${eventData.business_id}`); }}
                    style={{ fontSize: "0.78rem", color: "var(--sq-indigo)", textDecoration: "none" }}
                  >
                    <FiBriefcase style={{ marginRight: 4 }} />
                    Organized by {eventData.business_name || "the company"}
                  </a>
                </div>
              )}
            </div>
            {eventData.going_count > 0 && (
              <Badge bg="info">{eventData.going_count} going</Badge>
            )}
          </div>
        )}

        {/* ALWAYS-VISIBLE RESPONSE BAR (above tabs) — for invitees and accepted non-creators */}
        {!loading && isEditMode && eventData && !isCreator &&
         (eventData.my_status === "pending" || eventData.my_status === "accepted" ||
          // True Public event seen by a non-friend — they can join directly.
          (eventData.my_status === "none" && eventData.visibility === "public")) && (
          <div className="sq-response-bar">
            {[
              { v: "going",     label: "Going",     icon: <FiCheckCircle /> },
              { v: "maybe",     label: "Maybe",     icon: <FiHelpCircle /> },
              { v: "not_going", label: "Not going",  icon: <FiXCircle /> },
            ].map((opt) => (
              <button
                key={opt.v}
                className={`sq-response-btn${eventData.my_rsvp === opt.v ? ` active-${opt.v}` : ""}`}
                disabled={respondBusy}
                onClick={() => handleRespond(opt.v)}
              >
                {opt.icon} {opt.label}
              </button>
            ))}
          </div>
        )}

        {/* CREATE MODE — the form on its own (no tabs: chat, suggestions and
            the RSVP list only exist once the event does). */}
        {!loading && !isEditMode && detailsForm}

        {!loading && isEditMode && (
          <Tabs activeKey={tab} onSelect={(k) => setTab(k)} className="mb-3" fill>

            {/* ─────────── DETAILS ─────────── */}
            <Tab eventKey="details" title={<span><FiCalendar className="me-1" /> Details</span>}>
              <div className="mt-2">{detailsForm}</div>
            </Tab>

            {/* ─────────── PARTICIPANTS ─────────── */}
            <Tab
              eventKey="participants"
              title={
                <span>
                  <FiUsers className="me-1" /> Participants{" "}
                  <Badge bg="secondary">{participants.length}</Badge>
                </span>
              }
            >
              {isEditMode ? (
                <>
                  {/* CURRENT PARTICIPANTS with their rsvp pill */}
                  <div className="small text-secondary text-uppercase fw-semibold mb-2">
                    Currently in ({participants.length})
                  </div>
                  <ListGroup className="mb-3">
                    {participants.map((p) => {
                      const rsvp = p.rsvp || "none";
                      const rsvpLabel = rsvp === "going" ? "Going"
                                      : rsvp === "maybe" ? "Maybe"
                                      : rsvp === "not_going" ? "Not going"
                                      : "—";
                      return (
                        <ListGroup.Item
                          key={p.id}
                          className="event-participant-row d-flex align-items-center justify-content-between"
                        >
                          <div className="d-flex align-items-center gap-2">
                            {p.profile_picture_url ? (
                              <img
                                src={p.profile_picture_url}
                                alt={p.username}
                                style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover", border: "1px solid var(--sq-line)" }}
                              />
                            ) : (
                              <div style={avatarStyle(p.id)}>{initials(p.username)}</div>
                            )}
                            <span>{p.username}</span>
                            {p.id === eventData?.creator_id && (
                              <Badge bg="info" className="ms-1">Creator</Badge>
                            )}
                            <Badge className={`sq-rsvp-pill ${rsvp}`}>{rsvpLabel}</Badge>
                          </div>
                          {isCreator && p.id !== eventData?.creator_id && (
                            <Button
                              variant="outline-danger"
                              size="sm"
                              onClick={() => handleRemoveMember(p.id)}
                              title="Remove from event"
                            >
                              <FiTrash2 />
                            </Button>
                          )}
                        </ListGroup.Item>
                      );
                    })}
                  </ListGroup>

                  {/* LEAVE EVENT — non-creator participants */}
                  {!isCreator && eventData?.my_status === "accepted" && (
                    <div className="mb-3">
                      <Button
                        variant="outline-danger"
                        size="sm"
                        onClick={handleLeave}
                        disabled={leaving}
                      >
                        {leaving ? <Spinner size="sm" animation="border" /> : <><FiLogOut className="me-1" /> Leave event</>}
                      </Button>
                    </div>
                  )}

                  {/* CREATOR: multi-select invite list. The selection is
                      sent via the footer's "Save changes" button — no
                      dedicated Invite button lives here anymore. */}
                  {isCreator && (
                    <>
                      <div className="small text-secondary text-uppercase fw-semibold mb-2 d-flex justify-content-between align-items-center">
                        <span>Invite friends</span>
                        {selectedToInvite.size > 0 && (
                          <span className="sq-selection-hint">
                            {selectedToInvite.size} selected · send with "Save changes"
                          </span>
                        )}
                      </div>
                      {friendsAvailable.length === 0 ? (
                        <div className="small text-secondary">No more friends to invite.</div>
                      ) : (
                        <div>
                          {friendsAvailable.map((u) => {
                            const isPending = pendingInviteIds.includes(u.id);
                            const selected  = selectedToInvite.has(u.id);
                            return (
                              <div
                                key={u.id}
                                className={`sq-friend-checkbox-row ${selected ? "selected" : ""}`}
                              >
                                {u.profile_picture_url ? (
                                  <img
                                    src={u.profile_picture_url}
                                    alt={u.username}
                                    style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover", border: "1px solid var(--sq-line)" }}
                                  />
                                ) : (
                                  <div style={avatarStyle(u.id)}>{initials(u.username)}</div>
                                )}
                                <span style={{ flex: 1 }}>{u.username}</span>
                                {isPending ? (
                                  <Badge bg="secondary">
                                    <FiClock className="me-1" /> Pending
                                  </Badge>
                                ) : (
                                  <Form.Check
                                    type="checkbox"
                                    checked={selected}
                                    onChange={() => toggleSelectedInvite(u.id)}
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}

                  {/* NON-CREATOR ACCEPTED PARTICIPANT: suggest friends to
                      the creator. The selection is sent via the footer's
                      "Save changes" button — no dedicated Suggest button
                      lives here anymore. */}
                  {!isCreator && eventData?.my_status === "accepted" && (
                    <>
                      <div className="small text-secondary text-uppercase fw-semibold mb-2 mt-4 d-flex justify-content-between align-items-center">
                        <span>Suggest inviting a friend</span>
                        {selectedToSuggest.size > 0 && (
                          <span className="sq-selection-hint">
                            {selectedToSuggest.size} selected · send with "Save changes"
                          </span>
                        )}
                      </div>
                      <div className="small text-secondary mb-2">
                        The creator will be notified and will decide whether to send the invitation.
                      </div>
                      {friendsAvailable.length === 0 ? (
                        <div className="small text-secondary">You have no friends who aren't already in the event.</div>
                      ) : (
                        <div>
                          {friendsAvailable.map((u) => {
                            const isPending = pendingSuggestionIds.includes(u.id);
                            const selected  = selectedToSuggest.has(u.id);
                            return (
                              <div
                                key={u.id}
                                className={`sq-friend-checkbox-row ${selected ? "selected" : ""}`}
                              >
                                {u.profile_picture_url ? (
                                  <img
                                    src={u.profile_picture_url}
                                    alt={u.username}
                                    style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover", border: "1px solid var(--sq-line)" }}
                                  />
                                ) : (
                                  <div style={avatarStyle(u.id)}>{initials(u.username)}</div>
                                )}
                                <span style={{ flex: 1 }}>{u.username}</span>
                                {isPending ? (
                                  <Badge bg="secondary">
                                    <FiClock className="me-1" /> Pending
                                  </Badge>
                                ) : (
                                  <Form.Check
                                    type="checkbox"
                                    checked={selected}
                                    onChange={() => toggleSelectedSuggest(u.id)}
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </>
              ) : null}
            </Tab>

            {/* ─────────── SUGGESTIONS (creator only) ─────────── */}
            {isEditMode && isCreator && (
              <Tab
                eventKey="suggestions"
                title={
                  <span>
                    <FiUserCheck className="me-1" /> Sugerencias{" "}
                    {suggestions.length > 0 && (
                      <Badge bg="warning" text="dark">{suggestions.length}</Badge>
                    )}
                  </span>
                }
              >
                {suggestionsLoading ? (
                  <div className="text-center py-3 text-secondary">
                    <Spinner size="sm" animation="border" />
                  </div>
                ) : suggestions.length === 0 ? (
                  <div className="text-center py-4 text-secondary small">
                    No pending suggestions.
                  </div>
                ) : (
                  <>
                    <div className="d-flex justify-content-between align-items-center mb-3">
                      <span className="small text-secondary">
                        {suggestions.length} pending suggestion{suggestions.length === 1 ? "" : "s"}
                      </span>
                      <div className="d-flex gap-2">
                        <Button
                          size="sm"
                          variant="outline-success"
                          onClick={handleApproveAllSuggestions}
                          disabled={suggestionsBusy}
                        >
                          <FiCheck className="me-1" /> Approve all
                        </Button>
                        <Button
                          size="sm"
                          variant="outline-danger"
                          onClick={handleRefuseAllSuggestions}
                          disabled={suggestionsBusy}
                        >
                          <FiX className="me-1" /> Refuse all
                        </Button>
                      </div>
                    </div>
                    {suggestions.map((s) => {
                      const target = { username: s.suggested_user_username, id: s.suggested_user_id, profile_picture_url: s.suggested_user_picture };
                      const from   = { username: s.suggested_by_username, id: s.suggested_by_id };
                      return (
                        <div key={s.id} className="sq-suggestion-row">
                          {target.profile_picture_url ? (
                            <img
                              src={target.profile_picture_url}
                              alt={target.username}
                              className="sq-suggestion-avatar"
                            />
                          ) : (
                            <div className="sq-suggestion-avatar" style={avatarStyle(target.id || 0)}>
                              {initials(target.username || "")}
                            </div>
                          )}
                          <div className="sq-suggestion-body">
                            <strong>{target.username ? `@${target.username}` : `User #${s.suggested_user_id}`}</strong>
                            <div className="sq-suggestion-from">
                              Sugerido por <strong>{from.username ? `@${from.username}` : `User #${s.suggested_by_id}`}</strong>
                            </div>
                          </div>
                          <div className="d-flex gap-2">
                            <Button
                              size="sm"
                              variant="outline-success"
                              onClick={() => handleApproveSuggestion(s.id)}
                              disabled={suggestionsBusy}
                              title="Approve and invite"
                            >
                              <FiCheck />
                            </Button>
                            <Button
                              size="sm"
                              variant="outline-danger"
                              onClick={() => handleRefuseSuggestion(s.id)}
                              disabled={suggestionsBusy}
                              title="Refuse"
                            >
                              <FiX />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </>
                )}
              </Tab>
            )}

            {/* ─────────── CHAT (participants only, same as the backend) ─────────── */}
            {canChat && (
              <Tab eventKey="chat" title={<span><FiMessageSquare className="me-1" /> Chat</span>}>
                <div className="chat-box" ref={chatBoxRef}>
                  {messages.length === 0 ? (
                    <div className="text-secondary small text-center mt-4">
                      No messages yet. Be the first.
                    </div>
                  ) : (
                    messages.map((m) => {
                      const mine = currentUser && m.sender_id === currentUser.id;
                      const isEditing = editingMsgId === m.id;
                      const hasImage = m.media_type === "image" && m.media_url;
                      const hasAudio = m.media_type === "audio" && m.media_url;
                      const showEditBtn = canEditChatMessage(m, currentUser?.id) && !isEditing;
                      return (
                        <div key={m.id} className={`chat-msg ${mine ? "mine" : ""}`}>
                          {!mine && (
                            <div className="meta">{m.sender_username}</div>
                          )}

                          {isEditing ? (
                            <div className="chat-edit-form">
                              <Form.Control
                                className="chat-edit-input"
                                value={editText}
                                onChange={(e) => setEditText(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") saveEdit();
                                  if (e.key === "Escape") cancelEdit();
                                }}
                                autoFocus
                              />
                              <Button
                                className="chat-edit-save"
                                onClick={saveEdit}
                                disabled={!editText.trim()}
                                title="Save"
                              >
                                <FiCheck />
                              </Button>
                              <Button
                                className="chat-edit-cancel"
                                onClick={cancelEdit}
                                title="Cancel"
                              >
                                <FiX />
                              </Button>
                            </div>
                          ) : (
                            <div className="bubble">
                              {hasImage && (
                                <img
                                  src={m.media_url}
                                  alt="photo"
                                  className="chat-img"
                                />
                              )}
                              {hasAudio && (
                                <audio
                                  controls
                                  src={m.media_url}
                                  className="chat-audio"
                                />
                              )}
                              {m.text && <div>{m.text}</div>}
                            </div>
                          )}

                          <div className="meta">
                            {new Date(m.created_at).toLocaleString()}
                            {m.edited_at && (
                              <span className="meta-edited">(edited)</span>
                            )}
                            {showEditBtn && (
                              <Button
                                className="chat-edit-btn"
                                onClick={() => beginEdit(m)}
                                title="Edit (15 min)"
                              >
                                <FiEdit2 />
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Tanda 7T — typing indicator de otros participantes */}
                {typingUser && (
                  <div className="small text-secondary fst-italic mt-2 mb-0">
                    @{typingUser} is typing…
                  </div>
                )}

                <InputGroup className="mt-3">
                  <Button
                    className="chat-media-btn"
                    onClick={handlePickChatImage}
                    title="Send photo"
                    disabled={isRecording || !!editingMsgId}
                  >
                    <FiImage />
                  </Button>
                  <Button
                    className={`chat-media-btn ${isRecording ? "recording" : ""}`}
                    onClick={toggleRecording}
                    title={isRecording ? "Stop and send audio" : "Record audio"}
                    disabled={!!editingMsgId}
                  >
                    {isRecording ? <FiSquare /> : <FiMic />}
                  </Button>
                  <Form.Control
                    placeholder={
                      isRecording
                        ? "Recording audio..."
                        : editingMsgId
                        ? "Editing a message..."
                        : "Type a message..."
                    }
                    value={chatText}
                    onChange={(e) => {
                      setChatText(e.target.value);
                      // Tanda 7T — "estoy escribiendo" (throttled).
                      if (eventData?.chat_room_id) sendTypingPing(eventData.chat_room_id);
                    }}
                    onKeyDown={(e) => { if (e.key === "Enter") handleSendMessage(); }}
                    disabled={isRecording || !!editingMsgId}
                  />
                  <Button
                    variant="primary"
                    onClick={handleSendMessage}
                    disabled={isRecording || !!editingMsgId || !chatText.trim()}
                  >
                    <FiSend />
                  </Button>
                </InputGroup>

                <input
                  ref={chatImageInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={handleChatImageChange}
                />
              </Tab>
            )}
          </Tabs>
        )}
      </Modal.Body>

      <Modal.Footer>
        {/* Tanda 7B/7C — Delete solo para eventos futuros. Para un evento
            pasado, la única acción pendiente es la confirmación ("¿pasó
            como previsto?") que llega por la campana de notificaciones,
            nunca el borrado. */}
        {hasPendingDelete ? (
          <div className="me-auto d-flex align-items-center gap-2 flex-wrap">
            <span className="small" style={{ color: "var(--sq-gold)" }}>
              <FiTrash2 className="me-1" /> Deletion pending approval
            </span>
            {canApproveDelete ? (
              <>
                <Button variant="danger" size="sm" onClick={handleApproveDeletion} disabled={deleting}>
                  Approve deletion
                </Button>
                <Button variant="outline-secondary" size="sm" onClick={handleCancelDeletion} disabled={deleting}>
                  Reject
                </Button>
              </>
            ) : (
              <Button variant="outline-secondary" size="sm" onClick={handleCancelDeletion} disabled={deleting}>
                Cancel request
              </Button>
            )}
          </div>
        ) : canDeleteEvent ? (
          <Button
            variant="outline-danger"
            onClick={handleDelete}
            disabled={deleting || saving}
            className="me-auto"
          >
            {deleting
              ? <Spinner animation="border" size="sm" />
              : <><FiTrash2 className="me-1" /> Delete event</>
            }
          </Button>
        ) : (isEditMode && canEdit && !canDeleteEvent) ? (
          <span className="me-auto small text-secondary fst-italic">
            Past events can't be deleted
          </span>
        ) : null}
        <Button variant="outline-light" onClick={onHide}>Close</Button>
        {canChat && eventData?.chat_room_id && (
          <Button
            variant="outline-info"
            onClick={() => {
              const rid = eventData.chat_room_id;
              onHide();
              navigate(`/messages/${rid}`);
            }}
          >
            <FiMaximize2 className="me-1" /> Expand
          </Button>
        )}
        {/* "Save changes" is the only action that mutates the event.
            Visible for: create mode, edit-mode creator (always), and
            edit-mode non-creator who has picked at least one friend to
            suggest. The handler in handleSave fans out to invitations
            or suggestions depending on the role. */}
        {showSaveButton && (
          <Button onClick={handleSave} disabled={saving || deleting}>
            {saving
              ? <Spinner animation="border" size="sm" />
              : <><FiSave className="me-1" /> {isEditMode
                  ? "Save changes"
                  : (form.visibility === "private" && invitedIds.length > 0)
                    ? `Create event · ${invitedIds.length} invited`
                    : "Create event"}</>
            }
          </Button>
        )}
      </Modal.Footer>
    </Modal>
  );
};

export default EventModal;