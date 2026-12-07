import { useEffect, useState } from 'react'
import { useLabStore } from '../../stores/useLabStore'
import { studioAudio } from '../audio/studioAudio'
import type { CameraView, QualityPreset } from '../../experience/assets/AssetManifest'

/**
 * Restrained Settings, Audio, Navigation Guide & Optional Diagnostics Popovers
 * ----------------------------------------------------------------------------
 * Keeps technical controls tucked behind explicit triggers so the 3D studio
 * stays calm and unobstructed.
 */
export function SettingsPopover() {
  const experiencePhase = useLabStore((s) => s.experiencePhase)
  const settingsOpen = useLabStore((s) => s.settingsOpen)
  const helpOpen = useLabStore((s) => s.helpOpen)
  const diagnosticsOpen = useLabStore((s) => s.diagnosticsOpen)
  const quality = useLabStore((s) => s.quality)
  const autoQuality = useLabStore((s) => s.autoQuality)
  const lightingPreset = useLabStore((s) => s.lightingPreset)
  const reducedMotion = useLabStore((s) => s.reducedMotion)
  const audioMuted = useLabStore((s) => s.audioMuted)
  const audioVolume = useLabStore((s) => s.audioVolume)
  const doorOpen = useLabStore((s) => s.doorOpen)
  const rackDoorOpen = useLabStore((s) => s.rackDoorOpen)
  const fansRunning = useLabStore((s) => s.fansRunning)
  const steamEnabled = useLabStore((s) => s.steamEnabled)
  const perf = useLabStore((s) => s.perf)
  const dedupStats = useLabStore((s) => s.dedupStats)

  const setSettingsOpen = useLabStore((s) => s.setSettingsOpen)
  const setHelpOpen = useLabStore((s) => s.setHelpOpen)
  const setDiagnosticsOpen = useLabStore((s) => s.setDiagnosticsOpen)
  const setQuality = useLabStore((s) => s.setQuality)
  const setAutoQuality = useLabStore((s) => s.setAutoQuality)
  const setLightingPreset = useLabStore((s) => s.setLightingPreset)
  const setReducedMotion = useLabStore((s) => s.setReducedMotion)
  const setAudioMuted = useLabStore((s) => s.setAudioMuted)
  const setAudioVolume = useLabStore((s) => s.setAudioVolume)
  const setDoorOpen = useLabStore((s) => s.setDoorOpen)
  const setRackDoorOpen = useLabStore((s) => s.setRackDoorOpen)
  const setFansRunning = useLabStore((s) => s.setFansRunning)
  const setSteamEnabled = useLabStore((s) => s.setSteamEnabled)
  const setCameraView = useLabStore((s) => s.setCameraView)
  const playEntranceIntro = useLabStore((s) => s.playEntranceIntro)
  const resetAllInteractions = useLabStore((s) => s.resetAllInteractions)

  const [audioStatus, setAudioStatus] = useState(() => studioAudio.getStatus())

  useEffect(() => {
    return studioAudio.subscribe(() => setAudioStatus(studioAudio.getStatus()))
  }, [])

  if (experiencePhase !== 'ROOM_EXPLORATION' && experiencePhase !== 'DEVICE_INTERACTION') {
    return null
  }

  const qualities: QualityPreset[] = ['low', 'medium', 'high']
  const quickStations: Array<{ id: CameraView; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'workstation', label: 'Desk' },
    { id: 'infrastructure', label: 'Server Rack' },
    { id: 'bookshelf', label: 'Bookshelf' },
    { id: 'achievements', label: 'Gallery' },
    { id: 'research', label: 'Research' },
    { id: 'photoFrame', label: 'Photo' },
    { id: 'window', label: 'Window' },
  ]

  return (
    <>
      {settingsOpen && (
        <aside className="popover-panel" data-testid="settings-popover" aria-label="Laboratory settings">
          <div className="popover-head">
            <span>STUDIO SETTINGS</span>
            <button
              type="button"
              className="popover-close"
              onClick={() => setSettingsOpen(false)}
              aria-label="Close settings"
            >
              ×
            </button>
          </div>

          <div className="popover-group">
            <label>Ambient Lounge Jazz</label>
            <div className="popover-row">
              <button
                type="button"
                data-testid="toggle-studio-audio"
                className={`pop-btn ${!audioMuted ? 'active' : ''}`}
                onClick={() => setAudioMuted(!audioMuted)}
              >
                {audioMuted ? 'Muted' : 'Playing'}
              </button>
              <span className="popover-audio-pct">{Math.round(audioVolume * 100)}%</span>
            </div>
            <div className="popover-audio-vol">
              <input
                type="range"
                data-testid="audio-volume-slider"
                min="0"
                max="1"
                step="0.02"
                value={audioVolume}
                onChange={(e) => setAudioVolume(Number(e.target.value))}
                aria-label="Ambient lounge jazz volume"
              />
            </div>
            {audioStatus.hasError && audioStatus.errorMessage && (
              <p className="popover-audio-note" data-testid="audio-error-note">
                {audioStatus.errorMessage}
              </p>
            )}
          </div>

          <div className="popover-group">
            <label>Graphics Quality</label>
            <div className="popover-row">
              {qualities.map((q) => (
                <button
                  key={q}
                  type="button"
                  data-testid={`quality-${q}`}
                  className={`pop-btn ${quality === q ? 'active' : ''}`}
                  onClick={() => setQuality(q, true)}
                >
                  {q.toUpperCase()}
                </button>
              ))}
              <button
                type="button"
                className={`pop-btn ${autoQuality ? 'active' : ''}`}
                onClick={() => setAutoQuality(!autoQuality)}
              >
                Auto
              </button>
            </div>
          </div>

          <div className="popover-group">
            <label>Atmosphere &amp; Motion</label>
            <div className="popover-row">
              <button
                type="button"
                className={`pop-btn ${lightingPreset === 'twilight' ? 'active' : ''}`}
                onClick={() => setLightingPreset('twilight')}
              >
                Twilight
              </button>
              <button
                type="button"
                className={`pop-btn ${lightingPreset === 'daylight' ? 'active' : ''}`}
                onClick={() => setLightingPreset('daylight')}
              >
                Daylight
              </button>
              <button
                type="button"
                data-testid="toggle-reduced-motion"
                className={`pop-btn ${reducedMotion ? 'active' : ''}`}
                onClick={() => setReducedMotion(!reducedMotion)}
              >
                Reduced Motion
              </button>
            </div>
          </div>

          <div className="popover-group">
            <label>Direct Station Navigation</label>
            <div className="popover-row">
              {quickStations.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="pop-btn"
                  onClick={() => {
                    setCameraView(s.id)
                    setSettingsOpen(false)
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="popover-group">
            <label>Interactive Hardware</label>
            <div className="popover-row">
              <button type="button" className={`pop-btn ${doorOpen ? 'active' : ''}`} onClick={() => setDoorOpen(!doorOpen)}>
                Door
              </button>
              <button type="button" className={`pop-btn ${rackDoorOpen ? 'active' : ''}`} onClick={() => setRackDoorOpen(!rackDoorOpen)}>
                Rack Door
              </button>
              <button type="button" className={`pop-btn ${fansRunning ? 'active' : ''}`} onClick={() => setFansRunning(!fansRunning)}>
                Rack Fans
              </button>
              <button type="button" className={`pop-btn ${steamEnabled ? 'active' : ''}`} onClick={() => setSteamEnabled(!steamEnabled)}>
                Coffee Steam
              </button>
              <button
                type="button"
                className="pop-btn"
                onClick={() => {
                  setSettingsOpen(false)
                  playEntranceIntro()
                }}
              >
                Replay Entrance
              </button>
              <button type="button" className="pop-btn" onClick={resetAllInteractions}>
                Reset All
              </button>
            </div>
          </div>

          <div className="popover-group">
            <button
              type="button"
              className={`pop-btn ${diagnosticsOpen ? 'active' : ''}`}
              onClick={() => setDiagnosticsOpen(!diagnosticsOpen)}
            >
              {diagnosticsOpen ? 'Hide Telemetry Overlay' : 'Show Telemetry Overlay'}
            </button>
          </div>
        </aside>
      )}

      {helpOpen && (
        <aside className="popover-panel" data-testid="help-popover" aria-label="Interaction and keyboard guide">
          <div className="popover-head">
            <span>NAVIGATION &amp; SHORTCUTS</span>
            <button
              type="button"
              className="popover-close"
              onClick={() => setHelpOpen(false)}
              aria-label="Close guide"
            >
              ×
            </button>
          </div>
          <ul className="help-list">
            <li>
              <strong>Explore 360°:</strong> Drag anywhere in the room (or swipe horizontally on trackpad / touch) to
              look around the full laboratory; scroll vertically outside devices to glide closer or step back.
            </li>
            <li>
              <strong>Direct Click Device Switching:</strong> Click or tap directly on the 27&quot; Apple Studio Display
              or 16&quot; MacBook Pro to activate and switch screens cleanly — hovering never hijacks focus.
            </li>
            <li>
              <strong>Click objects</strong> in the room (MacBook, Studio Display, Server Rack, Bookshelf, Gallery,
              Research Desk, Chair, Coffee) to inspect or interact.
            </li>
            <li>
              <kbd>1</kbd> / <kbd>Esc</kbd> Exit / Overview · <kbd>2</kbd> MacBook · <kbd>3</kbd> Studio Display · <kbd>4</kbd> Desk
            </li>
            <li>
              <kbd>5</kbd> Server Rack · <kbd>6</kbd> Gallery · <kbd>7</kbd> Bookshelf · <kbd>8</kbd> Research · <kbd>9</kbd> Photo · <kbd>0</kbd> Window
            </li>
            <li>
              <kbd>T</kbd> Twilight / Daylight · <kbd>M</kbd> Mute / Unmute Jazz · <kbd>E</kbd> Entrance Door · <kbd>?</kbd> Guide
            </li>
            <li>
              Prefer a conventional layout? Click <strong>HTML</strong> in the top bar for Accessible Portfolio Mode.
            </li>
          </ul>
        </aside>
      )}

      {diagnosticsOpen && (
        <div className="diag-panel" data-testid="diagnostics-panel" aria-label="Performance diagnostics">
          <div className="diag-grid">
            <div>
              <label>FPS</label>
              <strong>{perf.fps.toFixed(1)}</strong>
            </div>
            <div>
              <label>p50 / p95 / p99</label>
              <strong>
                {perf.p50Ms}/{perf.p95Ms}/{perf.p99Ms}ms
              </strong>
            </div>
            <div>
              <label>Tris / Calls</label>
              <strong>
                {perf.triangles.toLocaleString()} / {perf.drawCalls}
              </strong>
            </div>
            <div>
              <label>GPU Tex ({perf.ktx2Active ? 'KTX2' : 'WebP'})</label>
              <strong>
                {perf.estTexMB} MB <small>(vs {perf.equivRgba8MB} MB RGBA8)</small>
              </strong>
            </div>
            <div>
              <label>Load / Basis</label>
              <strong>
                {perf.loadTimeMs}ms / {perf.decoderInitMs}ms
              </strong>
            </div>
            <div>
              <label>Registry</label>
              <strong>
                {dedupStats.canonicalTextures} shared ({dedupStats.texturesDisposed} freed)
              </strong>
            </div>
          </div>
          <div className="diag-gpu" title={perf.gpuRenderer}>
            {perf.gpuRenderer}
          </div>
        </div>
      )}
    </>
  )
}
