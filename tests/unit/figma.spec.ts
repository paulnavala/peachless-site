import { describe, expect, it } from 'vitest';
import { figmaEmbed } from '../../src/lib/figma';

describe('figmaEmbed', () => {
  it('turns a prototype share link into a clean Embed Kit 2.0 URL', () => {
    const url = figmaEmbed(
      'https://www.figma.com/proto/RBhMF1Cg9vQJDEg2iTsJoO/Project-TON-ui-ux?node-id=1-54&p=f&t=AZlMwB4kDwuTqA2X-0&scaling=scale-down&starting-point-node-id=1%3A3&show-proto-sidebar=1'
    );
    const embed = new URL(url!);
    expect(embed.origin).toBe('https://embed.figma.com');
    expect(embed.pathname).toBe('/proto/RBhMF1Cg9vQJDEg2iTsJoO/Project-TON-ui-ux');
    expect(embed.searchParams.get('node-id')).toBe('1-54');
    expect(embed.searchParams.get('starting-point-node-id')).toBe('1:3');
    expect(embed.searchParams.get('show-proto-sidebar')).toBe('0');
    expect(embed.searchParams.get('hide-ui')).toBe('1');
    expect(embed.searchParams.get('embed-host')).toBe('peachless');
    expect(embed.searchParams.has('t')).toBe(false);
  });

  it('leaves out Figma\'s device frame when the site draws its own', () => {
    expect(new URL(figmaEmbed('https://www.figma.com/proto/abc/Name')!).searchParams.has('device-frame')).toBe(false);
    const framed = new URL(figmaEmbed('https://www.figma.com/proto/abc/Name?scaling=scale-down&content-scaling=fixed', { deviceFrame: false })!);
    expect(framed.searchParams.get('device-frame')).toBe('false');
    expect(framed.searchParams.get('scaling')).toBe('scale-down-width');
    expect(framed.searchParams.has('content-scaling')).toBe(false);
  });

  it('keeps a prototype scaled to fit when the link does not say', () => {
    expect(new URL(figmaEmbed('https://www.figma.com/proto/abc/Name')!).searchParams.get('scaling')).toBe('scale-down');
  });

  it('gives nothing for a Figma Make file or a link that is not Figma', () => {
    expect(figmaEmbed('https://www.figma.com/make/BQtydWnM0aJYReMTqpOiaB/Melody-Memoirs?node-id=0-1')).toBeUndefined();
    expect(figmaEmbed('https://example.com/proto/abc')).toBeUndefined();
    expect(figmaEmbed('not a url')).toBeUndefined();
  });
});
