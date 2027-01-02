'use client';
/**
 * "How it works" demo: survey code is typed line by line on the left, and the question it describes builds itself
 * in the respondent preview on the right, then a respondent picks an answer. The code is SampCode's own survey
 * format (the JSON tab of the builder), so the demo shows what really happens.
 *
 * Runs only while in view, stops for good after three rounds, and shows the finished code and question at once for
 * reduced motion. The full code is in the HTML for search engines and screen readers (the typed copy is hidden).
 */
import { useEffect, useRef, useState } from 'react';
import { Check, Code2, Smartphone } from 'lucide-react';

const LINES = [
  '{',
  '  "id": "BRAND",',
  '  "type": "single",',
  '  "text": "Which coffee brand do you buy most often?",',
  '  "options": [',
  '    { "code": 1, "label": "Blue Hill Roasters" },',
  '    { "code": 2, "label": "Morning Crown" },',
  '    { "code": 3, "label": "Riverside Beans" }',
  '  ],',
  '  "required": true',
  '}',
];
const FULL = LINES.join('\n');
const TEXT_LINE = 3;
const OPTION_LINES = [5, 6, 7];
const OPTIONS = ['Blue Hill Roasters', 'Morning Crown', 'Riverside Beans'];
const CHAR_MS = 24;

export function CodeDemo() {
  const box = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState(FULL.length);
  const [picked, setPicked] = useState<number | null>(1);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
    let visible = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let rounds = 0;
    let pos = 0;
    const step = () => {
      if (!visible) return;
      if (pos < FULL.length) {
        pos += FULL[pos] === ' ' ? 2 : 1;
        setTyped(Math.min(pos, FULL.length));
        timer = setTimeout(step, CHAR_MS);
        return;
      }
      // Typed: a respondent answers, then a short pause and a new round.
      timer = setTimeout(() => {
        setPicked(1);
        rounds += 1;
        if (rounds >= 3) {
          setRunning(false);
          return;
        }
        timer = setTimeout(() => {
          pos = 0;
          setPicked(null);
          setTyped(0);
          timer = setTimeout(step, 400);
        }, 3200);
      }, 700);
    };
    const io = new IntersectionObserver(
      ([e]) => {
        visible = !!e?.isIntersecting;
        clearTimeout(timer);
        if (visible && rounds < 3) {
          setRunning(true);
          if (pos >= FULL.length) {
            pos = 0;
            setPicked(null);
            setTyped(0);
          }
          timer = setTimeout(step, 300);
        }
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      clearTimeout(timer);
    };
  }, []);

  const shown = FULL.slice(0, typed);
  const shownLines = shown.split('\n');
  const lineDone = (n: number) => shownLines.length > n + 1 || (shownLines.length === n + 1 && shownLines[n] === LINES[n]);
  const textVisible = lineDone(TEXT_LINE);
  const caretLine = shownLines.length - 1;

  return (
    <div className="sx-code" ref={box} data-reveal data-testid="sx-code-demo">
      <div className="sx-code-editor">
        <div className="sx-code-bar">
          <Code2 size={15} aria-hidden="true" /> survey.json <span className="sx-code-tag">JSON tab</span>
        </div>
        <pre className="sx-code-pre" aria-hidden="true">
          {LINES.map((l, i) => (
            <span key={i} className="sx-code-line">
              <span className="sx-code-no">{i + 1}</span>
              <span className="sx-code-txt">
                {colour(shownLines[i] ?? '')}
                {running && i === caretLine ? <span className="sx-caret" /> : null}
              </span>
            </span>
          ))}
        </pre>
        <pre className="sr-only">{FULL}</pre>
      </div>
      <div className="sx-code-arrow" aria-hidden="true">
        <span />
      </div>
      <div className="sx-phone" aria-label="What the respondent sees">
        <div className="sx-code-bar">
          <Smartphone size={15} aria-hidden="true" /> Respondent view
        </div>
        <div className="sx-phone-body">
          <div className="sx-phone-progress" aria-hidden="true">
            <span style={{ width: `${Math.round((typed / FULL.length) * 100)}%` }} />
          </div>
          <p className={`sx-phone-q${textVisible ? ' on' : ''}`}>Which coffee brand do you buy most often?</p>
          <ul className="sx-phone-opts">
            {OPTIONS.map((o, i) => (
              <li key={o} className={`${lineDone(OPTION_LINES[i] ?? 99) ? 'on' : ''}${picked === i ? ' picked' : ''}`}>
                <span className="sx-radio" aria-hidden="true">
                  {picked === i ? <Check size={12} /> : null}
                </span>
                {o}
              </li>
            ))}
          </ul>
          <span className={`sx-phone-next${picked !== null ? ' on' : ''}`}>Next</span>
        </div>
      </div>
    </div>
  );
}

/** Light syntax colours: keys, strings and numbers. */
function colour(line: string) {
  const parts: Array<{ t: string; c?: string }> = [];
  const re = /("(?:[^"\\]|\\.)*"?)(\s*:)?|(\b\d+\b)|(true|false)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m.index > last) parts.push({ t: line.slice(last, m.index) });
    if (m[1]) {
      parts.push({ t: m[1], c: m[2] ? 'k' : 's' });
      if (m[2]) parts.push({ t: m[2] });
    } else if (m[3]) parts.push({ t: m[3], c: 'n' });
    else if (m[4]) parts.push({ t: m[4], c: 'b' });
    last = re.lastIndex;
  }
  if (last < line.length) parts.push({ t: line.slice(last) });
  return parts.map((p, i) =>
    p.c ? (
      <span key={i} className={`sx-tok-${p.c}`}>
        {p.t}
      </span>
    ) : (
      <span key={i}>{p.t}</span>
    ),
  );
}
