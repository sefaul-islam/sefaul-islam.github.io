# The Obsidian Lab — Muhammad Sefaul Islam

**Building software beyond the interface.**

An interactive 3D personal engineering portfolio for **Muhammad Sefaul Islam** (B.Sc. in Computer Science & Engineering, United International University, Dhaka, Bangladesh — Expected Graduation: February 2027), statically hosted at **$0/month** on **GitHub Pages** (`https://sefaul-islam.github.io/`).

---

## Experience Overview

- **Cinematic Terminal Boot:** Fullscreen green-monochrome Linux initialization console tied directly to real P0 3D asset loading states, featuring an animated `/workspace` tree, skip-sequence option (without bypassing real loading), graceful retry recovery, and instant **Quick Résumé** / **Quick Portfolio (No 3D)** bypass buttons.
- **Choreographed Doorway Entrance & Ambient Jazz:** Explicit entry confirmation (`Enter` / click / tap) unlocks an original CC0 instrumental lounge jazz loop (`public/audio/obsidian-evening-jazz.{ogg,mp3}`), fades the terminal out to reveal the closed walnut door, swings the door physically open, and glides smoothly into the studio.
- **Full 360° Laboratory Exploration & Tactile Details:** Continuous unbounded 360° mouse-drag, touch-drag, and trackpad/wheel room exploration with interior wall & furniture collision bounds, Twilight/Daylight Cycles-baked lightmap switching, warm frustum-culled multi-layer coffee steam, and a live 3D bookshelf Digital Photo Frame.
- **Light macOS Tahoe Liquid Glass SefaOS:** Uncluttered light frosted desktop starting with **0 open windows** and strictly **7 lazy-loaded applications** (`Projects`, `About Me` with integrated Résumé preview/download, `Apps`, `Terminal`, `Skills` across 6 verified categories, `Research`, and `Contact`). Direct click/tap switching between the 16" MacBook Pro and 27" Studio Display (zero hover switching) and hidden-scrollbar mouse/trackpad scrolling.
- **Zero-WebGL Lightweight Mode & Static Deep Links:** Direct routes (`#/lite`, `#/resume`, `#/projects`, `#/about`, `#/skills`, `#/research`, `#/contact`, plus `/resume` via `public/404.html`) render the exact same canonical SefaOS components **without initializing WebGL or downloading 3D GLB/HDRI/KTX2 assets**.

---

## Deployment Architecture

| Layer | Configuration |
| --- | --- |
| **Source Control** | GitHub (`sefaul-islam/sefaul-islam.github.io`, branch `main`) |
| **CI/CD** | GitHub Actions ([.github/workflows/deploy.yml](file:///home/sefaul/Projects/obsidian-lab/.github/workflows/deploy.yml)) |
| **Hosting & HTTPS** | GitHub Pages (managed HTTPS, zero backend servers, zero databases, `$0` cost) |
| **Build Tool** | Vite 6 + TypeScript 5.7 (`dist/` static artifact) |
| **Production URL** | `https://sefaul-islam.github.io/` (root base `'/'`; subpath override via `VITE_BASE_PATH`) |

---

## Local Development & Verification Commands

Prerequisites: **Node.js `>= 20`** (`22` LTS recommended) and **pnpm `10.x`**.

```bash
# 1. Install dependencies from the frozen lockfile
pnpm install --frozen-lockfile

# 2. Start local Vite development server (http://127.0.0.1:5173/)
pnpm run dev

# 3. Run full local verification pipeline (mirrors GitHub Actions CI)
pnpm run lint           # Static quality, security, secret & asset hygiene check
pnpm run typecheck      # Strict TypeScript check (tsc -b)
pnpm test               # Unit & canonical content integrity tests (node:test)
pnpm run build          # Production static bundle -> dist/
pnpm run check:assets   # Validate dist/ sizes against Phase 5/6 & GitHub Pages budgets
pnpm run test:smoke     # Playwright static-server production smoke & regression suite

# 4. Preview the built production dist/ locally (http://127.0.0.1:4173/)
pnpm run preview

# 5. Verify a live deployed URL (with bounded CDN propagation retries)
pnpm run verify:deployed -- https://sefaul-islam.github.io/
```

---

## CI/CD Pipeline (`.github/workflows/deploy.yml`)

Triggered on pushes to `main`, pull requests targeting `main` (CI validation only — PRs never deploy), and manual `workflow_dispatch`:

1. **`ci` job (`permissions: contents: read`):** Checks out code, sets up `pnpm` + Node 22 with pnpm store cache, installs with `--frozen-lockfile`, runs `lint`, `typecheck`, `test`, `build`, `check:assets`, installs Playwright Chromium, runs `test:smoke` against a static server serving `dist/`, and uploads `./dist` via `actions/upload-pages-artifact@v3` on `main` only.
2. **`deploy` job (`needs: ci`, `main` only, scoped `pages: write` & `id-token: write`, `concurrency: pages`):** Runs `actions/configure-pages@v5` and `actions/deploy-pages@v4` into the `github-pages` environment, exposing the live URL output.
3. **`verify-deployed` job (`needs: deploy`):** Polls the live deployed URL with bounded retries (`scripts/verify-deployed-site.mjs`), confirming `HTTP 200` for HTML, dynamically parsed hashed JS/CSS bundles, P0 GLBs, Basis WASM transcoder, KTX2 lightmaps, HDRI, ambient jazz audio, portrait, OG preview, `robots.txt`, and `sitemap.xml`.

---

## Asset-Loading Architecture & Production Budgets

All runtime paths pass through `resolveAssetUrl()` (`import.meta.env.BASE_URL`), making the build portable across both root (`https://sefaul-islam.github.io/`) and project subpaths (`VITE_BASE_PATH=/<repo>/`).

| Metric | Production Budget | Actual Measured (`dist/`) | Status |
| --- | --- | --- | --- |
| **Total `dist/` Artifact** | `≤ 25 MB` (GitHub Pages cap: `1 GB`) | **`16.658 MB`** (`66` files) | PASS |
| **Largest Individual File** | `≤ 10 MB` (GitHub cap: `100 MB`) | **`3.312 MB`** (`models/workstation.glb`) | PASS |
| **Initial Critical P0 Download** | `≤ 12.0 MB` raw | **`8.731 MB`** raw (`4.13 MB` P0 GLBs + `1.53 MB` HDRI + `0.56 MB` Basis WASM + Twilight KTX2 + JS/CSS) | PASS |
| **All 8 Primary GLBs (KTX2 + Meshopt)** | `≤ 5.5 MB` | **`5.029 MB`** (`3.961 MB` WebP fallback kept for non-KTX2 browsers) | PASS |
| **Critical JS / CSS / 7 Lazy Apps (gzip)** | `≤ 500 KB` / `≤ 25 KB` / `≤ 25 KB` | **`424.18 KB`** / **`8.3 KB`** / **`7.1 KB`** | PASS |
| **Lightweight Mode (`#/resume`, `#/lite`)** | `0` 3D assets / `0` WebGL | **`0` GLBs, `0` WebGL canvases** | PASS |

### Verified Dual-GPU Real-Time Performance (`1920×1080`, High Quality, Chrome ANGLE OpenGL ES 3.2)

| Scene / View | Phase 5 Baseline | **NVIDIA GTX 1650 Mobile** | **Intel Iris Xe (TGL GT2)** |
| --- | --- | --- | --- |
| Overview Twilight | `57.4` (NV) / `60.3` (Intel) | **`59.1 FPS`** (`p95=17.4 ms`, `60` calls) | **`58.6 FPS`** (`p95=17.7 ms`, `60` calls) |
| Overview Daylight | `60.1` (NV) / `49.2` (Intel) | **`60.4 FPS`** (`p95=16.8 ms`, `60` calls) | **`54.4 FPS`** (`p95=32.7 ms`, `60` calls) |
| SefaOS Studio Display | `60.0 FPS` | **`60.0 FPS`** (`p95=17.1 ms`, `35` calls) | **`56.3 FPS`** (`p50=16.8 ms`, `35` calls) |
| SefaOS MacBook Pro | `60.0 FPS` | **`60.0 FPS`** (`p95=17.0 ms`, `52` calls) | **`50.9 FPS`** (`p50=18.2 ms`, `52` calls) |
| Active KTX2 GPU Texture | `38.29 MB` | **`38.29 MB`** Twilight / `38.46 MB` Daylight | **`38.29 MB`** Twilight / `38.46 MB` Daylight |
| Idle Frames (Mug Culled) | `0` frames | **`0` frames** | **`0` frames** |

---

## Manual First-Time GitHub Pages Setup

1. **Create or select repository:** Ensure the public repository `https://github.com/sefaul-islam/sefaul-islam.github.io` exists under your GitHub account `sefaul-islam`.
2. **Verify Git remote:** Already configured locally as `origin = git@github.com:sefaul-islam/sefaul-islam.github.io.git` (`git remote -v`).
3. **Open repository Settings:** Go to `https://github.com/sefaul-islam/sefaul-islam.github.io/settings/pages`.
4. **Configure Pages source:** Under **Build and deployment → Source**, select **GitHub Actions** (do **not** select "Deploy from a branch").
5. **Verify clean Git staging & commit production source** (`.gitignore` already excludes `node_modules/`, `.tools/`, `blender/`, `dist/`, `checkpoints/`, `references/`, `AGENTS.md`, `PHASE*_REPORT.md`, `MISSING_PERSONAL_ASSETS.md`, and internal planning docs while keeping them safely on disk):
   ```bash
   git status -s   # Verify ONLY clean deployable files are listed
   git add .
   git commit -m "Launch The Obsidian Lab 3D portfolio with GitHub Pages CI/CD"
   git push -u origin main
   ```
6. **Verify workflow:** Open the **Actions** tab (`Build, Verify & Deploy to GitHub Pages`) and watch `ci` → `deploy` → `verify-deployed` turn green.
7. **Access live portfolio:** Visit **https://sefaul-islam.github.io/** (and **https://sefaul-islam.github.io/#/resume** for instant zero-WebGL résumé access).
8. **Optional HTTPS enforcement:** Once GitHub provisions the TLS certificate (1–5 minutes), ensure **Enforce HTTPS** is checked under **Settings → Pages**.

---

## Deploying Future Updates & Rollbacks

- **Future Updates:** Edit code or `content/*.json`, verify locally (`pnpm run lint && pnpm run typecheck && pnpm test && pnpm run build && pnpm run check:assets`), commit to a branch or `main`, and push. Pull requests automatically run full CI validation without touching production; merging to `main` automatically builds, tests, deploys, and runs post-deployment verification.
- **Updating Your Résumé PDF:** Replace `public/resume/Muhammad_Sefaul_Islam_Resume.pdf` (and optionally refresh `public/resume/resume-preview.webp`), verify locally with `pnpm run build && pnpm run check:assets`, and push to `main`.
- **Rollback Procedure:**
  1. Identify the last known-good commit SHA via `git log --oneline`.
  2. Create a non-destructive revert commit: `git revert <bad-commit-sha>` (or `git revert --no-commit <range> && git commit -m "Revert to last known-good deployment"`).
  3. Push to `main`: `git push origin main` — GitHub Actions automatically rebuilds, validates, redeploys, and verifies the reverted version cleanly (never force-push `main`).

---

## Troubleshooting Common Deployment Failures

- **GitHub Pages returns 404 after push:** Confirm **Settings → Pages → Source** is set to **GitHub Actions** (not a branch) and that the repository is named `sefaul-islam.github.io`.
- **Assets 404 if deploying under a different repo name (e.g. `obsidian-lab`):** Set `VITE_BASE_PATH: "/obsidian-lab/"` in `.github/workflows/deploy.yml` and update canonical/OG URLs in `index.html`, `public/robots.txt`, and `public/sitemap.xml`.
- **`pnpm install --frozen-lockfile` fails in CI:** Run `pnpm install` locally whenever `package.json` changes and commit the updated `pnpm-lock.yaml`.
- **`check:assets` fails in CI:** Inspect the printed breakdown to see which file or bundle exceeded budget; compress new photographs as WebP (`< 150 KB`) and never place uncompressed `.blend`/`.png` source files in `public/`.
- **`verify-deployed` times out:** GitHub Pages CDN occasionally takes >2 minutes on the very first deployment; re-run the `verify-deployed` job from the Actions UI once the certificate is active.

---

## Third-Party Licenses & Attribution

All shipped assets are verified original project works, CC0 1.0 Public Domain, MIT, or Apache-2.0. See [LICENSES.md](file:///home/sefaul/Projects/obsidian-lab/LICENSES.md), [THIRD_PARTY_LICENSES.md](file:///home/sefaul/Projects/obsidian-lab/THIRD_PARTY_LICENSES.md), and [ASSETS.md](file:///home/sefaul/Projects/obsidian-lab/ASSETS.md) for the complete asset & license ledger.
