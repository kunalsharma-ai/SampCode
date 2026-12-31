'use client';
/**
 * Settings > Greetings (Kunal 2026-12-31, ADR 0094): the organization's greeting manager, for administrators (like
 * every organization section of Settings; the API refuses everyone else).
 *
 *   - each kind of greeting: on/off, which roles get it, its look, how often (daily);
 *   - messages: the built-in library (hide / show) and the organization's own (add, edit, archive, restore, delete),
 *     optionally for a time of day and between two dates;
 *   - special occasions: dates (once or every year), look, words and roles;
 *   - Preview shows any of them right now (full screen or as the corner card), before saving.
 *
 * Nothing is saved until Save; Discard goes back to what is saved.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, Eye, PartyPopper, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote, Shell } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { SettingsNav } from '@/components/SettingsNav';
import { Button, Checkbox, Switch } from '@/components/quantum';
import { ALL_LIBRARY } from '@/lib/greetings/library';
import { previewGreeting } from '@/lib/greetings/engine';
import { loadGreetingData } from '@/lib/greetings/client';
import {
  CATEGORIES,
  CATEGORY_LABELS,
  DEFAULT_STYLE,
  OCCASION_THEMES,
  STYLES,
  STYLE_LABELS,
  TIMES,
  type AdminSettings,
  type GreetingCategory,
  type GreetingData,
  type GreetingStyle,
  type OccasionTheme,
  type Role,
} from '@/lib/greetings/types';
import './greetings-admin.css';

const ROLES: Array<{ value: Role; label: string }> = [
  { value: 'ADMIN', label: 'Admins' },
  { value: 'PROGRAMMER', label: 'Programmers' },
  { value: 'VIEWER', label: 'Viewers' },
  { value: 'INTERVIEWER', label: 'Interviewers' },
];
const TIME_LABELS: Record<(typeof TIMES)[number], string> = {
  any: 'Any time',
  morning: 'Morning (5-12)',
  afternoon: 'Afternoon (12-17)',
  evening: 'Evening (17-21)',
  night: 'Night (21-5)',
};
const THEME_LABELS: Record<OccasionTheme, string> = {
  fireworks: 'Fireworks',
  lanterns: 'Lanterns',
  confetti: 'Confetti',
  aurora: 'Aurora',
};
/** Categories with their own messages in the editor (occasions have theirs in the occasion list). */
const MESSAGE_CATEGORIES = CATEGORIES;

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `m${Date.now().toString(36)}`);
const today = () => new Date().toISOString().slice(0, 10);

type Msg = AdminSettings['messages'][number];
type Occ = AdminSettings['occasions'][number];

export default function GreetingSettingsPage() {
  const me = useMe();
  const admin = me?.role === 'ADMIN';
  const [saved, setSaved] = useState<AdminSettings | null>(null);
  const [draft, setDraft] = useState<AdminSettings | null>(null);
  const [data, setData] = useState<GreetingData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<GreetingCategory | 'all'>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [adding, setAdding] = useState<Msg | null>(null);
  const [addingOcc, setAddingOcc] = useState<Occ | null>(null);

  const load = useCallback(async () => {
    try {
      const s = await api<AdminSettings>('/tenant/greetings');
      setSaved(s);
      setDraft(structuredClone(s));
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => {
    if (!admin) return;
    void load();
  }, [admin, load]);
  useEffect(() => {
    if (me) void loadGreetingData(me.id).then(setData);
  }, [me]);

  const dirty = useMemo(() => !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const patch = (fn: (d: AdminSettings) => void) =>
    setDraft((d) => {
      if (!d) return d;
      const next = structuredClone(d);
      fn(next);
      return next;
    });

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      const s = await api<AdminSettings>('/tenant/greetings', { method: 'PUT', body: draft });
      setSaved(s);
      setDraft(structuredClone(s));
      setNotice('Greetings saved. Members see the changes from their next session.');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const preview = (
    category: GreetingCategory,
    variant: 'stage' | 'card',
    o: { title?: string; subtitle?: string; theme?: OccasionTheme; messageId?: string; style?: GreetingStyle | null } = {},
  ) => {
    const style = o.style !== undefined ? o.style : (draft?.categories[category].style ?? null);
    const g = previewGreeting(
      category,
      data,
      category === 'survey_created' || category === 'survey_launched' ? 'card' : variant,
      new Date(),
      { ...o, style },
    );
    g.eyebrow = `Preview · ${g.eyebrow}`;
    window.dispatchEvent(
      new CustomEvent('sampcode:greeting-preview', {
        detail: { greeting: g, prefs: { ...(data?.prefs ?? { sound: false, volume: 40 }), level: 'cinematic' } },
      }),
    );
  };

  if (me && !admin)
    return (
      <Shell>
        <PageHeader icon={PartyPopper} tone={4} title="Greetings" help="page.greetings" />
        <SettingsNav />
        <p className="muted" style={{ marginTop: 16 }}>
          Only administrators can manage the organization&apos;s greetings. Your own choices (cinematic, light or off, and sounds) are in
          Application view settings.
        </p>
      </Shell>
    );

  const messages = (draft?.messages ?? []).filter((m) => (filter === 'all' || m.category === filter) && (showArchived || !m.archived));
  const builtIns = ALL_LIBRARY.filter((m) => filter === 'all' || m.category === filter);

  return (
    <Shell>
      <PageHeader
        icon={PartyPopper}
        tone={4}
        title="Greetings"
        help="page.greetings"
        actions={
          draft ? (
            <div className="row" style={{ gap: 8 }}>
              <Button
                variant="ghost"
                disabled={!dirty || busy}
                onClick={() => saved && setDraft(structuredClone(saved))}
                data-testid="greetings-discard"
              >
                Discard
              </Button>
              <Button variant="primary" disabled={!dirty || busy} onClick={() => void save()} data-testid="greetings-save">
                {busy ? 'Saving…' : 'Save'}
              </Button>
            </div>
          ) : null
        }
      >
        Welcome messages for your team: after signing in, daily, welcome back, milestones, special occasions and survey launches.
      </PageHeader>
      <SettingsNav />
      <ErrorNote error={error} />
      {notice ? (
        <p className="ok-text" role="status">
          {notice}
        </p>
      ) : null}
      {draft ? (
        <div className="stack ga-page" data-testid="greetings-manager">
          {/* ---- Kinds of greetings ---- */}
          <section className="panel stack" aria-labelledby="ga-cats">
            <div className="row ga-head">
              <h2 id="ga-cats">Kinds of greetings</h2>
              <span className="muted small">Each member can still choose Cinematic, Light or Off for themselves.</span>
            </div>
            <div className="ga-cats">
              {CATEGORIES.map((c) => {
                const cs = draft.categories[c];
                return (
                  <article key={c} className={`ga-cat${cs.enabled ? '' : ' off'}`} data-testid={`greeting-cat-${c}`}>
                    <div className="ga-cat-top">
                      <div>
                        <h3>{CATEGORY_LABELS[c].label}</h3>
                        <p className="muted small">{CATEGORY_LABELS[c].help}</p>
                      </div>
                      <Switch
                        checked={cs.enabled}
                        onChange={(on) => patch((d) => void (d.categories[c].enabled = on))}
                        label={`${CATEGORY_LABELS[c].label} on`}
                        data-testid={`greeting-cat-${c}-on`}
                      />
                    </div>
                    <fieldset className="ga-roles" disabled={!cs.enabled}>
                      <legend className="small">Who gets it</legend>
                      {ROLES.map((r) => (
                        <Checkbox
                          key={r.value}
                          label={r.label}
                          checked={cs.roles.includes(r.value)}
                          onChange={(e) =>
                            patch((d) => {
                              const set = new Set(d.categories[c].roles);
                              if (e.target.checked) set.add(r.value);
                              else set.delete(r.value);
                              d.categories[c].roles = ROLES.map((x) => x.value).filter((x) => set.has(x));
                            })
                          }
                        />
                      ))}
                    </fieldset>
                    <div className="ga-cat-row">
                      <label className="ga-field">
                        <span className="small">Look</span>
                        <select
                          value={cs.style ?? ''}
                          disabled={!cs.enabled}
                          onChange={(e) => patch((d) => void (d.categories[c].style = (e.target.value || null) as GreetingStyle | null))}
                          data-testid={`greeting-cat-${c}-style`}
                        >
                          <option value="">Default: {STYLE_LABELS[DEFAULT_STYLE[c]].split(' (')[0]}</option>
                          {STYLES.map((s) => (
                            <option key={s} value={s}>
                              {STYLE_LABELS[s]}
                            </option>
                          ))}
                        </select>
                      </label>
                      {c === 'daily' ? (
                        <label className="ga-field">
                          <span className="small">How often</span>
                          <select
                            value={cs.frequency}
                            disabled={!cs.enabled}
                            onChange={(e) => patch((d) => void (d.categories.daily.frequency = e.target.value as 'day'))}
                          >
                            <option value="day">Once a day</option>
                            <option value="week">Once a week</option>
                            <option value="session">Every new session</option>
                          </select>
                        </label>
                      ) : null}
                      {c === 'welcome_back' ? (
                        <label className="ga-field">
                          <span className="small">After days away</span>
                          <input
                            type="number"
                            min={1}
                            max={60}
                            value={draft.welcomeBackDays}
                            disabled={!cs.enabled}
                            onChange={(e) =>
                              patch((d) => void (d.welcomeBackDays = Math.max(1, Math.min(60, Number(e.target.value) || 1))))
                            }
                          />
                        </label>
                      ) : null}
                    </div>
                    <div className="ga-cat-actions">
                      {c === 'survey_created' || c === 'survey_launched' ? (
                        <Button variant="ghost" onClick={() => preview(c, 'card')} data-testid={`greeting-preview-${c}`}>
                          <Eye size={14} aria-hidden /> Preview
                        </Button>
                      ) : (
                        <>
                          <Button variant="ghost" onClick={() => preview(c, 'stage')} data-testid={`greeting-preview-${c}`}>
                            <Eye size={14} aria-hidden /> Full screen
                          </Button>
                          <Button variant="ghost" onClick={() => preview(c, 'card')}>
                            <Eye size={14} aria-hidden /> Card
                          </Button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* ---- Messages ---- */}
          <section className="panel stack" aria-labelledby="ga-msgs">
            <div className="row ga-head">
              <h2 id="ga-msgs">Messages</h2>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <label className="ga-field inline">
                  <span className="small">Show</span>
                  <select
                    value={filter}
                    onChange={(e) => setFilter(e.target.value as GreetingCategory | 'all')}
                    data-testid="greeting-msg-filter"
                  >
                    <option value="all">All kinds</option>
                    {MESSAGE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {CATEGORY_LABELS[c].label}
                      </option>
                    ))}
                  </select>
                </label>
                <Checkbox label="Show archived" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
                <Button
                  variant="secondary"
                  onClick={() =>
                    setAdding({
                      id: newId(),
                      category: filter === 'all' ? 'daily' : filter,
                      title: '',
                      subtitle: '',
                      time: 'any',
                      startsOn: '',
                      endsOn: '',
                      archived: false,
                      updatedAt: '',
                    })
                  }
                  data-testid="greeting-add-message"
                >
                  <Plus size={15} aria-hidden /> Add message
                </Button>
              </div>
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              Placeholders: <code>{'{name}'}</code> first name, <code>{'{org}'}</code> organization, <code>{'{weekday}'}</code>. Welcome
              back also knows <code>{'{survey}'}</code>, <code>{'{days}'}</code> and <code>{'{count}'}</code>; plan changes{' '}
              <code>{'{plan}'}</code>; occasions <code>{'{occasion}'}</code> and <code>{'{years}'}</code>. A message whose placeholder has
              no value for someone is skipped for them.
            </p>
            {adding ? (
              <MessageForm
                value={adding}
                onChange={setAdding}
                onCancel={() => setAdding(null)}
                onPreview={(m) => preview(m.category, 'card', { title: m.title, subtitle: m.subtitle })}
                onDone={(m) => {
                  patch((d) => void d.messages.push(m));
                  setAdding(null);
                }}
              />
            ) : null}
            <h3 className="ga-sub">Your messages</h3>
            {messages.length ? (
              <ul className="ga-list" data-testid="greeting-own-messages">
                {messages.map((m) => (
                  <OwnMessage
                    key={m.id}
                    m={m}
                    onChange={(next) => patch((d) => void (d.messages = d.messages.map((x) => (x.id === m.id ? next : x))))}
                    onDelete={() => patch((d) => void (d.messages = d.messages.filter((x) => x.id !== m.id)))}
                    onPreview={() => preview(m.category, 'card', { title: m.title, subtitle: m.subtitle })}
                  />
                ))}
              </ul>
            ) : (
              <p className="muted small">
                No messages of your own yet{filter === 'all' ? '' : ' for this kind'}. The built-in ones below are used.
              </p>
            )}
            <details className="ga-builtins">
              <summary>
                Built-in messages ({builtIns.length}) <span className="muted small">· hide the ones you don&apos;t want</span>
              </summary>
              <ul className="ga-list">
                {builtIns.map((m) => {
                  const hidden = draft.categories[m.category].hiddenBuiltIns.includes(m.id);
                  return (
                    <li key={m.id} className={`ga-item${hidden ? ' archived' : ''}`} data-testid={`greeting-builtin-${m.id}`}>
                      <div className="ga-item-text">
                        <span className="ga-chip">{CATEGORY_LABELS[m.category].label}</span>
                        {m.time && m.time !== 'any' ? <span className="ga-chip muted">{TIME_LABELS[m.time]}</span> : null}
                        <strong>{m.title}</strong>
                        {m.subtitle ? <span className="muted"> {m.subtitle}</span> : null}
                      </div>
                      <div className="ga-item-actions">
                        <Button
                          variant="ghost"
                          onClick={() => preview(m.category, 'card', { messageId: m.id })}
                          aria-label={`Preview: ${m.title}`}
                        >
                          <Eye size={14} aria-hidden />
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() =>
                            patch((d) => {
                              const list = d.categories[m.category].hiddenBuiltIns;
                              d.categories[m.category].hiddenBuiltIns = hidden ? list.filter((x) => x !== m.id) : [...list, m.id];
                            })
                          }
                        >
                          {hidden ? 'Show again' : 'Hide'}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </details>
          </section>

          {/* ---- Occasions ---- */}
          <section className="panel stack" aria-labelledby="ga-occ">
            <div className="row ga-head">
              <h2 id="ga-occ">Special occasions</h2>
              <Button
                variant="secondary"
                onClick={() =>
                  setAddingOcc({
                    id: newId(),
                    name: '',
                    startsOn: today(),
                    endsOn: today(),
                    yearly: true,
                    theme: 'fireworks',
                    title: '',
                    subtitle: '',
                    roles: ROLES.map((r) => r.value),
                    archived: false,
                    updatedAt: '',
                  })
                }
                data-testid="greeting-add-occasion"
              >
                <Plus size={15} aria-hidden /> Add occasion
              </Button>
            </div>
            <Switch
              checked={draft.builtInOccasions}
              onChange={(on) => patch((d) => void (d.builtInOccasions = on))}
              label="Built-in occasions"
              description="New Year's Eve and New Year's Day, each member's SampCode anniversary, and the organization's anniversary (for administrators). Dates come from the calendar and from when each account and the organization were created."
              data-testid="greeting-builtin-occasions"
            />
            <p className="muted small" style={{ margin: 0 }}>
              Festivals and company days differ from place to place, so add yours here with their dates. SampCode keeps no birthdays, so
              birthday greetings are not offered.
            </p>
            {addingOcc ? (
              <OccasionForm
                value={addingOcc}
                onChange={setAddingOcc}
                onCancel={() => setAddingOcc(null)}
                onPreview={(o) => preview('occasion', 'stage', { title: o.title || o.name, subtitle: o.subtitle, theme: o.theme })}
                onDone={(o) => {
                  patch((d) => void d.occasions.push(o));
                  setAddingOcc(null);
                }}
              />
            ) : null}
            {draft.occasions.filter((o) => showArchived || !o.archived).length ? (
              <ul className="ga-list" data-testid="greeting-occasions">
                {draft.occasions
                  .filter((o) => showArchived || !o.archived)
                  .map((o) => (
                    <li key={o.id} className={`ga-item${o.archived ? ' archived' : ''}`}>
                      <div className="ga-item-text">
                        <span className="ga-chip">{THEME_LABELS[o.theme]}</span>
                        <strong>{o.name}</strong>
                        <span className="muted">
                          {' '}
                          {o.yearly ? 'every year, ' : ''}
                          {o.yearly ? o.startsOn.slice(5) : o.startsOn}
                          {o.endsOn && o.endsOn !== o.startsOn ? ` to ${o.yearly ? o.endsOn.slice(5) : o.endsOn}` : ''} ·{' '}
                          {o.title || o.name}
                        </span>
                      </div>
                      <div className="ga-item-actions">
                        <Button
                          variant="ghost"
                          onClick={() => preview('occasion', 'stage', { title: o.title || o.name, subtitle: o.subtitle, theme: o.theme })}
                          aria-label={`Preview ${o.name}`}
                        >
                          <Eye size={14} aria-hidden />
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() =>
                            patch((d) => void (d.occasions = d.occasions.map((x) => (x.id === o.id ? { ...x, archived: !x.archived } : x))))
                          }
                        >
                          {o.archived ? <RotateCcw size={14} aria-hidden /> : <Archive size={14} aria-hidden />}{' '}
                          {o.archived ? 'Restore' : 'Archive'}
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() => patch((d) => void (d.occasions = d.occasions.filter((x) => x.id !== o.id)))}
                          aria-label={`Delete ${o.name}`}
                        >
                          <Trash2 size={14} aria-hidden />
                        </Button>
                      </div>
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="muted small">No occasions of your own yet.</p>
            )}
          </section>
          {dirty ? (
            <div className="ga-savebar" role="region" aria-label="Unsaved greeting changes">
              <span>You have unsaved changes.</span>
              <Button variant="ghost" onClick={() => saved && setDraft(structuredClone(saved))}>
                Discard
              </Button>
              <Button variant="primary" onClick={() => void save()} disabled={busy}>
                {busy ? 'Saving…' : 'Save'}
              </Button>
            </div>
          ) : null}
        </div>
      ) : admin ? (
        <p className="muted">Loading…</p>
      ) : null}
    </Shell>
  );
}

function MessageFields({ value, onChange }: { value: Msg; onChange: (m: Msg) => void }) {
  return (
    <div className="ga-form-grid">
      <label className="ga-field">
        <span className="small">Kind</span>
        <select value={value.category} onChange={(e) => onChange({ ...value, category: e.target.value as GreetingCategory })}>
          {MESSAGE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c].label}
            </option>
          ))}
        </select>
      </label>
      <label className="ga-field">
        <span className="small">Time of day</span>
        <select value={value.time} onChange={(e) => onChange({ ...value, time: e.target.value as Msg['time'] })}>
          {TIMES.map((t) => (
            <option key={t} value={t}>
              {TIME_LABELS[t]}
            </option>
          ))}
        </select>
      </label>
      <label className="ga-field wide">
        <span className="small">Greeting (up to 120 characters)</span>
        <input
          value={value.title}
          maxLength={120}
          onChange={(e) => onChange({ ...value, title: e.target.value })}
          placeholder="Good morning, {name}! Ready to launch?"
          data-testid="greeting-msg-title"
        />
      </label>
      <label className="ga-field wide">
        <span className="small">Second line (optional, up to 240)</span>
        <input
          value={value.subtitle}
          maxLength={240}
          onChange={(e) => onChange({ ...value, subtitle: e.target.value })}
          placeholder="Your surveys are waiting."
          data-testid="greeting-msg-subtitle"
        />
      </label>
      <label className="ga-field">
        <span className="small">From (optional)</span>
        <input type="date" value={value.startsOn} onChange={(e) => onChange({ ...value, startsOn: e.target.value })} />
      </label>
      <label className="ga-field">
        <span className="small">Until (optional)</span>
        <input
          type="date"
          value={value.endsOn}
          min={value.startsOn || undefined}
          onChange={(e) => onChange({ ...value, endsOn: e.target.value })}
        />
      </label>
    </div>
  );
}

function MessageForm({
  value,
  onChange,
  onCancel,
  onDone,
  onPreview,
}: {
  value: Msg;
  onChange: (m: Msg) => void;
  onCancel: () => void;
  onDone: (m: Msg) => void;
  onPreview: (m: Msg) => void;
}) {
  const bad = !value.title.trim()
    ? 'Write the greeting.'
    : value.startsOn && value.endsOn && value.endsOn < value.startsOn
      ? 'The end date is before the start date.'
      : '';
  return (
    <div className="ga-form" data-testid="greeting-message-form">
      <MessageFields value={value} onChange={onChange} />
      <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button
          variant="primary"
          disabled={!!bad}
          onClick={() => onDone({ ...value, title: value.title.trim(), subtitle: value.subtitle.trim() })}
          data-testid="greeting-msg-add"
        >
          Add to the list
        </Button>
        <Button variant="secondary" disabled={!value.title.trim()} onClick={() => onPreview(value)}>
          <Eye size={14} aria-hidden /> Preview
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        {bad && value.title ? <span className="small warn-text">{bad}</span> : null}
        <span className="muted small">Then press Save at the top.</span>
      </div>
    </div>
  );
}

function OwnMessage({
  m,
  onChange,
  onDelete,
  onPreview,
}: {
  m: Msg;
  onChange: (m: Msg) => void;
  onDelete: () => void;
  onPreview: () => void;
}) {
  const [editing, setEditing] = useState(false);
  if (editing)
    return (
      <li className="ga-item editing">
        <div style={{ flex: 1 }}>
          <MessageFields value={m} onChange={onChange} />
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <Button variant="secondary" onClick={() => setEditing(false)} disabled={!m.title.trim()}>
              Done
            </Button>
            <Button variant="ghost" onClick={onPreview}>
              <Eye size={14} aria-hidden /> Preview
            </Button>
          </div>
        </div>
      </li>
    );
  return (
    <li className={`ga-item${m.archived ? ' archived' : ''}`} data-testid="greeting-own-message">
      <div className="ga-item-text">
        <span className="ga-chip">{CATEGORY_LABELS[m.category].label}</span>
        {m.time !== 'any' ? <span className="ga-chip muted">{TIME_LABELS[m.time]}</span> : null}
        {m.startsOn || m.endsOn ? (
          <span className="ga-chip muted">
            {m.startsOn || '…'} – {m.endsOn || '…'}
          </span>
        ) : null}
        {m.archived ? <span className="ga-chip muted">Archived</span> : null}
        <strong>{m.title}</strong>
        {m.subtitle ? <span className="muted"> {m.subtitle}</span> : null}
      </div>
      <div className="ga-item-actions">
        <Button variant="ghost" onClick={onPreview} aria-label={`Preview: ${m.title}`}>
          <Eye size={14} aria-hidden />
        </Button>
        <Button variant="ghost" onClick={() => setEditing(true)}>
          Edit
        </Button>
        <Button variant="ghost" onClick={() => onChange({ ...m, archived: !m.archived })}>
          {m.archived ? <RotateCcw size={14} aria-hidden /> : <Archive size={14} aria-hidden />} {m.archived ? 'Restore' : 'Archive'}
        </Button>
        <Button variant="ghost" onClick={onDelete} aria-label={`Delete: ${m.title}`}>
          <Trash2 size={14} aria-hidden />
        </Button>
      </div>
    </li>
  );
}

function OccasionForm({
  value: o,
  onChange,
  onCancel,
  onDone,
  onPreview,
}: {
  value: Occ;
  onChange: (o: Occ) => void;
  onCancel: () => void;
  onDone: (o: Occ) => void;
  onPreview: (o: Occ) => void;
}) {
  const bad = !o.name.trim()
    ? 'Name the occasion.'
    : !o.startsOn
      ? 'Pick the date.'
      : !o.yearly && o.endsOn && o.endsOn < o.startsOn
        ? 'The end date is before the start date.'
        : '';
  return (
    <div className="ga-form" data-testid="greeting-occasion-form">
      <div className="ga-form-grid">
        <label className="ga-field">
          <span className="small">Name</span>
          <input
            value={o.name}
            maxLength={60}
            onChange={(e) => onChange({ ...o, name: e.target.value })}
            placeholder="Diwali"
            data-testid="greeting-occ-name"
          />
        </label>
        <label className="ga-field">
          <span className="small">Look</span>
          <select value={o.theme} onChange={(e) => onChange({ ...o, theme: e.target.value as OccasionTheme })}>
            {OCCASION_THEMES.map((t) => (
              <option key={t} value={t}>
                {THEME_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="ga-field">
          <span className="small">From</span>
          <input
            type="date"
            value={o.startsOn}
            onChange={(e) => onChange({ ...o, startsOn: e.target.value })}
            data-testid="greeting-occ-start"
          />
        </label>
        <label className="ga-field">
          <span className="small">Until</span>
          <input type="date" value={o.endsOn} onChange={(e) => onChange({ ...o, endsOn: e.target.value })} />
        </label>
        <div className="ga-field">
          <Checkbox label="Every year on these dates" checked={o.yearly} onChange={(e) => onChange({ ...o, yearly: e.target.checked })} />
        </div>
        <label className="ga-field wide">
          <span className="small">Greeting (optional: the name is used)</span>
          <input
            value={o.title}
            maxLength={120}
            onChange={(e) => onChange({ ...o, title: e.target.value })}
            placeholder="Happy Diwali, {name}!"
            data-testid="greeting-occ-title"
          />
        </label>
        <label className="ga-field wide">
          <span className="small">Second line (optional)</span>
          <input
            value={o.subtitle}
            maxLength={240}
            onChange={(e) => onChange({ ...o, subtitle: e.target.value })}
            placeholder="Wishing you light and joy."
          />
        </label>
        <fieldset className="ga-roles wide">
          <legend className="small">Who gets it</legend>
          {ROLES.map((r) => (
            <Checkbox
              key={r.value}
              label={r.label}
              checked={o.roles.includes(r.value)}
              onChange={(e) => onChange({ ...o, roles: e.target.checked ? [...o.roles, r.value] : o.roles.filter((x) => x !== r.value) })}
            />
          ))}
        </fieldset>
      </div>
      <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button
          variant="primary"
          disabled={!!bad}
          onClick={() =>
            onDone({ ...o, name: o.name.trim(), title: o.title.trim(), subtitle: o.subtitle.trim(), endsOn: o.endsOn || o.startsOn })
          }
          data-testid="greeting-occ-add"
        >
          Add occasion
        </Button>
        <Button variant="secondary" disabled={!o.name.trim()} onClick={() => onPreview(o)}>
          <Eye size={14} aria-hidden /> Preview
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        {bad && o.name ? <span className="small warn-text">{bad}</span> : null}
        <span className="muted small">Then press Save at the top.</span>
      </div>
    </div>
  );
}
