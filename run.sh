#!/bin/sh
# Run the Unified Agent Office locally.
set -e
cd "$(dirname "$0")"
if [ -d .venv ]; then
  .venv/bin/python -m uvicorn app.main:app --host "${HOST:-127.0.0.1}" --port "${PORT:-8000}" --reload
else
  python3 -m venv .venv
  .venv/bin/pip install -r requirements.txt
  .venv/bin/python -m uvicorn app.main:app --host "${HOST:-127.0.0.1}" --port "${PORT:-8000}" --reload
fi
