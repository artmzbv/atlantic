import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import { chartWorkbookData } from './chartWorkbookData';
import { TEMPLATES, renderTemplate } from './templates';
import { baseContent } from './countryContent';
import listing from '../data/countries/list.json';

let canvasMock;
beforeAll(() => { canvasMock = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null); });
afterAll(() => canvasMock.mockRestore());

const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const CX = 'http://schemas.microsoft.com/office/drawing/2014/chartex';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const X = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const doc = xml => new DOMParser().parseFromString(xml, 'application/xml');
const part = (source, target) => path.posix.normalize(path.posix.join(path.posix.dirname(source), target));
const relPath = source => path.posix.join(path.posix.dirname(source), '_rels', path.posix.basename(source) + '.rels');
const bytesOf = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = reject;
  reader.readAsArrayBuffer(blob);
});

test('builds editable two-level category tables while retaining zeros and explicit empty series names', () => {
  const input = { categories: ['Ресурсы', 'Использование', 'Ресурсы', 'Использование'],
    series: [{ name: '', values: [0, -2, null, 3.14] }] };
  const before = JSON.stringify(input);
  const plan = chartWorkbookData(input, { multiLevel: true });
  expect(plan.headers).toEqual(['Группа', 'Категория', '']);
  expect(plan.rows.map(row => row[0])).toEqual(['\u00a0', '\u00a0', '\u00a0\u00a0', '\u00a0\u00a0']);
  expect(plan.rows.map(row => row[2])).toEqual([0, -2, null, 3.14]);
  expect(plan.series[0].valuesFormula).toBe("'data'!$C$2:$C$5");
  expect(plan.categoryFormula).toBe("'data'!$A$2:$B$5");
  expect(JSON.stringify(input)).toBe(before);
});

test.each([[0, 'VNM'], [1, 'USA']])('exports editable GDP and clean, formula-consistent workbooks in template %i for %s', async (templateIndex, code) => {
  const country = { ...listing.find(item => item.code === code), ...require('../data/countries/' + code + '.json') };
  const template = TEMPLATES[templateIndex];
  const originalFetch = global.fetch;
  global.fetch = jest.fn(async url => {
    const buffer = fs.readFileSync(path.resolve(__dirname, '../../public', String(url).replace(/^\/+/, '')));
    return { ok: true, arrayBuffer: async () => Uint8Array.from(buffer).buffer };
  });
  try {
    const zip = await JSZip.loadAsync(await bytesOf(await renderTemplate(country, baseContent(country), template)));
    const slidePath = 'ppt/slides/slide2.xml';
    const slide = doc(await zip.file(slidePath).async('string'));
    if (template.id === 'template_3') {
      const shapeText = name => [...slide.getElementsByTagNameNS(P, 'sp')]
        .find(node => node.getElementsByTagNameNS(P, 'cNvPr')[0]?.getAttribute('name') === name)?.textContent;
      expect(shapeText('gdp_structure_headline')).toBe('Обрабатывающая промышленность формирует 9,5% ВВП');
      expect(shapeText('gdp_str_year')).toBe('Структура добавленной стоимости, % ВВП');
    }
    for (const slideFile of Object.keys(zip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))) {
      const slideDoc = doc(await zip.file(slideFile).async('string'));
      for (const color of [...slideDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/main', 'srgbClr')]) {
        expect(color.getAttribute('val')).toMatch(/^[0-9a-fA-F]{6}$/);
      }
    }
    const frame = [...slide.getElementsByTagNameNS(P, 'graphicFrame')].find(node =>
      node.getElementsByTagNameNS(P, 'cNvPr')[0]?.getAttribute('name') === 'gdp_structure_treemap');
    expect(frame).toBeDefined();
    expect([...slide.getElementsByTagNameNS(P, 'cNvPr')].filter(node => /^gdp_structure_treemap[ _](?:cell|label)/.test(node.getAttribute('name') || ''))).toHaveLength(0);
    const slideRels = doc(await zip.file(relPath(slidePath)).async('string'));
    const rid = frame.getElementsByTagNameNS(CX, 'chart')[0].getAttributeNS(R, 'id');
    const relation = [...slideRels.getElementsByTagNameNS('http://schemas.openxmlformats.org/package/2006/relationships', 'Relationship')].find(node => node.getAttribute('Id') === rid);
    const chartPath = part(slidePath, relation.getAttribute('Target'));
    const chart = doc(await zip.file(chartPath).async('string'));
    const values = [...chart.getElementsByTagNameNS(CX, 'numDim')[0].getElementsByTagNameNS(CX, 'pt')].map(node => Number(node.textContent));
    expect(values).toEqual(country.charts['p1-gdp_structure_treemap'].nodes.map(node => node.value));
    expect([...chart.getElementsByTagNameNS(CX, 'f')].every(node => node.getAttribute('dir') === 'col')).toBe(true);
    expect(chart.getElementsByTagNameNS(CX, 'numFmt')[0].getAttribute('formatCode')).toBe('0,0%');

    const workbooks = new Set();
    let agroChecked = false;
    for (const name of Object.keys(zip.files).filter(name => /^ppt\/charts\/[^/]+\.xml$/.test(name))) {
      const chartDoc = doc(await zip.file(name).async('string'));
      const external = chartDoc.getElementsByTagNameNS(C, 'externalData')[0] || chartDoc.getElementsByTagNameNS(CX, 'externalData')[0];
      if (!external) continue;
      const chartRels = doc(await zip.file(relPath(name)).async('string'));
      const target = [...chartRels.getElementsByTagNameNS('http://schemas.openxmlformats.org/package/2006/relationships', 'Relationship')].find(node => node.getAttribute('Id') === external.getAttributeNS(R, 'id'));
      const workbookPath = part(name, target.getAttribute('Target'));
      if (!/_data\.xlsx$/.test(workbookPath)) continue;
      expect(target.getAttribute('TargetMode')).not.toBe('External');
      expect(workbooks.has(workbookPath)).toBe(false);
      workbooks.add(workbookPath);
      const workbook = await JSZip.loadAsync(await zip.file(workbookPath).async('arraybuffer'));
      expect(Object.keys(workbook.files).filter(name => /^xl\/tables\/.*\.xml$/.test(name))).toHaveLength(0);
      const sheet = doc(await workbook.file('xl/worksheets/sheet1.xml').async('string'));
      expect(sheet.getElementsByTagNameNS(X, 'tableParts')).toHaveLength(0);
      for (const formula of [...chartDoc.getElementsByTagNameNS(C, 'f')]) expect(formula.textContent).toMatch(/^'data'!/);
      const multi = chartDoc.getElementsByTagNameNS(C, 'multiLvlStrRef')[0];
      if (multi) {
        agroChecked = true;
        expect(multi.getElementsByTagNameNS(C, 'f')[0].textContent).toMatch(/^'data'!\$A\$2:\$B\$/);
        const groups = [...sheet.getElementsByTagNameNS(X, 'c')].filter(node => /^A(?:[2-9]|[1-9]\d+)$/.test(node.getAttribute('r')));
        expect(new Set(groups.map(node => node.textContent)).size).toBe(5);
        if (template.id === 'template_3') {
          const categories = ['5', '4', '3', '2', '1'];
          expect(groups.map(node => node.textContent)).toEqual(categories.flatMap(value => [value, value]));
          const levels = [...multi.getElementsByTagNameNS(C, 'lvl')];
          expect([...levels[0].getElementsByTagNameNS(C, 'v')].map(node => node.textContent))
            .toEqual(Array.from({ length: 5 }, () => ['Ресурсы', 'Использование']).flat());
          expect([...levels[1].getElementsByTagNameNS(C, 'v')].map(node => node.textContent)).toEqual(categories);
        }
        const firstValueFormula = chartDoc.getElementsByTagNameNS(C, 'val')[0].getElementsByTagNameNS(C, 'f')[0].textContent;
        expect(firstValueFormula).toMatch(/^'data'!\$C\$/);
      }
      if (name === chartPath) {
        const cells = [...sheet.getElementsByTagNameNS(X, 'c')].filter(node => /^C(?:[2-9]|[1-9]\d+)$/.test(node.getAttribute('r')));
        expect(cells.map(node => Number(node.textContent))).toEqual(values);
        expect(cells.every(node => node.hasAttribute('s'))).toBe(true);
      }
    }
    expect(agroChecked).toBe(true);
  } finally {
    global.fetch = originalFetch;
  }
}, 120000);
