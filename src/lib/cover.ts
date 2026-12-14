import type { ImageMetadata } from 'astro';

type Fit = 'cover' | 'contain';
interface Cover<P extends string> {
  image: ImageMetadata;
  alt: string;
  panel: P;
  fit: Fit;
  original?: ImageMetadata;
  originalPanel: P;
}

/**
 * The cover a project shows. A logo can have a version in the peachless
 * colours, made for the home page's "What I make" row; everywhere else the
 * logo is shown in its own colours. A logo artwork with its own background
 * (panel `none`) fills its frame; one with a transparent background sits on
 * its panel.
 */
export function shownCover<P extends string>(cover: Cover<P>, title: string) {
  if (!cover.original) return { image: cover.image, alt: cover.alt, panel: cover.panel, fit: cover.fit };
  return {
    image: cover.original,
    alt: `The ${title} logo in its own colours`,
    panel: cover.originalPanel,
    fit: (cover.originalPanel === 'none' ? 'cover' : 'contain') as Fit,
  };
}
