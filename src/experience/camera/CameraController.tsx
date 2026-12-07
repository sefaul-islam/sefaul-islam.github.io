import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import gsap from 'gsap'
import { useFrame, useThree } from '@react-three/fiber'
import { useLabStore } from '../../stores/useLabStore'
import { LAB_CAMERAS, LAB_ENTRANCE_SEQ, type CameraView } from '../assets/AssetManifest'
import {
  INTERACTION_CONFIG,
  clampCameraToRoom,
  interactionController,
  shortestAngleDelta,
} from '../interactions/interactionController'

const PITCH_MIN_RAD = -1.08 // ~ -62° downward look limit
const PITCH_MAX_RAD = 0.96 // ~ +55° upward look limit
const DRAG_SENSITIVITY_MOUSE = 0.0034
const DRAG_SENSITIVITY_TOUCH = 0.0046
const WHEEL_YAW_SENSITIVITY = 0.0028
const WHEEL_DOLLY_SENSITIVITY = 0.0014

// Keep GSAP timelines wall-clock synchronized so slow/software WebGL renderers
// (where individual frames can exceed 500ms) never clamp ticks to 33ms and stall transitions.
gsap.ticker.lagSmoothing(0)

/**
 * Adapt vertical FOV smoothly on narrow / mobile portrait viewports so wide hero
 * subjects (workstation, gallery wall, bookshelf, focused displays) stay cleanly framed
 * without horizontal cropping.
 */
function responsiveFov(baseFov: number, aspect: number): number {
  if (aspect >= 1.25) return baseFov
  const boost = Math.min(22, (1.25 - aspect) * 26)
  return Number(Math.min(72, baseFov + boost).toFixed(1))
}

/**
 * Convert a camera position + look-at target (Three.js Y-up) into exact
 * continuous (yaw, pitch) angles matching `Euler(pitch, yaw, 0, 'YXZ')`.
 */
function poseFromLookAt(
  position: [number, number, number],
  target: [number, number, number],
): { yaw: number; pitch: number } {
  const dx = target[0] - position[0]
  const dy = target[1] - position[1]
  const dz = target[2] - position[2]
  const len = Math.hypot(dx, dy, dz) || 1
  const ny = THREE.MathUtils.clamp(dy / len, -0.999, 0.999)
  return {
    yaw: Math.atan2(-dx / len, -dz / len),
    pitch: THREE.MathUtils.clamp(Math.asin(ny), PITCH_MIN_RAD, PITCH_MAX_RAD),
  }
}

/**
 * Single Unified Interior 360° Room Navigation & Cinematic Doorway Entrance Controller
 * ====================================================================================
 *  - Holds camera at the closed walnut entrance door (`Camera_EntranceStart`) until the
 *    visitor explicitly confirms entry in the terminal boot screen (`confirmEnterLaboratory`).
 *  - Plays the choreographed doorway reveal: terminal fades -> closed door visible ->
 *    physical walnut door swings smoothly open (`EntranceDoor_Open`) -> camera glides
 *    through the doorway into the illuminated laboratory -> unlocks full 360° exploration.
 *  - Continuous unbounded 360° horizontal yaw (zero 0°/360° wrap seam) & clamped pitch.
 *  - Mouse drag, touch-drag, horizontal wheel/trackpad yaw, vertical room-clamped dolly.
 *  - Strict input ownership via `interactionController.canCameraOwnInput`.
 *  - Interior room boundary + 6 furniture obstacle AABB collision clamping.
 *  - Demand-rendered (`frameloop="demand"`): converges to 0 idle frames once settled.
 */
export function CameraController() {
  const { camera, gl, size, invalidate } = useThree()
  const timelineRef = useRef<gsap.core.Timeline | null>(null)
  const initializedRef = useRef(false)
  const prevViewRef = useRef<CameraView>(useLabStore.getState().cameraView)

  // Live continuous pose refs (mutated imperatively — ZERO React re-renders per frame)
  const curPosRef = useRef(new THREE.Vector3())
  const targetPosRef = useRef(new THREE.Vector3())
  const curYawRef = useRef(0)
  const targetYawRef = useRef(0)
  const curPitchRef = useRef(0)
  const targetPitchRef = useRef(0)
  const curFovRef = useRef(46)
  const targetFovRef = useRef(46)
  const dampingActiveRef = useRef(false)

  // Pointer drag state (mouse + single-finger touch)
  const dragRef = useRef<{
    active: boolean
    pointerId: number
    pointerType: string
    startX: number
    startY: number
    lastX: number
    lastY: number
    totalDist: number
    exitedDeviceOnDrag: boolean
  }>({
    active: false,
    pointerId: -1,
    pointerType: 'mouse',
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    totalDist: 0,
    exitedDeviceOnDrag: false,
  })

  const cameraView = useLabStore((s) => s.cameraView)
  const introRequestId = useLabStore((s) => s.introRequestId)
  const reducedMotion = useLabStore((s) => s.reducedMotion)
  const accessibleMode = useLabStore((s) => s.accessibleMode)

  const setCameraView = useLabStore((s) => s.setCameraView)
  const setIsTransitioning = useLabStore((s) => s.setIsTransitioning)
  const completeEntranceIntro = useLabStore((s) => s.completeEntranceIntro)

  const aspect = size.width / Math.max(1, size.height)
  const aspectRef = useRef(aspect)
  aspectRef.current = aspect

  const applyCameraImmediate = () => {
    const persp = camera as THREE.PerspectiveCamera
    persp.rotation.order = 'YXZ'
    persp.position.copy(curPosRef.current)
    persp.rotation.set(curPitchRef.current, curYawRef.current, 0, 'YXZ')
    if (Math.abs(persp.fov - curFovRef.current) > 1e-3) {
      persp.fov = curFovRef.current
      persp.updateProjectionMatrix()
    }
    persp.updateMatrixWorld()
  }

  // Expose live camera pose for verification & diagnostics
  useEffect(() => {
    interactionController.getCameraPose = () => ({
      position: [
        Number(curPosRef.current.x.toFixed(4)),
        Number(curPosRef.current.y.toFixed(4)),
        Number(curPosRef.current.z.toFixed(4)),
      ],
      yawRad: Number(curYawRef.current.toFixed(5)),
      yawDeg: Number(((curYawRef.current * 180) / Math.PI).toFixed(2)),
      pitchRad: Number(curPitchRef.current.toFixed(5)),
      pitchDeg: Number(((curPitchRef.current * 180) / Math.PI).toFixed(2)),
      fov: Number(curFovRef.current.toFixed(2)),
    })
  }, [])

  // Unified Keyboard Navigation & Single Escape Priority Stack
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (accessibleMode) return
      if (e.key === 'Escape') {
        if (interactionController.handleGlobalEscape()) {
          e.preventDefault()
        }
        return
      }

      const phase = useLabStore.getState().experiencePhase
      if (phase !== 'ROOM_EXPLORATION' && phase !== 'DEVICE_INTERACTION') return

      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return
      }

      if (e.key === '1') setCameraView('overview')
      else if (e.key === '2') interactionController.activateDeviceImmediate('macbook', 'keyboard')
      else if (e.key === '3') interactionController.activateDeviceImmediate('studioDisplay', 'keyboard')
      else if (e.key === '4') setCameraView('workstation')
      else if (e.key === '5') setCameraView('infrastructure')
      else if (e.key === '6') setCameraView('achievements')
      else if (e.key === '7') setCameraView('bookshelf')
      else if (e.key === '8') setCameraView('research')
      else if (e.key === '9') setCameraView('photoFrame')
      else if (e.key === '0') setCameraView('window')
      else if (e.key === 't' || e.key === 'T') {
        const cur = useLabStore.getState().lightingPreset
        useLabStore.getState().setLightingPreset(cur === 'twilight' ? 'daylight' : 'twilight')
      } else if (e.key === 'e' || e.key === 'E') {
        useLabStore.getState().setDoorOpen(!useLabStore.getState().doorOpen)
      } else if (e.key === 'm' || e.key === 'M') {
        const curMuted = useLabStore.getState().audioMuted
        useLabStore.getState().setAudioMuted(!curMuted)
      } else if (e.key === '?') {
        useLabStore.getState().setHelpOpen(!useLabStore.getState().helpOpen)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [accessibleMode, setCameraView])

  // Native Canvas Pointer Drag (360° Mouse & Touch Look-Around) + Wheel/Trackpad Room Navigation
  useEffect(() => {
    const dom = gl.domElement

    const cancelActiveGsapForUserControl = () => {
      if (timelineRef.current) {
        timelineRef.current.kill()
        timelineRef.current = null
        setIsTransitioning(false)
      }
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return
      if (!interactionController.canCameraOwnInput(e.target)) return

      dragRef.current = {
        active: true,
        pointerId: e.pointerId,
        pointerType: e.pointerType || 'mouse',
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        totalDist: 0,
        exitedDeviceOnDrag: false,
      }
      interactionController.isCameraDragging = false
    }

    const onPointerMove = (e: PointerEvent) => {
      const d = dragRef.current
      if (!d.active || e.pointerId !== d.pointerId) return
      if (interactionController.isDraggingWindow) {
        d.active = false
        interactionController.isCameraDragging = false
        return
      }

      const dx = e.clientX - d.lastX
      const dy = e.clientY - d.lastY
      d.lastX = e.clientX
      d.lastY = e.clientY
      d.totalDist += Math.hypot(dx, dy)

      if (d.totalDist < INTERACTION_CONFIG.dragThresholdPx) return

      if (!interactionController.isCameraDragging) {
        interactionController.isCameraDragging = true
        cancelActiveGsapForUserControl()
      }

      // Dragging empty room space while focused on a device releases focus smoothly in-place
      const st = useLabStore.getState()
      if (
        (st.activeDevice !== null || st.cameraView === 'macbook' || st.cameraView === 'studioDisplay') &&
        !d.exitedDeviceOnDrag
      ) {
        d.exitedDeviceOnDrag = true
        st.exitDeviceFocus({ keepCameraPose: true })
        clampCameraToRoom(targetPosRef.current)
      }

      const sens = d.pointerType === 'touch' ? DRAG_SENSITIVITY_TOUCH : DRAG_SENSITIVITY_MOUSE
      targetYawRef.current += dx * sens
      targetPitchRef.current = THREE.MathUtils.clamp(
        targetPitchRef.current + dy * sens,
        PITCH_MIN_RAD,
        PITCH_MAX_RAD,
      )
      dampingActiveRef.current = true
      invalidate()
    }

    const finishDrag = (e: PointerEvent) => {
      const d = dragRef.current
      if (!d.active || e.pointerId !== d.pointerId) return
      d.active = false
      interactionController.markCameraDragEnd(d.totalDist)
    }

    const onWheel = (e: WheelEvent) => {
      // Strictly never touch wheel events targeting SefaOS surfaces or floating UI overlays
      if (!interactionController.canCameraOwnInput(e.target)) return
      e.preventDefault()

      const st = useLabStore.getState()
      const hasHorizontal = Math.abs(e.deltaX) > 0.5
      const hasVertical = Math.abs(e.deltaY) > 0.5
      if (!hasHorizontal && !hasVertical) return

      // While focused on a device, only an explicit horizontal swipe exits into room rotation;
      // vertical wheel on side margins is ignored to avoid accidental camera drift.
      if (st.activeDevice !== null) {
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 8) {
          cancelActiveGsapForUserControl()
          st.exitDeviceFocus({ keepCameraPose: true })
          clampCameraToRoom(targetPosRef.current)
          targetYawRef.current -= e.deltaX * WHEEL_YAW_SENSITIVITY
          dampingActiveRef.current = true
          invalidate()
        }
        return
      }

      cancelActiveGsapForUserControl()

      // Horizontal mouse wheel / two-finger trackpad gesture -> continuous 360° room rotation
      if (hasHorizontal) {
        targetYawRef.current -= e.deltaX * WHEEL_YAW_SENSITIVITY
      }

      // Vertical wheel outside interactive screens -> smooth bounded forward/back room movement
      if (hasVertical) {
        const yaw = targetYawRef.current
        const fwdX = -Math.sin(yaw)
        const fwdZ = -Math.cos(yaw)
        const step = THREE.MathUtils.clamp(-e.deltaY * WHEEL_DOLLY_SENSITIVITY, -0.32, 0.32)
        targetPosRef.current.x += fwdX * step
        targetPosRef.current.z += fwdZ * step
        clampCameraToRoom(targetPosRef.current)
      }

      dampingActiveRef.current = true
      invalidate()
    }

    dom.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', finishDrag)
    window.addEventListener('pointercancel', finishDrag)
    dom.addEventListener('wheel', onWheel, { passive: false })

    return () => {
      dom.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', finishDrag)
      window.removeEventListener('pointercancel', finishDrag)
      dom.removeEventListener('wheel', onWheel)
    }
  }, [gl, invalidate, setIsTransitioning])

  // Part 2: Choreographed Doorway Reveal Sequence (triggered strictly on explicit entrance confirmation)
  useEffect(() => {
    if (introRequestId === 0) return

    if (timelineRef.current) {
      timelineRef.current.kill()
      timelineRef.current = null
    }
    dampingActiveRef.current = false

    const startSpec = LAB_CAMERAS[LAB_ENTRANCE_SEQ.startState as CameraView]
    const endSpec = LAB_CAMERAS[LAB_ENTRANCE_SEQ.endState as CameraView]
    if (!startSpec || !endSpec) return

    const startFovVal = responsiveFov(startSpec.fov, aspectRef.current)
    const endFovVal = responsiveFov(endSpec.fov, aspectRef.current)

    if (reducedMotion) {
      useLabStore.getState().setDoorOpen(true)
      const endPose = poseFromLookAt(endSpec.position, endSpec.target)
      curPosRef.current.set(...endSpec.position)
      targetPosRef.current.copy(curPosRef.current)
      curYawRef.current = targetYawRef.current = endPose.yaw
      curPitchRef.current = targetPitchRef.current = endPose.pitch
      curFovRef.current = targetFovRef.current = endFovVal
      applyCameraImmediate()
      setIsTransitioning(false)
      completeEntranceIntro()
      invalidate()
      return
    }

    setIsTransitioning(true)
    const wps = LAB_ENTRANCE_SEQ.waypointsThree as [number, number, number][]
    const curPos = { x: wps[0][0], y: wps[0][1], z: wps[0][2] }
    const curTgt = { x: startSpec.target[0], y: startSpec.target[1], z: startSpec.target[2] }
    const curFov = { fov: startFovVal }

    const applyFrame = () => {
      const pose = poseFromLookAt([curPos.x, curPos.y, curPos.z], [curTgt.x, curTgt.y, curTgt.z])
      curPosRef.current.set(curPos.x, curPos.y, curPos.z)
      targetPosRef.current.copy(curPosRef.current)
      curYawRef.current = targetYawRef.current = pose.yaw
      curPitchRef.current = targetPitchRef.current = pose.pitch
      curFovRef.current = targetFovRef.current = curFov.fov
      applyCameraImmediate()
      invalidate()
    }

    // Hold camera briefly at closed walnut door while terminal fades smoothly out
    applyFrame()

    const tl = gsap.timeline({
      onUpdate: applyFrame,
      onComplete: () => {
        setIsTransitioning(false)
        timelineRef.current = null
        completeEntranceIntro()
        invalidate()
      },
      onInterrupt: () => {
        setIsTransitioning(false)
      },
    })

    // 0.22s: Terminal fades out revealing closed door -> depress handle & swing walnut door wide open
    tl.call(
      () => {
        useLabStore.getState().setDoorOpen(true)
      },
      [],
      0.22,
    )
      // 0.85s -> 3.05s: Glide smoothly through the wide-open doorway into the illuminated laboratory
      .to(curPos, { x: wps[1][0], y: wps[1][1], z: wps[1][2], duration: 0.72, ease: 'power1.inOut' }, 0.85)
      .to(curPos, { x: wps[2][0], y: wps[2][1], z: wps[2][2], duration: 0.72, ease: 'sine.inOut' }, 1.57)
      .to(curPos, { x: wps[3][0], y: wps[3][1], z: wps[3][2], duration: 0.8, ease: 'power2.out' }, 2.29)
      .to(
        curTgt,
        { x: endSpec.target[0], y: endSpec.target[1], z: endSpec.target[2], duration: 2.1, ease: 'power2.inOut' },
        0.92,
      )
      .to(curFov, { fov: endFovVal, duration: 1.9, ease: 'power2.inOut' }, 1.0)

    timelineRef.current = tl
    return () => {
      tl.kill()
    }
  }, [introRequestId, reducedMotion, camera, invalidate, setIsTransitioning, completeEntranceIntro])

  // Smooth GSAP Preset Transitions (shortest-arc yaw interpolation + crisp dual-display tilt)
  useEffect(() => {
    const prevView = prevViewRef.current
    prevViewRef.current = cameraView

    if (useLabStore.getState().introPlaying) return
    if (interactionController.suppressNextPresetTransition) {
      interactionController.suppressNextPresetTransition = false
      return
    }

    const spec = LAB_CAMERAS[cameraView] ?? LAB_CAMERAS.overview
    if (!spec) return

    const destFov = responsiveFov(spec.fov, aspectRef.current)
    const destPose = poseFromLookAt(spec.position, spec.target)

    if (!initializedRef.current) {
      initializedRef.current = true
      curPosRef.current.set(...spec.position)
      targetPosRef.current.copy(curPosRef.current)
      curYawRef.current = targetYawRef.current = destPose.yaw
      curPitchRef.current = targetPitchRef.current = destPose.pitch
      curFovRef.current = targetFovRef.current = destFov
      applyCameraImmediate()
      setIsTransitioning(false)
      invalidate()
      return
    }

    if (timelineRef.current) {
      timelineRef.current.kill()
      timelineRef.current = null
    }
    dampingActiveRef.current = false

    const destYawUnwrapped = curYawRef.current + shortestAngleDelta(curYawRef.current, destPose.yaw)

    if (reducedMotion) {
      curPosRef.current.set(...spec.position)
      targetPosRef.current.copy(curPosRef.current)
      curYawRef.current = targetYawRef.current = destYawUnwrapped
      curPitchRef.current = targetPitchRef.current = destPose.pitch
      curFovRef.current = targetFovRef.current = destFov
      applyCameraImmediate()
      setIsTransitioning(false)
      invalidate()
      return
    }

    setIsTransitioning(true)
    const anim = {
      x: curPosRef.current.x,
      y: curPosRef.current.y,
      z: curPosRef.current.z,
      yaw: curYawRef.current,
      pitch: curPitchRef.current,
      fov: curFovRef.current,
    }

    const isDualDisplaySwitch =
      (prevView === 'macbook' && cameraView === 'studioDisplay') ||
      (prevView === 'studioDisplay' && cameraView === 'macbook')

    const dist = Math.hypot(spec.position[0] - anim.x, spec.position[1] - anim.y, spec.position[2] - anim.z)
    const useWaypoint = !isDualDisplaySwitch && dist > 2.35 && spec.intermediateWaypoints.length > 0
    const wp = useWaypoint ? spec.intermediateWaypoints[0] : null
    const dur = isDualDisplaySwitch ? 0.44 : Math.min(spec.transitionDuration, 1.05)

    const syncFrame = () => {
      curPosRef.current.set(anim.x, anim.y, anim.z)
      targetPosRef.current.copy(curPosRef.current)
      curYawRef.current = targetYawRef.current = anim.yaw
      curPitchRef.current = targetPitchRef.current = anim.pitch
      curFovRef.current = targetFovRef.current = anim.fov
      applyCameraImmediate()
      invalidate()
    }

    const tl = gsap.timeline({
      onUpdate: syncFrame,
      onComplete: () => {
        setIsTransitioning(false)
        timelineRef.current = null
        invalidate()
      },
      onInterrupt: () => {
        setIsTransitioning(false)
      },
    })

    if (wp) {
      tl.to(anim, { x: wp[0], y: wp[1], z: wp[2], duration: dur * 0.45, ease: 'power2.in' }, 0)
        .to(
          anim,
          { x: spec.position[0], y: spec.position[1], z: spec.position[2], duration: dur * 0.55, ease: 'power2.out' },
          dur * 0.45,
        )
        .to(anim, { yaw: destYawUnwrapped, pitch: destPose.pitch, fov: destFov, duration: dur, ease: 'power3.inOut' }, 0)
    } else {
      tl.to(
        anim,
        {
          x: spec.position[0],
          y: spec.position[1],
          z: spec.position[2],
          yaw: destYawUnwrapped,
          pitch: destPose.pitch,
          fov: destFov,
          duration: dur,
          ease: isDualDisplaySwitch ? 'power2.out' : 'power3.inOut',
        },
        0,
      )
    }

    timelineRef.current = tl
    return () => {
      tl.kill()
    }
  }, [cameraView, reducedMotion, camera, invalidate, setIsTransitioning])

  // Keep responsive FOV updated on window/orientation resize without triggering transitions
  useEffect(() => {
    const spec = LAB_CAMERAS[useLabStore.getState().cameraView] ?? LAB_CAMERAS.overview
    const nextFov = responsiveFov(spec.fov, aspect)
    if (Math.abs(curFovRef.current - nextFov) > 0.25 && !useLabStore.getState().isTransitioning) {
      curFovRef.current = targetFovRef.current = nextFov
      applyCameraImmediate()
      invalidate()
    }
  }, [aspect, camera, invalidate])

  // Demand-driven frame-rate-independent damping loop (0 idle frames once settled!)
  useFrame((_, delta) => {
    if (timelineRef.current || !dampingActiveRef.current) return

    const dt = Math.min(delta, 0.05)
    const alpha = 1 - Math.exp(-13 * dt)

    const dYaw = targetYawRef.current - curYawRef.current
    const dPitch = targetPitchRef.current - curPitchRef.current
    const dPosSq = targetPosRef.current.distanceToSquared(curPosRef.current)
    const dFov = targetFovRef.current - curFovRef.current

    if (
      Math.abs(dYaw) < 1e-4 &&
      Math.abs(dPitch) < 1e-4 &&
      dPosSq < 1e-6 &&
      Math.abs(dFov) < 1e-3
    ) {
      curYawRef.current = targetYawRef.current
      curPitchRef.current = targetPitchRef.current
      curPosRef.current.copy(targetPosRef.current)
      curFovRef.current = targetFovRef.current
      dampingActiveRef.current = false
      applyCameraImmediate()
      return
    }

    curYawRef.current += dYaw * alpha
    curPitchRef.current += dPitch * alpha
    curPosRef.current.lerp(targetPosRef.current, alpha)
    curFovRef.current += dFov * alpha
    applyCameraImmediate()
    invalidate()
  })

  return null
}
