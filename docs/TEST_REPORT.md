# Test Report

## Automated

| Suite | Command | Status |
|-------|---------|--------|
| Python smoke | `python tests/smoke_test.py` | Run in CI / locally after `pip install -r requirements.txt` |

## Manual (pending Playwright)

- [ ] Application startup without credentials
- [ ] 3D scene loads (`khusm3d.js`)
- [ ] Demo mode pill shows on dashboard
- [ ] No Telegram network calls on startup (verify via browser devtools)
- [ ] Arabic RTL layout

Screenshots will be added under `docs/screenshots/` once Playwright suite lands.