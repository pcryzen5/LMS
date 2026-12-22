const SOUND_PREF_KEY = 'learnsphere_sound_enabled';

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!isSoundEnabled()) return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    if (!sharedCtx) {
      sharedCtx = new AudioCtx();
    }
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume().catch(() => null);
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

export function isSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const val = localStorage.getItem(SOUND_PREF_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SOUND_PREF_KEY, String(enabled));
  } catch {
    // ignore storage quota errors
  }
}

function playTone(
  freqHz: number,
  durationSec: number,
  startOffsetSec = 0,
  type: OscillatorType = 'sine',
  peakGain = 0.12
): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime + startOffsetSec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqHz, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  } catch {
    // ignore audio synthesis failures
  }
}

export function playTap(): void {
  playTone(540, 0.055, 0, 'sine', 0.06);
}

export function playNodeSelect(): void {
  playTone(587.33, 0.07, 0, 'triangle', 0.08);
  playTone(783.99, 0.09, 0.05, 'triangle', 0.08);
}

export function playCorrect(combo = 1): void {
  const boost = Math.min(combo - 1, 5) * 35;
  playTone(523.25 + boost, 0.11, 0, 'triangle', 0.12);
  playTone(659.25 + boost, 0.16, 0.08, 'triangle', 0.13);
}

export function playWrong(): void {
  playTone(293.66, 0.12, 0, 'triangle', 0.11);
  playTone(220.0, 0.2, 0.1, 'triangle', 0.11);
}

export function playCombo(): void {
  playTone(659.25, 0.09, 0, 'sine', 0.11);
  playTone(783.99, 0.09, 0.07, 'sine', 0.12);
  playTone(1046.5, 0.18, 0.14, 'sine', 0.13);
}

export function playLevelComplete(): void {
  playTone(523.25, 0.12, 0, 'triangle', 0.13);
  playTone(659.25, 0.12, 0.1, 'triangle', 0.13);
  playTone(783.99, 0.12, 0.2, 'triangle', 0.14);
  playTone(1046.5, 0.34, 0.3, 'triangle', 0.15);
}
