/**
 * Camera checks at survey entry and while answering (eye tracking, face coding; ADR 0088). Pure and free of
 * imports, so the respondent page can use it too (subpath @zapx/quality-core/camera).
 *
 * Everything here runs on numbers the respondent's browser works out from the webcam on the device (face
 * landmarks and expression scores from MediaPipe). The picture itself never leaves the device.
 */

/** The security checks that use the respondent's webcam (consent first). */
export const CAMERA_CHECKS = ['eyeTracking', 'faceCoding'] as const;
export type CameraCheck = (typeof CAMERA_CHECKS)[number];
export const isCameraCheck = (k: string): k is CameraCheck => (CAMERA_CHECKS as readonly string[]).includes(k);

/** Expression scores kept by face coding: each the average strength, 0-1, over the frames with a face. */
export const EXPRESSIONS = ['smile', 'frown', 'surprise', 'browRaise'] as const;
export type Expression = (typeof EXPRESSIONS)[number];

/** One camera frame, reduced to what the checks need. */
export interface CameraFrame {
  /** Faces seen in the frame (0, 1, or 2 meaning "more than one"). */
  faces: number;
  /** The face looks at the screen: eyes not turned away and the head roughly facing the camera. */
  looking: boolean;
  /** Both eyes closed in this frame (for the blink in the "real person" check). */
  eyesClosed: boolean;
  /** Head position (nose tip, 0-1 of the picture), to see that the head moves a little. */
  nose: { x: number; y: number } | null;
  expr: Record<Expression, number>;
}

const clamp01 = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/**
 * A frame from MediaPipe's face landmarker output: the number of faces, the first face's expression scores
 * (blendshapes, by name) and its nose tip. `yaw` is how far the head is turned, -1..1 (0 = facing the camera).
 */
export function cameraFrame(input: {
  faces: number;
  blend?: Record<string, number> | null;
  nose?: { x: number; y: number } | null;
  yaw?: number | null;
}): CameraFrame {
  const b = input.blend ?? {};
  const v = (k: string) => clamp01(b[k]);
  const faces = Math.max(0, Math.min(2, Math.round(input.faces)));
  if (!faces) return { faces: 0, looking: false, eyesClosed: false, nose: null, expr: { smile: 0, frown: 0, surprise: 0, browRaise: 0 } };
  const away = Math.max(
    (v('eyeLookOutLeft') + v('eyeLookInRight')) / 2,
    (v('eyeLookInLeft') + v('eyeLookOutRight')) / 2,
    (v('eyeLookUpLeft') + v('eyeLookUpRight')) / 2,
    (v('eyeLookDownLeft') + v('eyeLookDownRight')) / 2,
  );
  const eyesClosed = v('eyeBlinkLeft') > 0.5 && v('eyeBlinkRight') > 0.5;
  const yaw = Math.abs(typeof input.yaw === 'number' && Number.isFinite(input.yaw) ? input.yaw : 0);
  return {
    faces,
    looking: !eyesClosed && away < 0.55 && yaw < 0.35,
    eyesClosed,
    nose: input.nose ? { x: clamp01(input.nose.x), y: clamp01(input.nose.y) } : null,
    expr: {
      smile: (v('mouthSmileLeft') + v('mouthSmileRight')) / 2,
      frown: Math.max((v('mouthFrownLeft') + v('mouthFrownRight')) / 2, (v('browDownLeft') + v('browDownRight')) / 2),
      surprise: Math.min(v('jawOpen'), (v('browInnerUp') + v('eyeWideLeft') + v('eyeWideRight')) / 3 + 0.2),
      browRaise: Math.max(v('browInnerUp'), (v('browOuterUpLeft') + v('browOuterUpRight')) / 2),
    },
  };
}

/** What a run of frames adds up to: what the browser sends, and what is kept with the answers. */
export interface CameraSummary {
  frames: number;
  /** Frames with exactly one face. */
  oneFace: number;
  /** Frames with more than one face. */
  manyFaces: number;
  /** Frames where the (one) face looked at the screen. */
  looking: number;
  /** Blinks seen (eyes closed after being open). */
  blinks: number;
  /** The head moved by more than a small amount. */
  moved: boolean;
  /** Average expression strength over the frames with one face. */
  expr: Record<Expression, number>;
}

export const EMPTY_CAMERA_SUMMARY: CameraSummary = {
  frames: 0,
  oneFace: 0,
  manyFaces: 0,
  looking: 0,
  blinks: 0,
  moved: false,
  expr: { smile: 0, frown: 0, surprise: 0, browRaise: 0 },
};

/** Adds up frames (in order) into a summary. */
export function summarizeFrames(frames: readonly CameraFrame[]): CameraSummary {
  const out: CameraSummary = { ...EMPTY_CAMERA_SUMMARY, expr: { ...EMPTY_CAMERA_SUMMARY.expr } };
  let wasClosed = false;
  let first: { x: number; y: number } | null = null;
  for (const f of frames) {
    out.frames++;
    if (f.faces >= 2) out.manyFaces++;
    if (f.faces !== 1) continue;
    out.oneFace++;
    if (f.looking) out.looking++;
    if (f.eyesClosed && !wasClosed) out.blinks++;
    wasClosed = f.eyesClosed;
    if (f.nose) {
      first ??= f.nose;
      if (Math.hypot(f.nose.x - first.x, f.nose.y - first.y) > 0.02) out.moved = true;
    }
    for (const e of EXPRESSIONS) out.expr[e] += f.expr[e];
  }
  for (const e of EXPRESSIONS) out.expr[e] = out.oneFace ? Math.round((out.expr[e] / out.oneFace) * 1000) / 1000 : 0;
  return out;
}

/** A summary sent by a browser, read strictly: counts are whole numbers within reason, scores 0-1. */
export function readCameraSummary(raw: unknown): CameraSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const count = (v: unknown, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : null);
  const frames = count(r.frames, 100_000);
  if (frames === null) return null;
  const oneFace = count(r.oneFace, frames);
  const manyFaces = count(r.manyFaces, frames);
  const looking = count(r.looking, frames);
  const blinks = count(r.blinks, frames);
  if (oneFace === null || manyFaces === null || looking === null || blinks === null || oneFace + manyFaces > frames || looking > oneFace)
    return null;
  const e = r.expr && typeof r.expr === 'object' ? (r.expr as Record<string, unknown>) : {};
  const expr = Object.fromEntries(EXPRESSIONS.map((k) => [k, Math.round(clamp01(e[k]) * 1000) / 1000])) as Record<Expression, number>;
  return { frames, oneFace, manyFaces, looking, blinks, moved: r.moved === true, expr };
}

/** Adds a later summary to an earlier one (expression averages weighted by their face frames). */
export function mergeCameraSummaries(a: CameraSummary, b: CameraSummary): CameraSummary {
  const oneFace = a.oneFace + b.oneFace;
  const expr = Object.fromEntries(
    EXPRESSIONS.map((k) => [k, oneFace ? Math.round(((a.expr[k] * a.oneFace + b.expr[k] * b.oneFace) / oneFace) * 1000) / 1000 : 0]),
  ) as Record<Expression, number>;
  return {
    frames: a.frames + b.frames,
    oneFace,
    manyFaces: a.manyFaces + b.manyFaces,
    looking: a.looking + b.looking,
    blinks: a.blinks + b.blinks,
    moved: a.moved || b.moved,
    expr,
  };
}

/** Frames the entry check needs at least (about 3 seconds at the browser's sampling rate). */
export const CAMERA_ENTRY_MIN_FRAMES = 15;

/**
 * The entry check on the frames the browser saw before the first question. Returns the check that fails and
 * why, or null when the respondent may go on. Only the checks switched on are looked at.
 */
export function cameraEntryFailure(
  s: CameraSummary,
  checks: { eyeTracking: boolean; faceCoding: boolean },
): { check: CameraCheck; reason: string } | null {
  const first: CameraCheck = checks.faceCoding ? 'faceCoding' : 'eyeTracking';
  if (s.frames < CAMERA_ENTRY_MIN_FRAMES) return { check: first, reason: 'camera_too_short' };
  if (checks.faceCoding && s.manyFaces / s.frames > 0.25) return { check: 'faceCoding', reason: 'face_many' };
  if (s.oneFace / s.frames < 0.6) return { check: first, reason: 'face_none' };
  if (checks.faceCoding && s.blinks === 0 && !s.moved) return { check: 'faceCoding', reason: 'face_not_live' };
  if (checks.eyeTracking && s.looking / s.oneFace < 0.6) return { check: 'eyeTracking', reason: 'eye_not_looking' };
  return null;
}

/** Share of frames (0-100) in which the respondent looked at the screen, or null with no frames. */
export function attentionPct(s: Pick<CameraSummary, 'frames' | 'looking'>): number | null {
  return s.frames ? Math.round((s.looking / s.frames) * 100) : null;
}
