import { useLabStore } from '../../stores/useLabStore'
import type { CameraView } from '../../experience/assets/AssetManifest'
import {
  PORTFOLIO_ACHIEVEMENTS,
  PORTFOLIO_NOTES,
  PORTFOLIO_PHOTOS,
  PORTFOLIO_PROJECTS_BY_ID,
  PORTFOLIO_RESEARCH,
} from '../../content/portfolioContent'

/**
 * Environmental Storytelling Cards & Contextual Controls
 * ------------------------------------------------------
 * Connects physical stations in the 3D laboratory directly to canonical
 * portfolio content and the 7 approved SefaOS applications.
 */
export function ContextHint() {
  const experiencePhase = useLabStore((s) => s.experiencePhase)
  const hoveredPart = useLabStore((s) => s.hoveredPart)
  const cameraView = useLabStore((s) => s.cameraView)
  const rackDoorOpen = useLabStore((s) => s.rackDoorOpen)
  const fansRunning = useLabStore((s) => s.fansRunning)
  const serverLedState = useLabStore((s) => s.serverLedState)
  const activeBook = useLabStore((s) => s.activeBook)
  const macbookOpen = useLabStore((s) => s.macbookOpen)
  const screenAwake = useLabStore((s) => s.screenAwake)
  const photoSlideIndex = useLabStore((s) => s.photoSlideIndex)
  const lightingPreset = useLabStore((s) => s.lightingPreset)
  const steamEnabled = useLabStore((s) => s.steamEnabled)

  const setCameraView = useLabStore((s) => s.setCameraView)
  const setRackDoorOpen = useLabStore((s) => s.setRackDoorOpen)
  const setFansRunning = useLabStore((s) => s.setFansRunning)
  const setServerLedState = useLabStore((s) => s.setServerLedState)
  const setActiveBook = useLabStore((s) => s.setActiveBook)
  const setMacbookOpen = useLabStore((s) => s.setMacbookOpen)
  const setScreenAwake = useLabStore((s) => s.setScreenAwake)
  const cyclePhotoSlide = useLabStore((s) => s.cyclePhotoSlide)
  const setPhotoSlideIndex = useLabStore((s) => s.setPhotoSlideIndex)
  const setLightingPreset = useLabStore((s) => s.setLightingPreset)
  const setSteamEnabled = useLabStore((s) => s.setSteamEnabled)
  const openApp = useLabStore((s) => s.openApp)

  if (experiencePhase !== 'ROOM_EXPLORATION' || cameraView === 'macbook' || cameraView === 'studioDisplay') {
    return null
  }

  const cycleLed = () => {
    const order = ['healthy', 'processing', 'warning', 'unavailable'] as const
    const idx = order.indexOf(serverLedState)
    setServerLedState(order[(idx + 1) % order.length])
  }

  // 1. Homelab Server Rack -> QuickMunch Project
  if (cameraView === 'infrastructure' || cameraView === 'serverRackDetail') {
    const qm = PORTFOLIO_PROJECTS_BY_ID.quickmunch
    return (
      <>
        <aside className="story-card" data-testid="story-card-infrastructure" aria-label="Homelab infrastructure story">
          <span className="app-kicker">HOMELAB INFRASTRUCTURE</span>
          <h3>QuickMunch Cloud &amp; k3s Stack</h3>
          <p>{qm.deploymentApproach}</p>
          <div className="story-card-actions">
            <button
              type="button"
              className="app-btn-primary compact"
              onClick={() => openApp('projects', { screen: 'studioDisplay', focusCamera: true, projectId: 'quickmunch' })}
            >
              Open Projects in SefaOS
            </button>
          </div>
        </aside>

        <div className="context-pill" role="region" aria-label="Infrastructure controls">
          <span className="context-title">Homelab Rack</span>
          <button
            type="button"
            className={`ctx-btn ${rackDoorOpen ? 'active' : ''}`}
            onClick={() => setRackDoorOpen(!rackDoorOpen)}
          >
            {rackDoorOpen ? 'Close Door' : 'Open Door'}
          </button>
          <button
            type="button"
            className={`ctx-btn ${fansRunning ? 'active' : ''}`}
            onClick={() => setFansRunning(!fansRunning)}
          >
            Fans: {fansRunning ? 'On' : 'Off'}
          </button>
          <button type="button" className="ctx-btn" onClick={cycleLed}>
            LEDs: {serverLedState}
          </button>
          <button
            type="button"
            className="ctx-btn"
            onClick={() => setCameraView(cameraView === 'infrastructure' ? 'serverRackDetail' : 'infrastructure')}
          >
            {cameraView === 'infrastructure' ? 'Inspect Interior' : 'Rack Overview'}
          </button>
        </div>
      </>
    )
  }

  // 2. Technical Bookshelf -> Skills & Focus Areas
  if (cameraView === 'bookshelf' || cameraView === 'featuredBook') {
    const activeTopic =
      PORTFOLIO_NOTES.topics.find((t) => t.bookIndex === (activeBook ?? 1)) ?? PORTFOLIO_NOTES.topics[0]
    return (
      <>
        <aside className="story-card" data-testid="story-card-bookshelf" aria-label="Featured book notes">
          <span className="app-kicker">TECHNICAL LIBRARY · VOLUME 0{activeTopic.bookIndex}</span>
          <h3>{activeTopic.title}</h3>
          <p>{activeTopic.notes[0].body}</p>
          <div className="story-card-actions">
            <button
              type="button"
              className="app-btn-primary compact"
              onClick={() => openApp('skills', { screen: 'macbook', focusCamera: true })}
            >
              View Skills in SefaOS
            </button>
          </div>
        </aside>

        <div className="context-pill" role="region" aria-label="Featured book controls">
          <span className="context-title">Technical Library</span>
          {PORTFOLIO_NOTES.topics.map((topic) => (
            <button
              key={topic.bookIndex}
              type="button"
              data-testid={`shelf-book-${topic.bookIndex}`}
              className={`ctx-btn ${activeBook === topic.bookIndex ? 'active' : ''}`}
              onClick={() => {
                const next = activeBook === topic.bookIndex ? null : topic.bookIndex
                setActiveBook(next)
                if (next !== null) setCameraView('featuredBook')
              }}
            >
              0{topic.bookIndex} {topic.spineLabel}
            </button>
          ))}
          <button type="button" className="ctx-btn" onClick={() => setCameraView('photoFrame')}>
            Photo Frame
          </button>
        </div>
      </>
    )
  }

  // 3. Achievement Gallery -> Verified Milestones & About Me
  if (cameraView === 'achievements' || cameraView.startsWith('achievement_')) {
    const activeNum = cameraView.startsWith('achievement_0') ? Number(cameraView.slice(-1)) : 3
    const frame =
      PORTFOLIO_ACHIEVEMENTS.frames.find((f) => f.frameIndex === activeNum) ?? PORTFOLIO_ACHIEVEMENTS.frames[0]

    return (
      <>
        <aside className="story-card" data-testid="story-card-achievement" aria-label="Achievement frame details">
          <span className="app-kicker">
            GALLERY FRAME 0{frame.frameIndex} · {frame.date}
          </span>
          <h3>{frame.title}</h3>
          <p>{frame.description}</p>
          <p className="story-muted">{frame.status}</p>
          <div className="story-card-actions">
            <button
              type="button"
              className="app-btn-primary compact"
              onClick={() => openApp('about', { screen: 'macbook', focusCamera: true })}
            >
              Open About Me
            </button>
            {frame.evidence.url && (
              <a
                href={frame.evidence.url}
                target="_blank"
                rel="noreferrer"
                className="app-btn-secondary compact"
              >
                {frame.evidence.label} ↗
              </a>
            )}
          </div>
        </aside>

        <div className="context-pill" role="region" aria-label="Achievement gallery frames">
          <span className="context-title">Milestones</span>
          {PORTFOLIO_ACHIEVEMENTS.frames.map((f) => {
            const cid = f.cameraState as CameraView
            return (
              <button
                key={f.id}
                type="button"
                data-testid={`gallery-frame-0${f.frameIndex}`}
                className={`ctx-btn ${cameraView === cid ? 'active' : ''}`}
                onClick={() => setCameraView(cameraView === cid ? 'achievements' : cid)}
              >
                0{f.frameIndex}
              </button>
            )
          })}
        </div>
      </>
    )
  }

  // 4. Research Corner -> UIU NLP Thesis
  if (cameraView === 'research' || cameraView === 'researchTablet') {
    return (
      <>
        <aside className="story-card" data-testid="story-card-research" aria-label="UIU NLP Research summary">
          <span className="app-kicker">ONGOING UIU THESIS · PRELIMINARY</span>
          <h3>Financial Numerical Hallucinations</h3>
          <p>{PORTFOLIO_RESEARCH.hypotheses[1].statement}</p>
          <div className="story-card-actions">
            <button
              type="button"
              className="app-btn-primary compact"
              onClick={() => openApp('research', { screen: 'studioDisplay', focusCamera: true })}
            >
              Open Research in SefaOS
            </button>
          </div>
        </aside>

        <div className="context-pill" role="region" aria-label="Research corner controls">
          <span className="context-title">UIU NLP Research</span>
          <button
            type="button"
            className={`ctx-btn ${cameraView === 'research' ? 'active' : ''}`}
            onClick={() => setCameraView('research')}
          >
            Board
          </button>
          <button
            type="button"
            className={`ctx-btn ${cameraView === 'researchTablet' ? 'active' : ''}`}
            onClick={() => setCameraView('researchTablet')}
          >
            Hypothesis Tablet
          </button>
        </div>
      </>
    )
  }

  // 5. Digital Photo Frame
  if (cameraView === 'photoFrame') {
    const slide = PORTFOLIO_PHOTOS.slides[photoSlideIndex] ?? PORTFOLIO_PHOTOS.slides[0]
    return (
      <>
        <aside className="story-card" data-testid="story-card-photo" aria-label="Digital photo frame caption">
          <span className="app-kicker">
            DIGITAL PHOTO FRAME · 0{photoSlideIndex + 1} / 0{PORTFOLIO_PHOTOS.slides.length}
          </span>
          <h3>{slide.title}</h3>
          <p>{slide.caption}</p>
          <p className="story-muted">
            {slide.isPlaceholder
              ? 'Placeholder active — awaiting genuine owner-supplied EXIF-stripped photography.'
              : slide.date}
          </p>
        </aside>

        <div className="context-pill" role="region" aria-label="Photo frame controls">
          <span className="context-title">Archive Slot 0{photoSlideIndex + 1}</span>
          <button type="button" className="ctx-btn" onClick={() => setPhotoSlideIndex(photoSlideIndex - 1)}>
            Prev
          </button>
          <button type="button" className="ctx-btn" data-testid="photo-next-btn" onClick={cyclePhotoSlide}>
            Next Slide
          </button>
          <button type="button" className="ctx-btn" onClick={() => setCameraView('bookshelf')}>
            Back to Shelf
          </button>
        </div>
      </>
    )
  }

  // 6. Panoramic Window -> Atmosphere Control
  if (cameraView === 'window') {
    return (
      <>
        <aside className="story-card" data-testid="story-card-window" aria-label="Studio atmosphere controls">
          <span className="app-kicker">STUDIO ATMOSPHERE</span>
          <h3>{lightingPreset === 'twilight' ? 'Twilight Studio Evening' : 'Architectural Daylight'}</h3>
          <p>
            Swaps Cycles-baked KTX2 indirect lightmaps, exterior metropolitan skyline textures, HDRI rotation, and key
            directional angle with zero texture memory leaks.
          </p>
          <div className="story-card-actions">
            <button
              type="button"
              className="app-btn-primary compact"
              onClick={() => setLightingPreset(lightingPreset === 'twilight' ? 'daylight' : 'twilight')}
            >
              Switch to {lightingPreset === 'twilight' ? 'Daylight' : 'Twilight'}
            </button>
          </div>
        </aside>

        <div className="context-pill" role="region" aria-label="Window atmosphere controls">
          <span className="context-title">Panoramic Window</span>
          <button
            type="button"
            className={`ctx-btn ${lightingPreset === 'twilight' ? 'active' : ''}`}
            onClick={() => setLightingPreset('twilight')}
          >
            Twilight
          </button>
          <button
            type="button"
            className={`ctx-btn ${lightingPreset === 'daylight' ? 'active' : ''}`}
            onClick={() => setLightingPreset('daylight')}
          >
            Daylight
          </button>
        </div>
      </>
    )
  }

  // 7. Apple Workstation Desk Controls
  if (cameraView === 'workstation') {
    return (
      <div className="context-pill" role="region" aria-label="Workstation controls">
        <span className="context-title">Workstation</span>
        <button type="button" className="ctx-btn" onClick={() => setCameraView('macbook')}>
          MacBook SefaOS
        </button>
        <button type="button" className="ctx-btn" onClick={() => setCameraView('studioDisplay')}>
          Studio Display
        </button>
        <button
          type="button"
          className={`ctx-btn ${!macbookOpen ? 'active' : ''}`}
          onClick={() => setMacbookOpen(!macbookOpen)}
        >
          {macbookOpen ? 'Close Lid' : 'Open Lid'}
        </button>
        <button
          type="button"
          className={`ctx-btn ${!screenAwake ? 'active' : ''}`}
          onClick={() => setScreenAwake(!screenAwake)}
        >
          {screenAwake ? 'Sleep Screens' : 'Wake Screens'}
        </button>
        <button
          type="button"
          className={`ctx-btn ${steamEnabled ? 'active' : ''}`}
          onClick={() => setSteamEnabled(!steamEnabled)}
        >
          Coffee Steam
        </button>
      </div>
    )
  }

  if (hoveredPart) {
    return (
      <div className="context-pill context-hover-only" role="status" aria-live="polite">
        <span className="context-dot" />
        <span>Click to interact: {hoveredPart}</span>
      </div>
    )
  }

  return null
}
