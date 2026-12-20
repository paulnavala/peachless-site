import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { waitForIsland } from './utils';
import { publishedPhotos, sectionOf } from './content';

const photos = publishedPhotos();
const second = new RegExp(photos[1].id);

test.describe('/photography', () => {
  test('renders the masonry gallery', async ({ page }) => {
    await page.goto('/photography');
    await expect(page.locator('#portfolio-photo .pg-masonry__item').first()).toBeVisible();
    const count = await page.locator('#portfolio-photo .pg-masonry__item').count();
    expect(count).toBeGreaterThanOrEqual(4);
  });

  test('opens the lightbox with a before/after slider and closes on Escape', async ({ page }) => {
    await page.goto('/photography');
    await waitForIsland(page, '.pg-masonry');
    await page.locator('.pg-masonry__item').first().click();
    await expect(page.locator('.pg-modal')).toBeVisible();
    await expect(page.locator('.pg-modal .image-compare')).toBeVisible(); // first photo has a before image
    await page.keyboard.press('Escape');
    await expect(page.locator('.pg-modal')).toBeHidden();
    // Focus returns to the tile that opened it (Safari doesn't focus buttons on click).
    await expect(page.locator('.pg-masonry__media').first()).toBeFocused();
  });

  test('Escape right after an arrow key does not reopen the lightbox', async ({ page }) => {
    await page.goto('/photography');
    await waitForIsland(page, '.pg-masonry');
    await page.locator('.pg-masonry__item').first().click();
    await expect(page.locator('.pg-modal__close')).toBeFocused();
    // Hold the next photo's images so its preload is still in flight when Escape lands
    await page.route('**/_astro/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue().catch(() => {});
    });
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Escape');
    await expect(page.locator('.pg-modal')).toBeHidden();
    await page.waitForTimeout(700); // past the 400ms preload timeout
    await expect(page.locator('.pg-modal')).toBeHidden();
    await expect(page.locator('body')).not.toHaveClass(/pg-modal-open/);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('arrow navigation swaps photos without a square placeholder box', async ({ page }) => {
    await page.goto('/photography');
    await waitForIsland(page, '.pg-masonry');
    await page.locator('.pg-masonry__item').first().click();
    await expect(page.locator('.pg-modal__close')).toBeFocused();
    // Record every aspect ratio the lightbox box takes on (none of the photos is square)
    await page.locator('.pg-modal__view').evaluate((el) => {
      const seen: string[] = [];
      (window as any).__ratios = seen;
      new MutationObserver(() => seen.push(el.style.getPropertyValue('--m-ratio').trim())).observe(el, {
        attributes: true,
        attributeFilter: ['style'],
      });
    });
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.pg-modal .image-compare img').first()).toHaveAttribute('src', second);
    expect(await page.evaluate(() => (window as any).__ratios)).not.toContain('1');
  });

  test('a photo slower than the preload timeout still gets its real aspect ratio', async ({ page }) => {
    await page.goto('/photography');
    await waitForIsland(page, '.pg-masonry');
    await page.locator('.pg-masonry__item').first().click();
    await expect(page.locator('.pg-modal__close')).toBeFocused();
    // Hold the next photo's images past the 400ms preload timeout
    await page.route('**/_astro/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue().catch(() => {});
    });
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.pg-modal .image-compare img').first()).toHaveAttribute('src', second);
    await expect
      .poll(() => page.locator('.pg-modal__view').evaluate((el) => el.style.getPropertyValue('--m-ratio').trim()))
      .not.toBe('1');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('before/after handle keeps its position when the viewport resizes', async ({ page }) => {
    await page.goto('/photography');
    await waitForIsland(page, '.pg-masonry');
    await page.locator('.pg-masonry__item').first().click();
    const slider = page.locator('.pg-modal .image-compare');
    await expect(slider).toBeVisible();
    await slider.focus();
    await page.keyboard.press('End');
    await expect(slider).toHaveAttribute('aria-valuenow', '100');
    await page.setViewportSize({ width: 1000, height: 640 });
    await page.waitForTimeout(500); // let the ResizeObserver run
    await expect(slider).toHaveAttribute('aria-valuenow', '100');
  });

  test('right-clicking a photo does not open the lightbox', async ({ page }) => {
    await page.goto('/photography');
    await waitForIsland(page, '.pg-masonry');
    await page.locator('.pg-masonry__item').first().click({ button: 'right' });
    await page.waitForTimeout(600); // past the 400ms preload window
    await expect(page.locator('.pg-modal')).toBeHidden();
  });

  test.describe('by country', () => {
    // Most photographs first, like the tiles. The ones with no country share the last tile.
    const taken = (country?: string) => photos.filter((p) => p.data.country === country);
    const countries = [...new Set(photos.flatMap((p) => p.data.country ?? []))].sort(
      (a, b) => taken(b).length - taken(a).length || a.localeCompare(b)
    );
    const groups = [...countries.map(taken), taken()].filter((group) => group.length);
    test.skip(groups.length < 2, 'nothing to choose between');

    const open = async (page: Page, address: string) => {
      await page.goto(address);
      await waitForIsland(page, '.pg-masonry');
    };
    const tidy = (title: string) => title.replace(/\s+/g, ' ').trim();

    /** The gallery holds these photographs and no others, and says how many. */
    const expectOnly = async (page: Page, group: typeof photos) => {
      await expect(page.locator('.pg-head__count')).toHaveText(new RegExp(`^${group.length} photographs?$`));
      await expect(page.locator('.pg-masonry__item')).toHaveCount(group.length);
      const shown = await page.locator('.pg-masonry__title').allInnerTexts();
      expect(shown.map(tidy).sort()).toEqual(group.map((p) => tidy(p.data.title)).sort());
    };

    test('choosing one glides down to its photographs', async ({ page }) => {
      await open(page, '/photography/');
      await page.locator('.pg-place').first().click();
      await expectOnly(page, groups[0]);
      await expect(page.locator('.pg-head')).toBeInViewport();
    });

    // Here the page jumps to the photographs at once. A test clicks faster than a
    // person can, and a click that comes while the page still glides can go wrong.
    test.describe('without motion', () => {
      test.use({ contextOptions: { reducedMotion: 'reduce' } });

      test('every tile shows its own photographs, and the address keeps the choice', async ({ page }) => {
        await open(page, '/photography/');
        await expectOnly(page, photos);
        const tiles = page.locator('.pg-place');
        await expect(tiles).toHaveCount(groups.length);
        for (const [i, group] of groups.entries()) {
          const name = await tiles.nth(i).locator('.pg-place__name').innerText();
          if (group[0].data.country) expect(name).toBe(group[0].data.country);
          await tiles.nth(i).click();
          await expect(tiles.nth(i)).toHaveAttribute('aria-pressed', 'true');
          await expect(page.locator('.pg-place[aria-pressed="true"]')).toHaveCount(1);
          await expect(page.locator('.pg-head__title')).toHaveText(name);
          await expectOnly(page, group);
        }
        // The address opens the same photographs again, so a country can be shared.
        await open(page, page.url());
        await expectOnly(page, groups.at(-1)!);
        await expect(page.locator('.pg-head')).toBeInViewport();
      });

      test('choosing it again, or Show every photograph, brings them all back', async ({ page }) => {
        await open(page, '/photography/');
        const tile = page.locator('.pg-place').first();
        for (const back of [tile, page.getByRole('button', { name: 'Show every photograph' })]) {
          await tile.click();
          await expectOnly(page, groups[0]);
          expect(new URL(page.url()).searchParams.has('place')).toBe(true);
          await back.click();
          await expectOnly(page, photos);
          expect(new URL(page.url()).searchParams.has('place')).toBe(false);
        }
      });

      test('the lightbox stays inside the chosen country', async ({ page }) => {
        const [group] = groups;
        test.skip(group.length < 2, 'no country with two photographs');
        await open(page, '/photography/');
        await page.locator('.pg-place').first().click();
        await expectOnly(page, group);
        await page.locator('.pg-masonry__media').first().click();
        const count = page.locator('.pg-modal__count');
        await expect(count).toHaveText(`1 / ${group.length}`);
        await page.keyboard.press('ArrowLeft');
        await expect(count).toHaveText(`${group.length} / ${group.length}`);
        await page.keyboard.press('Escape');
        await expect(page.locator('.pg-modal')).toBeHidden();
        await expectOnly(page, group);
      });

      test('each country on the home page opens here, on its own photographs', async ({ page }) => {
        test.skip(!sectionOf('home', 'photo-strip') || !countries.length, 'no countries on the home page');
        await page.goto('/');
        const links = await page
          .locator('.photo-band__place')
          .evaluateAll((all) => all.map((a) => ({ name: a.textContent!.trim(), href: a.getAttribute('href')! })));
        expect(links.length).toBeGreaterThan(0);
        for (const [i, { name, href }] of links.entries()) {
          expect(name).toContain(countries[i]);
          await open(page, href);
          await expect(page.locator('.pg-head__title')).toHaveText(countries[i]);
          await expectOnly(page, taken(countries[i]));
          await expect(page.locator('.pg-head')).toBeInViewport();
        }
      });

      test('a country it doesn’t know shows every photograph', async ({ page }) => {
        await open(page, '/photography/?place=nowhere');
        await expectOnly(page, photos);
        await expect(page.locator('.pg-place[aria-pressed="true"]')).toHaveCount(0);
      });
    });
  });
});
