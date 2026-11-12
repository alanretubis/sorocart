# Starter media

The pictures in this folder are original artwork, drawn in code by
`src/lib/starterMediaArt.ts` and written here by
`scripts/generate-starter-media.mjs`. Nothing in this folder is third-party,
so no licence credits are needed.

Each store-type template (`marketplace`, `retail`, `clothing`, `cosmetics`,
`sports`) has one hero (`hero.svg`), four promo pictures (`promo-1.svg` to
`promo-4.svg`), eight product pictures (`product-1.svg` to `product-8.svg`) and
a thumbnail for the template picker (`thumb.svg`). The paths are listed in
`src/lib/starterMedia.ts`.

Do not edit the SVG files by hand. Change the art code and regenerate:

```sh
npm run media:generate
```

The generator needs Node 22.18 or newer (built-in TypeScript type stripping),
so it runs with no extra build tool. `.gitattributes` keeps these files at LF
line endings on every platform, so the drift test compares like with like.

The service worker does not precache these pictures (`publicExcludes` in
`next.config.js`); they are cached at runtime after first view, in the
service worker's image cache.

A Jest test (`src/lib/__tests__/starterMedia.test.ts`) fails if the files here
differ from what the generator produces, if a file is larger than 15 000 bytes,
or if a file contains anything unsafe (scripts, event handlers, links or
embedded images).
