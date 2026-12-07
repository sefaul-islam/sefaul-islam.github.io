import profileData from '../../content/profile.json'
import skillsData from '../../content/skills.json'
import quickmunchData from '../../content/projects/quickmunch.json'
import socialstreamData from '../../content/projects/socialstream.json'
import devconnectData from '../../content/projects/devconnect-pro.json'
import journeyData from '../../content/journey.json'
import achievementsData from '../../content/achievements.json'
import researchData from '../../content/research.json'
import notesData from '../../content/engineering-notes/notes.json'
import photosData from '../../content/photographs/photos.json'
import resumeData from '../../content/resume/resume.json'

export type VerifiedProjectId = 'quickmunch' | 'socialstream' | 'devconnect-pro'

export interface ProjectRepository {
  name: string
  role: string
  url: string
}

export interface ProjectDecision {
  title: string
  detail: string
}

export interface ArchitectureViewSpec {
  id: 'application' | 'request-flow' | 'event-driven' | 'auth-flow' | 'infrastructure' | 'gitops'
  label: string
  description: string
}

export interface ArchitectureComponentSpec {
  id: string
  name: string
  layer: string
  x: number
  y: number
  responsibility: string
  dependencies: string[]
  communication: string
  dataOwnership: string
  auth: string
  reliability: string
  sourceFiles: Array<{ label: string; url: string }>
}

export interface ProjectCaseStudy {
  id: VerifiedProjectId
  title: string
  subtitle: string
  category: string
  status: string
  availabilityNote: string
  featured: boolean
  repositories: ProjectRepository[]
  overview: string
  problem: string
  stack: string[]
  architecturalDecisions: ProjectDecision[]
  implementationHighlights: string[]
  challenges: string[]
  tradeoffs: string[]
  deploymentApproach: string
  limitations: string[]
  lessonsLearned: string[]
  architecture?: {
    views: ArchitectureViewSpec[]
    components: ArchitectureComponentSpec[]
  }
  pipeline?: Array<{ step: string; label: string; detail: string }>
}

export const PORTFOLIO_PROFILE = profileData
export const PORTFOLIO_SKILLS = skillsData
export const PORTFOLIO_PROJECTS: ProjectCaseStudy[] = [
  quickmunchData as ProjectCaseStudy,
  socialstreamData as ProjectCaseStudy,
  devconnectData as ProjectCaseStudy,
]
export const PORTFOLIO_PROJECTS_BY_ID: Record<VerifiedProjectId, ProjectCaseStudy> = {
  quickmunch: quickmunchData as ProjectCaseStudy,
  socialstream: socialstreamData as ProjectCaseStudy,
  'devconnect-pro': devconnectData as ProjectCaseStudy,
}
export const PORTFOLIO_JOURNEY = journeyData
export const PORTFOLIO_ACHIEVEMENTS = achievementsData
export const PORTFOLIO_RESEARCH = researchData
export const PORTFOLIO_NOTES = notesData
export const PORTFOLIO_PHOTOS = photosData
export const PORTFOLIO_RESUME = resumeData
