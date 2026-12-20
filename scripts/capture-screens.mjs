// Full-page reference screenshots of every page type at three widths.
//
//   node scripts/capture-screens.mjs <base-url> <out-dir>
//   node scripts/capture-screens.mjs http://localhost:4321 docs/reference/screens/v2
//
// docs/reference/screens/v2/ is the site's signed-off look; recapture and compare
// after visual changes. v1-parity/ holds the retired v1 contract.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const base = process.argv[2]?.replace(/\/$/, '');
const outDir = process.argv[3];
if (!base || !outDir) {
  console.error('usage: node scripts/capture-screens.mjs <base-url> <out-dir>');
  process.exit(1);
}

const pages = [
  ['home', '/'],
  ['work', '/projects/'],
  ['work-graphic-design', '/projects/graphic-design/'],
  ['work-uiux', '/projects/uiux/'],
  ['work-tool-figma', '/projects/tools/figma/'],
  ['project-peachless', '/projects/peachless/'], // logo, palette and brand-book blocks
  ['project-ton', '/projects/ton/'], // prototype block
  ['photography', '/photography/', 'jpg'], // every photograph: about 15 MB a width as a PNG
  ['about', '/about/'],
  ['contact', '/contact/'],
  ['404', '/this-page-does-not-exist/'],
];
const widths = [1440, 768, 390];
// Tablets and phones have no mouse, and without one Home's rows show their samples
// of work. This is set on the browser, because a full-page capture switches
// Playwright's own touch emulation (hasTouch, isMobile) off.
const touch = '--blink-settings=primaryPointerType=2,availablePointerTypes=2,primaryHoverType=1,availableHoverTypes=1';

for (const width of widths) {
  const browser = await chromium.launch({ args: width < 1024 ? [touch] : [] });
  // Reduced motion: base styles are the final state, so every reveal is
  // already in place and the tagline is fully typed.
  const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  for (const [name, path, type = 'png'] of pages) {
    await page.goto(base + path, { waitUntil: 'load' });
    // Headless Chromium hides scrollbars but would still reserve the stable
    // gutter, leaving a blank strip down the right edge of every capture.
    await page.addStyleTag({ content: 'html { scrollbar-gutter: auto; }' });
    // Scroll through the page so lazy images load.
    await page.evaluate(async () => {
      for (let y = 0; y <= document.body.scrollHeight; y += 600) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
      window.scrollTo(0, 0);
    });
    // Some lazy images never come into view on their own (the home reel's
    // tiles past its clipped edge), so load every image now, and never wait
    // longer than 15s for them. Then decode them all: a full-page capture
    // can catch a decoding="async" image before it paints, leaving its tile blank.
    await page.evaluate(() => {
      for (const img of document.images) {
        img.loading = 'eager';
        img.decoding = 'sync';
      }
      const loaded = Promise.all([
        document.fonts.ready,
        ...Array.from(document.images)
          .filter((img) => !img.complete)
          .map((img) => new Promise((resolve) => {
            img.addEventListener('load', resolve, { once: true });
            img.addEventListener('error', resolve, { once: true });
          })),
      ]).then(() => Promise.all(Array.from(document.images).map((img) => img.decode().catch(() => {}))));
      return Promise.race([loaded, new Promise((resolve) => setTimeout(resolve, 15_000))]);
    });
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(400); // header condense + island hydration settle
    mkdirSync(`${outDir}/${width}`, { recursive: true });
    await page.screenshot({ path: `${outDir}/${width}/${name}.${type}`, fullPage: true, ...(type === 'jpg' && { quality: 80 }) });
  }
  await browser.close();
}
console.log('captured', pages.length * widths.length, 'screenshots into', outDir);
