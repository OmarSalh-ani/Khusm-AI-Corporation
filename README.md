---
title: AI ARMY 3D
emoji: 🪖
colorFrom: green
colorTo: yellow
sdk: docker
app_port: 7860
pinned: false
---

# 🪖 AI ARMY 3D — القاعدة العسكرية للذكاء الاصطناعي

**One Supreme Commander, Multi-Hall 3D Military Base, Unified Memory & Single SQLite DB, Telegram Accounts & Bots Hub, and Direct Tool Login.**

منصة مفتوحة المصدر لإدارة جيشك من وكلاء الذكاء الاصطناعي في **قاعدة عسكرية 3D حية** بقاعدة بيانات واحدة (`office.db`) وميموري موحد (`FTS5`) وربط مباشر بتليجرام وكل مزودي الـ API.

---

## ✨ Features / المميزات

- **Multi-Hall 3D Military Base (`Three.js`)**: Multiple dedicated 3D Command Halls (HQ Command, Intel & Research, Dev & Ops, Comms & Growth + custom halls) scaling cleanly to dozens of 3D soldiers.
- **3D Military Salute (`تعظيم سلام 🫡`)**: Articulated 3D soldiers snap to attention and salute (`أمرك يا فندم! 🫡`) whenever you issue an order, assign a mission, or approve clearance.
- **Supreme Commander HQ Podium**: Upload your own portrait right from the dashboard (`📷 Upload Commander Photo`) — stored locally only, never committed to Git.
- **Single Database + Unified Memory (`SQLite WAL + FTS5`)**: Agents, ranks, halls, shared/per-agent memory, Operations Board (Kanban), Clearance Queue (Approvals), Telegram Hub, and Cost/Usage all live in one `office.db`.
- **Merged Telegram Accounts & Bots Hub**: Manage Telegram accounts, link bots to specific 3D soldiers, verify tokens live, and route orders inside one unified Telegram group.
- **Direct Tool Login & Connections Center**: Connect and live-verify OpenAI, Anthropic Claude, Google Gemini, DeepSeek, Groq, Grok, OpenRouter, Ollama, vLLM, Telegram Bots, GitHub, or any custom OpenAI-compatible API directly from the UI.
- **Quota Relay & Cross-Model Verification**: Automatic failover to fallback provider/model on `429`/quota errors + optional cross-model peer review.

---

## 🚀 Quick Start / التشغيل السريع

```bash
git clone https://github.com/<your-username>/ai-army-3d.git
cd ai-army-3d
python -m venv .venv
# Windows:
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open **http://127.0.0.1:8000** in your browser. Works immediately in **Demo Mode** without any API keys!

---

## 🔒 Security & Privacy
- `office.db`, `.env`, `static/uploads/*`, and `*.session` are strictly gitignored.
- All API keys and bot tokens are masked (`***`) in API responses.
- MIT License.
