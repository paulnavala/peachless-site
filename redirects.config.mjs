/**
 * Legacy URLs → their v2 homes. The single source for both redirect layers:
 * astro.config.mjs (portable meta-refresh pages) and public/_redirects
 * (Cloudflare's native 301s, listed with and without the trailing slash).
 * tests/unit/redirects.spec.ts keeps the two in sync.
 *
 * Never add /projects/graphic-design or /projects/logo-design as a source:
 * browsers cached the old permanent redirect between them, so a redirect back
 * would loop (logo-design is a canonical-tagged alias page instead).
 */
export const REDIRECTS = {
  '/home': '/',
  '/uiux': '/projects/uiux/',
  '/projects/ui-ux': '/projects/uiux/',
  '/projects/guidelines': '/projects/peachless/',
  '/projects/tools': '/projects/', // the "Made with" pages live below it; it has no page of its own
  // Logos became small tiles on the Work page, with no page of their own.
  '/projects/blend': '/projects/graphic-design/',
  '/projects/fish-seafood': '/projects/graphic-design/',
  '/projects/intouch': '/projects/graphic-design/',
  '/projects/the-world': '/projects/graphic-design/',
};
