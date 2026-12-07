import { PORTFOLIO_SKILLS } from '../../../content/portfolioContent'

/**
 * Clean 6-Category Skills View (Part 6 & Part 13)
 * - Exact 6 categories: Programming Languages, Backend Engineering, Frontend Engineering,
 *   Databases, Cloud & DevOps, AI & Research.
 * - Zero fake proficiency percentages or progress bars.
 */
export default function SkillsApp() {
  return (
    <div className="app-scroll app-pad" data-testid="app-skills-content">
      <div className="tahoe-section-head">
        <h2>Skills</h2>
        <p>Core technologies and tools used across audited software projects and academic research.</p>
      </div>

      <div className="tahoe-skills-grid">
        {PORTFOLIO_SKILLS.categories.map((cat) => (
          <section key={cat.id} className="tahoe-card tahoe-skill-card" data-testid={`skill-cat-${cat.id}`}>
            <h3>{cat.title}</h3>
            <p className="tahoe-muted">{cat.summary}</p>
            <div className="tahoe-chip-row">
              {cat.items.map((item) => (
                <span key={item.name} className="tahoe-chip">
                  {item.name}
                </span>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
