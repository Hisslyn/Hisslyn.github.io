// npm run build [filter]
//
// 1. Copies the shared markup in src/partials/ into every page, between its markers:
//      <!-- partial:header --> ... <!-- /partial:header -->
//    Links to the current page get aria-current="page".
// 2. Minifies every .css and .js under src/ into a .min file next to it.
//    fonts.css is merged into styles.min.css.
//
// With a filter, only files whose path contains it are minified (npm run build -- chess).
import { readFileSync, writeFileSync, readdirSync, renameSync, existsSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import CleanCSS from 'clean-css';
import { minify } from 'terser';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const filter = process.argv[2] ?? '';
const read = f => readFileSync(join(root, f), 'utf8');
const write = (f, text) => {
  const path = join(root, f);
  if (existsSync(path) && readFileSync(path, 'utf8') === text) return false;
  writeFileSync(path + '.tmp', text);
  renameSync(path + '.tmp', path);
  return true;
};
const walk = dir => readdirSync(join(root, dir), { withFileTypes: true })
  .flatMap(e => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

const partials = Object.fromEntries(readdirSync(join(root, 'src/partials'))
  .filter(f => f.endsWith('.html'))
  .map(f => [basename(f, '.html'), read(join('src/partials', f)).trim()]));

let failed = false;
let changed = 0;

for (const page of walk('src/pages').filter(f => f.endsWith('.html'))) {
  const here = basename(page);
  const html = read(page).replace(
    /([ \t]*)<!-- partial:(\w+) -->[\s\S]*?<!-- \/partial:\2 -->/g,
    (match, indent, name) => {
      if (!partials[name]) {
        console.error(`${page}: there is no src/partials/${name}.html`);
        failed = true;
        return match;
      }
      const body = partials[name].replaceAll(`href="${here}"`, `href="${here}" aria-current="page"`);
      return `${indent}<!-- partial:${name} -->\n${body.replace(/^(?=.)/gm, indent)}\n${indent}<!-- /partial:${name} -->`;
    });
  if (write(page, html)) changed++;
}

const sources = walk('src').filter(f => /\.(css|js)$/.test(f) && !/\.min\./.test(f) && f.includes(filter));

await Promise.all(sources.map(async file => {
  if (file === join('src', 'css', 'fonts.css')) return;
  const out = file.replace(/\.(css|js)$/, '.min.$1');
  let code;
  if (file.endsWith('.css')) {
    const css = (file === join('src', 'css', 'styles.css') ? read(join('src', 'css', 'fonts.css')) : '') + read(file);
    const result = new CleanCSS({ level: 1, rebase: false }).minify(css);
    if (result.errors.length || result.warnings.length) {
      console.error(file, [...result.errors, ...result.warnings].join('\n'));
      failed = true;
    }
    code = result.styles;
  } else {
    try {
      code = (await minify(read(file), { compress: true, mangle: true, module: /^\s*(import|export)\s/m.test(read(file)) })).code;
    } catch (e) {
      console.error(`${file}:${e.line}:${e.col} ${e.message}`);
      failed = true;
      return;
    }
  }
  if (write(out, code)) changed++;
}));

console.log(`${sources.length} sources, ${changed} files changed`);
process.exit(failed ? 1 : 0);
