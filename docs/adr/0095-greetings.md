# 0095 Greetings: one system for every welcome, with a manager in Settings

Date: 2026-12-31. Status: accepted (Kunal: "complete greeting experience redesign").

## Context

SampCode had three unrelated greetings: the full-screen welcome after signing in (`WelcomeIntro`, ADR 0092), the
dashboard's time-of-day line (`DashGreeting`) and the dashboard's closable hero banner. Each had fixed words and
one look. Kunal asked for varied, personal greetings with their own look per situation (sign-in, daily, welcome
back, milestones, occasions, survey created and launched), optional sounds, sensible frequency, and a manager
for administrators. SampCode is a survey studio, so "projects, coding milestones and the editor" read as surveys,
fieldwork, responses, launches and the JSON / Programmer editors. The respondent-facing survey welcome page
(ADR 0058) is survey content, not a greeting to the team, and is unchanged.

## Decision

- **One engine** (`apps/studio/lib/greetings`): a built-in library of 60+ messages with stable ids, filled from real
  data only (a message whose placeholder has no value is skipped), and pure rules in `engine.ts`: at most one
  greeting when a session starts, in the order first visit, occasion, milestone, welcome back, plan change, then the
  sign-in welcome or the daily greeting; recent messages are not repeated.
- **Real data** (`GET /api/me/greetings`, once per browser session): first visit and days away (from the member's
  previous visit, kept in `User.preferences.greetings.lastVisitAt`), the survey they last worked on (their newest
  survey entry in the operation log), responses since then, counts of their accessible surveys, launches and
  completes for milestones, the plan. Milestones already reached when greetings arrive count as celebrated, so
  nobody gets a late party; seen milestones are stored server-side (`POST /api/me/greetings/seen`). Occasions come
  from the calendar (New Year's Eve and Day), account and organization creation dates (anniversaries) and dates an
  administrator sets. SampCode keeps no birthdays, so there are no birthday greetings.
- **Three presentations**: full screen right after signing in (keeps `WelcomeIntro`'s flag, Skip, Escape, focus and
  test ids); a corner card on ordinary pages (`role="status"`, never takes focus, closes itself, pauses on hover or
  focus); an inline strip on the survey page after a survey is created or first published (in the page flow, covers
  nothing). Eight looks (aurora, sky by hour, terminal, blueprint, trophy, festival with fireworks / lanterns /
  confetti, launch, constellation) and four new logo motions (orbit, pulse, burst, trace). The dashboard's own line
  is the daily greeting there (no extra card).
- **Never in the way**: no card on survey workspaces (Build, JSON, Programmer…), the phone dialer, while typing, over
  a pop-up or menu, or in a background tab; dropped after three minutes without a good moment. Automated browsers
  get none unless a test sets `sampcode.greetings.allowAutomated`.
- **Performance**: views and their stylesheet load with `next/dynamic` only when a greeting shows; the data request
  waits for an idle moment; animations use transform and opacity; `contain: strict` on the scenes; no new
  dependency. Reduced motion, Animation "off" / "subtle" and the member's "Light" choice freeze the scenes.
- **Sound**: Web Audio tones made on the fly (no files). Off by default; volume per member; never before the person
  has interacted with the page (browser autoplay rules), never in a hidden tab, never on `/calls`.
- **Member choices** (Application view settings > Greetings, `PUT /api/me/greetings/prefs`): Cinematic, Light or Off,
  sounds and volume, preview. The existing "welcome animation" switch (`Appearance.intro`) still controls the full
  screen.
- **Manager** (Settings > Greetings, administrators only like the other organization sections, `GET/PUT
/api/tenant/greetings`, `Tenant.greetingSettings`, gated by the `settings` feature, audited as
  `tenant.greetings_update`): each kind on/off, roles, look, daily frequency, welcome-back days; own messages with
  time of day and dates (add, edit, archive, restore, delete); hide built-in messages; occasions with dates (once or
  yearly), look, words and roles; full-screen and card previews before saving.

## Consequences

Greetings follow every theme because their scenes are dark with white text and use the theme's accents. Uploading
pictures for greetings is not offered (the looks are built in); the mobile app keeps its own simple welcome.
