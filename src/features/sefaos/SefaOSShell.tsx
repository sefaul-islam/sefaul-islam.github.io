import { Suspense, lazy, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useLabStore, type ScreenId, type SefaAppId, type WindowState } from '../../stores/useLabStore'
import { interactionController } from '../../experience/interactions/interactionController'
import { SEFA_APP_REGISTRY, SEFA_APPS_BY_ID } from './appRegistry'
import { PORTFOLIO_PROFILE } from '../../content/portfolioContent'
import { resolveAssetUrl } from '../../utils/assetUrl'
import { AppIcon } from './AppIcon'

// Lazy-loaded chunks strictly for the 7 approved SefaOS applications
const ProjectsApp = lazy(() => import('./apps/ProjectsApp'))
const AboutApp = lazy(() => import('./apps/AboutApp'))
const AppsLauncherApp = lazy(() => import('./apps/AppsLauncherApp'))
const TerminalApp = lazy(() => import('./apps/TerminalApp'))
const SkillsApp = lazy(() => import('./apps/SkillsApp'))
const ResearchApp = lazy(() => import('./apps/ResearchApp'))
const ContactApp = lazy(() => import('./apps/ContactApp'))

interface SefaOSShellProps {
  screen: ScreenId
  compactMobile?: boolean
  isActiveScreen?: boolean
}

function renderAppContent(appId: SefaAppId, screen: ScreenId) {
  switch (appId) {
    case 'projects':
      return <ProjectsApp />
    case 'about':
      return <AboutApp />
    case 'apps':
      return <AppsLauncherApp screen={screen} />
    case 'terminal':
      return <TerminalApp />
    case 'skills':
      return <SkillsApp />
    case 'research':
      return <ResearchApp />
    case 'contact':
      return <ContactApp />
  }
}

/**
 * SefaOS — Light macOS Tahoe Liquid Glass Desktop Shell (Parts 5–10)
 * ------------------------------------------------------------------
 * - Luminous, airy frosted Liquid Glass light theme across wallpaper, menu bar,
 *   rounded traffic-light windows, and floating Tahoe squircle dock.
 * - Starts CLEAN and UNCLUTTERED (zero windows open by default).
 * - Strictly 7 approved applications: Projects, About Me, Apps, Terminal, Skills,
 *   Research, Contact.
 * - Direct CLICK/TAP switching between visible displays (ZERO hover-based switching).
 * - Preserves CSS3D-safe mouse wheel & trackpad scrolling with nested scrollable
 *   containers and completely hidden native scrollbars across browsers.
 */
export function SefaOSShell({ screen, compactMobile = false, isActiveScreen = true }: SefaOSShellProps) {
  const windows = useLabStore((s) => s.windows)
  const activeAppByScreen = useLabStore((s) => s.activeAppByScreen)
  const toastMessage = useLabStore((s) => s.toastMessage)
  const audioMuted = useLabStore((s) => s.audioMuted)

  const openApp = useLabStore((s) => s.openApp)
  const closeApp = useLabStore((s) => s.closeApp)
  const minimizeApp = useLabStore((s) => s.minimizeApp)
  const toggleMaximizeApp = useLabStore((s) => s.toggleMaximizeApp)
  const focusApp = useLabStore((s) => s.focusApp)
  const moveWindow = useLabStore((s) => s.moveWindow)
  const notify = useLabStore((s) => s.notify)
  const exitDeviceFocus = useLabStore((s) => s.exitDeviceFocus)
  const setAudioMuted = useLabStore((s) => s.setAudioMuted)

  const desktopRef = useRef<HTMLDivElement>(null)
  const workspaceRef = useRef<HTMLDivElement>(null)
  const [clockLabel, setClockLabel] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  )

  const dragRef = useRef<{
    id: SefaAppId
    startClientX: number
    startClientY: number
    origX: number
    origY: number
    scaleX: number
    scaleY: number
    maxW: number
    maxH: number
    winW: number
    winH: number
  } | null>(null)

  const isStudio = screen === 'studioDisplay'

  // Update menu bar clock every 30s (zero WebGL frames)
  useEffect(() => {
    const id = window.setInterval(() => {
      setClockLabel(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
    }, 30000)
    return () => window.clearInterval(id)
  }, [])

  // Auto-dismiss transient toast cleanly
  useEffect(() => {
    if (!isActiveScreen || !toastMessage) return
    const t = window.setTimeout(() => notify(null), 3600)
    return () => window.clearTimeout(t)
  }, [isActiveScreen, toastMessage, notify])

  // Safety cleanup: never leave window-drag flag stuck on unmount
  useEffect(() => {
    return () => {
      if (dragRef.current) {
        dragRef.current = null
        interactionController.setDraggingWindow(false)
      }
    }
  }, [])

  // Native CSS3D-safe wheel/trackpad scrolling AND capturing click-to-focus on inactive companion screen
  // (Part 8 & Part 9 — ZERO hover listeners!)
  useEffect(() => {
    const el = desktopRef.current
    if (!el || compactMobile) return

    const onCapturePointerDown = (e: PointerEvent) => {
      const st = useLabStore.getState()
      if (st.activeDevice !== screen) {
        e.preventDefault()
        e.stopPropagation()
        interactionController.activateDeviceImmediate(screen, 'click')
      }
    }

    const onWheel = (e: WheelEvent) => {
      e.stopPropagation()
      const st = useLabStore.getState()
      if (st.activeDevice !== screen) return

      interactionController.markDeviceScroll()
      e.preventDefault()

      const unitScale = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 320 : 1
      const dy = e.deltaY * unitScale
      const dx = e.deltaX * unitScale
      const startNode = e.target instanceof HTMLElement ? e.target : null

      if (Math.abs(dy) > 0.01) {
        let cur: HTMLElement | null = startNode
        let firstOverflowY: HTMLElement | null = null
        let scrolledY = false

        while (cur && cur !== el) {
          const maxScroll = cur.scrollHeight - cur.clientHeight
          if (maxScroll > 1) {
            const ov = window.getComputedStyle(cur).overflowY
            if (ov === 'auto' || ov === 'scroll') {
              if (!firstOverflowY) firstOverflowY = cur
              const canMove = dy > 0 ? cur.scrollTop < maxScroll - 0.5 : cur.scrollTop > 0.5
              if (canMove) {
                cur.scrollTop = Math.max(0, Math.min(maxScroll, cur.scrollTop + dy))
                scrolledY = true
                break
              }
            }
          }
          cur = cur.parentElement
        }

        if (!scrolledY && !firstOverflowY && startNode) {
          const winEl = startNode.closest('.sefaos-wm-window')
          const fallback = winEl?.querySelector<HTMLElement>('.app-scroll, .sefaos-terminal-body')
          if (fallback && fallback.scrollHeight - fallback.clientHeight > 1) {
            const maxScroll = fallback.scrollHeight - fallback.clientHeight
            fallback.scrollTop = Math.max(0, Math.min(maxScroll, fallback.scrollTop + dy))
          }
        }
      }

      if (Math.abs(dx) > 0.01) {
        let cur: HTMLElement | null = startNode
        while (cur && cur !== el) {
          const maxScrollX = cur.scrollWidth - cur.clientWidth
          if (maxScrollX > 1) {
            const ov = window.getComputedStyle(cur).overflowX
            if (ov === 'auto' || ov === 'scroll') {
              const canMove = dx > 0 ? cur.scrollLeft < maxScrollX - 0.5 : cur.scrollLeft > 0.5
              if (canMove) {
                cur.scrollLeft = Math.max(0, Math.min(maxScrollX, cur.scrollLeft + dx))
                break
              }
            }
          }
          cur = cur.parentElement
        }
      }
    }

    el.addEventListener('pointerdown', onCapturePointerDown, true)
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('pointerdown', onCapturePointerDown, true)
      el.removeEventListener('wheel', onWheel)
    }
  }, [screen, compactMobile])

  // Windows currently visible on this screen
  const screenWindows = useMemo(() => {
    const allOpen = Object.values(windows).filter((w) => w.isOpen && !w.isMinimized)
    if (compactMobile) {
      const targetId = activeAppByScreen[screen] ?? allOpen.sort((a, b) => b.zIndex - a.zIndex)[0]?.id
      return targetId && windows[targetId].isOpen ? [windows[targetId]] : []
    }
    return allOpen.filter((w) => w.screen === screen).sort((a, b) => a.zIndex - b.zIndex)
  }, [windows, screen, compactMobile, activeAppByScreen])

  const activeScreenAppId = activeAppByScreen[screen] ?? screenWindows[screenWindows.length - 1]?.id ?? null
  const activeDef = activeScreenAppId ? SEFA_APPS_BY_ID[activeScreenAppId] : null

  // CSS3D-safe bounded window dragging with strict camera isolation
  const onTitlePointerDown = (win: WindowState, e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isActiveScreen || compactMobile || win.isMaximized) return
    const target = e.target as HTMLElement
    if (target.closest('button')) return
    e.stopPropagation()
    focusApp(win.id)

    const ws = workspaceRef.current
    if (!ws) return
    const rect = ws.getBoundingClientRect()
    const logicalW = ws.clientWidth || (isStudio ? 1024 : 800)
    const logicalH = ws.clientHeight || (isStudio ? 490 : 432)
    const scaleX = rect.width > 10 ? logicalW / rect.width : 1
    const scaleY = rect.height > 10 ? logicalH / rect.height : 1

    interactionController.setDraggingWindow(true)
    dragRef.current = {
      id: win.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: win.x,
      origY: win.y,
      scaleX,
      scaleY,
      maxW: logicalW,
      maxH: logicalH,
      winW: win.width,
      winH: win.height,
    }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }

  const onTitlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d) return
    e.stopPropagation()
    const dx = (e.clientX - d.startClientX) * d.scaleX
    const dy = (e.clientY - d.startClientY) * d.scaleY
    const clampedX = Math.round(Math.max(8, Math.min(d.maxW - Math.min(d.winW, 240), d.origX + dx)))
    const clampedY = Math.round(Math.max(6, Math.min(d.maxH - 48, d.origY + dy)))
    moveWindow(d.id, clampedX, clampedY)
  }

  const onTitlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    e.stopPropagation()
    dragRef.current = null
    interactionController.setDraggingWindow(false)
    try {
      ;(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId)
    } catch {
      // Ignore already-released pointer
    }
  }

  const handleDockClick = (appId: SefaAppId) => {
    const win = windows[appId]
    if (win.isOpen && win.screen === screen && !win.isMinimized && activeScreenAppId === appId && !compactMobile) {
      minimizeApp(appId)
    } else {
      openApp(appId, { screen })
    }
  }

  return (
    <div
      ref={desktopRef}
      className={`sefaos-desktop ${isStudio ? 'sefaos-studio' : 'sefaos-macbook'} ${compactMobile ? 'sefaos-mobile-sheet' : ''} ${!isActiveScreen ? 'sefaos-screen-inactive' : ''}`}
      data-testid={`sefaos-${screen}`}
      data-sefaos-surface="true"
      data-sefaos-screen={screen}
      data-sefaos-active={isActiveScreen ? 'true' : 'false'}
      role="application"
      aria-label={isStudio ? 'SefaOS Studio Display' : 'SefaOS MacBook Pro'}
      onPointerDown={(e) => {
        e.stopPropagation()
        // Direct click/tap activation when clicking the companion visible display (Part 8)
        if (!compactMobile && !isActiveScreen) {
          interactionController.activateDeviceImmediate(screen, 'click')
        }
      }}
      onScrollCapture={() => {
        if (isActiveScreen) {
          interactionController.markDeviceScroll()
        }
      }}
    >
      {/* Slim macOS Tahoe Liquid Glass Menu Bar */}
      <header className="sefaos-menubar">
        <div className="sefaos-menubar-left">
          <button
            type="button"
            className="sefaos-brand-trigger"
            data-testid={`sefaos-brand-${screen}`}
            onClick={() => openApp('apps', { screen })}
            title="Open Apps"
          >
            <span className="sefaos-brand-dot" aria-hidden="true" />
            <span className="sefaos-brand">SefaOS</span>
          </button>
          <span className="sefaos-active-crumb">{activeDef ? activeDef.label : 'Desktop'}</span>
          <span className="sefaos-device-tag">{isStudio ? 'Studio Display' : 'MacBook Pro'}</span>
        </div>

        <div className="sefaos-menubar-right">
          <button
            type="button"
            className={`sefaos-menu-btn ${!audioMuted ? 'is-on' : ''}`}
            data-testid={`sefaos-audio-${screen}`}
            onClick={() => setAudioMuted(!audioMuted)}
            title={audioMuted ? 'Unmute ambient jazz' : 'Mute ambient jazz'}
          >
            {audioMuted ? '♪ Off' : '♪ Jazz'}
          </button>
          <span className="sefaos-clock" aria-label="Local clock">
            {clockLabel}
          </span>
          <button
            type="button"
            className="sefaos-menu-btn"
            data-testid={`sefaos-exit-focus-${screen}`}
            onClick={() => exitDeviceFocus({ keepCameraPose: false })}
          >
            Exit
          </button>
        </div>
      </header>

      {/* Luminous Uncluttered Liquid Glass Workspace */}
      <main ref={workspaceRef} className="sefaos-workspace sefaos-wm-workspace">
        {/* Clean Ambient Wallpaper Centerpiece (visible when desktop is uncluttered) */}
        {screenWindows.length === 0 && (
          <div className="sefaos-clean-desktop" data-testid={`sefaos-clean-desktop-${screen}`}>
            <div className="sefaos-clean-wordmark">
              {PORTFOLIO_PROFILE.profilePhoto.available && PORTFOLIO_PROFILE.profilePhoto.url && (
                <img
                  src={resolveAssetUrl(PORTFOLIO_PROFILE.profilePhoto.url)}
                  alt={PORTFOLIO_PROFILE.profilePhoto.alt ?? PORTFOLIO_PROFILE.name}
                  className="sefaos-clean-avatar"
                  width={56}
                  height={56}
                  decoding="async"
                />
              )}
              <span className="sefaos-clean-kicker">THE OBSIDIAN LAB</span>
              <h1>Muhammad Sefaul Islam</h1>
              <p>Building software beyond the interface.</p>
            </div>
            <span className="sefaos-clean-hint">
              {isActiveScreen ? 'Open an app from the Dock below' : 'Click screen to focus'}
            </span>
          </div>
        )}

        {/* Frosted Liquid Glass Application Windows */}
        {screenWindows.map((win) => {
          const def = SEFA_APPS_BY_ID[win.id]
          const isFocused = activeScreenAppId === win.id
          const isDarkBody = win.id === 'terminal'
          const winStyle =
            compactMobile || win.isMaximized
              ? { zIndex: win.zIndex }
              : {
                  left: `${win.x}px`,
                  top: `${win.y}px`,
                  width: `${win.width}px`,
                  height: `${win.height}px`,
                  zIndex: win.zIndex,
                }

          return (
            <section
              key={win.id}
              className={`sefaos-window sefaos-wm-window ${isFocused ? 'sefaos-window-active' : ''} ${win.isMaximized || compactMobile ? 'sefaos-window-max' : ''} ${isDarkBody ? 'sefaos-window-terminal' : ''}`}
              style={winStyle}
              data-testid={`window-${win.id}-${screen}`}
              data-maximized={win.isMaximized ? 'true' : 'false'}
              onMouseDown={() => focusApp(win.id)}
              aria-label={`${def.label} window`}
            >
              <div
                className="sefaos-titlebar"
                data-testid={`titlebar-${win.id}-${screen}`}
                onPointerDown={(e) => onTitlePointerDown(win, e)}
                onPointerMove={onTitlePointerMove}
                onPointerUp={onTitlePointerUp}
                onPointerCancel={onTitlePointerUp}
                onDoubleClick={() => isActiveScreen && !compactMobile && toggleMaximizeApp(win.id)}
              >
                <div className="sefaos-dots">
                  <button
                    type="button"
                    aria-label={`Close ${def.label}`}
                    data-testid={`close-${win.id}-${screen}`}
                    className="sefaos-dot sefaos-dot-close"
                    onClick={(e) => {
                      e.stopPropagation()
                      closeApp(win.id)
                    }}
                  />
                  {!compactMobile && (
                    <button
                      type="button"
                      aria-label={`Minimize ${def.label}`}
                      data-testid={`min-${win.id}-${screen}`}
                      className="sefaos-dot sefaos-dot-min"
                      onClick={(e) => {
                        e.stopPropagation()
                        minimizeApp(win.id)
                      }}
                    />
                  )}
                  {!compactMobile && (
                    <button
                      type="button"
                      aria-label={`Maximize ${def.label}`}
                      data-testid={`max-${win.id}-${screen}`}
                      className="sefaos-dot sefaos-dot-max"
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleMaximizeApp(win.id)
                      }}
                    />
                  )}
                </div>

                <div className="sefaos-title-center">
                  <span className="sefaos-title-icon">
                    <AppIcon app={win.id} size={13} variant="glyph" />
                  </span>
                  <span className="sefaos-window-title">{def.label}</span>
                </div>

                <div className="sefaos-title-spacer" aria-hidden="true" />
              </div>

              <div className="sefaos-window-content">
                <Suspense fallback={<div className="sefaos-app-loading">Opening {def.label}…</div>}>
                  {renderAppContent(win.id, screen)}
                </Suspense>
              </div>
            </section>
          )
        })}

        {/* Minimal Light Glass Toast */}
        {isActiveScreen && toastMessage && (
          <div className="sefaos-toast" role="status" aria-live="polite" data-testid="sefaos-toast">
            <span>{toastMessage}</span>
            <button type="button" className="sefaos-toast-close" onClick={() => notify(null)} aria-label="Dismiss">
              ×
            </button>
          </div>
        )}
      </main>

      {/* Floating macOS Tahoe Liquid Glass Dock (Strictly the 7 Approved Apps) */}
      <footer className="sefaos-dock-wrap">
        <div className="sefaos-dock" role="toolbar" aria-label="SefaOS Application Dock">
          {SEFA_APP_REGISTRY.map((app) => {
            const win = windows[app.id]
            const isOpenHere = win.isOpen && win.screen === screen
            const isFocusedHere = isOpenHere && !win.isMinimized && activeScreenAppId === app.id
            return (
              <button
                key={app.id}
                type="button"
                data-testid={`dock-${app.id}-${screen}`}
                className={`sefaos-dock-item ${isFocusedHere ? 'active' : ''} ${win.isOpen ? 'is-open' : ''}`}
                onClick={() => handleDockClick(app.id)}
                title={app.label}
                aria-label={app.label}
              >
                <AppIcon app={app.id} size={compactMobile ? 30 : 34} variant="squircle" />
                <span className="sefaos-dock-label">{app.shortLabel}</span>
                {win.isOpen && (
                  <i className={`sefaos-dock-dot ${win.isMinimized ? 'is-min' : ''}`} aria-hidden="true" />
                )}
              </button>
            )
          })}
        </div>
      </footer>
    </div>
  )
}
