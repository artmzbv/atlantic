import fs from 'fs';
import path from 'path';
import vm from 'vm';

const sourceFile = path.resolve(__dirname, '../../scripts/export_pptx.cjs');
const fixture = (templates, args = []) => {
  const output = { arrayBuffer: async () => new Uint8Array([1]).buffer };
  const registry = { TEMPLATES: templates, renderTemplate: jest.fn(async () => output),
    exportCountryTemplates: jest.fn(async () => output), countryTemplatesFileName: () => 'country.zip' };
  const files = { existsSync: () => false, mkdirSync: jest.fn(), writeFileSync: jest.fn() };
  const module = { exports: {} };
  const modules = { 'node:fs': files, 'node:path': path, 'node:module': { _extensions: { '.js': jest.fn() } },
    '@babel/core': {}, jsdom: { JSDOM: class { constructor() { this.window = {}; } } },
    '../src/utils/templates': registry, '../src/utils/countryContent': { baseContent: () => ({}) },
    '../src/data/countries/list.json': [{ code: 'VNM', name: 'Вьетнам' }] };
  const require = (id) => modules[id];
  vm.runInNewContext(fs.readFileSync(sourceFile, 'utf8'), { require, module, __dirname: path.dirname(sourceFile),
    process: { argv: ['node', sourceFile, 'VNM', ...args], env: {} }, global: {}, console: { log: jest.fn() }, Buffer, Uint8Array });
  return { registry, files, run: module.exports.main };
};

test('CLI defaults to the single active PPTX and rejects inactive template one before writing', async () => {
  const templates = [{ id: 'template_3' }];
  const direct = fixture(templates);
  await direct.run();
  expect(direct.registry.renderTemplate).toHaveBeenCalledTimes(1);
  expect(direct.files.writeFileSync.mock.calls[0][0]).toMatch(/Вьетнам_template_3\.pptx$/);
  const inactive = fixture(templates, ['--template', '1']);
  await expect(inactive.run()).rejects.toThrow('Доступные шаблоны: both, 3');
  expect(inactive.registry.renderTemplate).not.toHaveBeenCalled();
  expect(inactive.files.writeFileSync).not.toHaveBeenCalled();
});

test('CLI preserves active-template ZIP export and the restored two-template default', async () => {
  for (const [templates, args] of [[[{ id: 'template_3' }], ['--template', 'both']],
    [[{ id: 'template_1' }, { id: 'template_3' }], []]]) {
    const item = fixture(templates, args);
    await item.run();
    expect(item.registry.exportCountryTemplates).toHaveBeenCalledTimes(1);
    expect(item.registry.renderTemplate).not.toHaveBeenCalled();
    expect(item.files.writeFileSync.mock.calls[0][0]).toMatch(/country\.zip$/);
  }
});
