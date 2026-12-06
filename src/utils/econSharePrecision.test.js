import JSZip from 'jszip';
import { exportTemplate } from './exportPptx';
import { layoutTreemap, treemapPercent, treemapWordLabel, treemapCellPresentation } from './sheetChart';

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const originalFetch = global.fetch;
let canvas;
const unzip = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => JSZip.loadAsync(reader.result).then(resolve, reject);
  reader.onerror = () => reject(reader.error);
  reader.readAsArrayBuffer(blob);
});

beforeAll(() => { canvas = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); });
afterEach(() => { global.fetch = originalFetch; });
afterAll(() => { canvas.mockRestore(); });

test('uses one decimal only for the opted-in economy shares and keeps zero concise', () => {
  expect(treemapPercent(.122, 1)).toBe('12,2%');
  expect(treemapPercent(.743, 1)).toBe('74,3%');
  expect(treemapPercent(0, 1)).toBe('0%');
  expect(treemapPercent(.122)).toBe('12%');
  const placed = layoutTreemap([
    { path: ['Услуги', 'Торговля'], value: .122 }, { path: ['Услуги', 'Прочие'], value: .621 },
    { path: ['Нулевая отрасль'], value: 0 },
  ], 480, 200, 'none', 1);
  expect(placed.cells).toHaveLength(2);
  expect(treemapPercent(placed.groups[0].value, placed.groups[0].sharePrecision)).toBe('74,3%');
  const cell = { ...placed.cells[0], value: .122, rect: { x: 0, y: 0, w: 240, h: 100 } };
  expect(treemapCellPresentation(cell).percent).toBe('12,2%');
  expect(treemapWordLabel(cell, { fontSize: 10, padX: 3, padY: 3, step: 12 }).lines.join(' ')).toContain('12,2%');
});

test.each([
  { id: 'p1-gdp_structure_treemap', precision: 1, expected: '12,2%' },
  { id: 'p1-debt_treemap', precision: undefined, expected: '12%' },
])('exports $id manual labels with the selected precision', async ({ id, precision, expected }) => {
  const zip = new JSZip();
  const prefix = id.slice(3);
  zip.file('ppt/presentation.xml', `<p:presentation xmlns:p="${P}" xmlns:r="${R}"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>`);
  zip.file('ppt/_rels/presentation.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/slide" Target="slides/slide1.xml"/></Relationships>`);
  zip.file('ppt/slides/slide1.xml', `<p:sld xmlns:p="${P}" xmlns:a="${A}" xmlns:r="${R}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="${prefix}_cell_1"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/></p:sp></p:spTree></p:cSld></p:sld>`);
  zip.file('ppt/slides/_rels/slide1.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>');
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => bytes }));
  const layout = { sheets: [{ index: 1, elements: [] }], manualTreemaps: [{ id, page: 1, box: [0, 0, 480, 200], namePrefix: prefix, cellNames: [`${prefix}_cell_1`] }] };
  const blob = await exportTemplate({ code: 'BRN', charts: { [id]: { econSharePrecision: precision, nodes: [
    { path: ['Отрасль А'], value: .122, color: '#4190CB' }, { path: ['Отрасль Б'], value: .878, color: '#80B5DC' },
  ] } } }, '/test.pptx', layout);
  const result = await unzip(blob);
  const doc = new DOMParser().parseFromString(await result.file('ppt/slides/slide1.xml').async('string'), 'application/xml');
  const text = Array.from(doc.getElementsByTagNameNS(A, 't')).map(node => node.textContent).join(' ');
  expect(text).toContain(expected);
  if (precision === 1) expect(text).toContain('87,8%');
  else expect(text).not.toContain('12,2%');
});
