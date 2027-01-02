# 0100. Designable Welcome and Thank you pages

- Status: Accepted
- Date: 2027-01-02
- Issue: #264

## Context

The Build tab only listed question pages. The welcome page (ADR 0058) was a few fields inside Survey settings
and the end of a survey was the built-in end page (ADR 0060). Issue #264 asks for a Welcome page that is always
first and a Thank you page that is always last, each with a visual editor and an HTML mode, a background,
templates, a Desktop / Tablet / Phone preview, translations, and safe HTML, without changing existing surveys,
terminations or redirects.

## Decision

- **Where they live.** `def.intro` (existing) gains `content`, `background` and `template`. A new `def.outro`
  (`enabled` false by default, `title`, `content`, `buttonLabel`, `buttonUrl` https only, `background`,
  `template`) holds the Thank you page. Neither is a page in `def.pages`, so question numbering, page ids, logic,
  quotas and exports are untouched. Old surveys parse unchanged.
- **Build outline.** "Welcome page" is the first item and "Thank you page" the last item, each showing On / Off.
  Selecting one opens its editor: templates (four each, from `page-templates.ts`), heading, content, button,
  background (colour, text colour, picture) and a device preview that uses the survey's design.
  The old Survey settings welcome fields moved there.
- **Content editor.** Visual mode is a `contentEditable` box with a toolbar (bold, italic, underline, style,
  size, text and highlight colour, alignment, lists, link, picture, clear). HTML mode is a text area with inline
  CSS. Both produce the same HTML. Going from HTML to Visual lists anything that will be dropped and asks first.
- **Sanitising.** `survey-renderer/src/rich.ts` is a DOM-free allow-list parser: a fixed set of tags, inline CSS
  from an allow-list of properties with checked values, links through the footer link rule (ADR 0065), and
  pictures only as embedded `data:image/...` URLs (no outside requests from respondent screens). Respondent
  screens render the parsed tree as React elements, never `dangerouslySetInnerHTML`. The studio warns about what
  was removed.
- **Respondents.** The API sends `intro.content` / `intro.background` with the first page, and `thanks` with the
  finished state of completes only. Terminations, over-quota and security rejects keep their end pages.
  Vendor and survey end links work as before. One change: when the Thank you page is on and a complete has **no**
  end link, the page stays instead of moving to www.sampledge.com after 5 s, because the designed page (and its
  own button) is the last screen. Test links never redirected.
- **Languages and XML.** New translation keys `survey.intro.content`, `survey.outro.title`,
  `survey.outro.content`, `survey.outro.buttonLabel`. XML gets `<introContent>`, background attributes on
  `<intro>` and a `<thankYouPage>` element; the round trip is tested.

## Consequences

- Surveys can have a branded first and last screen without touching question pages.
- Content is capped at 400 000 characters and background pictures at 600 KB (embedded), which keeps survey
  documents small enough for the respondent apps.
- The phone (CAPI) app shows the designed welcome page; it does not show the Thank you page because interviewers
  end interviews themselves.
