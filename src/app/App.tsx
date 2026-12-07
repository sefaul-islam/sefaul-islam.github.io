import { Component, useEffect, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { Canvas } from '@react-three/fiber'
import { useLabStore } from '../stores/useLabStore'
import { LAB_CAMERAS, QUALITY_CONFIGS, getQueryFlag } from '../experience/assets/AssetManifest'
import { LightingSystem } from '../experience/lighting/LightingSystem'
import { LabExperience } from '../experience/scene/LabExperience'
import { CameraController } from '../experience/camera/CameraController'
import { MobileScreenSheet, ScreenSurfaceHost } from '../experience/screens/ScreenSurfaceHost'
import { PerformanceMonitor } from '../experience/performance/PerformanceMonitor'
import { FloatingNav } from '../features/navigation/FloatingNav'
import { EntranceOverlay } from '../features/onboarding/EntranceOverlay'
import { SettingsPopover } from '../features/settings/SettingsPopover'
import { AccessiblePortfolio } from '../features/portfolio/AccessiblePortfolio'
import { ContextHint } from '../components/ui/ContextHint'
import { ErrorBanner } from '../components/ui/ErrorBanner'

function detectWebGL2Support(): boolean {
  if (typeof window === 'undefined') return true
  if (getQueryFlag('forceFallback') === '1') return false
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
    return Boolean(gl)
  } catch {
    return false
  }
}

class CanvasErrorBoundary extends Component<
  { children: ReactNode; onFailure: (msg: string) => void },
  { hasError: boolean }
> {
  constructor(props: { children: ReactNode; onFailure: (msg: string) => void }) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error: Error) {
    this.props.onFailure(error.message)
  }

  render() {
    if (this.state.hasError) return null
    return this.props.children
  }
}

export function App() {
  const quality = useLabStore((s) => s.quality)
  const accessibleMode = useLabStore((s) => s.accessibleMode)
  const webglUnavailable = useLabStore((s) => s.webglUnavailable)
  const setWebglUnavailable = useLabStore((s) => s.setWebglUnavailable)
  const syncRouteFromLocation = useLabStore((s) => s.syncRouteFromLocation)
  const qCfg = QUALITY_CONFIGS[quality]
  const contextCleanupRef = useRef<(() => void) | null>(null)

  /**
   * Zero-WebGL Lightweight Entry Guarantee (Section 8):
   * - If a visitor arrives directly at a lightweight route (`#/lite`, `#/projects`,
   *   `#/resume`, `?mode=lite`, `?mode=accessible`), `<Canvas>` is NOT mounted, so
   *   zero WebGL context is created and zero 3D GLBs/HDRI/KTX2 assets are downloaded.
   * - Once mounted (entering 3D), `<Canvas>` stays mounted permanently across toggles
   *   so returning to the 3D laboratory never rebuilds the GPU context.
   */
  const [canvasMounted, setCanvasMounted] = useState(() => !accessibleMode)

  useEffect(() => {
    if (!accessibleMode && !webglUnavailable) {
      setCanvasMounted(true)
    }
  }, [accessibleMode, webglUnavailable])

  // Check WebGL availability only when 3D canvas is needed (never touches WebGL in direct Lightweight Mode)
  useEffect(() => {
    if (!canvasMounted) return
    if (!detectWebGL2Support()) {
      setWebglUnavailable(true, 'WebGL2 hardware acceleration is unavailable in this environment.')
    }
  }, [canvasMounted, setWebglUnavailable])

  // Sync browser Back/Forward & hash deep links (`#/`, `#/projects`, `#/resume`, `#/contact`, `#/lite`)
  useEffect(() => {
    const onRouteChange = () => syncRouteFromLocation()
    window.addEventListener('hashchange', onRouteChange)
    window.addEventListener('popstate', onRouteChange)
    return () => {
      window.removeEventListener('hashchange', onRouteChange)
      window.removeEventListener('popstate', onRouteChange)
      contextCleanupRef.current?.()
      contextCleanupRef.current = null
    }
  }, [syncRouteFromLocation])

  const initCam = LAB_CAMERAS[useLabStore.getState().cameraView] ?? LAB_CAMERAS.overview

  return (
    <div className="app-shell">
      {/* Single persistent 3D WebGL Canvas — deferred when entering Lightweight Mode directly */}
      {canvasMounted && !webglUnavailable && (
        <div
          className={`canvas-stage ${accessibleMode ? 'canvas-stage-hidden' : ''}`}
          aria-hidden={accessibleMode}
        >
          <CanvasErrorBoundary onFailure={(msg) => setWebglUnavailable(true, msg)}>
            <Canvas
              frameloop="demand"
              shadows="percentage"
              dpr={qCfg.dpr}
              camera={{
                position: initCam.position,
                fov: initCam.fov,
                near: 0.04,
                far: 95,
              }}
              gl={{
                antialias: true,
                powerPreference: 'high-performance',
                toneMapping: THREE.AgXToneMapping,
                toneMappingExposure: 1.0,
                outputColorSpace: THREE.SRGBColorSpace,
              }}
              onCreated={({ gl }) => {
                contextCleanupRef.current?.()
                const onLost = (ev: Event) => {
                  ev.preventDefault()
                  setWebglUnavailable(true, 'WebGL graphics context was lost. Switched to Lightweight Portfolio Mode.')
                }
                gl.domElement.addEventListener('webglcontextlost', onLost, false)
                contextCleanupRef.current = () => {
                  gl.domElement.removeEventListener('webglcontextlost', onLost, false)
                }
              }}
            >
              <LightingSystem />
              <LabExperience />
              <CameraController />
              <ScreenSurfaceHost />
              <PerformanceMonitor />
            </Canvas>
          </CanvasErrorBoundary>
        </div>
      )}

      {/* Production UI Layer (Floating Navigation, Terminal Boot, Settings, Contextual Hints) */}
      {!accessibleMode && !webglUnavailable && (
        <>
          <FloatingNav />
          <EntranceOverlay />
          <SettingsPopover />
          <ContextHint />
          <MobileScreenSheet />
          <ErrorBanner />
        </>
      )}

      {/* Lightweight Zero-WebGL Accessible Portfolio Mode (Reuses Existing SefaOS Components) */}
      {(accessibleMode || webglUnavailable) && <AccessiblePortfolio />}
    </div>
  )
}

export default App
