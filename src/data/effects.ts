export type Tech = 'CSS' | 'CSS + JS' | 'WebGL';

/**
 * effect   — a showcase: a full demo of something built from several pieces
 * property — a single CSS property/value worth keeping in mind, with a small demo
 */
export type Kind = 'effect' | 'property';

export interface Entry {
  kind: Kind;
  /** URL segment: /effects/<slug>/ or /properties/<slug>/ — also picks the tile preview */
  slug: string;
  title: string;
  summary: string;
  tags: string[];
  tech: Tech;
  /** for properties: the declaration to show on the tile, e.g. `text-wrap: balance` */
  declaration?: string;
  /** where I first saw it */
  source?: { label: string; url: string };
  /** ISO date it was added to the collection */
  added: string;
}

export const entries: Entry[] = [
  {
    kind: 'effect',
    slug: 'chromatic-aberration-scroll',
    title: 'Chromatic Aberration Scroll',
    summary:
      'Images and text split into red, green and blue as you scroll, harder the faster you go, and snap back together when you stop.',
    tags: ['scroll', 'velocity', 'rgb split', 'shader', 'overlay'],
    tech: 'WebGL',
    source: {
      label: 'shutabug.com — shop collection, list view',
      url: 'https://shutabug.com/shop/prints/from-lagos-with-love',
    },
    added: '2026-12-08',
  },
];

const newestFirst = (a: Entry, b: Entry) => b.added.localeCompare(a.added);

export const effects = entries.filter((e) => e.kind === 'effect').sort(newestFirst);
export const properties = entries.filter((e) => e.kind === 'property').sort(newestFirst);

export const hrefFor = (e: Entry) => `/${e.kind === 'effect' ? 'effects' : 'properties'}/${e.slug}/`;

export const getEntry = (slug: string): Entry => {
  const entry = entries.find((e) => e.slug === slug);
  if (!entry) throw new Error(`Unknown entry: ${slug}`);
  return entry;
};
