import { fileURLToPath } from 'node:url'
/**
 * The Obsidian Lab — Phase 3 Incremental Hardware Browser Regression Validator
 * =============================================================================
 * Benchmarks any subset of Phase 3 modular GLBs on top of `workstation.glb`
 * on real hardware GPU (NVIDIA GTX 1650 via --nvidia-prime or Intel Iris Xe)
 * at 1920x1080 and appends exact verified regression metrics to
 * `blender/exports/phase3-incremental-benchmarks.json`.
 */

import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST_DIR = path.join(ROOT, 'dist')
const OUT_JSON = path.join(ROOT, 'blender', 'exports', 'phase3-incremental-benchmarks.json')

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
    step: 'step',
    modules: '',
    nvidiaPrime: false,
    screenshot: '',
    quality: 'high',
    outJson: OUT_JSON,
  }
  for (const arg of argv) {
    if (arg.startsWith('--step=')) opts.step = arg.split('=')[1]
    else if (arg.startsWith('--modules=')) opts.modules = arg.split('=')[1]
    else if (arg === '--nvidia-prime') opts.nvidiaPrime = true
    else if (arg.startsWith('--screenshot=')) opts.screenshot = arg.split('=')[1]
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
        res.writeHead(403); res.end('Forbidden'); return
      }
      fs.readFile(fp, (err, data) => {
        if (err) { res.writeHead(404); res.end('Not found'); return }
        const ext = path.extname(fp).toLowerCase()
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' })
        res.end(data)
      })
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }))
  })
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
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
    const page = await ctx.newPage()
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
    page.on('pageerror', (e) => pageErrors.push(String(e)))

    const targetUrl = opts.modules ? `${url}/?p3=${encodeURIComponent(opts.modules)}` : url
    const t0 = Date.now()
    await page.goto(targetUrl, { waitUntil: 'networkidle' })
    await page.waitForFunction(
      () => window.__OBSIDIAN_BENCH__ && window.__OBSIDIAN_BENCH__.getState().modelLoaded === true,
      null,
      { timeout: 30000 }
    )
    await page.waitForTimeout(800)
    const wallLoadMs = Date.now() - t0

    await page.evaluate((q) => {
      window.__OBSIDIAN_BENCH__.setQuality(q)
      window.__OBSIDIAN_BENCH__.setLightingMode('lightmap_hybrid')
      window.__OBSIDIAN_BENCH__.setRenderMode('continuous')
    }, opts.quality)
    await page.waitForTimeout(700)
    await page.evaluate(() => {
      window.__OBSIDIAN_BENCH__.setRenderMode('continuous')
      window.__OBSIDIAN_BENCH__.resetFrameSamples()
    })
    await page.waitForTimeout(2600)

    const sample = await page.evaluate(() => ({
      frames: window.__OBSIDIAN_BENCH__.getFrameSamples(),
      gl: window.__OBSIDIAN_BENCH__.getGlStats(),
    }))

    if (opts.screenshot) {
      fs.mkdirSync(path.dirname(opts.screenshot), { recursive: true })
      await page.screenshot({ path: opts.screenshot })
    }

    // Also compute total compressed GLB disk bytes loaded for this step
    const modList = opts.modules ? opts.modules.split(',').filter(Boolean) : []
    let totalGlbBytes = fs.statSync(path.join(ROOT, 'public', 'models', 'workstation.glb')).size
    for (const m of modList) {
      const p = path.join(ROOT, 'public', 'models', 'phase3_test', `${m}.glb`)
      if (fs.existsSync(p)) totalGlbBytes += fs.statSync(p).size
    }

    const gpuStr = sample.gl.gpuRenderer
    const isSoftware = /swiftshader|llvmpipe|softpipe/i.test(gpuStr)

    const entry = {
      step: opts.step,
      modules: ['workstation', ...modList],
      quality: opts.quality,
      gpuRenderer: gpuStr,
      isHardwareGpu: !isSoftware,
      wallLoadMs,
      totalCompressedGlbMB: Number((totalGlbBytes / (1024 * 1024)).toFixed(2)),
      fps: sample.frames.fps,
      avgMs: sample.frames.avgMs,
      p50Ms: sample.frames.p50Ms,
      p95Ms: sample.frames.p95Ms,
      p99Ms: sample.frames.p99Ms,
      triangles: sample.gl.triangles,
      drawCalls: sample.gl.drawCalls,
      geometries: sample.gl.geometries,
      textures: sample.gl.textures,
      estTexMB: sample.gl.estTexMB,
      consoleErrors: consoleErrors.length,
      pageErrors: pageErrors.length,
      timestamp: new Date().toISOString(),
    }

    const store = fs.existsSync(opts.outJson) ? JSON.parse(fs.readFileSync(opts.outJson, 'utf8')) : {}
    store[opts.step] = entry
    fs.mkdirSync(path.dirname(opts.outJson), { recursive: true })
    fs.writeFileSync(opts.outJson, JSON.stringify(store, null, 2))

    console.log(
      `[P3 Bench ${opts.step}] GPU="${gpuStr}" | ${entry.fps} FPS (p50=${entry.p50Ms} p95=${entry.p95Ms} p99=${entry.p99Ms}ms) | tris=${entry.triangles} calls=${entry.drawCalls} tex=${entry.textures} (${entry.estTexMB}MB VRAM) | GLB=${entry.totalCompressedGlbMB}MB | err=${entry.consoleErrors}/${entry.pageErrors}`
    )
  } finally {
    await browser.close()
    server.close()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
