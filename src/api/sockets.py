"""
Batch 7F — Socket.IO (server side).

Initialised WITHOUT touching app.py: this module creates the global
`socketio` instance and routes.py hooks it to the app via
api.record_once (socketio.init_app). flask_socketio wraps app.wsgi_app
when it starts, so the existing `gunicorn wsgi` keeps working — only
the worker in the Procfile changes (gthread) to support several
concurrent long-polling/WebSocket connections.

async_mode="threading": avoids eventlet/gevent (fragile on Python 3.13)
and behaves the same under `flask run` (dev) as under gunicorn gthread
(Render). The real WebSocket comes from the simple-websocket package; if
the upgrade fails, the Socket.IO client falls back to long-polling.

Handshake authentication: it arrives with the httpOnly cookie
sq_access_token (Batch 7D) — the browser attaches it thanks to
withCredentials on the client. We validate it with decode_token and
reject the connection if it's missing or invalid. Each client joins
its personal room user_<id>, to which the backend emits:

    "notification:new"  {type}      → the client refetches /notifications
    "chat:message"      {room_id}   → the client refetches rooms/messages

"Ping → refetch" pattern: the payload is minimal and the client asks
for the data again through the normal REST API — one source of truth,
zero state duplicated between socket and REST.
"""
import os

from flask import request
from flask_jwt_extended import decode_token
from flask_socketio import SocketIO, join_room

socketio = SocketIO(async_mode="threading")


def allowed_origins():
    """Allowed origins for the handshake (mirror of the REST CORS).

    python-engineio doesn't accept regex in cors_allowed_origins, so the
    Codespace domain is built from the env vars GitHub itself injects
    (CODESPACE_NAME + forwarding domain). On Render the frontend is
    same-origin and Render injects RENDER_EXTERNAL_URL.
    """
    allowed = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "https://localhost:3000",
    ]
    codespace = os.getenv("CODESPACE_NAME")
    fwd_domain = os.getenv(
        "GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN", "app.github.dev")
    if codespace:
        allowed.append("https://{}-3000.{}".format(codespace, fwd_domain))
    render_url = os.getenv("RENDER_EXTERNAL_URL")
    if render_url:
        allowed.append(render_url.rstrip("/"))
    return allowed


def _identity_from_handshake():
    """user_id (str) taken from the httpOnly cookie's JWT, or None.

    Alternative path for API clients without a cookie (e.g. testing the
    socket from a script): query string ?token=<jwt from the login
    body>.
    """
    token = request.cookies.get("sq_access_token") or request.args.get("token")
    if not token:
        return None
    try:
        return decode_token(token).get("sub")
    except Exception:
        return None


# Batch 7T — map of sid → user_id for live connections. Lets the
# client event handlers (e.g. chat:typing) know WHO is emitting
# without re-validating the JWT on every event.
_sid_uid = {}


@socketio.on("connect")
def handle_connect(auth=None):
    identity = _identity_from_handshake()
    if not identity:
        # False rejects the handshake — the client isn't subscribed to anything.
        return False
    _sid_uid[request.sid] = identity
    join_room("user_{}".format(identity))


@socketio.on("disconnect")
def handle_disconnect(*args):
    _sid_uid.pop(request.sid, None)


# Batch 7T — Typing indicator. The client emits chat:typing {room_id}
# (throttled to once every 2 s in services/socket.js); we check that the
# sender is a REAL member of the room and forward it to the other members.
# Ephemeral on purpose: it only touches the database to validate.
@socketio.on("chat:typing")
def handle_typing(data=None):
    uid = _sid_uid.get(request.sid)
    if not uid:
        return
    try:
        uid = int(uid)
        room_id = int((data or {}).get("room_id"))
    except (TypeError, ValueError):
        return

    # Local import to avoid the routes → sockets → models cycle at load
    # time (models doesn't import sockets, but we keep this module's
    # defensive pattern).
    from api.models import db, ChatRoom, User

    room = db.session.get(ChatRoom, room_id)
    if not room:
        return
    if room.type == "event":
        member_ids = [p.id for p in room.event.participants] if room.event else []
    else:
        member_ids = [x for x in (room.user_a_id, room.user_b_id) if x is not None]
    if uid not in member_ids:
        return

    user = db.session.get(User, uid)
    payload = {
        "room_id": room_id,
        "user_id": uid,
        "username": user.username if user else None,
    }
    for member_id in member_ids:
        if member_id == uid:
            continue
        emit_to_user(member_id, "chat:typing", payload)


def emit_to_user(user_id, event, payload=None):
    """Best-effort emit: a socket failure NEVER breaks the HTTP request."""
    try:
        socketio.emit(event, payload or {}, to="user_{}".format(user_id))
    except Exception:
        pass
