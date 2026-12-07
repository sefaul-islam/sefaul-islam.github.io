from pathlib import Path
#!/usr/bin/env python3
"""
The Obsidian Lab — Original Ambient Jazz Trio Audio Generator
=============================================================
Composes and renders a warm, original, royalty-free instrumental lounge jazz
loop specifically created for The Obsidian Lab (CC0 1.0 / Original Ownership).

Musical design (72 BPM, 16-bar AABA form = 53.3333 s exact seamless loop):
  - Warm Felt / Rhodes electric jazz piano (rich 9th & 13th chord voicings,
    rolled note spread, velocity-sensitive low-pass warmth, delicate top melody)
  - Warm plucked upright acoustic bass (walking 4/4 swing bassline, round body
    resonance, soft finger transient)
  - Subtle brushed jazz drums (soft filtered pink-noise brush sweeps on 2 & 4,
    feathered warm ride shimmer, whisper-light kick on beat 1)
  - Circular wrap-around stereo studio room reverb so bar 16 flows seamlessly
    into bar 1 with zero click or gap.

Outputs compressed web-ready files via ffmpeg:
  - public/audio/obsidian-evening-jazz.ogg  (Opus 64 kbps — primary)
  - public/audio/obsidian-evening-jazz.mp3  (MP3 96 kbps — Safari/fallback)
"""

import math
import os
import subprocess
import tempfile
import wave
import numpy as np

SR = 44100
BPM = 72.0
BEAT_SEC = 60.0 / BPM          # 0.833333 s
BAR_SEC = BEAT_SEC * 4.0       # 3.333333 s
NUM_BARS = 16
LOOP_SEC = BAR_SEC * NUM_BARS  # 53.333333 s
N_SAMPLES = int(round(LOOP_SEC * SR))

rng = np.random.default_rng(202702)


def midi_to_hz(note: float) -> float:
    return 440.0 * (2.0 ** ((note - 69.0) / 12.0))


def add_circular(buf: np.ndarray, start_idx: int, sig: np.ndarray, pan: float = 0.0) -> None:
    """Mix mono signal into stereo buffer with equal-power pan and seamless modulo wrap."""
    n = len(sig)
    if n == 0:
        return
    theta = (pan + 1.0) * math.pi * 0.25
    gl = math.cos(theta)
    gr = math.sin(theta)
    idx = (start_idx + np.arange(n)) % N_SAMPLES
    buf[0, idx] += sig * gl
    buf[1, idx] += sig * gr


def synth_felt_piano(midi: float, dur_sec: float, velocity: float = 0.55) -> np.ndarray:
    """Warm felt/Rhodes hybrid jazz piano voice with mellow tine sheen and soft hammer attack."""
    n = int(round(dur_sec * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = midi_to_hz(midi)

    # Gentle pitch warmth (micro detune choir)
    attack = 1.0 - np.exp(-t / 0.014)
    decay1 = np.exp(-t / (1.55 + max(0.0, (72 - midi) * 0.03)))
    decay2 = np.exp(-t / 0.52)
    decay3 = np.exp(-t / 0.14)
    release = np.clip((dur_sec - t) / 0.12, 0.0, 1.0)

    # Soft Rhodes FM bell + warm wooden felt fundamental
    fm_mod = 0.35 * velocity * np.exp(-t / 0.18) * np.sin(2.0 * math.pi * f0 * 2.0 * t)
    h1 = np.sin(2.0 * math.pi * f0 * t + fm_mod) * decay1
    h2 = 0.34 * np.sin(2.0 * math.pi * f0 * 2.001 * t + 0.4) * decay2
    h3 = 0.14 * np.sin(2.0 * math.pi * f0 * 3.0 * t) * decay3
    h4 = 0.045 * np.sin(2.0 * math.pi * f0 * 4.0 * t) * np.exp(-t / 0.09)

    # Subtle felt hammer thump (low-frequency micro noise)
    thump = np.sin(2.0 * math.pi * 115.0 * t) * np.exp(-t / 0.018) * 0.06

    sig = (h1 + h2 + h3 + h4 + thump) * attack * release * velocity * 0.14
    return sig


def synth_upright_bass(midi: float, dur_sec: float, velocity: float = 0.65) -> np.ndarray:
    """Round plucked acoustic upright bass with subtle wooden body resonance."""
    n = int(round(dur_sec * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = midi_to_hz(midi)

    # Slight downward finger-pluck pitch settle (+1.2% -> 0% in 25ms)
    freq_env = f0 * (1.0 + 0.011 * np.exp(-t / 0.022))
    phase = 2.0 * math.pi * np.cumsum(freq_env) / SR

    attack = 1.0 - np.exp(-t / 0.011)
    decay = np.exp(-t / 0.88)
    release = np.clip((dur_sec - t) / 0.06, 0.0, 1.0)

    body = (
        1.00 * np.sin(phase) * decay
        + 0.46 * np.sin(2.0 * phase + 0.2) * np.exp(-t / 0.44)
        + 0.16 * np.sin(3.0 * phase) * np.exp(-t / 0.18)
        + 0.05 * np.sin(4.0 * phase) * np.exp(-t / 0.07)
    )
    return body * attack * release * velocity * 0.24


def one_pole_lp(x: np.ndarray, cutoff_hz: float) -> np.ndarray:
    rc = 1.0 / (2.0 * math.pi * cutoff_hz)
    dt = 1.0 / SR
    a = dt / (rc + dt)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc += a * (x[i] - acc)
        y[i] = acc
    return y


def synth_brush_swish(dur_sec: float, gain: float = 0.032, bright: bool = False) -> np.ndarray:
    """Soft jazz snare brush sweep / subtle ride whisper using shaped noise."""
    n = int(round(dur_sec * SR))
    t = np.arange(n, dtype=np.float64) / SR
    white = rng.standard_normal(n)
    # Approximate warm band-shaped brush texture
    lp_hi = one_pole_lp(white, 5600.0 if bright else 3400.0)
    lp_lo = one_pole_lp(lp_hi, 1400.0 if bright else 650.0)
    band = lp_hi - lp_lo
    env = (1.0 - np.exp(-t / (0.008 if bright else 0.045))) * np.exp(-t / (0.095 if bright else 0.19))
    return band * env * gain


def synth_soft_kick() -> np.ndarray:
    """Whisper-light feathered jazz bass drum."""
    n = int(round(0.24 * SR))
    t = np.arange(n, dtype=np.float64) / SR
    freq = 54.0 + 48.0 * np.exp(-t / 0.025)
    phase = 2.0 * math.pi * np.cumsum(freq) / SR
    env = (1.0 - np.exp(-t / 0.006)) * np.exp(-t / 0.085)
    return np.sin(phase) * env * 0.11


def apply_circular_reverb(stereo: np.ndarray) -> np.ndarray:
    """Warm intimate coffee-shop / studio room ambience using circular multi-tap delays."""
    out = stereo.copy()
    taps_l = [(0.029, 0.16), (0.053, 0.12), (0.089, 0.085), (0.137, 0.055), (0.211, 0.032)]
    taps_r = [(0.034, 0.15), (0.061, 0.115), (0.097, 0.08), (0.149, 0.052), (0.227, 0.03)]
    wet_l = np.zeros(N_SAMPLES, dtype=np.float64)
    wet_r = np.zeros(N_SAMPLES, dtype=np.float64)

    for sec, g in taps_l:
        shift = int(round(sec * SR))
        wet_l += np.roll(stereo[0], shift) * g + np.roll(stereo[1], shift + 131) * (g * 0.35)
    for sec, g in taps_r:
        shift = int(round(sec * SR))
        wet_r += np.roll(stereo[1], shift) * g + np.roll(stereo[0], shift + 173) * (g * 0.35)

    # Warm low-pass damping on reverb tail
    wet_l = one_pole_lp(wet_l, 2400.0)
    wet_r = one_pole_lp(wet_r, 2400.0)
    out[0] += wet_l * 0.45
    out[1] += wet_r * 0.45
    return out


def main() -> None:
    buf = np.zeros((2, N_SAMPLES), dtype=np.float64)

    # 16-bar warm nocturnal jazz progression in F major / D minor (AABA)
    # Each bar: (chord_voicing_midi, walking_bass_4_notes, optional_melody_events[(beat, midi, dur, vel)])
    bars = [
        # --- Section A1 (Bars 1-4) ---
        ([57, 60, 64, 67, 71], [41, 45, 48, 46], [(0.5, 76, 1.3, 0.34), (2.66, 74, 1.0, 0.28)]),       # Fmaj9
        ([56, 60, 64, 67, 71], [40, 44, 47, 46], [(0.0, 72, 1.8, 0.30)]),                               # E7#5/9
        ([55, 60, 64, 67, 71], [45, 48, 52, 50], [(1.0, 71, 1.4, 0.32), (3.0, 69, 0.9, 0.26)]),         # Am9
        ([54, 57, 60, 64, 69], [38, 42, 45, 43], [(0.5, 69, 1.6, 0.28)]),                               # D9
        # --- Section A2 (Bars 5-8) ---
        ([53, 58, 62, 65, 69], [43, 46, 50, 48], [(0.0, 74, 1.2, 0.32), (2.0, 72, 1.3, 0.28)]),         # Gm9
        ([52, 58, 62, 65, 69], [48, 46, 45, 43], [(1.5, 70, 1.4, 0.30)]),                               # C13
        ([53, 57, 60, 64, 67], [41, 45, 48, 50], [(0.0, 69, 2.0, 0.31), (2.66, 72, 1.1, 0.27)]),        # Fmaj9
        ([53, 58, 60, 65, 69], [48, 43, 46, 44], [(1.0, 74, 1.6, 0.28)]),                               # C9sus4
        # --- Section B Bridge (Bars 9-12) ---
        ([57, 62, 65, 69, 72], [46, 50, 53, 52], [(0.0, 77, 1.5, 0.32), (2.66, 76, 1.1, 0.28)]),        # Bbmaj9
        ([56, 61, 65, 68, 72], [44, 48, 51, 50], [(0.5, 74, 1.7, 0.30)]),                               # Abmaj9 / G#m color
        ([55, 58, 62, 65, 69], [43, 46, 50, 45], [(0.0, 72, 1.3, 0.30), (2.0, 74, 1.4, 0.27)]),         # Gm9
        ([52, 56, 58, 63, 67], [48, 46, 44, 42], [(1.0, 70, 1.8, 0.28)]),                               # C7alt
        # --- Section A3 Resolution (Bars 13-16) ---
        ([53, 57, 60, 64, 67], [41, 45, 48, 47], [(0.0, 72, 1.4, 0.32), (2.0, 76, 1.4, 0.30)]),         # Fmaj9
        ([52, 57, 60, 64, 69], [45, 43, 41, 40], [(0.66, 74, 1.5, 0.28)]),                              # Dm9 / Am7
        ([53, 58, 62, 65, 69], [43, 46, 48, 50], [(0.0, 70, 1.2, 0.28), (2.66, 69, 1.1, 0.25)]),        # Gm9
        ([52, 58, 62, 65, 69], [48, 46, 45, 43], [(1.5, 67, 1.8, 0.26)]),                               # C13 -> resolves to Bar 1 Fmaj9
    ]

    kick = synth_soft_kick()

    for bar_idx, (voicing, bass_notes, melody) in enumerate(bars):
        bar_start_sec = bar_idx * BAR_SEC

        # 1. Soft comped Rhodes/Felt Piano chord on Beat 1 (rolled softly) + gentle anticipation on Beat 3.66
        for k, note in enumerate(voicing):
            roll_offset = k * 0.024 + rng.uniform(-0.004, 0.004)
            start_s = bar_start_sec + roll_offset
            vel = rng.uniform(0.36, 0.44)
            sig = synth_felt_piano(note, BEAT_SEC * 2.85, velocity=vel)
            pan = -0.22 + (k / max(1, len(voicing) - 1)) * 0.44
            add_circular(buf, int(round(start_s * SR)), sig, pan=pan)

        # Gentle jazz comping answer on swing offbeat (beat 2.67)
        if bar_idx % 2 == 0:
            for k, note in enumerate(voicing[1:]):
                start_s = bar_start_sec + BEAT_SEC * 2.66 + k * 0.018
                sig = synth_felt_piano(note, BEAT_SEC * 1.15, velocity=0.26)
                add_circular(buf, int(round(start_s * SR)), sig, pan=0.14)

        # Delicate top-voice piano phrasing
        for beat_off, m_note, m_dur, m_vel in melody:
            start_s = bar_start_sec + beat_off * BEAT_SEC + rng.uniform(-0.006, 0.006)
            sig = synth_felt_piano(m_note, m_dur * BEAT_SEC, velocity=m_vel)
            add_circular(buf, int(round(start_s * SR)), sig, pan=0.18)

        # 2. Warm acoustic walking upright bass (beats 0, 1, 2, 3)
        for beat_i, b_note in enumerate(bass_notes):
            jitter = rng.uniform(-0.005, 0.005)
            start_s = bar_start_sec + beat_i * BEAT_SEC + jitter
            b_sig = synth_upright_bass(b_note, BEAT_SEC * 0.96, velocity=0.62 if beat_i % 2 == 0 else 0.54)
            add_circular(buf, int(round(start_s * SR)), b_sig, pan=-0.06)

        # 3. Whisper-soft brushed drums (swing ride pattern + snare brush on 2 & 4 + feathered kick on 1)
        add_circular(buf, int(round(bar_start_sec * SR)), kick, pan=0.0)
        for b in range(4):
            bt = bar_start_sec + b * BEAT_SEC
            # Soft ride-brush tick on every beat
            ride = synth_brush_swish(0.16, gain=0.022 if b % 2 == 0 else 0.030, bright=True)
            add_circular(buf, int(round(bt * SR)), ride, pan=0.28)
            # Swung skip-beat on beats 1 and 3 (classic jazz ding-ding-a-ding)
            if b in (1, 3):
                skip = synth_brush_swish(0.11, gain=0.017, bright=True)
                add_circular(buf, int(round((bt + BEAT_SEC * 0.67) * SR)), skip, pan=0.28)
                # Warm snare brush sweep on 2 and 4
                swish = synth_brush_swish(0.32, gain=0.028, bright=False)
                add_circular(buf, int(round((bt + 0.01) * SR)), swish, pan=-0.20)

    # Warm intimate studio reverb (circularly wrapped -> 100% seamless loop!)
    stereo = apply_circular_reverb(buf)

    # Gentle warm mastering shelf + soft saturation & cozy -6 dBFS ceiling
    stereo[0] = one_pole_lp(stereo[0], 7200.0)
    stereo[1] = one_pole_lp(stereo[1], 7200.0)
    stereo = np.tanh(stereo * 1.15)
    peak = float(np.max(np.abs(stereo))) or 1.0
    stereo = stereo * (0.50 / peak)

    out_dir = str(Path(__file__).resolve().parent.parent / "public" / "audio")
    os.makedirs(out_dir, exist_ok=True)
    ogg_path = os.path.join(out_dir, "obsidian-evening-jazz.ogg")
    mp3_path = os.path.join(out_dir, "obsidian-evening-jazz.mp3")

    pcm = np.clip(stereo.T * 32767.0, -32767, 32767).astype(np.int16)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        wav_path = tf.name

    try:
        with wave.open(wav_path, "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            wf.writeframes(pcm.tobytes())

        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", wav_path, "-c:a", "libopus", "-b:a", "64k", ogg_path],
            check=True,
        )
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", wav_path, "-c:a", "libmp3lame", "-b:a", "96k", mp3_path],
            check=True,
        )
    finally:
        if os.path.exists(wav_path):
            os.remove(wav_path)

    print(
        f"Rendered original 16-bar jazz loop ({LOOP_SEC:.2f}s @ {BPM:.0f} BPM):\n"
        f"  OGG: {os.path.getsize(ogg_path)/1024:.1f} KB -> {ogg_path}\n"
        f"  MP3: {os.path.getsize(mp3_path)/1024:.1f} KB -> {mp3_path}"
    )


if __name__ == "__main__":
    main()
