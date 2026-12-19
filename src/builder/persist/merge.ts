/**
 * Three-way merges, for when main moved on while a draft was open. They work on
 * raw documents, the way the files hold them: `base` is what the draft started
 * from, `ours` is the draft and `theirs` is main.
 *
 * Where both sides changed the same thing differently, `merged` keeps ours and
 * `conflicts` says so, so the result is always a whole document.
 */
import type { SectionType } from '../../lib/content-schema';
import { BLOCKS, SECTIONS, type BlockType } from '../../lib/section-catalogue';

type Doc = Record<string, unknown>;

export interface MergeConflict {
  /** Where in the document: `title`, `cover.alt`, `blocks.2`, `sections.<id>`. */
  path: string;
  /** The section's id, to take the editor to it. */
  section?: string;
  message: string;
}

export interface MergeResult<T> {
  merged: T;
  conflicts: MergeConflict[];
}

const isDoc = (value: unknown): value is Doc => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Same data, whatever order the keys are in. A key set to undefined counts as absent. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (isDoc(a) && isDoc(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => same(a[key], b[key]));
  return false;
}

type Likeness = (a: Doc, b: Doc) => boolean;

const unchanged: Likeness = (a, b) => same({ ...a, id: undefined }, { ...b, id: undefined });

/**
 * The same block under new words: its pictures, colours or link still tell it, as
 * only the admin changes those. A block that is all words has to share some, and who
 * said a quote isn't enough.
 */
const recognisable: Likeness = (a, b) => {
  if (a.type !== b.type) return false;
  const words = BLOCKS[a.type as BlockType]?.fields.map((field) => field.key) ?? [];
  const rest = Object.keys({ ...a, ...b }).filter((key) => !['id', 'type', ...words].includes(key));
  if (rest.length) return rest.every((key) => same(a[key], b[key]));
  return words.some((key) => key !== 'attribution' && !!a[key] && a[key] === b[key]);
};

const sameType: Likeness = (a, b) => a.type === b.type;

/**
 * Finds each block of a case study in an earlier version of it. Blocks have no ids in
 * their file, and a place says nothing once one was moved, added or deleted, so they
 * go by what's in them, the surest pairs first. `nearest` then pairs what's left by
 * type, for when a rough match beats none.
 */
export function pairBlocks<A extends Doc, B extends Doc>(earlier: readonly A[], later: readonly B[], nearest = false): Map<B, A> {
  const pairs = new Map<B, A>();
  const left = new Set(earlier);
  for (const alike of nearest ? [unchanged, recognisable, sameType] : [unchanged, recognisable]) {
    for (const block of later) {
      const match = pairs.has(block) ? undefined : [...left].find((other) => alike(other, block));
      if (!match) continue;
      pairs.set(block, match);
      left.delete(match);
    }
  }
  return pairs;
}

const capitalised = (text: string) => text[0].toUpperCase() + text.slice(1);

function clash(name: string, ours: unknown, theirs: unknown): string {
  if (ours === undefined) return `You removed ${name}, but it changed somewhere else. Choose whether to keep it.`;
  if (theirs === undefined) return `${capitalised(name)} was removed somewhere else, but you changed it here. Choose whether to keep it.`;
  return `${capitalised(name)} changed here and somewhere else. Choose which version to keep.`;
}

const SPOKEN: Record<string, string> = { seo: 'search', alt: 'image description' };

/** A key path as a reader would say it: `cover.alt` is "the cover image description". */
const fieldName = (path: readonly string[]) =>
  `the ${path.map((key) => SPOKEN[key] ?? key.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()).join(' ')}`;

/** One value, on three sides. Nothing here looks inside it. */
function pick(base: unknown, ours: unknown, theirs: unknown): { value: unknown; clashed: boolean } {
  if (same(ours, theirs) || same(theirs, base)) return { value: ours, clashed: false };
  if (same(ours, base)) return { value: theirs, clashed: false };
  return { value: ours, clashed: true };
}

/** Nothing was moved, added or deleted, so blocks can be matched by their place. */
function inStep(base: unknown, side: unknown): boolean {
  if (!Array.isArray(base) || !Array.isArray(side) || base.length !== side.length) return false;
  const pairs = pairBlocks(base, side, true);
  return side.every((block, i) => pairs.get(block) === base[i]);
}

// A block's type decides its fields, so its keys don't merge one by one.
function mergeBlocks(base: unknown[], ours: unknown[], theirs: unknown[], conflicts: MergeConflict[]): unknown[] {
  return ours.map((block, i) => {
    const { value, clashed } = pick(base[i], block, theirs[i]);
    if (clashed) {
      conflicts.push({ path: `blocks.${i}`, message: clash(`block ${i + 1}`, block, theirs[i]) });
    }
    return value;
  });
}

function mergeKeys(base: Doc, ours: Doc, theirs: Doc, at: readonly string[], conflicts: MergeConflict[]): Doc {
  const merged: Doc = {};
  for (const key of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    const path = [...at, key];
    const [o, t, b] = [ours[key], theirs[key], base[key]];
    const { value, clashed } = pick(b, o, t);
    let result = value;
    if (clashed && isDoc(o) && isDoc(t)) {
      result = mergeKeys(isDoc(b) ? b : {}, o, t, path, conflicts);
    } else if (clashed && key === 'blocks' && !at.length && inStep(b, o) && inStep(b, t)) {
      result = mergeBlocks(b as unknown[], o as unknown[], t as unknown[], conflicts);
    } else if (clashed) {
      conflicts.push({ path: path.join('.'), message: clash(fieldName(path), o, t) });
    }
    if (result !== undefined) merged[key] = result;
  }
  return merged;
}

/** Key by key, for site.yaml and project files. A project's `blocks` merge one by one while they're in step. */
export function mergeObject<T extends Doc>(base: Doc | null | undefined, ours: T, theirs: Doc): MergeResult<T> {
  const conflicts: MergeConflict[] = [];
  return { merged: mergeKeys(base ?? {}, ours, theirs, [], conflicts) as T, conflicts };
}

interface SectionLike extends Doc {
  id: string;
}

const sectionsOf = (doc: Doc | null | undefined) => (Array.isArray(doc?.sections) ? (doc.sections as SectionLike[]) : []);

const idsOf = (sections: readonly SectionLike[]) => sections.map((section) => section.id);

/** Gives a case study's blocks the ids they have in an earlier version, so `mergePage` can match the two. */
export function idsFrom<T extends SectionLike>(earlier: readonly SectionLike[], later: readonly T[]): T[] {
  const pairs = pairBlocks(earlier, later);
  return later.map((block) => ({ ...block, id: pairs.get(block)?.id ?? `added-${Math.random().toString(36).slice(2)}` }));
}

function sectionName(section: Doc | undefined): string {
  const name = SECTIONS[section?.type as SectionType]?.name;
  if (!name) return 'this section';
  return /section$/i.test(name) ? `the ${name}` : `the ${name} section`;
}

/** Did this side move anything that both it and the base still have? */
function reordered(base: readonly string[], side: readonly string[]): boolean {
  const kept = base.filter((id) => side.includes(id));
  return side.filter((id) => base.includes(id)).some((id, i) => id !== kept[i]);
}

function mergeOrder(base: string[], ours: string[], theirs: string[], kept: ReadonlySet<string>): string[] {
  const followTheirs = reordered(base, theirs) && !reordered(base, ours);
  const [lead, other] = followTheirs ? [theirs, ours] : [ours, theirs];
  const order = lead.filter((id) => kept.has(id));
  // What only the other side has goes after the section it followed there.
  other.forEach((id, i) => {
    if (!kept.has(id) || order.includes(id)) return;
    const before = other.slice(0, i).findLast((earlier) => order.includes(earlier));
    order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, id);
  });
  return order;
}

function mergeSections(base: SectionLike[], ours: SectionLike[], theirs: SectionLike[], conflicts: MergeConflict[]): SectionLike[] {
  const index = (sections: SectionLike[]) => new Map(sections.map((section) => [section.id, section]));
  const [b, o, t] = [index(base), index(ours), index(theirs)];
  const kept = new Map<string, SectionLike>();

  for (const id of new Set([...o.keys(), ...t.keys()])) {
    const { value, clashed } = pick(b.get(id), o.get(id), t.get(id));
    if (clashed) {
      const name = sectionName(o.get(id) ?? t.get(id));
      conflicts.push({ path: `sections.${id}`, section: id, message: clash(name, o.get(id), t.get(id)) });
    }
    if (value !== undefined) kept.set(id, value as SectionLike);
  }

  return mergeOrder(idsOf(base), idsOf(ours), idsOf(theirs), new Set(kept.keys())).map((id) => kept.get(id)!);
}

/** Section by section, matched by id. The page's other fields merge key by key. */
export function mergePage<T extends Doc>(base: Doc | null | undefined, ours: T, theirs: Doc): MergeResult<T> {
  const conflicts: MergeConflict[] = [];
  const withoutSections = ({ sections: _sections, ...rest }: Doc) => rest;
  const fields = mergeKeys(withoutSections(base ?? {}), withoutSections(ours), withoutSections(theirs), [], conflicts);
  const sections = mergeSections(sectionsOf(base), sectionsOf(ours), sectionsOf(theirs), conflicts);
  return { merged: { ...fields, sections } as unknown as T, conflicts };
}
