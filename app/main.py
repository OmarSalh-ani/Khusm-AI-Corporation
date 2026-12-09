"""Unified Agent Office — FastAPI backend.

Single SQLite DB (`office.db` WAL + FTS5), Unified Memory, Leader-first Orchestrator,
Quota Relay, Approvals, Attention Board (Kanban), and Live Dashboard.
"""
import asyncio
import base64
import os
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

import httpx

try:
    from dotenv import load_dotenv
except ImportError:
    def load_dotenv(*_a, **_kw):
        return False
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app import db, demo_mode, memory, multi_bot, orchestrator, office_time, skills_engine, telegram_hub
from app.llm import SUPPORTED_PROVIDERS
from app.models import (
    AgentCreate,
    AgentUpdate,
    ApprovalCreate,
    ChatRequest,
    CommanderAvatarUpload,
    CommanderUpdate,
    HallCreate,
    HubSettingsUpdate,
    LogCreate,
    MemoryCreate,
    MemoryUpdate,
    TaskCreate,
    TaskHandoverCreate,
    TaskUpdate,
    CompanySettingsUpdate,
    TelegramAccountCreate,
    TelegramBotCreate,
    TelegramSendRequest,
    ToolConnectionCreate,
)

load_dotenv()
BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"

async def _telegram_inprocess_poller():
    """Lightweight, zero-conflict Telegram getUpdates poller running inside FastAPI."""
    offset = 0
    dropped_old = False
    while True:
        try:
            with db.connect() as conn:
                row = conn.execute(
                    "SELECT id, name, telegram_bot_token FROM agents WHERE telegram_bot_token != '' ORDER BY is_leader DESC, id LIMIT 1"
                ).fetchone()
            token = (row["telegram_bot_token"] if row else "") or os.getenv("LEADER_TELEGRAM_TOKEN", "").strip()
            agent_id = row["id"] if row else None
            if not token or token == "***":
                await asyncio.sleep(15)
                continue

            async with httpx.AsyncClient(timeout=35.0) as client:
                if not dropped_old:
                    await client.post(f"https://api.telegram.org/bot{token}/deleteWebhook", json={"drop_pending_updates": True})
                    # Advance offset past any queued old messages
                    init_r = await client.get(f"https://api.telegram.org/bot{token}/getUpdates", params={"timeout": 1})
                    init_data = init_r.json()
                    if init_data.get("ok") and init_data.get("result"):
                        offset = init_data["result"][-1]["update_id"] + 1
                    dropped_old = True

                r = await client.get(
                    f"https://api.telegram.org/bot{token}/getUpdates",
                    params={"offset": offset, "timeout": 20},
                )
                data = r.json()
                if not data.get("ok"):
                    await asyncio.sleep(5)
                    continue

                allowed_group = os.getenv("TELEGRAM_CONTROL_GROUP_ID", "").strip()
                commander_uid = os.getenv("COMMANDER_TELEGRAM_USER_ID", "").strip()

                for upd in data.get("result", []):
                    offset = upd["update_id"] + 1
                    msg = upd.get("message") or {}
                    text = (msg.get("text") or "").strip()
                    if not text:
                        continue
                    chat = msg.get("chat") or {}
                    chat_id = str(chat.get("id", ""))
                    user_id = str((msg.get("from") or {}).get("id", ""))
                    if allowed_group and chat_id != allowed_group and chat.get("type") != "private":
                        continue
                    if commander_uid and user_id != commander_uid:
                        continue

                    # 100% Pure Telegram-Bot mode (ZERO external LLM API dependency!)
                    try:
                        learned = memory.auto_learn_from_message(text, agent_id=agent_id, channel="telegram")
                        recalled = memory.search_memory(text, agent_id=agent_id, limit=2)
                        with db.connect() as conn:
                            conn.execute(
                                "INSERT INTO logs (agent_id, channel, role, content) VALUES (?,?,?,?)",
                                (agent_id, "telegram", "user", text),
                            )
                            if not text.startswith("/"):
                                conn.execute(
                                    "INSERT INTO tasks (title, description, status, assignee_agent_id) VALUES (?,?,?,?)",
                                    (text[:120], "Order from Telegram HQ", "in_progress", agent_id),
                                )
                        bot_name = row["name"] if row else "Leader"
                        if text.startswith("/start"):
                            reply = f"🫡 أهلاً يا قائد! أنا [{bot_name}] متصل بغرفة القيادة والقاعدة الـ 3D ومستعد لتنفيذ الأوامر فوراً."
                        else:
                            reply = f"🫡 تم استلام أمرك يا فندم بواسطة [{bot_name}] وتسجيله في لوحة العمليات لايف!"
                            if learned:
                                reply += "\n🧠 تم حفظ المعلومة في الميموري الموحد."
                            elif recalled:
                                reply += f"\n🧠 من الميموري: {recalled[0]['content'][:120]}"
                        with db.connect() as conn:
                            conn.execute(
                                "INSERT INTO logs (agent_id, channel, role, content) VALUES (?,?,?,?)",
                                (agent_id, "telegram", "assistant", reply),
                            )
                    except Exception:
                        reply = "🫡 تم استلام أمرك يا فندم في غرفة القيادة!"

                    await client.post(
                        f"https://api.telegram.org/bot{token}/sendMessage",
                        json={"chat_id": chat_id, "text": reply[:4000], "reply_to_message_id": msg.get("message_id")},
                    )
        except asyncio.CancelledError:
            break
        except Exception:
            await asyncio.sleep(6)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = None
    if demo_mode.integrations_enabled():
        task = asyncio.create_task(multi_bot.start_all_bots())
    try:
        yield
    finally:
        if task is not None:
            task.cancel()
            multi_bot.stop_all_bots()


app = FastAPI(title="Khusm AI Corporation — Virtual Headquarters", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
db.init_db()
UPLOADS_DIR = STATIC_DIR / "uploads"
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)


# ---- Supreme Commander Profile ----
@app.get("/api/commander")
def get_commander():
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM commander_profile WHERE id=1").fetchone()
    return dict(row) if row else {"id": 1, "name": "Elmistro", "title": "Chief Executive Officer — Khusm AI Corporation", "avatar_url": ""}


@app.put("/api/commander")
def update_commander(payload: CommanderUpdate):
    fields = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not fields:
        return get_commander()
    with db.connect() as conn:
        sets = ", ".join(f"{k}=?" for k in fields)
        conn.execute(f"UPDATE commander_profile SET {sets}, updated_at=datetime('now') WHERE id=1", tuple(fields.values()))
        row = conn.execute("SELECT * FROM commander_profile WHERE id=1").fetchone()
    return dict(row)


@app.post("/api/commander/avatar")
def upload_commander_avatar(payload: CommanderAvatarUpload):
    m = re.match(r"^data:image/(png|jpeg|jpg|webp|gif);base64,(.+)$", payload.data_url.strip(), re.DOTALL)
    if not m:
        raise HTTPException(status_code=400, detail="Invalid image data URL")
    ext = "jpg" if m.group(1) == "jpeg" else m.group(1)
    raw = base64.b64decode(m.group(2))
    out = UPLOADS_DIR / f"commander.{ext}"
    out.write_bytes(raw)
    url = f"/static/uploads/commander.{ext}"
    with db.connect() as conn:
        conn.execute("UPDATE commander_profile SET avatar_url=?, updated_at=datetime('now') WHERE id=1", (url,))
        row = conn.execute("SELECT * FROM commander_profile WHERE id=1").fetchone()
    return dict(row)


@app.get("/api/health")
def health():
    # In-memory only: Render kills the instance when this check takes >5s,
    # and a Turso round-trip can exceed that on the starved free tier.
    stats = db.get_db_stats()
    with db.connect() as conn:
        leader_row = conn.execute("SELECT name FROM agents WHERE is_leader = 1").fetchone()
    bots = multi_bot.get_bots_status() if demo_mode.integrations_enabled() else []
    return {
        "status": "ok",
        "demo_mode": demo_mode.is_demo_mode(),
        "integrations_enabled": demo_mode.integrations_enabled(),
        "agents": stats["agents"],
        "leader": leader_row["name"] if leader_row else None,
        "bots_running": sum(1 for b in bots if b["running"]),
        "bots_total": len(bots),
    }


@app.get("/api/app-config")
def app_config():
    """Public runtime flags for the dashboard (no secrets)."""
    cfg = demo_mode.app_config_payload()
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM company_settings WHERE id=1").fetchone()
    if row:
        cfg["company_name"] = row["company_name"]
        cfg["ceo_name"] = row["ceo_name"]
        cfg["timezone"] = row["timezone"]
        cfg["logo_url"] = row["logo_url"]
    return cfg


@app.get("/api/company-settings")
def get_company_settings():
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM company_settings WHERE id=1").fetchone()
    return dict(row) if row else {}


@app.put("/api/company-settings")
def update_company_settings(payload: CompanySettingsUpdate):
    fields = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not fields:
        return get_company_settings()
    with db.connect() as conn:
        sets = ", ".join(f"{k}=?" for k in fields)
        conn.execute(
            f"UPDATE company_settings SET {sets}, updated_at=datetime('now') WHERE id=1",
            tuple(fields.values()),
        )
        row = conn.execute("SELECT * FROM company_settings WHERE id=1").fetchone()
    return dict(row)


@app.get("/api/office-time")
def get_office_time():
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM company_settings WHERE id=1").fetchone()
    return office_time.serialize_office_time(dict(row) if row else {})


def _require_integrations():
    if not demo_mode.integrations_enabled():
        raise HTTPException(
            status_code=403,
            detail="External integrations are disabled in Demo Mode. Set INTEGRATIONS_ENABLED=true and KHUSM_DEMO_MODE=false to enable.",
        )


@app.get("/api/bots/status")
def bots_status():
    return multi_bot.get_bots_status()


@app.get("/api/env-check")
def env_check():
    """Safe boolean check of which env vars are set on Render (never exposes secret values)."""
    keys = [
        "LEADER_TELEGRAM_TOKEN", "TELEGRAM_BOT_TOKEN", "COMMANDER_TELEGRAM_USER_ID",
        "TELEGRAM_CONTROL_GROUP_ID", "TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN",
        "BRAIN_TURSO_DATABASE_URL", "BRAIN2_TURSO_DATABASE_URL", "BRAIN_DATABASE_URL",
        "GROQ_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY",
        "DEEPSEEK_API_KEY", "OPENROUTER_API_KEY",
    ]
    return {k: bool(os.getenv(k, "").strip()) for k in keys}


@app.get("/api/providers")
def providers():
    return SUPPORTED_PROVIDERS


# ---- Single DB Stats & Export ----
@app.get("/api/db/stats")
def db_stats():
    return db.get_db_stats()


@app.get("/api/db/export")
def db_export():
    return db.export_db_snapshot()


# ---- Agents ----
def _apply_live_status(rows):
    """Derive each agent's live status from open tasks: 'working' while the
    agent has any working task, else 'idle'. The stored agents.status column
    is never maintained by any code path, so it is computed on read."""
    with db.connect() as conn:
        working = {
            r[0]
            for r in conn.execute(
                "SELECT DISTINCT assignee_agent_id FROM tasks "
                "WHERE status IN ('in_progress','working','new') AND assignee_agent_id IS NOT NULL"
            ).fetchall()
        }
    out = []
    for r in rows:
        d = db.row_to_dict(r)
        d["status"] = "working" if d["id"] in working else "idle"
        out.append(d)
    return out


def _control_group_id() -> str:
    """Control group id: Hub setting first, then env var."""
    with db.connect() as conn:
        hs = conn.execute("SELECT default_group_id FROM hub_settings WHERE id = 1").fetchone()
    gid = (hs["default_group_id"] if hs and hs["default_group_id"] else "").strip()
    return gid or os.getenv("TELEGRAM_CONTROL_GROUP_ID", "").strip()


@app.get("/api/agents")
def list_agents():
    with db.connect() as conn:
        rows = conn.execute("SELECT * FROM agents ORDER BY is_leader DESC, id").fetchall()
    return _apply_live_status(rows)


@app.post("/api/agents", status_code=201)
def create_agent(payload: AgentCreate):
    with db.connect() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO agents (name, role, job_title, employee_type, provider, model, api_key, system_prompt, personality, "
                "telegram_bot_token, telegram_username, fallback_provider, fallback_model, custom_base_url, rank, hall_id) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    payload.name,
                    payload.role,
                    payload.job_title,
                    payload.employee_type,
                    payload.provider,
                    payload.model,
                    payload.api_key,
                    payload.system_prompt,
                    payload.personality,
                    payload.telegram_bot_token,
                    payload.telegram_username,
                    payload.fallback_provider,
                    payload.fallback_model,
                    payload.custom_base_url,
                    payload.rank,
                    payload.hall_id,
                ),
            )
            agent_id = cur.lastrowid
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Could not create agent (name must be unique): {e}")
        row = conn.execute("SELECT * FROM agents WHERE id=?", (agent_id,)).fetchone()
    multi_bot.refresh_agent_summary()
    return db.row_to_dict(row)


@app.get("/api/agents/{agent_id}")
def get_agent(agent_id: int):
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM agents WHERE id=?", (agent_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Agent not found")
    return _apply_live_status([row])[0]


@app.put("/api/agents/{agent_id}")
def update_agent(agent_id: int, payload: AgentUpdate):
    fields = {k: v for k, v in payload.model_dump().items() if v is not None}
    for secret in ("api_key", "telegram_bot_token"):
        if fields.get(secret) == "***":
            fields.pop(secret)
    if not fields:
        return get_agent(agent_id)
    with db.connect() as conn:
        if not conn.execute("SELECT id FROM agents WHERE id=?", (agent_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Agent not found")
        sets = ", ".join(f"{k}=?" for k in fields)
        conn.execute(f"UPDATE agents SET {sets} WHERE id=?", (*fields.values(), agent_id))
        row = conn.execute("SELECT * FROM agents WHERE id=?", (agent_id,)).fetchone()
    multi_bot.refresh_agent_summary()
    return db.row_to_dict(row)


@app.delete("/api/agents/{agent_id}")
def delete_agent(agent_id: int):
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM agents WHERE id=?", (agent_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Agent not found")
        if row["is_leader"]:
            raise HTTPException(status_code=400, detail="Cannot delete the leader. Make another agent leader first.")
        conn.execute("DELETE FROM agents WHERE id=?", (agent_id,))
    multi_bot.refresh_agent_summary()
    return {"deleted": agent_id}


@app.post("/api/agents/{agent_id}/make-leader")
def make_leader(agent_id: int):
    with db.connect() as conn:
        if not db.make_leader(conn, agent_id):
            raise HTTPException(status_code=404, detail="Agent not found")
        conn.execute(
            "INSERT INTO logs (agent_id, channel, role, content) VALUES (?,?,?,?)",
            (agent_id, "dashboard", "system", "Agent was set as leader (previous leader unset)."),
        )
        row = conn.execute("SELECT * FROM agents WHERE id=?", (agent_id,)).fetchone()
    multi_bot.refresh_agent_summary()
    return db.row_to_dict(row)


# ---- Unified Memory Vault & Multi-Brain Federation ----
@app.get("/api/brain/summary")
def brain_summary():
    s = memory.get_brain_summary()
    s["nodes"] = memory.get_brain_nodes()
    return s


@app.get("/api/brain/nodes")
def brain_nodes():
    return memory.get_brain_nodes()


# ---- Skills & Playbooks Brain (Turso #3) ----
@app.get("/api/skills")
def get_skills():
    return skills_engine.list_skills()


@app.post("/api/skills", status_code=201)
def create_skill(payload: dict):
    name = (payload.get("name") or "").strip()
    instructions = (payload.get("instructions") or "").strip()
    if not name or not instructions:
        raise HTTPException(status_code=400, detail="name and instructions are required")
    try:
        return skills_engine.add_skill(
            name=name,
            instructions=instructions,
            category=payload.get("category", "general"),
            triggers=payload.get("triggers", ""),
        )
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.put("/api/skills/{skill_id}")
def edit_skill(skill_id: int, payload: dict):
    res = skills_engine.update_skill(skill_id, **payload)
    if not res:
        raise HTTPException(status_code=404, detail="Skill not found")
    return res


@app.delete("/api/skills/{skill_id}")
def remove_skill(skill_id: int):
    if not skills_engine.delete_skill(skill_id):
        raise HTTPException(status_code=404, detail="Skill not found")
    return {"deleted": skill_id}


@app.get("/api/memory")
def get_memory(q: Optional[str] = None, scope: Optional[str] = None, agent_id: Optional[int] = None, limit: int = 100):
    if q and q.strip():
        return memory.search_memory(q.strip(), agent_id=agent_id, scope=scope, limit=limit)
    return memory.list_memories(scope=scope, agent_id=agent_id, limit=limit)


@app.post("/api/memory", status_code=201)
def create_memory(payload: MemoryCreate):
    return memory.add_memory(
        content=payload.content,
        scope=payload.scope,
        agent_id=payload.agent_id,
        category=payload.category,
        tags=payload.tags,
        importance=payload.importance,
    )


@app.put("/api/memory/{memory_id}")
def edit_memory(memory_id: int, payload: MemoryUpdate):
    updated = memory.update_memory(memory_id, **payload.model_dump())
    if not updated:
        raise HTTPException(status_code=404, detail="Memory item not found")
    return updated


@app.delete("/api/memory/{memory_id}")
def remove_memory(memory_id: int):
    if not memory.delete_memory(memory_id):
        raise HTTPException(status_code=404, detail="Memory item not found")
    return {"deleted": memory_id}


# ---- Tasks (Attention Board / Kanban) ----
@app.get("/api/tasks")
def list_tasks():
    with db.connect() as conn:
        rows = conn.execute(
            "SELECT t.*, a.name AS assignee_name FROM tasks t "
            "LEFT JOIN agents a ON a.id = t.assignee_agent_id ORDER BY t.id DESC"
        ).fetchall()
    return [dict(r) for r in rows]


@app.post("/api/tasks", status_code=201)
def create_task(payload: TaskCreate):
    with db.connect() as conn:
        cur = conn.execute(
            "INSERT INTO tasks (title, description, status, assignee_agent_id, priority, due_date, department, project, required_deliverable) "
            "VALUES (?,?,?,?,?,?,?,?,?)",
            (
                payload.title,
                payload.description,
                payload.status,
                payload.assignee_agent_id,
                payload.priority,
                payload.due_date,
                payload.department,
                payload.project,
                payload.required_deliverable,
            ),
        )
        row = conn.execute(
            "SELECT t.*, a.name AS assignee_name FROM tasks t "
            "LEFT JOIN agents a ON a.id = t.assignee_agent_id WHERE t.id=?",
            (cur.lastrowid,),
        ).fetchone()
    return dict(row)


@app.patch("/api/tasks/{task_id}")
def update_task(task_id: int, payload: TaskUpdate):
    fields = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not fields:
        raise HTTPException(status_code=400, detail="Nothing to update")
    with db.connect() as conn:
        if not conn.execute("SELECT id FROM tasks WHERE id=?", (task_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Task not found")
        if fields.get("assignee_agent_id") is not None and not conn.execute(
            "SELECT id FROM agents WHERE id=?", (fields["assignee_agent_id"],)
        ).fetchone():
            raise HTTPException(status_code=400, detail="Assignee agent not found")
        sets = ", ".join(f"{k}=?" for k in fields)
        conn.execute(f"UPDATE tasks SET {sets} WHERE id=?", (*fields.values(), task_id))
        row = conn.execute(
            "SELECT t.*, a.name AS assignee_name FROM tasks t "
            "LEFT JOIN agents a ON a.id = t.assignee_agent_id WHERE t.id=?",
            (task_id,),
        ).fetchone()
    return dict(row)


@app.get("/api/tasks/{task_id}/handovers")
def list_task_handovers(task_id: int):
    with db.connect() as conn:
        rows = conn.execute(
            "SELECT h.*, fa.name AS from_name, ta.name AS to_name FROM task_handovers h "
            "LEFT JOIN agents fa ON fa.id = h.from_agent_id "
            "LEFT JOIN agents ta ON ta.id = h.to_agent_id "
            "WHERE h.task_id=? ORDER BY h.id DESC",
            (task_id,),
        ).fetchall()
    return [dict(r) for r in rows]


@app.post("/api/tasks/{task_id}/handover", status_code=201)
def handover_task(task_id: int, payload: TaskHandoverCreate):
    with db.connect() as conn:
        task = conn.execute("SELECT * FROM tasks WHERE id=?", (task_id,)).fetchone()
        if not task:
            raise HTTPException(status_code=404, detail="Task not found")
        target = conn.execute("SELECT id FROM agents WHERE id=?", (payload.to_agent_id,)).fetchone()
        if not target:
            raise HTTPException(status_code=400, detail="Target employee not found")
        from_id = task["assignee_agent_id"]
        conn.execute(
            "INSERT INTO task_handovers (task_id, from_agent_id, to_agent_id, delivered_output, next_action) VALUES (?,?,?,?,?)",
            (task_id, from_id, payload.to_agent_id, payload.delivered_output, payload.next_action),
        )
        conn.execute(
            "UPDATE tasks SET assignee_agent_id=?, status='new' WHERE id=?",
            (payload.to_agent_id, task_id),
        )
        row = conn.execute(
            "SELECT t.*, a.name AS assignee_name FROM tasks t "
            "LEFT JOIN agents a ON a.id = t.assignee_agent_id WHERE t.id=?",
            (task_id,),
        ).fetchone()
    return dict(row)


@app.delete("/api/tasks/{task_id}")
def delete_task(task_id: int):
    with db.connect() as conn:
        if not conn.execute("SELECT id FROM tasks WHERE id=?", (task_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Task not found")
        conn.execute("DELETE FROM tasks WHERE id=?", (task_id,))
    return {"deleted": task_id}


@app.post("/api/tasks/{task_id}/dispatch")
async def dispatch_task(task_id: int):
    """Send a task to the Telegram control group via the assignee's bot, then
    execute it in the background (orchestrator) — the result is posted back
    to the group and the task is marked done/failed with the result stored."""
    _require_integrations()
    with db.connect() as conn:
        row = conn.execute(
            "SELECT t.*, a.name AS assignee_name, a.telegram_bot_token, a.telegram_username "
            "FROM tasks t LEFT JOIN agents a ON a.id = t.assignee_agent_id WHERE t.id=?",
            (task_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Task not found")
    if not row["assignee_agent_id"]:
        raise HTTPException(status_code=400, detail="Task has no assignee — assign an employee first")
    token = (row["telegram_bot_token"] or "").strip()
    if not token or token == "***":
        raise HTTPException(status_code=400, detail=f"Assignee {row['assignee_name']} has no Telegram bot token")
    group_id = _control_group_id()
    if not group_id:
        raise HTTPException(status_code=400, detail="Control group id is not configured (TELEGRAM_CONTROL_GROUP_ID)")
    text = f"🎖️ مهمة جديدة لـ [{row['assignee_name']}]:\n{row['title']}"
    if (row["description"] or "").strip():
        text += f"\n{row['description']}"
    sent = await multi_bot.send_via_bot(token, group_id, text)
    if not sent.get("ok"):
        raise HTTPException(status_code=502, detail=f"Telegram refused to send: {sent.get('description', 'unknown error')}")
    bot_username = row["telegram_username"] or ""
    with db.connect() as conn:
        conn.execute("UPDATE tasks SET status='in_progress' WHERE id=?", (task_id,))
        conn.execute(
            "INSERT INTO logs (agent_id, channel, role, content) VALUES (?,?,?,?)",
            (row["assignee_agent_id"], "telegram", "assistant", text),
        )
        multi_bot.insert_group_message(conn, agent_id=row["assignee_agent_id"],
                                       bot_username=bot_username,
                                       direction="OUT", chat_id=group_id,
                                       sender_name="Dashboard", text=text)
        row = conn.execute(
            "SELECT t.*, a.name AS assignee_name FROM tasks t "
            "LEFT JOIN agents a ON a.id = t.assignee_agent_id WHERE t.id=?",
            (task_id,),
        ).fetchone()
    exec_text = row["title"] + (f"\n{row['description']}" if (row["description"] or "").strip() else "")
    multi_bot.schedule_task_execution(task_id, row["assignee_agent_id"], exec_text,
                                      token, group_id,
                                      bot_username=bot_username)
    return dict(row)


# ---- Logs / messages ----
@app.get("/api/logs")
def list_logs(limit: int = 100, channel: Optional[str] = None):
    with db.connect() as conn:
        if channel and channel != "all":
            rows = conn.execute(
                "SELECT l.*, a.name AS agent_name FROM logs l LEFT JOIN agents a ON a.id=l.agent_id "
                "WHERE l.channel=? ORDER BY l.id DESC LIMIT ?",
                (channel, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT l.*, a.name AS agent_name FROM logs l LEFT JOIN agents a ON a.id=l.agent_id "
                "ORDER BY l.id DESC LIMIT ?",
                (limit,),
            ).fetchall()
    return [dict(r) for r in reversed(rows)]


@app.post("/api/logs", status_code=201)
def create_log(payload: LogCreate):
    with db.connect() as conn:
        cur = conn.execute(
            "INSERT INTO logs (agent_id, session_id, channel, role, content) VALUES (?,?,?,?,?)",
            (payload.agent_id, payload.session_id, payload.channel, payload.role, payload.content),
        )
        row = conn.execute("SELECT * FROM logs WHERE id=?", (cur.lastrowid,)).fetchone()
    return dict(row)


# ---- Approvals ----
@app.get("/api/approvals")
def list_approvals():
    with db.connect() as conn:
        rows = conn.execute(
            "SELECT ap.*, a.name AS agent_name FROM approvals ap "
            "LEFT JOIN agents a ON a.id = ap.agent_id ORDER BY ap.id DESC"
        ).fetchall()
    return [dict(r) for r in rows]


@app.post("/api/approvals", status_code=201)
def create_approval(payload: ApprovalCreate):
    with db.connect() as conn:
        cur = conn.execute(
            "INSERT INTO approvals (title, description, agent_id) VALUES (?,?,?)",
            (payload.title, payload.description, payload.agent_id),
        )
        row = conn.execute("SELECT * FROM approvals WHERE id=?", (cur.lastrowid,)).fetchone()
    return dict(row)


def _set_approval(approval_id: int, status: str):
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM approvals WHERE id=?", (approval_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Approval not found")
        conn.execute("UPDATE approvals SET status=? WHERE id=?", (status, approval_id))
        row = conn.execute("SELECT * FROM approvals WHERE id=?", (approval_id,)).fetchone()
    return dict(row)


@app.post("/api/approvals/{approval_id}/approve")
def approve(approval_id: int):
    return _set_approval(approval_id, "approved")


@app.post("/api/approvals/{approval_id}/reject")
def reject(approval_id: int):
    return _set_approval(approval_id, "rejected")


# ---- Chat (Leader-first Orchestrator) ----
@app.post("/api/chat")
async def chat(payload: ChatRequest):
    try:
        res = await orchestrator.run_turn(
            message=payload.message,
            agent_id=payload.agent_id,
            channel=payload.channel,
            session_id=payload.session_id,
            verify=payload.verify,
        )
        salute_ids = [res["agent"]["id"]] if res.get("agent") else []
        res["salute_agents"] = salute_ids
        return res
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.get("/api/usage")
def usage():
    with db.connect() as conn:
        rows = conn.execute(
            "SELECT a.name AS agent, u.provider, u.model, SUM(u.tokens) AS tokens, "
            "ROUND(SUM(u.cost_usd), 6) AS cost_usd, COUNT(*) AS calls "
            "FROM usage u LEFT JOIN agents a ON a.id=u.agent_id GROUP BY u.agent_id, u.provider, u.model"
        ).fetchall()
    return [dict(r) for r in rows]


# ---- Multi-Hall 3D Base ----
@app.get("/api/halls")
def list_halls():
    with db.connect() as conn:
        rows = conn.execute(
            "SELECT h.*, (SELECT COUNT(*) FROM agents a WHERE a.hall_id = h.id) AS employee_count "
            "FROM halls h ORDER BY h.id"
        ).fetchall()
    return [dict(r) for r in rows]


@app.post("/api/halls", status_code=201)
def create_hall(payload: HallCreate):
    with db.connect() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO halls (name, name_ar, icon, accent_color, description) VALUES (?,?,?,?,?)",
                (payload.name, payload.name_ar or payload.name, payload.icon, payload.accent_color, payload.description),
            )
            row = conn.execute("SELECT * FROM halls WHERE id=?", (cur.lastrowid,)).fetchone()
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Could not create hall: {e}")
    return dict(row)


# ---- Merged Telegram Accounts & Bots Hub ----
@app.get("/api/telegram-hub/accounts")
def list_tg_accounts():
    with db.connect() as conn:
        rows = conn.execute("SELECT * FROM telegram_accounts ORDER BY id DESC").fetchall()
    return [db.row_to_dict(r) for r in rows]


@app.post("/api/telegram-hub/accounts", status_code=201)
def create_tg_account(payload: TelegramAccountCreate):
    _require_integrations()
    with db.connect() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO telegram_accounts (label, phone, username, encrypted_session, status) VALUES (?,?,?,?,?)",
                (payload.label, payload.phone, payload.username, payload.encrypted_session, "ACTIVE"),
            )
            row = conn.execute("SELECT * FROM telegram_accounts WHERE id=?", (cur.lastrowid,)).fetchone()
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Could not add Telegram account: {e}")
    return db.row_to_dict(row)


@app.delete("/api/telegram-hub/accounts/{acc_id}")
def delete_tg_account(acc_id: int):
    with db.connect() as conn:
        conn.execute("DELETE FROM telegram_accounts WHERE id=?", (acc_id,))
    return {"deleted": acc_id}


@app.get("/api/telegram-hub/bots")
def list_tg_bots():
    with db.connect() as conn:
        rows = conn.execute(
            "SELECT b.*, a.name AS agent_name, acc.label AS account_label "
            "FROM telegram_bots b "
            "LEFT JOIN agents a ON a.id = b.agent_id "
            "LEFT JOIN telegram_accounts acc ON acc.id = b.account_id "
            "ORDER BY b.id DESC"
        ).fetchall()
    return [db.row_to_dict(r) for r in rows]


@app.post("/api/telegram-hub/bots", status_code=201)
def create_tg_bot(payload: TelegramBotCreate):
    _require_integrations()
    with db.connect() as conn:
        cur = conn.execute(
            "INSERT INTO telegram_bots (account_id, agent_id, name, username, encrypted_token, group_chat_id, auto_reply) "
            "VALUES (?,?,?,?,?,?,?)",
            (payload.account_id, payload.agent_id, payload.name, payload.username,
             payload.encrypted_token, payload.group_chat_id, 1 if payload.auto_reply else 0),
        )
        # Also sync token onto linked soldier if agent_id is provided
        if payload.agent_id and payload.encrypted_token:
            conn.execute(
                "UPDATE agents SET telegram_bot_token=?, telegram_username=? WHERE id=?",
                (payload.encrypted_token, payload.username, payload.agent_id),
            )
        row = conn.execute("SELECT * FROM telegram_bots WHERE id=?", (cur.lastrowid,)).fetchone()
    return db.row_to_dict(row)


@app.post("/api/telegram-hub/bots/{bot_id}/verify")
async def verify_tg_bot(bot_id: int):
    _require_integrations()
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM telegram_bots WHERE id=?", (bot_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Bot not found")
    res = await telegram_hub.verify_telegram_bot_token(row["encrypted_token"])
    with db.connect() as conn:
        conn.execute(
            "UPDATE telegram_bots SET status=?, username=COALESCE(NULLIF(?,''), username) WHERE id=?",
            ("VERIFIED" if res.get("ok") else "ERROR", res.get("username", ""), bot_id),
        )
    return res


@app.delete("/api/telegram-hub/bots/{bot_id}")
def delete_tg_bot(bot_id: int):
    with db.connect() as conn:
        conn.execute("DELETE FROM telegram_bots WHERE id=?", (bot_id,))
    return {"deleted": bot_id}


@app.get("/api/telegram-hub/settings")
def get_hub_settings():
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM hub_settings WHERE id=1").fetchone()
    return db.row_to_dict(row) if row else {}


@app.get("/api/telegram-hub/messages")
def list_group_messages(limit: int = 50):
    """Group feed: newest-first telegram_messages, returned oldest-first
    (like /api/logs) so the UI renders them in conversation order."""
    with db.connect() as conn:
        rows = conn.execute(
            "SELECT m.*, a.name AS agent_name FROM telegram_messages m "
            "LEFT JOIN agents a ON a.id = m.agent_id ORDER BY m.id DESC LIMIT ?",
            (max(1, min(limit, 200)),),
        ).fetchall()
    return [dict(r) for r in reversed(rows)]


@app.post("/api/telegram-hub/send")
async def send_group_message(payload: TelegramSendRequest):
    """Send a message to the control group via one agent's bot, and record it
    in the group feed."""
    _require_integrations()
    text = (payload.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Message text is required")
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM agents WHERE id=?", (payload.agent_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Agent not found")
    token = (row["telegram_bot_token"] or "").strip()
    if not token or token == "***":
        raise HTTPException(status_code=400, detail=f"Agent {row['name']} has no Telegram bot token")
    group_id = _control_group_id()
    if not group_id:
        raise HTTPException(status_code=400, detail="Control group id is not configured (TELEGRAM_CONTROL_GROUP_ID)")
    sent = await multi_bot.send_via_bot(token, group_id, text)
    if not sent.get("ok"):
        raise HTTPException(status_code=502, detail=f"Telegram refused to send: {sent.get('description', 'unknown error')}")
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO logs (agent_id, channel, role, content) VALUES (?,?,?,?)",
            (payload.agent_id, "telegram", "assistant", text),
        )
        multi_bot.insert_group_message(conn, agent_id=payload.agent_id,
                                       bot_username=row["telegram_username"] or "",
                                       direction="OUT", chat_id=group_id,
                                       sender_name="Dashboard", text=text)
    return {"ok": True, "message_id": (sent.get("result") or {}).get("message_id")}


@app.put("/api/telegram-hub/settings")
def update_hub_settings(payload: HubSettingsUpdate):
    fields = {k: v for k, v in payload.model_dump().items() if v is not None and v != "***"}
    if fields:
        with db.connect() as conn:
            sets = ", ".join(f"{k}=?" for k in fields)
            conn.execute(f"UPDATE hub_settings SET {sets} WHERE id=1", tuple(fields.values()))
    return get_hub_settings()


# ---- Direct Tool Login & Connections Center ----
@app.get("/api/connections")
def list_connections():
    with db.connect() as conn:
        rows = conn.execute("SELECT * FROM tool_connections ORDER BY id DESC").fetchall()
    return [db.row_to_dict(r) for r in rows]


@app.post("/api/connections", status_code=201)
def create_connection(payload: ToolConnectionCreate):
    with db.connect() as conn:
        cur = conn.execute(
            "INSERT INTO tool_connections (tool_id, name, auth_type, secret_value, base_url, status) VALUES (?,?,?,?,?,?)",
            (payload.tool_id, payload.name, payload.auth_type, payload.secret_value, payload.base_url, "connected"),
        )
        row = conn.execute("SELECT * FROM tool_connections WHERE id=?", (cur.lastrowid,)).fetchone()
    return db.row_to_dict(row)


@app.post("/api/connections/{conn_id}/verify")
async def verify_connection(conn_id: int):
    _require_integrations()
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM tool_connections WHERE id=?", (conn_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Connection not found")
    res = await telegram_hub.verify_tool_connection(dict(row))
    status = "verified" if res.get("ok") else "error"
    with db.connect() as conn:
        conn.execute(
            "UPDATE tool_connections SET status=?, last_verified_at=datetime('now') WHERE id=?",
            (status, conn_id),
        )
    return res


@app.delete("/api/connections/{conn_id}")
def delete_connection(conn_id: int):
    with db.connect() as conn:
        conn.execute("DELETE FROM tool_connections WHERE id=?", (conn_id,))
    return {"deleted": conn_id}


# ---- Dashboard (static) ----
if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
def index():
    return FileResponse(STATIC_DIR / "index.html")
