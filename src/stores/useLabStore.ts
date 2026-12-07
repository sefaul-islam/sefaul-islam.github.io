import { create } from 'zustand'
import type { DedupStats } from '../experience/assets/MaterialRegistry'
import type {
  CameraView,
  LightingMode,
  LightingPresetId,
  QualityPreset,
  ServerLedState,
} from '../experience/assets/AssetManifest'
import {
  PORTFOLIO_PROFILE,
  PORTFOLIO_PROJECTS,
  PORTFOLIO_PROJECTS_BY_ID,
  PORTFOLIO_RESEARCH,
  PORTFOLIO_RESUME,
  PORTFOLIO_SKILLS,
  type VerifiedProjectId,
} from '../content/portfolioContent'
import { SEFA_APP_REGISTRY, SEFA_APPS_BY_ID } from '../features/sefaos/appRegistry'
import { studioAudio } from '../features/audio/studioAudio'
import { interactionController, type InteractionMode } from '../experience/interactions/interactionController'
import { buildHashForLite, parseAppRoute, type LiteSectionId } from '../utils/routing'

export type RenderMode = 'demand' | 'continuous'
export type ScreenId = 'macbook' | 'studioDisplay'

/**
 * Formal Experience Lifecycle State Machine (Part 11):
 * INITIALIZING -> TERMINAL_BOOT -> READY_TO_ENTER -> ENTRANCE_TRANSITION -> ROOM_EXPLORATION <-> DEVICE_INTERACTION
 */
export type ExperiencePhase =
  | 'INITIALIZING'
  | 'TERMINAL_BOOT'
  | 'READY_TO_ENTER'
  | 'ENTRANCE_TRANSITION'
  | 'ROOM_EXPLORATION'
  | 'DEVICE_INTERACTION'

/**
 * Strictly the 7 approved SefaOS applications (Part 6):
 * Projects, About Me, Apps, Terminal, Skills, Research, Contact.
 */
export type SefaAppId = 'projects' | 'about' | 'apps' | 'terminal' | 'skills' | 'research' | 'contact'

export type ProjectId = VerifiedProjectId

export interface WindowState {
  id: SefaAppId
  screen: ScreenId
  isOpen: boolean
  isMinimized: boolean
  isMaximized: boolean
  zIndex: number
  x: number
  y: number
  width: number
  height: number
}

export interface PerfMetrics {
  fps: number
  avgFrameMs: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  triangles: number
  drawCalls: number
  geometries: number
  textures: number
  estTexMB: number
  equivRgba8MB: number
  gpuRenderer: string
  loadTimeMs: number
  decoderInitMs: number
  renderedFrames: number
  ktx2Active: boolean
}

export interface TerminalEntry {
  cmd: string
  output: string
  links?: Array<{ label: string; url: string }>
}

export interface ModuleLoadRecord {
  status: 'pending' | 'loading' | 'loaded' | 'error'
  usedFallback?: boolean
  loadMs?: number
  error?: string
}

function shouldSkipBootFromQuery(): boolean {
  try {
    if (typeof window === 'undefined') return false
    const params = new URLSearchParams(window.location.search)
    return params.get('skipIntro') === '1'
  } catch {
    return false
  }
}

const prefersReduced =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false

/**
 * Uncluttered Default Desktop (Part 5 & Part 6):
 * ALL application windows start closed (`isOpen: false`) so visitors land on a calm,
 * airy macOS Tahoe Liquid Glass desktop and open only the apps they choose.
 */
function createInitialWindows(): Record<SefaAppId, WindowState> {
  const map = {} as Record<SefaAppId, WindowState>
  for (const app of SEFA_APP_REGISTRY) {
    const scr = app.preferredScreen
    const bounds = app.defaultBounds[scr]
    map[app.id] = {
      id: app.id,
      screen: scr,
      isOpen: false,
      isMinimized: false,
      isMaximized: false,
      zIndex: 10,
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
    }
  }
  return map
}

const INITIAL_TERMINAL: TerminalEntry[] = [
  {
    cmd: 'whoami',
    output: `${PORTFOLIO_PROFILE.name} — ${PORTFOLIO_PROFILE.role}\n"${PORTFOLIO_PROFILE.brandStatement}"`,
  },
  {
    cmd: 'help',
    output:
      'Available commands: help, about, projects, skills, research, resume, contact, github, linkedin, leetcode, clear',
  },
]

function executeTerminal(raw: string): TerminalEntry {
  const trimmed = raw.trim()
  const cmd = trimmed.toLowerCase().replace(/\s+/g, ' ')

  if (cmd === 'help') {
    return {
      cmd: trimmed,
      output: [
        'SefaOS Terminal — verified portfolio commands:',
        '  help                     Show available commands',
        '  about | whoami           Profile, education & engineering focus',
        '  projects                 List verified engineering projects',
        '  project quickmunch       QuickMunch distributed ordering backend',
        '  project socialstream     SocialStream & recommendation engine',
        '  project devconnect-pro   DevConnect Pro cloud/GitOps platform',
        '  skills                   Core engineering skills (6 categories)',
        '  research                 Ongoing UIU NLP undergraduate research',
        '  resume                   Résumé summary & PDF availability',
        '  contact                  Email, GitHub, LinkedIn & LeetCode',
        '  clear                    Clear terminal history',
      ].join('\n'),
    }
  }

  if (cmd === 'whoami' || cmd === 'about') {
    const ed = PORTFOLIO_PROFILE.education
    return {
      cmd: trimmed,
      output: [
        `${PORTFOLIO_PROFILE.name}`,
        `${ed.degree} — ${ed.institution} (${ed.location})`,
        `Expected Graduation: ${ed.expectedGraduation}`,
        '',
        `"${PORTFOLIO_PROFILE.brandStatement}"`,
        PORTFOLIO_PROFILE.supportingStatement,
        '',
        `Focus: ${PORTFOLIO_PROFILE.focusAreas.join(' · ')}`,
      ].join('\n'),
    }
  }

  if (cmd === 'skills') {
    return {
      cmd: trimmed,
      output: PORTFOLIO_SKILLS.categories
        .map((c) => `[${c.title}]\n  ${c.items.map((i) => i.name).join(' · ')}`)
        .join('\n\n'),
    }
  }

  if (cmd === 'projects') {
    return {
      cmd: trimmed,
      output: PORTFOLIO_PROJECTS.map(
        (p, idx) =>
          `${idx + 1}. ${p.title} (${p.category})\n   ${p.subtitle}\n   Stack: ${p.stack.slice(0, 6).join(', ')}`,
      ).join('\n\n'),
      links: PORTFOLIO_PROJECTS.map((p) => ({ label: p.title, url: p.repositories[0].url })),
    }
  }

  if (cmd === 'project quickmunch' || cmd === 'quickmunch') {
    const p = PORTFOLIO_PROJECTS_BY_ID.quickmunch
    return {
      cmd: trimmed,
      output: `${p.title} — ${p.subtitle}\n\n${p.overview}\n\nStack: ${p.stack.join(', ')}`,
      links: p.repositories.map((r) => ({ label: r.name, url: r.url })),
    }
  }

  if (cmd === 'project socialstream' || cmd === 'socialstream') {
    const p = PORTFOLIO_PROJECTS_BY_ID.socialstream
    return {
      cmd: trimmed,
      output: `${p.title} — ${p.subtitle}\n\n${p.overview}\n\nStack: ${p.stack.join(', ')}`,
      links: p.repositories.map((r) => ({ label: r.name, url: r.url })),
    }
  }

  if (cmd === 'project devconnect-pro' || cmd === 'project devconnect' || cmd === 'devconnect') {
    const p = PORTFOLIO_PROJECTS_BY_ID['devconnect-pro']
    return {
      cmd: trimmed,
      output: `${p.title} — ${p.subtitle}\n\n${p.overview}\n\nStack: ${p.stack.join(', ')}`,
      links: p.repositories.map((r) => ({ label: r.name, url: r.url })),
    }
  }

  if (cmd === 'research') {
    return {
      cmd: trimmed,
      output: [
        PORTFOLIO_RESEARCH.title,
        PORTFOLIO_RESEARCH.institution,
        `Status: ${PORTFOLIO_RESEARCH.status}`,
        '',
        PORTFOLIO_RESEARCH.problemStatement,
        '',
        `Note: ${PORTFOLIO_RESEARCH.observedPreliminaryStatus}`,
      ].join('\n'),
    }
  }

  if (cmd === 'resume') {
    const s = PORTFOLIO_RESUME.structuredSummary
    const ed = s.education[0]
    return {
      cmd: trimmed,
      output: [
        s.name,
        s.headline,
        ed ? `${ed.degree} — ${ed.institution} (${ed.timeline})` : '',
        '',
        `PDF Status: ${PORTFOLIO_RESUME.pdfAvailable ? 'Verified PDF available in About Me.' : PORTFOLIO_RESUME.statusMessage}`,
      ].join('\n'),
    }
  }

  if (cmd === 'contact') {
    const l = PORTFOLIO_PROFILE.links
    return {
      cmd: trimmed,
      output: `Email:    ${l.email}\nGitHub:   ${l.github}\nLinkedIn: ${l.linkedin}\nLeetCode: ${l.leetcode}`,
      links: [
        { label: 'Email', url: `mailto:${l.email}` },
        { label: 'GitHub', url: l.github },
        { label: 'LinkedIn', url: l.linkedin },
        { label: 'LeetCode', url: l.leetcode },
      ],
    }
  }

  if (cmd === 'github') {
    return {
      cmd: trimmed,
      output: `GitHub: ${PORTFOLIO_PROFILE.links.github}`,
      links: [{ label: 'github.com/sefaul-islam', url: PORTFOLIO_PROFILE.links.github }],
    }
  }

  if (cmd === 'linkedin') {
    return {
      cmd: trimmed,
      output: `LinkedIn: ${PORTFOLIO_PROFILE.links.linkedin}`,
      links: [{ label: 'linkedin.com/in/sefaulislam1', url: PORTFOLIO_PROFILE.links.linkedin }],
    }
  }

  if (cmd === 'leetcode') {
    return {
      cmd: trimmed,
      output: `LeetCode: ${PORTFOLIO_PROFILE.links.leetcode}`,
      links: [{ label: 'leetcode.com/u/Sefaul-Islam', url: PORTFOLIO_PROFILE.links.leetcode }],
    }
  }

  return {
    cmd: trimmed,
    output: `Command not found: "${trimmed}". Type "help" to see available portfolio commands.`,
  }
}

export interface LabState {
  // Formal Experience Lifecycle FSM (Part 11)
  experiencePhase: ExperiencePhase

  // Navigation, interaction ownership & persistent scene view
  cameraView: CameraView
  interactionMode: InteractionMode
  activeDevice: ScreenId | null
  lastDeviceSwitchSource: 'click' | 'keyboard' | null
  isTransitioning: boolean
  hoveredPart: string | null
  selectedObject: string | null
  activeInteraction: string | null

  // Entrance & loading lifecycle
  p0Loaded: boolean
  allModulesLoaded: boolean
  moduleStates: Record<string, ModuleLoadRecord>
  retryCounter: number
  loadStartTime: number
  introCompleted: boolean
  introPlaying: boolean
  introRequestId: number

  // UI overlays & modes
  accessibleMode: boolean
  liteSection: LiteSectionId
  liteExpandResume: boolean
  webglUnavailable: boolean
  webglErrorMessage: string | null
  helpOpen: boolean
  settingsOpen: boolean
  diagnosticsOpen: boolean

  // Graphics quality, lighting & ambient jazz audio
  quality: QualityPreset
  autoQuality: boolean
  lightingMode: LightingMode
  lightingPreset: LightingPresetId
  renderMode: RenderMode
  reducedMotion: boolean
  audioMuted: boolean
  audioEnabled: boolean
  audioVolume: number

  // Physical laboratory interactions
  doorOpen: boolean
  macbookOpen: boolean
  screenAwake: boolean
  rackDoorOpen: boolean
  serverLedState: ServerLedState
  fansRunning: boolean
  activeBook: number | null
  activeAchievement: number | null
  photoSlideIndex: number
  chairSwivelTarget: number
  steamEnabled: boolean

  // SefaOS Dual-Screen Window Manager & App State
  windows: Record<SefaAppId, WindowState>
  topZIndex: number
  activeAppByScreen: Record<ScreenId, SefaAppId | null>
  launcherOpen: boolean
  toastMessage: string | null
  selectedProject: ProjectId
  terminalHistory: TerminalEntry[]
  openApps: Record<SefaAppId, boolean>
  activeApp: SefaAppId | null

  // Telemetry & deduplication stats
  dedupStats: DedupStats
  perf: PerfMetrics

  // Lifecycle Actions
  beginTerminalBoot: () => void
  markReadyToEnter: () => void
  confirmEnterLaboratory: () => void
  playEntranceIntro: () => void
  skipEntranceIntro: () => void
  completeEntranceIntro: () => void

  // Navigation & Interaction Actions
  setCameraView: (view: CameraView) => void
  setInteractionMode: (mode: InteractionMode) => void
  focusDevice: (device: ScreenId, source?: 'click' | 'keyboard') => void
  exitDeviceFocus: (opts?: { keepCameraPose?: boolean }) => void
  setIsTransitioning: (flag: boolean) => void
  setHoveredPart: (part: string | null) => void
  setSelectedObject: (obj: string | null) => void

  // Loading Actions
  setModuleState: (id: string, rec: ModuleLoadRecord) => void
  markP0Loaded: () => void
  markAllModulesLoaded: () => void
  retryFailedAssets: () => void

  // Overlay & Preferences Actions
  setAccessibleMode: (flag: boolean, opts?: { section?: LiteSectionId; expandResume?: boolean; syncHash?: boolean }) => void
  setLiteSection: (section: LiteSectionId, expandResume?: boolean) => void
  syncRouteFromLocation: () => void
  setWebglUnavailable: (flag: boolean, message?: string) => void
  setHelpOpen: (open: boolean) => void
  setSettingsOpen: (open: boolean) => void
  setDiagnosticsOpen: (open: boolean) => void

  setQuality: (q: QualityPreset, manual?: boolean) => void
  setAutoQuality: (enabled: boolean) => void
  setLightingMode: (m: LightingMode) => void
  setLightingPreset: (preset: LightingPresetId) => void
  setRenderMode: (r: RenderMode) => void
  setReducedMotion: (flag: boolean) => void
  setAudioMuted: (muted: boolean) => void
  setAudioEnabled: (enabled: boolean) => void
  setAudioVolume: (vol: number) => void

  // Physical Laboratory Object Actions
  setDoorOpen: (open: boolean) => void
  setMacbookOpen: (open: boolean) => void
  setScreenAwake: (awake: boolean) => void
  setRackDoorOpen: (open: boolean) => void
  setServerLedState: (state: ServerLedState) => void
  setFansRunning: (running: boolean) => void
  setActiveBook: (idx: number | null) => void
  setActiveAchievement: (idx: number | null) => void
  cyclePhotoSlide: () => void
  setPhotoSlideIndex: (idx: number) => void
  setChairSwivelTarget: (deg: number) => void
  setSteamEnabled: (enabled: boolean) => void
  resetAllInteractions: () => void

  // SefaOS Window Manager Actions
  openApp: (app: SefaAppId, opts?: { screen?: ScreenId; focusCamera?: boolean; projectId?: ProjectId }) => void
  closeApp: (app: SefaAppId) => void
  minimizeApp: (app: SefaAppId) => void
  restoreApp: (app: SefaAppId, screen?: ScreenId) => void
  toggleMaximizeApp: (app: SefaAppId) => void
  focusApp: (app: SefaAppId) => void
  moveWindow: (app: SefaAppId, x: number, y: number) => void
  setLauncherOpen: (open: boolean) => void
  notify: (message: string | null) => void
  setActiveApp: (app: SefaAppId) => void
  selectProject: (id: ProjectId, openOnStudio?: boolean) => void
  runTerminalCommand: (rawCmd: string) => void

  setDedupStats: (stats: DedupStats) => void
  updatePerf: (partial: Partial<PerfMetrics>) => void
}

function buildOpenAppsMap(windows: Record<SefaAppId, WindowState>): Record<SefaAppId, boolean> {
  const out = {} as Record<SefaAppId, boolean>
  for (const app of SEFA_APP_REGISTRY) {
    out[app.id] = windows[app.id].isOpen
  }
  return out
}

const skipBootQuery = shouldSkipBootFromQuery()
const initialWindows = createInitialWindows()
const savedAudioPrefs = studioAudio.getPrefs()
const initialRoute =
  typeof window !== 'undefined'
    ? parseAppRoute(window.location.hash, window.location.search)
    : { liteMode: false, section: 'about' as LiteSectionId, expandResume: false }

export const useLabStore = create<LabState>((set, get) => ({
  experiencePhase: 'INITIALIZING',
  cameraView: skipBootQuery ? 'overview' : 'entranceStart',
  interactionMode: 'explore',
  activeDevice: null,
  lastDeviceSwitchSource: null,
  isTransitioning: false,
  hoveredPart: null,
  selectedObject: null,
  activeInteraction: null,

  p0Loaded: false,
  allModulesLoaded: false,
  moduleStates: {},
  retryCounter: 0,
  loadStartTime: typeof performance !== 'undefined' ? performance.now() : 0,
  introCompleted: skipBootQuery,
  introPlaying: false,
  introRequestId: 0,

  accessibleMode: initialRoute.liteMode,
  liteSection: initialRoute.section,
  liteExpandResume: initialRoute.expandResume,
  webglUnavailable: false,
  webglErrorMessage: null,
  helpOpen: false,
  settingsOpen: false,
  diagnosticsOpen:
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('diag') === '1',

  quality: typeof window !== 'undefined' && window.innerWidth < 768 ? 'medium' : 'high',
  autoQuality: true,
  lightingMode: 'lightmap_hybrid',
  lightingPreset: 'twilight',
  renderMode: 'demand',
  reducedMotion: prefersReduced,
  audioMuted: savedAudioPrefs.muted,
  audioEnabled: !savedAudioPrefs.muted,
  audioVolume: savedAudioPrefs.volume,

  doorOpen: false,
  macbookOpen: true,
  screenAwake: true,
  rackDoorOpen: false,
  serverLedState: 'healthy',
  fansRunning: false,
  activeBook: null,
  activeAchievement: null,
  photoSlideIndex: 0,
  chairSwivelTarget: 0,
  steamEnabled: true,

  windows: initialWindows,
  topZIndex: 14,
  activeAppByScreen: {
    macbook: null,
    studioDisplay: null,
  },
  launcherOpen: false,
  toastMessage: null,
  selectedProject: 'quickmunch',
  terminalHistory: INITIAL_TERMINAL,
  openApps: buildOpenAppsMap(initialWindows),
  activeApp: null,

  dedupStats: {
    activeOwners: 0,
    canonicalMaterials: 0,
    canonicalTextures: 0,
    materialsReplaced: 0,
    texturesDisposed: 0,
    savedEstMB: 0,
    sharedMaterialNames: [],
    sharedTextureKeys: [],
  },
  perf: {
    fps: 0,
    avgFrameMs: 0,
    p50Ms: 0,
    p95Ms: 0,
    p99Ms: 0,
    triangles: 0,
    drawCalls: 0,
    geometries: 0,
    textures: 0,
    estTexMB: 0,
    equivRgba8MB: 0,
    gpuRenderer: 'detecting...',
    loadTimeMs: 0,
    decoderInitMs: 0,
    renderedFrames: 0,
    ktx2Active: false,
  },

  beginTerminalBoot: () =>
    set((s) => {
      if (s.experiencePhase !== 'INITIALIZING') return s
      if (skipBootQuery) {
        return s.p0Loaded
          ? { experiencePhase: 'ROOM_EXPLORATION', introCompleted: true, cameraView: 'overview' }
          : s
      }
      return { experiencePhase: 'TERMINAL_BOOT' }
    }),

  markReadyToEnter: () =>
    set((s) => {
      if (!s.p0Loaded) return s
      if (s.experiencePhase !== 'INITIALIZING' && s.experiencePhase !== 'TERMINAL_BOOT') return s
      return { experiencePhase: 'READY_TO_ENTER' }
    }),

  confirmEnterLaboratory: () => {
    const s = get()
    // Strictly guard against duplicate triggers (Enter + click / double-tap)
    if (s.experiencePhase !== 'READY_TO_ENTER' || !s.p0Loaded) return

    // Unlock ambient jazz synchronously inside explicit user gesture (Part 3)
    studioAudio.startLaboratoryAmbience(2400)

    if (s.reducedMotion) {
      set({
        experiencePhase: 'ROOM_EXPLORATION',
        introPlaying: false,
        introCompleted: true,
        doorOpen: true,
        cameraView: 'entranceArrived',
      })
      return
    }

    // Reveal closed walnut entrance door first, then CameraController swings door open and glides inside
    set((prev) => ({
      experiencePhase: 'ENTRANCE_TRANSITION',
      introPlaying: true,
      introCompleted: false,
      doorOpen: false,
      cameraView: 'entranceStart',
      introRequestId: prev.introRequestId + 1,
    }))
  },

  playEntranceIntro: () => {
    studioAudio.startLaboratoryAmbience(1800)
    set((s) => ({
      experiencePhase: 'ENTRANCE_TRANSITION',
      introPlaying: true,
      introCompleted: false,
      activeDevice: null,
      interactionMode: 'transition',
      doorOpen: false,
      cameraView: 'entranceStart',
      introRequestId: s.introRequestId + 1,
    }))
  },

  skipEntranceIntro: () =>
    set({
      experiencePhase: 'ROOM_EXPLORATION',
      introPlaying: false,
      introCompleted: true,
      isTransitioning: false,
      interactionMode: 'explore',
      doorOpen: true,
      cameraView: 'entranceArrived',
    }),

  completeEntranceIntro: () =>
    set({
      experiencePhase: 'ROOM_EXPLORATION',
      introPlaying: false,
      introCompleted: true,
      isTransitioning: false,
      interactionMode: 'explore',
      doorOpen: true,
      cameraView: 'entranceArrived',
    }),

  setCameraView: (view) =>
    set((s) => {
      const nextDevice: ScreenId | null =
        view === 'macbook' && s.macbookOpen && s.screenAwake
          ? 'macbook'
          : view === 'studioDisplay' && s.screenAwake
            ? 'studioDisplay'
            : null
      const inLab =
        s.experiencePhase === 'ROOM_EXPLORATION' ||
        s.experiencePhase === 'DEVICE_INTERACTION' ||
        skipBootQuery
      const nextPhase: ExperiencePhase = nextDevice
        ? 'DEVICE_INTERACTION'
        : inLab
          ? 'ROOM_EXPLORATION'
          : s.experiencePhase
      return {
        cameraView: view,
        activeDevice: nextDevice,
        experiencePhase: nextPhase,
        interactionMode: nextDevice ? 'deviceFocus' : 'explore',
        launcherOpen: false,
        introPlaying: view === 'entranceStart' ? s.introPlaying : false,
        introCompleted: view !== 'entranceStart' ? true : s.introCompleted,
      }
    }),

  setInteractionMode: (interactionMode) => set({ interactionMode }),

  focusDevice: (device, source = 'click') =>
    set((s) => ({
      experiencePhase: 'DEVICE_INTERACTION',
      activeDevice: device,
      lastDeviceSwitchSource: source,
      cameraView: device,
      interactionMode: 'deviceFocus',
      launcherOpen: false,
      helpOpen: false,
      settingsOpen: false,
      screenAwake: true,
      macbookOpen: device === 'macbook' ? true : s.macbookOpen,
      introPlaying: false,
      introCompleted: true,
    })),

  exitDeviceFocus: (opts) => {
    if (opts?.keepCameraPose) {
      interactionController.suppressNextPresetTransition = true
    }
    set((s) => ({
      experiencePhase:
        s.experiencePhase === 'DEVICE_INTERACTION' || s.experiencePhase === 'ROOM_EXPLORATION'
          ? 'ROOM_EXPLORATION'
          : s.experiencePhase,
      activeDevice: null,
      interactionMode: 'explore',
      launcherOpen: false,
      cameraView: 'overview',
    }))
  },

  setIsTransitioning: (isTransitioning) =>
    set((s) => ({
      isTransitioning,
      interactionMode: isTransitioning
        ? 'transition'
        : s.launcherOpen || s.helpOpen || s.settingsOpen
          ? 'modal'
          : s.activeDevice
            ? 'deviceFocus'
            : 'explore',
    })),

  setHoveredPart: (hoveredPart) => set({ hoveredPart }),
  setSelectedObject: (selectedObject) => set({ selectedObject }),

  setModuleState: (id, rec) =>
    set((s) => ({
      moduleStates: { ...s.moduleStates, [id]: rec },
    })),

  markP0Loaded: () =>
    set((s) => {
      const nextLoadMs = s.perf.loadTimeMs || Math.round(performance.now() - s.loadStartTime)
      if (skipBootQuery) {
        return {
          p0Loaded: true,
          experiencePhase: 'ROOM_EXPLORATION',
          introCompleted: true,
          cameraView: 'overview',
          perf: { ...s.perf, loadTimeMs: nextLoadMs },
        }
      }
      return {
        p0Loaded: true,
        experiencePhase: s.experiencePhase === 'INITIALIZING' ? 'TERMINAL_BOOT' : s.experiencePhase,
        perf: { ...s.perf, loadTimeMs: nextLoadMs },
      }
    }),

  markAllModulesLoaded: () => set({ allModulesLoaded: true }),
  retryFailedAssets: () => set((s) => ({ retryCounter: s.retryCounter + 1 })),

  setAccessibleMode: (accessibleMode, opts) => {
    const nextSection = opts?.section ?? get().liteSection
    const nextExpand = opts?.expandResume ?? false
    if (typeof window !== 'undefined' && opts?.syncHash !== false) {
      const targetHash = accessibleMode ? buildHashForLite(nextSection, nextExpand) : '#/'
      if (window.location.hash !== targetHash) {
        window.history.pushState(null, '', `${window.location.pathname}${window.location.search}${targetHash}`)
      }
    }
    set({
      accessibleMode,
      liteSection: nextSection,
      liteExpandResume: nextExpand,
    })
  },
  setLiteSection: (liteSection, expandResume = false) => {
    if (typeof window !== 'undefined') {
      const targetHash = buildHashForLite(liteSection, expandResume)
      if (window.location.hash !== targetHash) {
        window.history.pushState(null, '', `${window.location.pathname}${window.location.search}${targetHash}`)
      }
    }
    set({ accessibleMode: true, liteSection, liteExpandResume: expandResume })
  },
  syncRouteFromLocation: () => {
    if (typeof window === 'undefined') return
    const parsed = parseAppRoute(window.location.hash, window.location.search)
    set((s) => ({
      accessibleMode: s.webglUnavailable ? true : parsed.liteMode,
      liteSection: parsed.section,
      liteExpandResume: parsed.expandResume,
    }))
  },
  setWebglUnavailable: (webglUnavailable, msg) =>
    set({
      webglUnavailable,
      webglErrorMessage: msg ?? null,
      accessibleMode: webglUnavailable ? true : undefined,
    }),
  setHelpOpen: (helpOpen) =>
    set((s) => ({
      helpOpen,
      settingsOpen: false,
      interactionMode: helpOpen ? 'modal' : s.activeDevice ? 'deviceFocus' : 'explore',
    })),
  setSettingsOpen: (settingsOpen) =>
    set((s) => ({
      settingsOpen,
      helpOpen: false,
      interactionMode: settingsOpen ? 'modal' : s.activeDevice ? 'deviceFocus' : 'explore',
    })),
  setDiagnosticsOpen: (diagnosticsOpen) => set({ diagnosticsOpen }),

  setQuality: (quality, manual = true) =>
    set((s) => ({
      quality,
      autoQuality: manual ? false : s.autoQuality,
    })),
  setAutoQuality: (autoQuality) => set({ autoQuality }),
  setLightingMode: (lightingMode) => set({ lightingMode }),
  setLightingPreset: (lightingPreset) => set({ lightingPreset }),
  setRenderMode: (renderMode) => set({ renderMode }),
  setReducedMotion: (reducedMotion) => set({ reducedMotion }),

  setAudioMuted: (audioMuted) => {
    studioAudio.setMuted(audioMuted)
    set({ audioMuted, audioEnabled: !audioMuted })
  },
  setAudioEnabled: (enabled) => {
    studioAudio.setMuted(!enabled)
    set({ audioMuted: !enabled, audioEnabled: enabled })
  },
  setAudioVolume: (audioVolume) => {
    const clamped = Math.max(0, Math.min(1, audioVolume))
    studioAudio.setVolume(clamped)
    const prefs = studioAudio.getPrefs()
    set({ audioVolume: prefs.volume, audioMuted: prefs.muted, audioEnabled: !prefs.muted })
  },

  setDoorOpen: (doorOpen) => set({ doorOpen, activeInteraction: doorOpen ? 'entrance_door' : null }),
  setMacbookOpen: (macbookOpen) =>
    set((s) => ({
      macbookOpen,
      screenAwake: macbookOpen ? s.screenAwake : false,
      activeDevice: !macbookOpen && s.activeDevice === 'macbook' ? null : s.activeDevice,
      experiencePhase:
        !macbookOpen && s.activeDevice === 'macbook' ? 'ROOM_EXPLORATION' : s.experiencePhase,
      interactionMode: !macbookOpen && s.activeDevice === 'macbook' ? 'explore' : s.interactionMode,
      activeInteraction: 'macbook_pro',
    })),
  setScreenAwake: (screenAwake) =>
    set((s) => ({
      screenAwake,
      activeDevice: !screenAwake ? null : s.activeDevice,
      experiencePhase: !screenAwake && s.activeDevice ? 'ROOM_EXPLORATION' : s.experiencePhase,
      interactionMode: !screenAwake ? 'explore' : s.interactionMode,
      activeInteraction: 'macbook_pro',
    })),
  setRackDoorOpen: (rackDoorOpen) =>
    set({ rackDoorOpen, activeInteraction: rackDoorOpen ? 'server_rack_door' : null }),
  setServerLedState: (serverLedState) => set({ serverLedState, activeInteraction: 'server_rack_telemetry' }),
  setFansRunning: (fansRunning) =>
    set({ fansRunning, activeInteraction: fansRunning ? 'server_rack_telemetry' : null }),
  setActiveBook: (activeBook) =>
    set({ activeBook, activeInteraction: activeBook ? 'bookshelf_featured' : null }),
  setActiveAchievement: (activeAchievement) =>
    set({ activeAchievement, activeInteraction: activeAchievement ? 'achievements_gallery' : null }),
  cyclePhotoSlide: () =>
    set((s) => ({ photoSlideIndex: (s.photoSlideIndex + 1) % 3, activeInteraction: 'photo_frame' })),
  setPhotoSlideIndex: (photoSlideIndex) => set({ photoSlideIndex: ((photoSlideIndex % 3) + 3) % 3 }),
  setChairSwivelTarget: (chairSwivelTarget) => set({ chairSwivelTarget, activeInteraction: 'embody_chair' }),
  setSteamEnabled: (steamEnabled) => set({ steamEnabled }),

  resetAllInteractions: () => {
    const cleanWindows = createInitialWindows()
    set({
      experiencePhase: 'ROOM_EXPLORATION',
      selectedObject: null,
      activeInteraction: null,
      activeDevice: null,
      interactionMode: 'explore',
      launcherOpen: false,
      doorOpen: false,
      macbookOpen: true,
      screenAwake: true,
      rackDoorOpen: false,
      serverLedState: 'healthy',
      fansRunning: false,
      activeBook: null,
      activeAchievement: null,
      photoSlideIndex: 0,
      chairSwivelTarget: 0,
      steamEnabled: true,
      introPlaying: false,
      cameraView: 'overview',
      windows: cleanWindows,
      openApps: buildOpenAppsMap(cleanWindows),
      activeAppByScreen: { macbook: null, studioDisplay: null },
      activeApp: null,
    })
  },

  openApp: (app, opts) =>
    set((s) => {
      const def = SEFA_APPS_BY_ID[app]
      const targetScreen: ScreenId =
        opts?.screen ??
        (s.cameraView === 'macbook' || s.cameraView === 'studioDisplay' ? s.cameraView : def.preferredScreen)
      const prevWin = s.windows[app]
      const bounds = def.defaultBounds[targetScreen]
      const nextZ = s.topZIndex + 1
      const movedScreen = prevWin.screen !== targetScreen
      const updatedWin: WindowState = {
        ...prevWin,
        screen: targetScreen,
        isOpen: true,
        isMinimized: false,
        zIndex: nextZ,
        x: movedScreen || !prevWin.isOpen ? bounds.x : prevWin.x,
        y: movedScreen || !prevWin.isOpen ? bounds.y : prevWin.y,
        width: movedScreen || !prevWin.isOpen ? bounds.width : prevWin.width,
        height: movedScreen || !prevWin.isOpen ? bounds.height : prevWin.height,
      }
      const nextWindows = { ...s.windows, [app]: updatedWin }
      const nextView = opts?.focusCamera ? targetScreen : s.cameraView
      const nextDevice: ScreenId | null = opts?.focusCamera ? targetScreen : s.activeDevice
      return {
        windows: nextWindows,
        openApps: buildOpenAppsMap(nextWindows),
        topZIndex: nextZ,
        activeApp: app,
        activeAppByScreen: { ...s.activeAppByScreen, [targetScreen]: app },
        selectedProject: opts?.projectId ?? s.selectedProject,
        launcherOpen: false,
        macbookOpen: targetScreen === 'macbook' ? true : s.macbookOpen,
        screenAwake: true,
        cameraView: nextView,
        activeDevice: nextDevice,
        experiencePhase: nextDevice ? 'DEVICE_INTERACTION' : s.experiencePhase,
        interactionMode: nextDevice ? 'deviceFocus' : s.interactionMode,
      }
    }),

  closeApp: (app) =>
    set((s) => {
      const cur = s.windows[app]
      const nextWindows: Record<SefaAppId, WindowState> = {
        ...s.windows,
        [app]: { ...cur, isOpen: false, isMinimized: false, isMaximized: false },
      }
      const sameScreenVisible = Object.values(nextWindows)
        .filter((w) => w.screen === cur.screen && w.isOpen && !w.isMinimized)
        .sort((a, b) => b.zIndex - a.zIndex)
      const nextScreenActive = sameScreenVisible[0]?.id ?? null
      const anyOpen = Object.values(nextWindows)
        .filter((w) => w.isOpen && !w.isMinimized)
        .sort((a, b) => b.zIndex - a.zIndex)
      return {
        windows: nextWindows,
        openApps: buildOpenAppsMap(nextWindows),
        activeAppByScreen: { ...s.activeAppByScreen, [cur.screen]: nextScreenActive },
        activeApp: anyOpen[0]?.id ?? null,
      }
    }),

  minimizeApp: (app) =>
    set((s) => {
      const cur = s.windows[app]
      if (!cur.isOpen) return s
      const nextWindows: Record<SefaAppId, WindowState> = {
        ...s.windows,
        [app]: { ...cur, isMinimized: true },
      }
      const remaining = Object.values(nextWindows)
        .filter((w) => w.screen === cur.screen && w.isOpen && !w.isMinimized)
        .sort((a, b) => b.zIndex - a.zIndex)
      return {
        windows: nextWindows,
        activeAppByScreen: { ...s.activeAppByScreen, [cur.screen]: remaining[0]?.id ?? null },
      }
    }),

  restoreApp: (app, screen) => {
    get().openApp(app, screen ? { screen } : undefined)
  },

  toggleMaximizeApp: (app) =>
    set((s) => {
      const cur = s.windows[app]
      const nextZ = s.topZIndex + 1
      return {
        topZIndex: nextZ,
        activeApp: app,
        activeAppByScreen: { ...s.activeAppByScreen, [cur.screen]: app },
        windows: {
          ...s.windows,
          [app]: { ...cur, isMaximized: !cur.isMaximized, isMinimized: false, zIndex: nextZ },
        },
      }
    }),

  focusApp: (app) =>
    set((s) => {
      const cur = s.windows[app]
      if (!cur.isOpen) return s
      const nextZ = s.topZIndex + 1
      return {
        topZIndex: nextZ,
        activeApp: app,
        activeAppByScreen: { ...s.activeAppByScreen, [cur.screen]: app },
        windows: {
          ...s.windows,
          [app]: { ...cur, isMinimized: false, zIndex: nextZ },
        },
      }
    }),

  moveWindow: (app, x, y) =>
    set((s) => {
      const cur = s.windows[app]
      return {
        windows: {
          ...s.windows,
          [app]: { ...cur, x, y },
        },
      }
    }),

  setLauncherOpen: (launcherOpen) =>
    set((s) => ({
      launcherOpen,
      interactionMode: launcherOpen ? 'modal' : s.activeDevice ? 'deviceFocus' : 'explore',
    })),

  notify: (toastMessage) => set({ toastMessage }),
  setActiveApp: (app) => get().focusApp(app),

  selectProject: (selectedProject, openOnStudio = false) => {
    set({ selectedProject })
    if (openOnStudio) {
      get().openApp('projects', { screen: 'studioDisplay', projectId: selectedProject })
    }
  },

  runTerminalCommand: (rawCmd) => {
    const trimmed = rawCmd.trim()
    if (!trimmed) return
    const lc = trimmed.toLowerCase().replace(/\s+/g, ' ')
    if (lc === 'clear') {
      set({ terminalHistory: [] })
      return
    }
    const entry = executeTerminal(trimmed)
    set((s) => ({
      terminalHistory: [...s.terminalHistory.slice(-24), entry],
    }))
  },

  setDedupStats: (dedupStats) => set({ dedupStats }),
  updatePerf: (partial) => set((s) => ({ perf: { ...s.perf, ...partial } })),
}))

// Bind centralized interaction controller to the live Zustand store once
interactionController.bindStore({
  getSnapshot: () => {
    const s = useLabStore.getState()
    return {
      experiencePhase: s.experiencePhase,
      cameraView: s.cameraView,
      activeDevice: s.activeDevice,
      isTransitioning: s.isTransitioning,
      introPlaying: s.introPlaying,
      accessibleMode: s.accessibleMode,
      helpOpen: s.helpOpen,
      settingsOpen: s.settingsOpen,
      launcherOpen: s.launcherOpen,
      macbookOpen: s.macbookOpen,
      screenAwake: s.screenAwake,
    }
  },
  focusDevice: (d, src) => useLabStore.getState().focusDevice(d, src),
  exitDeviceFocus: (opts) => useLabStore.getState().exitDeviceFocus(opts),
  setCameraView: (v) => useLabStore.getState().setCameraView(v as CameraView),
  setHelpOpen: (o) => useLabStore.getState().setHelpOpen(o),
  setSettingsOpen: (o) => useLabStore.getState().setSettingsOpen(o),
  setLauncherOpen: (o) => useLabStore.getState().setLauncherOpen(o),
  skipEntranceIntro: () => useLabStore.getState().skipEntranceIntro(),
})
