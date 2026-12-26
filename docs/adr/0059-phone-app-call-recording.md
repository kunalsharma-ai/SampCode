# 0059. Phone app surveys and call recording

Date: 2026-12-25 · Status: Accepted

## Context

Kunal (2026-12-25): add a call recording option; after publishing, a **Phone** button that goes to Fieldwork calls
and adds the survey to the phone app with a confirmation pop-up; Fieldwork calls shows every phone survey with its
status and recordings; an Android app (APK) that launches the survey, takes the respondent's details and records the
call; and each recording can be played with its response.

Android gives ordinary apps silence from the microphone while a phone call is active (only the call itself, the
assistant, accessibility services and pre-installed apps with `CAPTURE_AUDIO_OUTPUT` get audio; see "Sharing audio
input" in the Android documentation). An APK therefore cannot record a normal SIM call by itself.

## Decision

- **Recording goes through the dialer (Milestone 19).** "Record phone calls" on a survey turns the survey's dialer on
  with recording: Twilio rings the interviewer's phone, then the respondent (number hidden), the respondent hears the
  recording notice, and Twilio records both sides. The recording is copied into the interview's captures (as before)
  and deleted at Twilio. Without Twilio in Settings > Integrations the option cannot be switched on and the studio
  says why. Surveys without recording are dialled by hand from the app (`tel:`).
- **Phone app membership is a survey field.** `Survey.phoneAppAt/phoneAppById`. `PUT /api/surveys/:id/phone`
  (`enabled`, `recordCalls`, `recordingNotice`; admins and programmers) adds a published survey (409 before publishing)
  or takes it out; `GET` answers its state. The option and the Phone button sit in a "Phone interviews" card in the
  published panel and in Share & manage. Phone opens `/calls?add=<id>`, which shows the confirmation pop-up.
- **A phone-app call is a CATI case of source `phone_app`.** `POST /api/phone/surveys/:id/calls` (name, phone, note)
  creates a case held by the interviewer (do-not-call list checked, survey must be live, interviewers need an active
  assignment). Dialling, the interview, outcomes, callbacks and recording reuse `/api/cati/cases/:id/*`. Such cases are
  never offered from the call-list queue, do not count as due or "mine" there, and only their interviewer can call
  them again (`POST /api/phone/calls/:id/again`). `GET /api/phone/surveys` and `/api/phone/surveys/:id/calls` serve
  the app; `GET /api/phone/overview` and `/api/surveys/:id/phone/calls` serve Fieldwork calls (staff).
- **Fieldwork calls** gets a "Phone app surveys" table (status, recording on/off, calls, interviewed, call backs,
  recordings, last call; View calls lists each call with interviewer, outcome, interview and an audio player).
- **Responses** (Quotas & data) list every audio capture of a response with a player.
- **Android app**: new `/phone` screen (Fieldwork > Phone surveys): survey list, new call form, My calls (call backs
  can be called again), the call screen (dialer or `tel:`), the survey in an in-app WebView, and the outcome. Gated by
  the `cati` feature like the calling screen. The app's Expo packages were aligned with Expo SDK 59
  (`bundledNativeModules.json`); `npm ci` failed on main before.

## Consequences

- Recording needs a Twilio account and its per-minute cost; the interviewer answers the dialer's call on their phone.
- Turning recording on hides numbers from interviewers on that survey, also on the call-list desk (same dialer setting).
- The APK is built with `npx eas-cli build --profile preview --platform android` (docs/operations/mobile-release.md);
  cloud sessions cannot reach the Android SDK or Expo build servers.
