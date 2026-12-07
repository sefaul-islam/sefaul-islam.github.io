import { PORTFOLIO_RESEARCH } from '../../../content/portfolioContent'

/**
 * Concise, Readable Academic Research Summary (Part 6 & Part 13)
 * - Title, problem, concise description, methodology summary, ongoing status & honesty note.
 * - Zero fabricated results, publications, or dense chart dashboards.
 */
export default function ResearchApp() {
  return (
    <div className="app-scroll app-pad tahoe-research" data-testid="app-research-content">
      <div className="tahoe-section-head">
        <span className="tahoe-pill">{PORTFOLIO_RESEARCH.status}</span>
        <h2>{PORTFOLIO_RESEARCH.title}</h2>
        <p>{PORTFOLIO_RESEARCH.institution}</p>
      </div>

      <section className="tahoe-card">
        <h3>Problem &amp; Focus</h3>
        <p className="tahoe-body-copy">{PORTFOLIO_RESEARCH.problemStatement}</p>
        <p className="tahoe-body-copy">{PORTFOLIO_RESEARCH.motivation}</p>
      </section>

      <section className="tahoe-card">
        <h3>Methodology Summary</h3>
        <ul className="tahoe-list">
          {PORTFOLIO_RESEARCH.experimentalSetup.map((item) => (
            <li key={item}>{item}</li>
          ))}
          {PORTFOLIO_RESEARCH.evaluationMethodology.slice(0, 3).map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section className="tahoe-card">
        <h3>Hypotheses Under Investigation</h3>
        <ul className="tahoe-list">
          {PORTFOLIO_RESEARCH.hypotheses.map((h) => (
            <li key={h.id}>
              <strong>{h.label}:</strong> {h.statement}
            </li>
          ))}
        </ul>
      </section>

      <div className="tahoe-notice" role="note">
        <strong>Ongoing Academic Status:</strong> {PORTFOLIO_RESEARCH.observedPreliminaryStatus}
      </div>
    </div>
  )
}
