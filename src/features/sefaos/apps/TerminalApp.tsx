import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useLabStore } from '../../../stores/useLabStore'

const AUTOCOMPLETE_COMMANDS = [
  'help',
  'whoami',
  'about',
  'projects',
  'project quickmunch',
  'project socialstream',
  'project devconnect-pro',
  'skills',
  'research',
  'resume',
  'contact',
  'github',
  'linkedin',
  'leetcode',
  'clear',
]

const QUICK_COMMANDS = ['help', 'about', 'projects', 'skills', 'research', 'resume', 'contact', 'clear']

/**
 * Focused Developer Terminal App (Part 6)
 * Keeps a classic dark terminal interior inside the light Tahoe Liquid Glass window chrome.
 */
export default function TerminalApp() {
  const terminalHistory = useLabStore((s) => s.terminalHistory)
  const runTerminalCommand = useLabStore((s) => s.runTerminalCommand)

  const [input, setInput] = useState('')
  const [cmdLog, setCmdLog] = useState<string[]>([])
  const [historyIdx, setHistoryIdx] = useState<number>(-1)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [terminalHistory])

  // Only reset accidental Chromium focus-scroll on outer CSS3D wrappers — NEVER on SefaOS scroll containers!
  const resetCss3dWrapperScroll = (el: HTMLElement | null) => {
    const sefaRoot = el?.closest('[data-sefaos-surface="true"]')
    let p = sefaRoot?.parentElement ?? null
    while (p) {
      if (p.scrollTop !== 0) p.scrollTop = 0
      if (p.scrollLeft !== 0) p.scrollLeft = 0
      p = p.parentElement
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = input.trim()
    if (!trimmed) return
    setCmdLog((prev) => [trimmed, ...prev.slice(0, 29)])
    setHistoryIdx(-1)
    runTerminalCommand(trimmed)
    setInput('')
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (cmdLog.length === 0) return
      const nextIdx = Math.min(cmdLog.length - 1, historyIdx + 1)
      setHistoryIdx(nextIdx)
      setInput(cmdLog[nextIdx])
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (historyIdx <= 0) {
        setHistoryIdx(-1)
        setInput('')
      } else {
        const nextIdx = historyIdx - 1
        setHistoryIdx(nextIdx)
        setInput(cmdLog[nextIdx])
      }
    } else if (e.key === 'Tab') {
      e.preventDefault()
      const q = input.trim().toLowerCase()
      if (!q) return
      const match = AUTOCOMPLETE_COMMANDS.find((c) => c.startsWith(q))
      if (match) setInput(match)
    }
  }

  return (
    <div
      className="sefaos-terminal-shell"
      data-testid="app-terminal-content"
      onClick={() => inputRef.current?.focus()}
    >
      <div className="sefaos-terminal-quickbar" aria-label="Quick terminal commands">
        {QUICK_COMMANDS.map((cmd) => (
          <button
            key={cmd}
            type="button"
            className="term-quick-btn"
            onClick={(e) => {
              e.stopPropagation()
              runTerminalCommand(cmd)
            }}
          >
            {cmd}
          </button>
        ))}
      </div>

      <div ref={scrollRef} className="sefaos-terminal-body" role="log" aria-live="polite">
        {terminalHistory.map((item, idx) => (
          <div key={idx} className="sefaos-term-block">
            <div className="sefaos-term-cmd">
              <span className="sefaos-prompt">sefa@laboratory:~$</span> {item.cmd}
            </div>
            <pre className="sefaos-term-out">{item.output}</pre>
            {item.links && item.links.length > 0 && (
              <div className="sefaos-term-links">
                {item.links.map((lk) => (
                  <a
                    key={lk.url}
                    href={lk.url}
                    target={lk.url.startsWith('mailto:') ? undefined : '_blank'}
                    rel={lk.url.startsWith('mailto:') ? undefined : 'noreferrer'}
                  >
                    ↗ {lk.label}
                  </a>
                ))}
              </div>
            )}
          </div>
        ))}

        <form onSubmit={onSubmit} className="sefaos-term-form">
          <span className="sefaos-prompt">sefa@laboratory:~$</span>
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            onFocus={(e) => resetCss3dWrapperScroll(e.currentTarget)}
            placeholder="Type help, projects, skills, research..."
            aria-label="SefaOS Terminal Input"
            spellCheck={false}
            autoComplete="off"
          />
        </form>
      </div>
    </div>
  )
}
