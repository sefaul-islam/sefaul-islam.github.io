import { useLabStore } from '../../stores/useLabStore'

/**
 * Compact Obsidian Liquid Floating Navigation
 * -------------------------------------------
 * Hidden during Terminal Boot & Doorway Entrance so the cinematic entry stays
 * completely unobstructed. Exposes direct destinations, Ambient Jazz mute/unmute,
 * Twilight/Daylight toggle, Settings, Guide, and Accessible HTML Mode.
 */
export function FloatingNav() {
  const experiencePhase = useLabStore((s) => s.experiencePhase)
  const cameraView = useLabStore((s) => s.cameraView)
  const lightingPreset = useLabStore((s) => s.lightingPreset)
  const audioMuted = useLabStore((s) => s.audioMuted)
  const settingsOpen = useLabStore((s) => s.settingsOpen)
  const helpOpen = useLabStore((s) => s.helpOpen)

  const setCameraView = useLabStore((s) => s.setCameraView)
  const openApp = useLabStore((s) => s.openApp)
  const setLightingPreset = useLabStore((s) => s.setLightingPreset)
  const setAudioMuted = useLabStore((s) => s.setAudioMuted)
  const setSettingsOpen = useLabStore((s) => s.setSettingsOpen)
  const setHelpOpen = useLabStore((s) => s.setHelpOpen)
  const setAccessibleMode = useLabStore((s) => s.setAccessibleMode)

  if (experiencePhase !== 'ROOM_EXPLORATION' && experiencePhase !== 'DEVICE_INTERACTION') {
    return null
  }

  const showBackOverview = cameraView !== 'overview' && cameraView !== 'entranceStart'

  return (
    <header className="nav-shell" aria-label="Primary laboratory navigation">
      <div className="nav-glass nav-brand-pill">
        <button
          type="button"
          className="nav-brand-btn"
          onClick={() => setCameraView('overview')}
          aria-label="The Obsidian Lab — Return to Room Overview"
        >
          <span className="nav-brand-mark" aria-hidden="true" />
          <span className="nav-brand-name">THE OBSIDIAN LAB</span>
        </button>
      </div>

      <nav className="nav-glass nav-links-pill" aria-label="Portfolio destinations">
        <button
          type="button"
          data-testid="nav-lab"
          className={`nav-link-btn ${cameraView === 'overview' || cameraView === 'entranceArrived' ? 'active' : ''}`}
          onClick={() => setCameraView('overview')}
        >
          Lab
        </button>
        <button
          type="button"
          data-testid="nav-about"
          className={`nav-link-btn ${cameraView === 'macbook' ? 'active' : ''}`}
          onClick={() => openApp('about', { screen: 'macbook', focusCamera: true })}
        >
          About
        </button>
        <button
          type="button"
          data-testid="nav-projects"
          className={`nav-link-btn ${cameraView === 'studioDisplay' ? 'active' : ''}`}
          onClick={() => openApp('projects', { screen: 'studioDisplay', focusCamera: true })}
        >
          Projects
        </button>
        <button
          type="button"
          data-testid="nav-skills"
          className="nav-link-btn"
          onClick={() => openApp('skills', { screen: 'macbook', focusCamera: true })}
        >
          Skills
        </button>
        <button
          type="button"
          data-testid="nav-research"
          className={`nav-link-btn ${cameraView === 'research' || cameraView === 'researchTablet' ? 'active' : ''}`}
          onClick={() => setCameraView('research')}
        >
          Research
        </button>
        <button
          type="button"
          data-testid="nav-contact"
          className="nav-link-btn"
          onClick={() => openApp('contact', { screen: 'macbook', focusCamera: true })}
        >
          Contact
        </button>
      </nav>

      <div className="nav-glass nav-utils-pill" role="toolbar" aria-label="Laboratory utilities">
        {showBackOverview && (
          <button
            type="button"
            data-testid="nav-back-overview"
            className="nav-util-btn"
            onClick={() => setCameraView('overview')}
            title="Return to room overview (Esc)"
          >
            Overview
          </button>
        )}
        <button
          type="button"
          data-testid="toggle-jazz-audio"
          className={`nav-util-btn ${!audioMuted ? 'active' : ''}`}
          onClick={() => setAudioMuted(!audioMuted)}
          aria-pressed={!audioMuted}
          title={audioMuted ? 'Unmute ambient jazz (M)' : 'Mute ambient jazz (M)'}
        >
          {audioMuted ? '♪ Off' : '♪ Jazz'}
        </button>
        <button
          type="button"
          data-testid="toggle-day-night"
          className="nav-util-btn"
          onClick={() => setLightingPreset(lightingPreset === 'twilight' ? 'daylight' : 'twilight')}
          aria-label={`Switch to ${lightingPreset === 'twilight' ? 'Daylight' : 'Twilight'} lighting`}
          title="Toggle Twilight / Daylight (T)"
        >
          {lightingPreset === 'twilight' ? 'Twilight' : 'Daylight'}
        </button>
        <button
          type="button"
          data-testid="toggle-settings"
          className={`nav-util-btn ${settingsOpen ? 'active' : ''}`}
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen(!settingsOpen)}
          title="Graphics quality, audio & laboratory settings"
        >
          Settings
        </button>
        <button
          type="button"
          data-testid="toggle-help"
          className={`nav-util-btn ${helpOpen ? 'active' : ''}`}
          aria-expanded={helpOpen}
          onClick={() => setHelpOpen(!helpOpen)}
          title="Navigation & interaction guide (?)"
        >
          ?
        </button>
        <button
          type="button"
          data-testid="toggle-accessible-mode"
          className="nav-util-btn nav-a11y-btn"
          onClick={() => setAccessibleMode(true)}
          title="Switch to Accessible HTML Portfolio Mode"
        >
          HTML
        </button>
      </div>
    </header>
  )
}
