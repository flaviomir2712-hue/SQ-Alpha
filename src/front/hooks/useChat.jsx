import { useEffect, useState, useCallback, useRef } from "react";
import { api } from "../services/api";
// Batch 7F — the socket announces new messages instantly; polling
// stays only as a safety net.
// Batch 7T — typing indicator (sendTypingPing with internal throttle).
import { getSocket, sendTypingPing } from "../services/socket";

// How long "@user is typing…" shows after the last ping received.
const TYPING_VISIBLE_MS = 3000;

// Batch 7F — previously 3s: the socket's "chat:message" event refreshes
// instantly and this interval is only a fallback (socket down, etc.).
const POLL_INTERVAL = 15000;

/**
 * Hook to manage ONE open chat room.
 * Uses the real /chat/rooms/<id>/messages endpoints.
 *
 * sendMessage accepts:
 *   - sendMessage("hi")
 *   - sendMessage({ text: "hi" })
 *   - sendMessage({ media_url: "data:...", media_type: "image" })
 *   - sendMessage({ media_url: "data:...", media_type: "audio" })
 */
export const useChat = (roomId) => {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading]   = useState(false);
  const [sending, setSending]   = useState(false);
  // Batch 7T — username of the member who is typing (null = nobody).
  const [typingUser, setTypingUser] = useState(null);
  const typingTimerRef = useRef(null);
  const lastIdRef = useRef(0);

  // Batch 7T — called by the composer input's onChange; the throttle
  // lives in sendTypingPing (services/socket.js).
  const notifyTyping = useCallback(() => {
    if (roomId) sendTypingPing(roomId);
  }, [roomId]);

  const fetchMessages = useCallback(async () => {
    if (!roomId) return;
    try {
      const data = await api.get(`/chat/rooms/${roomId}/messages`);
      const list = data.messages || [];
      setMessages(list);
      if (list.length) lastIdRef.current = list[list.length - 1].id;
    } catch (e) { console.error("fetchMessages:", e); }
  }, [roomId]);

  const sendMessage = useCallback(async (input) => {
    if (!roomId || !input) return;
    const body = typeof input === "string" ? { text: input } : { ...input };
    if (body.text) body.text = body.text.trim();
    if (!body.text && !body.media_url) return;

    setSending(true);
    const me = JSON.parse(localStorage.getItem("user") || "{}");
    const optimistic = {
      id: `tmp-${Date.now()}`,
      room_id: roomId,
      sender_id: me?.id,
      sender_username: me?.username,
      text: body.text || null,
      media_url: body.media_url || null,
      media_type: body.media_type || null,
      deleted: false,
      created_at: new Date().toISOString(),
      edited_at: null,
      _optimistic: true,
    };
    setMessages((p) => [...p, optimistic]);

    try {
      const resp = await api.post(`/chat/rooms/${roomId}/messages`, body);
      const saved = resp.message;
      setMessages((p) => p.map((m) => (m.id === optimistic.id ? saved : m)));
    } catch (e) {
      setMessages((p) =>
        p.map((m) => (m.id === optimistic.id ? { ...m, _failed: true } : m))
      );
      console.error("sendMessage:", e);
    } finally {
      setSending(false);
    }
  }, [roomId]);

  const editMessage = useCallback(async (msgId, newText) => {
    if (!roomId || !msgId || !newText?.trim()) return;
    setMessages((p) => p.map((m) =>
      m.id === msgId
        ? { ...m, text: newText, edited_at: new Date().toISOString() }
        : m
    ));
    try {
      const resp = await api.put(`/chat/rooms/${roomId}/messages/${msgId}`, { text: newText });
      const saved = resp.message;
      setMessages((p) => p.map((m) => (m.id === msgId ? saved : m)));
    } catch (e) {
      console.error("editMessage:", e);
      fetchMessages();
    }
  }, [roomId, fetchMessages]);

  const deleteMessage = useCallback(async (msgId) => {
    if (!roomId || !msgId) return;
    setMessages((p) => p.map((m) =>
      m.id === msgId
        ? { ...m, deleted: true, text: null, media_url: null, media_type: null }
        : m
    ));
    try {
      await api.del(`/chat/rooms/${roomId}/messages/${msgId}`);
    } catch (e) {
      console.error("deleteMessage:", e);
      fetchMessages();
    }
  }, [roomId, fetchMessages]);

  const markRead = useCallback(async () => {
    if (!roomId) return;
    try { await api.put(`/chat/rooms/${roomId}/read`); } catch (_) { /* best-effort */ }
  }, [roomId]);

  useEffect(() => {
    if (!roomId) {
      setMessages([]);
      return;
    }
    setLoading(true);
    fetchMessages().finally(() => setLoading(false));
    markRead();
    const id = setInterval(fetchMessages, POLL_INTERVAL);

    // Batch 7F — real time: if the ping is for THIS room, refetch
    // immediately + markRead (we have the thread open, so the message
    // is read instantly and the global badge doesn't flicker).
    const socket = getSocket();
    const onChatPing = (p) => {
      if (p && Number(p.room_id) === Number(roomId)) {
        fetchMessages();
        markRead();
        // A received message switches off its author's "is typing…".
        setTypingUser(null);
      }
    };
    if (socket) socket.on("chat:message", onChatPing);

    // Batch 7T — typing indicator for the other members of THIS room.
    // Each ping restarts the 3 s timer; with no pings, it switches off.
    const onTyping = (p) => {
      if (!p || Number(p.room_id) !== Number(roomId)) return;
      setTypingUser(p.username || "Someone");
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(
        () => setTypingUser(null), TYPING_VISIBLE_MS);
    };
    if (socket) socket.on("chat:typing", onTyping);

    return () => {
      clearInterval(id);
      if (socket) {
        socket.off("chat:message", onChatPing);
        socket.off("chat:typing", onTyping);
      }
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      setTypingUser(null);
    };
  }, [roomId, fetchMessages, markRead]);

  return {
    messages, loading, sending,
    sendMessage, editMessage, deleteMessage,
    refetch: fetchMessages, markRead,
    // Batch 7T — typing indicator
    typingUser, notifyTyping,
  };
};