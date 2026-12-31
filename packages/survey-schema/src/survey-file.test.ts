import { describe, expect, it } from 'vitest';
import {
  SURVEY_FILE_FORMAT,
  SURVEY_TEMPLATES,
  THEME_PRESETS,
  applyThemePreset,
  defaultPresentation,
  fromJsonString,
  readSurveyFile,
  themeSchema,
} from './index.js';

describe('SampCode survey files', () => {
  const definition = SURVEY_TEMPLATES[0]!.definition;
  it('reads a survey file with its design', () => {
    const presentation = defaultPresentation();
    const r = readSurveyFile(JSON.stringify({ format: SURVEY_FILE_FORMAT, version: 1, name: 'My survey', definition, presentation }));
    expect(r.ok && r.name).toBe('My survey');
    expect(r.ok && r.presentation?.theme.accent).toBe(presentation.theme.accent);
  });
  it('reads a bare definition (the JSON tab) and refuses anything else', () => {
    const r = readSurveyFile(JSON.stringify(definition));
    expect(r.ok && r.definition.pages.length).toBe(definition.pages.length);
    expect(readSurveyFile('nope')).toMatchObject({ ok: false });
    expect(readSurveyFile('{"hello":1}')).toMatchObject({ ok: false });
    expect(readSurveyFile(JSON.stringify({ format: SURVEY_FILE_FORMAT, definition: { pages: 'x' } }))).toMatchObject({ ok: false });
  });

  it('reads a survey sent as a JSON string (Kunal 2026-12-31)', () => {
    // The whole file as a string, and twice encoded.
    const once = readSurveyFile(JSON.stringify(JSON.stringify(definition)));
    expect(once.ok && once.definition.pages.length).toBe(definition.pages.length);
    const twice = readSurveyFile(JSON.stringify(JSON.stringify(JSON.stringify(definition))));
    expect(twice.ok).toBe(true);
    // A survey file whose definition is a JSON string.
    const wrapped = readSurveyFile(JSON.stringify({ format: SURVEY_FILE_FORMAT, definition: JSON.stringify(definition) }));
    expect(wrapped.ok).toBe(true);
    // Text that is not JSON inside stays an error, and plain strings are left alone.
    expect(readSurveyFile(JSON.stringify('{not json'))).toMatchObject({ ok: false });
    expect(fromJsonString('hello')).toBe('hello');
    expect(fromJsonString(42)).toBe(42);
  });
});

describe('switching designs', () => {
  it('keeps logo, labels, header and footer; resets the rest of the look', () => {
    const current = themeSchema.parse({
      ...THEME_PRESETS.glassAurora!.theme,
      preset: 'glassAurora',
      logo: 'data:image/png;base64,AAAA',
      nextLabel: 'Go',
      headerText: 'Acme',
      footerText: 'Privacy',
    });
    const t = applyThemePreset(current, 'paper');
    expect(t).toMatchObject({ preset: 'paper', logo: current.logo, nextLabel: 'Go', headerText: 'Acme', footerText: 'Privacy' });
    expect(t.decoration).toBe(THEME_PRESETS.paper!.theme.decoration ?? 'none');
    expect(t.cardStyle).toBe('flat');
    expect(applyThemePreset(current, 'nope')).toBe(current);
  });
});
