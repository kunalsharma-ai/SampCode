# 0102. Panel brand, audience and topic design engine

- Status: Accepted
- Date: 2027-01-02

## Context

Surveys go out through three research panels, each with its own brand: Turn2Opinion (Consumer and Business
panels), MyFrequentRewards (rewards members) and MyHealthOpinions (healthcare professionals, healthcare panel,
patients, caregivers and healthcare teams). Kunal asked for respondent screens that show the right panel's
branding, a look that suits the audience, and visuals that fit the survey topic (healthcare, automotive, travel
and so on), with icons on answers, without building hundreds of templates and without ever mixing brands.

## Decision

- **One engine, three choices.** `presentation.experience` (survey-schema `experience.ts`) holds `panel`
  (none, t2o, mfr, mho), `audience` and `topic` (20 topics), plus the welcome layout, switches for topic hero,
  answer icons, section visuals and topic pattern, the minutes shown and a privacy line. It is part of the
  presentation, so it is versioned and published with the survey. Older surveys parse as panel none + topic
  general and look exactly as before.
- **Real brands only.** Names, websites, support addresses and colours come from the panels' own repositories
  (turn2opinion, MFR, MHO mailers and sites); their logos are copied unchanged into
  `survey-renderer/brand-assets/` and served by each app at `/survey-brands/`. A panel survey shows only that
  panel's logo (the survey's own logo is not shown next to it).
- **Theme from brand.** Picking a panel or audience (Design > Brand & topic, or Create survey) applies
  `experienceTheme`: the audience's colours, font, corners, cards and button shape. Authors can still change any
  of it in Customize.
- **Respondent screens.** `ExperienceProvider` (renderer) gives every screen the design: a branded header (logo +
  topic tag), a branded welcome page in seven layouts (classic, friendly, corporate, minimal, editorial,
  interactive, industry; automatic picks one per audience), section bands on titled pages, answer icons, the
  panel logo and topic motifs on end pages, and a faint topic pattern. All art is CSS plus a built-in icon set
  generated from Lucide (ISC) into `icon-data.ts`; no outside requests. Motion stops for reduced-motion users.
- **Meaningful icons only.** `iconForAnswer` matches answer text to icons, survey topic first ("Tablet" is a
  pill in pharma and a device in technology). Automatic icons appear only when at least 60 % of a question's
  answers match; the rest get a letter badge, never a random picture. Authors can turn icons off per question
  or pick an icon (or none) per answer in Build.
- **Claims.** The welcome page states only true things: time (when the author sets it), confidentiality and the
  panel's support address. No reward text is added.

## Consequences

- New panels, audiences or topics are data entries in `experience.ts` (and a logo file), not new templates.
- The icon set adds about 14 KB gzipped to the respondent bundle.
- There is no direct SampCode to panel API: surveys reach the panels through Supply360 and MADP (partner survey
  cards), which already send the panels' own invitation emails.
