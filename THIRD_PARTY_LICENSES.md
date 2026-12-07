# THIRD_PARTY_LICENSES.md — Asset & Audio Licensing Ledger

This document verifies the exact licensing, provenance, and redistribution rights for all audio, texture, HDRI, and runtime binary assets used in **The Obsidian Lab**.

---

## 1. Ambient Jazz Audio Asset

| Field | Verified Record |
| --- | --- |
| **Track Title** | *Obsidian Evening (Instrumental Jazz Loop)* |
| **Creator** | Original procedural composition & studio synthesis created specifically for *The Obsidian Lab* (`scripts/generate-ambient-jazz.py`) |
| **Original Source** | Reproducibly generated in-workspace via `scripts/generate-ambient-jazz.py` (Python + NumPy + FFmpeg, zero external audio samples or third-party recordings) |
| **Local Paths** | `public/audio/obsidian-evening-jazz.ogg` (`445.8 KB`, Opus 64 kbps, primary) · `public/audio/obsidian-evening-jazz.mp3` (`625.8 KB`, MP3 96 kbps, fallback) |
| **Duration / Form** | `53.33 s` seamless circular 16-bar AABA instrumental jazz trio loop (`72 BPM`, felt/Rhodes jazz piano, upright acoustic bass, brushed drums) |
| **Composition Rights** | Original project composition — full redistribution and public portfolio usage rights |
| **Recording Rights** | Original project audio synthesis — full redistribution and public portfolio usage rights |
| **License** | **CC0 1.0 Universal (Public Domain Dedication) / Original Project Asset** |
| **Attribution Required** | None required |
| **Evidence of Usage Rights** | Full deterministic synthesis source code is committed directly inside `scripts/generate-ambient-jazz.py`; zero copyrighted recordings, loops, or soundfonts were imported. |

---

## 2. External 3D Textures & HDRI (Poly Haven — Verified CC0 1.0)

All external PBR surface textures and studio HDRI were fetched directly via Poly Haven's verified CC0 API during Phases 2–3 (full modification ledger in [ASSETS.md](file:///home/sefaul/Projects/obsidian-lab/ASSETS.md)):

| Asset | Creator | Source URL | License | Attribution Required |
| --- | --- | --- | --- | --- |
| `black_walnut_veneer_02` | Jenelle van Heerden | https://polyhaven.com/a/black_walnut_veneer_02 | CC0 1.0 | No (credited voluntarily) |
| `denim_fabric_05` | Rico Cilliers, colormass | https://polyhaven.com/a/denim_fabric_05 | CC0 1.0 | No (credited voluntarily) |
| `farm_soil` | Amal Kumar | https://polyhaven.com/a/farm_soil | CC0 1.0 | No (credited voluntarily) |
| `white_plaster_02` | Rob Tuytel | https://polyhaven.com/a/white_plaster_02 | CC0 1.0 | No (credited voluntarily) |
| `wooden_studio_05` | Alexander Scholten | https://polyhaven.com/a/wooden_studio_05 | CC0 1.0 | No (credited voluntarily) |
| `plank_flooring_04` | Dimitrios Savva | https://polyhaven.com/a/plank_flooring_04 | CC0 1.0 | No (credited voluntarily) |

---

## 3. Runtime Transcoders & Open-Source Libraries

| Component | Author / Maintainer | Local Path / Package | License |
| --- | --- | --- | --- |
| **Basis Universal WASM Transcoder** | Khronos Group / Binomial LLC (via `three@0.170`) | `public/basis/basis_transcoder.{js,wasm}` | Apache-2.0 |
| **Meshopt Decoder** | Arseny Kapoulkine (`meshoptimizer`) | Bundled via npm (`three/examples/jsm/libs/meshopt_decoder.module.js`) | MIT |
| **Three.js, React Three Fiber, Drei, GSAP, Zustand, React** | Respective open-source maintainers | `package.json` | MIT / Standard GSAP Web License |

---

## 4. Reference Imagery Policy

Files under `references/` remain strictly local artistic reference material outside `public/` and are **never** bundled, copied, or redistributed in the production website.
