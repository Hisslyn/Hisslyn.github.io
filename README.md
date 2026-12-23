# Hisslyn.github.io

Personal portfolio website for Azat Yeranosyan, hosted on GitHub Pages at [hisslyn.github.io](https://hisslyn.github.io).

Built with plain HTML, CSS, and vanilla JavaScript — no frameworks.

## Pages

| Page | Description |
|------|-------------|
| `index.html` | Home: a WebGL point-cloud sculpture that changes shape as you scroll |
| `projects.html` | Six projects, shown through their own data |
| `riotproject.html` | The 11-table schema behind the Riot Games data pipeline |
| `chess.html` | Chess against an engine written for this site |
| `cv.html` | CV on a timeline, prints to one page |
| `contactme.html` | Contact form (Formspree) |
| `translate.html` | Translation requests in English, Russian and Armenian |
| `submitted-translate.html` | Translation request confirmation |
| `merch.html` | Merchandise drawings, nothing for sale |
| `anonymous.html` | Imageboard-style joke page |
| `secret.html` | Easter-egg password page |
| `timer.html` | Two-bar countdown timer, reached from the secret page |
| `universe/` | 3D solar-system version of the site navigation (Three.js) |
| `404.html` | Suggests the closest page to a missing address |

## Structure

```
index.html        Redirect to src/pages/index.html
src/
  pages/          HTML pages
  partials/       Shared head, header and footer, copied into each page by the build
  css/            styles.css (shared), fonts.css, components/ (per-page styles)
  js/             One script per feature
universe/         3D scene and its portal page, edited directly and not minified
assets/           Audio, chess pieces, fonts, icons, images
data/             Translations (en, ru, hy) and the audio playlist
tools/            build.mjs, and check-site.py, the link and CSP checker
```

## Build

Copies the partials into the pages and minifies CSS and JS with `clean-css` and `terser`. Run after every change under `src/`:

```bash
npm install
npm run build
```

Pages load `.min.css` and `.min.js`, never the source files. To check for broken links and missing CSP tags, run `npm run check:site`.

## Deployment

Served automatically via GitHub Pages from the `main` branch. The root `index.html` is a redirect shim that sends visitors to `src/pages/index.html`.
