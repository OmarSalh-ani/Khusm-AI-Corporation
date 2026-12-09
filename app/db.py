"""SQLite single-database storage for the Unified Agent Office.

One SQLite database (`office.db`) with WAL mode + FTS5 holds:
- agents (with single-leader invariant + quota relay fallback columns)
- sessions
- memory_items + memory_fts (unified shared + per-agent memory)
- tasks (Attention Board: waiting/working/done/failed)
- logs (dashboard + telegram + system)
- approvals (pending/approved/rejected)
- usage (tokens + estimated USD cost)
"""
import os
import sqlite3
import threading
from pathlib import Path

from app import khusm_seed
from app.migrations import migrate_tasks_workflow

try:
    import libsql_experimental as libsql
except ImportError:
    libsql = None

DB_PATH = Path(__file__).resolve().parent.parent / "office.db"

_lock = threading.Lock()

class _ConnectionCtx:
    """Context-manager wrapper for DB connections.

    ``sqlite3.Connection`` supports ``with conn:`` but the libsql
    (Turso) connection does not, so ``with connect() as conn:`` crashed
    at startup once TURSO_* env vars were set. Wrapping both kinds
    keeps every call site working unchanged.
    """
    def __init__(self, conn):
        self._conn = conn
    def __enter__(self):
        return self
    def __exit__(self, exc_type, exc, tb):
        try:
            if exc_type is None:
                self._conn.commit()
            else:
                self._conn.rollback()
        except Exception:
            pass
    def __getattr__(self, name):
        return getattr(self._conn, name)
    def __setattr__(self, name, value):
        if name == "_conn":
            object.__setattr__(self, name, value)
        else:
            setattr(self._conn, name, value)

    def execute(self, *args, **kwargs):
        return _Cursor(self._conn.execute(*args, **kwargs))

    def close(self):
        self._conn.close()


class _Row:
    """Minimal sqlite3.Row stand-in.

    libsql rows do not provide ``.keys()``, so ``dict(row)`` fails on
    them. This supports index access, name access, ``.keys()`` and
    iteration, exactly like ``sqlite3.Row``.
    """

    def __init__(self, columns, values):
        self._columns = list(columns)
        self._values = tuple(values)

    def keys(self):
        return list(self._columns)

    def __getitem__(self, key):
        if isinstance(key, str):
            return self._values[self._columns.index(key)]
        return self._values[key]

    def __iter__(self):
        return iter(self._values)

    def __len__(self):
        return len(self._values)


class _Cursor:
    """Wraps a DB-API cursor so fetched rows behave like sqlite3.Row."""

    def __init__(self, cursor):
        self._cursor = cursor

    @property
    def description(self):
        return getattr(self._cursor, "description", None)

    def _convert(self, row):
        if row is None:
            return None
        desc = getattr(self._cursor, "description", None)
        if not desc:
            return row
        columns = [d[0] for d in desc]
        return _Row(columns, row)

    def fetchone(self):
        return self._convert(self._cursor.fetchone())

    def fetchall(self):
        return [self._convert(r) for r in self._cursor.fetchall()]

    def fetchmany(self, size=None):
        if size is None:
            rows = self._cursor.fetchmany()
        else:
            rows = self._cursor.fetchmany(size)
        return [self._convert(r) for r in rows]

    def __iter__(self):
        for row in self._cursor:
            yield self._convert(row)

    def __getattr__(self, name):
        return getattr(self._cursor, name)


def connect() -> sqlite3.Connection:
    turso_url = os.getenv("TURSO_DATABASE_URL", "").strip()
    turso_token = os.getenv("TURSO_AUTH_TOKEN", "").strip()
    if turso_url and turso_token and libsql is not None:
        conn = libsql.connect(str(DB_PATH), sync_url=turso_url, auth_token=turso_token)
        try:
            conn.sync()
        except Exception:
            pass
        return _ConnectionCtx(conn)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA busy_timeout = 5000")
    conn.execute("PRAGMA foreign_keys = ON")
    return _ConnectionCtx(conn)


def _ensure_column(conn: sqlite3.Connection, table: str, col: str, ddl: str) -> None:
    cols = {r[1] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if col not in cols:
        try:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")
        except Exception as e:
            # Turso/libsql may not report the column via PRAGMA even
            # though it exists; a duplicate-column error is harmless.
            if "duplicate column" not in str(e).lower():
                raise


def init_db() -> None:
    with _lock, connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS halls (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                name_ar TEXT NOT NULL DEFAULT '',
                icon TEXT NOT NULL DEFAULT '🏛️',
                accent_color TEXT NOT NULL DEFAULT '#22c55e',
                description TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS agents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                role TEXT NOT NULL DEFAULT 'assistant',
                provider TEXT NOT NULL DEFAULT 'telegram',
                model TEXT NOT NULL DEFAULT '',
                api_key TEXT NOT NULL DEFAULT '',
                system_prompt TEXT NOT NULL DEFAULT '',
                personality TEXT NOT NULL DEFAULT '',
                telegram_bot_token TEXT NOT NULL DEFAULT '',
                telegram_username TEXT NOT NULL DEFAULT '',
                fallback_provider TEXT NOT NULL DEFAULT '',
                fallback_model TEXT NOT NULL DEFAULT '',
                custom_base_url TEXT NOT NULL DEFAULT '',
                rank TEXT NOT NULL DEFAULT 'Captain',
                hall_id INTEGER REFERENCES halls(id) ON DELETE SET NULL,
                is_leader INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'idle',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL DEFAULT 'Default Session',
                channel TEXT NOT NULL DEFAULT 'dashboard',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'waiting'
                    CHECK (status IN ('waiting','working','done','failed')),
                assignee_agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
                result TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
                session_id INTEGER REFERENCES sessions(id) ON DELETE SET NULL,
                channel TEXT NOT NULL DEFAULT 'dashboard',
                role TEXT NOT NULL DEFAULT 'system',
                content TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS approvals (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
                status TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','approved','rejected')),
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS usage (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
                provider TEXT NOT NULL DEFAULT '',
                model TEXT NOT NULL DEFAULT '',
                tokens INTEGER NOT NULL DEFAULT 0,
                cost_usd REAL NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS commander_profile (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                name TEXT NOT NULL DEFAULT 'Elmistro',
                title TEXT NOT NULL DEFAULT 'Chief Executive Officer — Khusm AI Corporation',
                avatar_url TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS company_settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                company_name TEXT NOT NULL DEFAULT 'Khusm AI Corporation',
                logo_url TEXT NOT NULL DEFAULT '',
                ceo_name TEXT NOT NULL DEFAULT 'Elmistro',
                timezone TEXT NOT NULL DEFAULT 'Africa/Cairo',
                demo_seed_version INTEGER NOT NULL DEFAULT 0,
                branding_json TEXT NOT NULL DEFAULT '{}',
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS telegram_accounts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                label TEXT NOT NULL,
                phone TEXT NOT NULL UNIQUE,
                username TEXT NOT NULL DEFAULT '',
                encrypted_session TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'DISCONNECTED',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS telegram_bots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                account_id INTEGER REFERENCES telegram_accounts(id) ON DELETE SET NULL,
                agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
                name TEXT NOT NULL,
                username TEXT NOT NULL DEFAULT '',
                encrypted_token TEXT NOT NULL DEFAULT '',
                group_chat_id TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'ACTIVE',
                auto_reply INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS telegram_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                bot_id INTEGER REFERENCES telegram_bots(id) ON DELETE CASCADE,
                account_id INTEGER REFERENCES telegram_accounts(id) ON DELETE CASCADE,
                agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
                bot_username TEXT NOT NULL DEFAULT '',
                direction TEXT NOT NULL DEFAULT 'IN',
                chat_id TEXT NOT NULL DEFAULT '',
                sender_name TEXT NOT NULL DEFAULT '',
                text TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS telegram_offsets (
                bot_username TEXT PRIMARY KEY,
                last_update_id INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS hub_settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                telegram_api_id TEXT NOT NULL DEFAULT '',
                telegram_api_hash TEXT NOT NULL DEFAULT '',
                broadcast_delay_sec REAL NOT NULL DEFAULT 4.0,
                default_group_id TEXT NOT NULL DEFAULT ''
            );
            CREATE TABLE IF NOT EXISTS tool_connections (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tool_id TEXT NOT NULL,
                name TEXT NOT NULL,
                auth_type TEXT NOT NULL DEFAULT 'api_key',
                secret_value TEXT NOT NULL DEFAULT '',
                base_url TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'connected',
                last_verified_at TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS memory_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                scope TEXT NOT NULL DEFAULT 'global'
                    CHECK (scope IN ('global','agent','session')),
                agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
                category TEXT NOT NULL DEFAULT 'general',
                content TEXT NOT NULL,
                tags TEXT NOT NULL DEFAULT '',
                importance INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            """
        )

        # Safe forward migrations for existing databases
        _ensure_column(conn, "agents", "fallback_provider", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(conn, "agents", "fallback_model", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(conn, "agents", "custom_base_url", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(conn, "agents", "rank", "TEXT NOT NULL DEFAULT 'Captain'")
        _ensure_column(conn, "agents", "hall_id", "INTEGER REFERENCES halls(id) ON DELETE SET NULL")
        _ensure_column(conn, "logs", "session_id", "INTEGER REFERENCES sessions(id) ON DELETE SET NULL")
        _ensure_column(conn, "tasks", "result", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(conn, "tasks", "priority", "TEXT NOT NULL DEFAULT 'normal'")
        _ensure_column(conn, "tasks", "due_date", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(conn, "tasks", "department", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(conn, "tasks", "project", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(conn, "agents", "employee_type", "TEXT NOT NULL DEFAULT 'simulated'")
        _ensure_column(conn, "agents", "job_title", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(conn, "agents", "appearance_json", "TEXT NOT NULL DEFAULT '{}'")
        _ensure_column(conn, "tasks", "required_deliverable", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(conn, "halls", "capacity", "INTEGER NOT NULL DEFAULT 8")
        _ensure_column(conn, "company_settings", "office_time_mode", "TEXT NOT NULL DEFAULT 'realtime'")
        _ensure_column(conn, "company_settings", "office_time_offset_sec", "INTEGER NOT NULL DEFAULT 0")
        _ensure_column(conn, "company_settings", "office_time_speed", "REAL NOT NULL DEFAULT 1.0")
        _ensure_column(conn, "company_settings", "graphics_quality", "TEXT NOT NULL DEFAULT 'high'")
        migrate_tasks_workflow(conn)
        _ensure_column(conn, "telegram_messages", "agent_id", "INTEGER REFERENCES agents(id) ON DELETE SET NULL")
        _ensure_column(conn, "telegram_messages", "bot_username", "TEXT NOT NULL DEFAULT ''")
        conn.execute(
            "INSERT OR IGNORE INTO commander_profile (id, name, title, avatar_url) "
            "VALUES (1, 'Elmistro', 'Chief Executive Officer — Khusm AI Corporation', '')"
        )
        conn.execute("INSERT OR IGNORE INTO hub_settings (id) VALUES (1)")
        khusm_seed.ensure_company_settings(conn)
        khusm_seed.ensure_khusm_departments(conn)
        khusm_seed.ensure_khusm_commander(conn)

        # Auto-sync Telegram bot tokens from env vars (survives Render Free restarts)
        leader_tok = (os.getenv("LEADER_TELEGRAM_TOKEN", "") or os.getenv("TELEGRAM_BOT_TOKEN", "")).strip()
        if leader_tok:
            conn.execute(
                "UPDATE agents SET telegram_bot_token = ? WHERE is_leader = 1 AND telegram_bot_token = ''",
                (leader_tok,),
            )
        for env_key, where_sql, params in (
            ("RESEARCHER_TELEGRAM_TOKEN", "name = ?", ("Researcher",)),
            ("WRITER_TELEGRAM_TOKEN", "name = ?", ("Writer",)),
        ):
            tok = os.getenv(env_key, "").strip()
            if tok:
                conn.execute(
                    f"UPDATE agents SET telegram_bot_token = ? WHERE {where_sql} AND telegram_bot_token = ''",
                    (tok, *params),
                )

        # FTS5 full-text index for Unified Memory
        try:
            conn.executescript(
                """
                CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
                    content, tags, category,
                    content='memory_items', content_rowid='id'
                );
                CREATE TRIGGER IF NOT EXISTS memory_ai AFTER INSERT ON memory_items BEGIN
                    INSERT INTO memory_fts(rowid, content, tags, category)
                    VALUES (new.id, new.content, new.tags, new.category);
                END;
                CREATE TRIGGER IF NOT EXISTS memory_ad AFTER DELETE ON memory_items BEGIN
                    INSERT INTO memory_fts(memory_fts, rowid, content, tags, category)
                    VALUES ('delete', old.id, old.content, old.tags, old.category);
                END;
                CREATE TRIGGER IF NOT EXISTS memory_au AFTER UPDATE ON memory_items BEGIN
                    INSERT INTO memory_fts(memory_fts, rowid, content, tags, category)
                    VALUES ('delete', old.id, old.content, old.tags, old.category);
                    INSERT INTO memory_fts(rowid, content, tags, category)
                    VALUES (new.id, new.content, new.tags, new.category);
                END;
                """
            )
        except Exception:
            # SQLite built without FTS5; memory.py falls back to LIKE search.
            pass

        # Seed a demo leader + two specialists + initial unified memory only on a fresh DB.
        count = conn.execute("SELECT COUNT(*) FROM agents").fetchone()[0]
        if count == 0:
            conn.execute(
                "INSERT INTO agents (name, role, job_title, employee_type, provider, model, system_prompt, personality, is_leader, telegram_bot_token, rank, hall_id) "
                "VALUES (?,?,?,?,?,?,?,?,1,?,?,?)",
                ("Elmistro", "Chief Executive — strategic oversight and approvals",
                 "Chief Executive Officer", "human", "demo", "",
                 "You are the CEO of Khusm AI Corporation. Prioritise clarity, delegate to department leads, and track outcomes in the task board.",
                 "Visionary, calm, decisive.", leader_tok, "CEO",
                 conn.execute("SELECT id FROM halls WHERE name='Executive Office'").fetchone()[0]),
            )
            conn.execute(
                "INSERT INTO agents (name, role, job_title, employee_type, provider, model, system_prompt, personality, rank, hall_id) "
                "VALUES (?,?,?,?,?,?,?,?,?,?)",
                ("Sara Hassan", "Claims operations lead",
                 "Claims Manager", "simulated", "demo", "",
                 "You coordinate claims processing workflows and escalations.",
                 "Empathetic, detail-oriented.", "Manager",
                 conn.execute("SELECT id FROM halls WHERE name='Claims'").fetchone()[0]),
            )
            conn.execute(
                "INSERT INTO agents (name, role, job_title, employee_type, provider, model, system_prompt, personality, rank, hall_id) "
                "VALUES (?,?,?,?,?,?,?,?,?,?)",
                ("Omar Nabil", "Software delivery",
                 "Senior Software Engineer", "simulated", "demo", "",
                 "You build and maintain internal platforms including this virtual headquarters.",
                 "Pragmatic, collaborative.", "Engineer",
                 conn.execute("SELECT id FROM halls WHERE name='Software Engineering'").fetchone()[0]),
            )
            conn.execute(
                "INSERT INTO memory_items (scope, category, content, tags, importance) "
                "VALUES ('global', 'office', 'Khusm AI Corporation runs locally in Demo Mode: tasks, employees, and the 3D HQ work without external API credentials.', 'khusm,demo,office', 3)"
            )
            conn.execute(
                "INSERT INTO logs (channel, role, content) VALUES ('dashboard','system','Khusm AI Corporation demo data seeded. Integrations remain disabled until explicitly configured.')"
            )

        # Assign halls AFTER agents exist (fresh seeds and existing DBs alike).
        # Previously these UPDATEs ran inside the halls-seed block, before the
        # agents-seed block above, so they never matched anything and every
        # agent kept hall_id NULL.
        exec_hall = conn.execute("SELECT id FROM halls WHERE name='Executive Office'").fetchone()
        eng_hall = conn.execute("SELECT id FROM halls WHERE name='Software Engineering'").fetchone()
        if exec_hall:
            conn.execute("UPDATE agents SET hall_id = ? WHERE hall_id IS NULL AND is_leader = 1", (exec_hall[0],))
        if eng_hall:
            conn.execute("UPDATE agents SET hall_id = ? WHERE hall_id IS NULL AND name IN ('Writer','Omar Nabil')", (eng_hall[0],))


def row_to_dict(row):
    if row is None:
        return None
    d = dict(row)
    for key in ("api_key", "telegram_bot_token", "encrypted_token", "encrypted_session", "secret_value", "telegram_api_hash"):
        if key in d:
            if d.get(key):
                d[key + "_set"] = True
                d[key] = "***"
            else:
                d[key + "_set"] = False
                d[key] = ""
    if "is_leader" in d:
        d["is_leader"] = bool(d.get("is_leader"))
    return d


def make_leader(conn: sqlite3.Connection, agent_id: int) -> bool:
    """Set exactly one leader. Returns False if the agent does not exist."""
    cur = conn.execute("SELECT id FROM agents WHERE id = ?", (agent_id,))
    if cur.fetchone() is None:
        return False
    conn.execute("UPDATE agents SET is_leader = 0")
    conn.execute("UPDATE agents SET is_leader = 1, status='idle' WHERE id = ?", (agent_id,))
    return True


def get_db_stats() -> dict:
    with connect() as conn:
        stats = {
            "agents": conn.execute("SELECT COUNT(*) FROM agents").fetchone()[0],
            "tasks": conn.execute("SELECT COUNT(*) FROM tasks").fetchone()[0],
            "memories": conn.execute("SELECT COUNT(*) FROM memory_items").fetchone()[0],
            "logs": conn.execute("SELECT COUNT(*) FROM logs").fetchone()[0],
            "approvals": conn.execute("SELECT COUNT(*) FROM approvals").fetchone()[0],
            "pending_approvals": conn.execute("SELECT COUNT(*) FROM approvals WHERE status='pending'").fetchone()[0],
            "usage_calls": conn.execute("SELECT COUNT(*) FROM usage").fetchone()[0],
            "total_tokens": conn.execute("SELECT COALESCE(SUM(tokens), 0) FROM usage").fetchone()[0],
            "total_cost_usd": round(float(conn.execute("SELECT COALESCE(SUM(cost_usd), 0) FROM usage").fetchone()[0]), 6),
            "db_path": str(DB_PATH),
            "db_size_bytes": os.path.getsize(DB_PATH) if DB_PATH.exists() else 0,
        }
    return stats


def export_db_snapshot() -> dict:
    with connect() as conn:
        return {
            "stats": get_db_stats(),
            "agents": [row_to_dict(r) for r in conn.execute("SELECT * FROM agents ORDER BY is_leader DESC, id").fetchall()],
            "memories": [dict(r) for r in conn.execute("SELECT * FROM memory_items ORDER BY importance DESC, id DESC").fetchall()],
            "tasks": [dict(r) for r in conn.execute("SELECT * FROM tasks ORDER BY id DESC").fetchall()],
            "approvals": [dict(r) for r in conn.execute("SELECT * FROM approvals ORDER BY id DESC").fetchall()],
            "logs": [dict(r) for r in conn.execute("SELECT * FROM logs ORDER BY id DESC LIMIT 200").fetchall()],
            "usage": [dict(r) for r in conn.execute("SELECT * FROM usage ORDER BY id DESC LIMIT 200").fetchall()],
        }
