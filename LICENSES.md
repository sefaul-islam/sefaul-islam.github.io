# LICENSES.md — Third-Party & Original Asset Licensing Ledger

This document audits the provenance, copyright ownership, and public redistribution rights for every asset shipped in the production build (`dist/`) of **The Obsidian Lab** (`https://sefaul-islam.github.io/`).

> **Zero Unlicensed Assets Guarantee:** No third-party reference photographs from `references/` are ever bundled, copied into `public/`, committed to the public GitHub repository, or deployed to GitHub Pages.

---

## 1. Ambient Lounge Jazz Music

| Field | Verified Record |
| --- | --- |
| **Title** | *Obsidian Evening (Instrumental Jazz Loop)* |
| **Author / Source** | Original procedural composition & studio synthesis written specifically for this repository in [generate-ambient-jazz.py](file:///home/sefaul/Projects/obsidian-lab/scripts/generate-ambient-jazz.py) (Python + NumPy + FFmpeg) |
| **Shipped Files** | `public/audio/obsidian-evening-jazz.ogg` (`445.8 KB`, Opus 64 kbps, primary) · `public/audio/obsidian-evening-jazz.mp3` (`625.8 KB`, MP3 96 kbps, Safari/fallback) |
| **Composition & Recording Rights** | 100% original project work; zero copyrighted recordings, loops, or third-party soundfonts imported |
| **License** | **CC0 1.0 Universal (Public Domain Dedication) / Original Project Asset** |
| **Redistribution Rights** | Unrestricted public hosting and redistribution |

---

## 2. 3D Models & Baked Lighting

| Asset Category | Creator / Provenance | Shipped Files | License |
| --- | --- | --- | --- |
| **Apple Workstation, Desk, Embody-Inspired Chair, Monstera, Coffee Mug, Room Shell, Server Rack, Bookshelf, Gallery Frames, Research Corner, Exterior** | Procedurally modeled from scratch for *The Obsidian Lab* (`blender/scripts/*.py`) and exported as KTX2 + Meshopt modular GLBs | `public/models/*.glb` (`5.03 MB` primary) & `public/models/phase4_test/*.glb` (`3.96 MB` WebP fallback) | Original Project Asset (Full Ownership) |
| **Cycles GPU-Baked Static AO & Twilight/Daylight `UV1` Lightmaps + Exterior Skylines** | Procedurally rendered and compressed via Khronos `toktx v4.4.2` | `public/textures/baked/phase5/*.{ktx2,webp}` & `public/textures/phase5/*.{ktx2,webp}` | Original Project Asset (Full Ownership) |

---

## 3. External PBR Surface Textures & HDRI (Poly Haven — Verified CC0 1.0)

All external PBR surface textures and studio environment maps were sourced exclusively from Poly Haven under **CC0 1.0 Public Domain** (also recorded in [ASSETS.md](file:///home/sefaul/Projects/obsidian-lab/ASSETS.md) and [THIRD_PARTY_LICENSES.md](file:///home/sefaul/Projects/obsidian-lab/THIRD_PARTY_LICENSES.md)):

| Asset | Creator | Source URL | License | Attribution Required |
| --- | --- | --- | --- | --- |
| `black_walnut_veneer_02` | Jenelle van Heerden | https://polyhaven.com/a/black_walnut_veneer_02 | CC0 1.0 | No (credited voluntarily) |
| `denim_fabric_05` | Rico Cilliers, colormass | https://polyhaven.com/a/denim_fabric_05 | CC0 1.0 | No (credited voluntarily) |
| `farm_soil` | Amal Kumar | https://polyhaven.com/a/farm_soil | CC0 1.0 | No (credited voluntarily) |
| `white_plaster_02` | Rob Tuytel | https://polyhaven.com/a/white_plaster_02 | CC0 1.0 | No (credited voluntarily) |
| `wooden_studio_05` (`1k.hdr`) | Alexander Scholten | https://polyhaven.com/a/wooden_studio_05 | CC0 1.0 | No (credited voluntarily) |
| `plank_flooring_04` | Dimitrios Savva | https://polyhaven.com/a/plank_flooring_04 | CC0 1.0 | No (credited voluntarily) |

---

## 4. Fonts, Wallpapers, Icons & Owner Photography

| Asset Category | Provenance | Shipped Files / Implementation | License & Redistribution |
| --- | --- | --- | --- |
| **UI & Terminal Typography** | Native OS system font stack (`-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', 'Segoe UI', sans-serif` and `'JetBrains Mono', 'SF Mono', ui-monospace, monospace`) — **zero third-party font files shipped** | `src/styles/obsidian.css` | No external font binaries redistributed |
| **MacBook Keycap Legend Glyphs** | Rasterized locally during Phase 2 using SIL Open Font License metrics (`OpenSans`) | Baked into `workstation.glb` | SIL OFL 1.1 compatible |
| **SefaOS Desktop Wallpaper** | Pure CSS layered radial/linear gradients (`src/styles/obsidian.css`) — zero Apple stock wallpaper images copied | `src/styles/obsidian.css` | Original Project Asset |
| **SefaOS Squircle Icons & Project Preview Diagrams** | Hand-authored inline React SVG geometry (`AppIcon.tsx`, `ProjectsApp.tsx`) and static favicon (`public/favicon.svg`) | `src/features/sefaos/`, `public/favicon*.{svg,png}` | Original Project Asset |
| **Owner Portrait, Résumé PDF & Social Preview Card** | Owner-supplied portrait photograph (EXIF-stripped), 1-page résumé PDF (`152 KB`), inline WebP preview, and studio render composite (`og-preview.png`) | `public/photographs/{profile.webp,profile.jpg,photo-01.webp}`, `public/resume/{Muhammad_Sefaul_Islam_Resume.pdf,resume-preview.webp}`, `public/og-preview.png` | Owned by Muhammad Sefaul Islam |

---

## 5. Runtime Decoders & Open-Source Software Packages

| Package / Binary | Author / Maintainer | Local Path / Dependency | License |
| --- | --- | --- | --- |
| **Basis Universal WASM Transcoder** | Khronos Group / Binomial LLC (sourced from `three@0.170`) | `public/basis/basis_transcoder.{js,wasm}` | Apache-2.0 |
| **Meshopt Decoder (`meshoptimizer`)** | Arseny Kapoulkine | `meshoptimizer@^0.21.0` | MIT |
| **Three.js** | Three.js Authors | `three@^0.170.0` | MIT |
| **React & React DOM** | Meta Platforms, Inc. | `react@^18.3.1`, `react-dom@^18.3.1` | MIT |
| **React Three Fiber & Drei** | Poimandres Collective | `@react-three/fiber@^8.17.10`, `@react-three/drei@^9.117.3` | MIT |
| **Zustand** | Poimandres Collective | `zustand@^5.0.2` | MIT |
| **GSAP** | GreenSock / Webflow | `gsap@^3.12.5` | Standard GSAP "No Charge" License (free for personal portfolios and non-resold sites) |
| **Vite, TypeScript, Playwright Core (dev/build)** | Respective maintainers | `package.json` (`devDependencies`) | MIT / Apache-2.0 |

---

## 6. Excluded Local-Only Assets (Gitignored — Never Deployed)

The following directories remain strictly local to the authoring workstation and are excluded via `.gitignore`:

- `references/` — Third-party aesthetic reference images used purely as local artistic guidance during Blender modeling (never published).
- `blender/` — Original `.blend` scene checkpoints (`470 MB`), uncompressed 4K source textures, and offline Cycles renders.
- `.tools/` — Local compiled Khronos `toktx` binary toolchain.
- `checkpoints/` — Historical Phase 4/5 frontend and legacy `public/` archives.
