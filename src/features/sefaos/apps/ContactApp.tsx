import { useState } from 'react'
import { PORTFOLIO_PROFILE } from '../../../content/portfolioContent'
import { resolveAssetUrl } from '../../../utils/assetUrl'

/**
 * Ultra-Simple, Airy Contact View (Part 6 & Part 13)
 * Verified Email, GitHub, LinkedIn, and LeetCode links only.
 */
export default function ContactApp() {
  const { links, name, education, profilePhoto } = PORTFOLIO_PROFILE
  const [copied, setCopied] = useState(false)

  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(links.email)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  }

  return (
    <div className="app-scroll app-pad" data-testid="app-contact-content">
      <div className="tahoe-contact-hero">
        {profilePhoto.available && profilePhoto.url && (
          <img
            src={resolveAssetUrl(profilePhoto.url)}
            alt={profilePhoto.alt ?? name}
            className="tahoe-contact-avatar"
            width={50}
            height={50}
            decoding="async"
          />
        )}
        <div className="tahoe-section-head">
          <h2>Contact</h2>
          <p>
            Reach out to {name} ({education.location}) for software engineering opportunities or collaboration.
          </p>
        </div>
      </div>

      <div className="tahoe-contact-grid">
        <div className="tahoe-contact-card" data-testid="contact-email">
          <span className="tahoe-kicker">EMAIL</span>
          <a href={`mailto:${links.email}`} className="tahoe-contact-value">
            {links.email}
          </a>
          <div className="tahoe-contact-foot">
            <a href={`mailto:${links.email}`} className="tahoe-btn-primary compact">
              Send Email
            </a>
            <button type="button" className="tahoe-btn-ghost compact" onClick={copyEmail}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <a
          href={links.github}
          target="_blank"
          rel="noreferrer"
          className="tahoe-contact-card tahoe-contact-link"
          data-testid="contact-github"
        >
          <span className="tahoe-kicker">GITHUB</span>
          <strong className="tahoe-contact-value">github.com/sefaul-islam ↗</strong>
          <small className="tahoe-muted">QuickMunch, SocialStream, DevConnect Pro</small>
        </a>

        <a
          href={links.linkedin}
          target="_blank"
          rel="noreferrer"
          className="tahoe-contact-card tahoe-contact-link"
          data-testid="contact-linkedin"
        >
          <span className="tahoe-kicker">LINKEDIN</span>
          <strong className="tahoe-contact-value">linkedin.com/in/sefaulislam1 ↗</strong>
          <small className="tahoe-muted">Academic &amp; professional profile</small>
        </a>

        <a
          href={links.leetcode}
          target="_blank"
          rel="noreferrer"
          className="tahoe-contact-card tahoe-contact-link"
          data-testid="contact-leetcode"
        >
          <span className="tahoe-kicker">LEETCODE</span>
          <strong className="tahoe-contact-value">leetcode.com/u/Sefaul-Islam ↗</strong>
          <small className="tahoe-muted">Algorithms &amp; problem solving</small>
        </a>
      </div>
    </div>
  )
}
