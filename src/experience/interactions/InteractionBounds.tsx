import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { useLabStore } from '../../stores/useLabStore'
import { LAB_INTERACTIONS, type CameraView } from '../assets/AssetManifest'
import { interactionController } from './interactionController'

/**
 * Production Invisible Raycast Hitboxes (0 WebGL Draw Calls)
 * ----------------------------------------------------------
 * - Uses `material.visible = false` so Three.js WebGLRenderer skips all draw
 *   calls while `THREE.Raycaster` retains 100% simplified-box hit testing.
 * - Hovering over ANY monitor NEVER activates it or moves the camera (Part 8).
 * - When a SefaOS screen is active, skips ONLY that active screen's hitbox so
 *   its live `<Html>` owns 100% of pointer/wheel events, while keeping the
 *   COMPANION screen's chassis hitbox alive for direct CLICK/TAP switching!
 * - Suppresses accidental 3D object clicks immediately following a camera drag.
 */
export function InteractionBounds() {
  const { size } = useThree()
  const experiencePhase = useLabStore((s) => s.experiencePhase)
  const cameraView = useLabStore((s) => s.cameraView)
  const activeDevice = useLabStore((s) => s.activeDevice)
  const isTransitioning = useLabStore((s) => s.isTransitioning)
  const introPlaying = useLabStore((s) => s.introPlaying)
  const macbookOpen = useLabStore((s) => s.macbookOpen)
  const screenAwake = useLabStore((s) => s.screenAwake)

  const setHoveredPart = useLabStore((s) => s.setHoveredPart)
  const setSelectedObject = useLabStore((s) => s.setSelectedObject)
  const setCameraView = useLabStore((s) => s.setCameraView)
  const setRackDoorOpen = useLabStore((s) => s.setRackDoorOpen)
  const setDoorOpen = useLabStore((s) => s.setDoorOpen)
  const setChairSwivelTarget = useLabStore((s) => s.setChairSwivelTarget)
  const setSteamEnabled = useLabStore((s) => s.setSteamEnabled)
  const setActiveBook = useLabStore((s) => s.setActiveBook)
  const setActiveAchievement = useLabStore((s) => s.setActiveAchievement)
  const cyclePhotoSlide = useLabStore((s) => s.cyclePhotoSlide)

  const hitMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        visible: false, // Zero WebGL draw calls while preserving THREE.Raycaster picking
      }),
    [],
  )

  useEffect(() => {
    return () => {
      hitMat.dispose()
      document.body.style.cursor = 'auto'
    }
  }, [hitMat])

  useEffect(() => {
    if (activeDevice !== null) {
      setHoveredPart(null)
      document.body.style.cursor = 'auto'
    }
  }, [activeDevice, setHoveredPart])

  const readyInteractions = useMemo(
    () => LAB_INTERACTIONS.interactions.filter((x) => x.status === 'ready'),
    [],
  )

  const canInteractInRoom =
    experiencePhase === 'ROOM_EXPLORATION' || experiencePhase === 'DEVICE_INTERACTION'

  const touchPad = size.width < 768 ? 1.18 : 1.0
  const inResearchCorner = cameraView === 'research' || cameraView === 'researchTablet'

  if (!canInteractInRoom) return null

  const handleInteractionClick = (id: string, targetCam: CameraView) => {
    if (introPlaying || interactionController.wasRecentCameraDrag()) return
    const st = useLabStore.getState()
    setSelectedObject(id)

    if (id === 'macbook_pro') {
      interactionController.activateDeviceImmediate('macbook', 'click')
      return
    }
    if (id === 'studio_display') {
      interactionController.activateDeviceImmediate('studioDisplay', 'click')
      return
    }
    if (isTransitioning) return

    if (id === 'server_rack_door') {
      if (st.cameraView === 'infrastructure' || st.cameraView === 'serverRackDetail') {
        setRackDoorOpen(!st.rackDoorOpen)
      } else {
        setCameraView('infrastructure')
        setRackDoorOpen(true)
      }
      return
    }
    if (id === 'entrance_door') {
      setDoorOpen(!st.doorOpen)
      return
    }
    if (id === 'embody_chair') {
      setChairSwivelTarget(st.chairSwivelTarget === 0 ? 18 : st.chairSwivelTarget > 0 ? -18 : 0)
      return
    }
    if (id === 'coffee_cup') {
      setSteamEnabled(!st.steamEnabled)
      return
    }
    if (id === 'bookshelf_featured') {
      setCameraView('featuredBook')
      setActiveBook(st.activeBook === 3 ? null : 3)
      return
    }
    if (id === 'achievements_gallery') {
      if (st.cameraView === 'achievements') {
        setActiveAchievement(3)
        setCameraView('achievement_03')
      } else {
        setCameraView('achievements')
      }
      return
    }
    if (id === 'photo_frame') {
      if (st.cameraView === 'photoFrame') cyclePhotoSlide()
      else setCameraView('photoFrame')
      return
    }
    if (id === 'research_corner') {
      setCameraView(st.cameraView === 'research' ? 'researchTablet' : 'research')
      return
    }
    setCameraView(targetCam)
  }

  return (
    <group name="Production_RaycastBounds">
      {readyInteractions.map((inter) => {
        // When a SefaOS screen is active, omit ONLY that active screen's hitbox (so its <Html>
        // owns 100% of pointer/wheel events) and keep ONLY the companion device hitbox alive so
        // clicking directly on the other monitor activates it cleanly (zero hover switching!).
        if (activeDevice !== null) {
          const isCompanionMac =
            activeDevice === 'studioDisplay' && inter.id === 'macbook_pro' && macbookOpen && screenAwake
          const isCompanionStudio =
            activeDevice === 'macbook' && inter.id === 'studio_display' && screenAwake
          if (!isCompanionMac && !isCompanionStudio) return null
        }

        if (inResearchCorner && inter.id === 'research_corner') return null

        const [cx, cy, cz] = inter.interactionBounds.center as [number, number, number]
        const [sx, sy, sz] = inter.interactionBounds.size as [number, number, number]

        return (
          <mesh
            key={inter.id}
            name={`Hitbox_${inter.id}`}
            position={[cx, cy, cz]}
            material={hitMat}
            castShadow={false}
            receiveShadow={false}
            onPointerOver={(e: ThreeEvent<PointerEvent>) => {
              if (introPlaying || interactionController.isCameraDragging) return
              e.stopPropagation()
              if (activeDevice === null) {
                setHoveredPart(inter.label)
              }
              document.body.style.cursor = 'pointer'
            }}
            onPointerOut={(e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation()
              if (activeDevice === null) {
                setHoveredPart(null)
              }
              document.body.style.cursor = 'auto'
            }}
            onClick={(e: ThreeEvent<MouseEvent>) => {
              e.stopPropagation()
              handleInteractionClick(inter.id, inter.cameraState as CameraView)
            }}
          >
            <boxGeometry args={[sx * touchPad, sy * touchPad, sz * touchPad]} />
          </mesh>
        )
      })}

      {/* Click-only Research Board & Research Tablet hitboxes while inspecting Research Corner */}
      {inResearchCorner && (
        <>
          <mesh
            name="Hitbox_research_board"
            position={[2.98, 1.48, 2.62]}
            material={hitMat}
            onPointerOver={(e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation()
              document.body.style.cursor = 'pointer'
            }}
            onPointerOut={(e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation()
              document.body.style.cursor = 'auto'
            }}
            onClick={(e: ThreeEvent<MouseEvent>) => {
              e.stopPropagation()
              if (!interactionController.wasRecentCameraDrag()) setCameraView('research')
            }}
          >
            <boxGeometry args={[0.14, 0.72, 1.14]} />
          </mesh>

          <mesh
            name="Hitbox_research_tablet"
            position={[2.76, 0.85, 2.62]}
            material={hitMat}
            onPointerOver={(e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation()
              document.body.style.cursor = 'pointer'
            }}
            onPointerOut={(e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation()
              document.body.style.cursor = 'auto'
            }}
            onClick={(e: ThreeEvent<MouseEvent>) => {
              e.stopPropagation()
              if (!interactionController.wasRecentCameraDrag()) setCameraView('researchTablet')
            }}
          >
            <boxGeometry args={[0.36, 0.24, 0.42]} />
          </mesh>
        </>
      )}
    </group>
  )
}
