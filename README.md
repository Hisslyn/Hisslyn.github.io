# Hisslyn.github.io

Personal portfolio website for Azat Yeranosyan, hosted on GitHub Pages at [hisslyn.github.io](https://hisslyn.github.io).

Built with plain HTML, CSS, and vanilla JavaScript — no frameworks.

## Pages

| Page | Description |
|------|-------------|
| `index.html` | Landing / welcome page |
| `cv.html` | CV and resume |
| `projects.html` | Projects showcase |
| `riotproject.html` | League of Legends summoner lookup (form only, not connected yet) |
| `merch.html` | Merchandise page (coming soon) |
| `translate.html` | Translation services — dynamic pricing, multi-block requests, multilingual UI (EN/RU/HY) |
| `contactme.html` | Contact form (Formspree) |
| `submitted-translate.html` | Translation request confirmation page |
| `anonymous.html` | Imageboard-style joke page |
| `secret.html` | Easter-egg password page |
| `timer.html` | Two-bar countdown timer, reached from the secret page |
| `universe/` | 3D solar-system version of the site navigation (Three.js) |

## Structure

```
index.html        Redirect to src/pages/index.html
src/
  pages/          HTML pages
  css/            styles.css (dark theme), fonts.css, components/ (per-page styles)
  js/             One script per feature: audio, drawer, lang, secret, timer
universe/         3D scene and its portal page, edited directly and not minified
assets/           Audio, fonts, icons, images
data/             Translations (en, ru, hy) and the audio playlist
tools/            check-site.py, the link and CSP checker
```

## Build

Minifies CSS and JS using `clean-css-cli` and `terser`. Run after every source change:

```bash
npm install
npm run build
```

Pages load `.min.css` and `.min.js` — never source files directly. To check for broken links and missing CSP tags, run `npm run check:site`.

## Deployment

Served automatically via GitHub Pages from the `main` branch. The root `index.html` is a redirect shim that sends visitors to `src/pages/index.html`.
