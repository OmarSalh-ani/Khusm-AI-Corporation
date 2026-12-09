# Changelog

## [1.0.0-alpha] — 2025-12-09

### Added

- Khusm AI Corporation branding, CEO defaults (Elmistro), and corporate department seeds.
- `static/khusm3d.js` — new Three.js virtual headquarters scene.
- Demo Mode and integration guards (`app/demo_mode.py`).
- `company_settings` table, extended task/agent columns, `/api/app-config`.

### Changed

- FastAPI title and health payload include demo/integration flags.
- UI colors, typography (Cairo), and navigation labels.

### Security

- Telegram polling and external provider verification disabled unless `INTEGRATIONS_ENABLED=true` and demo mode off.