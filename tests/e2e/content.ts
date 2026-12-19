import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { DISCIPLINES, TOOLS } from '../../src/lib/content-schema';
import { hasOwnPage, nextProject, published, toolCounts } from '../../src/lib/project-order';
import { figmaEmbed } from '../../src/lib/figma';

/**
 * Specs read their expectations from the content files instead of hardcoding
 * counts, labels or addresses, so routine CMS edits never turn CI red. Ordering
 * and visibility reuse the site's own rules (src/lib/project-order.ts).
 */
const CONTENT = fileURLToPath(new URL('../../src/content/', import.meta.url));

export const readYaml = <T = any>(...parts: string[]): T =>
  parse(readFileSync(CONTENT + parts.join('/'), 'utf8')) as T;

export interface SiteSettings {
  siteName?: string;
  ownerName?: string;
  jobTitle?: string;
  nav: { label: string; href: string; cta?: boolean }[];
  tagline: string;
  emails: { label: string; address: string }[];
  socials?: { label: string; url: string }[];
  resume?: string;
  cta?: { eyebrow?: string; heading: string; buttonLabel: string; buttonLink: string };
}

export const site = () => readYaml<SiteSettings & { portraitAlt: string }>('site', 'site.yaml');

export const disciplines = () => readYaml('site', 'disciplines.yaml');

export interface SectionData {
  id: string;
  type: string;
  hidden?: boolean;
  [key: string]: any;
}

/** A page's sections as visitors get them. An editor can reorder or hide any of them. */
export const sectionsOf = (id: string) =>
  readYaml<{ sections: SectionData[] }>('pages', id, 'index.yaml').sections.filter((s) => !s.hidden);

/** The section of this type, if the page has one. */
export const sectionOf = (id: string, type: string) => sectionsOf(id).find((s) => s.type === type);

export interface ProjectData {
  title: string;
  summary: string;
  disciplines: string[];
  challenge?: string;
  outcome?: string;
  tools?: string[];
  year?: number;
  cover: { image: string; alt: string; panel?: string; fit?: string; original?: string; originalPanel?: string; zoom?: string };
  accent?: string;
  featured?: boolean;
  compact?: boolean;
  hidden?: boolean;
  order?: number;
  seo?: { title?: string; description?: string };
  blocks: { type: string; [key: string]: any }[];
}

export interface PhotoData {
  title: string;
  image: string;
  alt: string;
  before?: string;
  location?: string;
  country?: string;
  featured?: boolean;
  hidden?: boolean;
  order?: number;
}

const entries = <T>(collection: string) =>
  readdirSync(CONTENT + collection)
    .filter((id) => statSync(CONTENT + `${collection}/${id}`).isDirectory() && existsSync(CONTENT + `${collection}/${id}/index.yaml`))
    .map((id) => ({ id, data: readYaml<T>(collection, id, 'index.yaml') }));

export const allProjects = () => entries<ProjectData>('projects');
export const publishedProjects = () => published(allProjects());
export const hiddenProjects = () => allProjects().filter((p) => p.data.hidden);
export const nextOf = (id: string) => nextProject(storyProjects(), id);
export const publishedPhotos = () => published(entries<PhotoData>('photos'));

/** Tools in use and how many projects use each, in the site's order. */
export const toolsInUse = () => toolCounts(publishedProjects(), TOOLS);
export const toolRoutes = () => toolsInUse().map(({ tool }) => `/projects/tools/${tool}/`);

/** Every kind of work has a page, at its own name. */
export const disciplineRoutes = () => DISCIPLINES.map((d) => `/projects/${d}/`);

const BUILT_IN_PAGES = ['home', 'about', 'contact', 'photography', 'work'];

/** Pages an editor added in the builder. */
export const customRoutes = () =>
  entries<{ hidden?: boolean }>('pages')
    .filter((p) => !BUILT_IN_PAGES.includes(p.id) && !p.data.hidden)
    .map((p) => `/${p.id}/`);

/** Every public page, for checks that sweep the whole site. */
export const allRoutes = () => [
  '/',
  '/projects/',
  ...disciplineRoutes(),
  ...toolRoutes(),
  ...storyProjects().map((p) => `/projects/${p.id}/`),
  '/photography/',
  '/about/',
  '/contact/',
  ...customRoutes(),
];

/** A heading as it reads on the page: words between *stars* are set in italics, the stars dropped. */
export const plain = (text: string) => text.replace(/\*/g, '');

/** The first published project whose prototype block can be embedded (not a Figma Make file). */
export function embeddablePrototype() {
  return publishedProjects().find((p) =>
    p.data.blocks.some((b) => b.type === 'prototype' && figmaEmbed(String((b as { url?: string }).url ?? '')))
  );
}

/** The first published project whose prototype block links out to Figma instead. */
export function linkedPrototype() {
  return publishedProjects().find((p) =>
    p.data.blocks.some((b) => b.type === 'prototype' && !figmaEmbed(String((b as { url?: string }).url ?? '')))
  );
}

/** Published projects with a page of their own: every one but the logos shown as small tiles. */
export const storyProjects = () => publishedProjects().filter(hasOwnPage);

/** Published logos shown as small tiles: the logo and its name, with no page. */
export const tileOnlyProjects = () => publishedProjects().filter((p) => !hasOwnPage(p));

