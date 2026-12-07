import { fileURLToPath } from 'node:url'
/**
 * The Obsidian Lab — Phase 4 12-Scenario Dual-GPU Hardware Browser Validator
 * ==========================================================================
 * Serves compiled `dist/` via a local ephemeral HTTP server and runs ALL 12
 * required Phase 4 interaction, animation, lighting, camera, SefaOS, and idle
 * demand-rendering validation scenarios on real hardware Chrome GPU
 * (NVIDIA GTX 1650 via `--nvidia-prime` OR Intel Iris Xe default) at 1920x1080.
 *
 * Also measures live Before vs After `MaterialRegistry` GPU VRAM (`?dedup=0` vs
 * default deduplicated `?p4=1`) and saves Playwright visual verification screenshots
 * into `blender/renders/phase4/browser/`.
 */

import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST_DIR = path.join(ROOT, 'dist')
const SHOT_DIR = path.join(ROOT, 'blender', 'renders', 'phase4', 'browser')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.hdr': 'application/octet-stream',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

function parseArgs(argv) {
  const opts = {
    nvidiaPrime: false,
    quality: 'high',
    screenshots: false,
    outJson: path.join(ROOT, 'blender', 'exports', 'phase4-bench.json'),
  }
  for (const arg of argv) {
    if (arg === '--nvidia-prime') opts.nvidiaPrime = true
    else if (arg === '--screenshots') opts.screenshots = true
    else if (arg.startsWith('--quality=')) opts.quality = arg.split('=')[1]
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
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' })
        res.end(data)
      })
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }))
  })
}

async function sampleContinuous(page, durationMs = 2000) {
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
  }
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

  try {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })

    // -----------------------------------------------------------------------
    // 0. Measure Baseline WITHOUT MaterialRegistry deduplication (`?p4=1&dedup=0`)
    // -----------------------------------------------------------------------
    const basePage = await ctx.newPage()
    await basePage.goto(`${url}/?p4=1&dedup=0`, { waitUntil: 'networkidle' })
    await basePage.waitForFunction(() => window.__OBSIDIAN_BENCH__?.getState().modelLoaded === true, null, { timeout: 30000 })
    await basePage.waitForTimeout(900)
    const beforeDedupGl = await basePage.evaluate(() => window.__OBSIDIAN_BENCH__.getGlStats())
    await basePage.close()

    // -----------------------------------------------------------------------
    // Main Phase 4 Page WITH MaterialRegistry deduplication (`?p4=1`)
    // -----------------------------------------------------------------------
    const page = await ctx.newPage()
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text())
    })
    page.on('pageerror', (e) => pageErrors.push(String(e)))

    const t0 = Date.now()
    await page.goto(`${url}/?p4=1`, { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window.__OBSIDIAN_BENCH__?.getState().modelLoaded === true, null, { timeout: 30000 })
    await page.waitForTimeout(900)
    const wallLoadMs = Date.now() - t0

    await page.evaluate((q) => {
      window.__OBSIDIAN_BENCH__.setQuality(q)
      window.__OBSIDIAN_BENCH__.setLightingMode('lightmap_hybrid')
      window.__OBSIDIAN_BENCH__.setLightingPreset('twilight')
    }, opts.quality)
    await page.waitForTimeout(600)

    const afterDedupGl = await page.evaluate(() => ({
      gl: window.__OBSIDIAN_BENCH__.getGlStats(),
      dedup: window.__OBSIDIAN_BENCH__.getDedupStats(),
    }))

    const gpuStr = afterDedupGl.gl.gpuRenderer
    const isSoftware = /swiftshader|llvmpipe|softpipe/i.test(gpuStr)
    if (isSoftware) {
      throw new Error(`Software WebGL renderer detected (${gpuStr}) — refusing to report software benchmark!`)
    }

    const report = {
      gpuRenderer: gpuStr,
      isHardwareGpu: true,
      displayNote: 'Headless Chrome rAF runs locked to host 60 Hz display vsync (~16.67 ms cadence); inspect avgMs/p50Ms/p95Ms/p99Ms tail latency alongside FPS.',
      quality: opts.quality,
      viewport: '1920x1080',
      wallLoadMs,
      materialRegistryVerification: {
        beforeDedupEstTexMB: beforeDedupGl.estTexMB,
        beforeDedupTextures: beforeDedupGl.textures,
        afterDedupEstTexMB: afterDedupGl.gl.estTexMB,
        afterDedupTextures: afterDedupGl.gl.textures,
        measuredLiveSavingsMB: Number((beforeDedupGl.estTexMB - afterDedupGl.gl.estTexMB).toFixed(1)),
        registryReported: afterDedupGl.dedup,
      },
      scenarios: {},
    }

    const shot = async (name) => {
      if (!opts.screenshots) return
      await page.waitForTimeout(250)
      await page.screenshot({ path: path.join(SHOT_DIR, name) })
    }

    // Scenario 1: Continuous room overview rendering (Twilight)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('overview'))
    await page.waitForTimeout(600)
    report.scenarios.s01_overview_continuous = await sampleContinuous(page, 2200)
    await shot('b4_01_overview_twilight.png')
    console.log(`[S01 Overview] ${report.scenarios.s01_overview_continuous.fps} FPS | tris=${report.scenarios.s01_overview_continuous.triangles} calls=${report.scenarios.s01_overview_continuous.drawCalls}`)

    // Scenario 2: Every major inspection camera
    const inspectCams = [
      'entrance',
      'workstation',
      'macbook',
      'studioDisplay',
      'infrastructure',
      'serverRackDetail',
      'achievements',
      'achievement_03',
      'bookshelf',
      'featuredBook',
      'research',
      'researchTablet',
      'photoFrame',
      'window',
    ]
    const camResults = {}
    for (const cam of inspectCams) {
      await page.evaluate((c) => window.__OBSIDIAN_BENCH__.setView(c), cam)
      await page.waitForTimeout(1250)
      camResults[cam] = await sampleContinuous(page, 1000)
      if (cam === 'achievement_03') await shot('b4_07_achievement_focus.png')
      if (cam === 'researchTablet') await shot('b4_08_research_tablet.png')
    }
    report.scenarios.s02_inspection_cameras = camResults
    const minCamFps = Math.min(...Object.values(camResults).map((x) => x.fps))
    console.log(`[S02 Cameras] All ${inspectCams.length} cameras checked | min FPS=${minCamFps}`)

    // Scenario 3: Entrance camera movement + door opening sequence + skippable interrupt check
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.resetAll())
    await page.waitForTimeout(250)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setRenderMode('continuous')
      window.__OBSIDIAN_BENCH__.resetFrameSamples()
      window.__OBSIDIAN_BENCH__.playIntro()
    })
    await page.waitForTimeout(3200)
    const s03Full = await page.evaluate(() => ({
      frames: window.__OBSIDIAN_BENCH__.getFrameSamples(),
      state: {
        cameraView: window.__OBSIDIAN_BENCH__.getState().cameraView,
        doorOpen: window.__OBSIDIAN_BENCH__.getState().doorOpen,
        introPlaying: window.__OBSIDIAN_BENCH__.getState().introPlaying,
      },
      gl: window.__OBSIDIAN_BENCH__.getGlStats(),
    }))
    await shot('b4_03_entrance_door_open.png')
    // Also verify skip-intro interrupt mid-flight!
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.playIntro())
    await page.waitForTimeout(450)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.skipIntro())
    await page.waitForTimeout(300)
    const s03Skip = await page.evaluate(() => ({
      cameraView: window.__OBSIDIAN_BENCH__.getState().cameraView,
      introPlaying: window.__OBSIDIAN_BENCH__.getState().introPlaying,
      isTransitioning: window.__OBSIDIAN_BENCH__.getState().isTransitioning,
    }))
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setRenderMode('demand'))
    report.scenarios.s03_entrance_sequence = {
      fps: s03Full.frames.fps,
      p95Ms: s03Full.frames.p95Ms,
      p99Ms: s03Full.frames.p99Ms,
      endState: s03Full.state,
      skipInterruptVerified: s03Skip.cameraView === 'entranceArrived' && !s03Skip.introPlaying,
      skipState: s03Skip,
    }
    console.log(`[S03 Entrance Seq] ${s03Full.frames.fps} FPS | skipOK=${report.scenarios.s03_entrance_sequence.skipInterruptVerified}`)

    // Scenario 4: Repeated rapid camera transitions (stress-test GSAP conflict cancellation)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setRenderMode('continuous')
      window.__OBSIDIAN_BENCH__.resetFrameSamples()
    })
    const rapidSeq = ['achievements', 'window', 'research', 'infrastructure', 'bookshelf', 'workstation', 'overview']
    for (const c of rapidSeq) {
      await page.evaluate((v) => window.__OBSIDIAN_BENCH__.setView(v), c)
      await page.waitForTimeout(220)
    }
    await page.waitForTimeout(1300)
    const s04Res = await page.evaluate(() => ({
      frames: window.__OBSIDIAN_BENCH__.getFrameSamples(),
      finalView: window.__OBSIDIAN_BENCH__.getState().cameraView,
      isTransitioning: window.__OBSIDIAN_BENCH__.getState().isTransitioning,
    }))
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setRenderMode('demand'))
    report.scenarios.s04_rapid_camera_transitions = {
      fps: s04Res.frames.fps,
      avgMs: s04Res.frames.avgMs,
      p95Ms: s04Res.frames.p95Ms,
      p99Ms: s04Res.frames.p99Ms,
      settledCleanly: s04Res.finalView === 'overview' && !s04Res.isTransitioning,
    }
    console.log(`[S04 Rapid Transitions] ${s04Res.frames.fps} FPS | settled=${report.scenarios.s04_rapid_camera_transitions.settledCleanly}`)

    // Scenario 5: MacBook lid open/close animation
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('workstation'))
    await page.waitForTimeout(1200)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setRenderMode('continuous')
      window.__OBSIDIAN_BENCH__.resetFrameSamples()
      window.__OBSIDIAN_BENCH__.setMacbookOpen(false)
    })
    await page.waitForTimeout(1500)
    await shot('b4_04_macbook_closed.png')
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setMacbookOpen(true)
      window.__OBSIDIAN_BENCH__.setScreenAwake(true)
    })
    await page.waitForTimeout(1500)
    report.scenarios.s05_macbook_lid = await sampleContinuous(page, 800)
    console.log(`[S05 MacBook Lid] ${report.scenarios.s05_macbook_lid.fps} FPS | p99=${report.scenarios.s05_macbook_lid.p99Ms}ms`)

    // Scenario 6: Server rack door open/close animation
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('infrastructure'))
    await page.waitForTimeout(1200)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setRenderMode('continuous')
      window.__OBSIDIAN_BENCH__.resetFrameSamples()
      window.__OBSIDIAN_BENCH__.setRackDoorOpen(true)
    })
    await page.waitForTimeout(1600)
    const s06Open = await sampleContinuous(page, 1200)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setRackDoorOpen(false))
    await page.waitForTimeout(1500)
    report.scenarios.s06_rack_door = s06Open
    console.log(`[S06 Rack Door] ${s06Open.fps} FPS | p99=${s06Open.p99Ms}ms`)

    // Scenario 7: Featured book pull/return inspection
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('featuredBook'))
    await page.waitForTimeout(1200)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setActiveBook(3))
    await page.waitForTimeout(1300)
    await shot('b4_06_book_pulled.png')
    report.scenarios.s07_book_pull = await sampleContinuous(page, 1200)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setActiveBook(null))
    await page.waitForTimeout(1200)
    console.log(`[S07 Book Pull] ${report.scenarios.s07_book_pull.fps} FPS`)

    // Scenario 8: Server LED state switching + cooling fan spin
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setView('infrastructure')
      window.__OBSIDIAN_BENCH__.setRackDoorOpen(true)
      window.__OBSIDIAN_BENCH__.setFansRunning(true)
    })
    await page.waitForTimeout(1400)
    for (const st of ['healthy', 'processing', 'warning', 'unavailable', 'processing']) {
      await page.evaluate((s) => window.__OBSIDIAN_BENCH__.setServerLedState(s), st)
      await page.waitForTimeout(350)
    }
    await shot('b4_05_rack_open_processing.png')
    report.scenarios.s08_leds_and_fans = await sampleContinuous(page, 1600)
    console.log(`[S08 LEDs+Fans] ${report.scenarios.s08_leds_and_fans.fps} FPS | calls=${report.scenarios.s08_leds_and_fans.drawCalls}`)

    // Scenario 9: Day / Night lighting switching
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('overview'))
    await page.waitForTimeout(1200)
    const tSw0 = Date.now()
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setLightingPreset('daylight'))
    await page.waitForTimeout(800)
    const daySample = await sampleContinuous(page, 1600)
    await shot('b4_02_overview_daylight.png')
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setLightingPreset('twilight'))
    await page.waitForTimeout(800)
    const twiSample = await sampleContinuous(page, 1400)
    report.scenarios.s09_day_night_switch = {
      daylight: daySample,
      twilight: twiSample,
      switchSettleMs: Date.now() - tSw0,
      vramStableAfterSwitch: Math.abs(daySample.estTexMB - twiSample.estTexMB) <= 1.0,
    }
    console.log(`[S09 Day/Night] Day=${daySample.fps} FPS (${daySample.estTexMB}MB) | Twi=${twiSample.fps} FPS (${twiSample.estTexMB}MB)`)

    // Scenario 10: Multiple simultaneous interactions (worst-case interactive load!)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setView('overview')
      window.__OBSIDIAN_BENCH__.setLightingPreset('daylight')
      window.__OBSIDIAN_BENCH__.setDoorOpen(true)
      window.__OBSIDIAN_BENCH__.setRackDoorOpen(true)
      window.__OBSIDIAN_BENCH__.setFansRunning(true)
      window.__OBSIDIAN_BENCH__.setServerLedState('processing')
      window.__OBSIDIAN_BENCH__.setActiveBook(3)
      window.__OBSIDIAN_BENCH__.setSteamEnabled(true)
      window.__OBSIDIAN_BENCH__.setChairSwivelTarget(18)
    })
    await page.waitForTimeout(1100)
    report.scenarios.s10_simultaneous_interactions = await sampleContinuous(page, 2200)
    console.log(`[S10 Simultaneous] ${report.scenarios.s10_simultaneous_interactions.fps} FPS (p95=${report.scenarios.s10_simultaneous_interactions.p95Ms}ms p99=${report.scenarios.s10_simultaneous_interactions.p99Ms}ms) | calls=${report.scenarios.s10_simultaneous_interactions.drawCalls}`)

    // Scenario 11: Interactive SefaOS prototype on focused MacBook & Studio Display inside full Phase 4 room
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.resetAll()
      window.__OBSIDIAN_BENCH__.setLightingPreset('twilight')
      window.__OBSIDIAN_BENCH__.setView('macbook')
    })
    await page.waitForTimeout(1350)
    await page.click('[data-testid="dock-terminal-macbook"]')
    await page.waitForTimeout(250)
    const termInput = page.locator('[data-testid="sefaos-macbook"] input')
    await termInput.fill('whoami')
    await termInput.press('Enter')
    await page.waitForTimeout(300)
    const mbHasOut = await page.locator('[data-testid="sefaos-macbook"]').innerText()
    const mbBox = await page.locator('[data-testid="sefaos-macbook"]').boundingBox()
    await shot('b4_09_sefaos_macbook_in_lab.png')
    const s11Mac = await sampleContinuous(page, 1200)

    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('studioDisplay'))
    await page.waitForTimeout(1350)
    const sdHasOut = await page.locator('[data-testid="sefaos-studioDisplay"]').innerText()
    await shot('b4_10_sefaos_studio_in_lab.png')
    const s11Studio = await sampleContinuous(page, 1200)
    report.scenarios.s11_sefaos_in_full_lab = {
      macbook: s11Mac,
      studioDisplay: s11Studio,
      terminalExecuted: mbHasOut.includes('Building software beyond the interface'),
      dualScreenSynced: sdHasOut.includes('Building software beyond the interface'),
      macbookOverlayWithinViewport: Boolean(mbBox && mbBox.x > 100 && mbBox.y > 50 && mbBox.width > 400),
    }
    console.log(`[S11 SefaOS] Mac=${s11Mac.fps} FPS | Studio=${s11Studio.fps} FPS | synced=${report.scenarios.s11_sefaos_in_full_lab.dualScreenSynced}`)

    // Scenario 12: Idle demand-rendering behavior (must render ZERO idle frames once settled!)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.resetAll()
      window.__OBSIDIAN_BENCH__.setRenderMode('demand')
    })
    await page.waitForTimeout(2000)
    const fStart = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getRenderedFrames())
    await page.waitForTimeout(2500)
    const fEnd = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getRenderedFrames())
    report.scenarios.s12_idle_demand = {
      deltaFramesOver2500ms: fEnd - fStart,
      zeroIdleWasteVerified: fEnd - fStart === 0,
    }
    console.log(`[S12 Idle Demand] deltaFrames=${fEnd - fStart} over 2.5s | zeroIdleWaste=${fEnd - fStart === 0}`)

    report.consoleErrors = consoleErrors
    report.pageErrors = pageErrors
    report.errorFree = consoleErrors.length === 0 && pageErrors.length === 0
    report.timestamp = new Date().toISOString()

    fs.mkdirSync(path.dirname(opts.outJson), { recursive: true })
    fs.writeFileSync(opts.outJson, JSON.stringify(report, null, 2))
    console.log(`\n[Saved Phase 4 Benchmark] ${opts.outJson} | errors=${consoleErrors.length}/${pageErrors.length}`)
  } finally {
    await browser.close()
    server.close()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
