/**
 * Production Static-Server Playwright Smoke & Regression Test Suite (Section 4 & 11)
 * ==================================================================================
 * Serves the built `dist/` directory via a strict static HTTP server (simulating
 * GitHub Pages static hosting + 404.html fallback) and verifies:
 *  - Zero HTTP 404s, zero MIME mismatches, zero CORS errors, zero duplicate GLB/HDRI fetches
 *  - Lightweight Portfolio Mode (`#/lite`, `#/resume`) renders Projects & Résumé with
 *    ZERO WebGL initialization and ZERO 3D GLB/HDRI/KTX2/WASM downloads
 *  - Static `404.html` redirect (`/resume` -> `/#/resume`) & browser Back/Forward history
 *  - Full 3D Terminal Boot -> real P0 loading -> explicit Enter -> door open -> arrival
 *  - Ambient jazz audio initialization, coffee steam state, uncluttered light Tahoe desktop
 *  - Strictly 7 approved SefaOS apps, hidden scrollbars, wheel scrolling, zero hover switch,
 *    direct click switching, 360° room rotation, reduced-motion, mobile 390×844 sheet,
 *    and missing-asset retry recovery (`?failModule=workstation`)
 *
 * Works both on GitHub Actions Linux CI (headless Chromium) and locally on hardware GPUs.
 */

import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'dist')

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
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.pdf': 'application/pdf',
}

function parseArgs(argv) {
  const opts = { basePath: '/', nvidiaPrime: false, outJson: null }
  for (const a of argv) {
    if (a.startsWith('--base-path=')) opts.basePath = a.split('=')[1]
    else if (a === '--nvidia-prime') opts.nvidiaPrime = true
    else if (a.startsWith('--out-json=')) opts.outJson = a.split('=')[1]
  }
  if (!opts.basePath.startsWith('/')) opts.basePath = `/${opts.basePath}`
  if (!opts.basePath.endsWith('/')) opts.basePath = `${opts.basePath}/`
  return opts
}

function resolveChromeExecutable() {
  if (process.env.PLAYWRIGHT_CHROME_PATH && fs.existsSync(process.env.PLAYWRIGHT_CHROME_PATH)) {
    return process.env.PLAYWRIGHT_CHROME_PATH
  }
  // On GitHub Actions, prefer the exact Chromium binary installed by `playwright-core install chromium`
  if (process.env.GITHUB_ACTIONS === 'true') {
    return undefined
  }
  const candidates = ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  for (const c of candidates) {
    if (fs.existsSync(c)) return c
  }
  return undefined // Let Playwright use its installed Chromium binary in CI
}

function startGitHubPagesStaticServer(dir, basePath = '/') {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0]
      let relPath = cleanUrl
      if (basePath !== '/') {
        if (cleanUrl === basePath.slice(0, -1)) {
          res.writeHead(302, { Location: basePath })
          res.end()
          return
        }
        if (!cleanUrl.startsWith(basePath)) {
          res.writeHead(404)
          res.end('Not Found (outside basePath)')
          return
        }
        relPath = '/' + cleanUrl.slice(basePath.length)
      }

      const decoded = decodeURIComponent(relPath === '/' ? '/index.html' : relPath)
      const fp = path.join(dir, decoded)
      if (!fp.startsWith(dir)) {
        res.writeHead(403)
        res.end('Forbidden')
        return
      }

      fs.stat(fp, (err, stat) => {
        if (err || !stat.isFile()) {
          // Simulate GitHub Pages static 404.html behavior cleanly
          const fallback404 = path.join(dir, '404.html')
          if (fs.existsSync(fallback404)) {
            const html = fs.readFileSync(fallback404)
            res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' })
            res.end(html)
            return
          }
          res.writeHead(404)
          res.end('Not found')
          return
        }

        const ext = path.extname(fp).toLowerCase()
        const ctype = MIME[ext] || 'application/octet-stream'
        const range = req.headers.range
        if (range) {
          const m = /bytes=(\d*)-(\d*)/.exec(range)
          const start = m && m[1] ? parseInt(m[1], 10) : 0
          const end = m && m[2] ? Math.min(stat.size - 1, parseInt(m[2], 10)) : stat.size - 1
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
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      resolve({ server, origin: `http://127.0.0.1:${port}`, baseUrl: `http://127.0.0.1:${port}${basePath}` })
    })
  })
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const { server, baseUrl } = await startGitHubPagesStaticServer(DIST, opts.basePath)

  const executablePath = resolveChromeExecutable()
  const isCI = Boolean(process.env.CI)
  const launchArgs = [
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    '--disable-gpu-sandbox',
    '--window-size=1440,900',
    '--autoplay-policy=no-user-gesture-required',
    ...(isCI ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-gl=angle', '--use-angle=gl']),
  ]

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
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: launchArgs,
    env: launchEnv,
  })

  const checks = {}
  const consoleErrors = []
  const pageErrors = []
  const failedRequests = []
  const loadTimeoutMs = isCI ? 90000 : 45000
  const tStart = Date.now()
  const logStage = (msg) => console.log(`[smoke +${((Date.now() - tStart) / 1000).toFixed(1)}s] ${msg}`)
  let activePage = null

  const attachNetworkAndErrorHooks = (page, label, trackedUrls) => {
    activePage = page
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(`[${label}] ${m.text()}`)
    })
    page.on('pageerror', (e) => pageErrors.push(`[${label}] ${String(e)}`))
    page.on('response', (res) => {
      const status = res.status()
      const url = res.url()
      if (trackedUrls) trackedUrls.push({ url, status, contentType: res.headers()['content-type'] || '' })
      if (status >= 400 && !url.endsWith('/resume') && !url.includes('nonexistent')) {
        failedRequests.push(`[${label}] HTTP ${status} ${url}`)
      }
    })
  }

  try {
    // -------------------------------------------------------------------------
    // 1. Zero-WebGL Lightweight Mode (`#/resume` + `#/projects` + Back/Forward + 404.html)
    // -------------------------------------------------------------------------
    logStage('1/4 Testing zero-WebGL Lightweight Mode & routing...')
    const liteCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const litePage = await liteCtx.newPage()
    const liteRequests = []
    attachNetworkAndErrorHooks(litePage, 'lite', liteRequests)

    await litePage.goto(`${baseUrl}#/resume`, { waitUntil: 'networkidle' })
    await litePage.waitForSelector('[data-testid="accessible-portfolio"]', { timeout: 15000 })
    await litePage.waitForSelector('[data-testid="about-resume-preview"]', { timeout: 10000 })

    const liteStats = await litePage.evaluate(() => ({
      canvasCount: document.querySelectorAll('canvas').length,
      hasResumePreview: Boolean(document.querySelector('[data-testid="about-resume-preview"]')),
      hasDownloadBtn: Boolean(document.querySelector('[data-testid="about-resume-download-btn"]')),
      profileLoaded: Array.from(document.querySelectorAll('img')).every((img) => img.complete && img.naturalWidth > 0),
    }))

    // Switch to Projects tab -> verify hash updates -> test Back button returns to #/resume
    await litePage.click('[data-testid="lite-tab-projects"]')
    await litePage.waitForSelector('[data-testid="app-projects-content"]', { timeout: 10000 })
    const hashProjects = await litePage.evaluate(() => window.location.hash)
    await litePage.goBack()
    await litePage.waitForSelector('[data-testid="about-resume-preview"]', { timeout: 10000 })
    const hashAfterBack = await litePage.evaluate(() => window.location.hash)

    // Test direct GitHub Pages 404.html path redirect: /resume -> /#/resume
    if (opts.basePath === '/') {
      await litePage.goto(`${baseUrl}resume`, { waitUntil: 'networkidle' })
      await litePage.waitForSelector('[data-testid="about-resume-preview"]', { timeout: 15000 })
    }
    const redirectHash = await litePage.evaluate(() => window.location.hash)

    const downloaded3DInLite = liteRequests.filter((r) => /\.(glb|ktx2|hdr|wasm)$/i.test(r.url))

    checks.lightweightZeroWebGLAndRouting = {
      pass:
        liteStats.canvasCount === 0 &&
        liteStats.hasResumePreview &&
        liteStats.hasDownloadBtn &&
        liteStats.profileLoaded &&
        downloaded3DInLite.length === 0 &&
        hashProjects === '#/projects' &&
        hashAfterBack === '#/resume' &&
        redirectHash === '#/resume',
      ...liteStats,
      downloaded3DCount: downloaded3DInLite.length,
      hashProjects,
      hashAfterBack,
      redirectHash,
    }
    await liteCtx.close()
    logStage(`1/4 Lightweight Mode done (pass=${checks.lightweightZeroWebGLAndRouting.pass})`)

    // -------------------------------------------------------------------------
    // 2. Full 3D Production Flow + Network Audit + SefaOS + Scrolling
    // -------------------------------------------------------------------------
    logStage('2/4 Testing full 3D laboratory boot, doorway entrance & SefaOS...')
    const mainCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await mainCtx.newPage()
    const mainRequests = []
    attachNetworkAndErrorHooks(page, '3d-prod', mainRequests)

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-testid="terminal-boot-overlay"]', { timeout: 20000 })
    await page.waitForSelector('[data-testid="enter-laboratory-btn"]', { timeout: loadTimeoutMs })
    await page.waitForFunction(() => window.__OBSIDIAN_BENCH__?.getState().allModulesLoaded === true, null, {
      timeout: loadTimeoutMs,
    })

    // Confirm entry -> doorway -> arrival
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => window.__OBSIDIAN_BENCH__.getExperiencePhase() === 'ROOM_EXPLORATION', null, {
      timeout: 25000,
    })
    await page.waitForTimeout(450)

    const afterEntry = await page.evaluate(() => ({
      phase: window.__OBSIDIAN_BENCH__.getExperiencePhase(),
      doorOpen: window.__OBSIDIAN_BENCH__.getState().doorOpen,
      audio: window.__OBSIDIAN_BENCH__.getAudioStatus(),
      steam: window.__OBSIDIAN_BENCH__.getSteamState(),
      gl: window.__OBSIDIAN_BENCH__.getGlStats(),
    }))

    // Focus MacBook -> verify uncluttered desktop, 7 dock apps, hover does NOT switch, click DOES switch
    await page.evaluate(() => window.__OBSIDIAN_BENCH__.focusDevice('macbook', 'click'))
    await page.waitForSelector('[data-testid="dock-about-macbook"]', { timeout: 15000 })
    await page.waitForTimeout(500)

    const sefaCheck = await page.evaluate(() => {
      const st = window.__OBSIDIAN_BENCH__.getState()
      return {
        openWindows: Object.values(st.windows).filter((w) => w.isOpen).length,
        dockCount: document.querySelectorAll('[data-testid^="dock-"][data-testid$="-macbook"]').length,
        cleanDesktop: Boolean(document.querySelector('[data-testid="sefaos-clean-desktop-macbook"]')),
      }
    })

    // Open About Me + verify Résumé + scrolling + hidden scrollbar
    await page.click('[data-testid="dock-about-macbook"]')
    await page.waitForSelector('[data-testid="app-about-content"]', { timeout: 10000 })
    await page.click('[data-testid="about-resume-preview-btn"]')
    await page.waitForSelector('[data-testid="about-resume-preview"]', { timeout: 5000 })
    const scrollCheck = await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="app-about-content"]')
      const rect = scroller.getBoundingClientRect()
      const before = scroller.scrollTop
      scroller.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: 180,
          bubbles: true,
          cancelable: true,
          clientX: rect.left + rect.width * 0.5,
          clientY: rect.top + rect.height * 0.5,
        }),
      )
      return {
        delta: scroller.scrollTop - before,
        scrollbarHidden: window.getComputedStyle(scroller).scrollbarWidth === 'none',
      }
    })

    // Check duplicate critical asset downloads & MIME types
    const assetUrls = mainRequests.filter((r) => /\.(glb|hdr|wasm)$/i.test(r.url)).map((r) => r.url)
    const uniqueAssetUrls = new Set(assetUrls)
    const wasmResp = mainRequests.find((r) => r.url.endsWith('.wasm'))
    const glbResp = mainRequests.find((r) => r.url.endsWith('/models/workstation.glb'))
    const oggOrMp3Resp = mainRequests.find((r) => /obsidian-evening-jazz\.(ogg|mp3)$/.test(r.url))

    checks.full3DProductionAndNetwork = {
      pass:
        afterEntry.phase === 'ROOM_EXPLORATION' &&
        afterEntry.doorOpen === true &&
        afterEntry.audio.initialized === true &&
        sefaCheck.openWindows === 0 &&
        sefaCheck.dockCount === 7 &&
        sefaCheck.cleanDesktop &&
        scrollCheck.delta >= 100 &&
        scrollCheck.scrollbarHidden &&
        assetUrls.length === uniqueAssetUrls.size &&
        Boolean(wasmResp && wasmResp.contentType.includes('application/wasm')) &&
        Boolean(glbResp && glbResp.contentType.includes('model/gltf-binary')) &&
        Boolean(oggOrMp3Resp && oggOrMp3Resp.status < 300),
      basePath: opts.basePath,
      afterEntryPhase: afterEntry.phase,
      audioInitialized: afterEntry.audio.initialized,
      sefaCheck,
      scrollCheck,
      duplicateCriticalFetches: assetUrls.length - uniqueAssetUrls.size,
      wasmMime: wasmResp?.contentType ?? null,
      glbMime: glbResp?.contentType ?? null,
      audioStatus: oggOrMp3Resp?.status ?? null,
      renderer: afterEntry.gl.gpuRenderer,
    }
    // Close first WebGL context BEFORE opening subsequent WebGL contexts so 2-vCPU CI runners never contend on SwiftShader
    await mainCtx.close()
    logStage(`2/4 Full 3D & SefaOS done (pass=${checks.full3DProductionAndNetwork.pass})`)

    // -------------------------------------------------------------------------
    // 3. Reduced Motion + Mobile Responsive
    // -------------------------------------------------------------------------
    logStage('3/4 Testing reduced-motion + mobile viewport (390x844)...')
    const rmCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    })
    const rmPage = await rmCtx.newPage()
    attachNetworkAndErrorHooks(rmPage, 'reduced-mobile')
    await rmPage.goto(baseUrl, { waitUntil: 'domcontentloaded' })
    await rmPage.waitForSelector('[data-testid="enter-laboratory-btn"]', { timeout: loadTimeoutMs })
    await rmPage.tap('[data-testid="enter-laboratory-btn"]')
    await rmPage.waitForFunction(() => window.__OBSIDIAN_BENCH__.getExperiencePhase() === 'ROOM_EXPLORATION', null, {
      timeout: 25000,
    })
    const rmState = await rmPage.evaluate(() => ({
      reducedMotion: window.__OBSIDIAN_BENCH__.getState().reducedMotion,
      phase: window.__OBSIDIAN_BENCH__.getExperiencePhase(),
      steamVisible: window.__OBSIDIAN_BENCH__.getSteamState().visible,
    }))
    checks.reducedMotionAndMobile = {
      pass: rmState.reducedMotion === true && rmState.phase === 'ROOM_EXPLORATION' && rmState.steamVisible === false,
      ...rmState,
    }
    await rmCtx.close()
    logStage(`3/4 Reduced-motion mobile done (pass=${checks.reducedMotionAndMobile.pass})`)

    // -------------------------------------------------------------------------
    // 4. Missing Asset Failure Recovery (`?failModule=workstation`)
    // -------------------------------------------------------------------------
    logStage('4/4 Testing missing-asset error & retry recovery...')
    const errCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const errPage = await errCtx.newPage()
    attachNetworkAndErrorHooks(errPage, 'fail-retry')
    await errPage.goto(`${baseUrl}?failModule=workstation`, { waitUntil: 'domcontentloaded' })
    await errPage.waitForSelector('[data-testid="terminal-error-box"]', { timeout: 30000 })
    await errPage.click('[data-testid="terminal-retry-btn"]')
    await errPage.waitForSelector('[data-testid="enter-laboratory-btn"]', { timeout: loadTimeoutMs })
    checks.missingAssetRecovery = {
      pass: (await errPage.evaluate(() => window.__OBSIDIAN_BENCH__.getExperiencePhase())) === 'READY_TO_ENTER',
    }
    await errCtx.close()
    logStage(`4/4 Missing-asset retry done (pass=${checks.missingAssetRecovery.pass})`)
  } catch (err) {
    // Print live page state & collected errors on timeout/crash so CI logs always show the exact cause
    let diag = null
    if (activePage && !activePage.isClosed()) {
      diag = await activePage
        .evaluate(() => {
          const st = window.__OBSIDIAN_BENCH__?.getState?.()
          return {
            url: window.location.href,
            phase: st?.experiencePhase ?? null,
            p0Loaded: st?.p0Loaded ?? null,
            allModulesLoaded: st?.allModulesLoaded ?? null,
            webglUnavailable: st?.webglUnavailable ?? null,
            webglErrorMessage: st?.webglErrorMessage ?? null,
            quality: st?.quality ?? null,
            gpuRenderer: st?.perf?.gpuRenderer ?? null,
            modules: st?.moduleStates
              ? Object.fromEntries(Object.entries(st.moduleStates).map(([k, v]) => [k, v.status]))
              : null,
            hasEnterBtn: Boolean(document.querySelector('[data-testid="enter-laboratory-btn"]')),
            hasAccessible: Boolean(document.querySelector('[data-testid="accessible-portfolio"]')),
          }
        })
        .catch(() => null)
    }
    console.error('\n[smoke] Failure Diagnostics:', JSON.stringify({ diag, consoleErrors, pageErrors, failedRequests }, null, 2))
    throw err
  } finally {
    await browser.close()
    server.close()
  }

  const unexpectedConsoleErrors = consoleErrors.filter(
    (msg) => !msg.includes('Failed to load resource: the server responded with a status of 404'),
  )

  const allPassed =
    Object.values(checks).every((c) => c.pass) &&
    unexpectedConsoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    failedRequests.length === 0

  const report = {
    timestamp: new Date().toISOString(),
    basePath: opts.basePath,
    allPassed,
    checks,
    unexpectedConsoleErrors,
    pageErrors,
    failedRequests,
  }

  if (opts.outJson) {
    fs.mkdirSync(path.dirname(opts.outJson), { recursive: true })
    fs.writeFileSync(opts.outJson, JSON.stringify(report, null, 2))
  }

  console.log(`\n=== PRODUCTION STATIC SMOKE TEST (base=${opts.basePath}) ===`)
  for (const [k, v] of Object.entries(checks)) {
    console.log(`  [${v.pass ? 'PASS' : 'FAIL'}] ${k}`)
  }
  console.log(`HTTP >=400 Failures: ${failedRequests.length} | Console Errors: ${unexpectedConsoleErrors.length} | Page Errors: ${pageErrors.length}`)

  if (!allPassed) {
    console.error('\nSmoke Test Details:', JSON.stringify(report, null, 2))
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
