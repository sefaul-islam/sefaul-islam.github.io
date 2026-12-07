import type { SefaAppId } from '../../stores/useLabStore'

interface AppIconProps {
  app: SefaAppId
  size?: number
  variant?: 'squircle' | 'glyph'
}

/**
 * macOS Tahoe Liquid Glass App Icons (Part 5 & Part 7)
 * ----------------------------------------------------
 * Crisp geometric glyphs with frosted specular Tahoe squircle tiles for Dock & Apps Launcher,
 * plus clean monochrome glyphs for slim window titlebars.
 */
function renderGlyph(app: SefaAppId, size: number) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  }

  switch (app) {
    case 'projects':
      return (
        <svg {...common}>
          <path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h3.8l2 2H18a2.5 2.5 0 0 1 2.5 2.5v7.5A2.5 2.5 0 0 1 18 19.5H6A2.5 2.5 0 0 1 3.5 17z" />
        </svg>
      )
    case 'about':
      return (
        <svg {...common}>
          <circle cx="12" cy="8.2" r="3.6" />
          <path d="M5.2 19.2c1.4-3.2 3.8-4.8 6.8-4.8s5.4 1.6 6.8 4.8" />
        </svg>
      )
    case 'apps':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <rect x="4" y="4" width="4.4" height="4.4" rx="1.2" opacity="0.92" />
          <rect x="9.8" y="4" width="4.4" height="4.4" rx="1.2" opacity="0.72" />
          <rect x="15.6" y="4" width="4.4" height="4.4" rx="1.2" opacity="0.92" />
          <rect x="4" y="9.8" width="4.4" height="4.4" rx="1.2" opacity="0.72" />
          <rect x="9.8" y="9.8" width="4.4" height="4.4" rx="1.2" opacity="0.95" />
          <rect x="15.6" y="9.8" width="4.4" height="4.4" rx="1.2" opacity="0.72" />
          <rect x="4" y="15.6" width="4.4" height="4.4" rx="1.2" opacity="0.92" />
          <rect x="9.8" y="15.6" width="4.4" height="4.4" rx="1.2" opacity="0.72" />
          <rect x="15.6" y="15.6" width="4.4" height="4.4" rx="1.2" opacity="0.92" />
        </svg>
      )
    case 'terminal':
      return (
        <svg {...common}>
          <path d="M5.5 8.5 10 12l-4.5 3.5" />
          <path d="M12.5 15.5h6" />
        </svg>
      )
    case 'skills':
      return (
        <svg {...common}>
          <path d="M12 3.5 4.2 7.8 12 12l7.8-4.2z" />
          <path d="M4.2 12.2 12 16.4l7.8-4.2" />
          <path d="M4.2 16.6 12 20.8l7.8-4.2" />
        </svg>
      )
    case 'research':
      return (
        <svg {...common}>
          <path d="M6.5 4h8l3.5 3.5V19a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 19V5.5A1.5 1.5 0 0 1 6.5 4z" />
          <path d="M14 4v4h4" />
          <path d="M8.5 12.5h7M8.5 16h4.5" />
        </svg>
      )
    case 'contact':
      return (
        <svg {...common}>
          <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" />
          <path d="m5 7.5 7 5.2 7-5.2" />
        </svg>
      )
  }
}

export function AppIcon({ app, size = 18, variant = 'glyph' }: AppIconProps) {
  if (variant === 'glyph') {
    return renderGlyph(app, size)
  }

  return (
    <span className={`tahoe-squircle tahoe-icon-${app}`} style={{ width: size, height: size }} aria-hidden="true">
      {renderGlyph(app, Math.round(size * 0.56))}
    </span>
  )
}
