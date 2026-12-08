#!/usr/bin/env bash
set -e
# Start Telegram Bot Bridge in background (exits cleanly if no tokens yet)
python -m app.telegram_bot &
# Start FastAPI + 3D AI ARMY Dashboard on Hugging Face Spaces port 7860
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-7860}"
