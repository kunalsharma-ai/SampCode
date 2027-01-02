/** Icon names used in lib/showcase/content.ts, resolved to lucide icons (server-safe). */
import {
  BarChart3,
  Clock,
  FileText,
  Fingerprint,
  FlaskConical,
  Gauge,
  Globe2,
  KeyRound,
  Layers,
  Link2,
  LockKeyhole,
  PenLine,
  PhoneCall,
  Receipt,
  Rocket,
  ScanEye,
  Server,
  ShieldCheck,
  Sparkles,
  TabletSmartphone,
  Users,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import type { ShowcaseIcon } from '@/lib/showcase/content';

export const ICONS: Record<ShowcaseIcon, LucideIcon> = {
  sparkles: Sparkles,
  shield: ShieldCheck,
  layers: Layers,
  globe: Globe2,
  phone: PhoneCall,
  chart: BarChart3,
  flask: FlaskConical,
  users: Users,
  lock: LockKeyhole,
  key: KeyRound,
  file: FileText,
  workflow: Workflow,
  eye: ScanEye,
  server: Server,
  fingerprint: Fingerprint,
  receipt: Receipt,
  pen: PenLine,
  rocket: Rocket,
  gauge: Gauge,
  clock: Clock,
  link: Link2,
  tablet: TabletSmartphone,
};

export function Icon({ name, size = 20 }: { name: ShowcaseIcon; size?: number }) {
  const C = ICONS[name];
  return <C size={size} aria-hidden="true" />;
}
