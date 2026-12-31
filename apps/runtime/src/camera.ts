/**
 * Camera checks (eye tracking, face coding; ADR 0088). MediaPipe's face landmarker runs in the respondent's
 * browser on the webcam picture; only frame counts and expression averages (CameraSummary) are sent. The
 * picture never leaves the device and is never recorded. The model and WebAssembly are SampCode's own files
 * (public/eyetracking), the same ones the eye-tracking question uses.
 */
import { cameraFrame, summarizeFrames, type CameraFrame, type CameraSummary } from '@zapx/quality-core/camera';

const BASE = `${import.meta.env.BASE_URL}eyetracking`;

export interface CameraSampler {
  /** One frame from the camera, reduced to what the checks need. */
  sample: () => CameraFrame;
  stop: () => void;
}

interface Landmark {
  x: number;
  y: number;
}

/** How far the head is turned, -1..1: where the nose tip sits between the two sides of the face. */
function yawOf(face: Landmark[]): number | null {
  const nose = face[1];
  const left = face[234];
  const right = face[454];
  if (!nose || !left || !right || right.x === left.x) return null;
  return ((nose.x - left.x) / (right.x - left.x) - 0.5) * 2;
}

/**
 * Asks for the camera and starts the face landmarker. Throws when the respondent refuses the camera, the
 * device has none, or the browser cannot run the model.
 */
export async function startCameraSampler(): Promise<CameraSampler> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera API');
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 }, audio: false });
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  try {
    await video.play();
    const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const files = await FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    const landmarker = await FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: `${BASE}/model/face_landmarker.task`, delegate: 'CPU' },
      runningMode: 'VIDEO',
      // Two, so "more than one person" can be seen.
      numFaces: 2,
      outputFaceBlendshapes: true,
    });
    let last = 0;
    return {
      sample() {
        const t = Math.max(performance.now(), last + 1);
        last = t;
        const out = landmarker.detectForVideo(video, t);
        const face = out.faceLandmarks[0] as Landmark[] | undefined;
        const blend = Object.fromEntries((out.faceBlendshapes?.[0]?.categories ?? []).map((c) => [c.categoryName, c.score]));
        return cameraFrame({ faces: out.faceLandmarks.length, blend, nose: face?.[1] ?? null, yaw: face ? yawOf(face) : null });
      },
      stop() {
        landmarker.close();
        stream.getTracks().forEach((tr) => tr.stop());
      },
    };
  } catch (e) {
    stream.getTracks().forEach((tr) => tr.stop());
    throw e;
  }
}

/** Collects frames every `everyMs` and hands out what was seen since the last call. */
export class FrameCollector {
  private frames: CameraFrame[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly sampler: CameraSampler,
    everyMs: number,
  ) {
    this.every(everyMs);
  }

  /** Samples every `ms` from now on (fast for the entry check, slower while answering). */
  every(ms: number) {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      try {
        this.frames.push(this.sampler.sample());
        if (this.frames.length > 20_000) this.frames.shift();
      } catch {
        // A frame the model could not read is skipped.
      }
    }, ms);
  }

  get count() {
    return this.frames.length;
  }

  /** The summary of the frames since the last take, and starts afresh. */
  take(): CameraSummary {
    const s = summarizeFrames(this.frames);
    this.frames = [];
    return s;
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.sampler.stop();
  }
}
