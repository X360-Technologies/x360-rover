# X360 Rover documentation site

Static documentation for X360 Rover. The public site is served by the company portal at [https://x360aitech.com/rover/](https://x360aitech.com/rover/), from the `X360-Technologies/x360-mainportal` repository.

```bash
cd website
npm ci
npm run build
```

`npm run build` writes a self-contained static site to `website/static/`. That folder is what the portal copies to `public/rover`.

Canonical URLs, Open Graph tags, JSON-LD, `llms.txt`, and `sitemap.xml` all use `https://x360aitech.com/rover/`.

## Integrate with the main portal

The portal is a Vite app. Files in `public/` are copied to the site root and served by nginx (`try_files $uri $uri/index.html /index.html`). APISIX sits in front of that container.

1. Download `rover-docs.zip` from the `rover-docs` GitHub release on `X360-Technologies/x360-rover`, or from the Docs workflow artifact on `develop`.
2. Replace the portal directory `public/rover/` with the zip contents. After the portal build, those files must be at `dist/rover/`.
3. Do not put the docs inside the React router. `/rover` is a static subtree.

Example:

```bash
rm -rf public/rover
mkdir -p public/rover
unzip -o rover-docs.zip -d public/rover
test -f public/rover/index.html
test -f public/rover/llms.txt
test -f public/rover/sitemap.xml
```

### Trailing slashes

Every docs URL ends with `/`, for example `https://x360aitech.com/rover/getting-started/`. Keep that form in links and canonical tags.

nginx currently serves a directory with `$uri/index.html` and `absolute_redirect off`, so `/rover/getting-started/` returns `getting-started/index.html`. A request without the trailing slash should redirect to the slash form. Add this before the SPA `location /` block:

```nginx
location = /rover {
  return 301 /rover/;
}

location /rover/ {
  try_files $uri $uri/index.html =404;
}

error_page 404 /rover/404.html;
```

The `/rover/` location must not fall back to the portal `/index.html`. A missing docs page should return the docs `404.html` with status 404.

If APISIX routes by path, send `/rover` and `/rover/*` to the same portal upstream as the rest of `x360aitech.com`. Do not strip the `/rover` prefix.

### Cache headers

Hashed files under `/rover/_astro/` can be cached for a long time:

```nginx
location /rover/_astro/ {
  add_header Cache-Control "public, max-age=31536000, immutable";
  try_files $uri =404;
}
```

HTML, `llms.txt`, `llms-full.txt`, `sitemap.xml`, and Markdown copies should revalidate:

```nginx
location ~ ^/rover/.*\.(html|txt|xml|md)$ {
  add_header Cache-Control "public, max-age=0, must-revalidate";
}
```

`/rover/index.html` is covered by the HTML rule when the request is `/rover/`.

### Root files the portal should update

The company site already publishes `https://x360aitech.com/llms.txt`, `robots.txt`, and `sitemap.xml`. Append the Rover entries. Do not replace those files.

- `website/integration/root-llms-snippet.txt` — add to `public/llms.txt`
- `website/integration/root-robots-snippet.txt` — add to `public/robots.txt`, including `Sitemap: https://x360aitech.com/rover/sitemap.xml`
- `website/integration/sitemap-index.xml` — optional index that lists the existing company sitemap and `https://x360aitech.com/rover/sitemap.xml`. If you publish this index, point the root robots `Sitemap` line at it and keep the existing `sitemap.xml` URL inside the index.

Docs `llms.txt` is served at `https://x360aitech.com/rover/llms.txt`.

## Local preview

```bash
npm run build
npx serve static
```

Because the build uses base `/rover`, open the files through a server that mounts `static` at `/rover`, or use `npm run lighthouse`, which does that.

## Checks

```bash
npm run check:links
npm run lighthouse
```
