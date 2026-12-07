import { useState } from 'react'
import {
  PORTFOLIO_PROJECTS,
  PORTFOLIO_PROJECTS_BY_ID,
  type ProjectCaseStudy,
  type VerifiedProjectId,
} from '../../../content/portfolioContent'

/**
 * Minimal, calm light-editorial SVG project preview thumbnails (0 KB external images).
 * Gives each project card crisp visual identity without noisy dashboards or fake telemetry.
 */
function ProjectPreviewArt({ id }: { id: VerifiedProjectId }) {
  if (id === 'quickmunch') {
    return (
      <svg viewBox="0 0 280 96" className="tahoe-proj-art" aria-hidden="true">
        <defs>
          <linearGradient id="qm-bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#e8f3ff" />
            <stop offset="100%" stopColor="#d9e7ff" />
          </linearGradient>
        </defs>
        <rect width="280" height="96" rx="10" fill="url(#qm-bg)" />
        <rect x="20" y="28" width="56" height="40" rx="8" fill="#ffffff" stroke="#b9d4fa" />
        <rect x="112" y="18" width="56" height="24" rx="7" fill="#ffffff" stroke="#9ec4f8" />
        <rect x="112" y="52" width="56" height="24" rx="7" fill="#ffffff" stroke="#9ec4f8" />
        <rect x="204" y="28" width="56" height="40" rx="8" fill="#ffffff" stroke="#b9d4fa" />
        <path d="M76 48h18v-18h18M76 48h18v16h18M168 30h18v18h18M168 64h18v-16h18" stroke="#5b95e8" strokeWidth="1.6" fill="none" />
        <circle cx="48" cy="48" r="5" fill="#2f7de1" />
        <circle cx="140" cy="30" r="4" fill="#4f8ee8" />
        <circle cx="140" cy="64" r="4" fill="#4f8ee8" />
        <circle cx="232" cy="48" r="5" fill="#2f7de1" />
      </svg>
    )
  }

  if (id === 'socialstream') {
    return (
      <svg viewBox="0 0 280 96" className="tahoe-proj-art" aria-hidden="true">
        <defs>
          <linearGradient id="ss-bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f1ecff" />
            <stop offset="100%" stopColor="#e5edff" />
          </linearGradient>
        </defs>
        <rect width="280" height="96" rx="10" fill="url(#ss-bg)" />
        <rect x="22" y="18" width="96" height="60" rx="9" fill="#ffffff" stroke="#d2c7fb" />
        <rect x="34" y="30" width="54" height="6" rx="3" fill="#7c63e6" opacity="0.7" />
        <rect x="34" y="43" width="70" height="5" rx="2.5" fill="#c7cff0" />
        <rect x="34" y="54" width="46" height="5" rx="2.5" fill="#d8ddf5" />
        <circle cx="176" cy="48" r="18" fill="#ffffff" stroke="#b9a9f8" strokeWidth="1.5" />
        <circle cx="232" cy="30" r="11" fill="#ffffff" stroke="#b9a9f8" strokeWidth="1.5" />
        <circle cx="232" cy="66" r="11" fill="#ffffff" stroke="#b9a9f8" strokeWidth="1.5" />
        <path d="M118 48h40M193 41l28-9M193 55l28 9" stroke="#7c63e6" strokeWidth="1.6" fill="none" />
        <circle cx="176" cy="48" r="5" fill="#7c63e6" />
      </svg>
    )
  }

  return (
    <svg viewBox="0 0 280 96" className="tahoe-proj-art" aria-hidden="true">
      <defs>
        <linearGradient id="dc-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#e7f8f2" />
          <stop offset="100%" stopColor="#e5f2fb" />
        </linearGradient>
      </defs>
      <rect width="280" height="96" rx="10" fill="url(#dc-bg)" />
      <rect x="24" y="24" width="54" height="48" rx="8" fill="#ffffff" stroke="#a9e2cf" />
      <rect x="113" y="24" width="54" height="48" rx="8" fill="#ffffff" stroke="#a9e2cf" />
      <rect x="202" y="24" width="54" height="48" rx="8" fill="#ffffff" stroke="#a9e2cf" />
      <path d="M78 48h35M167 48h35" stroke="#1f9d78" strokeWidth="1.8" strokeDasharray="4 3" />
      <circle cx="51" cy="48" r="6" fill="#21a37d" opacity="0.85" />
      <circle cx="140" cy="48" r="6" fill="#2b8ad9" opacity="0.85" />
      <circle cx="229" cy="48" r="6" fill="#21a37d" opacity="0.85" />
    </svg>
  )
}

function conciseSummary(p: ProjectCaseStudy): string {
  const firstSentence = p.overview.split('. ')[0]
  return firstSentence.endsWith('.') ? firstSentence : `${firstSentence}.`
}

/**
 * Simplified, Clean Recruiter-Scannable Projects App (Part 6 & Part 13)
 * - Clean project cards with minimal preview art, concise description, tech stack,
 *   key features, GitHub link, and optional clean detail view.
 * - Zero simulators, zero monitoring panels, zero fabricated metrics.
 */
export default function ProjectsApp() {
  const [detailId, setDetailId] = useState<VerifiedProjectId | null>(null)
  const detailProject = detailId ? PORTFOLIO_PROJECTS_BY_ID[detailId] : null

  if (detailProject) {
    return (
      <div className="app-scroll app-pad tahoe-proj-detail" data-testid="app-projects-detail">
        <div className="tahoe-detail-nav">
          <button
            type="button"
            className="tahoe-btn-ghost"
            data-testid="proj-back-btn"
            onClick={() => setDetailId(null)}
          >
            ← All Projects
          </button>
          <span className="tahoe-pill">{detailProject.category}</span>
        </div>

        <header className="tahoe-detail-head">
          <div>
            <h2>{detailProject.title}</h2>
            <p className="tahoe-lead">{detailProject.subtitle}</p>
          </div>
          <a
            href={detailProject.repositories[0].url}
            target="_blank"
            rel="noreferrer"
            className="tahoe-btn-primary"
          >
            View on GitHub ↗
          </a>
        </header>

        <div className="tahoe-card">
          <h3>Overview</h3>
          <p>{detailProject.overview}</p>
          <h3>Problem Solved</h3>
          <p>{detailProject.problem}</p>
        </div>

        <div className="tahoe-card">
          <h3>Key Highlights</h3>
          <ul className="tahoe-list">
            {detailProject.implementationHighlights.slice(0, 5).map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div className="tahoe-card">
          <h3>Technology Stack</h3>
          <div className="tahoe-chip-row">
            {detailProject.stack.map((tech) => (
              <span key={tech} className="tahoe-chip">
                {tech}
              </span>
            ))}
          </div>
        </div>

        <div className="tahoe-card">
          <h3>Verified Repositories</h3>
          <div className="tahoe-repo-grid">
            {detailProject.repositories.map((repo) => (
              <a key={repo.url} href={repo.url} target="_blank" rel="noreferrer" className="tahoe-repo-item">
                <strong>{repo.name} ↗</strong>
                <small>{repo.role}</small>
              </a>
            ))}
          </div>
          <p className="tahoe-footnote">{detailProject.availabilityNote}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="app-scroll app-pad" data-testid="app-projects-content">
      <div className="tahoe-section-head">
        <h2>Selected Projects</h2>
        <p>Verified backend, distributed systems, cloud infrastructure, and full-stack software projects.</p>
      </div>

      <div className="tahoe-proj-grid">
        {PORTFOLIO_PROJECTS.map((project) => (
          <article key={project.id} className="tahoe-proj-card" data-testid={`project-card-${project.id}`}>
            <ProjectPreviewArt id={project.id} />

            <div className="tahoe-proj-card-body">
              <div className="tahoe-proj-meta-row">
                <span className="tahoe-pill">{project.category}</span>
                <span className="tahoe-status-txt">{project.repositories.length} repo{project.repositories.length > 1 ? 's' : ''}</span>
              </div>

              <h3>{project.title}</h3>
              <p className="tahoe-proj-desc">{conciseSummary(project)}</p>

              <ul className="tahoe-mini-features">
                {project.implementationHighlights.slice(0, 3).map((feat) => (
                  <li key={feat}>{feat}</li>
                ))}
              </ul>

              <div className="tahoe-chip-row">
                {project.stack.slice(0, 6).map((tech) => (
                  <span key={tech} className="tahoe-chip">
                    {tech}
                  </span>
                ))}
              </div>
            </div>

            <div className="tahoe-proj-actions">
              <a
                href={project.repositories[0].url}
                target="_blank"
                rel="noreferrer"
                className="tahoe-btn-ghost"
              >
                GitHub ↗
              </a>
              <button
                type="button"
                className="tahoe-btn-primary"
                data-testid={`project-details-${project.id}`}
                onClick={() => setDetailId(project.id)}
              >
                Details
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  )
}
