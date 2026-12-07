import { useState } from 'react'
import {
  PORTFOLIO_PROFILE,
  PORTFOLIO_PROJECTS,
  PORTFOLIO_RESEARCH,
  PORTFOLIO_RESUME,
  PORTFOLIO_SKILLS,
} from '../../../content/portfolioContent'
import { resolveAssetUrl } from '../../../utils/assetUrl'

function buildPlainTextResume(): string {
  const { name, role, brandStatement, education, links } = PORTFOLIO_PROFILE
  const lines: string[] = [
    name.toUpperCase(),
    role,
    `"${brandStatement}"`,
    `${education.location} | ${links.email}`,
    `GitHub: ${links.github}`,
    `LinkedIn: ${links.linkedin}`,
    `LeetCode: ${links.leetcode}`,
    '',
    'EDUCATION',
    `${education.degree} — ${education.institution} (${education.location})`,
    `Expected Graduation: ${education.expectedGraduation}`,
    '',
    'TECHNICAL SKILLS',
    ...PORTFOLIO_SKILLS.categories.map(
      (cat) => `- ${cat.title}: ${cat.items.map((i) => i.name).join(', ')}`,
    ),
    '',
    'VERIFIED PROJECTS',
    ...PORTFOLIO_PROJECTS.map(
      (p) =>
        `- ${p.title} (${p.category}): ${p.subtitle}\n  Repositories: ${p.repositories.map((r) => r.url).join(', ')}`,
    ),
    '',
    'ONGOING RESEARCH',
    `${PORTFOLIO_RESEARCH.title} (${PORTFOLIO_RESEARCH.institution})`,
    `Status: ${PORTFOLIO_RESEARCH.status}`,
  ]
  return lines.join('\n')
}

/**
 * Simplified About Me Application with Integrated Verified PDF Résumé Preview & Download
 */
export default function AboutApp({ defaultShowResume = false }: { defaultShowResume?: boolean }) {
  const [showResumePreview, setShowResumePreview] = useState(defaultShowResume)
  const { name, role, brandStatement, supportingStatement, education, focusAreas, links, profilePhoto } =
    PORTFOLIO_PROFILE
  const resume = PORTFOLIO_RESUME
  const pdfHref = resume.pdfAvailable && resume.pdfPath ? resolveAssetUrl(resume.pdfPath) : null
  const previewImgHref =
    resume.pdfAvailable && 'previewImage' in resume && typeof resume.previewImage === 'string' && resume.previewImage
      ? resolveAssetUrl(resume.previewImage)
      : null

  const handleFallbackTxtDownload = () => {
    const blob = new Blob([buildPlainTextResume()], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'Muhammad-Sefaul-Islam-Resume-Summary.txt'
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="app-scroll app-pad tahoe-about" data-testid="app-about-content">
      {/* Clean Identity Header */}
      <header className="tahoe-profile-hero">
        {profilePhoto.available && profilePhoto.url ? (
          <img
            src={resolveAssetUrl(profilePhoto.url)}
            alt={profilePhoto.alt ?? name}
            className="tahoe-avatar-img"
            width={72}
            height={72}
            decoding="async"
          />
        ) : (
          <div className="tahoe-avatar" aria-hidden="true">
            <span>MS</span>
          </div>
        )}
        <div className="tahoe-profile-meta">
          <span className="tahoe-kicker">ABOUT ME</span>
          <h2>{name}</h2>
          <p className="tahoe-role">{role}</p>
          <p className="tahoe-tagline">{brandStatement}</p>
        </div>
      </header>

      <div className="tahoe-card">
        <p className="tahoe-body-copy">{supportingStatement}</p>
        <p className="tahoe-body-copy">{PORTFOLIO_PROFILE.philosophy[0]}</p>
      </div>

      <div className="tahoe-two-col">
        <section className="tahoe-card">
          <h3>Education</h3>
          <p className="tahoe-edu-degree">{education.degree}</p>
          <p className="tahoe-muted">{education.institution}</p>
          <p className="tahoe-muted">{education.location}</p>
          <span className="tahoe-pill">Expected Graduation: {education.expectedGraduation}</span>
        </section>

        <section className="tahoe-card">
          <h3>Engineering Interests</h3>
          <div className="tahoe-chip-row">
            {focusAreas.map((area) => (
              <span key={area} className="tahoe-chip">
                {area}
              </span>
            ))}
          </div>
        </section>
      </div>

      {/* Integrated Verified PDF Résumé Preview & Direct Download */}
      <section className="tahoe-card tahoe-resume-card" data-testid="about-resume-section">
        <div className="tahoe-resume-head">
          <div>
            <h3>Résumé</h3>
            <p className="tahoe-muted">{resume.statusMessage}</p>
          </div>
          <div className="tahoe-resume-actions">
            <button
              type="button"
              className="tahoe-btn-ghost"
              data-testid="about-resume-preview-btn"
              onClick={() => setShowResumePreview((v) => !v)}
            >
              {showResumePreview ? 'Hide Preview' : 'Preview Résumé'}
            </button>
            {pdfHref ? (
              <>
                <a
                  href={pdfHref}
                  target="_blank"
                  rel="noreferrer"
                  className="tahoe-btn-ghost"
                  data-testid="about-resume-open-pdf-btn"
                >
                  Open PDF ↗
                </a>
                <a
                  href={pdfHref}
                  download="Muhammad_Sefaul_Islam_Resume.pdf"
                  className="tahoe-btn-primary"
                  data-testid="about-resume-download-btn"
                >
                  Download PDF
                </a>
              </>
            ) : (
              <button
                type="button"
                className="tahoe-btn-primary"
                data-testid="about-resume-download-btn"
                onClick={handleFallbackTxtDownload}
              >
                Download Summary (.txt)
              </button>
            )}
          </div>
        </div>

        {showResumePreview && (
          <div className="tahoe-resume-sheet" data-testid="about-resume-preview">
            {previewImgHref ? (
              <a
                href={pdfHref ?? previewImgHref}
                target="_blank"
                rel="noreferrer"
                className="tahoe-resume-pdf-link"
                title="Open full-resolution PDF in a new tab"
              >
                <img
                  src={previewImgHref}
                  alt="Muhammad Sefaul Islam — Résumé (Page 1)"
                  className="tahoe-resume-preview-img"
                  width={1100}
                  height={1555}
                  decoding="async"
                />
              </a>
            ) : (
              <>
                <div className="tahoe-resume-sheet-top">
                  <strong>{resume.structuredSummary.name}</strong>
                  <span>{resume.structuredSummary.headline}</span>
                  <small>
                    {education.location} · {links.email}
                  </small>
                </div>

                <div className="tahoe-resume-block">
                  <h4>Education</h4>
                  <p>
                    <strong>{education.degree}</strong> — {education.institution} ({education.expectedGraduation})
                  </p>
                </div>

                <div className="tahoe-resume-block">
                  <h4>Selected Engineering Projects</h4>
                  <ul className="tahoe-list">
                    {PORTFOLIO_PROJECTS.map((p) => (
                      <li key={p.id}>
                        <strong>{p.title}</strong> — {p.subtitle}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="tahoe-resume-block">
                  <h4>Ongoing Research</h4>
                  <p>
                    {PORTFOLIO_RESEARCH.title} ({PORTFOLIO_RESEARCH.institution}) — {PORTFOLIO_RESEARCH.status}.
                  </p>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      {/* Direct Verified Profile Links */}
      <div className="tahoe-link-row">
        <a href={links.github} target="_blank" rel="noreferrer" className="tahoe-btn-ghost">
          GitHub ↗
        </a>
        <a href={links.linkedin} target="_blank" rel="noreferrer" className="tahoe-btn-ghost">
          LinkedIn ↗
        </a>
        <a href={links.leetcode} target="_blank" rel="noreferrer" className="tahoe-btn-ghost">
          LeetCode ↗
        </a>
        <a href={`mailto:${links.email}`} className="tahoe-btn-ghost">
          Email
        </a>
      </div>
    </div>
  )
}
