'use client';
/**
 * Greetings (ADR 0095): the member's own greeting choices, in Settings > Application view settings. Saved to their
 * account (PUT /api/me/greetings/prefs), so they follow them across devices.
 *
 *   Greetings   Cinematic (animated) · Light (small calm cards, no full-screen welcome) · Off (none at all)
 *   Sounds      off until switched on; volume; "Play a sample" (a click, so the browser allows it)
 *   Preview     shows a greeting right now
 */
import { useEffect, useState } from 'react';
import { Play, Sparkles } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { Button, SegmentedControl, Slider, Switch } from '@/components/quantum';
import { previewGreeting } from '@/lib/greetings/engine';
import { loadGreetingData, updateCachedPrefs } from '@/lib/greetings/client';
import { DEFAULT_PREFS, type GreetingData, type GreetingLevel, type GreetingPrefs } from '@/lib/greetings/types';

export function GreetingPrefsPanel() {
  const me = useMe();
  const [prefs, setPrefs] = useState<GreetingPrefs | null>(null);
  const [data, setData] = useState<GreetingData | null>(null);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  useEffect(() => {
    if (!me) return;
    void loadGreetingData(me.id).then((d) => {
      setData(d);
      setPrefs(d?.prefs ?? DEFAULT_PREFS);
    });
  }, [me]);

  const save = async (patch: Partial<GreetingPrefs>) => {
    if (!prefs || !me) return;
    const next = { ...prefs, ...patch };
    setPrefs(next);
    setState('saving');
    try {
      const saved = await api<GreetingPrefs>('/me/greetings/prefs', { method: 'PUT', body: next });
      updateCachedPrefs(me.id, saved);
      setState('saved');
    } catch {
      setState('error');
    }
  };

  const preview = () => {
    if (!prefs) return;
    const g = previewGreeting('daily', data, 'card', new Date());
    window.dispatchEvent(new CustomEvent('sampcode:greeting-preview', { detail: { greeting: g, prefs } }));
  };

  if (!prefs) return <p className="muted small">Loading your greeting settings…</p>;
  return (
    <div className="stack" style={{ gap: 14 }} data-testid="greeting-prefs">
      <div>
        <p className="small" style={{ margin: '0 0 6px', fontWeight: 650 }}>
          Greetings
        </p>
        <SegmentedControl<GreetingLevel>
          label="Greetings"
          value={prefs.level}
          onChange={(level) => void save({ level })}
          options={[
            { value: 'cinematic', label: 'Cinematic' },
            { value: 'light', label: 'Light' },
            { value: 'off', label: 'Off' },
          ]}
        />
        <p className="muted small" style={{ margin: '6px 0 0' }}>
          {prefs.level === 'cinematic'
            ? 'Animated greetings: a short welcome after signing in, and a small card at most once a day.'
            : prefs.level === 'light'
              ? 'Small, calm cards only: no full-screen welcome and no movement.'
              : 'No greetings at all. The dashboard still says hello.'}
        </p>
      </div>
      <Switch
        checked={prefs.sound}
        onChange={(sound) => void save({ sound })}
        label="Greeting sounds"
        description="A soft chime with greetings and a short celebration for milestones. Never plays on its own before you have clicked in the page, and never on the phone pages."
        disabled={prefs.level === 'off'}
        data-testid="greeting-sound"
      />
      {prefs.sound && prefs.level !== 'off' ? (
        <div className="row" style={{ alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 220px' }}>
            <Slider
              label="Sound volume"
              value={prefs.volume}
              onChange={(volume) => setPrefs({ ...prefs, volume })}
              data-testid="greeting-volume"
            />
          </div>
          <Button
            variant="secondary"
            onClick={() => {
              void save({ volume: prefs.volume });
              void import('@/lib/greetings/sound').then((s) => s.playGreetingSound('welcome', prefs.volume, true));
            }}
            data-testid="greeting-sound-test"
          >
            <Play size={15} aria-hidden /> Save and play a sample
          </Button>
        </div>
      ) : null}
      <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <Button variant="secondary" onClick={preview} disabled={prefs.level === 'off'} data-testid="greeting-preview">
          <Sparkles size={15} aria-hidden /> Preview a greeting
        </Button>
        <span className="muted small" aria-live="polite">
          {state === 'saving'
            ? 'Saving…'
            : state === 'saved'
              ? 'Saved to your account.'
              : state === 'error'
                ? 'Could not save. Try again.'
                : ''}
        </span>
      </div>
    </div>
  );
}
