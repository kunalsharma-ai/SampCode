import { describe, expect, it } from 'vitest';
import {
  CAMERA_CHECKS,
  attentionPct,
  cameraEntryFailure,
  cameraFrame,
  mergeCameraSummaries,
  readCameraSummary,
  resolveSecurity,
  securitySetupLink,
  securityUnavailable,
  summarizeFrames,
  type CameraFrame,
} from './security.js';

const looking = (over: Partial<Parameters<typeof cameraFrame>[0]> = {}) =>
  cameraFrame({ faces: 1, blend: { mouthSmileLeft: 0.6, mouthSmileRight: 0.4 }, nose: { x: 0.5, y: 0.5 }, yaw: 0, ...over });
const closed = () => cameraFrame({ faces: 1, blend: { eyeBlinkLeft: 0.9, eyeBlinkRight: 0.8 }, nose: { x: 0.5, y: 0.5 } });
const many = (n: number, f: () => CameraFrame) => Array.from({ length: n }, f);

describe('camera checks (ADR 0088)', () => {
  it('are eye tracking and face coding, greyed out only when the plan leaves them out', () => {
    expect(CAMERA_CHECKS).toEqual(['eyeTracking', 'faceCoding']);
    expect(securityUnavailable('eyeTracking', { ipinfo: false })).toBeNull();
    expect(securityUnavailable('faceCoding', { ipinfo: false, cameraChecks: true })).toBeNull();
    expect(securityUnavailable('faceCoding', { ipinfo: true, cameraChecks: false })).toMatch(/plan/);
    expect(securitySetupLink('eyeTracking').href).toBe('/settings/plan');
    expect(securitySetupLink('tor').href).toBe('/settings/integrations');
    const r = resolveSecurity({ organization: { eyeTracking: true } }, { ipinfo: false, cameraChecks: false });
    expect(r.eyeTracking).toMatchObject({ on: false, wanted: true, from: 'organization' });
  });

  it('reads a frame: looking, eyes closed, more than one face, expressions', () => {
    const f = looking();
    expect(f).toMatchObject({ faces: 1, looking: true, eyesClosed: false });
    expect(f.expr.smile).toBeCloseTo(0.5);
    expect(looking({ blend: { eyeLookOutLeft: 0.9, eyeLookInRight: 0.9 } }).looking).toBe(false);
    expect(looking({ yaw: 0.6 }).looking).toBe(false);
    expect(closed()).toMatchObject({ eyesClosed: true, looking: false });
    expect(cameraFrame({ faces: 5 }).faces).toBe(2);
    expect(cameraFrame({ faces: 0 })).toMatchObject({ faces: 0, looking: false, nose: null });
  });

  it('adds frames up: blinks, movement, averages', () => {
    const s = summarizeFrames([...many(10, () => looking()), closed(), closed(), looking({ nose: { x: 0.6, y: 0.5 } })]);
    expect(s).toMatchObject({ frames: 13, oneFace: 13, manyFaces: 0, looking: 11, blinks: 1, moved: true });
    expect(s.expr.smile).toBeCloseTo((0.5 * 11) / 13, 2);
    expect(attentionPct(s)).toBe(85);
    expect(attentionPct({ frames: 0, looking: 0 })).toBeNull();
  });

  it('passes a real person looking at the screen, and says which check fails otherwise', () => {
    const both = { eyeTracking: true, faceCoding: true };
    const good = summarizeFrames([...many(20, () => looking()), closed(), looking()]);
    expect(cameraEntryFailure(good, both)).toBeNull();
    expect(cameraEntryFailure(summarizeFrames(many(5, () => looking())), both)).toEqual({
      check: 'faceCoding',
      reason: 'camera_too_short',
    });
    expect(cameraEntryFailure(summarizeFrames(many(20, () => cameraFrame({ faces: 0 }))), both)).toEqual({
      check: 'faceCoding',
      reason: 'face_none',
    });
    expect(cameraEntryFailure(summarizeFrames(many(20, () => cameraFrame({ faces: 2 }))), both)).toEqual({
      check: 'faceCoding',
      reason: 'face_many',
    });
    // A photo: one face, never blinks, never moves.
    expect(cameraEntryFailure(summarizeFrames(many(20, () => looking())), both)).toEqual({ check: 'faceCoding', reason: 'face_not_live' });
    expect(cameraEntryFailure(summarizeFrames(many(20, () => looking())), { eyeTracking: true, faceCoding: false })).toBeNull();
    const away = summarizeFrames([...many(20, () => looking({ yaw: 0.8 })), closed()]);
    expect(cameraEntryFailure(away, both)).toEqual({ check: 'eyeTracking', reason: 'eye_not_looking' });
    expect(cameraEntryFailure(away, { eyeTracking: false, faceCoding: true })).toBeNull();
  });

  it('reads what a browser sends strictly and merges page summaries', () => {
    const s = summarizeFrames([...many(10, () => looking()), closed()]);
    expect(readCameraSummary(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(readCameraSummary({ ...s, looking: 99 })).toBeNull();
    expect(readCameraSummary({ ...s, frames: -1 })).toBeNull();
    expect(readCameraSummary({ ...s, oneFace: 1.5 })).toBeNull();
    expect(readCameraSummary('x')).toBeNull();
    expect(readCameraSummary({ ...s, expr: { smile: 7, other: 1 } })!.expr).toEqual({ smile: 1, frown: 0, surprise: 0, browRaise: 0 });
    const m = mergeCameraSummaries(s, s);
    expect(m).toMatchObject({ frames: 22, oneFace: 22, looking: 20, blinks: 2 });
    expect(m.expr.smile).toBeCloseTo(s.expr.smile);
  });
});
