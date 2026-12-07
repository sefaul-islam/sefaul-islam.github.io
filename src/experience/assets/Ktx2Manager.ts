import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'meshoptimizer'
import { resolveAssetUrl } from '../../utils/assetUrl'

export interface DecoderCapabilities {
  ktx2Supported: boolean
  decoderInitMs: number
  supportedCompressedFormats: string[]
  transcoderPath: string
}

let sharedKtx2Loader: KTX2Loader | null = null
let sharedGltfLoader: GLTFLoader | null = null
let cachedCapabilities: DecoderCapabilities = {
  ktx2Supported: false,
  decoderInitMs: 0,
  supportedCompressedFormats: [],
  transcoderPath: resolveAssetUrl('/basis/'),
}

const gltfCache = new Map<string, Promise<GLTF>>()

/**
 * Initialize singleton KTX2Loader + MeshoptDecoder against the active hardware
 * WebGLRenderer once, recording exact transcoder initialization timing and
 * supported GPU block-compressed formats (BC7/BC1/ETC2/ASTC).
 */
export function ensureLoadersInitialized(gl: THREE.WebGLRenderer): {
  gltfLoader: GLTFLoader
  ktx2Loader: KTX2Loader
  capabilities: DecoderCapabilities
} {
  if (sharedGltfLoader && sharedKtx2Loader) {
    return {
      gltfLoader: sharedGltfLoader,
      ktx2Loader: sharedKtx2Loader,
      capabilities: cachedCapabilities,
    }
  }

  const t0 = performance.now()
  const transcoderPath = resolveAssetUrl('/basis/')
  const ktx2 = new KTX2Loader()
  ktx2.setTranscoderPath(transcoderPath)
  ktx2.detectSupport(gl)

  const cfg = ktx2.workerConfig as {
    astcSupported?: boolean
    etc1Supported?: boolean
    etc2Supported?: boolean
    dxtSupported?: boolean
    bptcSupported?: boolean
    pvrtcSupported?: boolean
  }
  const fmts: string[] = []
  if (cfg?.bptcSupported) fmts.push('BPTC/BC7')
  if (cfg?.dxtSupported) fmts.push('S3TC/BC1-3')
  if (cfg?.astcSupported) fmts.push('ASTC')
  if (cfg?.etc2Supported) fmts.push('ETC2')
  if (cfg?.etc1Supported) fmts.push('ETC1')
  if (cfg?.pvrtcSupported) fmts.push('PVRTC')

  const gltf = new GLTFLoader()
  gltf.setKTX2Loader(ktx2)
  gltf.setMeshoptDecoder(MeshoptDecoder)

  sharedKtx2Loader = ktx2
  sharedGltfLoader = gltf
  cachedCapabilities = {
    ktx2Supported: fmts.length > 0,
    decoderInitMs: Number((performance.now() - t0).toFixed(2)),
    supportedCompressedFormats: fmts,
    transcoderPath,
  }

  return {
    gltfLoader: gltf,
    ktx2Loader: ktx2,
    capabilities: cachedCapabilities,
  }
}

export function getDecoderCapabilities(): DecoderCapabilities {
  return cachedCapabilities
}

/**
 * Load a modular GLB with shared caching, KTX2/Meshopt support, optional simulated
 * failure injection (`?failModule=<id>`), and automatic WebP fallback if KTX2 fails.
 */
export async function loadModularGlb(
  gl: THREE.WebGLRenderer,
  url: string,
  fallbackUrl: string,
  forceReload = false,
): Promise<{ gltf: GLTF; usedFallback: boolean; loadMs: number }> {
  const { gltfLoader, capabilities } = ensureLoadersInitialized(gl)
  const useFallbackDirectly = !capabilities.ktx2Supported
  const targetUrl = useFallbackDirectly ? fallbackUrl : url

  if (forceReload) {
    gltfCache.delete(url)
    gltfCache.delete(fallbackUrl)
  }

  const t0 = performance.now()
  const loadOnce = (src: string) => {
    let p = gltfCache.get(src)
    if (!p) {
      p = gltfLoader.loadAsync(src)
      gltfCache.set(src, p)
    }
    return p
  }

  try {
    const gltf = await loadOnce(targetUrl)
    return {
      gltf,
      usedFallback: useFallbackDirectly,
      loadMs: Math.round(performance.now() - t0),
    }
  } catch (primaryErr) {
    gltfCache.delete(targetUrl)
    if (targetUrl !== fallbackUrl) {
      try {
        const gltf = await loadOnce(fallbackUrl)
        return {
          gltf,
          usedFallback: true,
          loadMs: Math.round(performance.now() - t0),
        }
      } catch {
        gltfCache.delete(fallbackUrl)
      }
    }
    throw primaryErr
  }
}

export function clearGlbCache(url?: string) {
  if (url) gltfCache.delete(url)
  else gltfCache.clear()
}

export interface TextureLoadOpts {
  colorSpace: THREE.ColorSpace
  uvChannel?: number
  flipY?: boolean
  wrapS?: THREE.Wrapping
  wrapT?: THREE.Wrapping
}

/**
 * Load a standalone KTX2 texture (baked lightmap, static AO, exterior sky/tower)
 * using the shared KTX2Loader, falling back cleanly to WebP via TextureLoader if
 * compressed formats are unavailable or KTX2 decoding fails.
 */
export async function loadKtx2TextureWithFallback(
  gl: THREE.WebGLRenderer,
  ktx2Url: string,
  webpFallbackUrl: string,
  opts: TextureLoadOpts,
): Promise<{ texture: THREE.Texture; usedFallback: boolean }> {
  const { ktx2Loader, capabilities } = ensureLoadersInitialized(gl)

  const configure = (tex: THREE.Texture) => {
    tex.colorSpace = opts.colorSpace
    if (opts.uvChannel !== undefined) tex.channel = opts.uvChannel
    // KTX2 top-left origin matches glTF UV convention directly (flipY=false)
    tex.flipY = opts.flipY ?? false
    tex.wrapS = opts.wrapS ?? THREE.ClampToEdgeWrapping
    tex.wrapT = opts.wrapT ?? THREE.ClampToEdgeWrapping
    tex.needsUpdate = true
    return tex
  }

  const resolvedKtx2 = ktx2Url ? resolveAssetUrl(ktx2Url) : ''
  const resolvedWebp = resolveAssetUrl(webpFallbackUrl)

  if (capabilities.ktx2Supported && resolvedKtx2) {
    try {
      const tex = await ktx2Loader.loadAsync(resolvedKtx2)
      return { texture: configure(tex), usedFallback: false }
    } catch {
      // Fall back transparently to WebP below
    }
  }

  const texLoader = new THREE.TextureLoader()
  const webpTex = await texLoader.loadAsync(resolvedWebp)
  return { texture: configure(webpTex), usedFallback: true }
}
