const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const babel = require('@babel/core');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '..');
const originalLoader = Module._extensions['.js'];
Module._extensions['.js'] = (module, filename) => {
  if (!filename.startsWith(path.join(root, 'src') + path.sep)) return originalLoader(module, filename);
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
  if (!file.startsWith(publicRoot + path.sep)) throw new Error(`Недопустимый путь ресурса: ${url}`);
  if (!fs.existsSync(file)) return { ok: false, status: 404 };
  const buffer = fs.readFileSync(file);
  return { ok: true, arrayBuffer: async () => Uint8Array.from(buffer).buffer };
};

const { baseContent } = require('../src/utils/countryContent');
const { TEMPLATES, renderTemplate, exportCountryTemplates, countryTemplatesFileName } = require('../src/utils/templates');
const listing = require('../src/data/countries/list.json');

const loadCountry = (code) => {
  const entry = listing.find(country => country.code === code);
  if (!entry) throw new Error(`Неизвестная страна: ${code}`);
  const file = path.join(root, 'src/data/countries', `${code}.json`);
  const content = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  return { ...entry, ...content, data: { ...entry, ...(content.data || {}) } };
};

async function main() {
  const args = process.argv.slice(2);
  const activeChoices = TEMPLATES.map((template) => template.id.replace(/^template_/, ''));
  if (!args.length || args.includes('--help')) {
    console.log(`node scripts/export_pptx.cjs КОД [--out файл] [--template both|${activeChoices.join('|')}]`);
    return;
  }
  const country = loadCountry(args[0].toUpperCase());
  const option = (key, fallback) => args.includes(key) ? args[args.indexOf(key) + 1] : fallback;
  const choice = option('--template', TEMPLATES.length === 1 ? activeChoices[0] : 'both');
  if (!['both', ...activeChoices].includes(choice)) throw new Error(`Доступные шаблоны: both, ${activeChoices.join(', ')}`);
  const content = baseContent(country);
  const template = choice === 'both' ? null : TEMPLATES.find((entry) => entry.id === `template_${choice}`);
  const fileName = template ? `${country.name}_${template.id}.pptx` : countryTemplatesFileName(country);
  const output = path.resolve(option('--out', path.join(root, fileName)));
  const blob = template
    ? await renderTemplate(country, content, template)
    : await exportCountryTemplates({ country, content });
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, Buffer.from(await blob.arrayBuffer()));
  console.log(`Готово: ${output}`);
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { loadCountry, main };
