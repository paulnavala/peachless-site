import { describe, expect, it } from 'vitest';
import { disciplineList } from '../../src/lib/content-schema';

describe('disciplineList', () => {
  it('names one discipline as is', () => {
    expect(disciplineList(['uiux'])).toBe('UI/UX design');
  });

  it('joins two with “and”, in the site’s order, the way they are said', () => {
    expect(disciplineList(['uiux', 'graphic-design'])).toBe('Brand identity & logos and UI/UX design');
  });

  it('is empty for none', () => {
    expect(disciplineList([])).toBe('');
  });
});
