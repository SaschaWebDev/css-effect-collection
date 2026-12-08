# CSS Effect Collection

A personal library of CSS effects and properties worth remembering. The landing page is a grid of tiles. Each tile opens a detail page with a working demo and notes on how it's built.

Built with [Astro](https://astro.build).

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # static output in dist/
```

## Effects

| Effect | Tech | Seen on |
| --- | --- | --- |
| [Chromatic Aberration Scroll](src/pages/effects/chromatic-aberration-scroll.astro) | WebGL (three.js) | shutabug.com, shop list view |

## Adding an entry

The landing page has two sections, chosen by the `kind` field in the registry:

- **`effect`**: a full showcase (big preview tile, page at `/effects/<slug>/`)
- **`property`**: a single CSS property worth remembering (compact tile that shows its `declaration`, e.g. `text-wrap: balance`, page at `/properties/<slug>/`)

1. **Register it** in `src/data/effects.ts` (kind, slug, title, summary, tags, tech, optional declaration and source).
2. **Create the page** `src/pages/effects/<slug>.astro` or `src/pages/properties/<slug>.astro` wrapped in `<EffectLayout slug="<slug>">`. Put the demo in the default slot and the explanation in `<Fragment slot="notes">`.
3. **Give it a tile preview** in `src/components/previews/<Name>Preview.astro`, an absolutely positioned, CSS-only teaser. Map the slug to it in `src/components/EffectTile.astro`. Optional for properties; an effect without one falls back to its title.

Demo assets go in `public/demo/<slug>/`.

## Deploy

Hosted on Cloudflare Workers (static assets) at **https://css.saschamajewsky.de**. Config is in `wrangler.jsonc`.

```sh
npx wrangler login   # once
npm run deploy       # astro build && wrangler deploy
```

Every push to `main` also deploys automatically via `.github/workflows/deploy.yml`. This needs the repo secrets `CLOUDFLARE_API_TOKEN` (an "Edit Cloudflare Workers" token) and `CLOUDFLARE_ACCOUNT_ID`.
