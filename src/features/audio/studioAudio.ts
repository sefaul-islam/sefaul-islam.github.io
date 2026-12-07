/**
 * Singleton Ambient Jazz & Subtle Studio Audio Manager (Part 3)
 * =============================================================
 * - Plays original CC0 instrumental jazz loop (`public/audio/obsidian-evening-jazz.{ogg,mp3}`)
 * - NEVER plays during the terminal boot sequence
 * - Unlocks cleanly on visitor's explicit entrance confirmation gesture (Enter / click / tap)
 * - Gradually fades in during the doorway entrance transition
 * - Loops seamlessly without restarting across device switching or SefaOS apps
 * - Persists mute & volume preferences in localStorage
 * - Prevents duplicate audio instances & handles autoplay/load failures gracefully
 * - Auto-pauses when browser tab is hidden and NEVER triggers WebGL render frames
 */

import { resolveAssetUrl } from '../../utils/assetUrl'

const AUDIO_PREFS_KEY = 'obsidian_lab_audio_prefs_v1'
const DEFAULT_VOLUME = 0.28

export interface AudioPrefs {
  muted: boolean
  volume: number
}

export interface AudioStatusSnapshot {
  initialized: boolean
  playing: boolean
  muted: boolean
  volume: number
  looping: boolean
  hasError: boolean
  errorMessage: string | null
  activeSource: string | null
  instanceCount: number
}

function loadSavedAudioPrefs(): AudioPrefs {
  try {
    if (typeof window === 'undefined') return { muted: false, volume: DEFAULT_VOLUME }
    const raw = window.localStorage.getItem(AUDIO_PREFS_KEY)
    if (!raw) return { muted: false, volume: DEFAULT_VOLUME }
    const parsed = JSON.parse(raw) as Partial<AudioPrefs>
    const volume =
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.max(0, Math.min(1, parsed.volume))
        : DEFAULT_VOLUME
    const muted = typeof parsed.muted === 'boolean' ? parsed.muted : false
    return { muted, volume }
  } catch {
    return { muted: false, volume: DEFAULT_VOLUME }
  }
}

function saveAudioPrefs(prefs: AudioPrefs) {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(prefs))
    }
  } catch {
    // Ignore restricted storage contexts
  }
}

class StudioAudioEngine {
  private audioEl: HTMLAudioElement | null = null
  private fadeInterval: number | null = null
  private prefs: AudioPrefs = loadSavedAudioPrefs()
  private enteredLab = false
  private hasError = false
  private errorMessage: string | null = null
  private activeSource: string | null = null
  private suppressFallback = false
  private instanceCount = 0
  private visibilityBound = false
  private listeners = new Set<() => void>()

  public getPrefs(): AudioPrefs {
    return { ...this.prefs }
  }

  public getStatus(): AudioStatusSnapshot {
    return {
      initialized: this.audioEl !== null,
      playing: Boolean(this.audioEl && !this.audioEl.paused && !this.audioEl.muted && !this.prefs.muted),
      muted: this.prefs.muted,
      volume: this.prefs.volume,
      looping: Boolean(this.audioEl?.loop),
      hasError: this.hasError,
      errorMessage: this.errorMessage,
      activeSource: this.activeSource,
      instanceCount: this.instanceCount,
    }
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private emit() {
    for (const cb of this.listeners) cb()
  }

  private chooseAudioSource(el: HTMLAudioElement): string {
    const canOpus = el.canPlayType('audio/ogg; codecs="opus"')
    if (canOpus === 'probably' || canOpus === 'maybe') {
      return resolveAssetUrl('/audio/obsidian-evening-jazz.ogg')
    }
    return resolveAssetUrl('/audio/obsidian-evening-jazz.mp3')
  }

  private ensureAudioElement(overrideSrc?: string): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null
    if (!this.audioEl) {
      const el = new Audio()
      el.loop = true
      el.preload = 'auto'
      el.crossOrigin = 'anonymous'
      el.volume = 0
      el.muted = this.prefs.muted

      const primarySrc = overrideSrc ?? this.chooseAudioSource(el)
      this.activeSource = primarySrc
      el.src = primarySrc
      this.instanceCount = 1

      el.addEventListener('error', () => {
        // Automatic fallback from .ogg to .mp3 before marking unavailable
        if (this.activeSource?.endsWith('.ogg') && !overrideSrc && !this.suppressFallback) {
          this.activeSource = resolveAssetUrl('/audio/obsidian-evening-jazz.mp3')
          el.src = this.activeSource
          el.load()
          if (this.enteredLab && !this.prefs.muted) {
            void this.playAndFadeIn(1400)
          }
          return
        }
        this.hasError = true
        this.errorMessage = 'Ambient audio unavailable; laboratory remains fully interactive.'
        this.clearFade()
        this.emit()
      })

      el.addEventListener('playing', () => {
        this.hasError = false
        this.errorMessage = null
        this.emit()
      })

      el.addEventListener('pause', () => {
        this.emit()
      })

      this.audioEl = el

      if (!this.visibilityBound) {
        this.visibilityBound = true
        document.addEventListener('visibilitychange', () => {
          if (!this.audioEl || !this.enteredLab) return
          if (document.hidden) {
            this.clearFade()
            this.audioEl.pause()
          } else if (!this.prefs.muted && !this.hasError) {
            void this.playAndFadeIn(900)
          }
        })
      }
    }
    return this.audioEl
  }

  private clearFade() {
    if (this.fadeInterval !== null) {
      window.clearInterval(this.fadeInterval)
      this.fadeInterval = null
    }
  }

  private fadeVolumeTo(targetVol: number, durationMs: number, onDone?: () => void) {
    const el = this.audioEl
    if (!el) return
    this.clearFade()

    const clampedTarget = Math.max(0, Math.min(1, targetVol))
    if (durationMs <= 40) {
      el.volume = clampedTarget
      onDone?.()
      return
    }

    const startVol = el.volume
    const startTs = performance.now()
    this.fadeInterval = window.setInterval(() => {
      const progress = Math.min(1, (performance.now() - startTs) / durationMs)
      // Smooth cubic ease-out curve
      const eased = 1 - Math.pow(1 - progress, 3)
      el.volume = Math.max(0, Math.min(1, startVol + (clampedTarget - startVol) * eased))
      if (progress >= 1) {
        this.clearFade()
        el.volume = clampedTarget
        onDone?.()
      }
    }, 45)
  }

  private async playAndFadeIn(fadeMs: number) {
    const el = this.ensureAudioElement()
    if (!el || this.hasError) return

    el.muted = this.prefs.muted
    if (this.prefs.muted) {
      el.volume = 0
      this.emit()
      return
    }

    try {
      // Do NOT restart playback if already playing!
      if (el.paused) {
        el.volume = 0
        await el.play()
      }
      this.fadeVolumeTo(this.prefs.volume, fadeMs)
      this.hasError = false
      this.errorMessage = null
      this.emit()
    } catch (err) {
      // Graceful browser autoplay or decode failure handling — never throws unhandled rejection
      this.hasError = true
      this.errorMessage =
        err instanceof Error ? `Audio paused by browser policy (${err.name}). Click audio control to play.` : 'Audio playback blocked.'
      this.emit()
    }
  }

  /**
   * Called strictly on explicit visitor entrance confirmation (Enter key / click / tap)
   * so audio unlocks cleanly under browser autoplay policies and fades in during the doorway reveal.
   */
  public startLaboratoryAmbience(fadeMs = 2400) {
    if (this.enteredLab && this.audioEl && !this.audioEl.paused) return
    this.enteredLab = true
    const el = this.ensureAudioElement()
    if (!el) return
    if (this.prefs.muted) {
      el.muted = true
      el.volume = 0
      this.emit()
      return
    }
    void this.playAndFadeIn(fadeMs)
  }

  public setMuted(muted: boolean) {
    this.prefs.muted = muted
    saveAudioPrefs(this.prefs)

    const el = this.audioEl
    if (muted) {
      if (el) {
        this.fadeVolumeTo(0, 260, () => {
          if (this.prefs.muted && this.audioEl) {
            this.audioEl.muted = true
            this.audioEl.pause()
            this.emit()
          }
        })
      }
      this.emit()
      return
    }

    // Unmuting: unlock & fade smoothly in if already entered laboratory (or explicitly requested)
    this.hasError = false
    this.errorMessage = null
    this.enteredLab = true
    const ready = this.ensureAudioElement()
    if (ready) {
      ready.muted = false
      void this.playAndFadeIn(650)
    }
    this.emit()
  }

  public setVolume(vol: number) {
    const clamped = Math.max(0, Math.min(1, vol))
    this.prefs.volume = clamped
    if (clamped > 0 && this.prefs.muted) {
      this.prefs.muted = false
    }
    saveAudioPrefs(this.prefs)

    if (this.audioEl && !this.prefs.muted) {
      this.audioEl.muted = false
      if (this.enteredLab && this.audioEl.paused && !this.hasError) {
        void this.playAndFadeIn(350)
      } else {
        this.fadeVolumeTo(clamped, 120)
      }
    }
    this.emit()
  }

  /** Compatibility alias for existing store/test callers */
  public setEnabled(enabled: boolean) {
    this.setMuted(!enabled)
  }

  /** Used only by automated failure-resilience tests to simulate broken audio URL cleanly. */
  public simulateAudioError(badUrl = '/audio/nonexistent-test-track.mp3') {
    this.suppressFallback = true
    this.clearFade()
    if (this.audioEl) {
      this.audioEl.pause()
      this.activeSource = badUrl
      this.audioEl.src = badUrl
      this.audioEl.load()
    } else {
      this.ensureAudioElement(badUrl)
    }
  }

  public setFansRunning(_running: boolean) {
    // Intentionally silent in the redesigned quiet jazz workspace
  }

  public playUiTick(_freq?: number) {
    // Quiet non-intrusive workspace (no artificial beep tones over ambient jazz)
  }

  public playDoorSoftCue() {
    // Jazz fades in cleanly during door opening without artificial synth tones
  }
}

export const studioAudio = new StudioAudioEngine()
