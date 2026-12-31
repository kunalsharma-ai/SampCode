import { BrandLoader } from '@/components/neon/AnimatedLogo';

/** Shown only while a route is genuinely loading (2026-12-31 redesign); pages stay instant otherwise. */
export default function Loading() {
  return <BrandLoader />;
}
