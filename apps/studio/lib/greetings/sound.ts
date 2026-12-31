/**
 * Greetings (ADR 0095): optional greeting sounds, made on the fly with the Web Audio API (no sound files to
 * download). Off until the member turns them on (Settings > Application view settings > Greetings), at the volume
 * they chose. Never played:
 *   - before the person has interacted with the page (browsers block autoplay; we never try to get around it);
 *   - while the tab is in the background;
 *   - on the phone pages (/calls), where an interviewer may be on a call.
 * The audio context is created only when a sound is first played and closed again afterwards.
 */
import type { GreetingSound } from './types';

type Note = { f: number; at: number; len: number; type?: OscillatorType; gain?: number };

const SCORES: Record<GreetingSound, Note[]> = {
  // A soft two-note bell.
  welcome: [
    { f: 659.25, at: 0, len: 1.1 },
    { f: 987.77, at: 0.16, len: 1.4 },
  ],
  // A short rising arpeggio.
  celebrate: [
    { f: 523.25, at: 0, len: 0.5 },
    { f: 659.25, at: 0.1, len: 0.5 },
    { f: 783.99, at: 0.2, len: 0.6 },
    { f: 1046.5, at: 0.32, len: 1.2 },
  ],
  // Light sparkles.
  occasion: [
    { f: 1318.5, at: 0, len: 0.4, gain: 0.5 },
    { f: 1567.98, at: 0.09, len: 0.4, gain: 0.5 },
    { f: 1975.53, at: 0.18, len: 0.5, gain: 0.45 },
    { f: 1046.5, at: 0.3, len: 1.3 },
    { f: 1318.5, at: 0.42, len: 1.3, gain: 0.6 },
  ],
  // A gentle upward sweep and a landing note.
  launch: [
    { f: 392, at: 0, len: 0.35, type: 'triangle', gain: 0.6 },
    { f: 587.33, at: 0.12, len: 0.4, type: 'triangle', gain: 0.6 },
    { f: 880, at: 0.26, len: 1.2 },
  ],
};

function mediaInUse(): boolean {
  // The phone dialer lives under /calls: never make a sound there.
  return typeof location !== 'undefined' && location.pathname.startsWith('/calls');
}

/** Whether a sound may play right now (autoplay rules, visible tab, no call in progress). */
export function canPlay(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (document.hidden || mediaInUse()) return false;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return false;
  const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
  // Browsers without the userActivation API: only after a real click (the test button in Settings).
  return activation ? activation.hasBeenActive : false;
}

/** Play a greeting sound at `volume` (0-100). Resolves when it has finished (or at once when it cannot play). */
export async function playGreetingSound(kind: GreetingSound, volume: number, force = false): Promise<void> {
  if (!force && !canPlay()) return;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  let ctx: AudioContext;
  try {
    ctx = new Ctx();
    if (ctx.state === 'suspended') await ctx.resume();
    if (ctx.state !== 'running') {
      void ctx.close();
      return;
    }
  } catch {
    return;
  }
  const master = ctx.createGain();
  // A quiet ceiling: 100% is still soft.
  master.gain.value = Math.max(0, Math.min(1, volume / 100)) * 0.22;
  master.connect(ctx.destination);
  const t0 = ctx.currentTime + 0.02;
  let end = 0;
  for (const n of SCORES[kind]) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = n.type ?? 'sine';
    osc.frequency.value = n.f;
    const start = t0 + n.at;
    const stop = start + n.len;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(n.gain ?? 0.8, start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, stop);
    osc.connect(g).connect(master);
    osc.start(start);
    osc.stop(stop + 0.05);
    end = Math.max(end, n.at + n.len);
  }
  await new Promise((r) => setTimeout(r, (end + 0.2) * 1000));
  void ctx.close();
}
