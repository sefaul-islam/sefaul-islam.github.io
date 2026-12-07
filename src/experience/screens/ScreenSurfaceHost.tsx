import { useEffect, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import { useLabStore } from '../../stores/useLabStore'
import { SCREEN_SPECS } from '../assets/AssetManifest'
import { SefaOSShell } from '../../features/sefaos/SefaOSShell'

function useIsNarrowMobile(breakpointPx = 720): boolean {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < breakpointPx : false,
  )
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpointPx - 1}px)`)
    const update = () => setNarrow(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [breakpointPx])
  return narrow
}

/**
 * Hybrid 3D Screen Surface Host (Desktop Perspective CSS3D / Mobile Viewport Sheet)
 * ---------------------------------------------------------------------------------
 * - Room distance (`activeDevice === null`): zero DOM overhead; displays render
 *   lightweight KTX2 textures.
 * - Workstation focused (desktop >= 720px): mounts BOTH live dual-display SefaOS
 *   surfaces simultaneously (`MacBook_Screen` + `StudioDisplay_Screen`) so clicking
 *   directly on the other visible display switches focus cleanly with zero flicker
 *   and zero activation buttons required (hover NEVER switches devices).
 * - Narrow mobile viewports (< 720px): handled by `<MobileScreenSheet />` in DOM
 *   so focused display interfaces remain crisp and readable on touch screens.
 */
export function ScreenSurfaceHost() {
  const { size, invalidate } = useThree()
  const activeDevice = useLabStore((s) => s.activeDevice)
  const macbookOpen = useLabStore((s) => s.macbookOpen)
  const screenAwake = useLabStore((s) => s.screenAwake)
  const accessibleMode = useLabStore((s) => s.accessibleMode)

  const isNarrowMobile = size.width < 720
  const dualDesktopEngaged = !accessibleMode && !isNarrowMobile && screenAwake && activeDevice !== null
  const showMacBook = dualDesktopEngaged && macbookOpen
  const showStudio = dualDesktopEngaged

  useEffect(() => {
    if (showMacBook || showStudio) {
      invalidate()
      const id = requestAnimationFrame(() => invalidate())
      return () => cancelAnimationFrame(id)
    }
  }, [showMacBook, showStudio, activeDevice, invalidate])

  return (
    <>
      {showMacBook && (
        <group
          position={[
            SCREEN_SPECS.macbook.center[0],
            SCREEN_SPECS.macbook.center[1] + 0.0005,
            SCREEN_SPECS.macbook.center[2] + 0.0012,
          ]}
          rotation={SCREEN_SPECS.macbook.rotation}
        >
          <Html
            transform
            wrapperClass="sefaos-html-wrapper"
            zIndexRange={[20, 12]}
            distanceFactor={SCREEN_SPECS.macbook.distanceFactor}
            position={[0, 0, 0]}
            style={{
              width: `${SCREEN_SPECS.macbook.logicalSize.width}px`,
              height: `${SCREEN_SPECS.macbook.logicalSize.height}px`,
              pointerEvents: 'auto',
            }}
          >
            <SefaOSShell screen="macbook" isActiveScreen={activeDevice === 'macbook'} />
          </Html>
        </group>
      )}

      {showStudio && (
        <group
          position={[
            SCREEN_SPECS.studioDisplay.center[0],
            SCREEN_SPECS.studioDisplay.center[1],
            SCREEN_SPECS.studioDisplay.center[2] + 0.0015,
          ]}
          rotation={SCREEN_SPECS.studioDisplay.rotation}
        >
          <Html
            transform
            wrapperClass="sefaos-html-wrapper"
            zIndexRange={[18, 10]}
            distanceFactor={SCREEN_SPECS.studioDisplay.distanceFactor}
            position={[0, 0, 0]}
            style={{
              width: `${SCREEN_SPECS.studioDisplay.logicalSize.width}px`,
              height: `${SCREEN_SPECS.studioDisplay.logicalSize.height}px`,
              pointerEvents: 'auto',
            }}
          >
            <SefaOSShell screen="studioDisplay" isActiveScreen={activeDevice === 'studioDisplay'} />
          </Html>
        </group>
      )}
    </>
  )
}

/** Readable responsive DOM overlay when a narrow mobile screen focuses MacBook or Studio Display. */
export function MobileScreenSheet() {
  const isNarrow = useIsNarrowMobile(720)
  const activeDevice = useLabStore((s) => s.activeDevice)
  const isTransitioning = useLabStore((s) => s.isTransitioning)
  const macbookOpen = useLabStore((s) => s.macbookOpen)
  const screenAwake = useLabStore((s) => s.screenAwake)
  const accessibleMode = useLabStore((s) => s.accessibleMode)

  if (!isNarrow) return null

  const activeScreen =
    !accessibleMode && !isTransitioning && screenAwake
      ? activeDevice === 'macbook' && macbookOpen
        ? 'macbook'
        : activeDevice === 'studioDisplay'
          ? 'studioDisplay'
          : null
      : null

  if (!activeScreen) return null
  return (
    <div className="mobile-sefaos-backdrop" data-testid="mobile-sefaos-sheet" data-ui-overlay="true">
      <div className="mobile-sefaos-frame">
        <SefaOSShell screen={activeScreen} compactMobile isActiveScreen />
      </div>
    </div>
  )
}
