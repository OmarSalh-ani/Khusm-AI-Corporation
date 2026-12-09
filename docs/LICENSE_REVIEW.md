# License Review

## Upstream reference

- Repository: [m7mdknight/ai-army-3d-base](https://github.com/m7mdknight/ai-army-3d-base)
- README states **MIT License** (section "Security & Privacy").
- A `LICENSE` file was **not present** in the shallow clone used for this review (2025-12-09).

## Khusm AI Corporation repository

- This project adds a `LICENSE` file (MIT) with attribution to the upstream authors.
- Military-themed assets/strings in the legacy `static/army3d.js` file are **not loaded** by the application shell; the active scene is `static/khusm3d.js`.
- Third-party runtime: Three.js r147 via jsDelivr CDN (MIT).

## Action items

- Confirm upstream `LICENSE` file with repository owner if redistribution of original assets is required.
- Document any CC0/GLTF assets when imported in a future milestone.