/**
 * TRIM Center style collector for Codex.
 * Visits public pages in a real Chromium browser, archives loaded stylesheets,
 * CSS-referenced fonts/images, inline styles, computed tokens and screenshots.
 * No assumptions about the site's tech stack or visual identity are made.
 */
import { chromium, request as playwrightRequest } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const option = (key, fallback) => {
  const v = args.find(x => x.startsWith(`--${key}=`));
  return v ? v.slice(key.length + 3) : fallback;
};
const SOURCE = option('url', 'https://www.trimcenter.ru/');
const MAX_PAGES = Math.max(1, Math.min(250, Number(option('max-pages', 45)) || 45));
const OUTPUT = path.resolve(option('out', './output'));
const SCREENSHOTS = Math.max(0, Number(option('screenshots', 6)) || 0);
const ROOT = new URL(SOURCE);
const allowedHosts = new Set([ROOT.hostname, ROOT.hostname.replace(/^www\./, ''), `www.${ROOT.hostname.replace(/^www\./, '')}`]);
const dirs = {
  root: OUTPUT,
  styles: path.join(OUTPUT, 'styles'),
  assets: path.join(OUTPUT, 'assets'),
  pages: path.join(OUTPUT, 'pages'),
  screens: path.join(OUTPUT, 'screenshots'),
  entries: path.join(OUTPUT, 'entries'),
};
for (const d of Object.values(dirs)) await fs.mkdir(d, { recursive: true });

const sha = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);
const safe = s => (s || 'index').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 72) || 'index';
const slug = u => { const parsed = new URL(u); return safe((parsed.pathname.replace(/^\/+|\/+$/g, '') || 'home').replace(/\//g, '--')) + '-' + sha(parsed.pathname).slice(0, 5); };
const escapeCss = x => String(x).replace(/\*\//g, '* /').replace(/[\r\n]+/g, ' ');
const ignoreTypes = /\.(?:pdf|zip|rar|docx?|xlsx?|pptx?|jpe?g|png|gif|webp|svg|mp4|mp3|mov|woff2?|ttf|otf|eot)(?:$|[?#])/i;
function canonical(input, base = SOURCE) {
  try {
    const u = new URL(input, base);
    if (!/^https?:$/.test(u.protocol) || !allowedHosts.has(u.hostname) || ignoreTypes.test(u.href)) return null;
    u.hash = '';
    u.search = '';
    return u.href;
  } catch { return null; }
}
function resourceURL(input, base) {
  try {
    if (/^(?:data:|blob:|#|javascript:)/i.test(input)) return null;
    const u = new URL(input, base);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch { return null; }
}

const cssResponses = new Map();
const discoveredCss = new Set();
const downloadableAssets = new Map();
const cssInProgress = new Map();
const storedCss = new Map();
const fetchErrors = [];
let totalAssetBytes = 0;
const ASSET_LIMIT = 85 * 1024 * 1024;
const FILE_LIMIT = 15 * 1024 * 1024;

const api = await playwrightRequest.newContext({ userAgent: 'Mozilla/5.0 (compatible; StyleArchive/1.0)', ignoreHTTPSErrors: false, timeout: 18000 });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU', ignoreHTTPSErrors: false, deviceScaleFactor: 1 });
const page = await context.newPage();
const responseTasks = [];
page.on('response', r => {
  const url = r.url();
  if (r.request().resourceType() === 'stylesheet' || /\.css(?:[?#]|$)/i.test(url) || /text\/css/i.test(r.headers()['content-type'] || '')) {
    discoveredCss.add(url);
    responseTasks.push(r.body().then(b => { if (b.length < FILE_LIMIT) cssResponses.set(url, b.toString('utf8')); }).catch(() => {}));
  }
});

async function fetchBuffer(u) {
  const res = await api.get(u, { timeout: 18000, failOnStatusCode: false });
  if (!res.ok()) throw new Error(`HTTP ${res.status()}`);
  const data = await res.body();
  if (data.length > FILE_LIMIT) throw new Error('Resource > 15 MB');
  return { data, contentType: res.headers()['content-type'] || '' };
}
function getFileExtension(u, mime = '') {
  const ext = path.extname(new URL(u).pathname).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 8);
  if (ext && ext.length > 1) return ext;
  if (/woff2/i.test(mime)) return '.woff2';
  if (/woff/i.test(mime)) return '.woff';
  if (/font|ttf/i.test(mime)) return '.ttf';
  if (/svg/i.test(mime)) return '.svg';
  if (/png/i.test(mime)) return '.png';
  if (/jpe?g/i.test(mime)) return '.jpg';
  if (/webp/i.test(mime)) return '.webp';
  return '.bin';
}
async function saveAsset(u) {
  if (downloadableAssets.has(u)) return downloadableAssets.get(u);
  const pending = (async () => {
    if (totalAssetBytes >= ASSET_LIMIT) throw new Error('Asset budget exceeded');
    const { data, contentType } = await fetchBuffer(u);
    if (totalAssetBytes + data.length > ASSET_LIMIT) throw new Error('Asset budget exceeded');
    totalAssetBytes += data.length;
    const name = `${safe(path.basename(new URL(u).pathname).replace(/\.[a-zA-Z0-9]+$/, ''))}-${sha(u)}${getFileExtension(u, contentType)}`;
    await fs.writeFile(path.join(dirs.assets, name), data);
    return `../assets/${name}`;
  })().catch(e => { fetchErrors.push({ resource: u, error: e.message }); return u; });
  downloadableAssets.set(u, pending);
  return pending;
}
// Use stable file paths keyed by URL before resolving imports to prevent cycles.
async function saveCss(u) {
  if (cssInProgress.has(u)) return cssInProgress.get(u).name;
  const name = `sheet-${sha(u)}.css`;
  const pending = (async () => {
    let css;
    if (cssResponses.has(u)) css = cssResponses.get(u);
    else css = (await fetchBuffer(u)).data.toString('utf8');
    // Rewrite imported CSS files first; replace only the quoted URL span so media clauses survive.
    const imports = [...css.matchAll(/@import\s+(?:url\(\s*)?["']?([^\s"')]+)["']?\s*\)?/gi)];
    for (const m of imports) {
      const original = m[1];
      const abs = resourceURL(original, u);
      if (!abs) continue;
      const importedName = await saveCss(abs);
      // Restrict replacement to this @import statement.
      css = css.replace(m[0], m[0].replace(original, `./${importedName}`));
    }
    // Copy every font, icon and background referenced by CSS.
    const matches = [...css.matchAll(/url\(\s*(["']?)([^)'"\s]+)\1\s*\)/gi)];
    for (const m of matches) {
      const ref = m[2];
      if (ref.startsWith('./sheet-') && ref.endsWith('.css')) continue;
      const abs = resourceURL(ref, u);
      if (!abs) continue;
      const local = await saveAsset(abs);
      css = css.replace(m[0], `url("${local}")`);
    }
    await fs.writeFile(path.join(dirs.styles, name), `/* Source: ${escapeCss(u)} */\n${css}\n`);
    storedCss.set(u, name);
    return name;
  })().catch(e => {
    fetchErrors.push({ resource: u, error: e.message });
    return name;
  });
  cssInProgress.set(u, { name, pending });
  await pending;
  return name;
}

const snapshotScript = () => {
  const root = getComputedStyle(document.documentElement);
  const cssVariables = {};
  for (let i = 0; i < root.length; i++) {
    const key = root[i];
    if (key.startsWith('--')) cssVariables[key] = root.getPropertyValue(key).trim();
  }
  const selectors = ['body', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'a', 'button', 'input', 'textarea', 'select', 'header', 'nav', 'main', 'section', 'article', 'footer', '[class*=card]', '[class*=btn]', '[class*=button]', '[class*=tag]', '[class*=container]'];
  const props = ['color', 'backgroundColor', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'textTransform', 'borderRadius', 'borderColor', 'borderWidth', 'boxShadow', 'padding', 'margin', 'gap', 'display', 'maxWidth', 'width'];
  const elementStyles = {};
  for (const selector of selectors) {
    const found = [...document.querySelectorAll(selector)].slice(0, 7);
    elementStyles[selector] = found.map(el => {
      const s = getComputedStyle(el), attrs = {};
      for (const prop of props) attrs[prop] = s[prop];
      return { tag: el.tagName.toLowerCase(), classes: String(el.className?.baseVal ?? el.className ?? '').slice(0, 240), text: (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 120), style: attrs };
    });
  }
  const tallies = { color: {}, backgroundColor: {}, borderColor: {}, fontFamily: {}, fontSize: {}, fontWeight: {}, lineHeight: {}, borderRadius: {}, boxShadow: {}, gap: {}, padding: {} };
  const elementClasses = {};
  const add = (obj, val) => { if (val && val !== 'none' && val !== 'normal' && val !== 'auto' && val !== 'rgba(0, 0, 0, 0)' && val !== 'transparent') obj[val] = (obj[val] || 0) + 1; };
  for (const el of [...document.querySelectorAll('body *')].slice(0, 4500)) {
    if (el.getClientRects().length === 0) continue;
    const s = getComputedStyle(el);
    for (const prop of Object.keys(tallies)) add(tallies[prop], s[prop]);
    const classText = typeof el.className === 'string' ? el.className : el.getAttribute('class') || '';
    for (const cls of classText.trim().split(/\s+/).filter(Boolean)) elementClasses[cls] = (elementClasses[cls] || 0) + 1;
  }
  const stylesheetOrder = [...document.querySelectorAll('link[rel="stylesheet"]')].map(el => el.href);
  const sheetHrefs = [...document.styleSheets].map(s => s.href).filter(Boolean);
  const inlineStyle = [...document.querySelectorAll('style')].map(s => s.textContent || '').filter(Boolean);
  let adoptedCss = [];
  try { adoptedCss = [...(document.adoptedStyleSheets || [])].map(s => [...s.cssRules].map(r => r.cssText).join('\n')); } catch {}
  const linkedFonts = [...document.querySelectorAll('link[as="font"]')].map(e => e.href);
  const links = [...document.querySelectorAll('a[href]')].map(a => a.href).filter(Boolean);
  return { title: document.title, url: location.href, viewport: innerWidth, cssVariables, stylesheetOrder, sheetHrefs, inlineStyle, adoptedCss, linkedFonts, elementStyles, tallies, elementClasses, links };
};

const seeds = [
  '/', '/about', '/researches', '/research', '/projects', '/news', '/events', '/career', '/contacts', '/en',
];
const queue = [], queued = new Set(), visited = new Set(), snapshots = [], mobileSnapshots = [];
function enqueue(u) {
  const candidate = canonical(u);
  if (candidate && !queued.has(candidate)) { queue.push(candidate); queued.add(candidate); }
}
for (const s of seeds) enqueue(new URL(s, ROOT).href);
// Keep navigation links high priority; include article/detail pages as discovered.
function prioritize(links) {
  return [...new Set(links)].sort((a, b) => {
    const score = x => /\/(?:about|research|researches|projects|news|events|career|contacts)(?:\/|$)/.test(new URL(x).pathname) ? -2 : 0;
    return score(a) - score(b);
  });
}

console.log(`Scanning ${SOURCE} (up to ${MAX_PAGES} public pages) ...`);
while (queue.length && visited.size < MAX_PAGES) {
  const url = queue.shift();
  if (visited.has(url)) continue;
  visited.add(url);
  let status = 'ok';
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 28000 });
    if (response && response.status() >= 400) { console.log(`[skip HTTP ${response.status()}] ${url}`); continue; }
    await page.waitForTimeout(900);
    await page.evaluate(() => document.fonts?.ready).catch(() => {});
    const snapshot = await page.evaluate(snapshotScript);
    const localName = slug(url);
    const saved = { ...snapshot, links: undefined, inlineStyle: undefined, adoptedCss: undefined };
    await fs.writeFile(path.join(dirs.pages, `${localName}.json`), JSON.stringify(saved, null, 2));
    if (snapshot.inlineStyle.length || snapshot.adoptedCss.length) {
      const text = [...snapshot.inlineStyle, ...snapshot.adoptedCss].join('\n\n');
      await fs.writeFile(path.join(dirs.styles, `inline-${localName}.css`), `/* Inline styles on ${url} */\n${text}`);
    }
    snapshots.push({ ...snapshot, name: localName });
    for (const u of [...snapshot.stylesheetOrder, ...snapshot.sheetHrefs]) discoveredCss.add(u);
    if (snapshots.length <= SCREENSHOTS) {
      await page.screenshot({ path: path.join(dirs.screens, `${localName}-desktop.png`), animations: 'disabled' }).catch(() => {});
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(250);
      const mobile = await page.evaluate(snapshotScript);
      mobileSnapshots.push({ page: url, elementStyles: mobile.elementStyles, tallies: mobile.tallies });
      await page.screenshot({ path: path.join(dirs.screens, `${localName}-mobile.png`), animations: 'disabled' }).catch(() => {});
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    for (const next of prioritize(snapshot.links)) enqueue(next);
    console.log(`[${visited.size}/${MAX_PAGES}] ${url} — ${snapshot.title.slice(0, 65)}`);
  } catch (e) {
    status = e.message;
    fetchErrors.push({ resource: url, error: status });
    console.log(`[error] ${url}: ${status.slice(0, 110)}`);
  }
}
await Promise.allSettled(responseTasks);
console.log(`Saving ${discoveredCss.size} distinct CSS URLs ...`);
for (const u of discoveredCss) await saveCss(u);
for (const s of snapshots) for (const u of s.linkedFonts) {
  const abs = resourceURL(u, s.url); if (abs) await saveAsset(abs);
}
// Record every route's original stylesheet sequence in an importable file.
for (const s of snapshots) {
  const order = [...new Set([...s.stylesheetOrder, ...s.sheetHrefs])];
  const imports = order.filter(u => storedCss.has(u)).map(u => `@import url("../styles/${storedCss.get(u)}");`);
  const inline = `inline-${s.name}.css`;
  if (await fs.stat(path.join(dirs.styles, inline)).then(() => true).catch(() => false)) imports.push(`@import url("../styles/${inline}");`);
  await fs.writeFile(path.join(dirs.entries, `${s.name}.css`), `/* Route: ${escapeCss(s.url)} */\n${imports.join('\n')}\n`);
}
const allImports = [...storedCss.values()].map(name => `@import url("./${name}");`);
for (const s of snapshots) {
  const file = `inline-${s.name}.css`;
  if (await fs.stat(path.join(dirs.styles, file)).then(() => true).catch(() => false)) allImports.push(`@import url("./${file}");`);
}
await fs.writeFile(path.join(dirs.styles, 'trim-all.css'), `/* All styles encountered across scanned pages. Prefer /entries/<page>.css for route-specific cascade order. */\n${allImports.join('\n')}\n`);

function ranked(field, limit = 36) {
  const counts = new Map();
  for (const s of snapshots) for (const [val, count] of Object.entries(s.tallies[field] || {})) counts.set(val, (counts.get(val) || 0) + count);
  return [...counts].sort((a,b) => b[1] - a[1]).slice(0, limit).map(([value, count]) => ({ value, count }));
}
function normalizedColor(str) {
  if (/^#[0-9a-fA-F]{3,8}$/.test(str)) return str.toUpperCase();
  const m = str.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([.\d]+))?\s*\)$/);
  if (!m) return str;
  if (m[4] && Number(m[4]) !== 1) return str;
  return '#' + [m[1], m[2], m[3]].map(v => Number(v).toString(16).padStart(2,'0')).join('').toUpperCase();
}
const cssVars = {};
for (const s of snapshots) for (const [k,v] of Object.entries(s.cssVariables)) if (!(k in cssVars)) cssVars[k] = v;
const tokens = {
  source: SOURCE, scannedPages: snapshots.length, generatedAt: new Date().toISOString(),
  note: 'Values are measured, not inferred brand roles. Counts represent computed visible DOM nodes, not usage area.',
  originalCustomProperties: cssVars,
  color: ranked('color').map(x => ({ ...x, hex: normalizedColor(x.value) })),
  backgroundColor: ranked('backgroundColor').map(x => ({ ...x, hex: normalizedColor(x.value) })),
  borderColor: ranked('borderColor').map(x => ({ ...x, hex: normalizedColor(x.value) })),
  fontFamily: ranked('fontFamily'), fontSize: ranked('fontSize'), fontWeight: ranked('fontWeight'),
  lineHeight: ranked('lineHeight'), borderRadius: ranked('borderRadius'),
  boxShadow: ranked('boxShadow'), gap: ranked('gap'), padding: ranked('padding'),
};
await fs.writeFile(path.join(OUTPUT, 'tokens.json'), JSON.stringify(tokens, null, 2));
await fs.writeFile(path.join(OUTPUT, 'mobile-snapshots.json'), JSON.stringify(mobileSnapshots, null, 2));
const tokenLines = [
  '/* Auto-extracted from actual computed styles at trimcenter.ru. No guessed semantic roles. */',
  ':root {',
  ...Object.entries(cssVars).filter(([k]) => /^--[a-z\d_-]+$/i.test(k)).map(([k,v]) => `  ${k}: ${v};`),
  ...tokens.color.slice(0, 18).map((t,i) => `  --trim-text-color-${String(i+1).padStart(2,'0')}: ${t.value};`),
  ...tokens.backgroundColor.slice(0, 18).map((t,i) => `  --trim-background-${String(i+1).padStart(2,'0')}: ${t.value};`),
  ...tokens.fontFamily.slice(0, 6).map((t,i) => `  --trim-font-family-${String(i+1).padStart(2,'0')}: ${t.value};`),
  ...tokens.borderRadius.slice(0, 12).map((t,i) => `  --trim-border-radius-${String(i+1).padStart(2,'0')}: ${t.value};`),
  '}',
];
await fs.writeFile(path.join(OUTPUT, 'trim-tokens.css'), tokenLines.join('\n') + '\n');
const classCounts = new Map();
for (const s of snapshots) for (const [cls,count] of Object.entries(s.elementClasses)) classCounts.set(cls, (classCounts.get(cls) || 0)+count);
await fs.writeFile(path.join(OUTPUT, 'class-catalog.json'), JSON.stringify([...classCounts].sort((a,b)=>b[1]-a[1]).map(([className, count])=>({className,count})), null, 2));
const summary = {
  source: SOURCE, date: new Date().toISOString(), requestedMaxPages: MAX_PAGES,
  visited: visited.size, measured: snapshots.length,
  routeEntries: snapshots.map(s => ({ url:s.url, page:s.title, css:`entries/${s.name}.css`, computed:`pages/${s.name}.json` })),
  originalStylesheets: [...storedCss.entries()].map(([url, file]) => ({ url, file: `styles/${file}` })),
  cssFiles: storedCss.size, downloadedAssets: downloadableAssets.size, assetBytes: totalAssetBytes,
  screenshots: Math.min(SCREENSHOTS,snapshots.length) * 2,
  warnings: fetchErrors,
};
await fs.writeFile(path.join(OUTPUT, 'manifest.json'), JSON.stringify(summary, null, 2));
const mainTitle = s => s?.elementStyles?.h1?.[0]?.style || {};
const bodyStyle = snapshots[0]?.elementStyles?.body?.[0]?.style || {};
const firstH1 = mainTitle(snapshots[0]);
const table = (items, n=10) => items.slice(0,n).map(i => `| \`${i.value.replaceAll('|','\\|')}\` | ${i.count} |`).join('\n');
const designMd = `# TRIM Center — extracted design system\n\n> Source: ${SOURCE}\n> Extraction: ${new Date().toISOString()} | ${snapshots.length} pages | ${storedCss.size} original CSS files.\n> These are measurements of the **real pages**. Any source code not loaded in the scanned pages cannot be captured.\n\n## Base style measured on the homepage\n\n- **Body font:** ${bodyStyle.fontFamily || '(not available)'}\n- **Body font size:** ${bodyStyle.fontSize || '(not available)'}\n- **Body color:** ${bodyStyle.color || '(not available)'}\n- **Body background:** ${bodyStyle.backgroundColor || '(not available)'}\n- **H1 font:** ${firstH1.fontFamily || '(not available)'}\n- **H1 size / weight / line-height:** ${firstH1.fontSize || '—'} / ${firstH1.fontWeight || '—'} / ${firstH1.lineHeight || '—'}\n\n## Frequently used text colors\n\n| Computed color | Count |\n|---|---:|\n${table(tokens.color)}\n\n## Frequently used backgrounds\n\n| Computed color | Count |\n|---|---:|\n${table(tokens.backgroundColor)}\n\n## Fonts\n\n| Family | Count |\n|---|---:|\n${table(tokens.fontFamily)}\n\n## Type sizes\n\n| Font size | Count |\n|---|---:|\n${table(tokens.fontSize)}\n\n## Border radii\n\n| Radius | Count |\n|---|---:|\n${table(tokens.borderRadius)}\n\n## Source files / usage\n\n- **Original CSS:** \`styles/*.css\` — archived stylesheets, including CSS-referenced fonts/images under \`assets/\`.\n- **Aggregate CSS:** \`styles/trim-all.css\` — for inspection; potential selector conflicts across separate routes.\n- **Page-specific CSS:** \`entries/*.css\` — preserves discovered link order for each route.\n- **Original CSS custom properties and measured tokens:** \`trim-tokens.css\`, \`tokens.json\`.\n- **Actual styles per element:** \`pages/*.json\` (e.g. \`h1\`, \`button\`, \`nav\`, \`a\`, \`article\`).\n- **Layout references:** \`screenshots/*.png\` (desktop 1440 and mobile 390 widths).\n- **DOM class list:** \`class-catalog.json\`.\n- **Extraction status and URLs:** \`manifest.json\`.\n\n## Codex rules\n\n1. Use values from \`tokens.json\` and actual examples in \`pages/\`, not guessed colors or fonts.\n2. For the homepage inspect desktop/mobile screenshots and original styles first.\n3. The original CSS is coupled to the source website's HTML class names and may not render a new app unchanged; adapt only the necessary selectors into your component styles.\n4. Prefer a scoped design system for your own new markup; do not blindly load all original styles into unrelated React/Tailwind components.\n5. Respect licensing/permission requirements for third-party fonts, logos and distinctive artwork.\n`;
await fs.writeFile(path.join(OUTPUT, 'DESIGN.md'), designMd);
await browser.close();
await api.dispose();
console.log(`\nCompleted. Pages: ${snapshots.length}; CSS: ${storedCss.size}; Assets: ${downloadableAssets.size}`);
console.log(`Your Codex design brief: ${path.join(OUTPUT,'DESIGN.md')}`);
if (fetchErrors.length) console.log(`Warnings: ${fetchErrors.length}; see manifest.json`);
if (!snapshots.length) process.exitCode = 1;
