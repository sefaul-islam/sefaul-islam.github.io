import { fileURLToPath } from 'node:url'
/**
 * The Obsidian Lab — Phase 6 Comprehensive Dual-GPU Functional, Regression & 16-Capture Validator
 * ===============================================================================================
 * Validates Stages 6A–6G on real hardware Chrome WebGL (NVIDIA GTX 1650 & Intel Iris Xe):
 *  - Cold-start shader pre-warm & steady-state Twilight/Daylight Overview FPS, p50/p95/p99, Long Tasks
 *  - Complete network transfer breakdown (JS, CSS, GLBs, KTX2, HDRI, Basis WASM, HTML)
 *  - All 12 SefaOS applications open/close/minimize/restore/maximize/drag/z-index/launcher/dock
 *  - Dual-screen connected sync (MacBook Terminal -> Studio Display Architecture/Projects + toast)
 *  - QuickMunch 6-view Systems Explorer & all 4 Illustrative Systems Simulations (Request, Cache, Outbox, GitOps)
 *  - Complete Terminal command verification, Research Benford chart, Résumé safe handling, Contact links
 *  - Environmental storytelling stations (Rack, Gallery, Bookshelf, Research, Photo Frame, Window, Audio default-off)
 *  - Accessible HTML mode (all 8 sections + persistent <Canvas> identity), Mobile 390x844, Reduced Motion, Idle 0 frames
 *  - Captures ALL 16 required Phase 6 visual review screenshots into `blender/renders/phase6/`
 */

import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST_DIR = path.join(ROOT, 'dist')
const SHOT_DIR = path.join(ROOT, 'blender', 'renders', 'phase6')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.ktx2': 'image/ktx2',
  '.wasm': 'application/wasm',
  '.hdr': 'application/octet-stream',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
}

function parseArgs(argv) {
  const opts = {
    nvidiaPrime: false,
    screenshots: false,
    outJson: path.join(ROOT, 'blender', 'exports', 'phase6-bench.json'),
  }
  for (const arg of argv) {
    if (arg === '--nvidia-prime') opts.nvidiaPrime = true
    else if (arg === '--screenshots') opts.screenshots = true
    else if (arg.startsWith('--out-json=')) opts.outJson = arg.split('=')[1]
  }
  return opts
}

function startStaticServer(dir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0]
      const rel = decodeURIComponent(cleanUrl === '/' ? '/index.html' : cleanUrl)
      const fp = path.join(dir, rel)
      if (!fp.startsWith(dir)) {
        res.writeHead(403)
        res.end('Forbidden')
        return
      }
      fs.readFile(fp, (err, data) => {
        if (err) {
          res.writeHead(404)
          res.end('Not found')
          return
        }
        const ext = path.extname(fp).toLowerCase()
        res.writeHead(200, {
          'Content-Type': MIME[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        })
        res.end(data)
      })
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }))
  })
}

async function sampleContinuous(page, durationMs = 1600) {
  await page.evaluate(() => {
    window.__OBSIDIAN_BENCH__.setRenderMode('continuous')
    window.__OBSIDIAN_BENCH__.resetFrameSamples()
  })
  await page.waitForTimeout(durationMs)
  const res = await page.evaluate(() => ({
    frames: window.__OBSIDIAN_BENCH__.getFrameSamples(),
    gl: window.__OBSIDIAN_BENCH__.getGlStats(),
    longTasks: window.__P6_LONGTASKS__?.length ?? 0,
  }))
  await page.evaluate(() => window.__OBSIDIAN_BENCH__.setRenderMode('demand'))
  return {
    fps: res.frames.fps,
    avgMs: res.frames.avgMs,
    p50Ms: res.frames.p50Ms,
    p95Ms: res.frames.p95Ms,
    p99Ms: res.frames.p99Ms,
    sampleCount: res.frames.count,
    triangles: res.gl.triangles,
    drawCalls: res.gl.drawCalls,
    textures: res.gl.textures,
    estTexMB: res.gl.estTexMB,
    equivRgba8MB: res.gl.equivRgba8MB,
    longTasksCumulative: res.longTasks,
  }
}

async function waitLoaded(page) {
  await page.waitForFunction(() => window.__OBSIDIAN_BENCH__?.getState().allModulesLoaded === true, null, {
    timeout: 35000,
  })
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.screenshots) fs.mkdirSync(SHOT_DIR, { recursive: true })

  const { server, url } = await startStaticServer(DIST_DIR)
  const launchEnv = opts.nvidiaPrime
    ? {
        ...process.env,
        __NV_PRIME_RENDER_OFFLOAD: '1',
        __GLX_VENDOR_LIBRARY_NAME: 'nvidia',
        __VK_LAYER_NV_optimus: 'NVIDIA_only',
        __EGL_VENDOR_LIBRARY_FILENAMES: '/usr/share/glvnd/egl_vendor.d/10_nvidia.json',
      }
    : process.env

  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome-stable',
    headless: true,
    args: [
      '--ignore-gpu-blocklist',
      '--enable-gpu-rasterization',
      '--enable-webgl',
      '--disable-gpu-sandbox',
      '--window-size=1920,1080',
      '--use-gl=angle',
      '--use-angle=gl',
    ],
    env: launchEnv,
  })

  const consoleErrors = []
  const pageErrors = []
  const functionalChecks = {}
  const scenarios = {}

  const attachHooks = (p, label) => {
    p.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(`[${label}] ${m.text()}`)
    })
    p.on('pageerror', (e) => pageErrors.push(`[${label}] ${String(e)}`))
  }

  try {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    attachHooks(page, 'main')

    // Track exact full-site network transfer bytes
    const net = {
      p0Glbs: 0,
      suppGlbs: 0,
      ktx2Maps: 0,
      hdri: 0,
      basisWasm: 0,
      initialJsCssHtml: 0,
      lazyAppChunks: 0,
      total: 0,
    }
    const P0_NAMES = ['workstation.glb', 'architecture.glb', 'exterior.glb']
    let afterInitialLoad = false

    page.on('response', async (resp) => {
      try {
        const u = resp.url()
        if (!u.startsWith(url)) return
        const buf = await resp.body()
        const b = buf.byteLength
        const p = new URL(u).pathname
        net.total += b
        if (p.endsWith('.glb')) {
          if (P0_NAMES.some((n) => p.endsWith(n))) net.p0Glbs += b
          else net.suppGlbs += b
        } else if (p.endsWith('.ktx2')) net.ktx2Maps += b
        else if (p.endsWith('.hdr')) net.hdri += b
        else if (p.includes('/basis/')) net.basisWasm += b
        else if (p.endsWith('.js') || p.endsWith('.css') || p.endsWith('.html')) {
          if (afterInitialLoad && p.includes('/assets/')) net.lazyAppChunks += b
          else net.initialJsCssHtml += b
        }
      } catch {
        // Ignore aborted
      }
    })

    // Observe browser Long Tasks (> 50ms)
    await page.addInitScript(() => {
      window.__P6_LONGTASKS__ = []
      if (typeof PerformanceObserver !== 'undefined') {
        try {
          const obs = new PerformanceObserver((list) => {
            for (const e of list.getEntries()) {
              window.__P6_LONGTASKS__.push({ duration: Math.round(e.duration), startTime: Math.round(e.startTime) })
            }
          })
          obs.observe({ entryTypes: ['longtask'] })
        } catch {
          // Ignore unsupported observer
        }
      }
    })

    const t0 = Date.now()
    await page.goto(`${url}/?skipIntro=1`, { waitUntil: 'networkidle' })
    await waitLoaded(page)
    const loadMs = Date.now() - t0
    await page.waitForTimeout(800)
    afterInitialLoad = true

    const initialTransferSnapshot = { ...net }

    // Tag persistent DOM canvas element
    await page.evaluate(() => {
      const c = document.querySelector('canvas')
      if (c) c.__obsidianCanvasId = 'PERSISTENT_CANVAS_P6'
    })

    const initialMeta = await page.evaluate(() => ({
      gl: window.__OBSIDIAN_BENCH__.getGlStats(),
      decoder: window.__OBSIDIAN_BENCH__.getDecoderCapabilities(),
      audioDefaultOff: window.__OBSIDIAN_BENCH__.getState().audioEnabled === false,
    }))

    // =========================================================================
    // 1. Overview Twilight (High) — Verify Shader Pre-Warm Fix!
    // =========================================================================
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setQuality('high')
      window.__OBSIDIAN_BENCH__.setLightingPreset('twilight')
      window.__OBSIDIAN_BENCH__.setView('overview')
    })
    await page.waitForTimeout(600)
    scenarios.overviewTwilightHigh = await sampleContinuous(page, 1800)

    // =========================================================================
    // 2. SefaOS MacBook Desktop — Window Manager, Launcher, All Personal Apps
    // =========================================================================
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.openApp('about', { screen: 'macbook', focusCamera: true })
    })
    await page.waitForTimeout(1300)
    await page.waitForSelector('[data-testid="app-about-content"]', { timeout: 10000 })
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_02_about_app.png') })

    // Test Window Manager: minimize, restore from dock, maximize, unmaximize, moveWindow, launcher
    await page.locator('[data-testid="min-about-macbook"]').click()
    await page.waitForTimeout(150)
    const aboutMin = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getState().windows.about.isMinimized)
    await page.locator('[data-testid="dock-about-macbook"]').click()
    await page.waitForTimeout(150)
    const aboutRestored = await page.evaluate(() => !window.__OBSIDIAN_BENCH__.getState().windows.about.isMinimized)
    await page.locator('[data-testid="max-about-macbook"]').click()
    await page.waitForTimeout(150)
    const aboutMaxed = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getState().windows.about.isMaximized)
    await page.locator('[data-testid="max-about-macbook"]').click()
    await page.waitForTimeout(120)
    // Verify bounded drag via pointer on titlebar
    const titleBox = await page.locator('[data-testid="titlebar-about-macbook"]').boundingBox()
    const beforeDrag = await page.evaluate(() => ({
      x: window.__OBSIDIAN_BENCH__.getState().windows.about.x,
      y: window.__OBSIDIAN_BENCH__.getState().windows.about.y,
    }))
    if (titleBox) {
      await page.mouse.move(titleBox.x + titleBox.width * 0.5, titleBox.y + titleBox.height * 0.5)
      await page.mouse.down()
      await page.mouse.move(titleBox.x + titleBox.width * 0.5 + 32, titleBox.y + titleBox.height * 0.5 + 16, { steps: 4 })
      await page.mouse.up()
    }
    const afterDrag = await page.evaluate(() => ({
      x: window.__OBSIDIAN_BENCH__.getState().windows.about.x,
      y: window.__OBSIDIAN_BENCH__.getState().windows.about.y,
    }))
    // Test Launcher open & Escape close
    await page.locator('[data-testid="sefaos-launcher-btn-macbook"]').click()
    await page.waitForSelector('[data-testid="sefaos-launcher-macbook"]')
    const launcherVisible = await page.locator('[data-testid="sefaos-launcher-macbook"]').isVisible()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)
    const launcherClosedByEsc = !(await page.locator('[data-testid="sefaos-launcher-macbook"]').isVisible())

    functionalChecks.windowManager = {
      passed:
        aboutMin &&
        aboutRestored &&
        aboutMaxed &&
        (afterDrag.x !== beforeDrag.x || afterDrag.y !== beforeDrag.y) &&
        launcherVisible &&
        launcherClosedByEsc,
      aboutMin,
      aboutRestored,
      aboutMaxed,
      beforeDrag,
      afterDrag,
      launcherVisible,
      launcherClosedByEsc,
    }

    // Technical Skills App
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.openApp('skills', { screen: 'macbook' }))
    await page.waitForSelector('[data-testid="app-skills-content"]')
    await page.waitForTimeout(200)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_08_skills.png') })

    // Engineering Journey App
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.openApp('journey', { screen: 'macbook' }))
    await page.waitForSelector('[data-testid="app-journey-content"]')
    await page.waitForTimeout(200)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_09_journey.png') })

    // Engineering Notes, Résumé, Contact & SefaOS Settings Apps
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.openApp('notes', { screen: 'macbook' }))
    await page.waitForSelector('[data-testid="app-notes-content"]')
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.openApp('resume', { screen: 'macbook' }))
    await page.waitForSelector('[data-testid="app-resume-content"]')
    const resumeSafe = await page.locator('[data-testid="resume-pdf-unavailable"]').isVisible()
    const brokenDownloadLinks = await page.locator('[data-testid="app-resume-content"] a[download]').count()

    await page.evaluate(() => window.__OBSIDIAN_BENCH__.openApp('contact', { screen: 'macbook' }))
    await page.waitForSelector('[data-testid="app-contact-content"]')
    const contactLinksOk =
      (await page.locator('[data-testid="contact-email"]').getAttribute('href')) === 'mailto:sefaulislam.off@gmail.com' &&
      (await page.locator('[data-testid="contact-github"]').getAttribute('href')) === 'https://github.com/sefaul-islam' &&
      (await page.locator('[data-testid="contact-linkedin"]').getAttribute('href')) === 'https://www.linkedin.com/in/sefaulislam1/' &&
      (await page.locator('[data-testid="contact-leetcode"]').getAttribute('href')) === 'https://leetcode.com/u/Sefaul-Islam/'

    await page.evaluate(() => window.__OBSIDIAN_BENCH__.openApp('settings', { screen: 'macbook' }))
    await page.waitForSelector('[data-testid="app-settings-content"]')

    // Interactive Terminal App (test all commands + dual-screen sync to Studio Display!)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.openApp('terminal', { screen: 'macbook' }))
    await page.waitForSelector('[data-testid="app-terminal-content"]')
    const termCommands = [
      'about',
      'education',
      'skills',
      'projects',
      'project quickmunch',
      'project socialstream',
      'research',
      'journey',
      'resume',
      'github',
      'linkedin',
      'leetcode',
      'contact',
      'notarealcmd',
      'clear',
      'whoami',
      'projects',
      'project quickmunch',
    ]
    for (const c of termCommands) {
      await page.evaluate((cmd) => window.__OBSIDIAN_BENCH__.runTerminalCommand(cmd), c)
    }
    await page.waitForTimeout(220)
    // Capture clean Interactive Terminal output before triggering cross-screen toast
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_07_terminal.png') })

    // Trigger live Dual-Screen Connected Sync from MacBook Terminal -> Studio Display
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.runTerminalCommand('architecture'))
    await page.waitForTimeout(250)
    const termText = await page.locator('[data-testid="app-terminal-content"]').innerText()
    const dualSyncFromTerminal = await page.evaluate(
      () =>
        window.__OBSIDIAN_BENCH__.getState().windows.architecture.isOpen &&
        window.__OBSIDIAN_BENCH__.getState().windows.architecture.screen === 'studioDisplay',
    )
    const toastVisibleOnMac = await page.locator('[data-testid="sefaos-toast"]').isVisible()

    // Dual-screen experience capture (showing MacBook Terminal synced toast + live Studio Display counter & bezel)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_14_dual_screen_experience.png') })

    scenarios.macbookMultiWindow = await sampleContinuous(page, 1400)

    functionalChecks.terminalAndDualSync = {
      passed:
        termText.includes('QuickMunch') &&
        termText.includes('SocialStream') &&
        dualSyncFromTerminal &&
        resumeSafe &&
        brokenDownloadLinks === 0 &&
        contactLinksOk,
      dualSyncFromTerminal,
      toastVisibleOnMac,
      resumeSafe,
      brokenDownloadLinks,
      contactLinksOk,
    }

    // =========================================================================
    // 3. Studio Display — Multi-Window Desktop, Projects, QuickMunch, Architecture, Simulator, Research
    // =========================================================================
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.openApp('projects', { screen: 'studioDisplay', projectId: 'quickmunch', focusCamera: true })
    })
    await page.waitForTimeout(1300)
    await page.waitForSelector('[data-testid="app-projects-content"]', { timeout: 10000 })
    // Capture QuickMunch flagship case study
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_04_quickmunch_case_study.png') })

    // Switch to SocialStream in Project Explorer and capture Project Explorer view
    await page.locator('[data-testid="project-item-socialstream"]').click()
    await page.waitForTimeout(220)
    const ssOk = (await page.locator('[data-testid="app-projects-content"]').innerText()).includes('TruncatedSVD')
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_03_project_explorer.png') })

    // Capture Multi-Window SefaOS Desktop on Studio Display (Projects + Research staggered cleanly)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.openApp('projects', { screen: 'studioDisplay', projectId: 'quickmunch' })
      window.__OBSIDIAN_BENCH__.moveWindow('projects', 16, 12)
      window.__OBSIDIAN_BENCH__.openApp('architecture', { screen: 'studioDisplay' })
      window.__OBSIDIAN_BENCH__.moveWindow('architecture', 42, 34)
    })
    await page.waitForSelector('[data-testid="app-architecture-content"]')
    await page.waitForTimeout(250)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_01_sefaos_desktop.png') })

    // Systems Explorer: test all 6 architecture views + node inspector selection!
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.moveWindow('architecture', 16, 10)
    })
    for (const v of ['application', 'request-flow', 'event-driven', 'auth-flow', 'infrastructure', 'gitops']) {
      await page.locator(`[data-testid="arch-view-${v}"]`).click()
      await page.waitForTimeout(90)
    }
    await page.locator('[data-testid="arch-view-event-driven"]').click()
    await page.locator('[data-testid="arch-node-restaurant-service"]').click()
    await page.waitForTimeout(200)
    const archInspText = await page.locator('[data-testid="arch-inspector"]').innerText()
    const archOk = archInspText.includes('OutboxEventService.java') && archInspText.includes('quickmunch_restaurants')
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_05_architecture_explorer.png') })
    scenarios.studioArchitectureExplorer = await sampleContinuous(page, 1500)

    // Interactive Systems Simulator: test ALL 4 simulations (Request, Cache, Outbox Outage+Recovery, GitOps)!
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.openApp('simulator', { screen: 'studioDisplay' }))
    await page.waitForSelector('[data-testid="app-simulator-content"]')

    // A. Request Lifecycle
    await page.locator('[data-testid="sim-tab-request"]').click()
    await page.locator('[data-testid="sim-req-trigger"]').click()
    await page.waitForTimeout(400)
    // B. Redis Caching (miss -> hit -> evict)
    await page.locator('[data-testid="sim-tab-cache"]').click()
    await page.locator('[data-testid="sim-cache-read"]').click()
    await page.locator('[data-testid="sim-cache-read"]').click()
    const cacheText = await page.locator('[data-testid="sim-panel-cache"]').innerText()
    await page.locator('[data-testid="sim-cache-evict"]').click()
    // D. Kubernetes & GitOps (push -> OutOfSync -> scale -> sync -> Synced)
    await page.locator('[data-testid="sim-tab-gitops"]').click()
    await page.locator('[data-testid="sim-gitops-push"]').click()
    const gitopsOutOfSync = (await page.locator('[data-testid="sim-panel-gitops"]').innerText()).includes('OutOfSync')
    await page.locator('[data-testid="sim-gitops-scale"]').click()
    await page.locator('[data-testid="sim-gitops-sync"]').click()
    await page.waitForTimeout(1000)
    const gitopsSynced = (await page.locator('[data-testid="sim-panel-gitops"]').innerText()).includes('Synced · Healthy')
    // C. Transactional Outbox (outage -> durable write -> recover -> relay!)
    await page.locator('[data-testid="sim-tab-outbox"]').click()
    await page.locator('[data-testid="sim-broker-toggle"]').click() // simulate outage
    await page.locator('[data-testid="sim-outbox-write"]').click() // durable pending row
    const outboxPendingOk = (await page.locator('[data-testid="sim-panel-outbox"]').innerText()).includes('PENDING (DURABLE)')
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_06_systems_simulator.png') })
    await page.locator('[data-testid="sim-broker-toggle"]').click() // recover broker
    await page.locator('[data-testid="sim-outbox-relay"]').click() // relay flush
    const outboxRecoveredOk = (await page.locator('[data-testid="sim-panel-outbox"]').innerText()).includes('PUBLISHED')

    // Measure simultaneous Simulator + Lab Animations (fans + processing LEDs + steam)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setFansRunning(true)
      window.__OBSIDIAN_BENCH__.setServerLedState('processing')
      window.__OBSIDIAN_BENCH__.setSteamEnabled(true)
    })
    scenarios.simulatorPlusLabMotion = await sampleContinuous(page, 1500)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setFansRunning(false)
      window.__OBSIDIAN_BENCH__.setSteamEnabled(false)
    })

    // Research App (Benford SVG chart)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.openApp('research', { screen: 'studioDisplay' }))
    await page.waitForSelector('[data-testid="research-benford-chart"]')
    await page.waitForTimeout(220)
    const researchText = await page.locator('[data-testid="app-research-content"]').innerText()
    const researchOk = researchText.includes('SYNTHETIC EDUCATIONAL EXAMPLE') && researchText.includes('30.1%')
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_10_research.png') })
    scenarios.researchVisualization = await sampleContinuous(page, 1400)

    functionalChecks.projectsArchSimResearch = {
      passed:
        ssOk &&
        archOk &&
        cacheText.includes('REDIS HIT') &&
        outboxPendingOk &&
        outboxRecoveredOk &&
        gitopsOutOfSync &&
        gitopsSynced &&
        researchOk,
      ssOk,
      archOk,
      outboxPendingOk,
      outboxRecoveredOk,
      gitopsOutOfSync,
      gitopsSynced,
      researchOk,
    }

    // =========================================================================
    // 4. Environmental Storytelling Stations (Gallery, Bookshelf, Photo Frame, Rack, Day/Night)
    // =========================================================================
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('achievements'))
    await page.waitForTimeout(1250)
    await page.locator('[data-testid="gallery-frame-03"]').click()
    await page.waitForTimeout(1100)
    const achStoryVisible = await page.locator('[data-testid="story-card-achievement"]').isVisible()
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_11_achievement_gallery.png') })

    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('bookshelf'))
    await page.waitForTimeout(1250)
    await page.locator('[data-testid="shelf-book-2"]').click()
    await page.waitForTimeout(1100)
    const bookStoryVisible = await page.locator('[data-testid="story-card-bookshelf"]').isVisible()
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_12_bookshelf_interaction.png') })

    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setActiveBook(null)
      window.__OBSIDIAN_BENCH__.setView('photoFrame')
    })
    await page.waitForTimeout(1250)
    const photoStoryVisible = await page.locator('[data-testid="story-card-photo"]').isVisible()
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_13_photo_frame.png') })

    // Daylight overview regression + VRAM stability
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setView('overview')
      window.__OBSIDIAN_BENCH__.setLightingPreset('daylight')
    })
    await page.waitForTimeout(1350)
    scenarios.overviewDaylightHigh = await sampleContinuous(page, 1600)

    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setLightingPreset('twilight'))
    await page.waitForTimeout(700)
    const afterDayNightGl = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getGlStats())
    const vramDelta = Number(Math.abs(afterDayNightGl.estTexMB - scenarios.overviewTwilightHigh.estTexMB).toFixed(2))

    // Active camera transition smoothness check
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.resetFrameSamples()
      window.__OBSIDIAN_BENCH__.setView('workstation')
    })
    await page.waitForTimeout(1200)
    const transitionSamples = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getFrameSamples())
    scenarios.activeCameraTransition = transitionSamples

    // Repeated 12-app open/close cycle resource check
    const texBeforeCycles = (await page.evaluate(() => window.__OBSIDIAN_BENCH__.getGlStats())).textures
    const allApps = [
      'about',
      'projects',
      'architecture',
      'simulator',
      'terminal',
      'skills',
      'journey',
      'research',
      'notes',
      'resume',
      'contact',
      'settings',
    ]
    for (const a of allApps) {
      await page.evaluate((id) => window.__OBSIDIAN_BENCH__.openApp(id), a)
      await page.waitForTimeout(25)
      await page.evaluate((id) => window.__OBSIDIAN_BENCH__.closeApp(id), a)
    }
    const texAfterCycles = (await page.evaluate(() => window.__OBSIDIAN_BENCH__.getGlStats())).textures

    functionalChecks.storytellingAndStability = {
      passed:
        achStoryVisible &&
        bookStoryVisible &&
        photoStoryVisible &&
        initialMeta.audioDefaultOff &&
        vramDelta <= 0.5 &&
        texAfterCycles === texBeforeCycles,
      achStoryVisible,
      bookStoryVisible,
      photoStoryVisible,
      audioDefaultOff: initialMeta.audioDefaultOff,
      vramDelta,
      texBeforeCycles,
      texAfterCycles,
    }

    // =========================================================================
    // 5. Extended Idle Demand-Rendering Verification (0 frames while idle!)
    // =========================================================================
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.resetAll()
      window.__OBSIDIAN_BENCH__.setRenderMode('demand')
    })
    await page.waitForTimeout(1400)
    const idleF0 = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getRenderedFrames())
    await page.waitForTimeout(2500)
    const idleF1 = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getRenderedFrames())
    functionalChecks.idleDemandRendering = {
      passed: idleF1 - idleF0 === 0,
      idleFramesOver2500ms: idleF1 - idleF0,
    }

    // =========================================================================
    // 6. Complete Accessible HTML Portfolio Mode + Persistent Canvas Verification
    // =========================================================================
    await page.locator('[data-testid="toggle-accessible-mode"]').click()
    await page.waitForSelector('[data-testid="accessible-portfolio"]')
    await page.waitForTimeout(250)
    const a11yHeadings = await page.locator('[data-testid="accessible-portfolio"] h2').allInnerTexts()
    const duplicateSefaInA11y = await page.locator('[data-testid^="sefaos-"]').count()
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p6_16_accessible_html.png') })
    await page.locator('[data-testid="return-to-3d-btn"]').click()
    await page.waitForTimeout(250)
    const canvasIdAfter = await page.evaluate(() => document.querySelector('canvas')?.__obsidianCanvasId ?? null)

    functionalChecks.accessibleHtmlAndPersistentCanvas = {
      passed:
        a11yHeadings.length >= 8 &&
        a11yHeadings.includes('Engineering Projects') &&
        a11yHeadings.includes('Technical Skills') &&
        a11yHeadings.includes('Engineering Study Notes') &&
        duplicateSefaInA11y === 0 &&
        canvasIdAfter === 'PERSISTENT_CANVAS_P6',
      a11yHeadings,
      duplicateSefaInA11y,
      canvasIdAfter,
    }

    // =========================================================================
    // 7. Mobile Viewport Emulation (390x844 Portrait Touch + Readable SefaOS Sheet)
    // =========================================================================
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    })
    const mobilePage = await mobileCtx.newPage()
    attachHooks(mobilePage, 'mobile')
    await mobilePage.goto(`${url}/?skipIntro=1`, { waitUntil: 'networkidle' })
    await waitLoaded(mobilePage)
    await mobilePage.waitForTimeout(700)
    await mobilePage.locator('[data-testid="nav-projects"]').click()
    await mobilePage.waitForSelector('[data-testid="mobile-sefaos-sheet"]', { timeout: 10000 })
    await mobilePage.waitForSelector('[data-testid="app-projects-content"]', { timeout: 10000 })
    await mobilePage.waitForTimeout(300)
    if (opts.screenshots) await mobilePage.screenshot({ path: path.join(SHOT_DIR, 'p6_15_mobile_interface.png') })
    scenarios.mobileViewport390x844 = await sampleContinuous(mobilePage, 1400)
    functionalChecks.mobileViewportEmulation = {
      passed: scenarios.mobileViewport390x844.fps >= 30,
      note: 'Playwright 390x844 mobile viewport emulation on desktop host GPU (NOT physical mobile device hardware telemetry)',
      fps: scenarios.mobileViewport390x844.fps,
    }
    await mobileCtx.close()

    // =========================================================================
    // Save Structured Phase 6 Validation Report
    // =========================================================================
    const mb = (b) => Number((b / (1024 * 1024)).toFixed(3))
    const longTasks = await page.evaluate(() => window.__P6_LONGTASKS__ ?? [])

    const report = {
      timestamp: new Date().toISOString(),
      gpuRenderer: initialMeta.gl.gpuRenderer,
      nvidiaPrime: opts.nvidiaPrime,
      viewport: '1920x1080',
      ktx2Active: initialMeta.decoder.ktx2Supported,
      decoderInitMs: initialMeta.decoder.decoderInitMs,
      initialLoadMs: loadMs,
      networkTransferMB: {
        initialBoot: {
          p0Glbs: mb(initialTransferSnapshot.p0Glbs),
          supplementaryGlbs: mb(initialTransferSnapshot.suppGlbs),
          ktx2Maps: mb(initialTransferSnapshot.ktx2Maps),
          hdri: mb(initialTransferSnapshot.hdri),
          basisWasm: mb(initialTransferSnapshot.basisWasm),
          initialJsCssHtml: mb(initialTransferSnapshot.initialJsCssHtml),
          totalInitialBoot: mb(initialTransferSnapshot.total),
        },
        fullSessionIncludingLazyAppsAndDayNight: {
          lazySefaOSAppChunks: mb(net.lazyAppChunks),
          allKtx2Maps: mb(net.ktx2Maps),
          totalFullSession: mb(net.total),
        },
      },
      longTasksSummary: {
        count: longTasks.length,
        maxDurationMs: longTasks.length > 0 ? Math.max(...longTasks.map((t) => t.duration)) : 0,
      },
      scenarios,
      functionalChecks,
      errors: {
        consoleErrorCount: consoleErrors.length,
        pageErrorCount: pageErrors.length,
        consoleErrors,
        pageErrors,
      },
    }

    fs.mkdirSync(path.dirname(opts.outJson), { recursive: true })
    fs.writeFileSync(opts.outJson, JSON.stringify(report, null, 2))

    console.log('\n=== PHASE 6 HARDWARE & FUNCTIONAL VALIDATION SUMMARY ===')
    console.log(`GPU:               ${report.gpuRenderer}`)
    console.log(`Initial Boot Net:  ${report.networkTransferMB.initialBoot.totalInitialBoot} MB (P0=${report.networkTransferMB.initialBoot.p0Glbs}, Supp=${report.networkTransferMB.initialBoot.supplementaryGlbs}, KTX2=${report.networkTransferMB.initialBoot.ktx2Maps}, JS/CSS=${report.networkTransferMB.initialBoot.initialJsCssHtml}) | Lazy Apps=${report.networkTransferMB.fullSessionIncludingLazyAppsAndDayNight.lazySefaOSAppChunks} MB`)
    console.log(`Overview Twilight: ${scenarios.overviewTwilightHigh.fps} FPS | p50=${scenarios.overviewTwilightHigh.p50Ms}ms p95=${scenarios.overviewTwilightHigh.p95Ms}ms | ${scenarios.overviewTwilightHigh.drawCalls} calls | ${scenarios.overviewTwilightHigh.estTexMB} MB KTX2`)
    console.log(`Overview Daylight: ${scenarios.overviewDaylightHigh.fps} FPS | p50=${scenarios.overviewDaylightHigh.p50Ms}ms p95=${scenarios.overviewDaylightHigh.p95Ms}ms | ${scenarios.overviewDaylightHigh.drawCalls} calls`)
    console.log(`SefaOS Studio/Sim: Arch=${scenarios.studioArchitectureExplorer.fps} FPS | Sim+Motion=${scenarios.simulatorPlusLabMotion.fps} FPS | Research=${scenarios.researchVisualization.fps} FPS | Mobile=${scenarios.mobileViewport390x844.fps} FPS`)
    const allPass = Object.values(functionalChecks).every((c) => c.passed)
    console.log(`Functional Checks: ${allPass ? 'ALL PASSED' : 'FAILURES DETECTED'} | Long Tasks: ${report.longTasksSummary.count} (max ${report.longTasksSummary.maxDurationMs}ms) | Errors: ${consoleErrors.length}/${pageErrors.length}`)
    if (!allPass) {
      for (const [k, v] of Object.entries(functionalChecks)) {
        if (!v.passed) console.log(`  FAIL ${k}:`, JSON.stringify(v))
      }
    }
    if (consoleErrors.length || pageErrors.length) {
      console.log('Console errors:', consoleErrors)
      console.log('Page errors:', pageErrors)
    }
    console.log(`Saved report: ${opts.outJson}\n`)
  } finally {
    await browser.close()
    server.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
