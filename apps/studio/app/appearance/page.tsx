import { redirect } from 'next/navigation';

/** Themes & appearance moved under Settings as "Application view settings" (Kunal, 2026-12-16). */
export default function AppearanceMoved() {
  redirect('/settings/appearance');
}
