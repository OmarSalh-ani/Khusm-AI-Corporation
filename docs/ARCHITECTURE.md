# Architecture — Khusm AI Corporation

## Overview

Single-process **FastAPI** application serving:

1. **REST API** — employees (agents), departments (halls), tasks, approvals, memory, settings.
2. **Static SPA** — Arabic/English dashboard with embedded **Three.js** headquarters (`khusm3d.js`).
3. **SQLite** (`office.db`, WAL) — optional Turso sync via env vars (disabled in local demo).

## Demo Mode (default)

| Variable | Default | Effect |
|----------|---------|--------|
| `KHUSM_DEMO_MODE` | `true` | Local-safe operation |
| `INTEGRATIONS_ENABLED` | `false` (when demo) | No Telegram polling, no outbound LLM |

`/api/app-config` exposes non-secret runtime flags to the UI.

## Data model (selected)

- `halls` — departments / zones
- `agents` — employees & AI agents (`employee_type`, `job_title`, `appearance_json`)
- `tasks` — kanban items (+ `priority`, `due_date`, `department`, `project`)
- `company_settings` — branding and demo seed version
- `commander_profile` — CEO portrait (Elmistro)

## Frontend

- `static/app.js` — management UI
- `static/khusm3d.js` — 3D HQ (exports `Khusm3D` and compatibility alias `Army3D`)

## Deployment

```bash
docker compose up --build
```

Application URL: `http://127.0.0.1:8000`