'use client';
/**
 * Issue #133: projects no longer have their own list page. Surveys and projects share one pane, All
 * surveys (/surveys), with the project of each survey and the New project form; /projects shows the
 * same page so old links and bookmarks keep working. Issue #144: project pages (/projects/<id>) open the
 * survey's Vendors & redirects tab; there are no folders.
 */
export { default } from '../surveys/page';
