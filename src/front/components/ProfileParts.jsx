import { useCallback, useEffect, useState } from "react";
import { FiZap, FiPlus, FiCheck } from "react-icons/fi";
import { api } from "../services/api";

// =============================================================
// Profile D — shared pieces for "My profile" (ButtonNavbar modal) and a
// friend's page (FriendProfile), so both read as one style:
//   ExpRing · ActivityChip · InlineStats · AttendanceClaims ·
//   LastEventCard · InviteSheet
// Render <ProfileStyles /> once per screen.
// =============================================================

const PROFILE_D_CSS = `
.pd-wrap { max-width: 520px; margin: 0 auto; text-align: center; color: #e9ecef; }
.pd-ring {
  position: relative; border-radius: 50%; margin: 6px auto 14px;
  display: flex; align-items: center; justify-content: center;
}
.pd-ring-inner {
  border-radius: 50%; background: #0b0d12;
  display: flex; align-items: center; justify-content: center;
}
.pd-ring-inner img, .pd-ring-fallback {
  width: calc(100% - 12px); height: calc(100% - 12px); border-radius: 50%;
}
.pd-ring-inner img { object-fit: cover; }
.pd-ring-fallback {
  display: flex; align-items: center; justify-content: center;
  background: linear-gradient(135deg, #6366f1, #ec4899);
  color: #fff; font-weight: 800; font-size: 2.1rem;
}
.pd-lvl {
  position: absolute; bottom: -6px; left: 50%; transform: translateX(-50%);
  background: linear-gradient(135deg, #6366f1, #ec4899); color: #fff;
  font-size: 0.72rem; font-weight: 800; border-radius: 999px; padding: 3px 10px;
  border: 3px solid #0b0d12; white-space: nowrap;
}
.pd-name { font-size: 1.3rem; font-weight: 700; color: #fff; margin-top: 4px; }
.pd-handle { font-size: 0.88rem; color: #9aa0b4; }
.pd-chips { display: flex; gap: 6px; justify-content: center; flex-wrap: wrap; margin-top: 8px; }
.pd-chip {
  display: inline-flex; align-items: center; gap: 5px; font-size: 0.75rem; font-weight: 600;
  border-radius: 999px; padding: 3px 10px; border: 1px solid #262a36; background: #1c2029; color: #e9ecef;
}
.pd-act-low    { color: #adb5bd; }
.pd-act-active { color: #22d3ee; border-color: rgba(34,211,238,.45); background: rgba(34,211,238,.08); }
.pd-act-very   { color: #4ade80; border-color: rgba(34,197,94,.45); background: rgba(34,197,94,.08); }
.pd-chip.pd-pro  { color: #fcd34d; border-color: rgba(245,179,1,.45); background: rgba(245,179,1,.12); }
.pd-chip.pd-fr   { color: #86efac; border-color: rgba(34,197,94,.45); background: rgba(34,197,94,.08); }
.pd-bio { color: #e9ecef; font-size: 0.92rem; margin: 10px 0 0; }
.pd-stats { display: flex; justify-content: center; margin: 16px 0 4px; }
.pd-stats > div { padding: 0 18px; text-align: center; }
.pd-stats > div + div { border-left: 1px solid #262a36; }
.pd-stats b { display: block; font-size: 1.15rem; font-weight: 800; color: #fff; }
.pd-stats span { font-size: 0.68rem; letter-spacing: 0.06em; text-transform: uppercase; color: #9aa0b4; }
.pd-card {
  background: #161922; border: 1px solid #262a36; border-radius: 14px;
  padding: 12px 14px; margin-top: 12px; text-align: left;
}
.pd-card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.pd-label {
  font-size: 0.7rem; letter-spacing: 0.07em; text-transform: uppercase; color: #9aa0b4; font-weight: 600;
}
.pd-claim { background: #f0b429; color: #111; border-radius: 999px; padding: 2px 9px; font-size: 0.72rem; font-weight: 700; white-space: nowrap; }
.pd-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 10px; }
.pd-row-title { font-size: 0.9rem; font-weight: 600; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pd-row-sub { font-size: 0.78rem; color: #9aa0b4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pd-went {
  background: linear-gradient(135deg, #6366f1, #ec4899); color: #fff; border: none;
  border-radius: 999px; padding: 5px 12px; font-size: 0.78rem; font-weight: 700; white-space: nowrap; flex-shrink: 0;
}
.pd-went:disabled { opacity: 0.6; }
.pd-note { font-size: 0.78rem; color: #9aa0b4; margin-top: 8px; }
.pd-last { display: flex; align-items: center; gap: 12px; margin-top: 10px; }
.pd-date {
  width: 44px; height: 48px; border-radius: 10px; background: #1c2029; border: 1px solid #262a36;
  display: flex; flex-direction: column; align-items: center; justify-content: center; flex-shrink: 0;
}
.pd-date small { font-size: 0.6rem; font-weight: 700; letter-spacing: 0.08em; color: #ec4899; }
.pd-date b { font-size: 1.05rem; line-height: 1.1; color: #fff; }
.pd-earned { margin-left: auto; font-size: 0.74rem; font-weight: 700; color: #c7c9ff; white-space: nowrap; }
.pd-empty { font-size: 0.82rem; color: #8b91a0; margin-top: 8px; }
.pd-bare { margin-top: 14px; padding-top: 12px; border-top: 1px solid #262a36; }
.pd-actions { display: flex; gap: 8px; margin-top: 16px; }
.pd-actions .btn { flex: 1; font-weight: 600; border-radius: 10px; }
.pd-btn-grad { background: linear-gradient(135deg, #6366f1, #ec4899) !important; border: none !important; color: #fff !important; }
.pd-sheet { background: #161922; border: 1px solid #262a36; border-radius: 12px; padding: 6px; margin-top: 10px; text-align: left; }
.pd-sheet-head { font-size: 0.68rem; letter-spacing: 0.07em; text-transform: uppercase; color: #8b91a0; font-weight: 600; padding: 6px 8px 4px; }
.pd-sheet-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px; border-radius: 8px; }
.pd-sheet-item + .pd-sheet-item { border-top: 1px solid #262a36; }
.pd-link {
  background: none; border: none; padding: 0; color: #a5b4fc; font-size: 0.8rem; font-weight: 700;
  display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; cursor: pointer;
}
.pd-link:disabled { color: #6b7180; cursor: default; }
.pd-link.done { color: #86efac; }
`;

export const ProfileStyles = () => <style>{PROFILE_D_CSS}</style>;

const DEFAULT_EXP = { level: 1, progress_in_level: 0, level_needs: 40 };

// The avatar with its EXP progress drawn as the ring, and the level badge.
export const ExpRing = ({ pictureUrl, fallback, exp, size = 118 }) => {
  const e = { ...DEFAULT_EXP, ...(exp || {}) };
  const pct = Math.max(0, Math.min(1, (e.progress_in_level || 0) / Math.max(1, e.level_needs || 40)));
  const deg = Math.round(pct * 360);
  const [imgOk, setImgOk] = useState(true);
  useEffect(() => { setImgOk(true); }, [pictureUrl]);

  return (
    <div
      className="pd-ring"
      style={{
        width: size, height: size,
        background: `conic-gradient(#ec4899 0deg, #6366f1 ${deg}deg, #262a36 ${deg}deg 360deg)`,
      }}
      role="img"
      aria-label={`Level ${e.level}, ${e.progress_in_level} of ${e.level_needs} EXP`}
    >
      <div className="pd-ring-inner" style={{ width: size - 14, height: size - 14 }}>
        {pictureUrl && imgOk ? (
          <img src={pictureUrl} alt="" onError={() => setImgOk(false)} />
        ) : (
          <span className="pd-ring-fallback">{fallback}</span>
        )}
      </div>
      <span className="pd-lvl">LvL {e.level} · {e.progress_in_level}/{e.level_needs}</span>
    </div>
  );
};

// Activity over the last 4 weeks (backend: _compute_stats) as a chip.
const ACTIVITY = {
  "Very active": { cls: "very", label: "Very active this month" },
  "Active": { cls: "active", label: "Active this month" },
};
export const ActivityChip = ({ level }) => {
  const a = ACTIVITY[level] || { cls: "low", label: "Quiet lately" };
  return <span className={`pd-chip pd-act-${a.cls}`}>{a.label}</span>;
};

export const InlineStats = ({ stats }) => (
  <div className="pd-stats">
    <div><b>{stats?.events_created_count ?? 0}</b><span>Created</span></div>
    <div><b>{stats?.events_participated_count ?? 0}</b><span>Joined</span></div>
    <div><b>{stats?.activity_avg_per_week ?? 0}</b><span>Per week</span></div>
  </div>
);

// "YYYY-MM-DD" → { month: "DEC", day: 10 } in local time.
const dateParts = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return {
    month: d.toLocaleString("en-US", { month: "short" }).toUpperCase(),
    day: d.getDate(),
  };
};

// "2026-12-19" → "Dec 19" for list rows (raw text if it can't be parsed).
const prettyDate = (iso) => {
  const dp = dateParts(iso);
  if (!dp) return iso || "";
  return `${dp.month.charAt(0)}${dp.month.slice(1).toLowerCase()} ${dp.day}`;
};

// "Did you make it?" — past events you were going to and haven't confirmed.
// Tapping "I went" is the only thing that earns EXP. Hidden when empty.
export const AttendanceClaims = ({ onConfirmed }) => {
  const [list, setList] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [note, setNote] = useState(null);

  const load = useCallback(async () => {
    try {
      const d = await api.get("/events/attendable");
      setList(Array.isArray(d) ? d : []);
    } catch {
      setList([]);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const confirm = async (ev) => {
    setBusyId(ev.id);
    try {
      await api.post(`/events/${ev.id}/attended`, {});
      setNote(`Nice — connection points added for ${ev.title || "that event"}.`);
      await load();
      if (onConfirmed) onConfirmed();
    } catch (e) {
      setNote(e?.message || "Couldn't confirm that one.");
    } finally {
      setBusyId(null);
      setTimeout(() => setNote(null), 3000);
    }
  };

  if (list.length === 0 && !note) return null;
  const total = list.reduce((s, ev) => s + (ev.estimated_exp || 5), 0);

  return (
    <div className="pd-card">
      <div className="pd-card-head">
        <span className="pd-label">Did you make it?</span>
        {total > 0 && <span className="pd-claim">+{total} to claim</span>}
      </div>
      {list.map((ev) => (
        <div key={ev.id} className="pd-row">
          <div style={{ minWidth: 0 }}>
            <div className="pd-row-title">{ev.title || "Event"}</div>
            <div className="pd-row-sub">
              {prettyDate(ev.date)}{ev.time ? ` · ${ev.time}` : ""}{ev.location ? ` · ${ev.location}` : ""}
            </div>
          </div>
          <button
            type="button"
            className="pd-went"
            onClick={() => confirm(ev)}
            disabled={busyId === ev.id}
          >
            {busyId === ev.id ? "…" : `I went +${ev.estimated_exp ?? 5}`}
          </button>
        </div>
      ))}
      {note && <div className="pd-note">{note}</div>}
    </div>
  );
};

const withLine = (ev) => {
  const others = ev.others || [];
  if (!others.length) return ev.location || "";
  const extra = (ev.others_count || others.length) - others.length;
  return `with ${others.join(", ")}${extra > 0 ? ` +${extra}` : ""}`;
};

// Last event you went to (your profile) / last one you both went to (a
// friend's). `showWith` shows who else came instead of the place.
// `bare` drops the card frame so it can sit inside another card.
export const LastEventCard = ({ label, event, emptyText, showWith = false, showEarned = false, bare = false }) => {
  if (!event && !emptyText) return null;
  const dp = event ? dateParts(event.date) : null;
  return (
    <div className={bare ? "pd-bare" : "pd-card"}>
      <span className="pd-label">{label}</span>
      {event ? (
        <div className="pd-last">
          <div className="pd-date">
            {dp ? (<><small>{dp.month}</small><b>{dp.day}</b></>) : <b>–</b>}
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="pd-row-title">{event.title || "Event"}</div>
            <div className="pd-row-sub">{showWith ? withLine(event) : (event.location || "")}</div>
          </div>
          {showEarned && event.exp_earned > 0 && (
            <span className="pd-earned"><FiZap size={11} /> +{event.exp_earned} EXP</span>
          )}
        </div>
      ) : (
        <div className="pd-empty">{emptyText}</div>
      )}
    </div>
  );
};

// "Invite <friend> to…": your upcoming events they aren't in yet, plus a
// "New plan with <friend>" row that opens Create Event with them picked.
export const InviteSheet = ({ friendId, friendName, onNewPlan }) => {
  const [events, setEvents] = useState(null);
  const [invited, setInvited] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    api.get(`/profile/${friendId}/invitable-events`)
      .then((d) => { if (alive) setEvents(Array.isArray(d) ? d : []); })
      .catch((e) => { if (alive) { setEvents([]); setError(e?.message || null); } });
    return () => { alive = false; };
  }, [friendId]);

  const invite = async (ev) => {
    setBusyId(ev.id);
    setError(null);
    try {
      await api.post(`/events/${ev.id}/invite`, { user_id: friendId });
      setInvited((m) => ({ ...m, [ev.id]: true }));
    } catch (e) {
      setError(e?.message || "Couldn't send the invite.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="pd-sheet">
      <div className="pd-sheet-head">Invite {friendName} to…</div>
      {events === null && <div className="pd-sheet-item pd-row-sub">Loading your events…</div>}
      {events && events.map((ev) => (
        <div key={ev.id} className="pd-sheet-item">
          <div style={{ minWidth: 0 }}>
            <div className="pd-row-title">{ev.title || "Event"}</div>
            <div className="pd-row-sub">{prettyDate(ev.date)}{ev.time ? ` · ${ev.time}` : ""}</div>
          </div>
          {invited[ev.id] ? (
            <span className="pd-link done"><FiCheck /> Invited</span>
          ) : (
            <button type="button" className="pd-link" disabled={busyId === ev.id} onClick={() => invite(ev)}>
              {busyId === ev.id ? "…" : "Invite"}
            </button>
          )}
        </div>
      ))}
      {events && events.length === 0 && (
        <div className="pd-sheet-item pd-row-sub">None of your upcoming events to add them to.</div>
      )}
      <div className="pd-sheet-item">
        <div className="pd-row-title">New plan with {friendName}</div>
        <button type="button" className="pd-link" onClick={onNewPlan} aria-label={`New plan with ${friendName}`}>
          <FiPlus /> Create
        </button>
      </div>
      {error && <div className="pd-note" style={{ padding: "0 8px 6px" }}>{error}</div>}
    </div>
  );
};
