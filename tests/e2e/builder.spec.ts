import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { readYaml, storyProjects, type SectionData } from './content';
import { expect, test } from './fixtures';

/**
 * The builder, driven as an editor would. Demo mode needs no sign-in, so these
 * run against the build with nothing stubbed. builder-publish.spec.ts covers
 * saving and publishing against a fake GitHub.
 */
const PAGES: [string, string][] = [
  ['Home', '/'],
  ['About', '/about/'],
  ['Contact', '/contact/'],
  ['Photography', '/photography/'],
  ['Work', '/projects/'],
];

test.use({ viewport: { width: 1600, height: 950 } });

async function openBuilder(page: Page) {
  await page.goto('/admin/builder/');
  await page.waitForFunction(() => !document.querySelector('.canvas__status') && document.querySelector('.overlay'));
}

async function openPage(page: Page, name: string) {
  await page.getByRole('tab', { name: 'Pages' }).click();
  await page.getByRole('button', { name, exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('.canvas__status'));
}

/** Runs in the frame's document. Locators can't reach into a sandboxed frame. */
async function inFrame<T, A = undefined>(page: Page, fn: (doc: Document, arg: A) => T, arg?: A): Promise<T> {
  const open = () => page.locator('.canvas__frame').evaluateHandle((frame) => (frame as HTMLIFrameElement).contentDocument!);
  let doc = await open();
  // Every page gets a new frame, so the one just found can be gone by now, and its document with it.
  while (await doc.evaluate((found) => !found)) doc = await open();
  return (await doc.evaluate(fn as never, arg as never)) as T;
}

const number = (page: Page, label: string) => page.locator('.control--number', { hasText: label }).locator('input');

/** Adds a custom section after the first section, and brings it to the top of the canvas. */
async function addCustomSection(page: Page) {
  await page.getByRole('tab', { name: 'Layers' }).click();
  await page.locator('.layer__name').first().click();
  await page.getByRole('tab', { name: 'Add' }).click();
  await page.locator('.item', { hasText: 'Custom section' }).last().click();
  await expect(page.locator('.element-outline')).toHaveCount(2);
  await page.locator('.canvas').evaluate((canvas) => {
    const tag = document.querySelector('.tag--selected')!;
    canvas.scrollTop += tag.getBoundingClientRect().top - canvas.getBoundingClientRect().top - 60;
  });
  await expect(page.locator('.element-outline').first()).toBeInViewport();
}

/** Selects the first element outlined in the selected section. */
async function selectFirstElement(page: Page) {
  const box = (await page.locator('.element-outline').first().boundingBox())!;
  await page.mouse.click(box.x + 20, box.y + 12);
  await expect(page.locator('.selected--element')).toBeVisible();
  return box;
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
  }
  await page.mouse.up();
}

test.describe('the canvas', () => {
  test('shows the real page, in a sandbox with no scripts', async ({ page }) => {
    await openBuilder(page);
    const frame = page.locator('.canvas__frame');
    await expect(frame).toHaveAttribute('sandbox', 'allow-same-origin');
    expect(await inFrame(page, (doc) => doc.querySelector('h1')?.className)).toBe('tagline');
    expect(await inFrame(page, (doc) => doc.documentElement.classList.contains('reveal-on'))).toBe(false);
  });

  for (const [name, path] of PAGES) {
    test(`matches the build exactly on ${name}`, async ({ page }) => {
      await openBuilder(page);
      await openPage(page, name);
      const { canvas, built } = await page.evaluate(async (url) => {
        const frame = document.querySelector<HTMLIFrameElement>('.canvas__frame')!;
        const html = await (await fetch(url)).text();
        const parsed = new DOMParser().parseFromString(html, 'text/html');
        const serialise = (main: Element) => {
          const copy = main.cloneNode(true) as Element;
          copy.querySelectorAll('script, style').forEach((node) => node.remove());
          return copy.innerHTML.replace(/\s+/g, ' ').replace(/> </g, '><').trim();
        };
        return { canvas: serialise(frame.contentDocument!.querySelector('main')!), built: serialise(parsed.querySelector('main')!) };
      }, path);
      expect(canvas).toBe(built);
    });
  }

  test('renders at a true device width', async ({ page }) => {
    await openBuilder(page);
    for (const [device, width] of [['Tablet', 768], ['Phone', 390], ['Desktop', 1440]] as const) {
      await page.getByRole('button', { name: device, exact: true }).click();
      await expect.poll(() => page.locator('.canvas__frame').evaluate((f) => (f as HTMLIFrameElement).contentWindow!.innerWidth)).toBe(width);
    }
  });

  test('scrolls the page when the editor scrolls', async ({ page }) => {
    await openBuilder(page);
    await page.locator('.canvas').evaluate((canvas) => (canvas.scrollTop = 500));
    await expect.poll(() => page.locator('.canvas__frame').evaluate((f) => (f as HTMLIFrameElement).contentWindow!.scrollY)).toBeGreaterThan(400);
  });

  test('a hostile script in content can’t run or reach the parent', async ({ page }) => {
    await openBuilder(page);
    await page.getByRole('tab', { name: 'Layers' }).click();
    await page.locator('.layer__name', { hasText: 'What I do' }).click();
    const payload = '<img src=x onerror="parent.document.title=\'pwned\'">';
    await page.getByLabel('Heading', { exact: true }).fill(payload);
    await page.waitForTimeout(400);
    expect(await page.title()).not.toBe('pwned');
    expect(await inFrame(page, (doc) => doc.querySelector('[data-section-type="disciplines"] [data-field="heading"] img') !== null)).toBe(true);
  });
});

test.describe('sections', () => {
  test('selecting one shows crop marks, its form and its toolbar', async ({ page }) => {
    await openBuilder(page);
    await page.getByRole('tab', { name: 'Layers' }).click();
    await page.locator('.layer__name', { hasText: 'What I do' }).click();
    await expect(page.locator('.selected .crop')).toHaveCount(4);
    await expect(page.locator('.panel-title')).toHaveText('What I do');
    await expect(page.getByRole('toolbar', { name: 'What I do section' })).toBeVisible();
  });

  test('says which sections update after publishing', async ({ page }) => {
    await openBuilder(page);
    await page.getByRole('tab', { name: 'Layers' }).click();
    await page.locator('.layer__name', { hasText: 'Selected work' }).click();
    await expect(page.getByText('Updates after publishing')).toBeVisible();
    await page.locator('.layer__name', { hasText: 'About teaser' }).click();
    await expect(page.getByText('Updates after publishing')).toHaveCount(0);
  });

  test('editing a field updates the page as you type', async ({ page }) => {
    await openBuilder(page);
    await page.getByRole('tab', { name: 'Layers' }).click();
    await page.locator('.layer__name', { hasText: 'What I do' }).click();
    await page.getByLabel('Heading', { exact: true }).fill('A new *heading* of intent.');
    // Words between stars come out in italics, as they will once built.
    await expect
      .poll(() => inFrame(page, (doc) => doc.querySelector('[data-section-type="disciplines"] [data-field="heading"]')?.innerHTML))
      .toBe('A new <em>heading</em> of intent.');
  });

  test('a field left empty leaves the page, and comes back when filled', async ({ page }) => {
    await openBuilder(page);
    await page.getByRole('tab', { name: 'Layers' }).click();
    await page.locator('.layer__name', { hasText: 'Selected work' }).click();
    await page.getByLabel('Introduction').fill('');
    await expect.poll(() => inFrame(page, (doc) => doc.querySelectorAll('[data-section-type="deck"] [data-field="intro"]').length)).toBe(0);
    await page.getByLabel('Introduction').fill('Back again');
    await expect.poll(() => inFrame(page, (doc) => doc.querySelector('[data-section-type="deck"] [data-field="intro"]')?.textContent)).toBe('Back again');
  });

  test('a switch shows what the page has, and one press changes it', async ({ page }) => {
    await openBuilder(page);
    const photo = page.getByLabel('Show a photograph behind the band');
    for (const [name] of PAGES) {
      const { sections } = readYaml<{ sections: SectionData[] }>('pages', name.toLowerCase(), 'index.yaml');
      const index = sections.findIndex((s) => s.type === 'cta-band');
      if (index === -1) continue;
      await openPage(page, name);
      await page.getByRole('tab', { name: 'Layers' }).click();
      await page.locator('.layer__name').nth(index).click();
      // Most files leave it out, and then there is no photograph.
      const on = sections[index].photo === true;
      await expect(photo, name).toBeChecked({ checked: on });
      await photo.click();
      await expect(photo, name).toBeChecked({ checked: !on });
    }
  });

  test('the Layers panel moves a section, and the page follows', async ({ page }) => {
    await openBuilder(page);
    await page.getByRole('tab', { name: 'Layers' }).click();
    const order = () => inFrame(page, (doc) => [...doc.querySelectorAll('main > [data-section]')].map((el) => el.getAttribute('data-section-type')));
    const before = await order();
    await page.getByRole('button', { name: 'Move Photo strip up' }).click();
    const i = before.indexOf('photo-strip');
    await expect.poll(order).toEqual([...before.slice(0, i - 1), before[i], before[i - 1], ...before.slice(i + 1)]);
  });

  test('hiding a section takes it off the page, and undo brings it back', async ({ page }) => {
    await openBuilder(page);
    await page.getByRole('tab', { name: 'Layers' }).click();
    const count = () => inFrame(page, (doc) => doc.querySelectorAll('[data-section-type="disciplines"]').length);
    await page.getByRole('button', { name: 'Hide What I do' }).click();
    await expect.poll(count).toBe(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(count).toBe(1);
  });

  test('only offers sections this page can take', async ({ page }) => {
    await openBuilder(page);
    await openPage(page, 'About');
    await page.getByRole('tab', { name: 'Add' }).click();
    const names = await page.locator('.item__name').allTextContents();
    expect(names).toContain('Custom section');
    expect(names).toContain('Selected work');
    expect(names).not.toContain('About teaser');
    expect(names).not.toContain('Photo gallery');
    expect(names).not.toContain('Hero');
  });

  test('the Checks panel names a broken page rule and goes to it', async ({ page }) => {
    await openBuilder(page);
    await page.getByRole('tab', { name: 'Layers' }).click();
    // Photo strip last: the page would end without saying where to go next.
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Move Photo strip down' }).click();
    await page.getByRole('tab', { name: /Checks/ }).click();
    await page.getByRole('button', { name: /Pages end by sending people somewhere/ }).click();
    await expect(page.locator('.panel-title')).toHaveText('Photo strip');
  });
});

test.describe('custom sections', () => {
  test('a new one arrives with real elements and column guides', async ({ page }) => {
    await openBuilder(page);
    await addCustomSection(page);
    await expect(page.locator('.guide')).toHaveCount(12);
    expect(await inFrame(page, (doc) => doc.querySelector('[data-section-type="grid"] .grid-heading')?.textContent)).toBe('A heading of your own');
  });

  test('dragging an element snaps it to the columns', async ({ page }) => {
    await openBuilder(page);
    await addCustomSection(page);
    const box = await selectFirstElement(page);
    await expect(number(page, 'Column')).toHaveValue('1');
    const column = await page.locator('.guide').nth(1).boundingBox();
    const first = await page.locator('.guide').nth(0).boundingBox();
    const step = column!.x - first!.x;
    await drag(page, { x: box.x + 20, y: box.y + 12 }, { x: box.x + 20 + step * 4.2, y: box.y + 12 });
    await expect(number(page, 'Column')).toHaveValue('5');
    expect(await inFrame(page, (doc) => doc.querySelector<HTMLElement>('[data-element="heading"]')?.style.getPropertyValue('--col'))).toBe('5');
  });

  test('a drag is one step of undo, however long it took', async ({ page }) => {
    await openBuilder(page);
    await addCustomSection(page);
    const box = await selectFirstElement(page);
    await drag(page, { x: box.x + 20, y: box.y + 12 }, { x: box.x + 320, y: box.y + 12 });
    await expect(number(page, 'Column')).not.toHaveValue('1');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(number(page, 'Column')).toHaveValue('1');
  });

  test('dragging onto another element moves it down, and brings it back if you keep going', async ({ page }) => {
    await openBuilder(page);
    await addCustomSection(page);
    const box = await selectFirstElement(page);
    const rowOf = (id: string) =>
      inFrame(page, (doc, element) => doc.querySelector<HTMLElement>(`[data-element="${element}"]`)?.style.getPropertyValue('--row'), id);
    expect(await rowOf('text')).toBe('3');

    await page.mouse.move(box.x + 20, box.y + 12);
    await page.mouse.down();
    // Down onto the text element, which makes way...
    await page.mouse.move(box.x + 20, box.y + 90, { steps: 8 });
    await expect.poll(() => rowOf('text')).not.toBe('3');
    // ...then back up, and it returns.
    await page.mouse.move(box.x + 20, box.y + 12, { steps: 8 });
    await expect.poll(() => rowOf('text')).toBe('3');
    await page.mouse.up();
  });

  test('resizing from a handle changes its width', async ({ page }) => {
    await openBuilder(page);
    await addCustomSection(page);
    await selectFirstElement(page);
    const east = (await page.locator('.handle--e').boundingBox())!;
    await drag(page, { x: east.x + 6, y: east.y + 6 }, { x: east.x - 130, y: east.y + 6 });
    await expect(number(page, 'Width')).toHaveValue('4');
    await expect(number(page, 'Column')).toHaveValue('1');
  });

  test('drags land in the right place at a smaller scale', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await openBuilder(page);
    await addCustomSection(page);
    const box = await selectFirstElement(page);
    const step = (await page.locator('.guide').nth(1).boundingBox())!.x - (await page.locator('.guide').nth(0).boundingBox())!.x;
    await drag(page, { x: box.x + 20, y: box.y + 12 }, { x: box.x + 20 + step * 3, y: box.y + 12 });
    await expect(number(page, 'Column')).toHaveValue('4');
  });

  test('every drag has a keyboard and a number equivalent', async ({ page }) => {
    await openBuilder(page);
    await addCustomSection(page);
    await selectFirstElement(page);
    await page.keyboard.press('ArrowRight');
    await expect(number(page, 'Column')).toHaveValue('2');
    await number(page, 'Width').fill('5');
    await number(page, 'Width').press('Tab');
    await expect.poll(() => inFrame(page, (doc) => doc.querySelector<HTMLElement>('[data-element="heading"]')?.style.getPropertyValue('--w'))).toBe('5');
  });

  test('double-clicking text edits it where it sits', async ({ page }) => {
    await openBuilder(page);
    await addCustomSection(page);
    const box = await selectFirstElement(page);
    await page.mouse.dblclick(box.x + 40, box.y + 20);
    await expect(page.locator('.text-editor')).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Typed on the page');
    await page.keyboard.press('Enter');
    await expect(page.locator('.text-editor')).toHaveCount(0);
    expect(await inFrame(page, (doc) => doc.querySelector('[data-section-type="grid"] .grid-heading')?.textContent)).toBe('Typed on the page');
  });

  test('Escape abandons an edit in place', async ({ page }) => {
    await openBuilder(page);
    await addCustomSection(page);
    const box = await selectFirstElement(page);
    await page.mouse.dblclick(box.x + 40, box.y + 20);
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Never mind');
    await page.keyboard.press('Escape');
    expect(await inFrame(page, (doc) => doc.querySelector('[data-section-type="grid"] .grid-heading')?.textContent)).toBe('A heading of your own');
  });

  test('new elements fill the first gap', async ({ page }) => {
    await openBuilder(page);
    await addCustomSection(page);
    await page.locator('.item', { hasText: 'Quote' }).first().click();
    await expect(number(page, 'Column')).toHaveValue('7');
    await expect(number(page, 'Row')).toHaveValue('1');
  });

  test('on a phone it stacks, and offers phone controls instead of a grid', async ({ page }) => {
    await openBuilder(page);
    await addCustomSection(page);
    await selectFirstElement(page);
    await page.getByRole('button', { name: 'Phone', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'On phones' })).toBeVisible();
    await expect(page.locator('.handle')).toHaveCount(0);
    await expect(page.locator('.guide')).toHaveCount(0);
    await page.getByLabel('Hide on phones').check();
    await expect.poll(() => inFrame(page, (doc) => doc.querySelector('[data-element="heading"]')?.hasAttribute('data-phone-hidden'))).toBe(true);
  });
});

test.describe('pages', () => {
  test('a new page opens on a real shell with a title and a way on', async ({ page }) => {
    await openBuilder(page);
    await page.getByRole('tab', { name: 'Pages' }).click();
    await page.getByLabel('Page name').fill('Client stories');
    await page.getByRole('button', { name: 'Add page' }).click();
    await expect.poll(() => inFrame(page, (doc) => doc.querySelector('main h1')?.textContent)).toBe('Client stories');
    expect(await inFrame(page, (doc) => doc.querySelector('.site-header') !== null)).toBe(true);
    await page.getByRole('tab', { name: /Checks/ }).click();
    await expect(page.getByText('This page is ready to publish.')).toBeVisible();
  });

  test('a new page can be taken off the site, and can’t stay in the menu', async ({ page }) => {
    await openBuilder(page);
    await page.getByRole('tab', { name: 'Pages' }).click();
    await page.getByLabel('Page name').fill('Client stories');
    await page.getByRole('button', { name: 'Add page' }).click();
    await page.getByLabel('Show this page in the menu').check();
    await page.getByLabel('Hide from site').check();
    await expect(page.getByLabel('Show this page in the menu')).not.toBeChecked();
  });

  test('built-in pages can’t be hidden', async ({ page }) => {
    await openBuilder(page);
    await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();
    await expect(page.getByLabel('Hide from site')).toHaveCount(0);
  });

  test('Work says its sections are shared by every view', async ({ page }) => {
    await openBuilder(page);
    await openPage(page, 'Work');
    await page.getByRole('tab', { name: 'Add' }).click();
    await expect(page.getByText('shared by every Work view')).toBeVisible();
  });

  test('won’t take an address the site already uses', async ({ page }) => {
    await openBuilder(page);
    await page.getByRole('tab', { name: 'Pages' }).click();
    await page.getByLabel('Page name').fill('Admin');
    await expect(page.getByText('already in use')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add page' })).toBeDisabled();
  });
});

test.describe('case studies', () => {
  const projects = storyProjects();
  const withText = projects.find((p) => p.data.blocks.filter((b) => b.type === 'text').length >= 2)!;

  const blockTypes = () => withText.data.blocks.map((b) => b.type);

  for (const project of projects) {
    test(`matches the build exactly on ${project.data.title}`, async ({ page }) => {
      await openBuilder(page);
      await openPage(page, project.data.title);
      const { canvas, built } = await page.evaluate(async (url) => {
        const frame = document.querySelector<HTMLIFrameElement>('.canvas__frame')!;
        const html = await (await fetch(url)).text();
        const parsed = new DOMParser().parseFromString(html, 'text/html');
        const serialise = (main: Element) => {
          const copy = main.cloneNode(true) as Element;
          copy.querySelectorAll('script, style').forEach((node) => node.remove());
          copy.querySelectorAll('[data-section]').forEach((node) => {
            node.removeAttribute('data-section');
            node.removeAttribute('data-section-type');
          });
          return copy.innerHTML.replace(/\s+/g, ' ').replace(/> </g, '><').trim();
        };
        return { canvas: serialise(frame.contentDocument!.querySelector('main')!), built: serialise(parsed.querySelector('main')!) };
      }, `/projects/${project.id}/`);
      expect(canvas).toBe(built);
    });
  }

  test('the reading progress line stays off the canvas', async ({ page }) => {
    await openBuilder(page);
    await openPage(page, withText.data.title);
    await expect.poll(() => inFrame(page, (doc) => doc.querySelector('.project__progress')?.getClientRects().length)).toBe(0);
  });

  test('lists every block in the Layers panel, with no Hide', async ({ page }) => {
    await openBuilder(page);
    await openPage(page, withText.data.title);
    await page.getByRole('tab', { name: 'Layers' }).click();
    await expect(page.locator('.layer')).toHaveCount(blockTypes().length);
    await expect(page.getByRole('button', { name: /^Hide / })).toHaveCount(0);
  });

  test('editing a block’s words updates the page', async ({ page }) => {
    await openBuilder(page);
    await openPage(page, withText.data.title);
    await page.getByRole('tab', { name: 'Layers' }).click();
    const index = blockTypes().indexOf('text');
    await page.locator('.layer__name').nth(index).click();
    await page.getByLabel('Text', { exact: true }).fill('Rewritten on the page.');
    await expect.poll(() => inFrame(page, (doc, i) => doc.querySelector(`[data-section="block-${i}"]`)?.textContent, index)).toContain('Rewritten on the page.');
  });

  // Only Text and Quote have a specimen to copy missing markup from; the canvas writes it for the rest.
  for (const [type, key, label] of [
    ['gallery', 'heading', 'Chapter heading'],
    ['logo', 'heading', 'Chapter heading'],
    ['logo', 'caption', 'Caption'],
    ['image', 'caption', 'Caption'],
  ] as const) {
    test(`${type} block: its ${key} changes on the page, and comes back after it was emptied`, async ({ page }) => {
      const has = (block: { type: string; [key: string]: unknown }) => block.type === type && !!block[key];
      const project = projects.find((p) => p.data.blocks.some(has));
      test.skip(!project, `no ${type} block with a ${key}`);
      const index = project!.data.blocks.findIndex(has);
      await openBuilder(page);
      await openPage(page, project!.data.title);
      await page.getByRole('tab', { name: 'Layers' }).click();
      await page.locator('.layer__name').nth(index).click();

      const words = () => inFrame(page, (doc, [i, k]) => doc.querySelector(`[data-section="block-${i}"] [data-field="${k}"]`)?.textContent ?? null, [index, key] as const);
      const markup = () => inFrame(page, (doc, i) => doc.querySelector(`[data-section="block-${i}"]`)!.outerHTML.replace(/\s+/g, ' ').replace(/> </g, '><'), index);
      const built = await markup();
      const field = page.getByLabel(label, { exact: true });

      await field.fill('New words');
      await expect.poll(words).toBe('New words');
      await field.fill('');
      await expect.poll(words).toBe(null);
      await field.fill(project!.data.blocks[index][key]);
      // As the site builds it, in the same place and with the same pictures.
      await expect.poll(markup).toBe(built);
    });
  }

  test('only the blocks it can start can be duplicated: the rest begin in the admin', async ({ page }) => {
    const project = projects.find((p) => ['text', 'gallery'].every((type) => p.data.blocks.some((b) => b.type === type)));
    test.skip(!project, 'no case study with both a text and a gallery');
    const layer = (type: string) => page.locator('.layer__name').nth(project!.data.blocks.findIndex((b) => b.type === type));
    await openBuilder(page);
    await openPage(page, project!.data.title);
    await page.getByRole('tab', { name: 'Layers' }).click();

    await layer('text').click();
    await expect(page.getByRole('toolbar', { name: 'Text section' }).getByRole('button', { name: 'Duplicate' })).toBeVisible();
    await layer('gallery').click();
    const toolbar = page.getByRole('toolbar', { name: 'Gallery section' });
    await expect(toolbar.getByRole('button', { name: 'Delete' })).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'Duplicate' })).toHaveCount(0);
    // Its pictures belong to the project: only the Photography page's follow the live site.
    await expect(page.getByText('Updates after publishing')).toHaveCount(0);
  });

  test('moving a block moves it on the page, and keeps the serif on the first text', async ({ page }) => {
    await openBuilder(page);
    await openPage(page, withText.data.title);
    await page.getByRole('tab', { name: 'Layers' }).click();
    const types = blockTypes();
    const second = types.indexOf('text', types.indexOf('text') + 1);
    // Bring the second text block to the very top.
    for (let i = second; i > 0; i--) await page.locator('.layer').nth(i).getByRole('button', { name: /up$/ }).click();
    const first = () => inFrame(page, (doc) => doc.querySelector('.story > [data-section]')?.getAttribute('data-section'));
    await expect.poll(first).toBe(`block-${second}`);
    const lead = () => inFrame(page, (doc) => doc.querySelector('.text-block--lead')?.getAttribute('data-section'));
    await expect.poll(lead).toBe(`block-${second}`);
  });

  test('a deleted block comes back with Undo, even after a look at another page', async ({ page }) => {
    const project = projects.find((p) => p.data.blocks.some((b) => b.type === 'gallery'));
    test.skip(!project, 'no case study with a gallery');
    await openBuilder(page);
    await openPage(page, project!.data.title);
    const story = () => inFrame(page, (doc) => [...doc.querySelectorAll('.story > [data-section]')].map((el) => el.outerHTML.replace(/\s+/g, ' ')));
    const built = await story();
    await page.getByRole('tab', { name: 'Layers' }).click();
    await page.locator('.layer__name').nth(project!.data.blocks.findIndex((b) => b.type === 'gallery')).click();
    await page.getByRole('toolbar').getByRole('button', { name: 'Delete' }).click();
    await expect.poll(async () => (await story()).length).toBe(built.length - 1);

    await openPage(page, 'About');
    await openPage(page, project!.data.title);
    await expect.poll(async () => (await story()).length).toBe(built.length - 1);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(story).toEqual(built);
  });

  test.describe('scrolling', () => {
    // Long enough that its second block can reach the top of the canvas.
    const long = projects.find((p) => p.data.blocks.length >= 4)!;
    test.skip(!long, 'no case study with four blocks');

    /** Waits for a block's top to come to rest this far below the top of the canvas, as the editor sees it. */
    const expectTop = (page: Page, index: number, top: number) =>
      expect
        .poll(() =>
          page.locator('.canvas__frame').evaluate((f, i) => {
            const frame = f as HTMLIFrameElement;
            const scale = frame.getBoundingClientRect().width / frame.offsetWidth;
            return (frame.contentDocument?.querySelectorAll('.story > [data-section]')[i]?.getBoundingClientRect().top ?? NaN) * scale;
          }, index)
        )
        .toBeCloseTo(top, -1);
    /** Works at another size, once the page has really taken it. */
    const workAt = async (page: Page, size: string, width: number) => {
      await page.getByRole('button', { name: size, exact: true }).click();
      await expect.poll(() => inFrame(page, (doc) => doc.defaultView!.innerWidth)).toBe(width);
    };
    const SIZES = [['Phone', 390], ['Tablet', 768], ['Desktop', 1440]] as const;
    const canvasWidth = (page: Page) => page.locator('.canvas__frame').evaluate((frame) => frame.getBoundingClientRect().width);

    test('a click in Layers lands on its block, also right after one is deleted', async ({ page }) => {
      await openBuilder(page);
      await openPage(page, long.data.title);
      await page.getByRole('tab', { name: 'Layers' }).click();
      const layers = page.locator('.layer__name');
      await layers.first().click();
      await expectTop(page, 0, 24);
      await page.getByRole('toolbar').getByRole('button', { name: 'Delete' }).click();
      await expect(layers).toHaveCount(long.data.blocks.length - 1);
      await layers.first().click();
      await expectTop(page, 0, 24);
    });

    for (const chosen of [true, false]) {
      test(`the block ${chosen ? 'being edited' : 'at the top'} stays there at every size`, async ({ page }) => {
        await openBuilder(page);
        await openPage(page, long.data.title);
        await page.getByRole('tab', { name: 'Layers' }).click();
        await page.locator('.layer__name').nth(1).click();
        await expectTop(page, 1, 24);
        if (!chosen) await page.keyboard.press('Escape');
        await expect(page.locator('.selected')).toHaveCount(chosen ? 1 : 0);
        for (const [size, width] of SIZES) {
          await workAt(page, size, width);
          await expectTop(page, 1, 24);
        }
        const wide = await canvasWidth(page);
        await page.setViewportSize({ width: 1250, height: 800 });
        await expect.poll(() => canvasWidth(page)).toBeLessThan(wide);
        await expectTop(page, 1, 24);
        // And scrolling goes on from there, with no jump.
        await page.locator('.canvas').evaluate((canvas) => (canvas.scrollTop += 60));
        await expectTop(page, 1, -36);
      });
    }

    test('the top of the page stays the top at every size', async ({ page }) => {
      await openBuilder(page);
      for (const [size, width] of SIZES) {
        await workAt(page, size, width);
        expect(await inFrame(page, (doc) => doc.defaultView!.scrollY)).toBe(0);
      }
    });
  });

  test('adds a text block from nothing', async ({ page }) => {
    await openBuilder(page);
    await openPage(page, withText.data.title);
    await page.getByRole('tab', { name: 'Add' }).click();
    await page.locator('.item', { hasText: 'Text' }).click();
    await expect.poll(() => inFrame(page, (doc) => doc.querySelectorAll('.story > .text-block').length)).toBe(blockTypes().filter((t) => t === 'text').length + 1);
    await expect(page.locator('.panel-title')).toHaveText('Text');
  });

  test('offers only the blocks it can start from nothing', async ({ page }) => {
    await openBuilder(page);
    await openPage(page, withText.data.title);
    await page.getByRole('tab', { name: 'Add' }).click();
    expect(await page.locator('.item__name').allTextContents()).toEqual(['Text', 'Quote']);
    await expect(page.getByText('are added in the admin')).toBeVisible();
  });
});

test.describe('accessibility of the builder itself', () => {
  test('passes axe', async ({ page }) => {
    await openBuilder(page);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).exclude('iframe').analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });

  test('a narrow window gets a plain explanation', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 800 });
    await page.goto('/admin/builder/');
    await expect(page.getByText('The builder needs a wider window')).toBeVisible();
  });
});
