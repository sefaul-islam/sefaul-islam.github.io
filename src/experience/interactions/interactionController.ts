import * as THREE from 'three'
import type { ExperiencePhase, ScreenId } from '../../stores/useLabStore'

/**
 * Centralized Interaction Ownership & Room Collision Controller
 * =============================================================
 * Coordinates input ownership across:
 *  - Experience lifecycle gating (terminal boot -> entrance -> room exploration <-> device interaction)
 *  - Free 360-degree interior room exploration
 *  - Direct click/tap device switching (MacBook <-> Studio Display) — ZERO hover-based switching
 *  - Active SefaOS pointer/scroll/keyboard/drag isolation
 *  - Modal/overlay layers & unified Escape priority unwinding
 *  - Interior room boundary + furniture AABB collision clamping
 *
 * Performance guarantee: high-frequency pointer/drag/scroll flags live in
 * imperative module state (ZERO React re-renders per pointermove or wheel event).
 */

export type InteractionMode = 'explore' | 'deviceFocus' | 'deviceInteract' | 'transition' | 'modal'

export interface InteractionConfig {
  /** Drag movement threshold in px distinguishing a camera drag from a 3D object click */
  dragThresholdPx: number
}

export const INTERACTION_CONFIG: InteractionConfig = {
  dragThresholdPx: 5,
}

/**
 * Verified Phase 3–4 room interior envelope in Three.js Y-up coordinates
 * ((x, y, z)_three = (x, z, -y)_blender) with comfortable wall/floor/ceiling clearance:
 * Raw shell: X in [-2.55, +3.05], Y in [0.00, 2.95], Z in [-0.76, +3.84]
 */
export const ROOM_INTERIOR_BOUNDS = {
  minX: -2.14,
  maxX: 2.58,
  minY: 0.56,
  maxY: 2.48,
  minZ: -0.32,
  maxZ: 3.52,
} as const

interface ObstacleBox {
  name: string
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
}

/**
 * Simplified physical obstacle AABBs (with camera-radius padding) so free room
 * exploration never clips into the desk, Apple monitors, Embody chair, Monstera
 * plant, server rack, bookshelf, or research desk.
 */
const FURNITURE_OBSTACLES: ObstacleBox[] = [
  // Standing desk + Studio Display + MacBook + monitor arm
  { name: 'workstation_desk', minX: -0.96, maxX: 0.96, minY: 0.0, maxY: 1.56, minZ: -0.58, maxZ: 0.54 },
  // Herman Miller Embody chair
  { name: 'embody_chair', minX: -0.5, maxX: 0.34, minY: 0.0, maxY: 1.16, minZ: 0.54, maxZ: 1.32 },
  // Floor-standing Monstera plant
  { name: 'monstera_plant', minX: -1.68, maxX: -0.76, minY: 0.0, maxY: 1.2, minZ: -0.52, maxZ: 0.4 },
  // 15U Homelab server rack (NE corner)
  { name: 'server_rack', minX: 1.62, maxX: 2.54, minY: 0.0, maxY: 1.12, minZ: -0.64, maxZ: 0.24 },
  // East floating bookshelf
  { name: 'bookshelf', minX: 2.54, maxX: 3.05, minY: 0.35, maxY: 2.38, minZ: 0.14, maxZ: 1.78 },
  // South-East research writing desk
  { name: 'research_desk', minX: 2.34, maxX: 3.05, minY: 0.0, maxY: 1.28, minZ: 1.94, maxZ: 3.32 },
]

/**
 * Clamp and smoothly push a free-exploration camera position out of walls and
 * furniture AABBs using minimum-penetration axis resolution.
 */
export function clampCameraToRoom(pos: THREE.Vector3, out = pos): THREE.Vector3 {
  out.x = THREE.MathUtils.clamp(pos.x, ROOM_INTERIOR_BOUNDS.minX, ROOM_INTERIOR_BOUNDS.maxX)
  out.y = THREE.MathUtils.clamp(pos.y, ROOM_INTERIOR_BOUNDS.minY, ROOM_INTERIOR_BOUNDS.maxY)
  out.z = THREE.MathUtils.clamp(pos.z, ROOM_INTERIOR_BOUNDS.minZ, ROOM_INTERIOR_BOUNDS.maxZ)

  for (const box of FURNITURE_OBSTACLES) {
    if (
      out.x > box.minX &&
      out.x < box.maxX &&
      out.y > box.minY &&
      out.y < box.maxY &&
      out.z > box.minZ &&
      out.z < box.maxZ
    ) {
      const dxMin = out.x - box.minX
      const dxMax = box.maxX - out.x
      const dyMax = box.maxY - out.y
      const dzMin = out.z - box.minZ
      const dzMax = box.maxZ - out.z
      const best = Math.min(dxMin, dxMax, dyMax, dzMin, dzMax)

      if (best === dzMax) out.z = box.maxZ
      else if (best === dzMin) out.z = box.minZ
      else if (best === dxMin) out.x = box.minX
      else if (best === dxMax) out.x = box.maxX
      else out.y = box.maxY
    }
  }

  // Re-enforce outer room bounds after obstacle push-out
  out.x = THREE.MathUtils.clamp(out.x, ROOM_INTERIOR_BOUNDS.minX, ROOM_INTERIOR_BOUNDS.maxX)
  out.y = THREE.MathUtils.clamp(out.y, ROOM_INTERIOR_BOUNDS.minY, ROOM_INTERIOR_BOUNDS.maxY)
  out.z = THREE.MathUtils.clamp(out.z, ROOM_INTERIOR_BOUNDS.minZ, ROOM_INTERIOR_BOUNDS.maxZ)
  return out
}

/** Shortest signed angular delta between two angles in radians (prevents 360° spin glitches). */
export function shortestAngleDelta(fromRad: number, toRad: number): number {
  let d = (toRad - fromRad + Math.PI) % (Math.PI * 2)
  if (d < 0) d += Math.PI * 2
  return d - Math.PI
}

/** Check if a DOM event target resides inside a live SefaOS surface. */
export function isInsideSefaOS(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(target.closest('[data-sefaos-surface="true"]'))
}

/** Check if a DOM event target resides inside any floating UI overlay, modal, terminal boot, or accessible mode. */
export function isInsideUiOverlay(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(
    target.closest(
      '[data-ui-overlay="true"], .nav-shell, .popover-panel, .story-card, .context-pill, .terminal-boot-overlay, .intro-skip-bar, .mobile-sefaos-backdrop, .a11y-shell, .error-banner, .diag-panel',
    ),
  )
}

/** True when the user is actively typing inside an input/textarea/contentEditable field. */
export function isTypingInDevice(): boolean {
  if (typeof document === 'undefined') return false
  const el = document.activeElement
  if (!(el instanceof HTMLElement)) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable
}

export interface StoreBridge {
  getSnapshot: () => {
    experiencePhase: ExperiencePhase
    cameraView: string
    activeDevice: ScreenId | null
    isTransitioning: boolean
    introPlaying: boolean
    accessibleMode: boolean
    helpOpen: boolean
    settingsOpen: boolean
    launcherOpen: boolean
    macbookOpen: boolean
    screenAwake: boolean
  }
  focusDevice: (device: ScreenId, source?: 'click' | 'keyboard') => void
  exitDeviceFocus: (opts?: { keepCameraPose?: boolean }) => void
  setCameraView: (view: string) => void
  setHelpOpen: (open: boolean) => void
  setSettingsOpen: (open: boolean) => void
  setLauncherOpen: (open: boolean) => void
  skipEntranceIntro: () => void
}

class InteractionController {
  private bridge: StoreBridge | null = null

  // Zero-re-render imperative flags
  public isDraggingWindow = false
  public isCameraDragging = false
  public lastDragDistancePx = 0
  public lastDragEndTs = 0
  public lastDeviceScrollTs = 0
  /** Keep camera in-place when exiting device focus via empty-room drag */
  public suppressNextPresetTransition = false

  // Live camera telemetry hook (set by CameraController, read by PerformanceMonitor / Playwright)
  public getCameraPose: () => {
    position: [number, number, number]
    yawRad: number
    yawDeg: number
    pitchRad: number
    pitchDeg: number
    fov: number
  } = () => ({
    position: [0, 0, 0],
    yawRad: 0,
    yawDeg: 0,
    pitchRad: 0,
    pitchDeg: 0,
    fov: 46,
  })

  // Live coffee steam culling state hook (set by CoffeeSteamShader, read by PerformanceMonitor / Playwright)
  public getSteamState: () => {
    enabled: boolean
    visible: boolean
    inFrustum: boolean
    distanceM: number
  } = () => ({
    enabled: false,
    visible: false,
    inFrustum: false,
    distanceM: 0,
  })

  public bindStore(bridge: StoreBridge) {
    this.bridge = bridge
  }

  public setDraggingWindow(dragging: boolean) {
    this.isDraggingWindow = dragging
  }

  public markDeviceScroll() {
    this.lastDeviceScrollTs = performance.now()
  }

  public markCameraDragEnd(distancePx: number) {
    this.isCameraDragging = false
    this.lastDragDistancePx = distancePx
    if (distancePx > INTERACTION_CONFIG.dragThresholdPx) {
      this.lastDragEndTs = performance.now()
    }
  }

  /** Suppresses accidental 3D hitbox click immediately after a drag-rotate gesture. */
  public wasRecentCameraDrag(): boolean {
    return performance.now() - this.lastDragEndTs < 180
  }

  /** Strict input ownership check: can the room camera handle pointer/wheel events on `target`? */
  public canCameraOwnInput(target: EventTarget | null): boolean {
    if (this.isDraggingWindow) return false
    if (isInsideSefaOS(target) || isInsideUiOverlay(target)) return false
    const st = this.bridge?.getSnapshot()
    if (!st) return true
    if (
      st.experiencePhase !== 'ROOM_EXPLORATION' &&
      st.experiencePhase !== 'DEVICE_INTERACTION'
    ) {
      return false
    }
    if (st.accessibleMode || st.introPlaying || st.helpOpen || st.settingsOpen || st.launcherOpen) {
      return false
    }
    return true
  }

  /**
   * Direct click / tap / keyboard device activation (Part 8).
   * Hover NEVER triggers this — explicit pointer click/tap or keyboard shortcut only.
   */
  public activateDeviceImmediate(device: ScreenId, source: 'click' | 'keyboard' = 'click') {
    const st = this.bridge?.getSnapshot()
    if (!st || !st.screenAwake) return
    if (st.experiencePhase !== 'ROOM_EXPLORATION' && st.experiencePhase !== 'DEVICE_INTERACTION') return
    if (device === 'macbook' && !st.macbookOpen) return
    this.bridge?.focusDevice(device, source)
  }

  /**
   * Single unified Escape-key layer stack:
   * 1. Skip playing doorway entrance transition
   * 2. Close SefaOS Application Launcher modal
   * 3. Blur active text input inside SefaOS (second Esc exits device focus)
   * 4. Close Help / Settings popover
   * 5. Exit focused device / close-up back to room exploration
   */
  public handleGlobalEscape(): boolean {
    const bridge = this.bridge
    if (!bridge) return false
    const st = bridge.getSnapshot()
    if (st.accessibleMode) return false

    if (st.experiencePhase === 'ENTRANCE_TRANSITION' || st.introPlaying) {
      bridge.skipEntranceIntro()
      return true
    }
    if (
      st.experiencePhase === 'INITIALIZING' ||
      st.experiencePhase === 'TERMINAL_BOOT' ||
      st.experiencePhase === 'READY_TO_ENTER'
    ) {
      return false
    }
    if (st.launcherOpen) {
      bridge.setLauncherOpen(false)
      return true
    }
    if (isTypingInDevice()) {
      ;(document.activeElement as HTMLElement | null)?.blur()
      return true
    }
    if (st.helpOpen) {
      bridge.setHelpOpen(false)
      return true
    }
    if (st.settingsOpen) {
      bridge.setSettingsOpen(false)
      return true
    }
    if (st.activeDevice !== null || st.cameraView === 'macbook' || st.cameraView === 'studioDisplay') {
      bridge.exitDeviceFocus({ keepCameraPose: false })
      return true
    }
    if (st.cameraView !== 'overview') {
      bridge.setCameraView('overview')
      return true
    }
    return false
  }
}

export const interactionController = new InteractionController()
