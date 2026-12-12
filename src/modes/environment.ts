/**
 * URL of a file in `public/env/`. Resolved against Vite's `BASE_URL` (`base: './'` in production,
 * `/` in dev), so it works when the site is served from a sub-path such as GitHub Pages. The
 * request stays on the app's origin: no CDN (see `public/env/README.md`).
 */
export const envUrl = (file: string): string => `${import.meta.env.BASE_URL}env/${file}`
