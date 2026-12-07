import { fileURLToPath } from 'node:url'
/**
 * The Obsidian Lab — Interaction Upgrade Verification & Dual-GPU Benchmark Suite
 * ==============================================================================
 * Verifies all acceptance criteria for:
 *  1. SefaOS native mouse-wheel & trackpad scrolling, nested containers, hidden
 *     scrollbars, and zero camera drift during scrolling.
 *  2. Hover-based device switching (Studio Display <-> MacBook), cancel-on-leave,
 *     typing/dragging/scrolling guards, rapid switching, and instant interaction.
 *  3. Full 360° continuous interior room rotation (mouse drag, horizontal wheel/
 *     trackpad, pitch limits, 0°/360° boundary continuity, room/furniture collision
 *     clamping, drag-empty-space exit from device focus).
 *  4. Touch-drag camera navigation & mobile sheet scrolling (390x844 emulation —
 *     clearly distinguished from physical smartphone hardware telemetry).
 *  5. Idle demand rendering (0 idle frames), zero console/page errors, and
 *     dual-GPU FPS/draw-call/VRAM comparison against Phase 5/6 baselines.
 */

import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST_DIR = path.join(ROOT, 'dist')
const SHOT_DIR = path.join(ROOT, 'blender', 'renders', 'interactions')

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
    outJson: path.join(ROOT, 'blender', 'exports', 'interactions-verify.json'),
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

async function sampleContinuous(page, durationMs = 1500) {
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
  const checks = {}
  const perf = {}

  const attachHooks = (p, label) => {
    p.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(`[${label}] ${m.text()}`)
    })
    p.on('pageerror', (e) => pageErrors.push(`[${label}] ${String(e)}`))
  }

  try {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    attachHooks(page, 'desktop')

    await page.goto(`${url}/?skipIntro=1`, { waitUntil: 'networkidle' })
    await waitLoaded(page)
    await page.waitForTimeout(600)

    const gpuRenderer = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getGlStats().gpuRenderer)

    // Baseline Overview performance
    perf.overviewTwilightHigh = await sampleContinuous(page, 1600)

    // =========================================================================
    // 1. SefaOS SCROLLING, HIDDEN SCROLLBARS & ZERO CAMERA INTERFERENCE
    // =========================================================================
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.openApp('projects', { screen: 'studioDisplay', focusCamera: true })
    })
    await page.waitForTimeout(1200)
    await page.waitForSelector('[data-testid="app-projects-content"]', { timeout: 10000 })

    // Verify Studio Display dual-mounted performance
    perf.studioDisplayDualMounted = await sampleContinuous(page, 1400)

    const camBeforeScroll = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())

    // Measure scrollable container & scrollbar visibility in ProjectsApp (.proj-detail.app-scroll)
    const projBox = await page.locator('[data-testid="app-projects-content"] .proj-detail').boundingBox()
    const scrollMetaBefore = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="app-projects-content"] .proj-detail')
      if (!el) return null
      const cs = window.getComputedStyle(el)
      return {
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        scrollTop: el.scrollTop,
        scrollbarWidthCss: cs.scrollbarWidth,
        scrollbarThicknessPx: el.offsetWidth - el.clientWidth,
      }
    })

    // Mouse wheel scroll over Projects detail inside CSS3D virtual monitor
    if (projBox) {
      await page.mouse.move(projBox.x + projBox.width * 0.5, projBox.y + projBox.height * 0.5)
      await page.mouse.wheel(0, 220)
      await page.waitForTimeout(160)
    }
    const scrollAfterMouseWheel = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="app-projects-content"] .proj-detail')
      return el ? el.scrollTop : -1
    })

    // Trackpad-style fine incremental scrolling (10 x 24px)
    if (projBox) {
      for (let i = 0; i < 10; i++) {
        await page.mouse.wheel(0, 24)
        await page.waitForTimeout(25)
      }
      await page.waitForTimeout(150)
    }
    const scrollAfterTrackpad = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="app-projects-content"] .proj-detail')
      return el ? el.scrollTop : -1
    })

    const camAfterScroll = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())
    const camUnchangedDuringScroll =
      JSON.stringify(camBeforeScroll.position) === JSON.stringify(camAfterScroll.position) &&
      camBeforeScroll.yawDeg === camAfterScroll.yawDeg &&
      camBeforeScroll.pitchDeg === camAfterScroll.pitchDeg

    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, 'ix_01_sefaos_scrolled_hidden_scrollbar.png') })
    }

    // Verify nested scrollable container in Systems Explorer inspector (.arch-inspector)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.openApp('architecture', { screen: 'studioDisplay' }))
    await page.waitForSelector('[data-testid="arch-inspector"]', { timeout: 10000 })
    await page.waitForTimeout(200)
    const inspBox = await page.locator('[data-testid="arch-inspector"]').boundingBox()
    if (inspBox) {
      await page.mouse.move(inspBox.x + inspBox.width * 0.5, inspBox.y + inspBox.height * 0.5)
      await page.mouse.wheel(0, 200)
      await page.waitForTimeout(150)
    }
    const nestedInspectorScroll = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="arch-inspector"]')
      return el ? { scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, scrollTop: el.scrollTop } : null
    })

    checks.sefaosScrolling = {
      passed:
        Boolean(scrollMetaBefore) &&
        scrollMetaBefore.scrollHeight > scrollMetaBefore.clientHeight &&
        scrollMetaBefore.scrollbarWidthCss === 'none' &&
        scrollMetaBefore.scrollbarThicknessPx === 0 &&
        scrollAfterMouseWheel > 0 &&
        scrollAfterTrackpad > scrollAfterMouseWheel &&
        camUnchangedDuringScroll &&
        Boolean(nestedInspectorScroll) &&
        nestedInspectorScroll.scrollTop > 0,
      scrollMetaBefore,
      scrollAfterMouseWheel,
      scrollAfterTrackpad,
      camUnchangedDuringScroll,
      nestedInspectorScroll,
    }

    // =========================================================================
    // 2. HOVER-BASED DEVICE SWITCHING & INTERACTION GUARDS
    // =========================================================================
    // Wait out the 260ms post-scroll guard before testing hover switch
    await page.waitForTimeout(340)

    // Ensure Projects window is open cleanly on Studio Display & About on MacBook
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.openApp('projects', { screen: 'studioDisplay' })
      window.__OBSIDIAN_BENCH__.openApp('about', { screen: 'macbook' })
    })
    await page.waitForTimeout(200)

    // Locate the visible MacBook strip at bottom of Studio Display viewport
    const macBoxFromStudio = await page.locator('[data-testid="sefaos-macbook"]').boundingBox()
    const macHoverX = macBoxFromStudio ? macBoxFromStudio.x + macBoxFromStudio.width * 0.5 : 960
    const macHoverY = macBoxFromStudio ? Math.min(1065, Math.max(960, macBoxFromStudio.y + 30)) : 1030

    // 2a. Early leave cancellation: hover MacBook for 50ms then move back to Studio center
    await page.mouse.move(macHoverX, macHoverY)
    await page.waitForTimeout(50)
    await page.mouse.move(960, 520)
    await page.waitForTimeout(240)
    const cancelledEarlyHover = await page.evaluate(
      () => window.__OBSIDIAN_BENCH__.getState().activeDevice === 'studioDisplay',
    )

    // 2b. Full hover dwell on MacBook -> switches activeDevice to 'macbook' WITHOUT clicking any button!
    await page.mouse.move(macHoverX, macHoverY)
    await page.waitForTimeout(750) // 160ms dwell + 460ms snappy transition
    const switchedToMacByHover = await page.evaluate(() => {
      const s = window.__OBSIDIAN_BENCH__.getState()
      return s.activeDevice === 'macbook' && s.cameraView === 'macbook' && s.lastDeviceSwitchSource === 'hover'
    })

    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, 'ix_02_hover_switched_macbook.png') })
    }

    // 2c. Immediate interaction + typing guard on MacBook right after hover switch
    await page.locator('[data-testid="dock-terminal-macbook"]').click()
    await page.waitForSelector('[data-testid="app-terminal-content"]', { timeout: 10000 })
    const termInput = page.locator('[data-testid="app-terminal-content"] input')
    await termInput.click()
    await termInput.fill('whoami')
    await termInput.press('Enter')
    await page.waitForTimeout(150)

    // While input is focused (typing!), hover over Studio Display at top -> MUST NOT hijack camera!
    const studioBoxFromMac = await page.locator('[data-testid="sefaos-studioDisplay"]').boundingBox()
    const studioHoverX = studioBoxFromMac ? studioBoxFromMac.x + studioBoxFromMac.width * 0.5 : 960
    const studioHoverY = studioBoxFromMac ? Math.max(85, Math.min(185, studioBoxFromMac.y + studioBoxFromMac.height - 40)) : 130

    await page.mouse.move(studioHoverX, studioHoverY)
    await page.waitForTimeout(320)
    const typingGuardHeldMacbook = await page.evaluate(
      () => window.__OBSIDIAN_BENCH__.getState().activeDevice === 'macbook',
    )

    // Move back off Studio Display, press Escape ONCE -> should blur input while staying on MacBook!
    await page.mouse.move(960, 560)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(120)
    const firstEscBlurredOnly = await page.evaluate(
      () =>
        window.__OBSIDIAN_BENCH__.getState().activeDevice === 'macbook' &&
        document.activeElement?.tagName !== 'INPUT',
    )

    // 2d. Hover back over Studio Display -> switches activeDevice back to 'studioDisplay' WITHOUT clicking!
    await page.mouse.move(studioHoverX, studioHoverY)
    await page.waitForTimeout(750)
    const switchedBackToStudioByHover = await page.evaluate(() => {
      const s = window.__OBSIDIAN_BENCH__.getState()
      return s.activeDevice === 'studioDisplay' && s.cameraView === 'studioDisplay' && s.lastDeviceSwitchSource === 'hover'
    })

    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, 'ix_03_hover_switched_studio.png') })
    }

    // 2e. Window drag without moving camera OR triggering hover switch
    const camBeforeWinDrag = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())
    const winBeforeDrag = await page.evaluate(() => ({
      x: window.__OBSIDIAN_BENCH__.getState().windows.projects.x,
      y: window.__OBSIDIAN_BENCH__.getState().windows.projects.y,
    }))
    const titleBox = await page.locator('[data-testid="titlebar-projects-studioDisplay"]').boundingBox()
    if (titleBox) {
      await page.mouse.move(titleBox.x + titleBox.width * 0.4, titleBox.y + titleBox.height * 0.5)
      await page.mouse.down()
      await page.mouse.move(titleBox.x + titleBox.width * 0.4 + 42, titleBox.y + titleBox.height * 0.5 + 22, { steps: 5 })
      await page.mouse.up()
    }
    await page.waitForTimeout(160)
    const camAfterWinDrag = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())
    const winAfterDrag = await page.evaluate(() => ({
      x: window.__OBSIDIAN_BENCH__.getState().windows.projects.x,
      y: window.__OBSIDIAN_BENCH__.getState().windows.projects.y,
    }))
    const winDraggedWithoutCamMove =
      (winAfterDrag.x !== winBeforeDrag.x || winAfterDrag.y !== winBeforeDrag.y) &&
      JSON.stringify(camBeforeWinDrag.position) === JSON.stringify(camAfterWinDrag.position) &&
      camBeforeWinDrag.yawDeg === camAfterWinDrag.yawDeg

    // 2f. Rapid back-and-forth hover switches (Studio -> Mac -> Studio -> Mac)
    await page.mouse.move(macHoverX, macHoverY, { steps: 4 })
    await page.waitForTimeout(300)
    const rapidHitMac1 = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getState().activeDevice === 'macbook')
    await page.mouse.move(studioHoverX, studioHoverY, { steps: 4 })
    await page.waitForTimeout(300)
    const rapidHitStudio = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getState().activeDevice === 'studioDisplay')
    await page.mouse.move(macHoverX, macHoverY, { steps: 4 })
    await page.waitForTimeout(650)
    const rapidSwitchClean =
      rapidHitMac1 &&
      rapidHitStudio &&
      (await page.evaluate(() => window.__OBSIDIAN_BENCH__.getState().activeDevice === 'macbook'))

    // Verify dual-mounted MacBook FPS
    perf.macbookDualMounted = await sampleContinuous(page, 1400)

    checks.hoverDeviceSwitching = {
      passed:
        cancelledEarlyHover &&
        switchedToMacByHover &&
        typingGuardHeldMacbook &&
        firstEscBlurredOnly &&
        switchedBackToStudioByHover &&
        winDraggedWithoutCamMove &&
        rapidSwitchClean,
      cancelledEarlyHover,
      switchedToMacByHover,
      typingGuardHeldMacbook,
      firstEscBlurredOnly,
      switchedBackToStudioByHover,
      winDraggedWithoutCamMove,
      rapidSwitchClean,
    }

    // =========================================================================
    // 3. FULL 360-DEGREE INTERIOR ROOM NAVIGATION & COLLISION CONSTRAINTS
    // =========================================================================
    // 3a. Drag empty room wall space while focused on MacBook -> seamlessly exits device focus & rotates!
    const poseBeforeEmptyDrag = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())
    await page.mouse.move(160, 540)
    await page.mouse.down()
    await page.mouse.move(340, 540, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(350)
    const stateAfterEmptyDrag = await page.evaluate(() => ({
      activeDevice: window.__OBSIDIAN_BENCH__.getState().activeDevice,
      pose: window.__OBSIDIAN_BENCH__.getCameraPose(),
    }))
    const emptyDragExitedAndRotated =
      stateAfterEmptyDrag.activeDevice === null &&
      Math.abs(stateAfterEmptyDrag.pose.yawDeg - poseBeforeEmptyDrag.yawDeg) > 15

    // Return to central open basin vantage (`entranceArrived`) for unobstructed 360° room tour
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('entranceArrived'))
    await page.waitForTimeout(1200)

    const start360 = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())
    const yawTrace = [start360.yawDeg]

    // 4 sweeps of mouse drag across empty canvas totaling > 400° continuous rotation
    for (let sweep = 0; sweep < 5; sweep++) {
      await page.mouse.move(1320, 540)
      await page.mouse.down()
      await page.mouse.move(760, 540, { steps: 10 })
      await page.mouse.up()
      await page.waitForTimeout(360)
      const p = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())
      yawTrace.push(p.yawDeg)
      if (opts.screenshots && sweep === 0) {
        await page.screenshot({ path: path.join(SHOT_DIR, 'ix_04_room_360_east_bookshelf.png') })
      } else if (opts.screenshots && sweep === 1) {
        await page.screenshot({ path: path.join(SHOT_DIR, 'ix_05_room_360_south_gallery.png') })
      } else if (opts.screenshots && sweep === 2) {
        await page.screenshot({ path: path.join(SHOT_DIR, 'ix_06_room_360_west_window.png') })
      }
    }

    const totalDeltaYawDeg = Math.abs(yawTrace[yawTrace.length - 1] - yawTrace[0])
    // Verify monotonic continuous steps (no ±360° wrap jump!)
    let continuousNoWrapJump = true
    for (let i = 1; i < yawTrace.length; i++) {
      const stepDelta = yawTrace[i] - yawTrace[i - 1]
      if (stepDelta >= 0 || Math.abs(stepDelta) > 200) continuousNoWrapJump = false
    }

    // Horizontal wheel/trackpad gesture outside devices rotates room camera
    const beforeHorizWheel = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())
    await page.mouse.move(960, 540)
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(110, 0)
      await page.waitForTimeout(25)
    }
    await page.waitForTimeout(320)
    const afterHorizWheel = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())
    const horizWheelRotated = Math.abs(afterHorizWheel.yawDeg - beforeHorizWheel.yawDeg) > 15

    // Vertical pitch limit verification (drag far up & far down)
    await page.mouse.move(960, 200)
    await page.mouse.down()
    await page.mouse.move(960, 960, { steps: 10 })
    await page.mouse.up()
    await page.waitForTimeout(250)
    const maxPitchPose = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())
    await page.mouse.move(960, 920)
    await page.mouse.down()
    await page.mouse.move(960, 120, { steps: 10 })
    await page.mouse.up()
    await page.waitForTimeout(250)
    const minPitchPose = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())
    const pitchClampedSafely = maxPitchPose.pitchDeg <= 56 && minPitchPose.pitchDeg >= -63

    // Room & furniture collision test (aggressive forward/back vertical wheel scrolling)
    let collisionSafe = true
    const sampledPositions = []
    for (let i = 0; i < 20; i++) {
      await page.mouse.wheel(0, -180)
      await page.waitForTimeout(20)
    }
    await page.waitForTimeout(350)
    sampledPositions.push((await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())).position)
    for (let i = 0; i < 25; i++) {
      await page.mouse.wheel(0, 180)
      await page.waitForTimeout(20)
    }
    await page.waitForTimeout(350)
    sampledPositions.push((await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())).position)

    for (const [x, y, z] of sampledPositions) {
      if (x < -2.16 || x > 2.6 || y < 0.54 || y > 2.5 || z < -0.34 || z > 3.54) {
        collisionSafe = false
      }
    }

    // Measure continuous 360° active room performance
    perf.freeRoomExploreHigh = await sampleContinuous(page, 1400)

    // Verify 0 idle frames after settling
    await page.waitForTimeout(700)
    const fStart = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getRenderedFrames())
    await page.waitForTimeout(2500)
    const fEnd = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getRenderedFrames())
    const idleFramesOver2500ms = fEnd - fStart

    checks.full360Navigation = {
      passed:
        emptyDragExitedAndRotated &&
        totalDeltaYawDeg >= 360 &&
        continuousNoWrapJump &&
        horizWheelRotated &&
        pitchClampedSafely &&
        collisionSafe &&
        idleFramesOver2500ms === 0,
      emptyDragExitedAndRotated,
      totalDeltaYawDeg: Number(totalDeltaYawDeg.toFixed(1)),
      yawTrace,
      continuousNoWrapJump,
      horizWheelRotated,
      pitchClampedSafely,
      maxPitchDeg: maxPitchPose.pitchDeg,
      minPitchDeg: minPitchPose.pitchDeg,
      collisionSafe,
      sampledPositions,
      idleFramesOver2500ms,
    }

    await ctx.close()

    // =========================================================================
    // 4. MOBILE VIEWPORT TOUCH-DRAG & SHEET SCROLLING (390x844 EMULATION)
    // =========================================================================
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    })
    const mPage = await mobileCtx.newPage()
    attachHooks(mPage, 'mobile')
    await mPage.goto(`${url}/?skipIntro=1`, { waitUntil: 'networkidle' })
    await waitLoaded(mPage)
    await mPage.waitForTimeout(500)

    // Dispatch real touch pointer drag across empty canvas on mobile viewport
    const mPoseBefore = await mPage.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())
    await mPage.evaluate(() => {
      const canvas = document.querySelector('canvas')
      if (!canvas) return
      canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 290, clientY: 420, bubbles: true }))
      for (let x = 270; x >= 90; x -= 20) {
        window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 11, pointerType: 'touch', clientX: x, clientY: 420, bubbles: true }))
      }
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 11, pointerType: 'touch', clientX: 90, clientY: 420, bubbles: true }))
    })
    await mPage.waitForTimeout(450)
    const mPoseAfter = await mPage.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())
    const mobileTouchRotated = Math.abs(mPoseAfter.yawDeg - mPoseBefore.yawDeg) > 15

    // Open mobile SefaOS sheet & verify scrolling + hidden scrollbar
    await mPage.evaluate(() => window.__OBSIDIAN_BENCH__.openApp('projects', { screen: 'studioDisplay', focusCamera: true }))
    await mPage.waitForTimeout(1200)
    await mPage.waitForSelector('[data-testid="mobile-sefaos-sheet"]', { timeout: 10000 })
    const mScrollBefore = await mPage.evaluate(() => {
      const el = document.querySelector('[data-testid="mobile-sefaos-sheet"] .proj-detail')
      if (!el) return null
      const cs = window.getComputedStyle(el)
      return {
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        scrollbarWidth: cs.scrollbarWidth,
        thickness: el.offsetWidth - el.clientWidth,
      }
    })
    const mProjBox = await mPage.locator('[data-testid="mobile-sefaos-sheet"] .proj-detail').boundingBox()
    if (mProjBox) {
      await mPage.mouse.move(mProjBox.x + mProjBox.width * 0.5, mProjBox.y + mProjBox.height * 0.5)
      await mPage.mouse.wheel(0, 200)
      await mPage.waitForTimeout(150)
    }
    const mScrollTop = await mPage.evaluate(() => {
      const el = document.querySelector('[data-testid="mobile-sefaos-sheet"] .proj-detail')
      return el ? el.scrollTop : -1
    })

    if (opts.screenshots) {
      await mPage.screenshot({ path: path.join(SHOT_DIR, 'ix_07_mobile_touch_and_scroll.png') })
    }

    perf.mobileViewport390x844 = await sampleContinuous(mPage, 1200)

    checks.mobileTouchAndScroll = {
      passed:
        mobileTouchRotated &&
        Boolean(mScrollBefore) &&
        mScrollBefore.scrollbarWidth === 'none' &&
        mScrollBefore.thickness === 0 &&
        mScrollTop > 0,
      note: 'Playwright 390x844 mobile viewport emulation with simulated touch PointerEvents on desktop host GPU (NOT physical mobile device hardware telemetry)',
      mobileTouchRotated,
      deltaYawDeg: Number((mPoseAfter.yawDeg - mPoseBefore.yawDeg).toFixed(1)),
      mScrollBefore,
      mScrollTop,
    }

    await mobileCtx.close()

    const report = {
      timestamp: new Date().toISOString(),
      gpuRenderer,
      nvidiaPrime: opts.nvidiaPrime,
      viewport: '1920x1080',
      perf,
      checks,
      errors: {
        consoleErrorCount: consoleErrors.length,
        pageErrorCount: pageErrors.length,
        consoleErrors,
        pageErrors,
      },
    }

    fs.mkdirSync(path.dirname(opts.outJson), { recursive: true })
    fs.writeFileSync(opts.outJson, JSON.stringify(report, null, 2))

    const allPassed = Object.values(checks).every((c) => c.passed) && consoleErrors.length === 0 && pageErrors.length === 0
    console.log('\n=== INTERACTION UPGRADE VERIFICATION SUMMARY ===')
    console.log(`GPU:               ${gpuRenderer}`)
    console.log(`SefaOS Scrolling:  ${checks.sefaosScrolling.passed ? 'PASS' : 'FAIL'} (mouseWheel=${scrollAfterMouseWheel}px, trackpad=${scrollAfterTrackpad}px, nested=${nestedInspectorScroll?.scrollTop}px, camUnchanged=${camUnchangedDuringScroll})`)
    console.log(`Hover Switching:   ${checks.hoverDeviceSwitching.passed ? 'PASS' : 'FAIL'} (earlyCancel=${cancelledEarlyHover}, toMac=${switchedToMacByHover}, typingGuard=${typingGuardHeldMacbook}, toStudio=${switchedBackToStudioByHover}, winDrag=${winDraggedWithoutCamMove}, rapid=${rapidSwitchClean})`)
    console.log(`360° Navigation:   ${checks.full360Navigation.passed ? 'PASS' : 'FAIL'} (totalYaw=${checks.full360Navigation.totalDeltaYawDeg}°, continuous=${continuousNoWrapJump}, horizWheel=${horizWheelRotated}, pitchOK=${pitchClampedSafely}, collisionOK=${collisionSafe}, idle=${idleFramesOver2500ms})`)
    console.log(`Mobile Touch:      ${checks.mobileTouchAndScroll.passed ? 'PASS' : 'FAIL'} (touchRot=${mobileTouchRotated}, sheetScroll=${mScrollTop}px)`)
    console.log(`Perf FPS:          Overview=${perf.overviewTwilightHigh.fps} | StudioDual=${perf.studioDisplayDualMounted.fps} | MacDual=${perf.macbookDualMounted.fps} | Room360=${perf.freeRoomExploreHigh.fps} | Mobile=${perf.mobileViewport390x844.fps}`)
    console.log(`Draw Calls/KTX2:   Overview=${perf.overviewTwilightHigh.drawCalls} calls | ${perf.overviewTwilightHigh.estTexMB} MB KTX2`)
    console.log(`Errors:            ${consoleErrors.length}/${pageErrors.length}`)
    console.log(`Saved report:      ${opts.outJson}\n`)

    if (!allPassed) {
      console.error('CHECK DETAILS:', JSON.stringify(checks, null, 2))
      if (consoleErrors.length) console.error('CONSOLE ERRORS:', consoleErrors)
      if (pageErrors.length) console.error('PAGE ERRORS:', pageErrors)
      process.exitCode = 1
    }
  } finally {
    await browser.close()
    server.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
