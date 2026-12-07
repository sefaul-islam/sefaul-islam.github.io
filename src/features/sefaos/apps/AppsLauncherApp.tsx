import { useLabStore, type ScreenId } from '../../../stores/useLabStore'
import { SEFA_APP_REGISTRY } from '../appRegistry'
import { AppIcon } from '../AppIcon'

/**
 * Minimal macOS Launchpad-inspired Application Launcher (Part 6)
 * Shows strictly the 7 approved SefaOS applications in a clean frosted icon grid.
 */
export default function AppsLauncherApp({ screen }: { screen: ScreenId }) {
  const openApp = useLabStore((s) => s.openApp)
  const windows = useLabStore((s) => s.windows)

  return (
    <div className="app-scroll app-pad tahoe-apps-wrap" data-testid="app-apps-content">
      <div className="tahoe-section-head">
        <h2>Applications</h2>
        <p>Select any application to open it on this screen.</p>
      </div>

      <div className="tahoe-launchpad-grid">
        {SEFA_APP_REGISTRY.map((app) => {
          const isOpen = windows[app.id].isOpen
          return (
            <button
              key={app.id}
              type="button"
              data-testid={`launchpad-app-${app.id}`}
              className={`tahoe-launchpad-tile ${isOpen ? 'is-running' : ''}`}
              onClick={() => openApp(app.id, { screen })}
            >
              <AppIcon app={app.id} size={46} variant="squircle" />
              <strong>{app.label}</strong>
              <small>{app.description}</small>
            </button>
          )
        })}
      </div>
    </div>
  )
}
