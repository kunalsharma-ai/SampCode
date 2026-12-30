'use client';
import { useParams } from 'next/navigation';
import { notFound } from 'next/navigation';
import { BusinessReport, REPORT_KINDS, type ReportKind } from '@/components/BusinessReport';

/** Reports section (ADR 0073): /reports/overall, /conversion, /client, /vendor and /clicks. */
export default function ReportPage() {
  const params = useParams<{ kind: string }>();
  const kind = params?.kind ?? 'overall';
  if (!(REPORT_KINDS as readonly string[]).includes(kind)) notFound();
  return <BusinessReport kind={kind as ReportKind} />;
}
