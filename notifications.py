"""Watches the Windows notification database and prints new toasts as JSON lines."""
import base64
import json
import os
import sqlite3
import sys
import time
from xml.etree import ElementTree as ET

DB = os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db")

KNOWN = {
    "chrome": "Chrome", "msedge": "Edge", "whatsapp": "WhatsApp", "discord": "Discord",
    "teams": "Teams", "outlook": "Outlook", "spotify": "Spotify", "telegram": "Telegram",
    "nvapp": "NVIDIA", "lenovocompanion": "Lenovo Vantage", "windowsterminal": "Terminal",
    "powershell": "PowerShell", "immersivecontrolpanel": "Settings", "slack": "Slack", "zoom": "Zoom", "steam": "Steam",
}


def app_name(primary_id: str) -> str:
    pid = primary_id or ""
    base = pid.split("!")[0].split("_")[0]
    last = base.replace("\\", ".").split(".")[-1] or base
    low = pid.lower()
    for k, v in KNOWN.items():
        if k in low:
            return v
    if last.lower().endswith(".exe"):
        last = last[:-4]
    return last[:1].upper() + last[1:]


def image_data(path: str):
    try:
        if path.startswith("file:///"):
            path = path[8:]
        if os.path.isfile(path) and os.path.getsize(path) < 300_000:
            ext = os.path.splitext(path)[1].lower().strip(".") or "png"
            mime = "jpeg" if ext in ("jpg", "jpeg") else ext
            with open(path, "rb") as f:
                return f"data:image/{mime};base64," + base64.b64encode(f.read()).decode()
    except OSError:
        pass
    return None


def parse(payload):
    try:
        root = ET.fromstring(payload.decode("utf-8", "ignore") if isinstance(payload, bytes) else payload)
    except ET.ParseError:
        return None
    texts = [t.text.strip() for t in root.iter("text") if t.text and t.text.strip()]
    if not texts:
        return None
    img = None
    for im in root.iter("image"):
        src = im.get("src") or ""
        img = image_data(src)
        if img:
            break
    return {"title": texts[0], "body": " ".join(texts[1:])[:300], "image": img}


def connect():
    return sqlite3.connect(f"file:{DB}?mode=ro", uri=True, timeout=2)


def main():
    last_id = None
    while True:
        try:
            con = connect()
            if last_id is None:
                last_id = con.execute("select coalesce(max(Id),0) from Notification").fetchone()[0]
            rows = con.execute(
                "select n.Id, h.PrimaryId, n.Payload from Notification n "
                "join NotificationHandler h on n.HandlerId = h.RecordId "
                "where n.Id > ? and n.Type = 'toast' order by n.Id",
                (last_id,),
            ).fetchall()
            con.close()
            for nid, pid, payload in rows:
                last_id = max(last_id, nid)
                info = parse(payload)
                if info:
                    info.update(id=nid, app=app_name(pid), time=int(time.time() * 1000))
                    print(json.dumps(info), flush=True)
        except sqlite3.Error as e:
            print(json.dumps({"error": str(e)}), file=sys.stderr, flush=True)
        time.sleep(1.5)


if __name__ == "__main__":
    main()
