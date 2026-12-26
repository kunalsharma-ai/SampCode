'use client';
/**
 * Issue #144: no survey folders. Old project page links open the survey's own "Vendors & redirects" tab
 * (the newest survey of the project), or All surveys when the project has none.
 */
import { use, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { ErrorNote, Shell } from '@/components/Shell';

export default function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    void api<{ surveys: Array<{ id: string; updatedAt: string }> }>(`/projects/${id}`).then(
      (p) => {
        const newest = [...p.surveys].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
        router.replace(newest ? `/surveys/${newest.id}?tab=vendors` : '/surveys');
      },
      (e) => setError(e),
    );
  }, [id, router]);
  return (
    <Shell>
      <ErrorNote error={error} />
      {!error ? <p className="muted">Opening the survey…</p> : null}
    </Shell>
  );
}
