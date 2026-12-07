import { fileURLToPath } from 'node:url'
/**
 * The Obsidian Lab — Phase 5 Comprehensive Dual-GPU Hardware Validator & Visual Capture Suite
 * ===========================================================================================
 * Serves compiled `dist/` via an ephemeral local HTTP server and executes:
 *  - Actual network byte accounting (P0 GLBs, supplementary GLBs, KTX2 textures, HDRI, Basis WASM, JS/CSS)
 *  - Before vs After ref-counted MaterialRegistry GPU texture memory comparison
 *  - Single persistent <Canvas> DOM identity verification across all state/mode transitions
 *  - All 12 Phase 4 regression scenarios + Phase 5 production scenarios (onboarding, skip, session persistence,
 *    FloatingNav, rapid mid-transition interrupts, rapid SefaOS cycles, simultaneous SefaOS + lab motion,
 *    quality presets High/Medium/Low, Twilight/Daylight VRAM stability, keyboard nav, reduced motion,
 *    idle 0-frame demand rendering, mobile 390x844 viewport emulation, Accessible HTML mode,
 *    simulated asset load failure + Retry recovery, and graceful WebGL fallback)
 *  - Captures ALL 15 required production browser screenshots into `blender/renders/phase5/`
 */

import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST_DIR = path.join(ROOT, 'dist')
const SHOT_DIR = path.join(ROOT, 'blender', 'renders', 'phase5')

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
}

function parseArgs(argv) {
  const opts = {
    nvidiaPrime: false,
    screenshots: false,
    outJson: path.join(ROOT, 'blender', 'exports', 'phase5-bench.json'),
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

async function sampleContinuous(page, durationMs = 1800) {
  await page.evaluate(() => {
    window.__OBSIDIAN_BENCH__.setRenderMode('continuous')
    window.__OBSIDIAN_BENCH__.resetFrameSamples()
  })
  await page.waitForTimeout(durationMs)
  const res = await page.evaluate(() => ({
    frames: window.__OBSIDIAN_BENCH__.getFrameSamples(),
    gl: window.__OBSIDIAN_BENCH__.getGlStats(),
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
    pixelRatio: res.gl.pixelRatio,
  }
}

async function waitLoaded(page, mode = 'all') {
  const fn =
    mode === 'p0'
      ? () => window.__OBSIDIAN_BENCH__?.getState().p0Loaded === true
      : () => window.__OBSIDIAN_BENCH__?.getState().allModulesLoaded === true
  await page.waitForFunction(fn, null, { timeout: 35000 })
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

  const attachErrorHooks = (p, label) => {
    p.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(`[${label}] ${m.text()}`)
    })
    p.on('pageerror', (e) => pageErrors.push(`[${label}] ${String(e)}`))
  }

  try {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })

    // =========================================================================
    // 1. Loading Experience + Automatic Entrance + Skip Intro + Session Memory
    // =========================================================================
    const introPage = await ctx.newPage()
    attachErrorHooks(introPage, 'intro')
    let releaseArch = null
    if (opts.screenshots) {
      await introPage.route('**/models/architecture.glb', async (route) => {
        await new Promise((r) => {
          releaseArch = r
          setTimeout(r, 900)
        })
        await route.continue()
      })
    }
    const navPromise = introPage.goto(`${url}/`, { waitUntil: 'domcontentloaded' })
    if (opts.screenshots) {
      await introPage.waitForSelector('[data-testid="loading-overlay"]', { timeout: 10000 })
      await introPage.waitForTimeout(220)
      await introPage.screenshot({ path: path.join(SHOT_DIR, 'p5_01_loading.png') })
      if (releaseArch) releaseArch()
    }
    await navPromise
    await waitLoaded(introPage, 'p0')
    await introPage.waitForTimeout(450)
    const introStateMid = await introPage.evaluate(() => ({
      introPlaying: window.__OBSIDIAN_BENCH__.getState().introPlaying,
      doorOpen: window.__OBSIDIAN_BENCH__.getState().doorOpen,
      cameraView: window.__OBSIDIAN_BENCH__.getState().cameraView,
    }))
    // Test skip intro button
    const skipVisible = await introPage.locator('[data-testid="skip-intro-btn"]').isVisible()
    if (skipVisible) {
      await introPage.locator('[data-testid="skip-intro-btn"]').click()
      await introPage.waitForTimeout(1200)
    }
    const introStateSkipped = await introPage.evaluate(() => ({
      introPlaying: window.__OBSIDIAN_BENCH__.getState().introPlaying,
      introCompleted: window.__OBSIDIAN_BENCH__.getState().introCompleted,
      cameraView: window.__OBSIDIAN_BENCH__.getState().cameraView,
      doorOpen: window.__OBSIDIAN_BENCH__.getState().doorOpen,
    }))
    if (opts.screenshots) {
      await waitLoaded(introPage, 'all')
      await introPage.waitForTimeout(350)
      await introPage.screenshot({ path: path.join(SHOT_DIR, 'p5_02_entrance.png') })
    }
    // Verify session persistence: reload in same tab should skip entrance automatically
    await introPage.reload({ waitUntil: 'networkidle' })
    await waitLoaded(introPage, 'p0')
    await introPage.waitForTimeout(450)
    const introAfterReload = await introPage.evaluate(() => ({
      introPlaying: window.__OBSIDIAN_BENCH__.getState().introPlaying,
      introCompleted: window.__OBSIDIAN_BENCH__.getState().introCompleted,
      cameraView: window.__OBSIDIAN_BENCH__.getState().cameraView,
    }))
    functionalChecks.onboardingAndSkip = {
      passed:
        introStateMid.doorOpen === true &&
        introStateSkipped.introPlaying === false &&
        introStateSkipped.introCompleted === true &&
        introAfterReload.introPlaying === false &&
        introAfterReload.cameraView === 'overview',
      mid: introStateMid,
      afterSkip: introStateSkipped,
      afterReload: introAfterReload,
    }
    await introPage.close()

    // =========================================================================
    // 2. Measure Baseline WITHOUT MaterialRegistry deduplication (`?dedup=0`)
    // =========================================================================
    const noDedupPage = await ctx.newPage()
    attachErrorHooks(noDedupPage, 'no-dedup')
    await noDedupPage.goto(`${url}/?skipIntro=1&dedup=0`, { waitUntil: 'networkidle' })
    await waitLoaded(noDedupPage, 'all')
    await noDedupPage.waitForTimeout(600)
    const beforeDedupGl = await noDedupPage.evaluate(() => window.__OBSIDIAN_BENCH__.getGlStats())
    await noDedupPage.close()

    // =========================================================================
    // 3. Main Production Session (Default KTX2 + Ref-Counted MaterialRegistry)
    // =========================================================================
    const page = await ctx.newPage()
    attachErrorHooks(page, 'main')

    const net = {
      p0GlbBytes: 0,
      suppGlbBytes: 0,
      ktx2Bytes: 0,
      hdriBytes: 0,
      wasmBasisBytes: 0,
      jsCssBytes: 0,
      otherBytes: 0,
      files: [],
    }
    const P0_NAMES = ['workstation.glb', 'architecture.glb', 'exterior.glb']
    page.on('response', async (resp) => {
      try {
        const u = resp.url()
        if (!u.startsWith(url)) return
        const buf = await resp.body()
        const b = buf.byteLength
        const p = new URL(u).pathname
        net.files.push({ path: p, bytes: b })
        if (p.endsWith('.glb')) {
          if (P0_NAMES.some((n) => p.endsWith(n))) net.p0GlbBytes += b
          else net.suppGlbBytes += b
        } else if (p.endsWith('.ktx2')) net.ktx2Bytes += b
        else if (p.endsWith('.hdr')) net.hdriBytes += b
        else if (p.includes('/basis/')) net.wasmBasisBytes += b
        else if (p.endsWith('.js') || p.endsWith('.css') || p.endsWith('.html')) net.jsCssBytes += b
        else net.otherBytes += b
      } catch {
        // Ignore aborted responses
      }
    })

    const t0 = Date.now()
    await page.goto(`${url}/?skipIntro=1`, { waitUntil: 'networkidle' })
    await waitLoaded(page, 'p0')
    const p0ReadyMs = Date.now() - t0
    await waitLoaded(page, 'all')
    const allReadyMs = Date.now() - t0
    await page.waitForTimeout(700)

    // Tag persistent DOM canvas element once to verify zero remounts across the entire test suite!
    await page.evaluate(() => {
      const c = document.querySelector('canvas')
      if (c) c.__obsidianCanvasId = 'PERSISTENT_CANVAS_V5'
    })

    const initialMeta = await page.evaluate(() => ({
      gl: window.__OBSIDIAN_BENCH__.getGlStats(),
      dedup: window.__OBSIDIAN_BENCH__.getDedupStats(),
      decoder: window.__OBSIDIAN_BENCH__.getDecoderCapabilities(),
      perf: window.__OBSIDIAN_BENCH__.getState().perf,
    }))

    // Scenario 1: Overview (Twilight, High)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setQuality('high')
      window.__OBSIDIAN_BENCH__.setLightingPreset('twilight')
      window.__OBSIDIAN_BENCH__.setView('overview')
    })
    await page.waitForTimeout(900)
    scenarios.overviewTwilightHigh = await sampleContinuous(page, 1800)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p5_03_overview_twilight.png') })

    // Scenario 2: Workstation Focus
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('workstation'))
    await page.waitForTimeout(1200)
    scenarios.workstationFocus = await sampleContinuous(page, 1500)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p5_04_workstation.png') })

    // Scenario 3: MacBook Focus + SefaOS Desktop + Terminal Execution
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setMacbookOpen(true)
      window.__OBSIDIAN_BENCH__.setScreenAwake(true)
      window.__OBSIDIAN_BENCH__.openApp('terminal')
      window.__OBSIDIAN_BENCH__.setView('macbook')
    })
    await page.waitForTimeout(1250)
    const mbVisible = await page.locator('[data-testid="sefaos-macbook"]').isVisible()
    const termInput = page.locator('[data-testid="sefaos-macbook"] input[aria-label="SefaOS Terminal Input"]')
    await termInput.fill('projects')
    await termInput.press('Enter')
    await page.waitForTimeout(300)
    const termOutputOk = await page.locator('[data-testid="sefaos-macbook"]').innerText()
    scenarios.macbookSefaOS = await sampleContinuous(page, 1500)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p5_05_macbook_sefaos.png') })

    // Scenario 4: Studio Display Focus + Synced SefaOS Architecture View
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.openApp('projects')
      window.__OBSIDIAN_BENCH__.selectProject('devconnect')
      window.__OBSIDIAN_BENCH__.setView('studioDisplay')
    })
    await page.waitForTimeout(1250)
    const sdVisible = await page.locator('[data-testid="sefaos-studioDisplay"]').isVisible()
    const sdText = await page.locator('[data-testid="sefaos-studioDisplay"]').innerText()
    scenarios.studioDisplaySefaOS = await sampleContinuous(page, 1500)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p5_06_studio_sefaos.png') })

    // Scenario 5: Rapid SefaOS Open/Close Cycles + Simultaneous Lab Motion
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setFansRunning(true)
      window.__OBSIDIAN_BENCH__.setServerLedState('processing')
      window.__OBSIDIAN_BENCH__.setSteamEnabled(true)
    })
    for (let i = 0; i < 8; i++) {
      await page.evaluate((idx) => {
        const apps = ['about', 'projects', 'terminal']
        const a = apps[idx % 3]
        if (idx % 2 === 0) window.__OBSIDIAN_BENCH__.closeApp(a)
        else window.__OBSIDIAN_BENCH__.openApp(a)
      }, i)
      await page.waitForTimeout(45)
    }
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.openApp('about')
      window.__OBSIDIAN_BENCH__.openApp('projects')
    })
    scenarios.sefaosPlusLabMotion = await sampleContinuous(page, 1500)
    functionalChecks.sefaosSyncAndStress = {
      passed:
        mbVisible &&
        sdVisible &&
        termOutputOk.includes('QuickMunch') &&
        sdText.includes('DevConnect Pro'),
      mbVisible,
      sdVisible,
    }

    // Scenario 6: Server Rack Open + Processing LEDs + Spinning Fans
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setRackDoorOpen(true)
      window.__OBSIDIAN_BENCH__.setFansRunning(true)
      window.__OBSIDIAN_BENCH__.setServerLedState('processing')
      window.__OBSIDIAN_BENCH__.setView('infrastructure')
    })
    await page.waitForTimeout(1300)
    scenarios.serverRackActive = await sampleContinuous(page, 1600)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p5_07_server_rack.png') })

    // Scenario 7: Achievement Gallery Wall
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setRackDoorOpen(false)
      window.__OBSIDIAN_BENCH__.setFansRunning(false)
      window.__OBSIDIAN_BENCH__.setSteamEnabled(false)
      window.__OBSIDIAN_BENCH__.setView('achievements')
    })
    await page.waitForTimeout(1250)
    scenarios.achievementGallery = await sampleContinuous(page, 1500)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p5_08_achievements.png') })

    // Scenario 8: Bookshelf + Featured Book Pulled Forward
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setActiveBook(2)
      window.__OBSIDIAN_BENCH__.setView('bookshelf')
    })
    await page.waitForTimeout(1250)
    scenarios.bookshelfFeatured = await sampleContinuous(page, 1500)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p5_09_bookshelf.png') })

    // Scenario 9: Research Corner
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setActiveBook(null)
      window.__OBSIDIAN_BENCH__.setView('research')
    })
    await page.waitForTimeout(1250)
    scenarios.researchCorner = await sampleContinuous(page, 1500)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p5_10_research.png') })

    // Scenario 10: Daylight Preset Switch + VRAM Stability Check
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setView('overview')
      window.__OBSIDIAN_BENCH__.setLightingPreset('daylight')
    })
    await page.waitForTimeout(1400)
    scenarios.daylightOverview = await sampleContinuous(page, 1700)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p5_11_daylight.png') })

    // Scenario 11: Twilight Window & Skyline + Reverse VRAM Stability Check
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setLightingPreset('twilight')
      window.__OBSIDIAN_BENCH__.setView('window')
    })
    await page.waitForTimeout(1400)
    scenarios.twilightWindow = await sampleContinuous(page, 1500)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p5_12_twilight_window.png') })

    const texDeltaAfterDayNight = Number(
      Math.abs(scenarios.twilightWindow.estTexMB - scenarios.overviewTwilightHigh.estTexMB).toFixed(2),
    )
    functionalChecks.dayNightVramStability = {
      passed: texDeltaAfterDayNight <= 0.5,
      twilightBeforeMB: scenarios.overviewTwilightHigh.estTexMB,
      daylightMB: scenarios.daylightOverview.estTexMB,
      twilightAfterMB: scenarios.twilightWindow.estTexMB,
      deltaMB: texDeltaAfterDayNight,
    }

    // Scenario 12: Quality Presets (Medium & Low)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setView('overview')
      window.__OBSIDIAN_BENCH__.setQuality('medium')
    })
    await page.waitForTimeout(1200)
    scenarios.overviewMedium = await sampleContinuous(page, 1600)

    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setQuality('low'))
    await page.waitForTimeout(600)
    scenarios.overviewLow = await sampleContinuous(page, 1600)
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p5_13_low_quality.png') })

    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setQuality('high'))
    await page.waitForTimeout(400)

    // Scenario 13: FloatingNav Rapid Mid-Transition Interruption + Keyboard Navigation
    await page.locator('[data-testid="nav-journey"]').click()
    await page.waitForTimeout(180)
    await page.locator('[data-testid="nav-research"]').click()
    await page.waitForTimeout(160)
    await page.locator('[data-testid="nav-about"]').click()
    await page.waitForTimeout(160)
    await page.locator('[data-testid="nav-lab"]').click()
    await page.waitForTimeout(1300)
    const afterRapidNav = await page.evaluate(() => ({
      cameraView: window.__OBSIDIAN_BENCH__.getState().cameraView,
      isTransitioning: window.__OBSIDIAN_BENCH__.getState().isTransitioning,
    }))
    // Keyboard shortcuts: 5 -> T -> T -> E -> Esc
    await page.keyboard.press('5')
    await page.waitForTimeout(250)
    const kbView5 = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getState().cameraView)
    await page.keyboard.press('t')
    await page.waitForTimeout(250)
    const kbPresetDay = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getState().lightingPreset)
    await page.keyboard.press('t')
    await page.waitForTimeout(250)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(1200)
    const kbAfterEsc = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getState().cameraView)
    functionalChecks.rapidNavAndKeyboard = {
      passed:
        afterRapidNav.cameraView === 'overview' &&
        afterRapidNav.isTransitioning === false &&
        kbView5 === 'infrastructure' &&
        kbPresetDay === 'daylight' &&
        kbAfterEsc === 'overview',
      afterRapidNav,
      kbView5,
      kbPresetDay,
      kbAfterEsc,
    }

    // Scenario 14: Reduced Motion Mode
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setReducedMotion(true)
      window.__OBSIDIAN_BENCH__.setView('bookshelf')
    })
    await page.waitForTimeout(180)
    const rmState = await page.evaluate(() => ({
      cameraView: window.__OBSIDIAN_BENCH__.getState().cameraView,
      isTransitioning: window.__OBSIDIAN_BENCH__.getState().isTransitioning,
    }))
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setView('overview')
      window.__OBSIDIAN_BENCH__.setReducedMotion(false)
    })
    await page.waitForTimeout(350)
    functionalChecks.reducedMotion = {
      passed: rmState.cameraView === 'bookshelf' && rmState.isTransitioning === false,
      rmState,
    }

    // Scenario 15: Idle Demand-Rendering Verification (must render 0 frames while idle!)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.resetAll()
      window.__OBSIDIAN_BENCH__.setRenderMode('demand')
    })
    await page.waitForTimeout(1400)
    const idleStartFrames = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getRenderedFrames())
    await page.waitForTimeout(2500)
    const idleEndFrames = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getRenderedFrames())
    const idleDelta = idleEndFrames - idleStartFrames
    functionalChecks.idleDemandRendering = {
      passed: idleDelta === 0,
      idleFramesOver2500ms: idleDelta,
    }

    // Scenario 16: Accessible HTML Portfolio Mode Toggle + Persistent Canvas Check
    await page.locator('[data-testid="toggle-accessible-mode"]').click()
    await page.waitForTimeout(300)
    const a11yVisible = await page.locator('[data-testid="accessible-portfolio"]').isVisible()
    const a11yHeadings = await page.locator('[data-testid="accessible-portfolio"] h2').allInnerTexts()
    if (opts.screenshots) await page.screenshot({ path: path.join(SHOT_DIR, 'p5_15_accessible_mode.png') })
    await page.locator('[data-testid="return-to-3d-btn"]').click()
    await page.waitForTimeout(300)
    const canvasIdentity = await page.evaluate(() => document.querySelector('canvas')?.__obsidianCanvasId ?? null)
    functionalChecks.accessibleModeAndPersistentCanvas = {
      passed:
        a11yVisible &&
        a11yHeadings.includes('About') &&
        a11yHeadings.includes('Engineering Projects') &&
        a11yHeadings.includes('Contact') &&
        canvasIdentity === 'PERSISTENT_CANVAS_V5',
      a11yVisible,
      a11yHeadings,
      canvasIdentity,
    }

    // =========================================================================
    // 4. Mobile Viewport Emulation (390x844 Portrait Touch Layout)
    // =========================================================================
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    })
    const mobilePage = await mobileCtx.newPage()
    attachErrorHooks(mobilePage, 'mobile')
    await mobilePage.goto(`${url}/?skipIntro=1`, { waitUntil: 'networkidle' })
    await waitLoaded(mobilePage, 'all')
    await mobilePage.waitForTimeout(800)
    scenarios.mobileViewport390x844 = await sampleContinuous(mobilePage, 1500)
    if (opts.screenshots) await mobilePage.screenshot({ path: path.join(SHOT_DIR, 'p5_14_mobile_viewport.png') })
    // Verify tapping About opens readable Mobile SefaOS sheet cleanly
    await mobilePage.locator('[data-testid="nav-about"]').click()
    await mobilePage.waitForTimeout(1200)
    const mobileSheetVisible = await mobilePage.locator('[data-testid="mobile-sefaos-sheet"]').isVisible()
    functionalChecks.mobileEmulation = {
      passed: mobileSheetVisible && scenarios.mobileViewport390x844.fps >= 30,
      note: 'Playwright 390x844 mobile viewport emulation on desktop host GPU (NOT physical mobile device telemetry)',
      mobileSheetVisible,
      fps: scenarios.mobileViewport390x844.fps,
    }
    await mobileCtx.close()

    // =========================================================================
    // 5. Simulated Asset Load Failure + Retry Recovery (`?failModule=bookshelf`)
    // =========================================================================
    const errPage = await ctx.newPage()
    attachErrorHooks(errPage, 'error-retry')
    await errPage.goto(`${url}/?skipIntro=1&failModule=bookshelf`, { waitUntil: 'networkidle' })
    await waitLoaded(errPage, 'p0')
    await errPage.waitForSelector('[data-testid="asset-error-banner"]', { timeout: 10000 })
    const bannerVisible = await errPage.locator('[data-testid="asset-error-banner"]').isVisible()
    await errPage.locator('[data-testid="retry-assets-btn"]').click()
    await waitLoaded(errPage, 'all')
    await errPage.waitForTimeout(400)
    const bannerGone = !(await errPage.locator('[data-testid="asset-error-banner"]').isVisible())
    functionalChecks.assetErrorRetryRecovery = {
      passed: bannerVisible && bannerGone,
      bannerVisible,
      bannerGoneAfterRetry: bannerGone,
    }
    await errPage.close()

    // =========================================================================
    // 6. Graceful WebGL Unavailable Fallback (`?forceFallback=1`)
    // =========================================================================
    const fbPage = await ctx.newPage()
    attachErrorHooks(fbPage, 'webgl-fallback')
    await fbPage.goto(`${url}/?forceFallback=1`, { waitUntil: 'networkidle' })
    await fbPage.waitForSelector('[data-testid="accessible-portfolio"]', { timeout: 10000 })
    const fbText = await fbPage.locator('[data-testid="accessible-portfolio"]').innerText()
    const hasCanvas = (await fbPage.locator('canvas').count()) > 0
    functionalChecks.webglGracefulFallback = {
      passed: fbText.includes('3D WebGL Renderer Unavailable') && !hasCanvas,
      hasCanvas,
    }
    await fbPage.close()

    // =========================================================================
    // Compile Final Structured Report JSON
    // =========================================================================
    const totalNetworkBytes =
      net.p0GlbBytes + net.suppGlbBytes + net.ktx2Bytes + net.hdriBytes + net.wasmBasisBytes + net.jsCssBytes + net.otherBytes
    const mb = (b) => Number((b / (1024 * 1024)).toFixed(3))

    const report = {
      timestamp: new Date().toISOString(),
      gpuRenderer: initialMeta.gl.gpuRenderer,
      nvidiaPrime: opts.nvidiaPrime,
      viewport: '1920x1080',
      ktx2Active: initialMeta.decoder.ktx2Supported,
      decoderInitMs: initialMeta.decoder.decoderInitMs,
      compressedFormats: initialMeta.decoder.formats,
      timing: {
        p0ReadyMs,
        allReadyMs,
        reportedLoadTimeMs: initialMeta.perf.loadTimeMs,
      },
      networkTransferMB: {
        p0Glbs: mb(net.p0GlbBytes),
        supplementaryGlbs: mb(net.suppGlbBytes),
        externalKtx2Maps: mb(net.ktx2Bytes),
        hdri: mb(net.hdriBytes),
        basisWasmTranscoder: mb(net.wasmBasisBytes),
        jsCssHtml: mb(net.jsCssBytes),
        totalTransferred: mb(totalNetworkBytes),
      },
      textureMemoryComparison: {
        note: 'estTexMB sums actual block-compressed GPU mipmap bytes (BC7/BC1) on Three.js CompressedTexture resources; equivRgba8MB shows equivalent uncompressed RGBA8 footprint.',
        withoutDedupEstTexMB: beforeDedupGl.estTexMB,
        withoutDedupEquivRgba8MB: beforeDedupGl.equivRgba8MB,
        withoutDedupTextures: beforeDedupGl.textures,
        withDedupEstTexMB: initialMeta.gl.estTexMB,
        withDedupEquivRgba8MB: initialMeta.gl.equivRgba8MB,
        withDedupTextures: initialMeta.gl.textures,
        registryStats: initialMeta.dedup,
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

    console.log('\n=== PHASE 5 HARDWARE VALIDATION SUMMARY ===')
    console.log(`GPU:               ${report.gpuRenderer}`)
    console.log(`KTX2 Active:       ${report.ktx2Active} (decoder init: ${report.decoderInitMs} ms)`)
    console.log(
      `Network Transfer:  P0 GLBs=${report.networkTransferMB.p0Glbs} MB | Supp GLBs=${report.networkTransferMB.supplementaryGlbs} MB | Ext KTX2=${report.networkTransferMB.externalKtx2Maps} MB | Total=${report.networkTransferMB.totalTransferred} MB`,
    )
    console.log(
      `GPU Tex Estimate:  ${report.textureMemoryComparison.withDedupEstTexMB} MB KTX2 compressed (vs ${report.textureMemoryComparison.withDedupEquivRgba8MB} MB RGBA8; ${report.textureMemoryComparison.withoutDedupEstTexMB} MB without dedup)`,
    )
    console.log(
      `Overview (High):   ${scenarios.overviewTwilightHigh.fps} FPS | p50=${scenarios.overviewTwilightHigh.p50Ms}ms p95=${scenarios.overviewTwilightHigh.p95Ms}ms | ${scenarios.overviewTwilightHigh.triangles} tris | ${scenarios.overviewTwilightHigh.drawCalls} draw calls`,
    )
    console.log(
      `Overview (Med/Lo): Med=${scenarios.overviewMedium.fps} FPS (${scenarios.overviewMedium.drawCalls} calls) | Low=${scenarios.overviewLow.fps} FPS (${scenarios.overviewLow.drawCalls} calls)`,
    )
    console.log(
      `Mobile (390x844):  ${scenarios.mobileViewport390x844.fps} FPS | sheet=${functionalChecks.mobileEmulation.mobileSheetVisible}`,
    )
    const allFunctionalPassed = Object.values(functionalChecks).every((c) => c.passed)
    console.log(
      `Functional Checks: ${allFunctionalPassed ? 'ALL PASSED' : 'FAILURES DETECTED'} | Console/Page Errors: ${consoleErrors.length}/${pageErrors.length}`,
    )
    if (!allFunctionalPassed) {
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
