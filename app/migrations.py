"""Forward-only SQLite migrations for Khusm workflow."""

TASK_STATUSES = (
    "backlog",
    "new",
    "in_progress",
    "waiting_for_review",
    "blocked",
    "completed",
    "cancelled",
)

_LEGACY_MAP = {
    "waiting": "backlog",
    "working": "in_progress",
    "done": "completed",
    "failed": "blocked",
}


def _tasks_table_sql(conn) -> str:
    row = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='tasks'").fetchone()
    return (row[0] if row else "") or ""


def migrate_tasks_workflow(conn) -> None:
    ddl = _tasks_table_sql(conn)
    if "in_progress" in ddl and "waiting_for_review" in ddl:
        return

    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS task_handovers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
            from_agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
            to_agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
            delivered_output TEXT NOT NULL DEFAULT '',
            next_action TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        """
    )

    conn.execute(
        """
        CREATE TABLE tasks_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'backlog'
                CHECK (status IN ('backlog','new','in_progress','waiting_for_review','blocked','completed','cancelled')),
            assignee_agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
            result TEXT NOT NULL DEFAULT '',
            priority TEXT NOT NULL DEFAULT 'normal',
            due_date TEXT NOT NULL DEFAULT '',
            department TEXT NOT NULL DEFAULT '',
            project TEXT NOT NULL DEFAULT '',
            required_deliverable TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
        """
    )
    rows = conn.execute("SELECT * FROM tasks ORDER BY id").fetchall()
    for raw in rows:
        r = dict(raw)
        old = r.get("status", "backlog")
        status = _LEGACY_MAP.get(old, old if old in TASK_STATUSES else "backlog")
        conn.execute(
            """
            INSERT INTO tasks_new (
                id, title, description, status, assignee_agent_id, result,
                priority, due_date, department, project, required_deliverable, created_at
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
            """,
            (
                r["id"],
                r["title"],
                r["description"],
                status,
                r.get("assignee_agent_id"),
                r.get("result") or "",
                r.get("priority") or "normal",
                r.get("due_date") or "",
                r.get("department") or "",
                r.get("project") or "",
                r.get("required_deliverable") or "",
                r.get("created_at"),
            ),
        )
    conn.execute("DROP TABLE tasks")
    conn.execute("ALTER TABLE tasks_new RENAME TO tasks")