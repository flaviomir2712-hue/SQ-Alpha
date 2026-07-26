import { useEffect, useState, useCallback } from "react";
import { api } from "../services/api";
import { FiZap } from "react-icons/fi";

// Self-contained EXP ("connection points") panel:
//   1) the level bar  ->  LvL x — Exp y/z   (+ faint "pending" overlay)
//   2) the "Did you make it?" claim list — tapping "I went" confirms
//      attendance, which is the ONLY thing that grants EXP.
// Both live here so confirming instantly refreshes the bar. It always renders
// (defaults to level 1 · 0/40) so it can never silently disappear if the
// backend/table isn't ready yet.

const DEFAULT_EXP = { level: 1, progress_in_level: 0, level_needs: 40, pending: 0 };

export const ExpBar = () => {
  const [exp, setExp] = useState(DEFAULT_EXP);
  const [claimable, setClaimable] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [note, setNote] = useState(null);

  // Independent fetches: one failing must never blank the other.
  const load = useCallback(async () => {
    try {
      const d = await api.get("/exp/me");
      if (d) setExp({ ...DEFAULT_EXP, ...d });
    } catch {
      /* keep the default so the bar still shows */
    }
    try {
      const list = await api.get("/events/attendable");
      setClaimable(Array.isArray(list) ? list : []);
    } catch {
      setClaimable([]);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const confirmWent = async (eventId) => {
    setBusyId(eventId);
    try {
      await api.post(`/events/${eventId}/attended`, {});
      setNote("Nice — connection points added!");
      await load();
    } catch (e) {
      setNote(e?.message || "Couldn't confirm that one.");
    } finally {
      setBusyId(null);
      setTimeout(() => setNote(null), 2600);
    }
  };

  const needs = Math.max(1, exp.level_needs || 40);
  const pct = Math.min(100, ((exp.progress_in_level || 0) / needs) * 100);
  const pendingPct = Math.min(100, (((exp.progress_in_level || 0) + (exp.pending || 0)) / needs) * 100);

  const label = {
    fontSize: "0.8rem", letterSpacing: "0.08em", textTransform: "uppercase",
    color: "#9aa0b4", fontWeight: 600,
  };

  return (
    <div style={{ background: "#161922", border: "1px solid #262a36", borderRadius: 14, padding: "14px 16px", marginBottom: 24 }}>
      {/* ---- level bar ---- */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8 }}>
        <span style={label}>
          <FiZap size={13} style={{ marginRight: 6, verticalAlign: "-2px" }} />
          LvL {exp.level} — Exp {exp.progress_in_level}/{exp.level_needs}
        </span>
        {exp.pending > 0 && (
          <span style={{ background: "#f0b429", color: "#111", borderRadius: 999, padding: "2px 10px", fontSize: "0.72rem", fontWeight: 700, whiteSpace: "nowrap" }}>
            +{exp.pending} to claim
          </span>
        )}
      </div>

      <div style={{ position: "relative", height: 12, borderRadius: 999, background: "#0b0d12", overflow: "hidden", border: "1px solid #262a36" }}>
        {exp.pending > 0 && (
          <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${pendingPct}%`, background: "repeating-linear-gradient(45deg,#3a2f5a,#3a2f5a 6px,#2a2340 6px,#2a2340 12px)" }} />
        )}
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${pct}%`, background: "linear-gradient(90deg,#6366f1,#ec4899)", transition: "width .35s ease" }} />
      </div>

      <div style={{ fontSize: "0.78rem", color: "#9aa0b4", marginTop: 6 }}>
        Connection points{exp.pending > 0 ? " · confirm below to claim yours" : ""}
      </div>

      {/* ---- claim list: the only way EXP is earned ---- */}
      {claimable.length > 0 && (
        <div style={{ marginTop: 16, borderTop: "1px solid #262a36", paddingTop: 14 }}>
          <div style={{ ...label, marginBottom: 10 }}>Did you make it?</div>
          {claimable.map((ev) => (
            <div key={ev.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 8 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ color: "#fff", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {ev.title || "Event"}
                </div>
                <div style={{ fontSize: "0.75rem", color: "#9aa0b4", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {ev.date}{ev.time ? ` · ${ev.time}` : ""}{ev.location ? ` · ${ev.location}` : ""}
                </div>
              </div>
              <button
                type="button"
                onClick={() => confirmWent(ev.id)}
                disabled={busyId === ev.id}
                style={{
                  background: "linear-gradient(135deg,#6366f1,#ec4899)", color: "#fff", border: "none",
                  borderRadius: 999, padding: "6px 14px", fontSize: "0.8rem", fontWeight: 700,
                  whiteSpace: "nowrap", flexShrink: 0, cursor: busyId === ev.id ? "default" : "pointer",
                  opacity: busyId === ev.id ? 0.6 : 1,
                }}
              >
                {busyId === ev.id ? "…" : `I went +${ev.estimated_exp ?? 5}`}
              </button>
            </div>
          ))}
        </div>
      )}

      {note && (
        <div style={{ fontSize: "0.78rem", color: "#9aa0b4", marginTop: 10 }}>{note}</div>
      )}
    </div>
  );
};

export default ExpBar;
