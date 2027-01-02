'use client';
import { SurveySteps } from '@/components/neon/SurveySteps';
import { SurveyOverview } from '@/components/SurveyOverview';
import { AnimatedMark } from '@/components/neon/AnimatedLogo';
import { SurveyGreeting } from '@/components/greetings/SurveyGreeting';
import { leaveSurveyEvent } from '@/lib/greetings/client';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { use, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { analyzeSurvey, translationStatus, type AnalysisReport } from '@zapx/logic-engine';
import {
  defaultPresentation,
  parsePresentation,
  parseSurveyDefinition,
  SURVEY_FILE_FORMAT,
  TEMPLATE_CATEGORIES,
  type Presentation,
  type SurveyDefinition,
} from '@zapx/survey-schema';
import { api, ApiError } from '@/lib/api';
import { archiveConfirm, canArchive, isArchivedError, surveyStatusLabel } from '@/lib/surveyStatus';
import { useMe } from '@/lib/useMe';
import { can, canDo, type OptionKey } from '@/lib/permissions';
import { useThemeModule } from '@/lib/theme/ThemeProvider';
import { CopyField, ErrorNote, Shell } from '@/components/Shell';
import { LaunchModeDialog, PhoneAppCard, phoneSurveyHref, type LaunchMode, type PhoneState } from '@/components/PhoneApp';
import { VisualEditor } from '@/components/VisualEditor';
import { RandomDataButton } from '@/components/RandomData';
import { CopySurveyButton } from '@/components/CopySurvey';
import { SurveyStatusSwitch } from '@/components/SurveyStatusSwitch';
import { fixPageIds, friendlyPath } from '@/lib/ids';
import { EndVariable, SurveyLinkBar, SurveyShare, useSurveyLinks, type SurveyLinkInfo } from '@/components/SurveyShare';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import {
  describeLiveChanges,
  hasLiveChanges,
  LiveChangesNotice,
  LIVE_HIDDEN_TABS,
  LiveLockBanner,
  LiveQuestionList,
  liveQuestionChanges,
  UNLOCK_CONFIRM,
} from '@/components/LiveLock';
import { FieldworkStrip } from '@/components/FieldworkStrip';
import { PageHeader } from '@/components/neon/PageHeader';
import {
  BarChart3,
  Braces,
  Building2,
  ClipboardCheck,
  ClipboardList,
  ExternalLink,
  Code2,
  FlaskConical,
  Languages as LanguagesIcon,
  ListChecks,
  Lock,
  LockKeyhole,
  Maximize2,
  Minimize2,
  Paintbrush,
  PencilLine,
  PencilRuler,
  Phone,
  Redo2,
  Save,
  Send,
  Share2,
  LayoutDashboard,
  Undo2,
  ShieldCheck,
  Sparkles,
  ReceiptText,
  Table2,
  UsersRound,
  X,
  type LucideIcon,
} from 'lucide-react';
import { InfoTip } from '@/components/neon/InfoTip';
import { SurveyDetails } from '@/components/SurveyDetails';

/**
 * Tab contents are loaded when their tab is first opened (2026-12-31 performance work): the code editors,
 * analysis, design studio, fieldwork and vendor tools are not downloaded and run for every survey page.
 */
function lazyTab<P extends object>(load: () => Promise<ComponentType<P>>) {
  return dynamic(load, { loading: () => <TabLoading /> });
}
function TabLoading() {
  return (
    <div className="panel tab-loading" role="status" aria-live="polite">
      <span className="muted small">Loading…</span>
    </div>
  );
}
const loadProgrammer = () => import('@/components/Programmer');
const loadJsonEditor = () => import('@/components/JsonEditor');
const loadAssist = () => import('@/components/Assist');
const loadQaLab = () => import('@/components/QaLab');
const loadDesignStudio = () => import('@/components/DesignStudio');
const loadLanguages = () => import('@/components/Languages');
const loadQuality = () => import('@/components/Quality');
const loadCapiAssignments = () => import('@/components/CapiAssignments');
const loadSupervisor = () => import('@/components/Supervisor');
const loadChoiceResults = () => import('@/components/ChoiceResults');
const loadEyeTrackingResults = () => import('@/components/EyeTrackingResults');
const loadResearchAssistant = () => import('@/components/ResearchAssistant');
const loadEmailInvitations = () => import('@/components/EmailInvitations');
const loadSampleon = () => import('@/components/Sampleon');
const loadExportJobs = () => import('@/components/ExportJobs');
const loadAnalysis = () => import('@/components/Analysis');
const loadSurveySecurity = () => import('@/components/SurveySecurity');
const loadSurveyVendors = () => import('@/components/SurveyVendors');
const loadProjectAccess = () => import('@/components/ProjectAccess');
const loadReportalLink = () => import('@/components/ReportalLink');
const loadSurveyInvoice = () => import('@/components/SurveyInvoice');
const loadCatiCalls = () => import('@/components/CatiCalls');
/** The lazily loaded parts of each tab, fetched ahead when a tab is pointed at and once the page is idle. */
const TAB_LOADERS: Partial<Record<string, Array<() => Promise<unknown>>>> = {
  share: [loadReportalLink],
  vendors: [loadSurveyVendors],
  json: [loadJsonEditor],
  code: [loadProgrammer],
  assist: [loadAssist],
  design: [loadDesignStudio],
  languages: [loadLanguages],
  qa: [loadQaLab, loadProjectAccess],
  distribute: [loadEmailInvitations, loadSampleon],
  capi: [loadCapiAssignments, loadSupervisor, loadCatiCalls],
  quality: [loadQuality],
  results: [loadExportJobs],
  analysis: [loadAnalysis, loadChoiceResults, loadEyeTrackingResults, loadResearchAssistant],
  security: [loadSurveySecurity],
  invoice: [loadSurveyInvoice],
};
const prefetchTab = (tab: string) => {
  for (const load of TAB_LOADERS[tab] ?? []) void load().catch(() => undefined);
};
const Programmer = lazyTab(() => loadProgrammer().then((m) => m.Programmer));
const JsonEditor = lazyTab(() => loadJsonEditor().then((m) => m.JsonEditor));
const Assist = lazyTab(() => loadAssist().then((m) => m.Assist));
const QaLab = lazyTab(() => loadQaLab().then((m) => m.QaLab));
const DesignStudio = lazyTab(() => loadDesignStudio().then((m) => m.DesignStudio));
const Languages = lazyTab(() => loadLanguages().then((m) => m.Languages));
const Quality = lazyTab(() => loadQuality().then((m) => m.Quality));
const CapiAssignments = lazyTab(() => loadCapiAssignments().then((m) => m.CapiAssignments));
const Supervisor = lazyTab(() => loadSupervisor().then((m) => m.Supervisor));
const ChoiceResults = lazyTab(() => loadChoiceResults().then((m) => m.ChoiceResults));
const EyeTrackingResults = lazyTab(() => loadEyeTrackingResults().then((m) => m.EyeTrackingResults));
const ResearchAssistant = lazyTab(() => loadResearchAssistant().then((m) => m.ResearchAssistant));
const EmailInvitations = lazyTab(() => loadEmailInvitations().then((m) => m.EmailInvitations));
const Sampleon = lazyTab(() => loadSampleon().then((m) => m.Sampleon));
const ExportJobs = lazyTab(() => loadExportJobs().then((m) => m.ExportJobs));
const Analysis = lazyTab(() => loadAnalysis().then((m) => m.Analysis));
const SurveySecurity = lazyTab(() => loadSurveySecurity().then((m) => m.SurveySecurity));
const SurveyVendors = lazyTab(() => loadSurveyVendors().then((m) => m.SurveyVendors));
const ProjectAccess = lazyTab(() => loadProjectAccess().then((m) => m.ProjectAccess));
const ReportalLink = lazyTab(() => loadReportalLink().then((m) => m.ReportalLink));
const SurveyInvoice = lazyTab(() => loadSurveyInvoice().then((m) => m.SurveyInvoice));
const CatiCalls = lazyTab(() => loadCatiCalls().then((m) => m.CatiCalls));
const DoNotCallList = lazyTab(() => loadCatiCalls().then((m) => m.DoNotCallList));

const TAB_ICONS: Record<string, LucideIcon> = {
  overview: LayoutDashboard,
  share: Share2,
  vendors: Building2,
  build: PencilRuler,
  json: Braces,
  code: Code2,
  assist: Sparkles,
  design: Paintbrush,
  languages: LanguagesIcon,
  qa: FlaskConical,
  distribute: Send,
  capi: UsersRound,
  quality: ShieldCheck,
  results: Table2,
  analysis: BarChart3,
  security: LockKeyhole,
  invoice: ReceiptText,
};

interface SurveyDetail {
  id: string;
  name: string;
  description?: string | null;
  projectId: string;
  status: 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING';
  liveVersionId: string | null;
  archivedAt?: string | null;
  createdAt?: string;
  firstPublishedAt?: string | null;
  /** Completes the survey needs (asked after publishing). */
  targetCompletes?: number | null;
  versions: Array<{ id: string; version: number; status: string; publishedAt: string | null; updatedAt: string }>;
  responseCounts: Record<string, number>;
}
interface DraftVersion {
  id: string;
  version: number;
  status: string;
  updatedAt: string;
  definition: unknown;
  presentation: unknown;
}

const TABS = [
  'overview',
  'share',
  'vendors',
  'build',
  'json',
  'code',
  'assist',
  'design',
  'languages',
  'qa',
  'distribute',
  'capi',
  'quality',
  'results',
  'analysis',
  'security',
  'invoice',
] as const;
type Tab = (typeof TABS)[number];
/**
 * Kunal 2026-12-16: the separate Preview tab is gone (each question has its own Preview button, and the
 * test link is at the top). Old links and the spoken "preview" open Design, which has the device preview.
 */
const tabFrom = (t: string | null): Tab | null =>
  t === 'preview' ? 'design' : t && (TABS as readonly string[]).includes(t) ? (t as Tab) : null;
/**
 * Tabs that work on fieldwork and collected data (Kunal, 2026-12-16): shown once the survey is published
 * (live). QA lab stays available in draft to test the logic (Kunal's follow-up), as does RDG.
 * Share & manage and Vendors & redirects also wait for the first publish (Kunal, 2026-12-30): a draft's
 * test link, template, copy and delete are in the Draft tools card at the top of QA lab, and the market,
 * vendors and link type are chosen in the launch pop-up.
 * Security checks (own tab since Kunal 2026-12-31, ADR 0075) run only for real respondents of a published
 * survey and are overridden per vendor, and vendors are only added after launch, so the tab waits too.
 */
const AFTER_PUBLISH: readonly Tab[] = ['overview', 'share', 'vendors', 'distribute', 'capi', 'quality', 'results', 'analysis', 'security'];
/** ADR 0072: the option of Users & permissions a tab belongs to; without Access to it the tab is hidden. */
const TAB_OPTION: Partial<Record<Tab, OptionKey>> = {
  vendors: 'vendors',
  distribute: 'vendors',
  capi: 'phone',
  quality: 'fieldwork',
  analysis: 'analysis',
  // Same option as the API route surveys/:id/security (and vendors' own overrides live with the vendors).
  security: 'vendors',
  invoice: 'invoices',
};
const TAB_LABEL: Partial<Record<Tab, string>> = {
  overview: 'Overview',
  share: 'Share & manage',
  vendors: 'Vendors & redirects',
  distribute: 'Distribution',
  capi: 'Interviewers',
  quality: 'Quality & fieldwork',
  results: 'Quotas & data',
  analysis: 'Analysis',
  security: 'Security checks',
};
/** Survey tabs in order, with their names (also the last part of the breadcrumb). */
const TAB_NAMES: Array<[Tab, string]> = [
  ['overview', 'Overview'],
  ['share', 'Share & manage'],
  ['vendors', 'Vendors & redirects'],
  ['build', 'Build'],
  ['json', 'JSON'],
  ['code', 'Programmer'],
  ['assist', 'AI & import'],
  ['design', 'Design'],
  ['languages', 'Languages'],
  ['qa', 'QA lab'],
  ['distribute', 'Distribution'],
  ['capi', 'Interviewers'],
  ['quality', 'Quality & fieldwork'],
  ['results', 'Quotas & data'],
  ['analysis', 'Analysis'],
  ['security', 'Security checks'],
  ['invoice', 'Invoice'],
];
/** The Invoice tab (Kunal 2026-12-30, ADR 0070) is there once fieldwork is over: Closed or Invoicing. */
const invoiceable = (status: string) => status === 'CLOSED' || status === 'INVOICING';

export default function SurveyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const me = useMe();
  // Issue #145: without the "Edit surveys" permission a programmer sees the survey read only.
  const readOnly = me?.role === 'VIEWER' || (!!me && !can(me, 'survey.edit'));
  const canPublish = can(me, 'survey.publish');
  /** ADR 0072: a tab is read only without Edit of its option too. */
  const readOnlyFor = (option: OptionKey) => readOnly || (!!me && !canDo(me, option, 'edit'));
  // Until the member is known every tab counts as allowed, so a deep link (?tab=vendors) is not sent back to Share.
  const tabAllowed = (t: Tab) => !me || !TAB_OPTION[t] || canDo(me, TAB_OPTION[t]!, 'view');
  const confirm = useConfirm();
  const router = useRouter();
  const [survey, setSurvey] = useState<SurveyDetail | null>(null);
  const [draft, setDraft] = useState<DraftVersion | null>(null);
  const [securityVendor, setSecurityVendor] = useState<{ vendorId: string; at: number } | null>(null);
  const [def, setDef] = useState<SurveyDefinition | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pres, setPres] = useState<Presentation>(defaultPresentation());
  const [presDirty, setPresDirty] = useState(false);
  const [aiConfigured, setAiConfigured] = useState(false);
  const [tab, setTab] = useState<Tab>('build');
  /** Full Fieldwork card open under the pinned strip (Details toggles it). */
  const [fieldworkOpen, setFieldworkOpen] = useState(false);
  // Blueprint phase 5: each studio area can have its own theme family.
  useThemeModule(tab === 'analysis' ? 'analysis' : ['distribute', 'capi', 'quality', 'results'].includes(tab) ? 'fieldwork' : 'build');
  // Kunal 2026-12-26: a survey is launched online or as a phone survey (phone = in the phone app).
  const [phone, setPhone] = useState<PhoneState | null>(null);
  /** The launch pop-up: 'any' at the first publish (online or phone), 'phone' from the phone icon. */
  const [choosingLaunch, setChoosingLaunch] = useState<false | 'any' | 'phone'>(false);
  // Deep links from the dashboard: ?tab=assist&prompt=… or ?tab=qa.
  // Read from the router, not window.location: after a client-side link the address bar changes only once this page has rendered.
  const searchParams = useSearchParams();
  const [linkParams] = useState(() => new URLSearchParams(searchParams?.toString() ?? ''));
  // A link to a tab (?tab=json) starts fetching that tab's code at once, alongside the survey's data.
  useEffect(() => {
    prefetchTab(tabFrom(linkParams.get('tab')) ?? 'build');
  }, [linkParams]);
  useEffect(() => {
    const t = tabFrom(linkParams.get('tab'));
    if (t) setTab(t);
  }, [linkParams]);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { links, setLinks, reload: reloadLinks } = useSurveyLinks(id);
  // Vendors and countries change in the Vendors & redirects tab: Share & manage shows their links fresh.
  useEffect(() => {
    if (tab === 'share') void reloadLinks();
  }, [tab, reloadLinks]);
  // Undo and redo of question and design edits (2026-12 revamp). Rapid edits (typing) count as one step.
  const history = useRef<{ past: Snapshot[]; future: Snapshot[]; lastAt: number }>({ past: [], future: [], lastAt: 0 });
  const [, setHistoryTick] = useState(0);
  // Autosave: edits made while a save is running must stay unsaved afterwards.
  const editSeq = useRef(0);
  const saving = useRef<Promise<void> | null>(null);
  const [autosave, setAutosave] = useState<'idle' | 'pending' | 'saving' | 'saved' | 'error'>('idle');
  // JSON / XML import (Kunal, 2026-12-31): unsaved JSON edits, the JSON tab's save, the note shown on Build after
  // an import, and a key that opens Build fresh (all outline pages open) on the imported questions.
  const [jsonDirty, setJsonDirty] = useState(false);
  const jsonSaveRef = useRef<(() => Promise<boolean>) | null>(null);
  const [imported, setImported] = useState<ImportNote | null>(null);
  const [buildKey, setBuildKey] = useState(0);
  const [pendingImport, setPendingImport] = useState<{ def: SurveyDefinition; source: string; before: string[]; from: Tab } | null>(null);
  // Client feedback 2026-11: a full-page builder. The menu and top bar can be hidden, and once you
  // scroll the header scrolls away and the section tabs stay on top.
  const [fullPage, setFullPage] = useState(false);
  const [published, setPublished] = useState<PublishedLinks | null>(null);
  // Live lock (2026-12-16): once published, questions are view only until "Edit questions" is confirmed.
  const [unlocked, setUnlocked] = useState(false);
  const [liveDef, setLiveDef] = useState<SurveyDefinition | null>(null);
  /** The live version's design and languages, to tell whether the draft differs from it (Publish needs a change). */
  const [livePres, setLivePres] = useState<Presentation | null>(null);
  useEffect(() => {
    try {
      setFullPage(localStorage.getItem('sampcode-full-page') === '1');
    } catch {
      // Storage blocked: start with the menu shown.
    }
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('nx-full-page', fullPage);
    try {
      localStorage.setItem('sampcode-full-page', fullPage ? '1' : '0');
    } catch {
      // Not remembered; fine.
    }
    return () => document.documentElement.classList.remove('nx-full-page');
  }, [fullPage]);

  const load = useCallback(async () => {
    try {
      const [s, d] = await Promise.all([api<SurveyDetail>(`/surveys/${id}`), api<{ version: DraftVersion }>(`/surveys/${id}/draft`)]);
      void api<PhoneState>(`/surveys/${id}/phone`).then(setPhone, () => setPhone(null));
      setSurvey(s);
      setDraft(d.version);
      const liveV = s.versions.find((v) => v.id === s.liveVersionId);
      if (liveV) {
        const lv = await api<{ definition: unknown; presentation?: unknown }>(`/surveys/${id}/versions/${liveV.version}`);
        const lp = parseSurveyDefinition(lv.definition);
        setLiveDef(lp.ok ? lp.definition : (lv.definition as SurveyDefinition));
        const lpres = parsePresentation(lv.presentation ?? {});
        setLivePres(lpres.ok ? lpres.presentation : null);
      } else {
        setLiveDef(null);
        setLivePres(null);
      }
      const parsed = parseSurveyDefinition(d.version.definition);
      setDef(parsed.ok ? parsed.definition : (d.version.definition as SurveyDefinition));
      const p = parsePresentation(d.version.presentation);
      setPres(p.ok ? p.presentation : defaultPresentation());
      setDirty(false);
      setPresDirty(false);
      history.current = { past: [], future: [], lastAt: 0 };
      setHistoryTick((t) => t + 1);
    } catch (e) {
      // Kunal 2026-12-31: an archived survey (also just archived from this page) opens only after it is restored.
      if (isArchivedError(e)) setSurvey(null);
      setError(e);
    }
  }, [id]);
  useEffect(() => {
    void load();
    void api<{ configured: boolean }>('/ai/status').then(
      (s) => setAiConfigured(s.configured),
      () => undefined,
    );
  }, [load]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty || presDirty) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, presDirty]);

  const report = useMemo<{ schemaIssues: Array<{ path: string; message: string }>; analysis: AnalysisReport | null }>(() => {
    if (!def) return { schemaIssues: [], analysis: null };
    const parsed = parseSurveyDefinition(def);
    if (!parsed.ok) return { schemaIssues: parsed.issues, analysis: null };
    return { schemaIssues: [], analysis: analyzeSurvey(parsed.definition) };
  }, [def]);
  const languageBlockers = useMemo(() => {
    if (!def || report.schemaIssues.length) return [];
    const parsed = parseSurveyDefinition(def);
    if (!parsed.ok) return [];
    return translationStatus(parsed.definition, pres)
      .filter((t) => t.enabled && !t.complete)
      .map((t) => `${t.name} is offered to respondents but ${t.total - t.reviewed} text(s) are missing, outdated or not reviewed.`);
  }, [def, pres, report.schemaIssues.length]);
  // Change type (2026-12-31): a question in the published version that already has answers keeps its type.
  const typeLock = useMemo(
    () => ({
      publishedTypes: Object.fromEntries((liveDef?.pages ?? []).flatMap((p) => p.questions.map((q) => [q.id, q.type]))),
      responses: Object.values(survey?.responseCounts ?? {}).reduce((a, b) => a + b, 0),
    }),
    [liveDef, survey?.responseCounts],
  );
  const publishable = report.schemaIssues.length === 0 && !!report.analysis?.ok && languageBlockers.length === 0;
  const unsaved = dirty || presDirty;

  /** Remember the state before an edit, for undo. */
  const remember = () => {
    if (!def) return;
    const h = history.current;
    const now = Date.now();
    if (now - h.lastAt > 800 || !h.past.length) {
      h.past.push({ def, pres });
      if (h.past.length > 100) h.past.shift();
    }
    h.lastAt = now;
    h.future = [];
    setHistoryTick((t) => t + 1);
  };

  const editPres = (p: Presentation) => {
    remember();
    setPres(p);
    setPresDirty(true);
    editSeq.current += 1;
    setNotice(null);
  };

  const edit = (d: SurveyDefinition) => {
    remember();
    setDef(d);
    setDirty(true);
    editSeq.current += 1;
    setNotice(null);
  };

  const travel = (dir: 'undo' | 'redo') => {
    const h = history.current;
    const from = dir === 'undo' ? h.past : h.future;
    const to = dir === 'undo' ? h.future : h.past;
    const snap = from.pop();
    if (!snap || !def) return;
    to.push({ def, pres });
    h.lastAt = 0;
    setDef(snap.def);
    setPres(snap.pres);
    setDirty(true);
    setPresDirty(true);
    editSeq.current += 1;
    setHistoryTick((t) => t + 1);
    setNotice(dir === 'undo' ? 'Undone.' : 'Redone.');
  };
  const canUndo = history.current.past.length > 0;
  const canRedo = history.current.future.length > 0;

  // Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y; text boxes keep their own undo.
  const travelRef = useRef(travel);
  travelRef.current = travel;
  useEffect(() => {
    if (readOnly) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input, textarea, select, [contenteditable="true"]') || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        travelRef.current('undo');
      } else if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        travelRef.current('redo');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [readOnly]);

  const save = async (opts: { auto?: boolean } = {}): Promise<boolean> => {
    if (!def || !draft) return false;
    if (saving.current) {
      // A save is running (autosave): a manual save waits for it, then saves anything newer.
      if (opts.auto) return false;
      await saving.current;
      return saveRef.current();
    }
    let done: () => void = () => undefined;
    saving.current = new Promise<void>((r) => (done = r));
    const seq = editSeq.current;
    if (opts.auto) setAutosave('saving');
    else setBusy(true);
    setError(null);
    try {
      let current = draft;
      if (dirty) {
        // A page ID with a space or punctuation never stops the save: it is made safe here and by the API.
        const fixed = fixPageIds(def);
        if (fixed) setDef(fixed);
        current = (
          await api<{ version: DraftVersion }>(`/surveys/${id}/draft`, {
            method: 'PUT',
            body: { definition: fixed ?? def, expectedUpdatedAt: current.updatedAt },
          })
        ).version;
        setDraft(current);
        if (editSeq.current === seq) setDirty(false);
      }
      if (presDirty) {
        current = (
          await api<{ version: DraftVersion }>(`/surveys/${id}/draft/presentation`, {
            method: 'PUT',
            body: { presentation: pres, expectedUpdatedAt: current.updatedAt },
          })
        ).version;
        setDraft(current);
        if (editSeq.current === seq) setPresDirty(false);
      }
      if (opts.auto) setAutosave('saved');
      else setNotice(`Saved draft v${current.version}. Your survey link stays the same.`);
      return true;
    } catch (e) {
      setError(e);
      lastSaveError.current = e;
      if (opts.auto) setAutosave('error');
      return false;
    } finally {
      saving.current = null;
      done();
      if (!opts.auto) setBusy(false);
    }
  };

  // Autosave 2.5 seconds after the last edit (not for viewers, and never while another save runs).
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (readOnly || !(dirty || presDirty) || busy) return;
    setAutosave('pending');
    const t = setTimeout(() => void saveRef.current({ auto: true }), 2500);
    return () => clearTimeout(t);
  }, [def, pres, dirty, presDirty, readOnly, busy]);

  /**
   * Import a whole survey (JSON tab, Programmer XML or migration): it replaces the draft's questions, is saved
   * right away, the survey is reloaded from the server and Build opens on the questions, with a note saying
   * what was imported (Kunal, 2026-12-31). Resolves false when the save failed (the error shows at the top).
   */
  const importResult = useRef<((r: true | unknown) => void) | null>(null);
  const lastSaveError = useRef<unknown>(null);
  /** Resolves true once saved, else the save's error (shown in the JSON tab by line where the API names a path). */
  const importDefinition = (next: SurveyDefinition, source: string, presentation?: Presentation): Promise<true | unknown> => {
    if (!def) return Promise.resolve(new Error('The survey is still loading. Try again in a moment.'));
    edit(next);
    if (presentation) editPres(presentation);
    setPendingImport({ def: next, source, before: def.pages.flatMap((p) => p.questions.map((q) => q.id)), from: tab });
    return new Promise((resolve) => (importResult.current = resolve));
  };
  /** After an import is saved and reloaded: open Build fresh on the questions and say what came in. */
  const showImported = (d: SurveyDefinition, source: string, before: string[], version?: number, from?: Tab) => {
    const known = new Set(before);
    const added = d.pages.flatMap((p, pi) => p.questions.filter((q) => !known.has(q.id)).map((q) => ({ id: q.id, page: pi + 1 })));
    setImported({
      source,
      version,
      pages: d.pages.length,
      questions: d.pages.reduce((n, p) => n + p.questions.length, 0),
      added,
      firstAdded: added[0]?.id,
    });
    setBuildKey((k) => k + 1);
    setNotice(null);
    // Build opens unless the user already moved to another tab while the import was saving.
    if (!from || tabRef.current === from) {
      setTab('build');
      window.scrollTo({ top: 0 });
    }
  };
  const tabRef = useRef(tab);
  tabRef.current = tab;
  // Runs once the imported definition is in state, so the save sends it (and any design that came with it).
  useEffect(() => {
    if (!pendingImport || def !== pendingImport.def) return;
    const { source, before, from } = pendingImport;
    setPendingImport(null);
    void (async () => {
      lastSaveError.current = null;
      const ok = await saveRef.current();
      if (ok) {
        // Read the survey back from the server: Build shows what was saved, not just what was typed.
        const d = await api<{ version: DraftVersion }>(`/surveys/${id}/draft`).catch(() => null);
        // Reload only when the user is still where the import started: on another tab they may be editing already.
        if (tabRef.current === from) await load();
        const parsed = d ? parseSurveyDefinition(d.version.definition) : null;
        showImported(parsed?.ok ? parsed.definition : pendingImport.def, source, before, d?.version.version, from);
      }
      importResult.current?.(ok ? true : (lastSaveError.current ?? new Error('The survey could not be saved.')));
      importResult.current = null;
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingImport, def]);
  /** Section tabs: leaving the JSON tab with edits that were not saved asks first (they were lost silently before). */
  const goTab = async (k: Tab) => {
    // While an import is saving, the edits are on their way: no question.
    if (tab === 'json' && k !== 'json' && jsonDirty && !pendingImport && !importResult.current) {
      const leave = await confirm({
        title: 'Leave without saving the JSON?',
        message:
          'Your edits in the JSON editor are not saved, so Build would not show them. Stay and press Save JSON, or discard the edits.',
        confirmLabel: 'Discard edits',
        cancelLabel: 'Stay on JSON',
        tone: 'danger',
      });
      if (!leave) return;
      setJsonDirty(false);
    }
    if (k !== 'build') setImported(null);
    setTab(k);
  };

  const liveChanges = useMemo(() => (def ? liveQuestionChanges(liveDef, def) : { changed: [], deleted: [] }), [liveDef, def]);
  const isLive = !!survey?.liveVersionId;
  // Kunal 2026-12-31: once published, Publish is only for a new version: it is disabled while the draft
  // (questions, design and languages) is the same as the live version.
  const draftChanged = useMemo(
    () => !isLive || !def || !liveDef || !livePres || !sameJson(def, liveDef) || !sameJson(pres, livePres),
    [isLive, def, liveDef, pres, livePres],
  );
  const locked = isLive && !unlocked;
  /** Read only for the tabs that edit questions: viewers always, everyone while a live survey is locked. */
  const questionsReadOnly = readOnly || locked;
  /** Edit questions on a live survey: after the confirmation the editing tabs come back and Build opens. */
  const unlock = async () => {
    if (await confirm(UNLOCK_CONFIRM)) {
      setUnlocked(true);
      setTab('build');
    }
  };
  /** Tabs hidden while the live survey is locked (Kunal, 2026-12-26). */
  const hiddenTab = (t: Tab) => (locked && (LIVE_HIDDEN_TABS as readonly string[]).includes(t)) || !tabAllowed(t);
  // Fieldwork and data tabs appear once the survey is published (live); the editing tabs then hide until Edit questions.
  const shownTabs = TAB_NAMES.filter(
    ([k]) => (isLive || !AFTER_PUBLISH.includes(k)) && !hiddenTab(k) && (k !== 'invoice' || (!!survey && invoiceable(survey.status))),
  );
  // Once the page has settled, the other tabs' code is fetched in the background, so switching tabs stays instant
  // although each tab's code is no longer part of the first download (2026-12-31 performance work).
  const shownKeys = shownTabs.map(([k]) => k).join(',');
  useEffect(() => {
    if (!survey) return;
    const keys = shownKeys.split(',');
    const idle = (cb: () => void) =>
      typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(cb, { timeout: 5000 }) : window.setTimeout(cb, 2000);
    const t = window.setTimeout(() => idle(() => keys.forEach(prefetchTab)), 1500);
    return () => window.clearTimeout(t);
  }, [survey, shownKeys]);
  // A hidden tab can't stay open (default tab, deep link, voice command, or the lock coming back after publishing).
  useEffect(() => {
    // Round 2 (Kunal 2026-12-31): a published survey opens on its Overview dashboard.
    if (hiddenTab(tab)) setTab(isLive ? 'overview' : 'build');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked, tab]);
  // The Invoice tab leaves with the Closed / Invoicing status (for example when the survey is reopened).
  useEffect(() => {
    if (tab === 'invoice' && survey && !invoiceable(survey.status)) setTab(survey.liveVersionId ? 'share' : 'build');
  }, [tab, survey]);

  /** Publish the draft; true when it went live. */
  const publishNow = async (): Promise<boolean> => {
    if (
      isLive &&
      hasLiveChanges(liveChanges) &&
      !(await confirm({
        title: 'Publish changes to live questions?',
        message: `This version ${describeLiveChanges(liveChanges)}. Respondents get the new wording from now on, and the data collected so far keeps the old version.`,
        confirmLabel: 'Publish anyway',
        tone: 'danger',
      }))
    )
      return false;
    if (unsaved) await save();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ version: { version: number }; supply360?: { outcome: 'SENT' | 'SYNC' | 'FAILED'; message: string } }>(
        `/surveys/${id}/publish`,
        { method: 'POST' },
      );
      // ADR 0096: the first go-live also hands the survey to Supply360 when the organization has it on.
      const s360 = r.supply360
        ? r.supply360.outcome === 'FAILED'
          ? ` Supply360: ${r.supply360.message}`
          : ' It is on its way to Supply360 too.'
        : '';
      setNotice(`Published version ${r.version.version}. Respondents now receive it.${s360}`);
      // Published: the questions are locked again until the next confirmed edit.
      setUnlocked(false);
      await load();
      void reloadLinks();
      // Client feedback 2026-11: show the test and live links right away, then go on to the reports.
      // They stay in Share & manage too (Studio feedback V2).
      setPublished({ version: r.version.version });
      if (r.version.version === 1 && survey) leaveSurveyEvent({ kind: 'survey_launched', surveyId: id, name: survey.name });
      return true;
    } catch (e) {
      // No country yet (ADR 0064): ask for it in the launch pop-up instead of showing the error.
      if (e instanceof ApiError && e.body?.code === 'COUNTRY_REQUIRED') setChoosingLaunch(phone?.inPhoneApp ? 'phone' : 'any');
      else setError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** Add the (published) survey to the phone app with its interviewers, then open its calls in Fieldwork. */
  const launchByPhone = async (interviewerIds: string[]) => {
    setBusy(true);
    setError(null);
    try {
      setPhone(await api<PhoneState>(`/surveys/${id}/phone`, { method: 'PUT', body: { enabled: true } }));
      await api(`/surveys/${id}/phone/interviewers`, { method: 'PUT', body: { interviewerIds } });
      router.push(phoneSurveyHref(id));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  /** Publish: the first launch asks whether the survey runs online or by phone; later versions keep that choice. */
  const publish = () => {
    if (!survey?.liveVersionId && !phone?.inPhoneApp) setChoosingLaunch('any');
    else void publishNow();
  };
  const launch = async (mode: LaunchMode, interviewerIds: string[]) => {
    setChoosingLaunch(false);
    if (mode === 'online') return void (await publishNow());
    if (!survey?.liveVersionId && !(await publishNow())) return;
    await launchByPhone(interviewerIds);
  };

  /** Top bar status switcher (Kunal, 2026-12-28): Live on a draft publishes; Hold, Close and reopening change the field status. */
  const switchStatus = async (to: 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING') => {
    if (!survey) return;
    if (to === 'LIVE' && !survey.liveVersionId) return publish();
    if (
      to === 'CLOSED' &&
      !(await confirm({
        title: 'Close this survey?',
        message:
          'New respondents go to the quota-full redirect. Respondents already in progress can finish. You can set it Live again later.',
        confirmLabel: 'Close survey',
        tone: 'danger',
      }))
    )
      return;
    setBusy(true);
    setError(null);
    try {
      await api(`/surveys/${id}/status`, { body: { status: to } });
      setNotice(`Survey status: ${surveyStatusLabel(to)}.`);
      await load();
      // Invoicing opens the survey's invoice.
      if (to === 'INVOICING') setTab('invoice');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  /** The phone button (before the first publish only): launch it as a phone survey, with its interviewers. */
  const phoneButton = () => setChoosingLaunch('phone');

  if (isArchivedError(error)) {
    return (
      <Shell crumbs={[{ label: 'Dashboard', href: '/' }, { label: 'All surveys', href: '/surveys' }, { label: 'Archived survey' }]}>
        <section className="panel sc-empty" role="alert" data-testid="survey-archived">
          <h2>This survey is archived</h2>
          <p className="muted">
            An archived survey cannot be opened or viewed. An admin must restore it under Settings &gt; Archived surveys; it then goes back
            to All surveys with the status it had.
          </p>
          <p>
            <Link className="btn primary" href="/settings/archived">
              Go to Archived surveys
            </Link>
          </p>
        </section>
      </Shell>
    );
  }

  if (!survey || !def || !draft) {
    return (
      <Shell>
        <ErrorNote error={error} />
        {!error ? (
          // Round 2: opening a survey loads its questions, design and links, so the SampCode mark shows while it does.
          <div className="pm-loader" role="status" aria-live="polite">
            <AnimatedMark size={72} mode="loop" />
            <p className="muted">Loading…</p>
            <div className="pm-loader-skel" aria-hidden="true">
              <div className="au-skel" style={{ height: 88 }} />
              <div className="au-skel" style={{ height: 44, width: '70%' }} />
              <div className="au-skel" style={{ height: 220 }} />
            </div>
          </div>
        ) : null}
      </Shell>
    );
  }

  return (
    <Shell
      crumbs={[
        { label: 'All surveys', href: '/surveys' },
        // The survey title goes back to the survey's first tab; the open tab is the current page.
        { label: survey.name, onClick: () => setTab(isLive ? 'share' : 'build') },
        { label: TAB_NAMES.find(([k]) => k === tab)?.[1] ?? tab },
      ]}
    >
      {/* Kunal 2027-01-01 ("build all three"): cockpit layout. The stage holds the name, status, actions, link bar
          and fieldwork numbers; the tabs move into a side rail next to the work area. Same controls as before. */}
      <section className="sc-stage" aria-label="Survey">
        {/* Slim survey top card (Kunal 2026-12-29: reduce the card height): no eyebrow line, smaller icon and padding. */}
        <div className="sc-survey-head">
          <PageHeader
            compact={false}
            icon={ClipboardList}
            title={survey.name}
            help="page.survey"
            actions={
              <>
                {!readOnly && !survey.archivedAt ? (
                  <SurveyStatusSwitch
                    status={survey.status}
                    published={isLive}
                    canPublish={canPublish}
                    publishable={publishable}
                    busy={busy}
                    onChange={(to) => void switchStatus(to)}
                  />
                ) : null}
                {!readOnly ? (
                  <>
                    <span className="nx-undo" role="group" aria-label="Undo and redo">
                      <button
                        type="button"
                        className="icon"
                        onClick={() => travel('undo')}
                        disabled={!canUndo}
                        data-tip="Undo (Ctrl+Z)"
                        aria-label="Undo"
                      >
                        <Undo2 size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="icon"
                        onClick={() => travel('redo')}
                        disabled={!canRedo}
                        data-tip="Redo (Ctrl+Shift+Z)"
                        aria-label="Redo"
                      >
                        <Redo2 size={15} aria-hidden="true" />
                      </button>
                    </span>
                    {/* Phone and Publish side by side: the two ways to launch (Kunal 2026-12-29). */}
                    <span className="nx-launch" role="group" aria-label="Launch">
                      <button
                        type="button"
                        className="icon"
                        onClick={phoneButton}
                        // Kunal 2026-12-31: online or phone is fixed at the first publish, so the icon is off once published.
                        disabled={busy || isLive || !canPublish || !publishable}
                        data-tip={
                          isLive
                            ? phone?.inPhoneApp
                              ? 'Launched as a phone survey. Its calls are under Fieldwork calls in the left menu.'
                              : 'Launched as an online survey. Online or phone is chosen at the first publish and cannot change.'
                            : !canPublish
                              ? 'Only members who can publish launch a phone survey'
                              : !publishable
                                ? 'Fix the errors in the logic check, then launch it as a phone survey'
                                : 'Launch as a phone survey'
                        }
                        aria-label="Launch as a phone survey"
                        data-testid="header-phone"
                      >
                        <Phone size={15} aria-hidden="true" />
                      </button>
                      <button
                        className="primary"
                        onClick={publish}
                        hidden={!canPublish}
                        disabled={busy || !publishable || !draftChanged}
                        data-tip={
                          !publishable
                            ? languageBlockers.length
                              ? languageBlockers.join(' ')
                              : 'Fix the errors in the logic check first (QA lab tab)'
                            : !draftChanged
                              ? 'Already published. Edit the questions or design to publish a new version.'
                              : isLive
                                ? 'Publish your changes as a new version'
                                : 'Publish and launch this survey'
                        }
                        // The hint is CSS text; without a label it would join the button's accessible name.
                        aria-label="Publish"
                        data-testid="header-publish"
                      >
                        Publish
                      </button>
                    </span>
                    {/* Icon-only save (Kunal 2026-12-29); the draft also saves itself automatically. */}
                    <button
                      type="button"
                      className="icon nx-tip-end"
                      onClick={() => void (tab === 'json' && jsonDirty && jsonSaveRef.current ? jsonSaveRef.current() : save())}
                      disabled={busy}
                      aria-label="Save draft"
                      data-tip={unsaved ? 'Save draft now (it also saves automatically)' : 'Everything is saved'}
                      data-testid="header-save"
                    >
                      <Save size={15} aria-hidden="true" />
                    </button>
                  </>
                ) : null}
                {/* Icon-only tools at the right end, explained on mouse hover (Kunal 2026-12-28). */}
                {can(me, 'survey.create') ? (
                  <CopySurveyButton
                    iconOnly
                    className="nx-tip-end"
                    survey={survey}
                    beforeCopy={!readOnly && unsaved ? () => save() : undefined}
                  />
                ) : null}
                <button
                  type="button"
                  className="icon nx-tip-end"
                  aria-pressed={fullPage}
                  aria-label={fullPage ? 'Exit full page' : 'Full page'}
                  onClick={() => setFullPage((f) => !f)}
                  data-tip={fullPage ? 'Exit full page: show the menu and top bar again' : 'Full page: hide the menu and top bar'}
                  data-testid="full-page-toggle"
                >
                  {fullPage ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
                </button>
              </>
            }
          >
            <span className="row small">
              <span className={`badge ${survey.status.toLowerCase()}`}>{surveyStatusLabel(survey.status)}</span>
              {isLive && phone ? (
                <span className="badge" data-testid="launch-mode">
                  {phone.inPhoneApp ? 'phone survey' : 'online survey'}
                </span>
              ) : null}
              {survey.archivedAt ? <span className="badge">archived</span> : null}
              <span className="sc-autosave small" aria-live="polite" data-testid="autosave-state">
                {readOnly
                  ? null
                  : autosave === 'saving'
                    ? 'Saving…'
                    : unsaved
                      ? 'Unsaved changes (saving automatically)'
                      : autosave === 'error'
                        ? 'Autosave failed: press the save icon'
                        : autosave === 'saved'
                          ? 'All changes saved'
                          : null}
              </span>
            </span>
          </PageHeader>
        </div>
        {choosingLaunch ? (
          <LaunchModeDialog
            surveyId={id}
            projectId={survey.projectId}
            name={survey.name}
            published={!!survey.liveVersionId}
            phoneOnly={choosingLaunch === 'phone'}
            onChoose={(m, interviewerIds) => void launch(m, interviewerIds)}
            onClose={() => setChoosingLaunch(false)}
          />
        ) : null}
        {/* The survey link bar shows once the survey is published (Kunal, 2026-12-16); drafts use the test link in QA lab (Draft tools). */}
        {links && isLive ? <SurveyLinkBar links={links} onShare={() => setTab('share')} /> : null}
        {/* Key fieldwork numbers pinned under the top bar on every tab once published (Kunal, 2026-12-28).
          Details shows the full Fieldwork card below it and hides it again on the next press (Kunal, 2026-12-30). */}
        {isLive && canDo(me, 'fieldwork') ? (
          <FieldworkStrip surveyId={id} open={fieldworkOpen} onToggle={() => setFieldworkOpen((o) => !o)} />
        ) : null}
      </section>
      {/* Greetings (ADR 0095): a short inline strip after the survey was created or first published. */}
      <SurveyGreeting surveyId={id} />
      {notice ? <p className="ok-text">{notice}</p> : null}
      <ErrorNote error={error} />
      {isLive && !locked ? <LiveChangesNotice changes={liveChanges} /> : null}
      {/* Share & manage has its own live bar with the same buttons. */}
      {locked && tab !== 'share' ? <LiveLockBanner canEdit={!readOnly} onUnlock={() => void unlock()} /> : null}

      <SurveySteps tab={tab} shown={shownTabs.map(([k]) => k)} onGo={(k) => void goTab(k as Tab)} />
      <div className="sc-cockpit">
        <nav className="sc-rail" aria-label="Survey sections menu">
          <div className="tabs nx-tabs nx-sticky-tabs" role="tablist" aria-label="Survey sections">
            {shownTabs.map(([k, label]) => {
              const Icon = TAB_ICONS[k] ?? ClipboardCheck;
              return (
                <button
                  key={k}
                  role="tab"
                  aria-selected={tab === k}
                  onClick={() => void goTab(k)}
                  onPointerEnter={() => prefetchTab(k)}
                  onFocus={() => prefetchTab(k)}
                >
                  <Icon size={15} aria-hidden="true" />
                  <span className="sc-rail-label">{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
        <div className="sc-cockpit-main">
          <div className="nx-tab-help">
            <InfoTip key={tab} k={`tab.${tab}` as const} label="What is this tab for?" />
          </div>

          {published ? (
            <PublishedDialog
              published={published}
              links={links}
              onLinks={setLinks}
              name={survey.name}
              surveyId={id}
              projectId={survey.projectId}
              target={survey.targetCompletes ?? null}
              onTargetSaved={() => void load()}
              onReports={() => {
                setPublished(null);
                setTab('results');
              }}
              onClose={() => setPublished(null)}
            />
          ) : null}
          {tab === 'overview' && isLive ? (
            <SurveyOverview survey={survey} def={def} tabs={shownTabs.map(([k]) => k)} onGo={(k) => void goTab(k as Tab)} />
          ) : null}
          {tab === 'share' && isLive ? (
            <SurveyManage
              survey={survey}
              def={def}
              locked={locked}
              onViewQuestions={() => setTab('build')}
              onEditQuestions={() => void unlock()}
              onEndVariable={(param, previous) => def && edit(withEndVariableInDef(def, param, previous))}
              presentation={pres}
              links={links}
              readOnly={readOnly}
              onChanged={load}
              onLinks={setLinks}
              reloadLinks={reloadLinks}
            />
          ) : null}
          {tab === 'vendors' && isLive && tabAllowed('vendors') ? (
            <SurveyVendors
              projectId={survey.projectId}
              surveyId={id}
              published={isLive}
              readOnly={readOnlyFor('vendors')}
              languages={[def?.language, ...pres.languages.map((l) => l.tag)].filter((t): t is string => !!t)}
              onSecurity={(vendorId) => {
                // ADR 0086: a vendor card's shield opens that vendor's security checks on this survey.
                setSecurityVendor({ vendorId, at: Date.now() });
                setTab('security');
              }}
            />
          ) : null}
          {tab === 'build' || tab === 'json' ? (
            // Kunal 2026-12-26: no Logic check pane beside the editor, so the question card runs to the right edge.
            // The full check lives under QA lab; here only a one-line notice shows while errors stop publishing.
            <div className="stack">
              {!publishable && !locked ? (
                <div className="panel row" data-testid="logic-notice" role="status" style={{ justifyContent: 'space-between' }}>
                  <span className="error-text">
                    {report.schemaIssues.length
                      ? 'The definition is incomplete.'
                      : `${(report.analysis?.errors ?? 0) + languageBlockers.length} error(s) stop publishing.`}
                  </span>
                  <button onClick={() => setTab('qa')}>Open logic check in QA lab</button>
                </div>
              ) : null}
              {tab === 'build' ? (
                // Name and description sit with the questions (Kunal, 2026-12-28), not in Share & manage.
                <SurveyDetails surveyId={id} name={survey.name} description={survey.description} readOnly={readOnly} onSaved={load} />
              ) : null}
              {tab === 'build' && imported ? <ImportedNote note={imported} onClose={() => setImported(null)} /> : null}
              {tab === 'build' ? (
                locked ? (
                  <LiveQuestionList def={def} />
                ) : (
                  <VisualEditor
                    key={buildKey}
                    def={def}
                    onChange={edit}
                    readOnly={readOnly}
                    surveyId={id}
                    typeLock={typeLock}
                    openAll={buildKey > 0}
                    startAt={imported?.firstAdded}
                    theme={pres.theme}
                    experience={pres.experience}
                  />
                )
              ) : (
                <JsonEditor
                  def={def}
                  readOnly={questionsReadOnly}
                  onImport={(d, p) => importDefinition(d, 'JSON import', p)}
                  onDirtyChange={setJsonDirty}
                  saveRef={jsonSaveRef}
                />
              )}
            </div>
          ) : null}
          {tab === 'code' ? (
            <Programmer
              surveyId={id}
              def={def}
              onApply={(d) => void importDefinition(d, 'Programmer import')}
              readOnly={questionsReadOnly}
            />
          ) : null}
          {tab === 'design' ? <DesignStudio def={def} presentation={pres} readOnly={readOnly} onChange={editPres} /> : null}
          {tab === 'languages' ? (
            <Languages
              surveyId={id}
              def={def}
              presentation={pres}
              readOnly={readOnly}
              dirty={unsaved}
              aiConfigured={aiConfigured}
              onChange={editPres}
              onSaveFirst={async () => void (await saveRef.current())}
              onServerUpdate={(v) => {
                const p = parsePresentation(v.presentation);
                if (p.ok) setPres(p.presentation);
                setDraft((d) => (d ? { ...d, updatedAt: v.updatedAt, presentation: v.presentation } : d));
              }}
            />
          ) : null}
          {tab === 'assist' ? (
            <Assist
              surveyId={id}
              language={def.language}
              readOnly={questionsReadOnly}
              dirty={unsaved}
              onApplied={async () => {
                const before = def.pages.flatMap((p) => p.questions.map((q) => q.id));
                const d = await api<{ version: DraftVersion }>(`/surveys/${id}/draft`).catch(() => null);
                await load();
                const parsed = d ? parseSurveyDefinition(d.version.definition) : null;
                if (parsed?.ok) showImported(parsed.definition, 'AI & import', before, d?.version.version, 'assist');
              }}
              initialInstruction={linkParams.get('prompt') ?? ''}
              focusImport={linkParams.get('focus') === 'import'}
            />
          ) : null}
          {tab === 'qa' && !isLive ? (
            <DraftTools
              survey={survey}
              def={def}
              presentation={pres}
              links={links}
              readOnly={readOnly}
              onChanged={() => void Promise.all([load(), reloadLinks()])}
              onLinks={setLinks}
              onEndVariable={(param, previous) => def && edit(withEndVariableInDef(def, param, previous))}
              showAccess={tabAllowed('vendors')}
            />
          ) : null}
          {tab === 'qa' ? (
            <QaLab
              surveyId={id}
              readOnly={readOnly}
              dirty={dirty}
              hasLive={!!survey.liveVersionId}
              logicCheck={<LogicReport schemaIssues={report.schemaIssues} analysis={report.analysis} languageBlockers={languageBlockers} />}
            />
          ) : null}
          {tab === 'distribute' && isLive && tabAllowed('distribute') ? (
            <div className="stack">
              <Distribute survey={survey} readOnly={readOnlyFor('vendors')} onChanged={() => void Promise.all([load(), reloadLinks()])} />
              <EmailInvitations
                surveyId={id}
                readOnly={readOnlyFor('vendors')}
                live={!!survey.liveVersionId}
                panel={(livePres ?? pres).experience.panel}
              />
              <Sampleon surveyId={id} surveyName={survey.name} readOnly={readOnlyFor('vendors')} live={!!survey.liveVersionId} />
            </div>
          ) : null}
          {tab === 'capi' && isLive && tabAllowed('capi') ? (
            <div className="stack">
              <CapiAssignments surveyId={id} readOnly={readOnlyFor('phone')} hasLive={!!survey.liveVersionId} />
              {canDo(me, 'fieldwork') ? <Supervisor surveyId={id} readOnly={readOnlyFor('fieldwork')} /> : null}
              <CatiCalls surveyId={id} readOnly={readOnlyFor('phone')} />
              {!readOnlyFor('phone') ? <DoNotCallList /> : null}
            </div>
          ) : null}
          {tab === 'quality' && isLive && tabAllowed('quality') ? (
            <Quality surveyId={id} def={def} readOnly={readOnlyFor('fieldwork')} onChange={edit} showFieldwork={!fieldworkOpen} />
          ) : null}
          {tab === 'results' && isLive ? (
            <Results
              surveyId={id}
              readOnly={readOnly}
              downloads={canDo(me, 'exports')}
              responses={canDo(me, 'analysis')}
              /* RDG lives with the data exports in Quotas & data (Kunal 2026-12-29), only once published. */
              rdg={!readOnly ? <RandomDataButton surveyId={id} hasLive={isLive} unsaved={unsaved} onSave={() => save()} /> : null}
            />
          ) : null}
          {!isLive && AFTER_PUBLISH.includes(tab) ? (
            <p className="panel muted" data-testid="tab-after-publish">
              {TAB_LABEL[tab]} opens once the survey is published and live.{' '}
              {tab === 'share' || tab === 'vendors' ? (
                <>
                  While it is a draft, its test link, template, copy and delete are under <strong>Draft tools</strong> in{' '}
                  <button type="button" className="link" onClick={() => setTab('qa')}>
                    QA lab
                  </button>
                  . Click <strong>Publish</strong> (top right) to choose the market, vendors and link type.
                </>
              ) : (
                <>
                  While it is a draft, check the logic in <strong>QA lab</strong> and <strong>Preview</strong>. Once it is published,{' '}
                  <strong>RDG</strong> (random data that follows the survey&apos;s logic) is here.
                </>
              )}
            </p>
          ) : null}
          {tab === 'invoice' && invoiceable(survey.status) && tabAllowed('invoice') ? (
            <SurveyInvoice
              surveyId={id}
              projectId={survey.projectId}
              readOnly={readOnlyFor('invoices')}
              onSurveyChanged={() => void load()}
            />
          ) : null}
          {tab === 'analysis' && isLive && tabAllowed('analysis') ? (
            <div className="stack">
              <Analysis surveyId={id} readOnly={readOnlyFor('analysis')} />
              <ChoiceResults surveyId={id} def={def} />
              <EyeTrackingResults surveyId={id} def={def} />
              <ResearchAssistant surveyId={id} aiConfigured={aiConfigured} />
            </div>
          ) : null}
          {tab === 'security' && isLive && tabAllowed('security') ? (
            <SurveySecurity surveyId={id} published={isLive} readOnly={readOnlyFor('vendors')} vendorScope={securityVendor} />
          ) : null}
        </div>
      </div>
    </Shell>
  );
}

function LogicReport({
  schemaIssues,
  analysis,
  languageBlockers = [],
}: {
  schemaIssues: Array<{ path: string; message: string }>;
  analysis: AnalysisReport | null;
  languageBlockers?: string[];
}) {
  return (
    <aside className="panel" aria-live="polite" data-testid="logic-report">
      <h2>
        Logic check
        <InfoTip k="section.logicCheck" />
      </h2>
      {schemaIssues.length ? (
        <>
          <p className="error-text">The definition is incomplete:</p>
          {schemaIssues.map((i, n) => (
            <div key={n} className="issue error">
              <div>{i.message}</div>
              <div className="loc" title={i.path}>
                {friendlyPath(i.path)}
              </div>
            </div>
          ))}
        </>
      ) : analysis ? (
        <>
          <p className={analysis.ok ? 'ok-text' : 'error-text'}>
            {analysis.ok ? 'Ready to publish.' : 'Fix these errors before publishing.'} {analysis.errors} error(s), {analysis.warnings}{' '}
            warning(s).
          </p>
          {languageBlockers.map((b) => (
            <div key={b} className="issue error">
              <div>{b}</div>
              <div className="loc">Languages tab</div>
            </div>
          ))}
          {analysis.issues.map((i, n) => (
            <div key={n} className={`issue ${i.severity}`}>
              <div>{i.message}</div>
              <div className="loc">
                {i.code} · {i.location}
              </div>
            </div>
          ))}
        </>
      ) : null}
    </aside>
  );
}

interface Vendor {
  id: string;
  name: string;
  code: string;
}

/** Checks from the server that the survey address opens (client feedback 2026-11: links did not open). */
function SurveyLinkCheck() {
  const [r, setR] = useState<{ ok: boolean; url: string; hint?: string } | null>(null);
  useEffect(() => {
    void api<{ ok: boolean; url: string; hint?: string }>('/health/survey-links').then(setR, () => undefined);
  }, []);
  if (!r || r.ok) return null;
  return (
    <div className="issue error" role="status" data-testid="survey-link-problem">
      <div>
        <strong>Survey links do not open yet.</strong> {r.hint}
      </div>
      <div className="loc">{r.url}</div>
    </div>
  );
}

/** Same content, whatever the key order (an edited question may list its fields in another order). */
function sameJson(a: unknown, b: unknown): boolean {
  const canon = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(canon)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v as Record<string, unknown>)
              .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
              .sort()
              .map((k) => [k, canon((v as Record<string, unknown>)[k])]),
          )
        : v;
  return JSON.stringify(canon(a)) === JSON.stringify(canon(b));
}

interface PublishedLinks {
  version: number;
}

/** After publishing: the survey's permanent links, then on to the reports to collect data. */
function PublishedDialog({
  published,
  links,
  onLinks,
  name,
  surveyId,
  target,
  onTargetSaved,
  onReports,
  onClose,
}: {
  published: PublishedLinks;
  links: SurveyLinkInfo | null;
  onLinks: (l: SurveyLinkInfo) => void;
  name: string;
  surveyId: string;
  projectId: string;
  target: number | null;
  onTargetSaved: () => void;
  onReports: () => void;
  onClose: () => void;
}) {
  return (
    <section className="panel stack nx-published" aria-labelledby="published-title" data-testid="published-dialog">
      <div className="row">
        <h2 id="published-title" style={{ margin: 0 }}>
          Version {published.version} is published
        </h2>
        <div style={{ flex: 1 }} />
        <button className="icon" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        This is the survey&apos;s permanent link: it stays the same when you edit, save or publish again, and it is always at the top of
        this page and in the <strong>Share &amp; manage</strong> tab.
      </p>
      <TargetField surveyId={surveyId} initial={target} onSaved={onTargetSaved} prominent />
      <PhoneAppCard surveyId={surveyId} compact />
      <SurveyShare surveyId={surveyId} name={name} readOnly={false} links={links} onChanged={onLinks} />
      <div className="row" style={{ marginTop: 8 }}>
        <button className="primary" onClick={onReports} data-testid="go-to-reports">
          Go to reports to collect data
        </button>
        <button onClick={onClose}>Stay here</button>
      </div>
    </section>
  );
}

/**
 * Completes the survey needs (Kunal, 2026-12-24): asked right after publishing, changeable in Share & manage.
 * The All surveys list shows completes against it (Customize > Completes / target).
 */
function TargetField({
  surveyId,
  initial,
  onSaved,
  prominent,
}: {
  surveyId: string;
  initial: number | null;
  onSaved: () => void;
  prominent?: boolean;
}) {
  const [value, setValue] = useState(initial ? String(initial) : '');
  const [saved, setSaved] = useState<number | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(value);
    if (!/^\d+$/.test(value.trim()) || n < 1 || n > 10_000_000) {
      setError('Enter a whole number of completes, at least 1.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api(`/surveys/${surveyId}/target`, { method: 'PUT', body: { targetCompletes: n } });
      setSaved(n);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the target.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className={`sc-target${prominent ? ' sc-target-prominent' : ''}`} onSubmit={save} data-testid="survey-target">
      <label className="field">
        <span>
          Completes needed (total respondents to target)
          <span className="sc-required" aria-hidden="true">
            {' '}
            *
          </span>
        </span>
        <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={10_000_000}
            step={1}
            aria-required="true"
            value={value}
            placeholder="e.g. 100"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `target-error-${surveyId}` : undefined}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            style={{ maxWidth: 160 }}
          />
          <button type="submit" className={saved ? undefined : 'primary'} disabled={busy}>
            {saved && String(saved) === value.trim() ? 'Saved' : 'Save target'}
          </button>
        </span>
      </label>
      {error ? (
        <span className="sc-field-error" id={`target-error-${surveyId}`} role="alert">
          {error}
        </span>
      ) : null}
    </form>
  );
}

function Distribute({ survey, readOnly, onChanged }: { survey: SurveyDetail; readOnly: boolean; onChanged: () => void }) {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [vendorId, setVendorId] = useState('');
  const [uid, setUid] = useState('');
  const [country, setCountry] = useState('');
  const [link, setLink] = useState<{ url: string; template: string | null } | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    api<Vendor[]>(`/projects/${survey.projectId}/vendors`)
      .then((v) => {
        setVendors(v);
        if (v[0]) setVendorId(v[0].id);
      })
      .catch(setError);
  }, [survey.projectId]);

  const make = async () => {
    setError(null);
    try {
      const r = await api<{ url: string; template: string | null }>(`/surveys/${survey.id}/links`, {
        body: { vendorId, uid: uid || undefined, country: country || undefined, test: false },
      });
      setLink(r);
    } catch (e) {
      setError(e);
    }
  };

  const setStatus = async (status: 'LIVE' | 'PAUSED' | 'CLOSED') => {
    try {
      await api(`/surveys/${survey.id}/status`, { body: { status } });
      onChanged();
    } catch (e) {
      setError(e);
    }
  };

  if (!survey.liveVersionId)
    return (
      <p className="muted">
        Publish the survey to issue vendor links. Its test link is under <strong>Draft tools</strong> in QA lab.
      </p>
    );
  return (
    <>
      <SurveyLinkCheck />
      <div className="grid2">
        <section className="panel stack">
          <h2>
            Vendor links
            <InfoTip k="section.vendorLinks" />
          </h2>
          {vendors.length === 0 ? (
            <p className="muted">
              Add a vendor in the <a href={`/surveys/${survey.id}?tab=vendors`}>Vendors &amp; redirects</a> tab first.
            </p>
          ) : (
            <>
              <div className="row">
                <label className="field">
                  Vendor
                  <select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.code})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  UID (for a single link)
                  <input value={uid} onChange={(e) => setUid(e.target.value)} placeholder="e.g. 12345" />
                </label>
                <label className="field">
                  Country code
                  <input value={country} onChange={(e) => setCountry(e.target.value)} placeholder="US" style={{ width: 70 }} />
                </label>
              </div>
              <div>
                <button onClick={() => void make()} disabled={readOnly || !uid}>
                  Generate link
                </button>
              </div>
              {link ? (
                <>
                  {link.template ? (
                    <>
                      <span className="small muted">Live link to give the vendor (they add the respondent id at the end, after uid=):</span>
                      <CopyField label="Vendor link template" value={link.template} />
                    </>
                  ) : null}
                  <span className="small muted">Link for UID {uid}:</span>
                  <CopyField label="Respondent link" value={link.url} />
                </>
              ) : null}
            </>
          )}
          <ErrorNote error={error} />
        </section>
        <section className="panel stack">
          <h2>
            Field status
            <InfoTip k="section.fieldStatus" />
          </h2>
          <p>
            Currently <span className={`badge ${survey.status.toLowerCase()}`}>{surveyStatusLabel(survey.status)}</span>
          </p>
          <p className="muted small">
            Surveys on Hold and closed surveys send new respondents to the quota-full redirect. Respondents already in progress can finish.
          </p>
          {!readOnly ? (
            <div className="row">
              {/* Kunal 2026-12-28: each button wears its status colour (Live green, Hold amber, Closed red). */}
              <button className="status-btn status-live" onClick={() => setStatus('LIVE')} disabled={survey.status === 'LIVE'}>
                Go live
              </button>
              <button className="status-btn status-paused" onClick={() => setStatus('PAUSED')} disabled={survey.status === 'PAUSED'}>
                Hold
              </button>
              <button className="status-btn status-closed" onClick={() => setStatus('CLOSED')} disabled={survey.status === 'CLOSED'}>
                Close
              </button>
            </div>
          ) : null}
          <h3>Versions</h3>
          <table className="data">
            <tbody>
              {survey.versions.map((v) => (
                <tr key={v.id}>
                  <td>v{v.version}</td>
                  <td>
                    <span className="badge">{v.status.toLowerCase()}</span>
                  </td>
                  <td className="muted small">
                    {v.publishedAt
                      ? `published ${new Date(v.publishedAt).toLocaleString()}`
                      : `edited ${new Date(v.updatedAt).toLocaleString()}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}

interface QuotaRow {
  id: string;
  label: string;
  condition: string;
  target: number;
  publishedTarget?: number;
  overridden?: boolean;
  count: number;
}
interface ResponseRow {
  id: string;
  uid: string;
  country: string | null;
  language: string | null;
  device: string | null;
  /** Device telemetry at entry (ADR 0082). */
  telemetry?: DeviceTelemetry | null;
  status: string;
  outcomeReason: string | null;
  isTest: boolean;
  startedAt: string;
  completedAt: string | null;
  vendor: { code: string } | null;
  version: { version: number };
  mode: 'CAWI' | 'CAPI' | 'CATI';
  qualityScore: number | null;
  reviewState: string;
  interviewer: { name: string } | null;
  /** Call and interview recordings of the response (ADR 0059). */
  recordings?: Array<{ id: string; url: string; contentType: string }>;
}

interface DeviceTelemetry {
  device?: string;
  os?: string;
  osVersion?: string;
  browser?: string;
  browserVersion?: string;
  model?: string;
  screen?: string;
  viewport?: string;
  languages?: string;
  timeZone?: string;
  connection?: string;
  cores?: number;
  memoryGb?: number;
  app?: string;
}

/** ADR 0082: the device a respondent used, in two short lines, with every value in the hover text. */
function TelemetryCell({ t }: { t: DeviceTelemetry | null | undefined }) {
  if (!t) return <>—</>;
  const join = (...v: Array<string | undefined>) => v.filter(Boolean).join(' ');
  const line1 = [join(t.os, t.osVersion), join(t.browser, t.browserVersion), t.model].filter(Boolean).join(' · ');
  const line2 = [t.screen, t.timeZone, t.connection].filter(Boolean).join(' · ');
  const all = [
    ['Device', t.device],
    ['System', join(t.os, t.osVersion)],
    ['Browser', join(t.browser, t.browserVersion)],
    ['Model', t.model],
    ['Screen', t.screen],
    ['Window', t.viewport],
    ['Languages', t.languages],
    ['Time zone', t.timeZone],
    ['Connection', t.connection],
    ['CPU cores', t.cores?.toString()],
    ['Memory', t.memoryGb ? `${t.memoryGb} GB` : undefined],
    ['App', t.app],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  return (
    <span title={all} data-testid="response-telemetry" className="small">
      {line1 || '—'}
      {line2 ? (
        <>
          <br />
          <span className="muted">{line2}</span>
        </>
      ) : null}
    </span>
  );
}

/** downloads and responses: the member's Access to Data downloads and to Analysis & reports (ADR 0072). */
function Results({
  surveyId,
  readOnly,
  rdg,
  downloads = true,
  responses: showResponses = true,
}: {
  surveyId: string;
  readOnly?: boolean;
  rdg?: ReactNode;
  downloads?: boolean;
  responses?: boolean;
}) {
  const [quotas, setQuotas] = useState<QuotaRow[]>([]);
  const [editing, setEditing] = useState<Record<string, string>>({});
  const saveTarget = async (q: QuotaRow, target: number | null) => {
    try {
      await api(`/surveys/${surveyId}/quotas/${encodeURIComponent(q.id)}`, { method: 'PUT', body: { target } });
      setEditing(({ [q.id]: _, ...rest }) => rest);
      await load();
    } catch (e) {
      setError(e);
    }
  };
  const [responses, setResponses] = useState<ResponseRow[]>([]);
  const [includeTest, setIncludeTest] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      setQuotas(await api<QuotaRow[]>(`/surveys/${surveyId}/quotas`));
      if (showResponses) setResponses(await api<ResponseRow[]>(`/surveys/${surveyId}/responses?includeTest=${includeTest}`));
    } catch (e) {
      setError(e);
    }
  }, [surveyId, includeTest, showResponses]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="stack">
      <ErrorNote error={error} />
      <section className="panel">
        <div className="row">
          <h2 style={{ margin: 0 }}>
            Quotas
            <InfoTip k="section.quotaProgress" />
          </h2>
          <div style={{ flex: 1 }} />
          <button onClick={load}>Refresh</button>
        </div>
        {quotas.length === 0 ? (
          <p className="muted">No quotas in the live version.</p>
        ) : (
          <table className="data" style={{ marginTop: 8 }}>
            <thead>
              <tr>
                <th>Quota</th>
                <th>Condition</th>
                <th>Completes</th>
                <th>Target</th>
                <th>Fill</th>
              </tr>
            </thead>
            <tbody>
              {quotas.map((q) => (
                <tr key={q.id}>
                  <td>{q.label}</td>
                  <td className="mono small">{q.condition}</td>
                  <td>{q.count}</td>
                  <td>
                    {readOnly ? (
                      q.target
                    ) : (
                      <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                        <input
                          type="number"
                          min={0}
                          style={{ width: 90 }}
                          aria-label={`Live target for ${q.label}`}
                          value={editing[q.id] ?? String(q.target)}
                          onChange={(e) => setEditing({ ...editing, [q.id]: e.target.value })}
                        />
                        {editing[q.id] !== undefined && editing[q.id] !== String(q.target) && editing[q.id] !== '' ? (
                          <button className="small" onClick={() => void saveTarget(q, Number(editing[q.id]))}>
                            Save
                          </button>
                        ) : null}
                        {q.overridden ? (
                          <button
                            className="link small"
                            title={`Published target: ${q.publishedTarget}`}
                            onClick={() => void saveTarget(q, null)}
                          >
                            Reset to {q.publishedTarget}
                          </button>
                        ) : null}
                      </span>
                    )}
                  </td>
                  <td>
                    <div className="bar" title={`${q.count} of ${q.target}`}>
                      <div style={{ width: `${q.target ? Math.min(100, (q.count / q.target) * 100) : 100}%` }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="panel">
        <div className="row">
          <h2 style={{ margin: 0 }}>
            Responses
            <InfoTip k="section.responses" />
          </h2>
          <label className="check small">
            <input type="checkbox" checked={includeTest} onChange={(e) => setIncludeTest(e.target.checked)} /> include tests
          </label>
          <div style={{ flex: 1 }} />
          {rdg}
          {downloads ? (
            <>
              <a className="btn" href={`/api/surveys/${surveyId}/export?format=csv&includeTest=${includeTest}`}>
                Export CSV
              </a>
              <a
                className="btn"
                href={`/api/surveys/${surveyId}/export?format=xlsx&includeTest=${includeTest}`}
                title="Three sheets: answers as labels, answers as codes, and the codebook"
              >
                Export Excel
              </a>
              <a
                className="btn"
                href={`/api/surveys/${surveyId}/export?format=sav&includeTest=${includeTest}`}
                title="SPSS data file with variable and value labels"
              >
                Export SPSS (.sav)
              </a>
            </>
          ) : null}
        </div>
        {downloads ? <ExportJobs surveyId={surveyId} includeTest={includeTest} /> : null}
        {!showResponses ? (
          <p className="muted">Your administrator has switched Analysis &amp; reports off for you, so responses are not listed.</p>
        ) : responses.length === 0 ? (
          <p className="muted">No responses yet.</p>
        ) : (
          <table className="data" style={{ marginTop: 8 }}>
            <thead>
              <tr>
                <th>UID</th>
                <th>Vendor</th>
                <th>Interviewer</th>
                <th>Language · device</th>
                <th>Device details</th>
                <th>Status</th>
                <th>Reason</th>
                <th>Quality</th>
                <th>Version</th>
                <th>Started</th>
                <th>Recording</th>
              </tr>
            </thead>
            <tbody>
              {responses.map((r) => (
                <tr key={r.id}>
                  <td className="mono">
                    {r.uid} {r.isTest ? <span className="badge">test</span> : null}
                  </td>
                  <td>{r.vendor?.code ?? (r.interviewer ? r.mode.toLowerCase() : '—')}</td>
                  <td data-testid="response-interviewer">{r.interviewer?.name ?? '—'}</td>
                  <td>{[r.language, r.device].filter(Boolean).join(' · ') || '—'}</td>
                  <td>
                    <TelemetryCell t={r.telemetry} />
                  </td>
                  <td>
                    <span className={`badge ${r.status.toLowerCase()}`}>{r.status.toLowerCase()}</span>
                  </td>
                  <td className="mono small">{r.outcomeReason ?? ''}</td>
                  <td>
                    {r.qualityScore ?? '—'}
                    {r.reviewState !== 'NONE' ? (
                      <span className={`badge ${r.reviewState.toLowerCase()}`}> {r.reviewState.toLowerCase()}</span>
                    ) : null}
                  </td>
                  <td>v{r.version.version}</td>
                  <td className="small">{new Date(r.startedAt).toLocaleString()}</td>
                  <td>
                    {r.recordings?.length
                      ? r.recordings.map((rec, i) =>
                          rec.contentType.startsWith('video/') ? (
                            <video
                              key={rec.id}
                              controls
                              preload="none"
                              width={220}
                              src={rec.url}
                              aria-label={`Recording ${i + 1} of ${r.uid}`}
                            />
                          ) : (
                            <audio
                              key={rec.id}
                              controls
                              preload="none"
                              src={rec.url}
                              aria-label={`Recording ${i + 1} of ${r.uid}`}
                              data-testid="response-recording"
                            />
                          ),
                        )
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

interface Snapshot {
  def: SurveyDefinition;
  pres: Presentation;
}

interface ImportNote {
  source: string;
  version?: number;
  pages: number;
  questions: number;
  added: Array<{ id: string; page: number }>;
  firstAdded?: string;
}

/** Shown on Build after a JSON / XML / AI import: the import is saved and what it brought in. */
function ImportedNote({ note, onClose }: { note: ImportNote; onClose: () => void }) {
  const shown = note.added.slice(0, 30);
  return (
    <div
      className="panel row"
      role="status"
      data-testid="import-done"
      style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
    >
      <div className="stack" style={{ gap: 4 }}>
        <strong className="ok-text">
          {note.source} complete{note.version ? `, saved as draft v${note.version}` : ''}.
        </strong>
        <span className="small">
          The survey was reloaded: {note.pages} page{note.pages === 1 ? '' : 's'}, {note.questions} question
          {note.questions === 1 ? '' : 's'}
          {note.added.length ? `, ${note.added.length} new` : ', no new question IDs'}.
        </span>
        {shown.length ? (
          <span className="small muted" data-testid="import-new-questions">
            New: {shown.map((a) => `${a.id} (page ${a.page})`).join(', ')}
            {note.added.length > shown.length ? ` and ${note.added.length - shown.length} more` : ''}.
          </span>
        ) : null}
      </div>
      <button type="button" className="icon" aria-label="Close import note" onClick={onClose}>
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Share & manage tab: the survey's links and sharing, its status and the survey-level actions. */
/** Download the draft (questions, logic and design) as a SampCode survey file. */
function downloadSurveyFile(name: string, def: SurveyDefinition, presentation: Presentation) {
  const file = { format: SURVEY_FILE_FORMAT, version: 1, name, exportedAt: new Date().toISOString(), definition: def, presentation };
  const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'survey'}.sampcode.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Label of the URL variable made for the survey link's end variable, to know it again when removing it. */
const END_VARIABLE_LABEL = 'Respondent ID from the survey link';

/**
 * The questionnaire with the survey link's end variable as a URL variable (Kunal, 2026-12-16), so it
 * shows under Survey settings, in data and exports and can be used in logic and piping. Removing the
 * end variable removes only the variable it created.
 */
export function withEndVariableInDef(def: SurveyDefinition, param: string | null, previous: string | null): SurveyDefinition {
  let vars = def.urlVariables ?? [];
  if (previous && previous !== param)
    vars = vars.filter((v) => !(v.id === previous && v.param === previous && (v.label ?? '').startsWith(END_VARIABLE_LABEL)));
  if (param && !vars.some((v) => v.param === param))
    vars = [...vars, { id: param, param, label: `${END_VARIABLE_LABEL} (${param}=)`, numeric: false }];
  return vars === def.urlVariables ? def : { ...def, urlVariables: vars };
}

/** Question, variable and loop names an end variable may not reuse (a URL variable reading the same parameter is fine). */
function namesInUse(def: SurveyDefinition | null): string[] {
  if (!def) return [];
  return [
    ...def.pages.flatMap((p) => p.questions.map((q) => q.id)),
    ...(def.variables ?? []).map((v) => v.id),
    ...(def.loops ?? []).map((l) => l.id),
    ...(def.urlVariables ?? []).filter((v) => v.id !== v.param).map((v) => v.id),
  ];
}

function SurveyManage({
  survey,
  def,
  locked,
  onViewQuestions,
  onEditQuestions,
  onEndVariable,
  presentation,
  links,
  readOnly,
  onChanged,
  onLinks,
  reloadLinks,
}: {
  survey: SurveyDetail;
  def: SurveyDefinition | null;
  /** Published and its questions are view only (live lock). */
  locked: boolean;
  onViewQuestions: () => void;
  onEditQuestions: () => void;
  onEndVariable: (param: string | null, previous: string | null) => void;
  presentation: Presentation;
  links: SurveyLinkInfo | null;
  readOnly: boolean;
  onChanged: () => Promise<void> | void;
  onLinks: (l: SurveyLinkInfo) => void;
  reloadLinks: () => Promise<void>;
}) {
  const me = useMe();
  const confirm = useConfirm();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  // While a live survey is locked the Build tab is hidden (2026-12-26), so its question list opens here.
  const [showQuestions, setShowQuestions] = useState(false);
  const counts = survey.responseCounts ?? {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const complete = counts.COMPLETE ?? 0;

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onChanged();
      await reloadLinks();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const setStatus = (status: 'LIVE' | 'PAUSED' | 'CLOSED') => act(() => api(`/surveys/${survey.id}/status`, { body: { status } }));
  const fmt = (d?: string | null) => (d ? new Date(d).toLocaleString() : '—');

  return (
    <div className="sc-manage">
      {survey.liveVersionId ? (
        <div
          className="issue warning row sc-live-questions"
          role="status"
          data-testid="live-questions-bar"
          style={{ gridColumn: '1 / -1' }}
        >
          <Lock size={16} aria-hidden="true" />
          <span style={{ flex: 1, minWidth: 0 }}>
            <strong>This survey is live.</strong>{' '}
            {locked
              ? 'Its questions are locked (view only), so Build, JSON, Programmer, AI & import and Design are hidden. To change anything in the running study, click Edit questions.'
              : 'You are editing its questions: respondents keep the live version until you publish again.'}
          </span>
          <button
            type="button"
            onClick={locked ? () => setShowQuestions((v) => !v) : onViewQuestions}
            aria-expanded={locked ? showQuestions : undefined}
            data-testid="view-live-questions"
          >
            <ListChecks size={15} aria-hidden="true" />{' '}
            {locked ? (showQuestions ? 'Hide question list' : 'View question list (locked)') : 'Open question list'}
          </button>
          {locked && !readOnly ? (
            <button type="button" onClick={onEditQuestions} data-testid="edit-live-questions">
              <PencilLine size={15} aria-hidden="true" /> Edit questions
            </button>
          ) : null}
        </div>
      ) : null}
      {locked && showQuestions && def ? (
        <div className="stack" style={{ gridColumn: '1 / -1' }}>
          <SurveyDetails surveyId={survey.id} name={survey.name} description={survey.description} readOnly={readOnly} onSaved={onChanged} />
          <LiveQuestionList def={def} />
        </div>
      ) : null}
      {/* Two balanced columns use the whole laptop width (Kunal, 2026-12-28): links and status on the left,
          reportal, phone, template and actions on the right. One column below 1100px. */}
      <div className="stack sc-manage-col">
        <section className="panel stack">
          <h2 style={{ margin: 0 }}>
            <Share2 size={18} aria-hidden="true" /> Share the survey
          </h2>
          <SurveyShare
            surveyId={survey.id}
            name={survey.name}
            readOnly={readOnly}
            links={links}
            onChanged={(l) => {
              const previous = links?.access.endParam ?? null;
              const next = l.access.endParam ?? null;
              onLinks(l);
              if (previous !== next) onEndVariable(next, previous);
            }}
            takenNames={namesInUse(def)}
          />
        </section>
        <section className="panel stack">
          <h2 style={{ margin: 0 }}>Status</h2>
          <dl className="sc-facts">
            <dt>Status</dt>
            <dd>
              <span className={`badge ${survey.status.toLowerCase()}`}>{surveyStatusLabel(survey.status)}</span>
              {survey.archivedAt ? <span className="badge">archived</span> : null}
            </dd>
            <dt>Survey ID</dt>
            <dd className="mono small">{survey.id}</dd>
            <dt>Created</dt>
            <dd>{fmt(survey.createdAt)}</dd>
            <dt>First published</dt>
            <dd>{fmt(survey.firstPublishedAt)}</dd>
            <dt>Responses</dt>
            <dd>
              {total} ({complete} complete{total ? `, ${Math.round((complete / total) * 100)}% completion` : ''})
            </dd>
            {survey.liveVersionId ? (
              <>
                <dt>Completes / target</dt>
                <dd data-testid="completes-target">
                  {survey.targetCompletes ? `${complete}/${survey.targetCompletes}` : `${complete} (no target yet)`}
                </dd>
              </>
            ) : null}
          </dl>
          {survey.liveVersionId && !readOnly ? (
            <TargetField surveyId={survey.id} initial={survey.targetCompletes ?? null} onSaved={() => void onChanged()} />
          ) : null}
          {!readOnly ? (
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              {survey.liveVersionId && survey.status !== 'LIVE' && !survey.archivedAt ? (
                <button className="primary" disabled={busy} onClick={() => void setStatus('LIVE')}>
                  {survey.status === 'PAUSED' ? 'Resume' : survey.status === 'CLOSED' ? 'Reopen' : 'Go live'}
                </button>
              ) : null}
              {survey.status === 'LIVE' ? (
                <button disabled={busy} onClick={() => void setStatus('PAUSED')}>
                  Pause
                </button>
              ) : null}
              {survey.status === 'LIVE' || survey.status === 'PAUSED' ? (
                <button
                  className="danger"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await confirm({
                        title: 'Close the survey?',
                        message: 'New respondents are turned away. People already answering can finish. You can reopen it later.',
                        confirmLabel: 'Close survey',
                        tone: 'danger',
                      })
                    )
                      void setStatus('CLOSED');
                  }}
                >
                  Close
                </button>
              ) : null}
              {!survey.liveVersionId ? (
                <span className="muted small">Publish the survey (top right) to start collecting responses.</span>
              ) : null}
            </div>
          ) : null}
          <ErrorNote error={error} />
        </section>
      </div>
      <div className="stack sc-manage-col" data-testid="manage-side">
        {canDo(me, 'reportal') ? <ReportalLink surveyId={survey.id} /> : null}
        <PhoneAppCard surveyId={survey.id} readOnly={readOnly} />
        <SurveyTemplateFile survey={survey} def={def} presentation={presentation} readOnly={readOnly} />
        <SurveyActions
          survey={survey}
          onChanged={async () => {
            await onChanged();
            await reloadLinks();
          }}
        />
      </div>
    </div>
  );
}

/** Save the survey as a template or download it as a SampCode survey file (Share & manage, and Draft tools). */
function SurveyTemplateFile({
  survey,
  def,
  presentation,
  readOnly,
}: {
  survey: SurveyDetail;
  def: SurveyDefinition | null;
  presentation: Presentation;
  readOnly: boolean;
}) {
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [templateName, setTemplateName] = useState(survey.name);
  const [templateCategory, setTemplateCategory] = useState<string>(TEMPLATE_CATEGORIES[0]);
  const [templateSaved, setTemplateSaved] = useState(false);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel stack" data-testid="survey-template-file">
      <h2 style={{ margin: 0 }}>Template and file</h2>
      <p className="muted small" style={{ margin: 0 }}>
        Save this survey with its design as a template for your organization, or download it as a SampCode survey file to open in another
        workspace (All surveys › New survey › Open a SampCode file).
      </p>
      {!readOnly && def ? (
        <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-end', gap: 8 }}>
          <label className="field" style={{ flex: '1 1 180px' }}>
            Template name
            <input value={templateName} onChange={(e) => setTemplateName(e.target.value)} maxLength={200} />
          </label>
          <label className="field">
            Category
            <select value={templateCategory} onChange={(e) => setTemplateCategory(e.target.value)}>
              {TEMPLATE_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <button
            disabled={busy || !templateName.trim()}
            onClick={() =>
              void act(async () => {
                setTemplateSaved(false);
                await api('/library', {
                  body: {
                    kind: 'SURVEY',
                    name: templateName.trim(),
                    category: templateCategory,
                    content: def,
                    design: presentation.theme,
                  },
                });
                setTemplateSaved(true);
              })
            }
          >
            Save as template
          </button>
          {templateSaved ? <span className="ok-text small">Saved to your templates.</span> : null}
        </div>
      ) : null}
      {def ? (
        <div className="row">
          <button onClick={() => downloadSurveyFile(survey.name, def, presentation)}>Download survey file (.json)</button>
        </div>
      ) : null}
      <ErrorNote error={error} />
    </section>
  );
}

/** Exports, copy, archive and delete (Share & manage, and Draft tools before the first publish). */
function SurveyActions({
  survey,
  onChanged,
  exports = true,
}: {
  survey: SurveyDetail;
  onChanged: () => Promise<void> | void;
  /** Response exports; drafts have no live responses, so Draft tools leaves them out. */
  exports?: boolean;
}) {
  const me = useMe();
  const router = useRouter();
  const confirm = useConfirm();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onChanged();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel stack">
      <h2 style={{ margin: 0 }}>Actions</h2>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        {exports && can(me, 'data.export') ? (
          <>
            <a className="btn" href={`/api/surveys/${survey.id}/export?format=xlsx`}>
              Export responses (Excel)
            </a>
            <a className="btn" href={`/api/surveys/${survey.id}/export?format=csv`}>
              Export responses (CSV)
            </a>
            <a className="btn" href={`/api/surveys/${survey.id}/export?format=sav`}>
              Export responses (SPSS .sav)
            </a>
          </>
        ) : null}
        {can(me, 'survey.create') ? <CopySurveyButton survey={survey} /> : null}
        {can(me, 'survey.delete') ? (
          <>
            {survey.archivedAt ? (
              // ADR 0078: restoring is done by an admin under Settings > Archived surveys, with their own password.
              <Link className="btn" href="/settings/archived">
                Restore under Settings &gt; Archived surveys
              </Link>
            ) : (
              <button
                disabled={busy || !canArchive(survey.status)}
                title={
                  canArchive(survey.status)
                    ? 'Hide it from the lists; the link turns everyone away'
                    : 'Close the survey first: only Draft or Closed surveys can be archived'
                }
                onClick={async () => {
                  if (!(await confirm(archiveConfirm(survey.name)))) return;
                  await act(() => api(`/surveys/${survey.id}/archive`, { body: {} }));
                }}
              >
                Archive
              </button>
            )}
            <button
              className="danger"
              disabled={busy || survey.status === 'LIVE'}
              title={survey.status === 'LIVE' ? 'Pause or close the survey first' : undefined}
              onClick={async () => {
                if (
                  !(await confirm({
                    title: `Delete ${survey.name}?`,
                    message: 'The survey disappears from SampCode and its link stops working. Its responses are kept for your records.',
                    confirmLabel: 'Delete survey',
                    tone: 'danger',
                  }))
                )
                  return;
                await act(async () => {
                  await api(`/surveys/${survey.id}`, { method: 'DELETE' });
                  router.push('/surveys');
                });
              }}
            >
              Delete
            </button>
          </>
        ) : null}
      </div>
      <ErrorNote error={error} />
    </section>
  );
}

/**
 * Kunal 2026-12-30: Share & manage and Vendors & redirects stay hidden until the first publish. What a draft
 * still needs from them sits here, at the top of QA lab: the test link (it works on drafts) and the respondent id variable, who can work on
 * the survey, the template and file, and copy, archive and delete. The market, vendors and open or
 * per-country links are chosen in the launch pop-up when the survey is published.
 */
function DraftTools({
  survey,
  def,
  presentation,
  links,
  readOnly,
  onChanged,
  onLinks,
  onEndVariable,
  showAccess,
}: {
  survey: SurveyDetail;
  def: SurveyDefinition | null;
  presentation: Presentation;
  links: SurveyLinkInfo | null;
  readOnly: boolean;
  onChanged: () => Promise<void> | void;
  onLinks: (l: SurveyLinkInfo) => void;
  onEndVariable: (param: string | null, previous: string | null) => void;
  /** Survey access belongs to the Vendors option of Users & permissions (ADR 0072). */
  showAccess: boolean;
}) {
  const me = useMe();
  return (
    <div className="stack" data-testid="draft-tools">
      <section className="panel stack">
        <h2 style={{ margin: 0 }}>
          <FlaskConical size={18} aria-hidden="true" /> Draft tools
        </h2>
        <p className="muted small" style={{ margin: 0 }}>
          Share &amp; manage and Vendors &amp; redirects open once the survey is published. Until then, try the survey with its test link:
          answers are flagged as tests and kept out of reports and quotas.
        </p>
        {links ? (
          <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-end', gap: 8 }}>
            <div style={{ flex: '1 1 320px', minWidth: 0 }}>
              <CopyField label="Test link" value={links.testUrl} />
            </div>
            <a className="btn" href={links.testUrl} target="_blank" rel="noreferrer" data-testid="open-test-link">
              <ExternalLink size={14} aria-hidden="true" /> Open test link
            </a>
          </div>
        ) : null}
        {/* The respondent id variable adds a variable to the questionnaire, so it is chosen before the first publish. */}
        {links ? (
          <EndVariable
            links={links}
            readOnly={readOnly}
            taken={namesInUse(def)}
            onSaved={(l) => {
              const previous = links.access.endParam ?? null;
              const next = l.access.endParam ?? null;
              onLinks(l);
              if (previous !== next) onEndVariable(next, previous);
            }}
          />
        ) : null}
      </section>
      <div className="sc-manage">
        <div className="stack sc-manage-col">
          <SurveyTemplateFile survey={survey} def={def} presentation={presentation} readOnly={readOnly} />
          <SurveyActions survey={survey} onChanged={onChanged} exports={false} />
        </div>
        {showAccess ? (
          <div className="stack sc-manage-col">
            <ProjectAccess projectId={survey.projectId} isAdmin={me?.role === 'ADMIN'} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
