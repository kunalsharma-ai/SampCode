/**
 * Device telemetry of a respondent (ADR 0081): what device, system and browser filled the survey, in
 * readable words for the response detail and the export. Only coarse values every website can read
 * are kept (no network address, no hardware id, no canvas or font probing), so nothing here can
 * follow a person from one site to another.
 */
import { z } from 'zod';

/** What the runtime (or the interviewer app) reports beside the same-device traits. */
export const telemetryHintsSchema = z.object({
  /** Browser window size in CSS pixels, "390x844". */
  viewport: z.string().max(20).optional(),
  pixelRatio: z.number().min(0).max(10).optional(),
  /** navigator.connection.effectiveType: slow-2g, 2g, 3g or 4g. */
  connection: z.string().max(12).optional(),
  /** Phone model and system version from the browser's client hints (Chromium only). */
  model: z.string().max(60).optional(),
  platformVersion: z.string().max(30).optional(),
  /** Interviewer app: the app's own name and version, and the phone's system. */
  app: z.string().max(40).optional(),
  os: z.string().max(30).optional(),
  osVersion: z.string().max(30).optional(),
});
export type TelemetryHints = z.infer<typeof telemetryHintsSchema>;

export interface Telemetry {
  device: string;
  os: string;
  osVersion?: string;
  browser: string;
  browserVersion?: string;
  model?: string;
  screen?: string;
  viewport?: string;
  pixelRatio?: number;
  languages?: string;
  timeZone?: string;
  touchPoints?: number;
  cores?: number;
  memoryGb?: number;
  connection?: string;
  app?: string;
}

const first = (ua: string, re: RegExp) => re.exec(ua)?.[1];
const dots = (v: string | undefined) => v?.replace(/_/g, '.').slice(0, 30);

/** The operating system, browser and phone model named by a user agent string. */
export function parseUserAgent(
  userAgent: string | undefined,
): Pick<Telemetry, 'os' | 'osVersion' | 'browser' | 'browserVersion' | 'model'> {
  const ua = (userAgent ?? '').slice(0, 500);
  let os = 'Unknown';
  let osVersion: string | undefined;
  let model: string | undefined;
  if (/Windows NT/.test(ua)) {
    os = 'Windows';
    const nt = first(ua, /Windows NT ([\d.]+)/);
    osVersion = nt === '10.0' ? '10/11' : nt === '6.3' ? '8.1' : nt === '6.1' ? '7' : nt;
  } else if (/Android/.test(ua)) {
    os = 'Android';
    osVersion = first(ua, /Android ([\d.]+)/);
    // "Linux; Android 14; SM-S918B Build/…" or "Android 14; Pixel 8)": the model follows the version.
    const m = first(ua, /Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?\)/);
    if (m && m !== 'K' && !/^wv$/.test(m)) model = m.trim().slice(0, 60);
  } else if (/iPhone|iPad|iPod/.test(ua)) {
    os = /iPad/.test(ua) ? 'iPadOS' : 'iOS';
    osVersion = dots(first(ua, /OS ([\d_]+) like Mac OS X/));
    model = first(ua, /(iPhone|iPad|iPod)/);
  } else if (/CrOS/.test(ua)) {
    os = 'ChromeOS';
  } else if (/Mac OS X/.test(ua)) {
    os = 'macOS';
    osVersion = dots(first(ua, /Mac OS X ([\d_.]+)/));
  } else if (/Linux/.test(ua)) {
    os = 'Linux';
  }
  let browser = 'Unknown';
  let browserVersion: string | undefined;
  const pick = (name: string, re: RegExp) => {
    browser = name;
    browserVersion = first(ua, re);
  };
  if (/SampCode-Interviewer/.test(ua)) pick('SampCode app', /SampCode-Interviewer\/([\d.]+)/);
  else if (/Edg(e|A|iOS)?\//.test(ua)) pick('Edge', /Edg(?:e|A|iOS)?\/([\d.]+)/);
  else if (/OPR\/|Opera/.test(ua)) pick('Opera', /(?:OPR|Opera)\/([\d.]+)/);
  else if (/SamsungBrowser\//.test(ua)) pick('Samsung Internet', /SamsungBrowser\/([\d.]+)/);
  else if (/Firefox\/|FxiOS\//.test(ua)) pick('Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/);
  else if (/; wv\)/.test(ua)) pick('Android WebView', /Chrome\/([\d.]+)/);
  else if (/Chrome\/|CriOS\//.test(ua)) pick('Chrome', /(?:Chrome|CriOS)\/([\d.]+)/);
  else if (/Safari\//.test(ua)) pick('Safari', /Version\/([\d.]+)/);
  // Major version is enough to tell old browsers apart.
  browserVersion = browserVersion?.split('.')[0];
  return { os, osVersion, browser, browserVersion, model };
}

/** Client-hint system version in everyday words: Windows reports 13+ for Windows 11 and 1-10 for Windows 10. */
function hintedVersion(os: string, platformVersion: string | undefined): string | undefined {
  if (!platformVersion) return undefined;
  if (os === 'Windows') return Number(platformVersion.split('.')[0]) >= 13 ? '11' : '10';
  return platformVersion.replace(/_/g, '.').replace(/(\.0)+$/, '');
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);
const str = (v: unknown, max = 100) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/** Put the user agent, the same-device traits and the runtime's hints together into one readable record. */
export function buildTelemetry(
  userAgent: string | undefined,
  device: string,
  traits: Record<string, string | number | boolean> | undefined,
  hints: TelemetryHints | undefined,
): Telemetry {
  const parsed = parseUserAgent(userAgent);
  const t = traits ?? {};
  const h = hints ?? {};
  const screen = str(t.screen, 30)?.split('x').slice(0, 2).join('x');
  const out: Telemetry = {
    device,
    os: h.os ?? parsed.os,
    osVersion: h.osVersion ?? hintedVersion(parsed.os, h.platformVersion) ?? parsed.osVersion,
    browser: parsed.browser,
    browserVersion: parsed.browserVersion,
    model: h.model || parsed.model,
    screen,
    viewport: h.viewport,
    pixelRatio: h.pixelRatio ? Math.round(h.pixelRatio * 100) / 100 : undefined,
    languages: str(t.langs),
    timeZone: str(t.tz, 64),
    touchPoints: typeof t.touch === 'number' ? t.touch : undefined,
    cores: num(t.cores),
    memoryGb: num(t.memory),
    connection: h.connection,
    app: h.app,
  };
  for (const k of Object.keys(out) as Array<keyof Telemetry>) if (out[k] === undefined || out[k] === '') delete out[k];
  return out;
}

/** Export columns of the telemetry, in this order. */
export const TELEMETRY_COLUMNS: ReadonlyArray<{ key: keyof Telemetry; column: string; label: string }> = [
  { key: 'os', column: 'device_os', label: 'Operating system' },
  { key: 'osVersion', column: 'device_os_version', label: 'System version' },
  { key: 'browser', column: 'device_browser', label: 'Browser' },
  { key: 'browserVersion', column: 'device_browser_version', label: 'Browser version' },
  { key: 'model', column: 'device_model', label: 'Device model' },
  { key: 'screen', column: 'device_screen', label: 'Screen' },
  { key: 'viewport', column: 'device_viewport', label: 'Window' },
  { key: 'languages', column: 'device_languages', label: 'Languages' },
  { key: 'timeZone', column: 'device_time_zone', label: 'Time zone' },
  { key: 'connection', column: 'device_connection', label: 'Connection' },
];
