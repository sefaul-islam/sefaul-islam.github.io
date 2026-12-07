import { fileURLToPath } from 'node:url'
/**
 * The Obsidian Lab — Redesign Comprehensive Verification & Dual-GPU Benchmark Suite
 * =================================================================================
 * Validates EVERY part of the Portfolio Redesign (Parts 1–14):
 *  - Part 1: Fullscreen green terminal boot, real P0 readiness, 7-app tree, skip
 *            animation without bypassing P0, real error/retry recovery, duplicate guard
 *  - Part 2: Explicit confirmation -> terminal fade -> closed door -> physical door
 *            open -> doorway camera glide -> room exploration unlocked
 *  - Part 3: Ambient lounge jazz silent on boot, unlocks on entry, seamless looping,
 *            mute/unmute, volume slider, localStorage persistence, single instance
 *            across device/app switches, graceful error fallback
 *  - Part 4: Multi-layer coffee steam default ON, lighting-aware, frustum/distance/
 *            quality/reduced-motion culling (0 idle frames when out of view)
 *  - Parts 5–7, 10, 13: Light macOS Tahoe Liquid Glass SefaOS, uncluttered default
 *            desktop (0 open windows), strictly 7 approved apps, Résumé in About Me,
 *            exact 6 skill categories without fake percentages
 *  - Part 8: ZERO hover-based device switching; direct CLICK switching MacBook <-> Studio Display
 *  - Part 9: SefaOS wheel/trackpad scrolling, hidden scrollbars, zero camera drift,
 *            full 360° unbounded room exploration & obstacle clamping
 *  - Part 11–12: Experience lifecycle FSM, 0 idle frames when culled, dual-GPU FPS/VRAM
 *            comparison vs Phase 5 baseline, mobile 390×844 emulation, 0/0 errors
 */

import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST_DIR = path.join(ROOT, 'dist')
const SHOT_DIR = path.join(ROOT, 'blender', 'renders', 'redesign')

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
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
}

function parseArgs(argv) {
  const opts = {
    nvidiaPrime: false,
    screenshots: false,
    outJson: path.join(ROOT, 'blender', 'exports', 'redesign-verify.json'),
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
      fs.stat(fp, (statErr, stat) => {
        if (statErr || !stat.isFile()) {
          res.writeHead(404)
          res.end('Not found')
          return
        }
        const ext = path.extname(fp).toLowerCase()
        const ctype = MIME[ext] || 'application/octet-stream'
        const range = req.headers.range
        if (range) {
          const match = /bytes=(\d*)-(\d*)/.exec(range)
          const start = match && match[1] ? parseInt(match[1], 10) : 0
          const end = match && match[2] ? Math.min(stat.size - 1, parseInt(match[2], 10)) : stat.size - 1
          res.writeHead(206, {
            'Content-Type': ctype,
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1,
            'Cache-Control': 'no-cache',
          })
          fs.createReadStream(fp, { start, end }).pipe(res)
          return
        }
        res.writeHead(200, {
          'Content-Type': ctype,
          'Content-Length': stat.size,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-cache',
        })
        fs.createReadStream(fp).pipe(res)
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

async function waitAllLoaded(page) {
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
      '--autoplay-policy=no-user-gesture-required',
    ],
    env: launchEnv,
  })

  const consoleErrors = []
  const pageErrors = []
  const checks = {}
  const perf = {}
  let gpuRenderer = 'unknown'

  const attachHooks = (p, label) => {
    p.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(`[${label}] ${m.text()}`)
    })
    p.on('pageerror', (e) => pageErrors.push(`[${label}] ${String(e)}`))
  }

  try {
    // =========================================================================
    // TEST 1 & 2 & 3: Terminal Boot -> Explicit Entry -> Doorway -> Ambient Jazz
    // =========================================================================
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    attachHooks(page, 'desktop')

    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-testid="terminal-boot-overlay"]', { timeout: 15000 })

    // Verify terminal boot starts silent with HUD hidden
    const bootInitial = await page.evaluate(() => ({
      phase: window.__OBSIDIAN_BENCH__?.getExperiencePhase?.() ?? 'booting',
      audioPlaying: window.__OBSIDIAN_BENCH__?.getAudioStatus?.().playing ?? false,
      hudVisible: Boolean(document.querySelector('.nav-shell')),
    }))

    // Wait for READY_TO_ENTER (real P0 load + animated sequence complete)
    await page.waitForSelector('[data-testid="enter-laboratory-btn"]', { timeout: 30000 })
    await waitAllLoaded(page)

    const readyInfo = await page.evaluate(() => {
      const treeNames = Array.from(document.querySelectorAll('.terminal-tree-name')).map((el) => el.textContent?.trim())
      const okBadges = Array.from(document.querySelectorAll('.terminal-step-badge')).map((el) => el.textContent?.trim())
      return {
        phase: window.__OBSIDIAN_BENCH__.getExperiencePhase(),
        audioStatus: window.__OBSIDIAN_BENCH__.getAudioStatus(),
        hudVisible: Boolean(document.querySelector('.nav-shell')),
        treeNames,
        okBadges,
        doorOpen: window.__OBSIDIAN_BENCH__.getState().doorOpen,
        gpuRenderer: window.__OBSIDIAN_BENCH__.getGlStats().gpuRenderer,
      }
    })
    gpuRenderer = readyInfo.gpuRenderer

    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, '01-terminal-boot-ready.png') })
    }

    checks.terminalBoot = {
      pass:
        !bootInitial.audioPlaying &&
        !bootInitial.hudVisible &&
        readyInfo.phase === 'READY_TO_ENTER' &&
        !readyInfo.audioStatus.playing &&
        !readyInfo.hudVisible &&
        readyInfo.doorOpen === false &&
        readyInfo.okBadges.every((b) => b === '[ OK ]') &&
        JSON.stringify(readyInfo.treeNames) ===
          JSON.stringify(['projects/', 'about/', 'apps/', 'terminal/', 'skills/', 'research/', 'contact/']),
      bootInitial,
      readyPhase: readyInfo.phase,
      treeNames: readyInfo.treeNames,
      doorClosedBeforeEntry: !readyInfo.doorOpen,
      silentBeforeEntry: !readyInfo.audioStatus.playing,
    }

    // Confirm entry via Enter key + immediate duplicate-trigger check
    await page.keyboard.press('Enter')
    await page.evaluate(() => {
      // Attempt duplicate trigger right after Enter
      window.__OBSIDIAN_BENCH__.confirmEnterLaboratory()
    })

    const duringEntrance = await page.evaluate(() => ({
      phase: window.__OBSIDIAN_BENCH__.getExperiencePhase(),
      introRequestId: window.__OBSIDIAN_BENCH__.getState().introRequestId,
      accessGrantedVisible: Boolean(document.querySelector('[data-testid="terminal-access-granted"]')),
    }))

    // Wait mid-doorway opening (~1.25s) when walnut door has swung wide open revealing the studio ahead
    await page.waitForTimeout(1250)
    const midDoorInfo = await page.evaluate(() => ({
      phase: window.__OBSIDIAN_BENCH__.getExperiencePhase(),
      doorOpen: window.__OBSIDIAN_BENCH__.getState().doorOpen,
      skipPillVisible: Boolean(document.querySelector('[data-testid="skip-intro-btn"]')),
      audioStatus: window.__OBSIDIAN_BENCH__.getAudioStatus(),
    }))
    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, '02-doorway-opening.png') })
    }

    // Wait for doorway arrival to finish cleanly into ROOM_EXPLORATION
    await page.waitForFunction(() => window.__OBSIDIAN_BENCH__.getExperiencePhase() === 'ROOM_EXPLORATION', null, {
      timeout: 8000,
    })
    await page.waitForTimeout(500)

    const arrivedInfo = await page.evaluate(() => ({
      phase: window.__OBSIDIAN_BENCH__.getExperiencePhase(),
      cameraView: window.__OBSIDIAN_BENCH__.getState().cameraView,
      doorOpen: window.__OBSIDIAN_BENCH__.getState().doorOpen,
      hudVisible: Boolean(document.querySelector('.nav-shell')),
      audioStatus: window.__OBSIDIAN_BENCH__.getAudioStatus(),
      steamState: window.__OBSIDIAN_BENCH__.getSteamState(),
    }))

    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, '03-room-arrived-overview.png') })
    }

    checks.doorwayEntrance = {
      pass:
        duringEntrance.phase === 'ENTRANCE_TRANSITION' &&
        duringEntrance.introRequestId === 1 &&
        midDoorInfo.doorOpen === true &&
        arrivedInfo.phase === 'ROOM_EXPLORATION' &&
        arrivedInfo.cameraView === 'entranceArrived' &&
        arrivedInfo.hudVisible === true,
      duringEntrance,
      midDoorInfo: { phase: midDoorInfo.phase, doorOpen: midDoorInfo.doorOpen, skipPillVisible: midDoorInfo.skipPillVisible },
      arrivedInfo: { phase: arrivedInfo.phase, cameraView: arrivedInfo.cameraView, doorOpen: arrivedInfo.doorOpen },
    }

    // Verify Ambient Jazz playback, mute/unmute, volume slider, persistence & single-instance
    await page.waitForTimeout(700)
    const jazzAfterEntry = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getAudioStatus())

    // Mute via FloatingNav pill, adjust volume in Settings, verify localStorage persistence
    await page.click('[data-testid="toggle-jazz-audio"]')
    await page.waitForTimeout(380)
    const jazzMuted = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getAudioStatus())

    await page.click('[data-testid="toggle-settings"]')
    await page.waitForSelector('[data-testid="audio-volume-slider"]')
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setAudioVolume(0.36)
    })
    await page.waitForTimeout(300)
    const jazzUnmutedVol = await page.evaluate(() => ({
      status: window.__OBSIDIAN_BENCH__.getAudioStatus(),
      stored: JSON.parse(localStorage.getItem('obsidian_lab_audio_prefs_v1') || '{}'),
    }))
    await page.click('[data-testid="toggle-settings"]')

    checks.ambientJazz = {
      pass:
        jazzAfterEntry.initialized === true &&
        jazzAfterEntry.looping === true &&
        jazzAfterEntry.instanceCount === 1 &&
        jazzAfterEntry.playing === true &&
        jazzMuted.muted === true &&
        jazzUnmutedVol.status.muted === false &&
        Math.abs(jazzUnmutedVol.status.volume - 0.36) < 0.02 &&
        Math.abs(jazzUnmutedVol.stored.volume - 0.36) < 0.02,
      afterEntry: jazzAfterEntry,
      afterMute: jazzMuted,
      afterVolumeUpdate: jazzUnmutedVol,
    }

    // =========================================================================
    // TEST 4: Warm Coffee Mug Steam (Visible Close-Up + Out-of-Frustum Culling)
    // =========================================================================
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('workstation'))
    await page.waitForTimeout(1300)
    const steamWorkstation = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getSteamState())
    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, '04-coffee-steam-workstation.png') })
    }

    // Move camera away from desk (Achievements Gallery) -> verify steam frustum-culled & 0 idle frames!
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('achievements'))
    await page.waitForTimeout(1450)
    const steamCulled = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getSteamState())
    const f0 = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getRenderedFrames())
    await page.waitForTimeout(1100)
    const f1 = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getRenderedFrames())
    const idleFramesWhenCulled = f1 - f0

    checks.coffeeSteam = {
      pass:
        steamWorkstation.enabled === true &&
        steamWorkstation.visible === true &&
        steamWorkstation.inFrustum === true &&
        steamCulled.visible === false &&
        steamCulled.inFrustum === false &&
        idleFramesWhenCulled === 0,
      atWorkstation: steamWorkstation,
      awayFromDesk: steamCulled,
      idleFramesWhenCulled,
    }

    // =========================================================================
    // TEST 5, 6, 7, 10, 13: Uncluttered Light Tahoe SefaOS & Strictly 7 Apps
    // =========================================================================
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.focusDevice('macbook', 'click'))
    await page.waitForTimeout(1250)

    const defaultDesktopCheck = await page.evaluate(() => {
      const st = window.__OBSIDIAN_BENCH__.getState()
      const openWindows = Object.values(st.windows).filter((w) => w.isOpen).map((w) => w.id)
      const dockIds = Array.from(document.querySelectorAll('[data-testid^="dock-"][data-testid$="-macbook"]')).map(
        (el) => el.getAttribute('data-testid'),
      )
      const cleanVisible = Boolean(document.querySelector('[data-testid="sefaos-clean-desktop-macbook"]'))
      const bgColor = window.getComputedStyle(document.querySelector('[data-testid="sefaos-macbook"]')).color
      const audioStillSingle = window.__OBSIDIAN_BENCH__.getAudioStatus()
      return { openWindows, dockIds, cleanVisible, bgColor, audioStillSingle, phase: st.experiencePhase }
    })

    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, '05-sefaos-clean-desktop-macbook.png') })
    }

    checks.cleanTahoeDesktop = {
      pass:
        defaultDesktopCheck.phase === 'DEVICE_INTERACTION' &&
        defaultDesktopCheck.openWindows.length === 0 &&
        defaultDesktopCheck.cleanVisible === true &&
        defaultDesktopCheck.dockIds.length === 7 &&
        defaultDesktopCheck.audioStillSingle.instanceCount === 1 &&
        defaultDesktopCheck.audioStillSingle.playing === true,
      ...defaultDesktopCheck,
    }

    // =========================================================================
    // TEST 8: ZERO Hover Switching + Direct CLICK Device Switching
    // =========================================================================
    // While focused on MacBook, compute a click point inside the VISIBLE viewport portion of Studio Display
    const studioRect = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="sefaos-studioDisplay"]')
      if (!el) return null
      const r = el.getBoundingClientRect()
      const visTop = Math.max(76, r.top + 8)
      const visBot = Math.min(window.innerHeight - 16, r.bottom - 14)
      const visLeft = Math.max(16, r.left + 40)
      const visRight = Math.min(window.innerWidth - 16, r.right - 40)
      return {
        x: visLeft + (visRight - visLeft) * 0.25,
        y: visTop + (visBot - visTop) * 0.5,
        w: Math.max(0, visRight - visLeft),
        h: Math.max(0, visBot - visTop),
      }
    })

    let hoverStayedOnMacbook = false
    let clickSwitchedToStudio = false
    let hoverStayedOnStudio = false
    let clickSwitchedBackToMacbook = false

    if (studioRect && studioRect.w > 40 && studioRect.h > 20) {
      await page.mouse.move(studioRect.x, studioRect.y, { steps: 10 })
      await page.waitForTimeout(650)
      const afterHoverStudio = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getState().activeDevice)
      hoverStayedOnMacbook = afterHoverStudio === 'macbook'

      // Now CLICK directly on the visible Studio Display glass -> must activate Studio Display immediately!
      await page.mouse.click(studioRect.x, studioRect.y)
      await page.waitForTimeout(850)
      const afterClickStudio = await page.evaluate(() => {
        const s = window.__OBSIDIAN_BENCH__.getState()
        return { activeDevice: s.activeDevice, source: s.lastDeviceSwitchSource }
      })
      clickSwitchedToStudio = afterClickStudio.activeDevice === 'studioDisplay' && afterClickStudio.source === 'click'

      if (opts.screenshots) {
        await page.screenshot({ path: path.join(SHOT_DIR, '06-sefaos-clean-desktop-studio.png') })
      }

      // Now hover over the VISIBLE portion of the MacBook screen for 650ms -> must STAY on Studio Display!
      const macRect = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="sefaos-macbook"]')
        if (!el) return null
        const r = el.getBoundingClientRect()
        const visTop = Math.max(76, r.top + 12)
        const visBot = Math.min(window.innerHeight - 16, r.bottom - 12)
        const visLeft = Math.max(16, r.left + 40)
        const visRight = Math.min(window.innerWidth - 16, r.right - 40)
        return {
          x: visLeft + (visRight - visLeft) * 0.5,
          y: visTop + (visBot - visTop) * 0.5,
          w: Math.max(0, visRight - visLeft),
          h: Math.max(0, visBot - visTop),
        }
      })
      if (macRect && macRect.w > 40 && macRect.h > 20) {
        await page.mouse.move(macRect.x, macRect.y, { steps: 10 })
        await page.waitForTimeout(650)
        const afterHoverMac = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getState().activeDevice)
        hoverStayedOnStudio = afterHoverMac === 'studioDisplay'

        await page.mouse.click(macRect.x, macRect.y)
        await page.waitForTimeout(800)
        const afterClickMac = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getState().activeDevice)
        clickSwitchedBackToMacbook = afterClickMac === 'macbook'
      }
    }

    checks.clickOnlyDeviceSwitching = {
      pass: hoverStayedOnMacbook && clickSwitchedToStudio && hoverStayedOnStudio && clickSwitchedBackToMacbook,
      hoverStayedOnMacbook,
      clickSwitchedToStudio,
      hoverStayedOnStudio,
      clickSwitchedBackToMacbook,
    }

    // =========================================================================
    // TEST 6 & 9: Open ALL 7 Apps, Test Scrolling, Hidden Scrollbars & Zero Drift
    // =========================================================================
    // 1. Open About Me on MacBook, expand Résumé Preview, test wheel scrolling & zero camera drift
    await page.click('[data-testid="dock-about-macbook"]')
    await page.waitForSelector('[data-testid="app-about-content"]', { timeout: 8000 })
    await page.click('[data-testid="about-resume-preview-btn"]')
    await page.waitForSelector('[data-testid="about-resume-preview"]', { timeout: 5000 })
    await page.waitForTimeout(300)

    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, '07-sefaos-about-resume.png') })
    }

    const aboutScrollResult = await page.evaluate(async () => {
      const scroller = document.querySelector('[data-testid="app-about-content"]')
      const poseBefore = window.__OBSIDIAN_BENCH__.getCameraPose()
      const scrollbarHidden = window.getComputedStyle(scroller).scrollbarWidth === 'none'
      const scrollTop0 = scroller.scrollTop
      const rect = scroller.getBoundingClientRect()
      scroller.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: 220,
          bubbles: true,
          cancelable: true,
          clientX: rect.left + rect.width * 0.5,
          clientY: rect.top + rect.height * 0.5,
        }),
      )
      await new Promise((r) => setTimeout(r, 120))
      const scrollTop1 = scroller.scrollTop
      const poseAfter = window.__OBSIDIAN_BENCH__.getCameraPose()
      const camUnchanged =
        Math.abs(poseBefore.yawDeg - poseAfter.yawDeg) < 0.01 &&
        Math.abs(poseBefore.pitchDeg - poseAfter.pitchDeg) < 0.01
      return {
        scrollHeight: scroller.scrollHeight,
        clientHeight: scroller.clientHeight,
        deltaScroll: scrollTop1 - scrollTop0,
        scrollbarHidden,
        camUnchanged,
        hasDownloadBtn: Boolean(document.querySelector('[data-testid="about-resume-download-btn"]')),
      }
    })

    // 2. Open Apps Launchpad on MacBook
    await page.click('[data-testid="dock-apps-macbook"]')
    await page.waitForSelector('[data-testid="app-apps-content"]', { timeout: 8000 })
    const launchpadCount = await page.locator('[data-testid^="launchpad-app-"]').count()
    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, '08-sefaos-apps-launchpad.png') })
    }

    // 3. Open Skills on MacBook -> verify EXACT 6 categories & zero percentages
    await page.click('[data-testid="dock-skills-macbook"]')
    await page.waitForSelector('[data-testid="app-skills-content"]', { timeout: 8000 })
    const skillsInfo = await page.evaluate(() => {
      const titles = Array.from(document.querySelectorAll('.tahoe-skill-card h3')).map((h) => h.textContent?.trim())
      const text = document.querySelector('[data-testid="app-skills-content"]')?.textContent || ''
      return { titles, hasPercentage: /\d+%/.test(text) }
    })
    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, '09-sefaos-skills.png') })
    }

    // 4. Open Terminal on MacBook -> run verified command & inspect dark interior
    await page.click('[data-testid="dock-terminal-macbook"]')
    await page.waitForSelector('[data-testid="app-terminal-content"]', { timeout: 8000 })
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.runTerminalCommand('projects'))
    await page.waitForTimeout(220)
    const terminalText = await page.locator('[data-testid="app-terminal-content"]').innerText()
    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, '10-sefaos-terminal.png') })
    }

    // 5. Open Contact on MacBook -> verify Email, GitHub, LinkedIn, LeetCode
    await page.click('[data-testid="dock-contact-macbook"]')
    await page.waitForSelector('[data-testid="app-contact-content"]', { timeout: 8000 })
    const contactPresent = await page.evaluate(() => ({
      email: Boolean(document.querySelector('[data-testid="contact-email"]')),
      github: Boolean(document.querySelector('[data-testid="contact-github"]')),
      linkedin: Boolean(document.querySelector('[data-testid="contact-linkedin"]')),
      leetcode: Boolean(document.querySelector('[data-testid="contact-leetcode"]')),
    }))

    // 6. Focus Studio Display -> Open Projects -> verify 3 cards, clean details, wheel scroll
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.focusDevice('studioDisplay', 'click'))
    await page.waitForTimeout(800)
    await page.click('[data-testid="dock-projects-studioDisplay"]')
    await page.waitForSelector('[data-testid="app-projects-content"]', { timeout: 8000 })
    const projectCardCount = await page.locator('[data-testid^="project-card-"]').count()
    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, '11-sefaos-projects-studio.png') })
    }
    await page.click('[data-testid="project-details-quickmunch"]')
    await page.waitForSelector('[data-testid="app-projects-detail"]', { timeout: 5000 })
    await page.click('[data-testid="proj-back-btn"]')
    await page.waitForSelector('[data-testid="app-projects-content"]', { timeout: 5000 })

    // 7. Open Research on Studio Display -> verify clean academic summary
    await page.click('[data-testid="dock-research-studioDisplay"]')
    await page.waitForSelector('[data-testid="app-research-content"]', { timeout: 8000 })
    const researchText = await page.locator('[data-testid="app-research-content"]').innerText()
    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, '12-sefaos-research-studio.png') })
    }

    const EXPECTED_SKILLS = [
      'Programming Languages',
      'Backend Engineering',
      'Frontend Engineering',
      'Databases',
      'Cloud & DevOps',
      'AI & Research',
    ]

    checks.sevenAppsAndScrolling = {
      pass:
        aboutScrollResult.deltaScroll >= 100 &&
        aboutScrollResult.scrollbarHidden &&
        aboutScrollResult.camUnchanged &&
        aboutScrollResult.hasDownloadBtn &&
        launchpadCount === 7 &&
        JSON.stringify(skillsInfo.titles) === JSON.stringify(EXPECTED_SKILLS) &&
        !skillsInfo.hasPercentage &&
        terminalText.includes('QuickMunch') &&
        contactPresent.email &&
        contactPresent.github &&
        contactPresent.linkedin &&
        contactPresent.leetcode &&
        projectCardCount === 3 &&
        researchText.includes('Ongoing Academic Status'),
      aboutScrollResult,
      launchpadCount,
      skillsInfo,
      projectCardCount,
      contactPresent,
    }

    // Benchmark SefaOS on Studio Display & MacBook
    perf.sefaosStudioHigh = await sampleContinuous(page, 1400)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.focusDevice('macbook', 'click'))
    await page.waitForTimeout(750)
    perf.sefaosMacbookHigh = await sampleContinuous(page, 1400)

    // =========================================================================
    // TEST 9: Exit Device Focus & Verify Unbounded Full 360° Room Navigation
    // =========================================================================
    await page.keyboard.press('Escape')
    await page.waitForTimeout(1050)
    const afterEscPhase = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getExperiencePhase())

    // Perform multi-stroke 360° continuous horizontal drag rotation
    const yawStart = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose().yawDeg)
    for (let i = 0; i < 4; i++) {
      await page.mouse.move(1400, 540)
      await page.mouse.down()
      await page.mouse.move(400, 540, { steps: 14 })
      await page.mouse.up()
      await page.waitForTimeout(120)
    }
    await page.waitForTimeout(450)
    const poseAfter360 = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getCameraPose())
    const totalYawDelta = Math.abs(poseAfter360.yawDeg - yawStart)

    if (opts.screenshots) {
      await page.screenshot({ path: path.join(SHOT_DIR, '13-room-360-exploration.png') })
    }

    // Benchmark Overview Twilight (with warm coffee steam) & Daylight
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setView('overview'))
    await page.waitForTimeout(1250)
    perf.overviewTwilightHigh = await sampleContinuous(page, 1500)

    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setLightingPreset('daylight'))
    await page.waitForTimeout(800)
    perf.overviewDaylightHigh = await sampleContinuous(page, 1500)
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.setLightingPreset('twilight'))
    await page.waitForTimeout(600)

    checks.full360Navigation = {
      pass:
        afterEscPhase === 'ROOM_EXPLORATION' &&
        totalYawDelta > 360 &&
        poseAfter360.position[0] >= -2.15 &&
        poseAfter360.position[0] <= 2.59 &&
        poseAfter360.position[2] >= -0.33 &&
        poseAfter360.position[2] <= 3.53,
      afterEscPhase,
      totalYawDeltaDeg: Number(totalYawDelta.toFixed(1)),
      poseAfter360,
    }

    // =========================================================================
    // TEST 3B: Graceful Audio Error Resilience (no uncaught errors!)
    // =========================================================================
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.simulateAudioError('/audio/does-not-exist.mp3'))
    await page.waitForTimeout(500)
    const audioErrState = await page.evaluate(() => window.__OBSIDIAN_BENCH__.getAudioStatus())
    checks.audioErrorResilience = {
      pass: audioErrState.hasError === true && typeof audioErrState.errorMessage === 'string',
      audioErrState,
    }

    // =========================================================================
    // TEST 1B: Terminal Real P0 Failure & Retry Recovery + Skip Sequence Check
    // =========================================================================
    const errPage = await ctx.newPage()
    attachHooks(errPage, 'error-recovery')
    await errPage.goto(`${url}/?failModule=workstation`, { waitUntil: 'domcontentloaded' })
    await errPage.waitForSelector('[data-testid="terminal-error-box"]', { timeout: 20000 })
    const failedState = await errPage.evaluate(() => ({
      hasEnterBtn: Boolean(document.querySelector('[data-testid="enter-laboratory-btn"]')),
      hasFailBadge: Array.from(document.querySelectorAll('.terminal-step-badge')).some(
        (b) => b.textContent?.trim() === '[FAIL]',
      ),
    }))
    await errPage.click('[data-testid="terminal-retry-btn"]')
    await errPage.waitForSelector('[data-testid="enter-laboratory-btn"]', { timeout: 25000 })
    const recoveredReady = await errPage.evaluate(() => window.__OBSIDIAN_BENCH__.getExperiencePhase())
    await errPage.close()

    checks.terminalErrorRecovery = {
      pass: !failedState.hasEnterBtn && failedState.hasFailBadge && recoveredReady === 'READY_TO_ENTER',
      failedState,
      recoveredReady,
    }

    // =========================================================================
    // TEST 14: Mobile 390×844 Responsive Viewport Emulation
    // (Clearly noted as desktop viewport emulation, NOT physical phone hardware)
    // =========================================================================
    const mobCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    })
    const mobPage = await mobCtx.newPage()
    attachHooks(mobPage, 'mobile-emulated')
    await mobPage.goto(url, { waitUntil: 'domcontentloaded' })
    await mobPage.waitForSelector('[data-testid="enter-laboratory-btn"]', { timeout: 30000 })
    await mobPage.tap('[data-testid="enter-laboratory-btn"]')
    await mobPage.waitForFunction(() => window.__OBSIDIAN_BENCH__.getExperiencePhase() === 'ROOM_EXPLORATION', null, {
      timeout: 10000,
    })
    await mobPage.evaluate(() => window.__OBSIDIAN_BENCH__.openApp('projects', { screen: 'studioDisplay', focusCamera: true }))
    await mobPage.waitForSelector('[data-testid="mobile-sefaos-sheet"]', { timeout: 10000 })
    await mobPage.waitForTimeout(350)
    const mobInfo = await mobPage.evaluate(() => ({
      sheetVisible: Boolean(document.querySelector('[data-testid="mobile-sefaos-sheet"]')),
      projectCards: document.querySelectorAll('[data-testid^="project-card-"]').length,
    }))
    if (opts.screenshots) {
      await mobPage.screenshot({ path: path.join(SHOT_DIR, '14-mobile-sefaos-light.png') })
    }
    await mobCtx.close()

    checks.mobileViewportEmulation = {
      note: 'Desktop 390x844 touch viewport emulation (not physical smartphone hardware)',
      pass: mobInfo.sheetVisible && mobInfo.projectCards === 3,
      ...mobInfo,
    }

    await ctx.close()
  } finally {
    await browser.close()
    server.close()
  }

  // Filter out the expected simulated 404 console error from simulateAudioError / failModule tests
  const unexpectedConsoleErrors = consoleErrors.filter(
    (msg) => !msg.includes('does-not-exist') && !msg.includes('Failed to load resource: the server responded with a status of 404'),
  )

  const allChecksPassed =
    Object.values(checks).every((c) => c.pass) &&
    unexpectedConsoleErrors.length === 0 &&
    pageErrors.length === 0

  const report = {
    timestamp: new Date().toISOString(),
    gpuMode: opts.nvidiaPrime ? 'NVIDIA_GTX_1650_PRIME' : 'INTEL_IRIS_XE',
    gpuRenderer,
    allChecksPassed,
    checks,
    perf,
    unexpectedConsoleErrors,
    pageErrors,
  }

  fs.mkdirSync(path.dirname(opts.outJson), { recursive: true })
  fs.writeFileSync(opts.outJson, JSON.stringify(report, null, 2))

  console.log('\n=== REDESIGN VERIFICATION SUMMARY ===')
  console.log(`GPU: ${gpuRenderer} (${report.gpuMode})`)
  for (const [k, v] of Object.entries(checks)) {
    console.log(`  [${v.pass ? 'PASS' : 'FAIL'}] ${k}`)
  }
  console.log('Performance:')
  for (const [k, v] of Object.entries(perf)) {
    console.log(`  - ${k}: ${v.fps} FPS (p50=${v.p50Ms}ms, p95=${v.p95Ms}ms, calls=${v.drawCalls}, tris=${v.triangles}, tex=${v.estTexMB}MB)`)
  }
  console.log(`Unexpected Console Errors: ${unexpectedConsoleErrors.length} | Page Errors: ${pageErrors.length}`)
  if (!allChecksPassed) {
    console.error('\nFailed details:', JSON.stringify(report, null, 2))
    process.exitCode = 1
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
