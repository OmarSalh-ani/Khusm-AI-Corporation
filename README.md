---
title: Khusm AI Corporation
emoji: 🏢
colorFrom: teal
colorTo: blue
sdk: docker
app_port: 8000
pinned: false
---

# Khusm AI Corporation — Virtual Headquarters

Premium **Three.js** corporate headquarters for managing employees, departments, and tasks on a single **SQLite** database (`office.db`). Runs in **Demo Mode** locally without API keys or Telegram.

**CEO:** Elmistro

## Quick start

### Docker (recommended)

```bash
docker compose up --build
```

Open **http://127.0.0.1:8000**

### Windows / Linux (Python)

```bash
python -m venv .venv
# Windows:
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
# Linux/macOS:
source .venv/bin/activate && pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Copy `.env.example` to `.env`. Defaults:

- `KHUSM_DEMO_MODE=true`
- `INTEGRATIONS_ENABLED=false` (no Telegram polling, no external LLM execution)

## Repository

- **GitHub:** https://github.com/OmarSalh-ani/Khusm-AI-Corporation
- Development branch: `feature/khusm-corporation-v1`
- Progress tracker: `PROGRESS.md`
- Architecture: `docs/ARCHITECTURE.md`

## Tests

```bash
python tests/smoke_test.py
```

## License

MIT — see `LICENSE` and `docs/LICENSE_REVIEW.md`. Derived from [ai-army-3d-base](https://github.com/m7mdknight/ai-army-3d-base).