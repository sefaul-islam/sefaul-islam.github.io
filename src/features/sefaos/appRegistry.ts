import type { SefaAppId } from '../../stores/useLabStore'

export interface SefaAppDefinition {
  id: SefaAppId
  label: string
  shortLabel: string
  description: string
  preferredScreen: 'macbook' | 'studioDisplay'
  defaultBounds: {
    macbook: { x: number; y: number; width: number; height: number }
    studioDisplay: { x: number; y: number; width: number; height: number }
  }
}

/**
 * Strictly the 7 Approved SefaOS Applications (Part 6)
 * ----------------------------------------------------
 * Logical workspace safe bounds:
 * - MacBook Pro 16" (800×518 screen -> ~800×432 workspace)
 * - Studio Display 27" (1024×576 screen -> ~1024×490 workspace)
 */
export const SEFA_APP_REGISTRY: SefaAppDefinition[] = [
  {
    id: 'projects',
    label: 'Projects',
    shortLabel: 'Projects',
    description: 'Selected software & backend engineering work',
    preferredScreen: 'studioDisplay',
    defaultBounds: {
      macbook: { x: 20, y: 10, width: 760, height: 388 },
      studioDisplay: { x: 36, y: 14, width: 952, height: 432 },
    },
  },
  {
    id: 'about',
    label: 'About Me',
    shortLabel: 'About Me',
    description: 'Background, education, interests & résumé',
    preferredScreen: 'macbook',
    defaultBounds: {
      macbook: { x: 24, y: 10, width: 752, height: 388 },
      studioDisplay: { x: 92, y: 16, width: 840, height: 430 },
    },
  },
  {
    id: 'apps',
    label: 'Apps',
    shortLabel: 'Apps',
    description: 'Launchpad for all SefaOS applications',
    preferredScreen: 'macbook',
    defaultBounds: {
      macbook: { x: 88, y: 20, width: 624, height: 368 },
      studioDisplay: { x: 182, y: 34, width: 660, height: 394 },
    },
  },
  {
    id: 'terminal',
    label: 'Terminal',
    shortLabel: 'Terminal',
    description: 'Interactive portfolio command line',
    preferredScreen: 'macbook',
    defaultBounds: {
      macbook: { x: 34, y: 14, width: 732, height: 382 },
      studioDisplay: { x: 122, y: 22, width: 780, height: 422 },
    },
  },
  {
    id: 'skills',
    label: 'Skills',
    shortLabel: 'Skills',
    description: 'Core languages, backend, cloud & AI stack',
    preferredScreen: 'macbook',
    defaultBounds: {
      macbook: { x: 24, y: 10, width: 752, height: 388 },
      studioDisplay: { x: 64, y: 16, width: 896, height: 430 },
    },
  },
  {
    id: 'research',
    label: 'Research',
    shortLabel: 'Research',
    description: 'Ongoing UIU NLP undergraduate thesis',
    preferredScreen: 'studioDisplay',
    defaultBounds: {
      macbook: { x: 28, y: 12, width: 744, height: 386 },
      studioDisplay: { x: 84, y: 16, width: 856, height: 430 },
    },
  },
  {
    id: 'contact',
    label: 'Contact',
    shortLabel: 'Contact',
    description: 'Email, GitHub, LinkedIn & LeetCode',
    preferredScreen: 'macbook',
    defaultBounds: {
      macbook: { x: 86, y: 22, width: 628, height: 364 },
      studioDisplay: { x: 172, y: 36, width: 680, height: 392 },
    },
  },
]

export const SEFA_APPS_BY_ID: Record<SefaAppId, SefaAppDefinition> = SEFA_APP_REGISTRY.reduce(
  (acc, item) => {
    acc[item.id] = item
    return acc
  },
  {} as Record<SefaAppId, SefaAppDefinition>,
)
