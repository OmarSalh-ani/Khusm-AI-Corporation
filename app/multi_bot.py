"""Multi-Bot Concurrent Telegram Runner for AI ARMY 3D.

- Runs ALL configured Telegram bots (Leader + Specialist Soldiers) concurrently in one FastAPI process.
- Sources tokens from:
  1) BOT_TOKENS env var (comma or newline separated; #1 = Leader, #2..N = Specialists)
  2) LEADER_TELEGRAM_TOKEN / TELEGRAM_BOT_TOKEN env vars
  3) agents.telegram_bot_token rows in office.db / Turso
- One bot -> exactly one agent: env tokens are persisted onto agent rows
  at discovery (new Soldier-N rows are minted when needed), so identity
  survives restarts and BOT_TOKENS reordering.
- Commander orders get an instant canned ack, then run through the
  orchestrator in the background; the result is posted back to the group
  and the task is marked done/failed.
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


def _next_soldier_name(conn, taken: set) -> str:
    """Next free Soldier-N name (N starts at 4: Leader/Researcher/Writer are 1-3)."""
    nums = []
    for (name,) in conn.execute("SELECT name FROM agents").fetchall():
        m = re.match(r"^Soldier-(\d+)$", (name or "").strip())
        if m:
            nums.append(int(m.group(1)))
    n = max(nums) + 1 if nums else 4
    while f"Soldier-{n}" in taken:
        n += 1
    return f"Soldier-{n}"


def _discover_bots() -> List[dict]:
    """Collect all unique (token, agent_id, agent_name, is_leader) entries.

    One bot -> exactly one agent, persisted on the agent row so identity
    survives restarts and BOT_TOKENS reordering:
      1. Tokens already stored on agents in the DB (one bot per agent).
      2. Remaining env tokens map positionally to agent rows by env index:
         env token #i targets rows[i-1] (the first env token is the
         Leader's stored token and is skipped by dedup, so the cursor
         starts at the Leader row). If the target row already holds a
         different stored token (the old duplicate-Leader case), a new
         Soldier-N agent row is created for the token instead. If no
         target row exists, a new Soldier-N row is created.
         The token is then stored on the chosen agent row, so the next
         startup picks it up in step 1 and the mapping can never drift.
    """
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
    # Agent ids that already hold a token (stored before, or claimed below).
    # The rows snapshot is stale once step 2 starts writing, so this set —
    # not the snapshot — decides whether a target row is still free.
    claimed = {b["agent_id"] for b in bots}

    # 2. Env tokens: persist each one onto exactly one agent row.
    env_tokens = _parse_env_tokens()
    created_names = set()
    for idx, tok in enumerate(env_tokens):
        if tok in seen:
            continue
        seen.add(tok)
        if 1 <= idx <= len(rows):
            target = rows[idx - 1]
        elif idx == 0 and rows:
            target = rows[0]
        else:
            target = None
        target_tok = (target["telegram_bot_token"] or "").strip() if target else ""
        if target is not None and not target_tok and target["id"] not in claimed:
            # Target agent has no token yet: store this one on it.
            agent_id, agent_name, is_leader = target["id"], target["name"], bool(target["is_leader"])
            with db.connect() as conn:
                conn.execute("UPDATE agents SET telegram_bot_token = ? WHERE id = ?", (tok, agent_id))
            claimed.add(agent_id)
        else:
            # Target already holds a different token (duplicate-Leader case)
            # or there is no target row: mint a new agent row for this bot.
            with db.connect() as conn:
                if idx == 0 and not rows:
                    name, is_leader = "Leader", True
                    role = "قائد ميداني — يوزّع الأوامر عبر بوت تليجرام"
                    rank = "Captain"
                    hall_row = conn.execute("SELECT id FROM halls WHERE name = 'HQ Command'").fetchone()
                else:
                    name = _next_soldier_name(conn, created_names)
                    created_names.add(name)
                    is_leader = False
                    role = "جندي ميداني — بوت تليجرام"
                    rank = "Sergeant"
                    hall_row = conn.execute("SELECT id FROM halls WHERE name = 'Dev & Ops'").fetchone()
                cur = conn.execute(
                    "INSERT INTO agents (name, role, provider, telegram_bot_token, rank, hall_id, is_leader) "
                    "VALUES (?,?,?,?,?,?,?)",
                    (name, role, "telegram", tok, rank,
                     hall_row["id"] if hall_row else None, 1 if is_leader else 0),
                )
                agent_id = cur.lastrowid
            agent_name = name
        bots.append({
            "token": tok,
            "agent_id": agent_id,
            "agent_name": agent_name,
            "is_leader": is_leader,
        })

    return bots


async def send_via_bot(token: str, chat_id: str, text: str, reply_to_message_id=None) -> dict:
    """Send one message via a bot token. Returns Telegram's JSON response."""
    payload = {"chat_id": chat_id, "text": (text or "")[:4000]}
    if reply_to_message_id:
        payload["reply_to_message_id"] = reply_to_message_id
    async with httpx.AsyncClient(timeout=20.0) as client:
        r = await client.post(f"https://api.telegram.org/bot{token}/sendMessage", json=payload)
        try:
            return r.json()
        except Exception:
            return {"ok": False, "description": f"HTTP {r.status_code}"}


def insert_group_message(conn, *, agent_id=None, bot_username="", direction="OUT",
                         chat_id="", sender_name="", text=""):
    """Record one group-traffic row in telegram_messages (feed for the Hub view)."""
    conn.execute(
        "INSERT INTO telegram_messages (agent_id, bot_username, direction, chat_id, sender_name, text) "
        "VALUES (?,?,?,?,?,?)",
        (agent_id, bot_username or "", direction, chat_id or "", sender_name or "", text or ""),
    )


def _backfill_username(agent_id: int, username: str):
    """Sync helper: store a bot's @username on its agent row (once).

    Runs via asyncio.to_thread from the async poller — never on the loop.
    """
    with db.connect() as conn:
        conn.execute(
            "UPDATE agents SET telegram_username = ? WHERE id = ? "
            "AND (telegram_username IS NULL OR telegram_username = '')",
            (username, agent_id),
        )


def _record_inbound(agent_id, bot_username, chat_id, sender_name, text):
    """Sync helper: log an inbound commander message + group feed row and,
    for non-command text, create the working task. Returns the new task id
    (or None for '/' commands). Runs via asyncio.to_thread."""
    task_id = None
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO logs (agent_id, channel, role, content) VALUES (?,?,?,?)",
            (agent_id, "telegram", "user", text),
        )
        insert_group_message(conn, agent_id=agent_id, bot_username=bot_username,
                             direction="IN", chat_id=chat_id,
                             sender_name=sender_name, text=text)
        if not text.startswith("/"):
            cur = conn.execute(
                "INSERT INTO tasks (title, description, status, assignee_agent_id) VALUES (?,?,?,?)",
                (text[:120], f"Order via @{bot_username}", "working", agent_id),
            )
            task_id = cur.lastrowid
    return task_id


def _record_reply(agent_id, bot_username, agent_name, chat_id, reply):
    """Sync helper: log the bot's reply + group feed row. Runs via asyncio.to_thread."""
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO logs (agent_id, channel, role, content) VALUES (?,?,?,?)",
            (agent_id, "telegram", "assistant", reply),
        )
        insert_group_message(conn, agent_id=agent_id, bot_username=bot_username,
                             direction="OUT", chat_id=chat_id,
                             sender_name=f"@{bot_username}" if bot_username else agent_name,
                             text=reply)


def _mark_task_done(task_id, reply, agent_id, bot_username, chat_id, sent_ok):
    """Sync helper: mark a task done (+ feed row if the result was sent).
    Runs via asyncio.to_thread."""
    with db.connect() as conn:
        conn.execute("UPDATE tasks SET status='done', result=? WHERE id=?", (reply, task_id))
        if sent_ok:
            insert_group_message(conn, agent_id=agent_id, bot_username=bot_username,
                                 direction="OUT", chat_id=chat_id,
                                 sender_name=f"@{bot_username}" if bot_username else "",
                                 text=reply)


def _mark_task_failed(task_id, err, agent_id):
    """Sync helper: mark a task failed + log the error. Runs via asyncio.to_thread."""
    with db.connect() as conn:
        conn.execute("UPDATE tasks SET status='failed', result=? WHERE id=?", (err, task_id))
        conn.execute(
            "INSERT INTO logs (agent_id, channel, role, content) VALUES (?,?,?,?)",
            (agent_id, "telegram", "assistant", f"❌ تعذّر تنفيذ الأمر: {err}"),
        )


_BG_TASKS = set()


def _track(coro):
    task = asyncio.create_task(coro)
    _BG_TASKS.add(task)
    task.add_done_callback(_BG_TASKS.discard)
    return task


def _clean_result_text(res: dict) -> str:
    """Strip internal HANDOFF / REMEMBER directives from an orchestrator reply
    before posting it to the group; keep handoff summaries instead."""
    from app import orchestrator
    text = (res.get("reply") or "").strip()
    text = orchestrator.HANDOFF_RE.sub("", text)
    text = orchestrator.REMEMBER_RE.sub("", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    handoffs = res.get("handoffs") or []
    if not text and handoffs:
        text = "\n".join(
            [f"✅ تم تنفيذ الأمر عبر {h['agent']}:" for h in handoffs]
            + [h["reply"][:500] for h in handoffs]
        )
    elif handoffs:
        text += "\n" + "\n".join(f"↪️ [{h['agent']}]: {h['reply'][:300]}" for h in handoffs)
    return text


async def _run_task_execution(task_id: int, agent_id, text: str, token: str,
                              chat_id: str, reply_to_message_id=None, bot_username: str = ""):
    """Run one task through the orchestrator, post the result to the group,
    and mark the task done/failed. Never raises — failures are recorded."""
    from app import orchestrator
    try:
        res = await orchestrator.run_turn(text, agent_id=agent_id, channel="telegram", log_user=False)
        reply = _clean_result_text(res)[:4000] or "✅ تم تنفيذ الأمر."
        sent = await send_via_bot(token, chat_id, reply, reply_to_message_id)
        await asyncio.to_thread(
            _mark_task_done, task_id, reply, agent_id, bot_username, chat_id, bool(sent.get("ok"))
        )
    except Exception as exc:
        err = str(exc)[:500]
        try:
            await send_via_bot(token, chat_id, f"❌ تعذّر تنفيذ الأمر: {err}"[:1000])
        except Exception:
            pass
        await asyncio.to_thread(_mark_task_failed, task_id, err, agent_id)


def schedule_task_execution(task_id: int, agent_id, text: str, token: str,
                            chat_id: str, reply_to_message_id=None, bot_username: str = ""):
    """Fire-and-forget wrapper for _run_task_execution (used by the poller
    and by POST /api/tasks/{id}/dispatch)."""
    return _track(_run_task_execution(task_id, agent_id, text, token, chat_id,
                                      reply_to_message_id, bot_username))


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
                        # Backfill the @username onto the agent row (once).
                        if bot_cfg.get("agent_id") and status["username"]:
                            try:
                                await asyncio.to_thread(
                                    _backfill_username, bot_cfg["agent_id"], status["username"]
                                )
                            except Exception:
                                pass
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
                        sks = await asyncio.to_thread(skills_engine.list_skills, only_enabled=True)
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
                    task_id = None
                    try:
                        learned = await asyncio.to_thread(
                            memory.auto_learn_from_message, text, agent_id=aid, channel="telegram"
                        )
                        recalled = await asyncio.to_thread(
                            memory.search_memory, text, agent_id=aid, limit=2
                        )
                        matched_skills = await asyncio.to_thread(
                            skills_engine.match_skills, text, limit=2
                        )
                        sender_name = ((msg.get("from") or {}).get("username")
                                       or (msg.get("from") or {}).get("first_name") or "")
                        task_id = await asyncio.to_thread(
                            _record_inbound, aid, status["username"], chat_id, sender_name, text
                        )
                        if text.startswith("/start"):
                            role_label = "الريس (قائد القاعدة ⭐)" if bot_cfg["is_leader"] else "جندي متخصص 🪖"
                            reply = f"🫡 أهلاً يا قائد! أنا @{status['username']} — {bot_cfg['agent_name']} ({role_label}) وجاهز للأوامر."
                        elif bot_cfg["is_leader"]:
                            reply = "🫡 تم استلام أمرك يا فندم! الريس بيوزّع المهمة على الكتيبة دلوقتي وبيشغّل الجنود."
                        else:
                            prefix = f"🫡 [{bot_cfg['agent_name']}]"
                            reply = f"{prefix} تم استلام أمرك وتفعيله على القاعدة الـ 3D لايف!"
                            if matched_skills:
                                reply += "\n⚡ مهارة مفعّلة: " + ", ".join(s["name"] for s in matched_skills)
                            if learned:
                                reply += "\n🧠 تم حفظ المعلومة في الميموري الموحد."
                            elif recalled:
                                reply += f"\n🧠 من الميموري: {recalled[0]['content'][:120]}"
                        await asyncio.to_thread(
                            _record_reply, aid, status["username"], bot_cfg["agent_name"], chat_id, reply
                        )
                    except Exception:
                        reply = f"🫡 [{bot_cfg['agent_name']}] تم استلام أمرك يا فندم!"

                    await client.post(
                        f"https://api.telegram.org/bot{token}/sendMessage",
                        json={"chat_id": chat_id, "text": reply[:4000], "reply_to_message_id": msg.get("message_id")},
                    )

                    # Execute the order in the background: LLM turn, result
                    # posted back to the group, task marked done/failed.
                    if task_id is not None:
                        schedule_task_execution(task_id, aid, text, token, chat_id,
                                                reply_to_message_id=msg.get("message_id"),
                                                bot_username=status["username"])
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
    bots = await asyncio.to_thread(_discover_bots)
    await asyncio.to_thread(refresh_agent_summary)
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
            "agent_id": s["agent_id"],
            "agent_name": s["agent_name"],
            "is_leader": s["is_leader"],
            "running": s["running"],
            "last_poll_age_s": age,
            "mask": s["mask"],
        })
    return out


_AGENT_SUMMARY = {"agents": 0, "leader": None}


def refresh_agent_summary():
    """Refresh the cached agent count/leader name (used by /api/health).

    Runs only at bot discovery and on agent CRUD — never inside the
    health-check path itself, so /api/health never blocks on the DB.
    """
    try:
        with db.connect() as conn:
            _AGENT_SUMMARY["agents"] = conn.execute("SELECT COUNT(*) FROM agents").fetchone()[0]
            row = conn.execute("SELECT name FROM agents WHERE is_leader=1").fetchone()
            _AGENT_SUMMARY["leader"] = row[0] if row else None
    except Exception:
        pass


def get_agent_summary():
    return dict(_AGENT_SUMMARY)
