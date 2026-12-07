export type Tech = 'CSS' | 'CSS + JS' | 'WebGL';

export interface Effect {
  /** URL segment: /effects/<slug>/ — also picks the tile preview */
  slug: string;
  title: string;
  summary: string;
  tags: string[];
  tech: Tech;
  /** where I first saw it */
  source?: { label: string; url: string };
  /** ISO date it was added to the collection */
  added: string;
}

export const effects: Effect[] = [
  {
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

export const getEffect = (slug: string): Effect => {
  const effect = effects.find((e) => e.slug === slug);
  if (!effect) throw new Error(`Unknown effect: ${slug}`);
  return effect;
};
