import { useEffect, useMemo, useState } from 'react'
import { useLabStore } from '../../stores/useLabStore'
import { P0_MODULES } from '../../experience/assets/AssetManifest'

interface BootStep {
  id: string
  moduleId?: string
  label: string
  detail: string
}

const BOOT_STEPS: BootStep[] = [
  { id: 'arch', moduleId: 'architecture', label: 'Mounting laboratory architecture', detail: 'room shell & walnut entrance' },
  { id: 'work', moduleId: 'workstation', label: 'Initializing Apple Studio workstation', detail: 'MacBook Pro & 27" Studio Display' },
  { id: 'ext', moduleId: 'exterior', label: 'Loading architectural window & dusk light', detail: 'Cycles-baked lightmaps & sky' },
  { id: 'sefaos', label: 'Preparing SefaOS Tahoe desktop', detail: '7 verified portfolio applications' },
  { id: 'audio', label: 'Staging evening lounge acoustics', detail: 'starts on laboratory entry' },
]

const WORKSPACE_TREE = [
  { branch: '├──', name: 'projects/', note: 'QuickMunch · SocialStream · DevConnect Pro' },
  { branch: '├──', name: 'about/', note: 'Profile, Education & Résumé' },
  { branch: '├──', name: 'apps/', note: 'SefaOS Application Launcher' },
  { branch: '├──', name: 'terminal/', note: 'Interactive CLI Portfolio' },
  { branch: '├──', name: 'skills/', note: '6 Core Engineering Categories' },
  { branch: '├──', name: 'research/', note: 'UIU Ongoing NLP Thesis' },
  { branch: '└──', name: 'contact/', note: 'Email · GitHub · LinkedIn · LeetCode' },
]

/**
 * Part 1 & Part 2: Cinematic Green-Monochrome Terminal Boot Experience & Entrance Skip Pill
 * -----------------------------------------------------------------------------------------
 * - Displays fullscreen Linux-inspired terminal initialization with real P0 asset states
 *   (NEVER fakes `[ OK ]` if a module fails to load).
 * - Animates sequential boot checks and the `/workspace` directory tree listing ONLY
 *   the 7 approved SefaOS applications.
 * - Allows skipping decorative typing animation WITHOUT bypassing real P0 loading readiness.
 * - Waits for explicit visitor confirmation (`Enter` key, click, or tap) before unlocking
 *   ambient jazz audio, fading out cleanly to reveal the closed entrance door, opening the
 *   door physically, and gliding inside.
 */
export function EntranceOverlay() {
  const experiencePhase = useLabStore((s) => s.experiencePhase)
  const p0Loaded = useLabStore((s) => s.p0Loaded)
  const moduleStates = useLabStore((s) => s.moduleStates)
  const reducedMotion = useLabStore((s) => s.reducedMotion)

  const beginTerminalBoot = useLabStore((s) => s.beginTerminalBoot)
  const markReadyToEnter = useLabStore((s) => s.markReadyToEnter)
  const confirmEnterLaboratory = useLabStore((s) => s.confirmEnterLaboratory)
  const skipEntranceIntro = useLabStore((s) => s.skipEntranceIntro)
  const retryFailedAssets = useLabStore((s) => s.retryFailedAssets)
  const setAccessibleMode = useLabStore((s) => s.setAccessibleMode)

  const [revealedSteps, setRevealedSteps] = useState(0)
  const [revealedTree, setRevealedTree] = useState(0)
  const [skippedAnim, setSkippedAnim] = useState(false)
  const [fadingOut, setFadingOut] = useState(false)
  const [terminalHidden, setTerminalHidden] = useState(false)

  const failedP0 = useMemo(
    () => P0_MODULES.filter((m) => moduleStates[m.id]?.status === 'error'),
    [moduleStates],
  )
  const loadedP0Count = useMemo(
    () => P0_MODULES.filter((m) => moduleStates[m.id]?.status === 'loaded').length,
    [moduleStates],
  )

  const animComplete =
    reducedMotion ||
    skippedAnim ||
    (revealedSteps >= BOOT_STEPS.length && revealedTree >= WORKSPACE_TREE.length)

  // Move from INITIALIZING -> TERMINAL_BOOT right on mount
  useEffect(() => {
    if (experiencePhase === 'INITIALIZING') {
      beginTerminalBoot()
    }
  }, [experiencePhase, beginTerminalBoot])

  // Drive sequential terminal typing lines cleanly (pure CSS/interval — zero WebGL frames)
  useEffect(() => {
    if (experiencePhase !== 'INITIALIZING' && experiencePhase !== 'TERMINAL_BOOT') return
    if (failedP0.length > 0) {
      setRevealedSteps(BOOT_STEPS.length)
      return
    }
    if (reducedMotion || skippedAnim) {
      setRevealedSteps(BOOT_STEPS.length)
      setRevealedTree(WORKSPACE_TREE.length)
      return
    }

    const totalTicks = BOOT_STEPS.length + WORKSPACE_TREE.length
    let tick = revealedSteps + revealedTree
    if (tick >= totalTicks) return

    const id = window.setInterval(() => {
      tick += 1
      if (tick <= BOOT_STEPS.length) {
        setRevealedSteps(tick)
      } else {
        setRevealedSteps(BOOT_STEPS.length)
        setRevealedTree(Math.min(WORKSPACE_TREE.length, tick - BOOT_STEPS.length))
      }
      if (tick >= totalTicks) {
        window.clearInterval(id)
      }
    }, 155)

    return () => window.clearInterval(id)
  }, [experiencePhase, reducedMotion, skippedAnim, revealedSteps, revealedTree, failedP0.length])

  // Transition TERMINAL_BOOT -> READY_TO_ENTER ONLY once BOTH real P0 assets AND sequence finish
  useEffect(() => {
    if (
      (experiencePhase === 'INITIALIZING' || experiencePhase === 'TERMINAL_BOOT') &&
      p0Loaded &&
      failedP0.length === 0 &&
      animComplete
    ) {
      markReadyToEnter()
    }
  }, [experiencePhase, p0Loaded, failedP0.length, animComplete, markReadyToEnter])

  // Listen for explicit Enter key confirmation strictly in READY_TO_ENTER
  useEffect(() => {
    if (experiencePhase !== 'READY_TO_ENTER') return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        confirmEnterLaboratory()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [experiencePhase, confirmEnterLaboratory])

  // Smooth terminal fade-out when entering ENTRANCE_TRANSITION so closed entrance door reveals cleanly
  useEffect(() => {
    if (experiencePhase === 'ENTRANCE_TRANSITION') {
      setFadingOut(true)
      const timer = window.setTimeout(() => {
        setTerminalHidden(true)
      }, 620)
      return () => window.clearTimeout(timer)
    }
    if (experiencePhase === 'ROOM_EXPLORATION' || experiencePhase === 'DEVICE_INTERACTION') {
      setFadingOut(false)
      setTerminalHidden(true)
    } else {
      setFadingOut(false)
      setTerminalHidden(false)
    }
  }, [experiencePhase])

  const showTerminal =
    experiencePhase === 'INITIALIZING' ||
    experiencePhase === 'TERMINAL_BOOT' ||
    experiencePhase === 'READY_TO_ENTER' ||
    (experiencePhase === 'ENTRANCE_TRANSITION' && !terminalHidden)

  if (showTerminal) {
    const progressPct = Math.round((loadedP0Count / Math.max(1, P0_MODULES.length)) * 100)
    const filledBlocks = Math.round((loadedP0Count / Math.max(1, P0_MODULES.length)) * 18)
    const progressBar = `${'█'.repeat(filledBlocks)}${'░'.repeat(18 - filledBlocks)}`
    const isReady = experiencePhase === 'READY_TO_ENTER' && failedP0.length === 0
    const isGranted = experiencePhase === 'ENTRANCE_TRANSITION'

    return (
      <div
        className={`terminal-boot-overlay ${fadingOut ? 'is-fading-out' : ''}`}
        data-testid="terminal-boot-overlay"
        data-phase={experiencePhase}
        role="dialog"
        aria-modal="true"
        aria-label="The Obsidian Lab terminal initialization"
      >
        <div className="terminal-crt-scanlines" aria-hidden="true" />

        <div className="terminal-boot-frame">
          <header className="terminal-boot-bar">
            <span className="terminal-boot-id">OBSIDIAN-LAB // TTY0</span>
            <div className="terminal-boot-bar-actions">
              {!isReady && !isGranted && !animComplete && (
                <button
                  type="button"
                  className="terminal-ghost-btn"
                  data-testid="terminal-skip-anim-btn"
                  onClick={() => setSkippedAnim(true)}
                >
                  Skip sequence
                </button>
              )}
              <button
                type="button"
                className="terminal-ghost-btn"
                data-testid="loader-resume-btn"
                onClick={() => setAccessibleMode(true, { section: 'about', expandResume: true })}
              >
                Quick Résumé
              </button>
              <button
                type="button"
                className="terminal-ghost-btn"
                data-testid="loader-accessible-btn"
                onClick={() => setAccessibleMode(true, { section: 'projects', expandResume: false })}
              >
                Quick Portfolio (No 3D)
              </button>
            </div>
          </header>

          <div className="terminal-boot-body">
            <div className="terminal-cmd-line">
              <span className="terminal-prompt">sefa@laboratory:~$</span>{' '}
              <span className="terminal-cmd-text">./initialize.sh</span>
              {!isReady && !isGranted && <span className="terminal-cursor" aria-hidden="true">█</span>}
            </div>

            <div className="terminal-boot-subtitle">
              Muhammad Sefaul Islam — Building software beyond the interface.
            </div>

            {/* Real sequential boot steps tied directly to P0 GLB loading */}
            <div className="terminal-step-list" role="status" aria-live="polite">
              {BOOT_STEPS.slice(0, revealedSteps).map((step) => {
                const modRec = step.moduleId ? moduleStates[step.moduleId] : undefined
                const isErr = modRec?.status === 'error'
                const isOk = step.moduleId ? modRec?.status === 'loaded' : p0Loaded && failedP0.length === 0
                const badge = isErr ? '[FAIL]' : isOk ? '[ OK ]' : '[ .. ]'
                const stateCls = isErr ? 'is-fail' : isOk ? 'is-ok' : 'is-wait'

                return (
                  <div key={step.id} className={`terminal-step-row ${stateCls}`} data-testid={`boot-step-${step.id}`}>
                    <span className="terminal-step-badge">{badge}</span>
                    <span className="terminal-step-label">{step.label}</span>
                    <span className="terminal-step-detail">({step.detail})</span>
                  </div>
                )
              })}
            </div>

            {/* Animated /workspace directory tree (strictly the 7 approved apps) */}
            {revealedTree > 0 && (
              <div className="terminal-tree-block" data-testid="terminal-workspace-tree">
                <div className="terminal-tree-root">/workspace</div>
                {WORKSPACE_TREE.slice(0, revealedTree).map((node) => (
                  <div key={node.name} className="terminal-tree-row">
                    <span className="terminal-tree-branch">{node.branch}</span>
                    <span className="terminal-tree-name">{node.name}</span>
                    <span className="terminal-tree-note">{node.note}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Minimal real asset progress bar */}
            <div className="terminal-progress-row" data-testid="terminal-progress-row">
              <span className="terminal-progress-bar" aria-hidden="true">
                [{progressBar}]
              </span>
              <span className="terminal-progress-meta">
                {loadedP0Count}/{P0_MODULES.length} core modules ({progressPct}%)
              </span>
            </div>

            {/* Real asset load failure recovery (never fakes [ OK ]) */}
            {failedP0.length > 0 && (
              <div className="terminal-error-box" data-testid="terminal-error-box" role="alert">
                <div>
                  <strong>[ERR]</strong> Failed to load {failedP0.map((m) => m.label).join(', ')}.
                </div>
                <div className="terminal-error-actions">
                  <button
                    type="button"
                    className="terminal-enter-btn"
                    data-testid="terminal-retry-btn"
                    onClick={retryFailedAssets}
                  >
                    Retry Initialization
                  </button>
                  <button
                    type="button"
                    className="terminal-ghost-btn"
                    onClick={() => setAccessibleMode(true)}
                  >
                    Open Accessible Portfolio
                  </button>
                </div>
              </div>
            )}

            {/* Explicit Entry Confirmation (READY_TO_ENTER) */}
            {isReady && (
              <div className="terminal-ready-block" data-testid="terminal-ready-block">
                <div className="terminal-ready-line">
                  &gt; Environment ready. Press <kbd>ENTER</kbd> or select below to unlock the laboratory.
                </div>
                <div className="terminal-ready-actions">
                  <button
                    type="button"
                    className="terminal-enter-btn"
                    data-testid="enter-laboratory-btn"
                    onClick={confirmEnterLaboratory}
                    autoFocus
                  >
                    <span>Enter Laboratory</span>
                    <kbd>Enter</kbd>
                  </button>
                  <span className="terminal-audio-hint">♪ Warm ambient jazz fades in gently upon entry</span>
                </div>
              </div>
            )}

            {/* Granted confirmation state during smooth fade-out */}
            {isGranted && (
              <div className="terminal-granted-line" data-testid="terminal-access-granted">
                &gt; Access granted. Opening laboratory entrance...
                <span className="terminal-cursor" aria-hidden="true">█</span>
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  // Minimal skippable entrance pill during doorway glide
  if (experiencePhase === 'ENTRANCE_TRANSITION') {
    return (
      <div className="intro-skip-bar" data-testid="intro-skip-bar" data-ui-overlay="true">
        <button
          type="button"
          className="intro-skip-btn"
          data-testid="skip-intro-btn"
          onClick={skipEntranceIntro}
        >
          Skip Entrance <kbd>Esc</kbd>
        </button>
      </div>
    )
  }

  return null
}
