// Batch export through the same coverage and PPTX code used by the dashboard.
const fs = require('fs');
const path = require('path');
const Module = require('module');
const babel = require('@babel/core');
const { JSDOM } = require('jsdom');
const root = path.resolve(__dirname, '..');
const sourceRoot = path.join(root, 'src') + path.sep;
const originalLoader = Module._extensions['.js'];
Module._extensions['.js'] = (module, filename) => {
  if (!filename.startsWith(sourceRoot)) return originalLoader(module, filename);
  const { code } = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
    filename, babelrc: false, configFile: false,
    plugins: ['@babel/plugin-transform-modules-commonjs'],
  });
  module._compile(code, filename);
};
const dom = new JSDOM('');
global.DOMParser = dom.window.DOMParser;
global.XMLSerializer = dom.window.XMLSerializer;
process.env.PUBLIC_URL = '';
global.fetch = async (url) => {
  const publicRoot = path.join(root, 'public');
  const file = path.resolve(publicRoot, String(url).replace(/^\/+/, ''));
  if (!file.startsWith(publicRoot + path.sep)) throw new Error(`Invalid asset path: ${url}`);
  const buffer = fs.readFileSync(file);
  return { ok: true, arrayBuffer: async () => Uint8Array.from(buffer).buffer };
};
const { fillStats } = require('../src/utils/coverage');
const { buildContent } = require('../src/utils/content');
const bindings = require('../src/data/bindings').default;
const { exportSheet } = require('../src/utils/exportPptx');
const list = require('../src/data/countries/list.json');
const countries = list.map(country => {
  const file = path.join(root, 'src/data/countries', `${country.code}.json`);
  const content = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  return { ...country, ...content, data: { ...country, ...(content.data || {}) },
    sheet3: content.sheet3 || 2 };
});
const complete = fillStats(countries).filter(country => country.percent === 100);

async function main() {
  if (process.argv.includes('--list')) {
    console.log(JSON.stringify(complete.map(({ code, name }) => ({ code, name })), null, 2));
    return;
  }
  const output = process.argv[2];
  if (!output) throw new Error('Usage: node scripts/export_complete.cjs OUTPUT_FOLDER');
  fs.mkdirSync(output, { recursive: true });
  for (const [index, entry] of complete.entries()) {
    const country = countries.find(item => item.code === entry.code);
    const content = buildContent(country, bindings);
    const blob = await exportSheet({ ...country, ...content }, '/sheet/template.pptx');
    const filename = path.join(output, `${country.name}_лист.pptx`);
    fs.writeFileSync(filename, Buffer.from(await blob.arrayBuffer()), { flag: 'wx' });
    console.log(`${index + 1}/${complete.length} ${country.name}`);
  }
  console.log(`DONE ${complete.length} PPTX: ${path.resolve(output)}`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
