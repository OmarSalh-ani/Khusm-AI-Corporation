# Performance Report

> Measurements pending automated Playwright capture. Do not treat estimates as benchmarks.

## Instrumentation

`Khusm3D.getDiagnostics()` returns live FPS estimate, active character count, and renderer info when available.

## Targets

- 60 FPS on desktop (high preset) with ≤15 visible chibi employees
- Adaptive pixel ratio for low/mobile presets (to be wired in Settings)

## Next steps

1. Add in-app diagnostics panel bound to `getDiagnostics()`.
2. Record FPS at 1920×1080 and 390×844 after scene warm-up.
3. Store results in this file with date and git SHA.