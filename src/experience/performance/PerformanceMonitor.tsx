import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { useLabStore, type ExperiencePhase, type ProjectId, type SefaAppId } from '../../stores/useLabStore'
import { estimateSingleTextureBytes, type DedupStats } from '../assets/MaterialRegistry'
import { getDecoderCapabilities } from '../assets/Ktx2Manager'
import { interactionController } from '../interactions/interactionController'
import { studioAudio, type AudioStatusSnapshot } from '../../features/audio/studioAudio'
import type {
  CameraView,
  LightingMode,
  LightingPresetId,
  QualityPreset,
  ServerLedState,
} from '../assets/AssetManifest'

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))
  return sorted[idx]
}

/**
 * Estimates active GPU texture memory directly from Three.js texture resources:
 * - For KTX2 `CompressedTexture`: sums exact block-compressed `mipmaps[].data.byteLength` (BC7/BC1/ASTC/ETC2)
 * - For uncompressed textures (WebP fallback, CanvasTexture): computes `w * h * 4 * 1.3333` RGBA8+mip bytes
 */
function estimateSceneTextureMemory(scene: THREE.Scene): { estTexMB: number; equivRgba8MB: number } {
  const seen = new Set<string>()
  let compressedBytes = 0
  let equivRgba8Bytes = 0

  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue
      const maps = [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap, mat.lightMap, mat.emissiveMap]
      for (const tex of maps) {
        if (!tex) continue
        const srcKey = tex.source?.uuid ?? tex.uuid
        if (seen.has(srcKey)) continue
        seen.add(srcKey)

        compressedBytes += estimateSingleTextureBytes(tex)

        const comp = tex as THREE.CompressedTexture
        const img = tex.image as { width?: number; height?: number } | undefined
        const w = comp.mipmaps?.[0]?.width ?? img?.width ?? 0
        const h = comp.mipmaps?.[0]?.height ?? img?.height ?? 0
        if (w > 0 && h > 0) {
          equivRgba8Bytes += Math.round(w * h * 4 * 1.3333)
        }
      }
    }
  })

  return {
    estTexMB: Number((compressedBytes / (1024 * 1024)).toFixed(2)),
    equivRgba8MB: Number((equivRgba8Bytes / (1024 * 1024)).toFixed(2)),
  }
}

declare global {
  interface Window {
    __OBSIDIAN_BENCH__?: {
      getState: () => ReturnType<typeof useLabStore.getState>
      getExperiencePhase: () => ExperiencePhase
      confirmEnterLaboratory: () => void
      setView: (v: CameraView) => void
      setQuality: (q: QualityPreset) => void
      setAutoQuality: (enabled: boolean) => void
      setLightingMode: (m: LightingMode) => void
      setLightingPreset: (p: LightingPresetId) => void
      setRenderMode: (r: 'demand' | 'continuous') => void
      setDoorOpen: (open: boolean) => void
      setMacbookOpen: (open: boolean) => void
      setScreenAwake: (awake: boolean) => void
      setRackDoorOpen: (open: boolean) => void
      setServerLedState: (s: ServerLedState) => void
      setFansRunning: (running: boolean) => void
      setActiveBook: (idx: number | null) => void
      setActiveAchievement: (idx: number | null) => void
      setPhotoSlideIndex: (idx: number) => void
      setChairSwivelTarget: (deg: number) => void
      setSteamEnabled: (enabled: boolean) => void
      getSteamState: typeof interactionController.getSteamState
      setReducedMotion: (flag: boolean) => void
      setAccessibleMode: (flag: boolean) => void
      openApp: (app: SefaAppId, opts?: { screen?: 'macbook' | 'studioDisplay'; focusCamera?: boolean; projectId?: ProjectId }) => void
      closeApp: (app: SefaAppId) => void
      minimizeApp: (app: SefaAppId) => void
      restoreApp: (app: SefaAppId, screen?: 'macbook' | 'studioDisplay') => void
      toggleMaximizeApp: (app: SefaAppId) => void
      moveWindow: (app: SefaAppId, x: number, y: number) => void
      selectProject: (id: ProjectId, openOnStudio?: boolean) => void
      runTerminalCommand: (cmd: string) => void
      setAudioMuted: (muted: boolean) => void
      setAudioEnabled: (enabled: boolean) => void
      setAudioVolume: (vol: number) => void
      getAudioStatus: () => AudioStatusSnapshot
      simulateAudioError: (badUrl?: string) => void
      playIntro: () => void
      skipIntro: () => void
      resetAll: () => void
      retryFailedAssets: () => void
      getDedupStats: () => DedupStats
      getDecoderCapabilities: typeof getDecoderCapabilities
      getCameraPose: typeof interactionController.getCameraPose
      focusDevice: (device: 'macbook' | 'studioDisplay', source?: 'click' | 'keyboard') => void
      exitDeviceFocus: (opts?: { keepCameraPose?: boolean }) => void
      resetFrameSamples: () => void
      getFrameSamples: () => { count: number; avgMs: number; fps: number; p50Ms: number; p95Ms: number; p99Ms: number }
      getRenderedFrames: () => number
      getGlStats: () => {
        triangles: number
        drawCalls: number
        geometries: number
        textures: number
        estTexMB: number
        equivRgba8MB: number
        renderedFrames: number
        gpuRenderer: string
        pixelRatio: number
        canvasWidth: number
        canvasHeight: number
      }
    }
  }
}

export function PerformanceMonitor() {
  const { gl, scene, invalidate } = useThree()
  const updatePerf = useLabStore((s) => s.updatePerf)

  const frameTimesRef = useRef<number[]>([])
  const lastFrameTsRef = useRef<number>(0)
  const lastPublishTsRef = useRef<number>(0)
  const totalRenderedFramesRef = useRef<number>(0)

  const slowStreakRef = useRef(0)
  const fastStreakRef = useRef(0)
  const lastAdaptTsRef = useRef(0)

  useEffect(() => {
    const ctx = gl.getContext()
    let rendererStr = 'Unknown WebGL GPU'
    try {
      const dbg = ctx.getExtension('WEBGL_debug_renderer_info')
      rendererStr = dbg
        ? String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
        : String(ctx.getParameter(ctx.RENDERER))
    } catch {
      rendererStr = 'WebGL Renderer Unavailable'
    }
    updatePerf({ gpuRenderer: rendererStr })

    // Step down to Low quality (disables heavy real-time shadow passes while retaining Cycles KTX2 lightmaps)
    // automatically when running on CPU software WebGL rasterizers so transitions stay responsive.
    const isSoftwareRenderer = /(swiftshader|llvmpipe|software|basic render driver|mesa offscreen)/i.test(rendererStr)
    const st = useLabStore.getState()
    if (isSoftwareRenderer && st.autoQuality && st.quality !== 'low') {
      st.setQuality('low', false)
    }
  }, [gl, updatePerf])

  useEffect(() => {
    window.__OBSIDIAN_BENCH__ = {
      getState: () => useLabStore.getState(),
      getExperiencePhase: () => useLabStore.getState().experiencePhase,
      confirmEnterLaboratory: () => useLabStore.getState().confirmEnterLaboratory(),
      setView: (v) => useLabStore.getState().setCameraView(v),
      setQuality: (q) => useLabStore.getState().setQuality(q, true),
      setAutoQuality: (enabled) => useLabStore.getState().setAutoQuality(enabled),
      setLightingMode: (m) => useLabStore.getState().setLightingMode(m),
      setLightingPreset: (p) => useLabStore.getState().setLightingPreset(p),
      setRenderMode: (r) => {
        useLabStore.getState().setRenderMode(r)
        invalidate()
        if (r === 'continuous') requestAnimationFrame(() => invalidate())
      },
      setDoorOpen: (open) => useLabStore.getState().setDoorOpen(open),
      setMacbookOpen: (open) => useLabStore.getState().setMacbookOpen(open),
      setScreenAwake: (awake) => useLabStore.getState().setScreenAwake(awake),
      setRackDoorOpen: (open) => useLabStore.getState().setRackDoorOpen(open),
      setServerLedState: (s) => useLabStore.getState().setServerLedState(s),
      setFansRunning: (running) => useLabStore.getState().setFansRunning(running),
      setActiveBook: (idx) => useLabStore.getState().setActiveBook(idx),
      setActiveAchievement: (idx) => useLabStore.getState().setActiveAchievement(idx),
      setPhotoSlideIndex: (idx) => useLabStore.getState().setPhotoSlideIndex(idx),
      setChairSwivelTarget: (deg) => useLabStore.getState().setChairSwivelTarget(deg),
      setSteamEnabled: (enabled) => useLabStore.getState().setSteamEnabled(enabled),
      getSteamState: () => interactionController.getSteamState(),
      setReducedMotion: (flag) => useLabStore.getState().setReducedMotion(flag),
      setAccessibleMode: (flag) => useLabStore.getState().setAccessibleMode(flag),
      openApp: (app, opts) => useLabStore.getState().openApp(app, opts),
      closeApp: (app) => useLabStore.getState().closeApp(app),
      minimizeApp: (app) => useLabStore.getState().minimizeApp(app),
      restoreApp: (app, screen) => useLabStore.getState().restoreApp(app, screen),
      toggleMaximizeApp: (app) => useLabStore.getState().toggleMaximizeApp(app),
      moveWindow: (app, x, y) => useLabStore.getState().moveWindow(app, x, y),
      selectProject: (id, openOnStudio) => useLabStore.getState().selectProject(id, openOnStudio),
      runTerminalCommand: (cmd) => useLabStore.getState().runTerminalCommand(cmd),
      setAudioMuted: (muted) => useLabStore.getState().setAudioMuted(muted),
      setAudioEnabled: (enabled) => useLabStore.getState().setAudioEnabled(enabled),
      setAudioVolume: (vol) => useLabStore.getState().setAudioVolume(vol),
      getAudioStatus: () => studioAudio.getStatus(),
      simulateAudioError: (badUrl) => studioAudio.simulateAudioError(badUrl),
      playIntro: () => useLabStore.getState().playEntranceIntro(),
      skipIntro: () => useLabStore.getState().skipEntranceIntro(),
      resetAll: () => useLabStore.getState().resetAllInteractions(),
      retryFailedAssets: () => useLabStore.getState().retryFailedAssets(),
      getDedupStats: () => useLabStore.getState().dedupStats,
      getDecoderCapabilities,
      getCameraPose: () => interactionController.getCameraPose(),
      focusDevice: (device, source) => useLabStore.getState().focusDevice(device, source),
      exitDeviceFocus: (opts) => useLabStore.getState().exitDeviceFocus(opts),
      resetFrameSamples: () => {
        frameTimesRef.current = []
        lastFrameTsRef.current = 0
      },
      getFrameSamples: () => {
        const arr = frameTimesRef.current
        if (arr.length === 0) return { count: 0, avgMs: 0, fps: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0 }
        const sorted = [...arr].sort((a, b) => a - b)
        const avgMs = arr.reduce((a, b) => a + b, 0) / arr.length
        return {
          count: arr.length,
          avgMs: Number(avgMs.toFixed(2)),
          fps: avgMs > 0 ? Number((1000 / avgMs).toFixed(1)) : 0,
          p50Ms: Number(percentile(sorted, 50).toFixed(2)),
          p95Ms: Number(percentile(sorted, 95).toFixed(2)),
          p99Ms: Number(percentile(sorted, 99).toFixed(2)),
        }
      },
      getRenderedFrames: () => totalRenderedFramesRef.current,
      getGlStats: () => {
        const mem = estimateSceneTextureMemory(scene)
        return {
          triangles: gl.info.render.triangles,
          drawCalls: gl.info.render.calls,
          geometries: gl.info.memory.geometries,
          textures: gl.info.memory.textures,
          estTexMB: mem.estTexMB,
          equivRgba8MB: mem.equivRgba8MB,
          renderedFrames: totalRenderedFramesRef.current,
          gpuRenderer: useLabStore.getState().perf.gpuRenderer,
          pixelRatio: gl.getPixelRatio(),
          canvasWidth: gl.domElement.width,
          canvasHeight: gl.domElement.height,
        }
      },
    }
    return () => {
      delete window.__OBSIDIAN_BENCH__
    }
  }, [gl, scene, invalidate])

  useFrame(() => {
    const now = performance.now()
    totalRenderedFramesRef.current += 1

    const liveState = useLabStore.getState()
    if (lastFrameTsRef.current > 0) {
      const dt = now - lastFrameTsRef.current
      if (dt > 0.5 && dt < 200) {
        frameTimesRef.current.push(dt)
        if (frameTimesRef.current.length > 180) frameTimesRef.current.shift()

        if (liveState.autoQuality && liveState.allModulesLoaded && now - lastAdaptTsRef.current > 6000) {
          if (dt > 27.5) {
            slowStreakRef.current += 1
            fastStreakRef.current = 0
            if (slowStreakRef.current >= 24) {
              slowStreakRef.current = 0
              lastAdaptTsRef.current = now
              if (liveState.quality === 'high') liveState.setQuality('medium', false)
              else if (liveState.quality === 'medium') liveState.setQuality('low', false)
            }
          } else if (dt < 17.8) {
            fastStreakRef.current += 1
            slowStreakRef.current = Math.max(0, slowStreakRef.current - 1)
            if (fastStreakRef.current >= 90 && liveState.quality !== 'high') {
              fastStreakRef.current = 0
              lastAdaptTsRef.current = now
              if (liveState.quality === 'low') liveState.setQuality('medium', false)
            }
          }
        }
      }
    }
    lastFrameTsRef.current = now

    if (liveState.renderMode === 'continuous' || liveState.isTransitioning) {
      invalidate()
    }

    if (now - lastPublishTsRef.current > 250) {
      lastPublishTsRef.current = now
      const arr = frameTimesRef.current
      const sorted = [...arr].sort((a, b) => a - b)
      const avgMs = arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0
      const mem = estimateSceneTextureMemory(scene)
      updatePerf({
        fps: avgMs > 0 ? Number((1000 / avgMs).toFixed(1)) : 0,
        avgFrameMs: Number(avgMs.toFixed(2)),
        p50Ms: Number(percentile(sorted, 50).toFixed(2)),
        p95Ms: Number(percentile(sorted, 95).toFixed(2)),
        p99Ms: Number(percentile(sorted, 99).toFixed(2)),
        triangles: gl.info.render.triangles,
        drawCalls: gl.info.render.calls,
        geometries: gl.info.memory.geometries,
        textures: gl.info.memory.textures,
        estTexMB: mem.estTexMB,
        equivRgba8MB: mem.equivRgba8MB,
        renderedFrames: totalRenderedFramesRef.current,
      })
    }
  })

  return null
}
