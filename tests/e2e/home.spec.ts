import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { disciplines, plain, publishedPhotos, publishedProjects, sectionOf, sectionsOf, storyProjects } from './content';
import { featured, hasPrototype, reelPicks } from '../../src/lib/project-order';
import { DISCIPLINE_COPY_KEYS, DISCIPLINES } from '../../src/lib/content-schema';
import { contrastRatio } from '../../src/lib/color';

// An editor can reorder Home or take a section off it, so each check reads the
// page's own file, and a section that isn't there isn't tested.
const hero = sectionOf('home', 'hero')!;
const manifesto = sectionOf('home', 'manifesto');
const deck = sectionOf('home', 'deck');
const crafts = sectionOf('home', 'disciplines');
const strip = sectionOf('home', 'photo-strip');
const teaser = sectionOf('home', 'about-teaser');

test.describe('home page', () => {
  test('opens with the typed headline, introduction and both calls to action', async ({ page }) => {
    await page.goto('/');
    const h1 = page.locator('h1');
    await expect(h1).toHaveCount(1);
    await expect(h1).toContainText(hero.line1);
    await expect(h1).toContainText(hero.line2);
    await expect(page.locator('.home-hero').getByRole('link', { name: hero.primary.label })).toHaveAttribute('href', hero.primary.link);
    if (hero.secondary) {
      await expect(page.locator('.home-hero').getByRole('link', { name: hero.secondary.label })).toHaveAttribute('href', hero.secondary.link);
    }
  });

  test('the typed headline is fully rendered on the server', async ({ page }) => {
    await page.goto('/');
    const visual = await page.locator('.tagline__visual').innerText();
    expect(visual.replace(/\s+/g, ' ').trim()).toBe(`${hero.line1} ${hero.line2}`);
  });

  test('tells the story in the order its page gives', async ({ page }) => {
    await page.goto('/');
    const order = await page.locator('main section[aria-labelledby]').evaluateAll((sections) => sections.map((s) => s.getAttribute('aria-labelledby')));
    const expected = sectionsOf('home')
      .filter((s) => s.type !== 'hero')
      .map((s) => `${s.id}-title`);
    expect(order).toEqual(expected);
    await expect(page.locator('main [data-next-step]')).toHaveCount(1);
  });

  test('states what it believes', async ({ page }) => {
    test.skip(!manifesto, 'no statement on the page');
    await page.goto('/');
    await expect(page.locator(`#${manifesto!.id}-title`)).toHaveText(plain(manifesto!.heading));
  });

  test('lists the kinds of work', async ({ page }) => {
    test.skip(!crafts, 'not on the page');
    await page.goto('/');
    // Every kind with work in it links to its Work page, in the site's order; a
    // kind with none yet is listed without a link. Photography comes last.
    const copy = disciplines();
    const live = DISCIPLINES.filter((d) => publishedProjects().some((p) => p.data.disciplines.includes(d)));
    const links = page.locator('.disciplines .card__link');
    await expect(links).toHaveCount(live.length + 1);
    for (const [i, d] of live.entries()) {
      await expect(links.nth(i)).toHaveAttribute('href', `/projects/${d}/`);
      await expect(links.nth(i)).toHaveText(copy[DISCIPLINE_COPY_KEYS[d]].title);
    }
    await expect(links.nth(live.length)).toHaveAttribute('href', '/photography/');
    await expect(page.locator('.discipline--soon')).toHaveCount(DISCIPLINES.length - live.length);
  });

  test('shows the selected stories', async ({ page }) => {
    test.skip(!deck, 'not on the page');
    await page.goto('/');
    const expected = featured(storyProjects());
    const cards = page.locator('.selected-work').getByTestId('work-card');
    await expect(cards).toHaveCount(expected.length);
    for (const [i, p] of expected.entries()) {
      await expect(cards.nth(i).locator('a.card__link')).toHaveAttribute('href', `/projects/${p.id}/`);
      await expect(cards.nth(i).locator('.deck-card__meta').getByText('Live prototype'), p.id).toHaveCount(hasPrototype(p) ? 1 : 0);
    }
  });

  test('shows postcards with where each was taken, the countries, and says hello', async ({ page }) => {
    await page.goto('/');
    if (strip) {
      const postcards = publishedPhotos().filter((p) => p.data.featured && p.data.country).slice(0, 3);
      const links = page.locator('.postcard__link');
      await expect(links).toHaveCount(postcards.length);
      for (const [i, p] of postcards.entries()) {
        await expect(links.nth(i)).toHaveAttribute('href', '/photography/');
        await expect(links.nth(i).locator('.postcard__place')).toContainText(p.data.country!);
      }
      const countries = new Set(publishedPhotos().map((p) => p.data.country).filter(Boolean));
      const places = page.locator('.photo-band__place');
      await expect(places).toHaveCount(Math.min(5, countries.size));
      await expect(places.first()).toHaveAttribute('href', /^\/photography\/\?place=[a-z-]+$/);
    }
    if (teaser) await expect(page.locator(`#${teaser.id}-title`)).toHaveText(plain(teaser.heading));
  });

  test('the hero reel previews work the page doesn’t show yet, out of the way of assistive tech', async ({ page }) => {
    await page.goto('/');
    const projects = storyProjects();
    const photos = publishedPhotos();
    const picks = reelPicks(projects, deck ? featured(projects) : [], photos, strip ? featured(photos, 5).slice(0, 5) : []);
    test.skip(picks.length < 3 || hero.reel === false, 'no reel');
    const reel = page.locator('.reel');
    await expect(reel).toHaveAttribute('aria-hidden', 'true');
    const links = reel.locator('a');
    await expect(links).toHaveCount(picks.length);
    for (const [i, pick] of picks.entries()) {
      await expect(links.nth(i)).toHaveAttribute('tabindex', '-1');
      await expect(links.nth(i)).toHaveAttribute('href', pick.kind === 'project' ? `/projects/${pick.entry.id}/` : '/photography/');
    }
  });

  for (const width of [320, 1280]) {
    test(`nothing scrolls sideways at ${width}px while the reel drifts`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      await page.mouse.wheel(0, 700);
      await page.waitForTimeout(300);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  test('a focused story in the deck comes to the front', async ({ page }) => {
    test.skip(!deck, 'not on the page');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    const cards = page.locator('.selected-work').getByTestId('work-card');
    const count = await cards.count();
    // Scroll to where the whole deck is stacked, then focus each story in turn.
    await page.locator('.selected-work .deck__item').last().scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 400);
    for (let i = 0; i < count; i++) {
      const link = cards.nth(i).locator('a.card__link');
      await link.focus();
      const onTop = await link.evaluate((a) => {
        const box = a.getBoundingClientRect();
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return !!hit && hit.closest('[data-testid="work-card"]') === a.closest('[data-testid="work-card"]');
      });
      expect(onTop, `story ${i + 1} is visible when focused`).toBe(true);
    }
  });

  test.describe('the count on each kind of work', () => {
    // A row's sample of work lies behind its right half: on a touch screen from
    // 48em, and with a mouse while the row is pointed at. The count sits on it.
    // axe can't judge words on a picture, so this takes two captures of the count,
    // with its words and without, and checks the pixels right under the letters.
    test.use({ contextOptions: { reducedMotion: 'reduce' } });

    const rows = (page: Page) => page.locator('.discipline:has(.discipline__peek)');
    const centre = (row: Locator) => row.evaluate((el) => el.scrollIntoView({ block: 'center' }));

    const open = async (page: Page) => {
      await page.goto('/');
      await page.locator('.discipline__peek img').evaluateAll(async (images: HTMLImageElement[]) => {
        for (const image of images) image.loading = 'eager';
        await Promise.all(images.map((image) => image.decode().catch(() => {})));
      });
      expect(await rows(page).count()).toBeGreaterThan(0);
    };

    const expectReadable = async (page: Page, words: Locator) => {
      const text = await words.evaluate((el) =>
        `#${getComputedStyle(el).color.match(/\d+/g)!.slice(0, 3).map((c) => Number(c).toString(16).padStart(2, '0')).join('')}`
      );
      const clip = (await words.boundingBox())!;
      const shown = await page.screenshot({ clip });
      await words.evaluate((el) => el.style.setProperty('color', 'transparent', 'important'));
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const bare = await page.screenshot({ clip });
      await words.evaluate((el) => el.style.removeProperty('color'));
      const under = await page.evaluate(async (captures) => {
        const [a, b] = await Promise.all(
          captures.map(async (base64) => {
            const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
            const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
            const canvas = document.createElement('canvas');
            [canvas.width, canvas.height] = [image.width, image.height];
            const context = canvas.getContext('2d')!;
            context.drawImage(image, 0, 0);
            return context.getImageData(0, 0, image.width, image.height).data;
          })
        );
        const hex = (i: number) => `#${[b[i], b[i + 1], b[i + 2]].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
        const letters: string[] = [];
        for (let i = 0; i < a.length; i += 4) {
          if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 30) letters.push(hex(i));
        }
        return letters;
      }, [shown.toString('base64'), bare.toString('base64')]);
      expect(under.length, 'the words were hidden for the second capture').toBeGreaterThan(50);
      // Read at the 5th percentile, so a stray pixel at a letter's edge can't decide it.
      const ratios = under.map((pixel) => contrastRatio(text, pixel)).sort((x, y) => x - y);
      const worst = ratios[Math.floor(ratios.length * 0.05)];
      expect(worst, `“${await words.innerText()}” on its sample`).toBeGreaterThanOrEqual(4.5);
    };

    test('stays readable while a mouse points at its row', async ({ page }) => {
      test.skip(!crafts, 'not on the page');
      await open(page);
      for (const row of await rows(page).all()) {
        await centre(row);
        await row.hover({ position: { x: 30, y: 30 } });
        await expectReadable(page, row.locator('.discipline__count'));
      }
    });

    test.describe('on a tablet', () => {
      test.use({ hasTouch: true, viewport: { width: 1024, height: 768 } });

      test('stays readable, with every sample showing', async ({ page }) => {
        test.skip(!crafts, 'not on the page');
        await open(page);
        test.skip(!(await page.evaluate(() => matchMedia('(hover: none)').matches)), 'this browser can’t act as a touch screen');
        for (const row of await rows(page).all()) {
          await centre(row);
          await expectReadable(page, row.locator('.discipline__count'));
        }
      });
    });
  });
});
