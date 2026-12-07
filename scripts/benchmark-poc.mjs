import { fileURLToPath } from 'node:url'
/**
 * The Obsidian Lab — Phase 2.5 Real Hardware Browser Benchmark & Screenshot Suite
 * ================================================================================
 * Serves the compiled production bundle (`dist/`) over a local ephemeral HTTP
 * server and drives real Chrome/Chromium via `playwright-core` with hardware
 * WebGL GPU acceleration enabled.
 *
 * Refuses to masquerade software rendering (SwiftShader/llvmpipe) as hardware
 * GPU performance — always records the exact `WEBGL_debug_renderer_info` string.
 */

import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST_DIR = path.join(ROOT, 'dist')
const DEFAULT_SHOT_DIR = path.join(ROOT, 'blender', 'renders', 'phase2_5')
const DEFAULT_OUT_JSON = path.join(ROOT, 'blender', 'exports', 'browser-benchmark.json')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.hdr': 'application/octet-stream',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
}

function parseArgs(argv) {
  const opts = {
    executablePath: '/usr/bin/google-chrome-stable',
    headless: true,
    angle: 'vulkan',
    ozone: '',
    width: 1920,
    height: 1080,
    screenshots: true,
    shotDir: DEFAULT_SHOT_DIR,
    outJson: DEFAULT_OUT_JSON,
    probeOnly: false,
    label: 'default',
    nvidiaPrime: false,
  }
  for (const arg of argv) {
    if (arg.startsWith('--browser=')) opts.executablePath = arg.split('=')[1]
    else if (arg === '--headed') opts.headless = false
    else if (arg === '--headless') opts.headless = true
    else if (arg.startsWith('--angle=')) opts.angle = arg.split('=')[1]
    else if (arg.startsWith('--ozone=')) opts.ozone = arg.split('=')[1]
    else if (arg.startsWith('--width=')) opts.width = Number(arg.split('=')[1])
    else if (arg.startsWith('--height=')) opts.height = Number(arg.split('=')[1])
    else if (arg === '--no-screenshots') opts.screenshots = false
    else if (arg.startsWith('--shot-dir=')) opts.shotDir = arg.split('=')[1]
    else if (arg.startsWith('--out-json=')) opts.outJson = arg.split('=')[1]
    else if (arg === '--probe-only') opts.probeOnly = true
    else if (arg.startsWith('--label=')) opts.label = arg.split('=')[1]
    else if (arg === '--nvidia-prime') opts.nvidiaPrime = true
  }
  return opts
}

function startStaticServer(dir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0]
      let rel = decodeURIComponent(cleanUrl === '/' ? '/index.html' : cleanUrl)
      const filePath = path.join(dir, rel)
      if (!filePath.startsWith(dir)) {
        res.writeHead(403)
        res.end('Forbidden')
        return
      }
      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404)
          res.end('Not found: ' + rel)
          return
        }
        const ext = path.extname(filePath).toLowerCase()
        res.writeHead(200, {
          'Content-Type': MIME[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        })
        res.end(data)
      })
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, url: `http://127.0.0.1:${addr.port}` })
    })
  })
}

async function sampleContinuous(page, durationMs = 2500) {
  await page.evaluate(() => {
    window.__OBSIDIAN_BENCH__.setRenderMode('continuous')
    window.__OBSIDIAN_BENCH__.resetFrameSamples()
  })
  // Warmup 400ms so shader compilation / resize doesn't pollute steady-state samples
  await page.waitForTimeout(400)
  await page.evaluate(() => window.__OBSIDIAN_BENCH__.resetFrameSamples())
  await page.waitForTimeout(durationMs)
  const result = await page.evaluate(() => ({
    frames: window.__OBSIDIAN_BENCH__.getFrameSamples(),
    gl: window.__OBSIDIAN_BENCH__.getGlStats(),
  }))
  return result
}

async function waitForTransitionDone(page, timeoutMs = 4000) {
  await page.waitForFunction(
    () => window.__OBSIDIAN_BENCH__ && !window.__OBSIDIAN_BENCH__.getState().isTransitioning,
    null,
    { timeout: timeoutMs }
  )
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error('dist/index.html missing — run build first.')
  }
  if (opts.screenshots) {
    fs.mkdirSync(opts.shotDir, { recursive: true })
  }

  const { server, url } = await startStaticServer(DIST_DIR)
  const launchArgs = [
    '--ignore-gpu-blocklist',
    '--enable-gpu-rasterization',
    '--enable-webgl',
    '--disable-gpu-sandbox',
    `--window-size=${opts.width},${opts.height}`,
  ]
  if (opts.angle === 'vulkan') {
    launchArgs.push('--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan')
  } else if (opts.angle === 'gl') {
    launchArgs.push('--use-gl=angle', '--use-angle=gl')
  } else if (opts.angle === 'gles') {
    launchArgs.push('--use-gl=angle', '--use-angle=gles')
  } else if (opts.angle === 'egl') {
    launchArgs.push('--use-gl=egl')
  }
  if (opts.ozone) {
    launchArgs.push(`--ozone-platform=${opts.ozone}`)
  }

  const consoleErrors = []
  const pageErrors = []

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
    executablePath: opts.executablePath,
    headless: opts.headless,
    channel: undefined,
    args: launchArgs,
    env: launchEnv,
  })

  try {
    const context = await browser.newContext({
      viewport: { width: opts.width, height: opts.height },
      deviceScaleFactor: 1,
    })
    const page = await context.newPage()

    page.on('console', (msg) => {
      const txt = msg.text()
      if (msg.type() === 'error' || opts.probeOnly) {
        console.log(`[Browser ${msg.type()}] ${txt}`)
      }
      if (msg.type() === 'error') consoleErrors.push(txt)
    })
    page.on('pageerror', (err) => {
      console.log(`[Browser pageerror] ${String(err)}`)
      pageErrors.push(String(err))
    })
    page.on('requestfailed', (req) => {
      console.log(`[Browser requestfailed] ${req.url()} -> ${req.failure()?.errorText}`)
    })

    // Scenario 1: Initial Asset Loading
    const tNavStart = Date.now()
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    if (opts.probeOnly) {
      await page.waitForTimeout(3500)
      const diag = await page.evaluate(() => {
        const canvas = document.createElement('canvas')
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
        let rawRenderer = 'NO_WEBGL_CONTEXT'
        if (gl) {
          const dbg = gl.getExtension('WEBGL_debug_renderer_info')
          rawRenderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER))
        }
        return {
          rawRenderer,
          hasBench: Boolean(window.__OBSIDIAN_BENCH__),
          benchState: window.__OBSIDIAN_BENCH__ ? {
            modelLoaded: window.__OBSIDIAN_BENCH__.getState().modelLoaded,
            loadTimeMs: window.__OBSIDIAN_BENCH__.getState().loadTimeMs,
            gl: window.__OBSIDIAN_BENCH__.getGlStats(),
          } : null,
          bodyText: document.body.innerText.slice(0, 400),
        }
      })
      console.log('[Probe Diag]', JSON.stringify(diag, null, 2))
      await browser.close()
      server.close()
      const isSw = /swiftshader|llvmpipe|softpipe|no_webgl/i.test(diag.rawRenderer)
      process.exit(isSw ? 2 : 0)
    }
    await page.waitForFunction(
      () => window.__OBSIDIAN_BENCH__ && window.__OBSIDIAN_BENCH__.getState().modelLoaded === true,
      null,
      { timeout: 30000 }
    )
    const modelLoadedWallMs = Date.now() - tNavStart
    await page.waitForTimeout(500)

    const initialInfo = await page.evaluate(() => ({
      loadTimeMs: window.__OBSIDIAN_BENCH__.getState().perf.loadTimeMs,
      gl: window.__OBSIDIAN_BENCH__.getGlStats(),
      userAgent: navigator.userAgent,
    }))

    const gpuRenderer = initialInfo.gl.gpuRenderer || 'Unknown'
    const isSoftware = /swiftshader|llvmpipe|softpipe|basic render/i.test(gpuRenderer)
    console.log(`[Probe] label=${opts.label} | GPU="${gpuRenderer}" | software=${isSoftware} | load=${initialInfo.loadTimeMs}ms (wall ${modelLoadedWallMs}ms)`)

    if (opts.probeOnly) {
      await browser.close()
      server.close()
      process.exit(isSoftware ? 2 : 0)
    }

    const report = {
      label: opts.label,
      timestamp: new Date().toISOString(),
      viewport: { width: opts.width, height: opts.height },
      browser: opts.executablePath,
      headless: opts.headless,
      angle: opts.angle,
      gpuRenderer,
      isHardwareGpu: !isSoftware,
      scenarios: {},
      consoleErrors,
      pageErrors,
    }

    // Scenario 1 recorded
    report.scenarios.initialLoad = {
      appLoadTimeMs: initialInfo.loadTimeMs,
      wallLoadTimeMs: modelLoadedWallMs,
      initialGl: initialInfo.gl,
    }

    // Scenario 2: Stationary Overview (High, Lightmap + RT, Continuous)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setQuality('high')
      window.__OBSIDIAN_BENCH__.setLightingMode('lightmap_hybrid')
      window.__OBSIDIAN_BENCH__.setView('overview')
    })
    await waitForTransitionDone(page)
    const overviewHigh = await sampleContinuous(page, 3000)
    report.scenarios.stationaryOverviewHigh = overviewHigh
    console.log(`[S2 Overview High] ${overviewHigh.frames.fps} FPS | avg=${overviewHigh.frames.avgMs}ms p95=${overviewHigh.frames.p95Ms}ms p99=${overviewHigh.frames.p99Ms}ms | tris=${overviewHigh.gl.triangles} calls=${overviewHigh.gl.drawCalls}`)

    if (opts.screenshots) {
      await page.screenshot({ path: path.join(opts.shotDir, 'poc_overview_high.png') })
    }

    // Front alignment screenshot (compares directly to Blender phase2_front.png)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('front'))
    await waitForTransitionDone(page)
    await page.waitForTimeout(350)
    if (opts.screenshots) {
      await page.screenshot({ path: path.join(opts.shotDir, 'poc_front_align.png') })
    }

    // Scenario 8A: Quality Presets (Low / Medium / High in lightmap_hybrid)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('overview'))
    await waitForTransitionDone(page)

    const qualityBench = {}
    for (const q of ['low', 'medium', 'high']) {
      await page.evaluate((preset) => {
        window.__OBSIDIAN_BENCH__.setLightingMode('lightmap_hybrid')
        window.__OBSIDIAN_BENCH__.setQuality(preset)
      }, q)
      const res = await sampleContinuous(page, 2400)
      qualityBench[q] = res
      console.log(`[S8 Quality=${q}] ${res.frames.fps} FPS | avg=${res.frames.avgMs}ms p95=${res.frames.p95Ms}ms | calls=${res.gl.drawCalls} tris=${res.gl.triangles} dpr=${res.gl.pixelRatio} (${res.gl.canvasWidth}x${res.gl.canvasHeight})`)
      if (opts.screenshots && (q === 'low' || q === 'medium')) {
        await page.screenshot({ path: path.join(opts.shotDir, `poc_overview_${q}.png`) })
      }
    }
    report.scenarios.qualityPresets = qualityBench

    // Scenario 8B: 3-Mode Lighting Experiment (High quality)
    const lightingBench = {}
    for (const mode of ['basic', 'baked_ao', 'lightmap_hybrid']) {
      await page.evaluate((m) => {
        window.__OBSIDIAN_BENCH__.setQuality('high')
        window.__OBSIDIAN_BENCH__.setLightingMode(m)
      }, mode)
      const res = await sampleContinuous(page, 2400)
      lightingBench[mode] = res
      console.log(`[S8 Lighting=${mode}] ${res.frames.fps} FPS | avg=${res.frames.avgMs}ms p95=${res.frames.p95Ms}ms | calls=${res.gl.drawCalls} tris=${res.gl.triangles}`)
      if (opts.screenshots && mode !== 'lightmap_hybrid') {
        await page.screenshot({ path: path.join(opts.shotDir, `poc_lighting_${mode}.png`) })
      }
    }
    report.scenarios.lightingExperiment = lightingBench

    // Scenario 3: Camera Transitions + Rapid Repeated Clicks
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setRenderMode('continuous')
      window.__OBSIDIAN_BENCH__.resetFrameSamples()
      window.__OBSIDIAN_BENCH__.setView('macbook')
    })
    await waitForTransitionDone(page)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('studioDisplay'))
    await waitForTransitionDone(page)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('overview'))
    await waitForTransitionDone(page)
    const transitionSamples = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getFrameSamples())

    // Rapid repeated interrupt stress test (must cleanly cancel prior GSAP tweens without hanging)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('macbook'))
    await page.waitForTimeout(140)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('studioDisplay'))
    await page.waitForTimeout(140)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('front'))
    await page.waitForTimeout(140)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('overview'))
    await waitForTransitionDone(page)
    const rapidFinalView = await page.evaluate(() => ({
      view: window.__OBSIDIAN_BENCH__.getState().cameraView,
      isTransitioning: window.__OBSIDIAN_BENCH__.getState().isTransitioning,
    }))
    report.scenarios.cameraTransitions = {
      frames: transitionSamples,
      rapidInterruptFinalState: rapidFinalView,
      rapidInterruptPassed: rapidFinalView.view === 'overview' && !rapidFinalView.isTransitioning,
    }
    console.log(`[S3 Transitions] ${transitionSamples.fps} FPS | p95=${transitionSamples.p95Ms}ms | rapidInterruptPassed=${report.scenarios.cameraTransitions.rapidInterruptPassed}`)

    // Scenario 4: Focused MacBook Interaction (SefaOS)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('macbook'))
    await waitForTransitionDone(page)
    await page.waitForSelector('[data-testid="sefaos-macbook"]', { timeout: 5000 })
    // Click Projects dock, select SocialStream, open Terminal and type commands
    await page.click('[data-testid="dock-projects-macbook"]')
    await page.click('[data-testid="window-projects-macbook"] button:has-text("SocialStream")')
    const mbBench = await sampleContinuous(page, 2000)
    if (opts.screenshots) {
      await page.screenshot({ path: path.join(opts.shotDir, 'poc_macbook_sefaos.png') })
    }
    // Open Terminal and run 'projects'
    await page.click('[data-testid="dock-terminal-macbook"]')
    const mbInput = page.locator('[data-testid="window-terminal-macbook"] input')
    await mbInput.fill('projects')
    await mbInput.press('Enter')
    await page.waitForTimeout(250)
    const mbState = await page.evaluate(() => ({
      selectedProject: window.__OBSIDIAN_BENCH__.getState().selectedProject,
      terminalCount: window.__OBSIDIAN_BENCH__.getState().terminalHistory.length,
    }))
    report.scenarios.focusedMacBook = {
      ...mbBench,
      selectedProjectAfterClick: mbState.selectedProject,
      terminalEntriesAfterCommand: mbState.terminalCount,
      passed: mbState.selectedProject === 'socialstream' && mbState.terminalCount >= 2,
    }
    console.log(`[S4 MacBook SefaOS] ${mbBench.frames.fps} FPS | p95=${mbBench.frames.p95Ms}ms | passed=${report.scenarios.focusedMacBook.passed}`)

    // Scenario 5: Focused Studio Display Interaction (Verify Dual-Screen Sync!)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('studioDisplay'))
    await waitForTransitionDone(page)
    await page.waitForSelector('[data-testid="sefaos-studioDisplay"]', { timeout: 5000 })
    const studioTextBefore = await page.locator('[data-testid="sefaos-studioDisplay"]').innerText()
    const syncVerified = studioTextBefore.includes('SocialStream') && studioTextBefore.includes('QuickMunch')
    // Run a command on Studio Display terminal too
    const sdInput = page.locator('[data-testid="window-terminal-studioDisplay"] input')
    await sdInput.fill('research')
    await sdInput.press('Enter')
    await page.waitForTimeout(250)
    const sdBench = await sampleContinuous(page, 2000)
    if (opts.screenshots) {
      await page.screenshot({ path: path.join(opts.shotDir, 'poc_studio_sefaos.png') })
    }
    report.scenarios.focusedStudioDisplay = {
      ...sdBench,
      dualScreenSyncVerified: syncVerified,
      passed: syncVerified,
    }
    console.log(`[S5 Studio Display SefaOS] ${sdBench.frames.fps} FPS | p95=${sdBench.frames.p95Ms}ms | syncVerified=${syncVerified}`)

    // Scenario 6: Repeated Application Open/Close Stability (10 cycles)
    const glBeforeCycles = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getGlStats())
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.resetFrameSamples())
    for (let i = 0; i < 10; i++) {
      // Close all 3 apps
      for (const app of ['About', 'Projects', 'Terminal']) {
        const closeBtn = page.locator(`[data-testid="sefaos-studioDisplay"] button[aria-label="Close ${app}"]`)
        if (await closeBtn.isVisible()) {
          await closeBtn.click()
        }
      }
      // Reopen all 3 apps from dock
      await page.click('[data-testid="dock-about-studioDisplay"]')
      await page.click('[data-testid="dock-projects-studioDisplay"]')
      await page.click('[data-testid="dock-terminal-studioDisplay"]')
    }
    await page.waitForTimeout(300)
    const glAfterCycles = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getGlStats())
    const cycleFrames = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getFrameSamples())
    report.scenarios.repeatedAppCycles = {
      cycles: 10,
      frames: cycleFrames,
      geometriesBefore: glBeforeCycles.geometries,
      geometriesAfter: glAfterCycles.geometries,
      texturesBefore: glBeforeCycles.textures,
      texturesAfter: glAfterCycles.textures,
      zeroGpuResourceLeak:
        glBeforeCycles.geometries === glAfterCycles.geometries &&
        glBeforeCycles.textures === glAfterCycles.textures,
    }
    console.log(`[S6 App Open/Close x10] ${cycleFrames.fps} FPS | geom ${glBeforeCycles.geometries}->${glAfterCycles.geometries} tex ${glBeforeCycles.textures}->${glAfterCycles.textures}`)

    // Scenario 7: Idle Demand-Rendering Verification (must render 0 new frames while idle!)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setView('overview')
      window.__OBSIDIAN_BENCH__.setRenderMode('demand')
    })
    await waitForTransitionDone(page)
    await page.waitForTimeout(600) // settle
    const idleFramesBefore = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getRenderedFrames())
    await page.waitForTimeout(2500)
    const idleFramesAfter = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getRenderedFrames())
    report.scenarios.idleDemandRendering = {
      waitMs: 2500,
      framesBefore: idleFramesBefore,
      framesAfter: idleFramesAfter,
      deltaFrames: idleFramesAfter - idleFramesBefore,
      passed: idleFramesAfter - idleFramesBefore === 0,
    }
    console.log(`[S7 Idle Demand Mode] deltaFrames=${idleFramesAfter - idleFramesBefore} over 2500ms (passed=${idleFramesAfter === idleFramesBefore})`)

    report.consoleErrorCount = consoleErrors.length
    report.pageErrorCount = pageErrors.length

    fs.mkdirSync(path.dirname(opts.outJson), { recursive: true })
    fs.writeFileSync(opts.outJson, JSON.stringify(report, null, 2))
    console.log(`[Done] Saved benchmark JSON -> ${opts.outJson} | consoleErrors=${consoleErrors.length} pageErrors=${pageErrors.length}`)
  } finally {
    await browser.close()
    server.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
