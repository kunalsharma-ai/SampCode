'use client';
/**
 * Google Analytics 4 / Google Tag Manager for the public website, only when the super admin entered an id
 * (Super admin > Website & SEO) and only after the visitor agreed to analytics cookies. The choice is kept in
 * localStorage (`sampcode.site.analytics` = granted | denied) and can be changed from the footer link
 * "Cookie choices". Nothing loads, and no bar shows, when no id is set. The bar sits at the bottom of the window
 * and reserves its own space (body padding), so it never covers the page's last lines.
 */
import { useEffect, useState } from 'react';

const KEY = 'sampcode.site.analytics';

declare global {
  interface Window {
    dataLayer?: unknown[];
  }
}

function load(ga4Id?: string, gtmId?: string) {
  window.dataLayer = window.dataLayer || [];
  if (gtmId) {
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`;
    document.head.appendChild(s);
  }
  if (ga4Id) {
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4Id)}`;
    document.head.appendChild(s);
    const gtag = function gtag(..._args: unknown[]) {
      // gtag expects the arguments object itself.
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
    gtag('js', new Date());
    gtag('config', ga4Id, { anonymize_ip: true });
  }
}

export function Analytics({ ga4Id, gtmId }: { ga4Id?: string; gtmId?: string; nonce?: string }) {
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    if (!ga4Id && !gtmId) return;
    let choice: string | null;
    try {
      choice = localStorage.getItem(KEY);
    } catch {
      return;
    }
    if (choice === 'granted') load(ga4Id, gtmId);
    else if (choice !== 'denied') setAsk(true);
    const reopen = () => setAsk(true);
    window.addEventListener('sampcode:cookie-choices', reopen);
    return () => window.removeEventListener('sampcode:cookie-choices', reopen);
  }, [ga4Id, gtmId]);
  useEffect(() => {
    document.body.style.paddingBottom = ask ? '88px' : '';
    return () => {
      document.body.style.paddingBottom = '';
    };
  }, [ask]);
  if (!ask) return null;
  const decide = (v: 'granted' | 'denied') => {
    try {
      localStorage.setItem(KEY, v);
    } catch {
      // Private mode: ask again next time.
    }
    setAsk(false);
    if (v === 'granted') load(ga4Id, gtmId);
  };
  return (
    <div className="sx-consent" role="region" aria-label="Cookie choices" data-testid="sx-consent">
      <p>We use analytics cookies to understand how visitors use this page. Nothing is loaded until you agree.</p>
      <div>
        <button type="button" className="sx-btn sx-btn-sm sx-consent-no" onClick={() => decide('denied')}>
          No, thanks
        </button>
        <button type="button" className="sx-btn sx-btn-sm sx-btn-primary" onClick={() => decide('granted')}>
          Allow analytics
        </button>
      </div>
    </div>
  );
}
