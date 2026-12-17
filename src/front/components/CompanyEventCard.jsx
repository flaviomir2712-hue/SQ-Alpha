import { useState } from "react";
import { Card, Badge, Button, Form, Spinner } from "react-bootstrap";
import {
  FiCalendar,
  FiClock,
  FiMapPin,
  FiTag,
  FiStar,
  FiUsers,
  FiEdit2,
  FiSave,
  FiX,
} from "react-icons/fi";

// =============================================================
// CompanyEventCard — una tarjeta de evento dentro del hub de empresas
// (Phase 5a). Muestra los datos enriquecidos de GET /api/manage/events:
// foto, título, precio, conteo "at your place" (at_place_count), nota
// privada de equipo (team_note, editable inline) y nº de reseñas
// (reviews_count). Click en la card → abre el EventModal (vía onOpen).
// Estilo coherente con EventsList (.event-card, tema oscuro de SideQuest).
// =============================================================

const API = import.meta.env.VITE_BACKEND_URL;
const authHeaders = () => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${localStorage.getItem("token")}`,
});

const apiSaveTeamNote = async (eventId, teamNote) => {
  const res = await fetch(`${API}/api/events/${eventId}`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify({ team_note: teamNote }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.msg || `Request failed (${res.status})`);
  return data;
};

const CSS = `
.company-event-card {
  background: var(--sq-surface);
  border: 1px solid var(--sq-line);
  border-radius: 14px;
  color: var(--sq-text);
  overflow: hidden;
  transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
  cursor: pointer;
  max-width: 100%;
}
.company-event-card:hover {
  border-color: var(--sq-line-2);
  box-shadow: 0 8px 24px rgba(0,0,0,0.35);
  transform: translateY(-2px);
}
.company-event-card-img {
  width: 100%; height: 150px; object-fit: cover;
  border-bottom: 1px solid var(--sq-line);
}
.company-event-card-noimg {
  width: 100%; height: 150px;
  background: var(--sq-bg);
  display: flex; align-items: center; justify-content: center;
  border-bottom: 1px solid var(--sq-line);
}
.company-event-card-noimg img { width: 64px; height: 64px; object-fit: contain; opacity: 0.5; }
.cec-meta {
  display: flex; align-items: center; gap: 0.35rem;
  color: var(--sq-text-2); font-size: 0.85rem;
}
.cec-chip {
  display: inline-flex; align-items: center; gap: 4px;
  font-size: 0.7rem; font-weight: 600;
  padding: 3px 9px; border-radius: 999px;
  border: 1px solid var(--sq-line); background: var(--sq-bg-2); color: var(--sq-text-2);
}
.cec-chip.price   { color: var(--sq-success); border-color: rgba(var(--sq-success-rgb), 0.4); }
.cec-chip.place   { color: var(--sq-info); border-color: rgba(var(--sq-info-rgb), 0.4); }
.cec-chip.reviews { color: var(--sq-gold); border-color: rgba(var(--sq-gold-rgb), 0.4); }
.cec-team {
  margin-top: 0.75rem; padding-top: 0.65rem;
  border-top: 1px dashed var(--sq-line);
}
.cec-team-label {
  display: flex; align-items: center; justify-content: space-between;
  color: var(--sq-text-2); font-size: 0.7rem; text-transform: uppercase;
  letter-spacing: 0.04em; margin-bottom: 0.35rem;
}
.cec-team-note {
  color: var(--sq-gold); font-size: 0.85rem; white-space: pre-wrap;
  word-break: break-word;
}
.cec-team-empty { color: var(--sq-muted); font-size: 0.82rem; font-style: italic; }
.company-event-card .form-control,
.company-event-card .form-control:focus {
  background-color: var(--sq-bg-2) !important;
  color: var(--sq-text) !important;
  border-color: var(--sq-line) !important;
  box-shadow: none;
  font-size: 0.85rem;
}
.cec-icon-btn {
  background: transparent !important; border: none !important;
  color: var(--sq-text-2) !important; padding: 0 0.2rem !important;
}
.cec-icon-btn:hover { color: var(--sq-text-strong) !important; }
`;

export const CompanyEventCard = ({ event, onOpen, onChanged, canEditTeamNote = true }) => {
  const [editing, setEditing] = useState(false);
  const [note, setNote]       = useState(event.team_note || "");
  const [saving, setSaving]   = useState(false);
  const [savedNote, setSavedNote] = useState(event.team_note || "");

  const stop = (e) => e.stopPropagation();

  const saveNote = async (e) => {
    stop(e);
    setSaving(true);
    try {
      await apiSaveTeamNote(event.id, note.trim() || null);
      setSavedNote(note.trim());
      setEditing(false);
      onChanged && onChanged();
    } catch (_) {
      /* the textarea keeps what was typed; the user can retry */
    } finally {
      setSaving(false);
    }
  };

  const cancelEdit = (e) => {
    stop(e);
    setNote(savedNote);
    setEditing(false);
  };

  const hasPrice = event.price !== "" && event.price != null;
  const durLabel =
    event.duration_min && event.duration_min > 0
      ? (event.duration_min % 60 === 0
          ? `${event.duration_min / 60}h`
          : `${event.duration_min} min`)
      : null;

  return (
    <Card className="company-event-card h-100" onClick={() => onOpen(event.id)}>
      <style>{CSS}</style>

      {event.image ? (
        <img src={event.image} alt={event.title || "Event"} className="company-event-card-img" />
      ) : (
        <div className="company-event-card-noimg" aria-hidden="true">
          <img src="/logoSideQuest.png" alt="" />
        </div>
      )}

      <Card.Body>
        <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
          <h2 className="text-light text-truncate fs-6 fw-bold mb-0">
            {event.title || "(untitled event)"}
          </h2>
          {!event.is_public && <Badge bg="secondary">Private</Badge>}
        </div>

        <div className="cec-meta mb-1">
          <FiCalendar /> {event.date} <FiClock className="ms-2" /> {event.time}
          {durLabel && <span className="ms-2 text-secondary">· {durLabel}</span>}
        </div>
        {event.location && (
          <div className="cec-meta mb-2 text-truncate" title={event.location}>
            <FiMapPin /> {event.location}
          </div>
        )}

        <div className="d-flex flex-wrap gap-2 mb-1">
          {hasPrice && (
            <span className="cec-chip price">
              <FiTag size={12} /> € {Number(event.price).toFixed(2)}
            </span>
          )}
          <span className="cec-chip place" title="Events users created at your place">
            <FiUsers size={12} /> {event.at_place_count ?? 0} at your place
          </span>
          <span className="cec-chip reviews" title="Reviews after the event">
            <FiStar size={12} /> {event.reviews_count ?? 0} reviews
          </span>
        </div>

        {/* Private team note (briefing). Editable inline. */}
        <div className="cec-team" onClick={stop}>
          <div className="cec-team-label">
            <span>Team note</span>
            {canEditTeamNote && !editing && (
              <Button className="cec-icon-btn" size="sm" onClick={(e) => { stop(e); setEditing(true); }}>
                <FiEdit2 size={14} />
              </Button>
            )}
          </div>

          {editing ? (
            <>
              <Form.Control
                as="textarea"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Private briefing for your team before the event…"
                onClick={stop}
                autoFocus
              />
              <div className="d-flex gap-2 mt-2">
                <Button variant="primary" size="sm" onClick={saveNote} disabled={saving}>
                  {saving ? <Spinner size="sm" animation="border" /> : <><FiSave className="me-1" /> Save</>}
                </Button>
                <Button variant="outline-secondary" size="sm" onClick={cancelEdit} disabled={saving}>
                  <FiX className="me-1" /> Cancel
                </Button>
              </div>
            </>
          ) : savedNote ? (
            <div className="cec-team-note">{savedNote}</div>
          ) : (
            <div className="cec-team-empty">No note yet.</div>
          )}
        </div>
      </Card.Body>
    </Card>
  );
};

export default CompanyEventCard;
