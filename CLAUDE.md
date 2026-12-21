# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Production site for **https://peachless.design**, the portfolio of Patricia: brand identity, posters, invitations, UI/UX, AI visuals and photography. It is an Astro 6 static site with a few Vue 3 islands, hosted on Cloudflare Pages. Pages are edited in a visual builder at `/admin/builder/`; projects, photos and settings in Sveltia CMS at `/admin`.

History:
- **June 2026:** this repo replaced a Squarespace site and component CDN. The old repo (`D:\Projects\peachless\sqs-design`) is **frozen, read-only reference**.
- **October 2026:** the v2 redesign replaced the pixel-parity port with a story-led site:
  - one page per project
  - a single token-driven design system
  - an editor-friendly admin
- **v2.1 (October 2026), "editorial chapters":** a visual-storytelling polish:
  - scroll-linked motion
  - a colour per project (since the D redesign, only behind its logos)
  - device frames
  - numbered chapters
  - a home page told as a story
- **v2.2 (October 2026), "quiet craft":** typography, details and motion:
  - Cormorant Garamond headlines and an outlined brand wordmark
  - quiet sentence-case labels; numbers only on real sequences
  - one motion language: overlays, images, focus and links never pop
  - a "View" / "Open" label that follows the pointer over work
- **v2.3 (October 2026), "fit and finish":** every element fits, at every width:
  - full summaries, two-line titles, and rows that never strand one item
  - overlays, the brand-book viewer and the prototype phone fit short and narrow windows
  - sharper images, and screenshot covers cropped from the bottom
- **v2.4 (November 2026), "UI/UX first":** a UI/UX designer's portfolio, for employers first and freelance clients second. The D redesign has since replaced its home page, its order of disciplines and its "Made with" filter row. Still in place:
  - one "Made with" page per tool in use
  - case studies large, single logos as small tiles below them (`compact`, `workView`). A tile is the logo and its name: a `compact` project has no page (`hasOwnPage()`), so no card, reel, deck or next-story band links to it
  - a challenge and outcome near the top of a case study, and a "Live prototype" note on cards (`hasPrototype`)
  - About's How I work, Tools and Experience, and a résumé PDF linked from About and Contact
  - UI/UX covers show the interface, not the logo: opaque 2400×1800 art, `fit: cover`
- **v3 (November 2026), "the builder":** a Squarespace-style builder for a designer who doesn't code:
  - every page is a data document of ordered sections, rendered by `PageBody`
  - custom sections: elements on a snapping 12-column grid
  - the canvas is the real built page, in a sandboxed frame
  - saving and publishing go through GitHub from the browser, with no server
- **The D redesign (December 2026), "pick a slice":** a small creative world of six kinds of work, in the brand book's own peach:
  - Home opens on the peach, whose three slices lead to Work, About and Contact
  - six kinds of work: the five `DISCIPLINES`, brand identity first, then Photography. Each has a page, a filter and a row under "What I make", always in that order (`sortDisciplines()` for lists read from a project file)
  - the brand book's colours: black headings with a few words in italics, warm gradients, and the same peach on every project
  - covers shown whole, in their own shape; photographs grouped by country
  - a footer of one line

Patricia's editing guide is `docs/EDITING.md` (written for a non-developer; keep it in step with the builder and the admin).

## Commands

- `npm run dev` — Astro dev server
- `npm run build` — static build to `dist/`. Zod validates all content, and the build fails on schema violations, reserved or colliding slugs, or a missing image.
- `npm run preview` — serve `dist/` at `http://localhost:4321`
- `npm run check` — `astro check` (expect 0 errors, 0 warnings)
- `npm run test` / `npm run test:watch` — Vitest unit tests (`tests/unit/`, ~2,090 tests, most of them project-tint accents and the YAML writer against every real content file)
- `npm run budgets` — per-page gzipped JS / island / CSS / font-preload budgets on `dist/` (`scripts/check-budgets.mjs`). CI runs it between build and e2e. Raise a budget only with a reason, written next to the number.
  - Contact (14.9 of 15 KB CSS) and project pages (15.8 of 16 KB) are closest to the limit. `BlockRenderer` imports every block, so a project page's CSS is the union of all story blocks plus the shared Base CSS. Keep global CSS lean.
  - JS on load includes inline scripts (Astro inlines small ones, and its ~2 KB island bootstrap on island pages). Keep comments out of `is:inline` scripts: they ship as written.
- `npm run e2e` / `npx playwright test` — e2e suite (`tests/e2e/`, ~400 tests, `retries: 1`). Add `--browser=webkit` or `--browser=firefox` for the `builder*` specs after any canvas change: the frame behaves differently in each engine. **Run `npm run build` first:** the Playwright webServer serves whatever is in `dist/`, so a stale build silently tests old code.
- `node scripts/capture-screens.mjs <base-url> docs/reference/screens/v2` — full-page reference screenshots (11 pages × 1440/768/390).
- `node scripts/diff-dist.mjs <baseline-dist> [--rename old=new]` and `node scripts/diff-layout.mjs capture|compare <base-url> <dir>` — prove a refactor changed nothing: normalised HTML of two builds, then every element's box and computed styles at 3 widths. Use both. HTML can't see cascade order, and layout can't see a lost attribute.

## Architecture

- **Pages** (`src/pages/`). A route is a thin file: it calls `loadPage(id)` and hands the result to `PageBody`. What's on the page and in what order comes from `src/content/pages/<id>/index.yaml`.
  - **Sections** live in `components/sections/`. `lib/section-catalogue.ts` says what each one is called, where it can go and which fields it has; the page rules, the builder's panels and the specimens all read it.
    - **Core** sections are imported by `PageBody`, so their CSS is on every route, and they can go on any page: `page-header`, `grid`, `manifesto`, `deck`, `disciplines`, `photo-strip`, `about-teaser`, `cta-band`. Budgets hold that shared file to 3.5 KB.
    - **Bound** sections are imported by their own route and passed in (`bound={{ hero: Hero }}`), so they stay there: Home `hero`, `fortune`; About `profile`; Contact `contact`, `fortune`; Photography `gallery`; Work `work-header`, `work-list`, `work-logos`. This is why: Astro keys CSS per route module and walks dynamic importers (`core/build/graph.js`), so one renderer importing everything would put about 16.4 KB on every page, and neither lazy imports nor a virtual module per page can split `[page].astro`. **A new section is bound unless it must go anywhere.** When a second route imports it too, name that page in `alsoOn`, as `fortune` does.
    - Nothing wraps a section: `.sheet + .sheet` and `main > .sheet:last-child` need them to be siblings, so each spreads `...rest` onto its root, which also carries `data-section`, `data-section-type`, `data-surface` and `data-space-*`.
  - `lib/pages.ts`: `loadPage()` turns a document into what a route renders. Sections can't load their own data, because some depend on the page: the hero's reel skips what the deck and strip already show. It also works out the head: `preloadSerif` from the opener, `jsonLd` by page id, and `footerCta`, which is off with `contact` and with closing links that go to `/contact/`, so two invitations never sit back to back.
  - `lib/page-rules.ts`: one pure `checkPage()`, run live in the builder and in `loadPage()`, where a broken page fails the build (zod never sees the folder id). One opener, first, holding the h1; last is a next step (closing links, the about teaser, the fortune peach, or a custom section with a button); `once` sections stay single; `deck` not on Work and `about-teaser` not on About, whose view-transition names would collide.
  - `[page].astro`: pages an editor added. Their ids can't be `RESERVED_PAGE_IDS`, a redirect source or a `public/` folder (`content-files.spec`).
  - Home's sections, in order (their larger parts are in `components/home/`):
    1. `hero`: the typed tagline, and the peach with its three slices. `heroSlices()` names them from the menu; each leads to its section on this page (`disciplines`, `about-teaser`, `cta-band`), or to its own page when Home doesn't have that section. `WorkReel`, a drifting row of work the rest of the page doesn't show (`reelPicks`), is switched off (`reel: false`).
    2. `disciplines` (`DisciplineIndex`): a numbered row per kind of work, each with a sample of it
    3. `deck` (`StoryDeck`): the featured projects as tilted cards
    4. `photo-strip` (`PhotoStrip`): three postcards, and the five countries with the most photographs
    5. `about-teaser`
    6. `cta-band` with `photo: true`: the widest featured photograph behind it, so it is always `inverse`
    7. `fortune`: its list of fortunes is separate from Contact's

    `manifesto` is on no page now, but editors can still add it.
  - **Custom sections** (`grid`, `GridSection.astro`): elements on 12 columns, in `lib/grid-plan.ts`, which is pure and shared with the canvas. Rows are `minmax(token, auto)`, so words push a row taller and never clip. An image is absolutely placed in its cell, because it must never size an auto row. No overlaps. DOM order is reading order (row, then column), and `order` on a phone applies only to images and dividers, so reading and focus order can't part. A heading's level comes from its place, not its look. The CSS is `is:global`, because the canvas writes this markup with no Astro scope on it.
  - `projects/index.astro`, `graphic-design.astro`, `posters.astro`, `invitations.astro`, `uiux.astro`, `ai-visuals.astro` and `logo-design.astro` are thin wrappers around `components/work/WorkIndex.astro`, which passes the view to `loadPage('work', …)`. They share one document, so anything added to Work shows on every view. Every Work view shows `WorkGrid` (large cards), then `WorkTiles` for `compact` projects; `workView()` in `project-order.ts` makes the split and folds everything into large cards when tiles wouldn't read as a group. `logo-design` is an **alias page** with `rel=canonical` to graphic-design. It is deliberately not a redirect, because browsers cache 301s and a reverse redirect would loop. Graphic design lists its own projects before the ones it shares with another kind.
    - **A new kind of work** needs: its place in `DISCIPLINES`, a label, a copy key and field, and a reserved id in `content-schema.ts`; its words in `disciplines.yaml`; a wrapper here; the options, filter, slug pattern and "Kinds of work" fields in `config.yml`; and the Work line in `check-budgets.mjs`.
  - `projects/tools/[tool].astro`: a "Made with" page for each tool at least one published project uses (`toolCounts`), so a link never leads to an empty page. Project credits and About's Tools link to them; the Work page no longer has a filter for them. They reuse `WorkIndex` with a `tool` prop and describe themselves from their projects, so they need no copy. `/projects/tools/` itself redirects to Work.
  - `projects/[slug].astro`: one page per **published** project that isn't a small tile (`hasOwnPage`):
    - an `article.project` carrying the project theme
    - a reading-progress line
    - the hero: a peach band, credits, "In this story" and the cover
    - story blocks
    - the next-story band
  - `photography.astro`, `about.astro`, `contact.astro`, `404.astro`.
- **Data access:** `src/lib/content.ts` is the **only** place that reads the `projects`, `photos` and `pages` collections (a unit test enforces this), so hidden entries can't leak. Ordering and visibility rules (`hidden`, `featured`, `order`, next-project wrap) live in `src/lib/project-order.ts` and are reused by e2e specs.
- **Content model:** `src/lib/content-schema.ts` holds the zod schemas and constants (disciplines, tools, panels, reserved ids, regexes). It is imported by `src/content.config.ts`, Vitest and Playwright.
  - Collections: `projects`, `photos`, `pages` (one folder per entry: `<id>/index.yaml` plus its images), and singletons `site`, `disciplines`, `form`.
  - Folder name = id. `folderId()` throws on invalid or reserved ids (`graphic-design`, `uiux`, `logo-design`, …).
  - Project pages are built from `blocks`, a discriminated union: text, image, gallery, quote, logo, palette, guidelines, prototype, before-after. `components/blocks/BlockRenderer.astro` maps each type to a component. Markdown in blocks is rendered at build time with `marked` (`src/lib/markdown.ts`).
  - **Chapters** (`src/lib/chapters.ts`): every headed block is a numbered chapter (CSS counter) anchored on its block `<section>`. Its heading isn't the anchor because it is sticky. Ids are slugs, deduped against reserved page ids. 3+ chapters (`TOC_MIN_CHAPTERS`) get an "In this story" list.
  - **Project colour:** bands and numbers are the site's peach on every project, so the site reads as one brand. `projectTheme()` (`src/lib/project-theme.ts`) sets `--project-tint` (bands: always blush), `--project-ink` (numbers, progress line: always the accent text colour) and `--project-tint-deep`, the only one made from the project's `accent`. It goes behind logos (panel value `accent`).
    - `projectTint()` in `color.ts` rebuilds the accent in OKLCH, then walks toward a safe colour until every text pair passes. `project-tint.spec` proves it for 400+ accents.
    - Set the theme with `style={projectTheme(...)}` on the article, card or band. **Never** set it on `<body>` (it leaks into the next-story band) or in a `:root --color-*` token.
  - **Covers:** 2400×1800 is the shape no card crops.
    - Work cards and the next-story band are 4:3 (a `contain` cover in a narrow slot is 4:5). Home's cards follow the cover's own shape, from 3:4 to 3:2. So does the project hero, from 1:2 to 2.4:1 and never taller than the window, except that logos keep a 16:9 frame.
    - A poster is `panel: none` with `fit: contain`. An interface on a coloured panel shows too small, because the panel padding is tuned for logos.
    - `shownCover()` (`src/lib/cover.ts`): when `cover.original` is set, the peachless-coloured `cover.image` shows only in Home's "What I make" rows, and the logo's own colours everywhere else.
  - **Device frames:** `frame: none|phone|browser` on gallery and prototype blocks; the frame is drawn by `components/ui/DeviceFrame.astro`. A phone gallery is a scroll-snap rail below 48em (focusable only while it overflows).
- **Islands** (`src/components/islands/`):
  - Vue 3 **render-function components** (`defineComponent` + `h()` in plain `.ts`, **not** SFCs), each paired with a 4-line `.vue` wrapper so Astro's Vue renderer picks it up.
  - All four (PhotographyGallery, ContactForm, GuidelineViewer, BeforeAfterSlider) are `client:visible` and import their own CSS from `src/styles/components/`.
  - Data arrives as build-time props, with no runtime fetching.
  - PhotographyGallery opens on the page's numbers and a tile per country. A tile filters in place and writes `?place=<slug>` to the address, so Home can link to one country.
  - Home, Work and About hydrate **no** Vue. The home Tagline is a static Astro component animated with CSS.
- **The builder** (`src/builder/`, `src/pages/admin/builder/`). Not an island: a plain module script mounts a Vue app, because `client:only` needs inline bootstrap scripts, which the page's CSP refuses. Render functions, so no runtime compiler and no `unsafe-eval`. `docs/EDITING.md` is the editor's view of it.
  - **The canvas is the real built page**, because no server can render Astro on demand. `<iframe sandbox="allow-same-origin">`, never `allow-scripts`: with no scripts a built page shows its final state, and content is rendered as HTML next to the sign-in token. The frame stays passive, because WebKit won't deliver a parent's listeners to it: selection, handles and scrolling live in the parent, which writes to the frame and measures it. A parent spacer scrolls and a sticky stage holds the frame still, so `100svh` and sticky headings stay real at a true 1440/768/390, scaled to fit. Only the parent may scroll the page. Each browser's scroll anchoring would move it without the parent knowing, so it's off in the frame, and `layout()` itself keeps the block an editor is on in place when the size changes.
  - **The model is the truth, the frame a projection.** `canvas/reconcile.ts` runs after any change, and running it over an unedited page changes nothing, which `builder.spec` proves on every page and case study. New sections, and fields a built page left out, are cloned from `/admin/builder/specimens/` (one real instance of each, every optional filled). New pages load `/admin/builder/shell/`. Text formatting is shared with the site (`lib/formatters.ts`, `glueDashes`), so an edit looks as it will once built. `data-field` locates text; it never supplies a value, because `typeset` changes built text. A `toggle` field redraws nothing: what it shows or hides changes after publishing. Its `default` is the schema's, because a file may leave it out.
  - **A frame shows one page and is thrown away.** Each page loads into a new frame behind the one on show, one at a time, latest wins. A frame that navigates leaves a dead document behind for the timer and the pointer, which hangs `fonts.ready` and crashed WebKit. Set `sandbox` once, at creation. `builder-switching.spec` is the guard, so run it in every engine.
  - **Work is kept raw.** The store holds documents as their files do, never as zod parses them, or defaults would land in files. `persist/merge.ts` and `yaml.ts` patch by path, so untouched lines stay byte for byte and match Sveltia's writer. Nothing commits on its own, because each commit starts a build: work autosaves locally (localStorage, IndexedDB for images) until an editor saves.
  - **Saving** (`session.ts`, `persist/github.ts`): one `builder/draft` branch and a draft PR give a preview at `builder-draft.peachless.pages.dev`. Publish waits for the `Cloudflare Pages` **check run**, compares the draft's files with main, then squash-merges. If main moved, `recut()` merges every file in the draft, with the list from GitHub, and has all of it in hand before anything is thrown away. A failed `build-test` warns and takes a second press; a failed preview blocks.
  - **Case studies** edit through the same canvas: `blocks` become sections with ids that never reach the file. **Never match two versions of a story by position:** the live page, a draft and work kept on this computer can each hold its blocks in a different order. `pairBlocks()` (`persist/merge.ts`) goes by what's in them, and the canvas pairs the working copy with the blocks its page was built from, which it reads from `/admin/builder/site.json`. A block can leave a `<script>` beside it, so count only real blocks. Small tiles aren't listed, because they have no page to load; a hidden project has none either, so it opens empty. `gallery` is both a section and a block, so the page decides what a type means: look it up with `defOf(section)`. Only `text` and `quote` have a specimen (`ADDABLE_BLOCKS`): the canvas writes the others' missing headings and captions itself (`addWords`), and they can't be duplicated.
  - **Styles:** the builder's CSS is imported `?inline`. Imported the usual way, the stylesheet it shares with the site would split the site's chunk in two, and two files compress worse than one: every visitor would pay about 0.65 KB for a page they never open.
  - **Security:** `/admin/builder/` has its own CSP in `public/_headers`; `builder-security.spec` pins it and the sandbox. The token only ever goes to `api.github.com`. Content HTML is written into the frame, never the parent. `zod-config.ts` must stay the first import in `main.ts`, or zod's `new Function` probe trips the CSP.
- **Static components with scoped scripts:**
  - `blocks/PrototypeEmbed.astro`: a click-to-load Figma facade, inline or fullscreen `<dialog>`, plus "Open in Figma". `figmaEmbed()` (`lib/figma.ts`) turns prototype and design links into `embed.figma.com` addresses, prototypes with Figma's own UI hidden. Any other link gets no embed (Figma Make pages forbid framing), so its button opens Figma in a new tab.
  - `blocks/ImageBlock.astro`: the magnifier (`loupe`), for a mouse only. Its large image loads on the first hover.
  - `static/FortunePeach.astro`, on Home and Contact.
  - `chrome/Header.astro` (sticky, condenses via an IntersectionObserver sentinel) and `chrome/MobileMenu.astro` (`<dialog>`).
- **`src/lib/`:**
  - `tokens.ts`: reads `tokens.css?raw` for build-time colour maths, and for `theme-color`. `tokens-parse.ts` is shared with `tokens.spec`. Playwright can't import `tokens.ts`.
  - `color.ts`: contrast helpers, OKLab/OKLCH and `projectTint`. `project-theme.ts` wraps `projectTint` as CSS custom properties.
  - `chapters.ts`: story chapters and anchors.
  - `project-order.ts`: also `workView`, `hasOwnPage`, `hasPrototype`, `toolCounts` and `reelPicks`.
  - `pages.ts`: also the helpers for places, `placeOf`, `placeSlug`, `placeLinks` and `UNPLACED`.
  - `cover.ts`, `figma.ts`: `shownCover` and `figmaEmbed` (see above).
  - `dom.ts`: `trapFocus`, ref-counted `lockScroll` (`lockScroll('dark')` for dark overlays), reduced-motion helpers.
  - `reveal.ts`: one observer for `[data-reveal]`.
  - `media.ts`: `srcsetWidths`, the widths `Media.astro` offers (the steps below the source, plus the source's own width up to 2400).
  - `grid.ts`: `evenColumns`, column counts that never strand a tile on the last row (the brand-book thumbnails).
  - `typography.ts`: `glueDashes` and `glueDashesInHtml` (see Type).
  - `cursor-label.ts`: the pointer's "View" / "Open" label over `[data-cursor]` media.
  - `nav.ts`: `navCurrent`. Photography counts as part of Work, so it lights up Work in the menu.
  - `masonry.ts`: the photo-column dealing.
  - `structured-data.ts`: JSON-LD builders.
- **SEO:** `components/Seo.astro` emits the title, description, canonical, Open Graph tags and one JSON-LD `@graph` per page (WebSite + Person on home, Person on about, CreativeWork + breadcrumbs on projects). The project share image is `getImage` 1200×630 of a photographic cover.

## Design system rules (critical)

- **Tokens only:**
  - `src/styles/tokens.css` is the only file allowed colour literals, font names and raw z-index values. Everything else uses tokens: semantic `--color-*` first, raw palette only where no semantic token fits.
  - Surfaces switch via `[data-surface=paper|blush|inverse]`. `.sheet` (opt-in) floats a surface band as a rounded inset sheet from 48em: CtaBand, the next-story band, and any section an editor floats in the builder.
  - **Grain:** paper and inverse surfaces carry a fine grain (`--grain-*` tokens, inline SVG); inverse ones also glow peach at the edges (`--gradient-glow`, in the same `--grain`). There is none on linen or blush (accent text on blush has only 4% of contrast to spare), and it is off under `prefers-contrast: more`, forced colours and print. `tokens.spec` checks every pair on the strongest pixel. axe runs with `contrast: 'more'`, so it measures text, not texture.
  - `tests/unit/style-guard.spec.ts` fails CI on violations.
  - `tests/unit/tokens.spec.ts` checks the documented contrast pairs (e.g. terracotta `#8a523e` is the text-safe accent; clay `#e1a892` is decorative or a fill, never text on linen) and the clamp ratios.
  - The other `--gradient-*` tokens (mesh, peach, orb) are decoration too: text is checked against the solid colour underneath.
- **Breakpoints:** only `36em`, `48em` and `64em` (mirrored in `src/lib/breakpoints.ts`). Range syntax (`width < 64em`) is fine. Prefer container queries inside components.
- **Cascade:** `global.css` declares `@layer reset, base, primitives, ui`. Component and page `<style>` blocks are unlayered, so they win without specificity hacks. `!important` is allowed only in reset, base and primitives.
- **Type:**
  - Cormorant Garamond (display serif: the brand book's Minion at large sizes) and Inter (body/UI, look-alike of Neue Haas Grotesk).
  - Both are self-hosted through the Astro Fonts API `local()` provider from pinned `@fontsource-variable/*` packages, latin subset.
  - **Romanian letters** (ă ș ț and the cedilla forms; â î are latin) come from two ~3 KB subset families, `Inter RO` and `Cormorant Garamond RO`. Their files in `src/assets/fonts/` are cut from the packages' latin-ext files with `pyftsubset` (command in `astro.config.mjs`). They come first in `--font-body` / `--font-display` with a unicode-range, so a page fetches them only when it has those letters, and they are never preloaded. As variants of the main families they would be preloaded, because Astro's preload filter can't tell local subsets apart. `fonts.spec` checks this.
  - Cormorant's x-height is small, so the serif tokens run 1.12× the scale, and the serif is **never below `--text-h3`** (about 26px; `tokens.spec` checks). Weights: 500 from `--text-h2` up (`--weight-display`), 600 at `--text-h3` / `--text-title` (`--weight-display-sm`), italic 400 for the hero and quotes. Headings use old-style figures; counters use lining tabular ones. h4 and below, labels and UI text are Inter. `font-synthesis: none`.
  - **Italics in headings:** an `inline-markdown` heading takes `*stars*` (`renderInline()`), and `base.css` sets that `em` in italic 400 and the accent colour: terracotta, or clay on inverse.
  - The "peachless." wordmark is `ui/Wordmark.astro`: Crimson Pro 600 outlined with HarfBuzz (the brand book's Minion stand-in), so it never follows the display face. Another CMS site name falls back to live text.
  - Labels (`.eyebrow`) are sentence case and quiet; the style guard forbids `text-transform: uppercase`. Numbers mark real sequences only (chapters, "In this story", Home's kinds of work, About's steps); arrows only point somewhere (back, forward links, external, top).
  - **Line breaks:**
    - headings balance (reset); centred paragraphs set `text-wrap: balance` themselves. Nothing is truncated with "…" except a browser frame's title bar.
    - a spaced dash (" — ", " – ") never starts a line: the `typeset` integration in `astro.config.mjs` glues it to the word before (`lib/typography.ts`) in every built page's body text, never in the head, attributes or scripts. The dev server shows plain spaces.
    - a grid column holding a display title is `minmax(min-content, …)`, so a long word never splits; long next-story titles scale with their column (`cqi`).
  - `Base.astro` preloads Inter normal plus one Cormorant face (`preloadSerif`).
- **Motion** (`src/styles/motion.css`):
  - Base styles are the **final state**. Animation and transition live only inside `@media (prefers-reduced-motion: no-preference)`. There is no global kill switch; e2e checks that nothing runs under reduced motion.
  - **Two systems:**
    - `data-reveal` is the one-shot entrance (`reveal.ts`); it works everywhere and is the only effect allowed to fade text.
    - `data-scroll="unveil | parallax | drift | lit"` is scrubbed by the visitor's scroll and is decoration only. It lives inside `@supports (animation-timeline: view())`; Chrome/Edge and Safari 26+ have it, Firefox gets the still version.
    - An element with both is a progressive replacement: with scroll timelines, its reveal is off.
    - The style guard allows only those four values.
    - `structure.spec` checks that every effect comes to rest by the bottom of each page.
  - **Property ownership:** scroll keyframes animate `transform`, `clip-path` and `color`; hovers, transitions and reveals own `translate`, `scale`, `rotate` and `opacity`. `unveil` and `parallax` move the frame's first child, so the frame (often what tests click) holds still.
  - **Gotchas:**
    - Always set `view-timeline-inset`, since `auto` picks up `scroll-padding-top`.
    - Write `animation-timeline` and `animation-range` after the `animation` shorthand.
    - Never put `overflow: hidden` or `auto` between an effect (or a sticky element) and the root; use `clip`.
  - **Neither system goes on the hero or the LCP element.** (The project hero's cover and the About portrait are LCPs.) The home hero's own first-visit entrance (eyebrow, lede, actions, then each slice's card peeking out once; never the h1) shares the tagline's session flag.
  - **One vocabulary** (header of `motion.css`): enter with `--ease-out` (base/slow), exit with `--ease-in` (fast), state changes with `--ease-standard` (fast), travel with `--ease-in-out`. No raw durations.
  - **Overlays** fade with CSS only: `dialog` (and the lightbox's `[hidden]`) transition `opacity` plus `display`/`overlay` with `allow-discrete` and an `@starting-style`, so `open`/`hidden`, the `close` event and focus return stay synchronous (tests rely on it). Keep an overlay's content rendered while it closes. Dialogs are `position: fixed` with `--z-modal` in the reset, so a closing one stays put where `overlay` isn't supported. The mobile menu is a curtain (`clip-path`). A dark overlay locks scroll with `lockScroll('dark')`: no overlay can paint over the reserved scrollbar gutter (classic scrollbars), where the root's background shows, so `base.css` darkens the root while it's open.
  - **Media own their motion:** `.media` (and `.pg-masonry__img`) carries the zoom and fade transitions; components only set `scale`, on `:hover` and keyboard focus alike. Lazy images fade in via the inline `img-fade` script in `Base.astro`'s `<head>` (it must stay inline there: `load` doesn't bubble and fires early). Eager/LCP images never fade.
  - **Cropped screenshots keep their top:** a prototype still, and a cover too tall for the project hero, have `object-position: top` (they're screenshots; the page's own header stays in view). Cards, photos and logo artwork crop from the centre.
  - **Icons lean** the way they point: `Icon.astro` sets `--nudge` / `--turn` per icon; one `ui.css` rule applies them on hover and focus.
  - **Cursor label:** `data-cursor="View"` (or Open, Next, Compare) on work media opts in (`lib/cursor-label.ts`, CSS in `styles/components/cursor-label.css`). Mouse, motion and no forced colours only; `pointer-events: none`, `aria-hidden`, `--z-overlay`.
  - **Page transitions** are native cross-document View Transitions (`@view-transition`): a fade-through for the page. Names must be unique per page:
    - `work-<id>` (card media ↔ hero, via `--vt`)
    - `work-title-<id>` (`.work-title` with `--vt-title`)
    - `chip-<key>` and `filter-indicator` (the sliding pill)
    - `about-portrait` (on About only, so nothing morphs into it now)
    - `site-header`

    The reel only names projects that are not also in the deck. **No `<ClientRouter>`**: it breaks module scripts, focus traps and the gallery's history handling.
  - **Scoped styles:** a component receiving `class` from a parent must spread `...rest` onto its root (see `LitStatement`, `DeviceFrame`, `ArrowLink`), or the parent's scoped styles won't reach it.
- **Header:** the sticky header keeps a constant footprint when it condenses (`margin-block-end` makes up the height difference). Without that, scroll anchoring and the sentinel fight, and the header flickers every frame near the top of the page.
- **Accessibility:**
  - One visible h1 per page, sequential heading levels.
  - Every `<main>` ends with a `[data-next-step]` element (a next project, CTA band, links or the fortune peach). The footer CTA ("Let's create together.") is the safety net. It is off on Contact, and on pages whose closing links already go there (Home, Photography).
  - Modal UI uses native `<dialog>` plus `trapFocus` and `lockScroll`.
  - axe (WCAG 2.2 AA) runs at 1280 and 390px on every route in `allRoutes()` (`tests/e2e/content.ts`), plus the open overlays.
  - axe can't judge words on a picture. Give such words a backing of their own, and test the pixels: `home.spec` captures each count on "What I make" with and without its words, over every sample, with a mouse and on a tablet.
- **Links:** internal hrefs use the trailing-slash form (`/projects/`). Cloudflare answers the bare form with a redirect.
- **Visual reference:** `docs/reference/screens/v2/` was last captured in December 2026, after the D redesign. Recapture and compare after visual changes; the captures use reduced motion, so they show final states, and tablet and phone are captured as touch screens. Photography is a JPEG: with every photograph on it, a PNG would be about 15 MB a width. Review motion itself on the Cloudflare preview. `v1-parity/` is the retired v1 contract, kept for history.

## Content & CMS

- **Who owns what:** the builder owns `src/content/pages/`; the CMS has no entry for it (a unit test checks), so a file never has two owners. The CMS owns projects, photos, `site` and `disciplines`. They share two things: the builder edits a project's `blocks` and `site.nav`. That is safe because both patch by key and the builder compares base OIDs before merging.
- **Sveltia CMS** at `/admin` (`public/admin/config.yml`, GitHub backend).
  - The script in `public/admin/index.html` is **version-pinned with an SRI hash** that matches the exact devDependency `@sveltia/cms`.
  - To bump: update the package, `index.html` and the `$schema` URL in `config.yml` together. `tests/unit/cms-config.spec.ts` prints the correct `integrity` value when it doesn't match. Never loosen the pin. (SRI covers the main bundle only, not lazy-loaded chunks.)
- **CMS ↔ schema parity:** `cms-config.spec.ts` checks that `config.yml` matches the zod schemas: field names, required-ness, limits, options, list min/max, block types and patterns. It also validates the config with ajv against Sveltia's own JSON schema. **Change a schema and the CMS field together.** Field labels and hints are written for Patricia; keep them in plain language.
- **Editor workflow:**
  - `publish_mode: preview` with `direct_publish: true`. A save opens a draft PR with a Cloudflare preview ("View preview" → "Publish"); "Save and publish" and drag-to-reorder go straight to `main`.
  - Reorder writes `order`. Images are stored next to their entry (`path: '{{slug}}/index'`, `media_folder: ''`).
  - A project's address (`slug`) can only be set at creation.
  - Photo uploads are converted to WebP ≤3840px.
- **Sign-in:** "Sign In with GitHub" goes through the `sveltia-cms-auth` Cloudflare Worker at `https://auth.peachless.design` (`backend.base_url`, which a unit test requires; without it the popup shows Netlify's "Not Found").
  - It was deployed with wrangler from sveltia/sveltia-cms-auth @ `95733a9811`, after the source was reviewed.
  - Var `ALLOWED_DOMAINS=peachless.design`. Secrets `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` (GitHub OAuth app "peachless. admin") are set in the Cloudflare dashboard.
  - Access, secret rotation and redeploy steps are in `docs/EDITING.md`.
- **Contact form:** the Web3Forms endpoint and `access_key` (public by design) live in `src/content/site/form.yaml`, read-only in the CMS ("Contact form — developer"). The `form` schema fails the build if a Web3Forms endpoint has no `access_key`.
- **Résumé:** `site.resume` is a CMS `file` field with its own `media_folder: /public/files`, so it stays out of Astro's image pipeline; `/files/*` is `noindex`. Its `pattern` must only test the extension: Sveltia checks the uploaded file's original name, so a pattern on the stored path would pass CI and refuse every upload. The repository is public, so a committed PDF stays in history.
- **Hidden vs. featured:** `hidden: true` removes a project or photo from every list, the sitemap and next-links, and gives it no page. `featured` puts it on the home page: every featured project that has a page becomes a card (with none, the first three), and the first three featured photos **with a `country`** become postcards (with none, the section is left out).
- **Countries:** `country` on a photo is free text, so two spellings make two groups on Photography. Photos without one are grouped last, as "Nature & moments".
- **Names of kinds:** Home, the filters and a kind's own page read `disciplines.yaml`; project cards and pages use `DISCIPLINE_LABELS`. Renaming a kind in the CMS changes only the first three, and the Photography chip is fixed in `FilterChips.astro`.
- **Migration:** `scripts/migrate-v2.mjs` (with `migrate-v2.data.mjs` and `migrate-v2-assets/`) built the v2 content from the v1 content. It is a dry run by default (`--write`, `--prune`). It is history after launch; don't run it against v2 content.

## Deployment

- **Cloudflare Pages**, git-integrated, project `peachless`. Push to `main` → CF builds (`npm run build`, Node from `.node-version`) and deploys to peachless.design. Every PR gets a preview at `https://<branch>.peachless.pages.dev` plus a `Cloudflare Pages` **check run**, not a commit status (`/commits/:sha/status` is empty). The run appears when the build finishes, so no run means still building.
- **Build cache:** on in the Cloudflare dashboard (Settings → Build → Build cache, beta), not in this repo. It keeps `node_modules/.astro`, so a build reuses its optimised images: about 1.5 minutes instead of 6–9. That folder also holds Astro's content store, which only clears when `src/content.config.ts` itself changes, so an unchanged entry keeps the old schema's data (a new `.default([])` would be `undefined`). The `// content-schema:` hash in that file ties the two together: `content-files.spec` prints the new value after a schema change. Cloudflare purges it 7 days after its last read, so the first build after a quiet week runs at full length. If a deploy ever looks stale, use Clear Cache there first.
- **GitHub Actions (`ci.yml`) is the test gate only:** check → unit → build → budgets → e2e. It does not deploy. `concurrency` cancels superseded runs, because CMS saves push many small commits. The runner is pinned to `ubuntu-24.04`, because Playwright 1.60 has no Chromium build for 26.04.
- **Redirects:** `redirects.config.mjs` is the single source. It feeds the `astro.config.mjs` `redirects` (portable meta-refresh fallback), and `public/_redirects` mirrors it in both slash forms (CF-native 301s). `tests/unit/redirects.spec.ts` keeps them in sync and forbids redirecting `/projects/graphic-design`, `/projects/uiux` or `/projects/logo-design`. Four logos that became tiles (`blend`, `fish-seafood`, `intouch`, `the-world`) redirect to Graphic design. Before one gets a page again, take its redirect out of both files, or the redirect wins. Only `sitemap.spec` (e2e) catches that, and CI doesn't stop a deploy.
- `public/_headers` — immutable caching for `/_astro/*` plus security headers.
- The www → apex 301 is a Cloudflare **zone Redirect Rule** (dashboard), not in this repo.
- `docs/CUTOVER.md` — the (executed) June 2026 migration runbook; still useful for DNS facts.

## Testing gotchas

- **The builder:** `builder.spec` drives it in demo mode. `builder-publish.spec` runs against `fake-github.ts`, a stateful GitHub in memory, seeded with the site's real files, so a save is checked line by line. Read the frame through `evaluateHandle`: `frameLocator` can't reach a sandboxed frame. Drive drags with `page.mouse` on overlay handles. Only the live sign-in can't be tested here: see the admin section of `docs/EDITING.md`.
- **An emptied collection keeps its entries:** Astro's glob loader returns early when it finds no files, before it clears old ones, so deleting a collection's last file leaves it in `node_modules/.astro/data-store.json`. Delete that file. `pages` can't be empty in practice.

- **Never POST to the real Web3Forms endpoint:** each submission emails the owner. `tests/e2e/fixtures.ts` aborts `api.web3forms.com` for every spec, and specs that exercise the form add their own `page.route` stub. Every spec must import `test` from `./fixtures`; a unit test enforces this.
- **Expectations come from content:** e2e specs read counts, order, slugs and labels from the content files via `tests/e2e/content.ts` (reusing `project-order.ts`), so routine CMS edits don't turn CI red. Don't hardcode content in specs. `storyProjects()` and `tileOnlyProjects()` split projects by whether they have a page, `embeddablePrototype()` and `linkedPrototype()` find each kind of prototype, and `plain()` drops the stars from a heading.
- **Reduced motion** is set with `test.use({ contextOptions: { reducedMotion: 'reduce' } })`. A bare `test.use({ reducedMotion })` is **silently ignored**. `a11y.spec` also sets `contrast: 'more'` (no grain).
- **Vitest and CSS:** Vitest blanks CSS imports, so `vitest.config.ts` lets `tokens.css` through (`css.include`) for the `?raw` import in `src/lib/tokens.ts`.
- **Islands:** specs that drive an island should first `await waitForIsland(page, selector)` (`tests/e2e/utils.ts`), because `client:visible` islands ignore input until hydrated.
- **Figma:** prototype specs stub both `www.figma.com` and `embed.figma.com`. Never wait on `networkidle` with a live Figma embed, because its telemetry never goes idle.
- **Fit:** `fit.spec` checks the places where layouts once broke (a lone card's ratio, the footer, overlays on short or narrow windows, clipped summaries, rows that strand one item, glued dashes), each at the width that broke it, with cases read from content. Run it after any layout change.
- **Reference captures** decode every image before the full-page shot: otherwise a lazy `decoding="async"` image can come out as a blank tile. A full-page shot also switches Playwright's touch emulation off, so the script makes tablets and phones touch screens with a browser setting (`--blink-settings`).
- **Cursor label:** drive it with `page.mouse` at the media's centre. A locator `hover()` aims at the card's stretched link, and on touch emulation the label is never built (`motion.spec`).
- **Windows:** Git Bash rewrites `/path` arguments, so prefix commands with `MSYS_NO_PATHCONV=1` when passing site paths. Kill a stray `astro preview` with `taskkill //PID <pid> //T //F`.

## Hard rules

- Never modify `D:\Projects\peachless\sqs-design` (frozen old repo).
- Pushing `main` deploys to production. Keep non-trivial work on a branch + PR (the CF preview and CI gate it).
- IIFE/loader/registry machinery, `window.init*` globals, and runtime JSON fetching from the old architecture are retired. Do not reintroduce them.
