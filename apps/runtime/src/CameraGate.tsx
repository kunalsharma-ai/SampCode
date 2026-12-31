/**
 * Camera checks before the first question (eye tracking, face coding; ADR 0088). The respondent reads what
 * the camera is for and what is kept, then agrees (the browser asks for the camera) or leaves. With the
 * camera on, the page looks for a few seconds on the device and sends only the counts.
 */
import { useEffect, useRef, useState } from 'react';
import type { CameraSummary } from '@zapx/quality-core/camera';
import { FrameCollector, startCameraSampler } from './camera';

export interface CameraGateView {
  state: 'camera';
  challenge: string;
  checks: Array<'eyeTracking' | 'faceCoding'>;
  text: {
    title: string;
    intro: string;
    eye: string;
    face: string;
    privacy: string;
    experimental: string;
    agree: string;
    decline: string;
    starting: string;
    look: string;
    on: string;
  };
}

export interface CameraAnswer {
  token: string;
  consent: boolean;
  unavailable?: boolean;
  summary?: CameraSummary;
}

/** How long the entry check looks, and how often it samples (about 15 frames at least). */
const LOOK_MS = 4_000;
const EVERY_MS = 150;

export function CameraGate({
  view,
  busy,
  onAnswer,
}: {
  view: CameraGateView;
  busy: boolean;
  /** `collector` keeps sampling while the respondent answers (the camera stays on). */
  onAnswer: (answer: CameraAnswer, collector: FrameCollector | null) => void;
}) {
  const [phase, setPhase] = useState<'ask' | 'starting' | 'looking'>('ask');
  const [left, setLeft] = useState(LOOK_MS / 1000);
  const done = useRef(false);
  const t = view.text;

  useEffect(() => () => void (done.current = true), []);

  const agree = async () => {
    setPhase('starting');
    let collector: FrameCollector;
    try {
      collector = new FrameCollector(await startCameraSampler(), EVERY_MS);
    } catch {
      // Permission refused, no camera, or the browser cannot run the check: nothing is sent but that.
      onAnswer({ token: view.challenge, consent: true, unavailable: true }, null);
      return;
    }
    setPhase('looking');
    const started = Date.now();
    const tick = setInterval(() => {
      if (done.current) return clearInterval(tick);
      const ms = Date.now() - started;
      setLeft(Math.max(0, Math.ceil((LOOK_MS - ms) / 1000)));
      if (ms >= LOOK_MS) {
        clearInterval(tick);
        const summary = collector.take();
        // While answering, two frames a second are enough and spare the device.
        collector.every(500);
        onAnswer({ token: view.challenge, consent: true, summary }, collector);
      }
    }, 250);
  };

  return (
    <div className="zx-card zx-camera" data-testid="camera-check" tabIndex={-1}>
      <h1 className="zx-title">{t.title}</h1>
      {phase === 'ask' ? (
        <>
          <p>{t.intro}</p>
          <ul className="zx-camera-list">
            {view.checks.includes('eyeTracking') ? <li>{t.eye}</li> : null}
            {view.checks.includes('faceCoding') ? <li>{t.face}</li> : null}
          </ul>
          <p className="zx-help" data-testid="camera-privacy">
            {t.privacy}
          </p>
          <p className="zx-help">{t.experimental}</p>
          <div className="zx-actions">
            <button
              type="button"
              className="zx-button zx-secondary"
              disabled={busy}
              onClick={() => onAnswer({ token: view.challenge, consent: false }, null)}
            >
              {t.decline}
            </button>
            <button type="button" className="zx-button" disabled={busy} onClick={() => void agree()}>
              {t.agree}
            </button>
          </div>
        </>
      ) : phase === 'starting' ? (
        <p role="status">{t.starting}</p>
      ) : (
        <p role="status">
          {t.look} <span aria-hidden="true">({left})</span>
        </p>
      )}
    </div>
  );
}
