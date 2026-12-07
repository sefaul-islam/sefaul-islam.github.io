import cameraPositionsJson from '../../../content/camera-positions.json'
import interactionsJson from '../../../content/interactions.json'
import animationManifestJson from '../../../content/animation-manifest.json'
import lightingPresetsJson from '../../../content/lighting-presets.json'
import { resolveAssetUrl } from '../../utils/assetUrl'

export type CameraView =
  | 'entranceStart'
  | 'entrance'
  | 'entranceArrived'
  | 'overview'
  | 'workstation'
  | 'front'
  | 'macbook'
  | 'studioDisplay'
  | 'infrastructure'
  | 'serverRackDetail'
  | 'achievements'
  | 'achievement_01'
  | 'achievement_02'
  | 'achievement_03'
  | 'achievement_04'
  | 'achievement_05'
  | 'bookshelf'
  | 'featuredBook'
  | 'research'
  | 'researchTablet'
  | 'photoFrame'
  | 'window'

export type QualityPreset = 'low' | 'medium' | 'high'
export type LightingMode = 'basic' | 'baked_ao' | 'lightmap_hybrid'
export type LightingPresetId = 'twilight' | 'daylight'
export type ServerLedState = 'healthy' | 'processing' | 'warning' | 'unavailable'
export type ModulePriority = 'P0' | 'P1' | 'P2'

export interface CameraSpec {
  id: CameraView
  blenderCamera: string
  position: [number, number, number]
  target: [number, number, number]
  fov: number
  lensMm: number
  near: number
  far: number
  transitionDuration: number
  intermediateWaypoints: [number, number, number][]
  allowedDestinations: string[]
  allowOrbit: boolean
  notes: string
}

export interface ModuleSpec {
  id:
    | 'workstation'
    | 'architecture'
    | 'exterior'
    | 'server-rack'
    | 'bookshelf'
    | 'achievements'
    | 'research'
    | 'personal-objects'
  label: string
  url: string
  fallbackUrl: string
  priority: ModulePriority
  hasAnimations: boolean
}

export interface QualityConfig {
  dpr: [number, number]
  shadows: boolean
  shadowMapSize: number
  anisotropy: number
  envIntensity: number
  steamAllowed: boolean
  ambientSwayAllowed: boolean
}

export const QUALITY_CONFIGS: Record<QualityPreset, QualityConfig> = {
  low: {
    dpr: [0.75, 0.85],
    shadows: false,
    shadowMapSize: 512,
    anisotropy: 2,
    envIntensity: 0.55,
    steamAllowed: false,
    ambientSwayAllowed: false,
  },
  medium: {
    dpr: [1, 1.15],
    shadows: true,
    shadowMapSize: 1024,
    anisotropy: 4,
    envIntensity: 0.78,
    steamAllowed: true,
    ambientSwayAllowed: true,
  },
  high: {
    dpr: [1, 1.5],
    shadows: true,
    shadowMapSize: 2048,
    anisotropy: 8,
    envIntensity: 0.92,
    steamAllowed: true,
    ambientSwayAllowed: true,
  },
}

/**
 * Exact 3D screen surface coordinates derived from `workstation-web-prep.blend`
 * mapped to Three.js Y-up `(x, y, z)_three = (x, z, -y)_blender`.
 */
export const SCREEN_SPECS = {
  macbook: {
    center: [0.0, 0.8725, 0.04] as [number, number, number],
    rotation: [-Math.PI * (18 / 180), 0, 0] as [number, number, number],
    width: 0.3455,
    height: 0.2237,
    distanceFactor: 0.17275,
    logicalSize: { width: 800, height: 518 },
  },
  studioDisplay: {
    center: [0.0, 1.1674, -0.1229] as [number, number, number],
    rotation: [Math.PI * (2 / 180), 0, 0] as [number, number, number],
    width: 0.597,
    height: 0.3358,
    distanceFactor: 0.2332,
    logicalSize: { width: 1024, height: 576 },
  },
} as const

export const LAB_MODULES: ModuleSpec[] = [
  {
    id: 'workstation',
    label: 'Apple Workstation',
    url: resolveAssetUrl('/models/workstation.glb'),
    fallbackUrl: resolveAssetUrl('/models/phase4_test/workstation.glb'),
    priority: 'P0',
    hasAnimations: true,
  },
  {
    id: 'architecture',
    label: 'Studio Architecture',
    url: resolveAssetUrl('/models/architecture.glb'),
    fallbackUrl: resolveAssetUrl('/models/phase4_test/architecture.glb'),
    priority: 'P0',
    hasAnimations: true,
  },
  {
    id: 'exterior',
    label: 'Metropolitan Exterior',
    url: resolveAssetUrl('/models/exterior.glb'),
    fallbackUrl: resolveAssetUrl('/models/phase4_test/exterior.glb'),
    priority: 'P0',
    hasAnimations: false,
  },
  {
    id: 'server-rack',
    label: 'Homelab Server Rack',
    url: resolveAssetUrl('/models/server-rack.glb'),
    fallbackUrl: resolveAssetUrl('/models/phase4_test/server-rack.glb'),
    priority: 'P1',
    hasAnimations: true,
  },
  {
    id: 'bookshelf',
    label: 'Technical Bookshelf',
    url: resolveAssetUrl('/models/bookshelf.glb'),
    fallbackUrl: resolveAssetUrl('/models/phase4_test/bookshelf.glb'),
    priority: 'P1',
    hasAnimations: true,
  },
  {
    id: 'achievements',
    label: 'Achievement Gallery',
    url: resolveAssetUrl('/models/achievements.glb'),
    fallbackUrl: resolveAssetUrl('/models/phase4_test/achievements.glb'),
    priority: 'P2',
    hasAnimations: false,
  },
  {
    id: 'research',
    label: 'NLP Research Corner',
    url: resolveAssetUrl('/models/research.glb'),
    fallbackUrl: resolveAssetUrl('/models/phase4_test/research.glb'),
    priority: 'P2',
    hasAnimations: false,
  },
  {
    id: 'personal-objects',
    label: 'Personal Frame',
    url: resolveAssetUrl('/models/personal-objects.glb'),
    fallbackUrl: resolveAssetUrl('/models/phase4_test/personal-objects.glb'),
    priority: 'P2',
    hasAnimations: false,
  },
]

export const P0_MODULES = LAB_MODULES.filter((m) => m.priority === 'P0')
export const SUPPLEMENTARY_MODULES = LAB_MODULES.filter((m) => m.priority !== 'P0')

export const LAB_CAMERAS = cameraPositionsJson.cameras as unknown as Record<CameraView, CameraSpec>
export const LAB_ENTRANCE_SEQ = cameraPositionsJson.entranceSequence
export const LAB_INTERACTIONS = interactionsJson
export const LAB_ANIMATIONS = animationManifestJson
export const LAB_LIGHTING = lightingPresetsJson

export function getQueryFlag(name: string): string | null {
  if (typeof window === 'undefined') return null
  return new URLSearchParams(window.location.search).get(name)
}
