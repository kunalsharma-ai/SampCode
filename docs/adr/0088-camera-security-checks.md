# 0088. Eye tracking and face coding as camera security checks, with consent and plan control

Date: 2026-12-31 · Status: Accepted

(Numbers 0081 to 0087 are used by records of other changes made the same days.)

## Context

Kunal asked (2026-12-31) to include eye tracking "under security check along with face coding, which can be
enabled or disabled as per usage from the system". SampCode already had webcam eye tracking as an
experimental question type (MediaPipe's face landmarker running in the respondent's browser, model and
WebAssembly served by SampCode itself, picture never sent). The security checks of ADR 0075 had eleven
checks set at four levels (organization, vendor company, survey, vendor on survey).

A camera check touches privacy more than the other checks: the respondent must be asked first, must be able
to say no without being stuck, and nothing should be kept for anyone who does not agree.

## Decision

- Two more checks in the same list and at the same four levels, off by default: **Eye tracking** and
  **Face coding** (`eyeTracking`, `faceCoding`; `CAMERA_CHECKS` in `@zapx/quality-core/camera`). Both are
  marked "Camera · experimental" in the studio.
- **Consent first.** When a camera check is on for a respondent, entry stops at a camera step (runtime state
  `camera`, after every other check and the captcha). The card says what each check does, what is kept,
  that the picture never leaves the device, and how long the numbers are kept (as long as the organization
  keeps survey data). Two buttons: "I agree, turn on the camera" and "No thanks, leave the survey". The step
  carries a signed challenge tied to the survey, respondent id and checks (30 minutes), like the captcha.
- **On the device.** After consent the browser asks for the camera and runs the face landmarker with two
  faces and expression scores (blendshapes) for about four seconds. Each frame is reduced to: number of
  faces, looking at the screen (eyes not turned away and head turned less than about 35 %), eyes closed, nose
  position, and four expression strengths (smile, frown, surprise, raised brows). Only the counts and
  averages (`CameraSummary`) are sent.
- **Entry rules** (`cameraEntryFailure`): at least 15 frames; one face in at least 60 % of frames; face
  coding also needs no second person in more than 25 % of frames and a blink or head movement (a printed
  photo fails); eye tracking needs the face to look at the screen in at least 60 % of its frames.
- **Polite endings.** Declining, a refused or missing camera, or a failed check ends as `security_reject`
  with a kind message (not "link not valid"), through the vendor's security end link like other checks.
  Reasons in the operation log: `security_camera_declined`, `security_camera_unavailable`,
  `security_face_none`, `security_face_many`, `security_face_not_live`, `security_eye_not_looking`,
  `security_camera_too_short`. No response data and nothing from the camera is kept for them.
- **While answering.** With consent the camera stays on (two frames a second) with a visible "Camera on"
  badge; each page submit carries that page's summary. `Response.camera` keeps
  `{consent, consentAt, checks, entry, pages: {pageId: summary}}`. A resumed interview restarts the camera
  quietly; if it cannot, pages are sent without camera numbers.
- **Exports.** When any respondent agreed, CSV/Excel/SPSS exports get `camera_consent`,
  `eye_attention_pct` (share of answering time looking at the screen), `face_one_person_pct` and
  `face_smile`, `face_frown`, `face_surprise`, `face_brow_raise` (averages 0-1).
- **Plan control.** A super admin feature `camera_checks` (web, group Data) decides whether an organization
  can use them. Without it the rows are greyed out with "Not in plan", turning them on is refused (422) and a
  saved On does not run, the same way as checks whose IPinfo setup is missing (ADR 0075). Plans saved before
  this feature existed get it once on start (`LATER_FEATURES`); a plan the super admin changed later keeps
  their choice. No outside service is needed: the model ships with the respondent app.
- Test links, previews and the QA lab never get the camera step.

## Consequences

- The camera checks are honest signals, not proof: the browser reports the counts, so a scripted client
  could fake them (Gate survey and the automation flag remain the defence against scripts). They are
  marked experimental, and the attention and expression numbers are estimates.
- Face coding here means presence, liveness and expression strengths from MediaPipe's blendshapes. It is not
  identity verification (no face matching against an ID) and not emotion recognition by a trained emotion
  model. Either would need an outside service and a separate decision.
- Respondents without a webcam cannot take part in a survey with a camera check on. That is why both
  checks are off by default and set per survey or vendor.
- Low attention while answering is exported but does not lower the quality score yet; a quality flag for it
  is a possible follow-up.
