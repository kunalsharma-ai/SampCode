/**
 * The SampCode survey JSON format in words, and a complete example survey (issue #257). The AI Survey
 * Architect's prompt uses the guide, and the studio's JSON tab offers both, so surveys generated in SampCode or
 * by another AI tool follow the format the importer expects. Every survey is still validated by the schema.
 */

export const SURVEY_FORMAT_GUIDE = `
## SampCode survey definition (schemaVersion 1)

A survey is one JSON object:
{
  "schemaVersion": 1,
  "title": string,
  "language": BCP 47 tag of the source text, e.g. "en",
  "welcome"?: string, "thankYou"?: string,
  "settings": { "allowBack": boolean, "showProgress": boolean },
  "pages": Page[]            (at least one),
  "terminations": Termination[],
  "quotas": Quota[]
}

Page: { "id": "P1", "title"?: string, "condition"?: Expr, "questions": Element[] (at least one) }
Page ids: letters, digits, "_" or "-", up to 64 characters.

Every element has "id" (a variable name: starts with a letter, then letters, digits or "_", max 64,
not one of and/or/not/in/true/false/null) and "type". Question ids are unique across the survey and
become the column names in the data, so use the questionnaire's own numbering (S1, Q3a, AGE).

Common question fields: "text" (required), "help"?, "condition"? (show only when true),
"required" (default true), "validations": [{ "expr": Expr, "message": string }].

Types:
- "single": "options": Option[], "randomize": boolean
- "multi": "options": Option[], "randomize": boolean, "minSelected"?: int, "maxSelected"?: int
- "open": "multiline": boolean, "maxLength": int (default 2000)
- "numeric": "min"?: number, "max"?: number, "integer": boolean, "unit"?: string,
  "display": "input" | "slider" (a slider needs min and max), "step"?: number, "minLabel"?, "maxLabel"?
- "scale": rating scale, one whole number: "min" (default 0), "max" (default 10), "minLabel"?, "maxLabel"?,
  "nps": boolean (Net Promoter Score, must be 0-10), "dontKnow"?: { "code": int outside the scale, "label" }
- "ranking": "options": Option[] (2-30), "randomize": boolean, "rankCount"?: int (rank only the top N).
  Stored as the codes in rank order. In expressions RANK.2 is the rank given to code 2 (1 = first).
- "sum": constant sum: "options": Option[], "total": number (default 100), "integer": boolean, "unit"?,
  "randomize": boolean. In expressions SPEND.1 is the amount given to code 1.
- "grid": "rows": [{ "id": "r1", "label": string }], "columns": Option[] (single choice per row; add "multiple": true for checkboxes, several columns per row),
  "randomizeRows": boolean. Each row is stored as <questionId>_<rowId>.
- "photo": the respondent or interviewer takes a photo (a receipt, a shelf). No extra fields. Only use it
  when the questionnaire asks for a photo; it is stored privately.
- "info": text only, no answer: { "id", "type": "info", "text", "condition"? }

Option: { "code": integer, "label": string, "anchor"?: true (stays in place when randomized),
"exclusive"?: true (multi only: clears the other answers, e.g. "None of these") }.
Never add "media" or option "image" fields: files are uploaded by people in the studio.
Answer codes are what is stored in the data. Keep the questionnaire's codes. Use 1..n when the
questionnaire gives none, and the usual 97/98/99 style codes for Other / Don't know / None if the
questionnaire uses them.

Termination: { "id": "T_UNDERAGE", "condition": Expr, "status": "terminate" | "quality_fail", "label"?: string,
"message"?: string (shown to the respondent on the end page when this rule ends the interview) }
Terminations are checked after every page. Write them as the condition that should END the interview.
Screening: a screener question is a normal question; who does NOT qualify is a termination on it, e.g.
{ "id": "T_S1", "condition": "S1 in [4, 5]", "status": "terminate", "message": "Thank you. This survey is for aerospace professionals." }.
Skip logic: there is no "skipLogic" list. A question or page that is asked only for some respondents
gets a "condition" (show only when true), e.g. "condition": "S2 == 1"; a question skipped to is simply
the next question whose condition is true.

Quota: { "id": "QT_MEN", "label"?: string, "condition": Expr, "target": int }
Respondents matching the condition count toward the target at completion; once full, further
matching respondents end as over quota.

Piping: write {{Q1}} inside text to show the respondent's answer label for Q1.

## Expression language (Expr)

Operators: == != < <= > >= and or not, arithmetic + - * /, parentheses, "x in [1, 2, 3]".
Variables are question ids (grid rows as Q5.r1, ranking and constant sum items as Q7.3). Literals: numbers, "strings", true, false, null.
Functions:
- answered(Q)          true when Q has an answer
- selected(Q, code)    choice question: code was selected (use this, never Q == code, for multi); selected(Q, 1, 2) = any of them
- count(Q)             number of codes selected in a multi
- len(Q)               length of an open answer
- sum(a, b, ...), min(...), max(...), abs(x), round(x)
A condition may refer only to questions asked earlier: on an earlier page, or earlier on the same page.

## Rules

1. Return the COMPLETE survey definition, not a fragment.
2. When editing an existing draft, change only what the instruction asks. Keep every other id,
   answer code, text and condition exactly as it is: published data depends on them.
3. Do not invent questions, answer options, quotas or quota targets that the brief or document does
   not support. If something is ambiguous or missing, make the most reasonable choice and list it in
   "assumptions" so a programmer can confirm it.
4. Screen-outs in the questionnaire ("TERMINATE if ...", "CLOSE", "THANK AND END") become terminations.
   Routing instructions ("ASK IF ...", "SKIP TO ...") become question or page conditions.
5. Put questions on the same page only when they belong together; a condition can depend on an
   earlier question on the same page.
6. Programming notes in the questionnaire (e.g. "RANDOMIZE", "ANCHOR", "MULTI-SELECT", "EXCLUSIVE")
   map to the fields above. Notes you cannot represent go in "assumptions".
`.trim();

/**
 * A complete example survey in SampCode's own format: a screener that ends the interview with a message for
 * people who do not qualify, questions shown only to some respondents (conditions), the common question types
 * and a quota. It imports with no rewrites (a unit test checks it).
 */
export const EXAMPLE_SURVEY = {
  schemaVersion: 1,
  title: 'Example: coffee habits',
  language: 'en',
  welcome: 'Thank you for taking part. This survey takes about 5 minutes.',
  thankYou: 'Thank you, your answers have been saved.',
  settings: { allowBack: true, showProgress: true },
  pages: [
    {
      id: 'P1',
      title: 'About you',
      questions: [
        { id: 'S1', type: 'numeric', text: 'How old are you?', min: 0, max: 120, integer: true },
        {
          id: 'S2',
          type: 'single',
          text: 'How often do you drink coffee?',
          options: [
            { code: 1, label: 'Every day' },
            { code: 2, label: 'A few times a week' },
            { code: 3, label: 'Less often' },
            { code: 4, label: 'Never' },
          ],
        },
      ],
    },
    {
      id: 'P2',
      title: 'Your coffee',
      questions: [
        {
          id: 'Q1',
          type: 'multi',
          text: 'Where do you buy coffee?',
          randomize: true,
          options: [
            { code: 1, label: 'Coffee shop' },
            { code: 2, label: 'Supermarket' },
            { code: 3, label: 'Online' },
            { code: 97, label: 'Somewhere else', anchor: true },
            { code: 99, label: 'None of these', anchor: true, exclusive: true },
          ],
        },
        { id: 'Q1_OTHER', type: 'open', text: 'Where else do you buy coffee?', condition: 'selected(Q1, 97)' },
        {
          id: 'Q2',
          type: 'scale',
          text: 'How much do you enjoy your daily coffee?',
          min: 1,
          max: 5,
          minLabel: 'Not at all',
          maxLabel: 'Very much',
        },
        {
          id: 'Q3',
          type: 'scale',
          text: 'How likely are you to recommend your usual coffee brand to a friend?',
          min: 0,
          max: 10,
          nps: true,
        },
      ],
    },
    {
      id: 'P3',
      title: 'Coffee shops',
      condition: 'selected(Q1, 1)',
      questions: [
        {
          id: 'Q4',
          type: 'grid',
          text: 'How do you rate your usual coffee shop on…',
          rows: [
            { id: 'r1', label: 'Taste' },
            { id: 'r2', label: 'Price' },
            { id: 'r3', label: 'Service' },
          ],
          columns: [
            { code: 1, label: 'Poor' },
            { code: 2, label: 'Fair' },
            { code: 3, label: 'Good' },
            { code: 4, label: 'Excellent' },
          ],
        },
      ],
    },
    {
      id: 'P4',
      questions: [{ id: 'Q5', type: 'open', text: 'Anything else you would like to tell us?', multiline: true, required: false }],
    },
  ],
  terminations: [
    {
      id: 'T_UNDER18',
      condition: 'S1 < 18',
      status: 'terminate',
      label: 'Under 18',
      message: 'Thank you for your interest. This survey is only for people aged 18 or over.',
    },
    {
      id: 'T_NO_COFFEE',
      condition: 'selected(S2, 4)',
      status: 'terminate',
      label: 'Does not drink coffee',
      message: 'Thank you. This survey is for coffee drinkers, so it ends here.',
    },
  ],
  quotas: [{ id: 'QT_DAILY', label: 'Daily drinkers', condition: 'selected(S2, 1)', target: 200 }],
};
