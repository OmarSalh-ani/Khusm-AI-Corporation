"""Smoke test: starts the real server in-process via TestClient-free HTTP
is not available here, so this script checks the pure functions and the
DB invariant, then the caller curls the live server (see README)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.db import connect, init_db, make_leader, row_to_dict
from app.demo_mode import integrations_enabled, is_demo_mode
from app.llm import demo_reply
from app.telegram_bot import route_message


def test_single_leader():
    init_db()
    with connect() as conn:
        rows = conn.execute("SELECT id FROM agents ORDER BY id").fetchall()
        assert len(rows) >= 2, "seed agents missing"
        assert make_leader(conn, rows[1]["id"])
        leaders = conn.execute("SELECT COUNT(*) FROM agents WHERE is_leader=1").fetchone()[0]
        assert leaders == 1, f"expected exactly 1 leader, got {leaders}"
        # Restore first agent as leader for a clean state.
        assert make_leader(conn, rows[0]["id"])


def test_demo_mode():
    r = demo_reply("Writer", "Writer", "hello")
    assert "DEMO MODE" in r["content"]
    assert is_demo_mode() is True
    assert integrations_enabled() is False


def test_routing():
    agents = [{"id": 1, "name": "Leader", "is_leader": 1},
              {"id": 2, "name": "Writer", "is_leader": 0}]
    assert route_message("hello", agents)["agent"]["name"] == "Leader"
    assert route_message("hey @Writer do this", agents)["agent"]["name"] == "Writer"


def test_task_workflow_schema():
    init_db()
    with connect() as conn:
        sql = conn.execute("SELECT sql FROM sqlite_master WHERE name='tasks'").fetchone()[0]
        assert "in_progress" in sql and "waiting_for_review" in sql
        conn.execute(
            "INSERT INTO tasks (title, description, status) VALUES (?,?,?)",
            ("Smoke task", "desc", "backlog"),
        )


def test_secrets_masked():
    d = row_to_dict({"id": 1, "name": "X", "api_key": "sk-secret", "telegram_bot_token": "123:abc", "is_leader": 1})
    assert d["api_key"] == "***" and d["api_key_set"] is True


if __name__ == "__main__":
    test_single_leader()
    test_demo_mode()
    test_routing()
    test_task_workflow_schema()
    test_secrets_masked()
    print("smoke tests passed")
