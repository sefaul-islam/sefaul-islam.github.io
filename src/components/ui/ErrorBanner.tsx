import { useLabStore } from '../../stores/useLabStore'

/**
 * Graceful Asset Error & Retry Banner
 * -----------------------------------
 * Shown once inside the laboratory if any supplementary module fails to load.
 * During Terminal Boot, failed P0 modules are surfaced directly inside the terminal.
 */
export function ErrorBanner() {
  const experiencePhase = useLabStore((s) => s.experiencePhase)
  const moduleStates = useLabStore((s) => s.moduleStates)
  const retryFailedAssets = useLabStore((s) => s.retryFailedAssets)
  const setAccessibleMode = useLabStore((s) => s.setAccessibleMode)

  if (
    experiencePhase === 'INITIALIZING' ||
    experiencePhase === 'TERMINAL_BOOT' ||
    experiencePhase === 'READY_TO_ENTER'
  ) {
    return null
  }

  const failed = Object.entries(moduleStates).filter(([, rec]) => rec.status === 'error')
  if (failed.length === 0) return null

  return (
    <div className="error-banner" role="alert" data-testid="asset-error-banner">
      <div>
        <strong>Some 3D modules could not load</strong>
        <p>Failed: {failed.map(([id]) => id).join(', ')}. You can retry or switch to Accessible Mode.</p>
      </div>
      <div className="error-banner-actions">
        <button type="button" className="nav-pill-btn active" data-testid="retry-assets-btn" onClick={retryFailedAssets}>
          Retry Loading
        </button>
        <button type="button" className="nav-pill-btn" onClick={() => setAccessibleMode(true)}>
          Accessible Mode
        </button>
      </div>
    </div>
  )
}
