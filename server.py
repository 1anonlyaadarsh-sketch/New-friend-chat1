"""Real-time chat server — share a room code with your friend to chat remotely."""

from __future__ import annotations

import hashlib
import json
import os
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

BASE_DIR = Path(__file__).parent
STATIC_DIR = BASE_DIR / "static"
USERS_FILE = BASE_DIR / "users.json"
MAX_HISTORY = 200

app = FastAPI(title="Friend Chat")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

# room_id -> { "messages": [...], "clients": { client_id: { "ws", "username" } }, "display_name": str }
rooms: dict[str, dict] = {}

# user_id -> { "password_hash": str, "salt": str, "token": str }
users: dict[str, dict] = {}


# ---------------------------------------------------------------------------
# User persistence
# ---------------------------------------------------------------------------

def _load_users() -> None:
    global users
    if USERS_FILE.exists():
        try:
            users = json.loads(USERS_FILE.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            users = {}
    else:
        users = {}


def _save_users() -> None:
    USERS_FILE.write_text(json.dumps(users, indent=2), encoding="utf-8")


def _hash_password(password: str, salt: str) -> str:
    return hashlib.sha256((salt + password).encode()).hexdigest()


_load_users()


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%H:%M")


def normalize_room_id(room_id: str) -> str:
    room_id = room_id.strip().lower()
    room_id = re.sub(r"\s+", "-", room_id)
    room_id = re.sub(r"[^a-z0-9-]", "", room_id)
    room_id = re.sub(r"-+", "-", room_id).strip("-")
    return room_id[:32]


def get_room(room_id: str) -> dict:
    room_id = normalize_room_id(room_id)
    if not room_id:
        raise ValueError("Invalid room code")
    if room_id not in rooms:
        rooms[room_id] = {"messages": [], "clients": {}, "display_name": room_id}
    return rooms[room_id]


async def broadcast(room_id: str, payload: dict, exclude: str | None = None) -> None:
    room = get_room(room_id)
    dead: list[str] = []
    for client_id, client in room["clients"].items():
        if client_id == exclude:
            continue
        try:
            await client["ws"].send_json(payload)
        except Exception:
            dead.append(client_id)
    for client_id in dead:
        room["clients"].pop(client_id, None)


# ---------------------------------------------------------------------------
# Auth endpoints
# ---------------------------------------------------------------------------

@app.post("/api/register")
async def register(request: Request) -> JSONResponse:
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"ok": False, "error": "Invalid JSON"}, status_code=400)

    user_id = (body.get("user_id") or "").strip()
    password = body.get("password") or ""

    if not re.fullmatch(r"[A-Za-z0-9_]{3,24}", user_id):
        return JSONResponse(
            {"ok": False, "error": "user_id must be 3-24 alphanumeric/underscore characters"},
            status_code=400,
        )

    if len(password) < 4:
        return JSONResponse(
            {"ok": False, "error": "Password must be at least 4 characters"},
            status_code=400,
        )

    if user_id in users:
        return JSONResponse(
            {"ok": False, "error": "User already exists"},
            status_code=400,
        )

    salt = uuid.uuid4().hex
    token = str(uuid.uuid4())
    users[user_id] = {
        "password_hash": _hash_password(password, salt),
        "salt": salt,
        "token": token,
    }
    _save_users()

    return JSONResponse({"ok": True, "user_id": user_id, "token": token})


@app.post("/api/login")
async def login(request: Request) -> JSONResponse:
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"ok": False, "error": "Invalid JSON"}, status_code=401)

    user_id = (body.get("user_id") or "").strip()
    password = body.get("password") or ""

    user = users.get(user_id)
    if not user:
        return JSONResponse(
            {"ok": False, "error": "Invalid user_id or password"},
            status_code=401,
        )

    if _hash_password(password, user["salt"]) != user["password_hash"]:
        return JSONResponse(
            {"ok": False, "error": "Invalid user_id or password"},
            status_code=401,
        )

    token = str(uuid.uuid4())
    user["token"] = token
    _save_users()

    return JSONResponse({"ok": True, "user_id": user_id, "token": token})


@app.get("/api/me")
async def me(token: str = "") -> JSONResponse:
    if not token:
        return JSONResponse({"ok": False, "error": "Missing token"}, status_code=401)

    for user_id, user in users.items():
        if user.get("token") == token:
            return JSONResponse({"ok": True, "user_id": user_id})

    return JSONResponse({"ok": False, "error": "Invalid token"}, status_code=401)


# ---------------------------------------------------------------------------
# Page / static routes
# ---------------------------------------------------------------------------

@app.get("/")
async def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/manifest.json")
async def manifest() -> FileResponse:
    return FileResponse(STATIC_DIR / "manifest.json", media_type="application/manifest+json")


@app.get("/sw.js")
async def service_worker() -> FileResponse:
    return FileResponse(STATIC_DIR / "sw.js", media_type="application/javascript")


# ---------------------------------------------------------------------------
# WebSocket
# ---------------------------------------------------------------------------

@app.websocket("/ws/{room_id}")
async def websocket_endpoint(websocket: WebSocket, room_id: str) -> None:
    await websocket.accept()
    try:
        room = get_room(room_id)
        room_id = normalize_room_id(room_id)
    except ValueError:
        await websocket.send_json({"type": "error", "text": "Invalid room code. Use letters, numbers, and hyphens."})
        await websocket.close(code=4000)
        return
    client_id = str(uuid.uuid4())
    username = "Guest"
    joined = False

    try:
        raw = await websocket.receive_text()
        data = json.loads(raw)
        if data.get("type") != "join":
            await websocket.close(code=4000)
            return

        username = (data.get("username") or "Guest").strip()[:24] or "Guest"
        room["clients"][client_id] = {"ws": websocket, "username": username}
        joined = True

        await websocket.send_json(
            {
                "type": "history",
                "messages": room["messages"],
                "users": [c["username"] for c in room["clients"].values()],
                "display_name": room["display_name"],
            }
        )

        await broadcast(
            room_id,
            {
                "type": "system",
                "text": f"{username} joined the chat",
                "time": utc_now(),
            },
        )
        await broadcast(
            room_id,
            {
                "type": "users",
                "users": [c["username"] for c in room["clients"].values()],
            },
            exclude=client_id,
        )

        while True:
            raw = await websocket.receive_text()
            data = json.loads(raw)
            msg_type = data.get("type")

            if msg_type == "message":
                text = (data.get("text") or "").strip()
                if not text:
                    continue
                message = {
                    "id": str(uuid.uuid4()),
                    "type": "message",
                    "username": username,
                    "text": text[:2000],
                    "time": utc_now(),
                    "self": False,
                }
                room["messages"].append(message)
                if len(room["messages"]) > MAX_HISTORY:
                    room["messages"] = room["messages"][-MAX_HISTORY:]

                await broadcast(room_id, message)

            elif msg_type == "typing":
                await broadcast(
                    room_id,
                    {
                        "type": "typing",
                        "username": username,
                        "isTyping": bool(data.get("isTyping")),
                    },
                    exclude=client_id,
                )

            elif msg_type == "rename_room":
                new_name = (data.get("name") or "").strip()[:32]
                if new_name:
                    room["display_name"] = new_name
                    await broadcast(
                        room_id,
                        {"type": "room_renamed", "name": new_name},
                    )
                    await broadcast(
                        room_id,
                        {
                            "type": "system",
                            "text": f"{username} renamed the room to {new_name}",
                            "time": utc_now(),
                        },
                    )

    except WebSocketDisconnect:
        pass
    finally:
        room["clients"].pop(client_id, None)
        if joined:
            await broadcast(
                room_id,
                {
                    "type": "system",
                    "text": f"{username} left the chat",
                    "time": utc_now(),
                },
            )
            await broadcast(
                room_id,
                {
                    "type": "users",
                    "users": [c["username"] for c in room["clients"].values()],
                },
            )

        if not room["clients"] and not room["messages"]:
            rooms.pop(normalize_room_id(room_id), None)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("server:app", host="0.0.0.0", port=8080, reload=True)
