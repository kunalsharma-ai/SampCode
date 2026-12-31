# 0081. Interviewers take assigned surveys on their phone, with an optional voice recording; device telemetry for every respondent

Date: 2026-12-31 · Status: Accepted (builds on ADR 0037 mobile app, ADR 0059 phone app, ADR 0072 permissions)

## Context

Kunal (2026-12-31): an interviewer signs in to the mobile app and gets a dashboard listing the surveys an
administrator or programmer assigned to them, so each survey needs a way to give it to chosen interviewers. The
interviewer picks a survey; before it starts the app offers to record the voice of the interview while the survey is
taken. The survey input works as the online survey, on the same device. Also: keep the device telemetry of every new
respondent who fills a published survey.

What existed: per-survey interviewer assignments (`CapiAssignment`, the survey's Interviewers tab, the phone survey
launch pop-up) used by the offline CAPI web app and the phone app. Users & permissions only said "Assigned surveys
only" for interviewers with no way to assign there. In the mobile app an interviewer landed on the studio dashboard
(refused for their role); interviewing meant opening the CAPI web app inside a WebView. Respondents' device was kept
only as a class (desktop/tablet/mobile), the raw user agent and a keyed hash of browser traits.

Android does not let apps record ordinary phone calls (ADR 0059); this is about face-to-face interviews, recorded with
the phone's microphone.

## Decision

- **Assignment.** Still `CapiAssignment`, no new model. Two places set it: the survey's Interviewers tab
  (administrators and programmers, unchanged) and now Users & permissions: an interviewer row shows "N surveys" with
  "Choose surveys", and the Add member form shows the survey list for role interviewer (optional). `surveyIds` on
  `POST/PATCH /api/users` now also works for interviewers; it replaces the list as a whole (left-out surveys are
  ended with `active: false`, their interviews stay). `GET /api/users` answers `surveyIds` for interviewers.
- **Interviewer API** under `/api/capi/mobile` (role INTERVIEWER, gated by the `capi` feature):
  `GET surveys` (assigned, not archived or deleted; live first; completes, target, today, launch online/phone,
  the survey's consent text or the default), `POST surveys/:id/interviews {record, respondent?, device?}` (only live
  surveys and active assignments; answers the runtime address `/r/<token>`), `GET surveys/:id/interviews` (own
  interviews, recording saved/missing/off), `POST interviews/:id/recording` (multipart `file`, audio only: M4A, MP4,
  WebM, Ogg, MP3 or WAV up to CAPTURE_MAX_MB; only the interviewer's own CAPI interview; a retry answers the stored
  one).
- **Interview = the online survey.** The response is created like a phone interview (`startCati`, now with `mode`):
  mode CAPI, the interviewer, respondent id `M-…`, entry parameter `respondent` when typed, and `location.audio`
  recorded/declined as the offline app stores it. The app opens the runtime address in a WebView, so every question
  type, logic, quotas and end pages behave as online. A navigation away from the runtime (end page redirect) counts
  as finishing.
- **Recording.** Mobile app (`expo-audio`, new dependency, microphone permission text in app.json): "Record voice" /
  "Don't record" before every start, with the consent text to read out. The microphone permission is asked before the
  interview; refused = the interview goes on unrecorded with a notice. Recording runs while the survey is on screen
  (bar shows "● Recording m:ss"); Finish stops it and uploads it. A failed upload is kept on the phone with a retry
  button. The recording is a `Capture` (ref `audio`) on the response, so it plays in the studio response list,
  transcription and retention work as for CAPI.
- **Interviewer home.** Interviewers land on "My surveys" (the assigned list) instead of the dashboard; Projects and
  Inbox tabs and studio menu entries are hidden for them; Fieldwork shows My surveys, phone surveys and the CAPI app.
- **Telemetry.** New optional `Response.telemetry` (Json): device class, operating system and version, browser and
  major version, phone model, screen, window, pixel ratio, languages, time zone, touch points, CPU cores, memory,
  connection type, and the app name for interviewer interviews. The runtime sends window size, pixel ratio,
  connection type and Chromium client hints (model, system version) beside the existing traits; the server parses the
  user agent. Kept for every new interview (online, test, interviewer). Shown as "Device details" in the response
  list (all values on hover) and exported as `device_os`, `device_os_version`, `device_browser`,
  `device_browser_version`, `device_model`, `device_screen`, `device_viewport`, `device_languages`,
  `device_time_zone`, `device_connection` (CSV, Excel, SPSS). Still no network address and no hardware id.

## Consequences

- Existing exports gain ten columns after `device`; scripts that read columns by position need updating.
- The interviewer's phone needs a connection during the interview (it is the online survey). The offline CAPI app
  stays for areas without one.
- A new APK/IPA build is needed for the recording (native module): `npx eas-cli build --profile preview --platform
android`. Cloud sessions cannot build or run it on a device; it was checked with type checks, unit tests and the
  web export.
