import { redirect } from 'next/navigation';

/** Reports (ADR 0073): the section opens on the Overall report. */
export default function ReportsIndex() {
  redirect('/reports/overall');
}
