"""Multi-Bot Concurrent Telegram Runner for AI ARMY 3D.

- Runs ALL configured Telegram bots (Leader + Specialist Soldiers) concurrently in one FastAPI process.
- Sources tokens from:
  1) BOT_TOKENS env var (comma or newline separated; #1 = Leader, #2..N = Specialists)
  2) LEADER_TELEGRAM_TOKEN / TELEGRAM_BOT_TOKEN env vars
  3) agents.telegram_bot_token rows in office.db / Turso
- 100% Telegram-first workflow (ZERO external LLM API required!).
- Exposes live status via get_bots_status() for /api/bots/status and /api/health.
"""
import asyncio
import os
import re
import time
from typing import Dict, List

import httpx

from app import db, memory, skills_engine

_BOT_STATUS: Dict[str, dict] = {}
_BOT_TASKS: List[asyncio.Task] = []


def _parse_env_tokens() -> List[str]:
    raw = os.getenv("BOT_TOKENS", "").strip()
    tokens: List[str] = []
    if raw:
        for part in re.split(r"[\s,]+", raw):
            t = part.strip()
            if t and ":" in t and t not in tokens:
                tokens.append(t)
    for k in ("LEADER_TELEGRAM_TOKEN", "TELEGRAM_BOT_TOKEN", "RESEARCHER_TELEGRAM_TOKEN", "WRITER_TELEGRAM_TOKEN"):
        t = os.getenv(k, "").strip()
        if t and ":" in t and t not in tokens:
            tokens.append(t)
    return tokens


def _discover_bots() -> List[dict]:
    """Collect all unique (token, agent_id, agent_name, is_leader) entries."""
    bots: List[dict] = []
    seen = set()

    with db.connect() as conn:
        rows = conn.execute(
            "SELECT id, name, is_leader, telegram_bot_token FROM agents ORDER BY is_leader DESC, id"
        ).fetchall()

    # 1. Tokens already stored on agents in DB
    for r in rows:
        tok = (r["telegram_bot_token"] or "").strip()
        if tok and tok != "***" and ":" in tok and tok not in seen:
            seen.add(tok)
            bots.append({
                "token": tok,
                "agent_id": r["id"],
                "agent_name": r["name"],
                "is_leader": bool(r["is_leader"]),
            })

    # 2. Extra tokens from BOT_TOKENS / env vars mapped to remaining agents
    env_tokens = _parse_env_tokens()
    agent_idx = 0
    for idx, tok in enumerate(env_tokens):
        if tok in seen:
            continue
        seen.add(tok)
        matched = rows[agent_idx] if agent_idx < len(rows) else None
        agent_idx += 1
        bots.append({
            "token": tok,
            "agent_id": matched["id"] if matched else None,
            "agent_name": matched["name"] if matched else (f"Leader" if idx == 0 else f"Soldier-{idx+1}"),
            "is_leader": bool(matched["is_leader"]) if matched else (idx == 0),
        })

    return bots


async def _poll_single_bot(bot_cfg: dict):
    token = bot_cfg["token"]
    mask = "****" + token[-4:]
    status = {
        "mask": mask,
        "username": "",
        "agent_id": bot_cfg["agent_id"],
        "agent_name": bot_cfg["agent_name"],
        "is_leader": bot_cfg["is_leader"],
        "running": False,
        "last_poll_ts": 0.0,
        "error": "",
    }
    _BOT_STATUS[mask] = status

    offset = 0
    dropped_old = False
    allowed_group = os.getenv("TELEGRAM_CONTROL_GROUP_ID", "").strip() or os.getenv("ALLOWED_GROUP_ID", "").strip()
    commander_uid = os.getenv("COMMANDER_TELEGRAM_USER_ID", "").strip() or os.getenv("ALLOWED_USER_ID", "").strip()

    while True:
        try:
            async with httpx.AsyncClient(timeout=35.0) as client:
                if not status["username"]:
                    me = (await client.get(f"https://api.telegram.org/bot{token}/getMe")).json()
                    if me.get("ok"):
                        status["username"] = me["result"].get("username", "")
                        status["running"] = True
                        status["error"] = ""
                    else:
                        status["running"] = False
                        status["error"] = me.get("description", "getMe failed")
                        await asyncio.sleep(20)
                        continue

                if not dropped_old:
                    await client.post(f"https://api.telegram.org/bot{token}/deleteWebhook", json={"drop_pending_updates": True})
                    init_r = (await client.get(f"https://api.telegram.org/bot{token}/getUpdates", params={"timeout": 1})).json()
                    if init_r.get("ok") and init_r.get("result"):
                        offset = init_r["result"][-1]["update_id"] + 1
                    dropped_old = True

                r = (await client.get(
                    f"https://api.telegram.org/bot{token}/getUpdates",
                    params={"offset": offset, "timeout": 20},
                )).json()
                status["last_poll_ts"] = time.time()
                if not r.get("ok"):
                    status["error"] = r.get("description", "getUpdates error")
                    await asyncio.sleep(5)
                    continue
                status["running"] = True
                status["error"] = ""

                uname_low = (status["username"] or "").lower()
                aname_low = (bot_cfg["agent_name"] or "").lower()

                for upd in r.get("result", []):
                    offset = upd["update_id"] + 1
                    msg = upd.get("message") or {}
                    text = (msg.get("text") or "").strip()
                    if not text:
                        continue
                    chat = msg.get("chat") or {}
                    chat_id = str(chat.get("id", ""))
                    chat_type = chat.get("type", "")
                    user_id = str((msg.get("from") or {}).get("id", ""))

                    # Utility commands work immediately
                    if text.startswith("/id"):
                        await client.post(
                            f"https://api.telegram.org/bot{token}/sendMessage",
                            json={"chat_id": chat_id, "text": f"bot: @{status['username']}\nchat_id: {chat_id}\nuser_id: {user_id}"},
                        )
                        continue
                    if text.startswith("/ping"):
                        await client.post(
                            f"https://api.telegram.org/bot{token}/sendMessage",
                            json={"chat_id": chat_id, "text": f"🫡 @{status['username']} ({bot_cfg['agent_name']}) — LIVE!"},
                        )
                        continue
                    if text.startswith("/skills"):
                        sks = skills_engine.list_skills(only_enabled=True)
                        lines = [f"⚡ المهارات المفعّلة ({len(sks)}):"] + [f"• {s['name']} [{s['triggers']}]" for s in sks[:15]]
                        await client.post(
                            f"https://api.telegram.org/bot{token}/sendMessage",
                            json={"chat_id": chat_id, "text": "\n".join(lines)},
                        )
                        continue

                    if allowed_group and chat_id != allowed_group and chat_type != "private":
                        continue
                    if commander_uid and user_id != commander_uid:
                        continue

                    low = text.lower()
                    mentioned_me = (uname_low and f"@{uname_low}" in low) or (aname_low and f"@{aname_low}" in low)
                    replied_to_me = (
                        ((msg.get("reply_to_message") or {}).get("from") or {}).get("username", "").lower() == uname_low
                        if uname_low else False
                    )

                    # In groups: Specialists only speak when mentioned/replied to; Leader handles general orders!
                    if chat_type != "private" and not bot_cfg["is_leader"] and not (mentioned_me or replied_to_me):
                        continue

                    # Execute 100% Telegram-first workflow (save memory + live 3D task + instant reply)
                    aid = bot_cfg["agent_id"]
                    try:
                        learned = memory.auto_learn_from_message(text, agent_id=aid, channel="telegram")
                        recalled = memory.search_memory(text, agent_id=aid, limit=2)
                        matched_skills = skills_engine.match_skills(text, limit=2)
                        with db.connect() as conn:
                            conn.execute(
                                "INSERT INTO logs (agent_id, channel, role, content) VALUES (?,?,?,?)",
                                (aid, "telegram", "user", text),
                            )
                            if not text.startswith("/"):
                                conn.execute(
                                    "INSERT INTO tasks (title, description, status, assignee_agent_id) VALUES (?,?,?,?)",
                                    (text[:120], f"Order via @{status['username']}", "working", aid),
                                )
                        if text.startswith("/start"):
                            role_label = "الريس (قائد القاعدة ⭐)" if bot_cfg["is_leader"] else "جندي متخصص 🪖"
                            reply = f"🫡 أهلاً يا قائد! أنا @{status['username']} — {bot_cfg['agent_name']} ({role_label}) وجاهز للأوامر."
                        else:
                            prefix = "⭐ [الريس]" if bot_cfg["is_leader"] else f"🫡 [{bot_cfg['agent_name']}]"
                            reply = f"{prefix} تم استلام أمرك وتفعيله على القاعدة الـ 3D لايف!"
                            if matched_skills:
                                reply += "\n⚡ مهارة مفعّلة: " + ", ".join(s["name"] for s in matched_skills)
                            if learned:
                                reply += "\n🧠 تم حفظ المعلومة في الميموري الموحد."
                            elif recalled:
                                reply += f"\n🧠 من الميموري: {recalled[0]['content'][:120]}"
                        with db.connect() as conn:
                            conn.execute(
                                "INSERT INTO logs (agent_id, channel, role, content) VALUES (?,?,?,?)",
                                (aid, "telegram", "assistant", reply),
                            )
                    except Exception:
                        reply = f"🫡 [{bot_cfg['agent_name']}] تم استلام أمرك يا فندم!"

                    await client.post(
                        f"https://api.telegram.org/bot{token}/sendMessage",
                        json={"chat_id": chat_id, "text": reply[:4000], "reply_to_message_id": msg.get("message_id")},
                    )
        except asyncio.CancelledError:
            status["running"] = False
            break
        except Exception as exc:
            status["running"] = False
            status["error"] = str(exc)[:120]
            await asyncio.sleep(8)


async def start_all_bots():
    """Start independent async pollers for every configured Telegram bot."""
    await asyncio.sleep(3)
    bots = _discover_bots()
    for cfg in bots:
        _BOT_TASKS.append(asyncio.create_task(_poll_single_bot(cfg)))


def stop_all_bots():
    for t in _BOT_TASKS:
        t.cancel()
    _BOT_TASKS.clear()


def get_bots_status() -> List[dict]:
    now = time.time()
    out = []
    for s in _BOT_STATUS.values():
        age = int(now - s["last_poll_ts"]) if s["last_poll_ts"] > 0 else -1
        out.append({
            "username": s["username"],
            "agent_name": s["agent_name"],
            "is_leader": s["is_leader"],
            "running": s["running"],
            "last_poll_age_s": age,
            "mask": s["mask"],
        })
    return out
