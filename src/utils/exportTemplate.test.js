import JSZip from 'jszip';
import { exportTemplate } from './exportPptx';

const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const originalFetch = global.fetch;
const parse = (value) => new DOMParser().parseFromString(value, 'application/xml');
const shape = (id, name, text, x = 1000) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="1000"/><a:ext cx="1000000" cy="100000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr sz="800"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
const blobToBuffer = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsArrayBuffer(blob);
});
const unzip = async (blob) => JSZip.loadAsync(await blobToBuffer(blob));
const byName = (doc, name) => Array.from(doc.getElementsByTagNameNS(P, 'sp'))
  .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]?.getAttribute('name') === name);
const shapeText = (doc, name) => Array.from(byName(doc, name).getElementsByTagNameNS(A, 't'))
  .map((node) => node.textContent).join('');

const fixture = async (suffix = '') => {
  const zip = new JSZip();
  zip.file('ppt/presentation.xml', `<p:presentation xmlns:p="${P}" xmlns:r="${R}"><p:sldIdLst>${[1, 2, 3].map((page) => `<p:sldId id="${255 + page}" r:id="rId${page}"/>`).join('')}</p:sldIdLst></p:presentation>`);
  zip.file('ppt/_rels/presentation.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[1, 2, 3].map((page) => `<Relationship Id="rId${page}" Type="${R}/slide" Target="slides/slide${page}.xml"/>`).join('')}</Relationships>`);
  const layout = { sheets: [], manualTreemaps: [{
    id: 'p1-gdp_structure_treemap', page: 2, box: [10, 50, 200, 100],
    namePrefix: 'gdp_structure_treemap',
    cellNames: ['gdp_structure_treemap cell 1'], labelNames: ['gdp_structure_treemap label 1'],
  }] };
  for (const page of [1, 2, 3]) {
    const manual = page === 2
      ? shape(8, 'gdp_structure_treemap cell 1', '') + shape(9, 'gdp_structure_treemap label 1', 'GHANA LABEL') : '';
    zip.file(`ppt/slides/slide${page}.xml`, `<p:sld xmlns:p="${P}" xmlns:a="${A}" xmlns:r="${R}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shape(2, `title${suffix}`, 'Ghana')}${shape(3, `value${suffix}`, 'Ghana value', 1000 + page)}${shape(4, 'new_title', 'Rubric')}${shape(5, 'new_body', 'GHANA DATA')}${manual}</p:spTree></p:cSld></p:sld>`);
    zip.file(`ppt/slides/_rels/slide${page}.xml.rels`, '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>');
    layout.sheets.push({ index: page, slide: page, elements: [
      { id: 'p1-title', name: `title${suffix}`, nameIndex: 1, structural: false, kind: 'text', box: [0, 0, 200, 20] },
      { id: 'p1-pop', name: `value${suffix}`, nameIndex: 1, structural: false, kind: 'text', box: [0, 0, 100, 20] },
      { id: `p${page}-new_title`, name: 'new_title', nameIndex: 1, structural: true, kind: 'text', box: [0, 0, 100, 20] },
      { id: `p${page}-new_body`, name: 'new_body', nameIndex: 1, structural: false, kind: 'text', box: [0, 0, 100, 20] },
      ...(page === 2 ? [
        { id: 'p2-gdp_structure_treemap cell 1', name: 'gdp_structure_treemap cell 1', structural: true, kind: 'shape', box: [10, 50, 200, 100] },
        { id: 'p2-gdp_structure_treemap label 1', name: 'gdp_structure_treemap label 1', structural: false, kind: 'text', box: [10, 50, 200, 100] },
      ] : []),
    ] });
  }
  return { bytes: await zip.generateAsync({ type: 'uint8array' }), layout };
};

afterEach(() => { global.fetch = originalFetch; });

test('fills every physical page using canonical keys and page-specific overrides', async () => {
  const input = await fixture();
  global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => input.bytes }));
  const blob = await exportTemplate({
    code: 'KEN', text: { 'p1-title': [['Kenya']], 'p1-pop': [['Shared value']] },
    boxes: { 'p1-pop': [999, 999, 999, 999] },
    charts: { 'p1-gdp_structure_treemap': { nodes: [
      { path: ['Agriculture'], value: 0.4 }, { path: ['Industry'], value: 0.6 },
    ] } },
    pageOverrides: { 2: { text: { 'p1-title': [['Kenya economy']], 'p1-pop': [['Page two']] } } },
  }, '/templates/test.pptx', input.layout);
  const output = await unzip(blob);
  expect(parse(await output.file('ppt/presentation.xml').async('string')).getElementsByTagNameNS(P, 'sldId')).toHaveLength(3);
  for (const page of [1, 2, 3]) {
    const doc = parse(await output.file(`ppt/slides/slide${page}.xml`).async('string'));
    expect(shapeText(doc, 'title')).toBe(page === 2 ? 'Kenya economy' : 'Kenya');
    expect(shapeText(doc, 'value')).toBe(page === 2 ? 'Page two' : 'Shared value');
    expect(shapeText(doc, 'new_title')).toBe('Rubric');
    expect(shapeText(doc, 'new_body')).toBe('');
    expect(byName(doc, 'value').getElementsByTagNameNS(A, 'off')[0].getAttribute('x')).toBe(String(1000 + page));
    expect(doc.documentElement.textContent).not.toContain('GHANA');
    if (page === 2) {
      const names = Array.from(doc.getElementsByTagNameNS(P, 'cNvPr')).map((node) => node.getAttribute('name'));
      expect(names).toContain('gdp_structure_treemap_cell_2');
      expect(names).toContain('gdp_structure_treemap_label_2');
      expect(names).not.toContain('gdp_structure_treemap cell 1');
      expect(names).not.toContain('gdp_structure_treemap label 1');
    }
  }
});

test('template 3 removes exterior drafts after applying the final slide boxes', async () => {
  const input = await fixture();
  const zip = await JSZip.loadAsync(input.bytes);
  const presPath = 'ppt/presentation.xml';
  const pagePath = 'ppt/slides/slide1.xml';
  const presentation = await zip.file(presPath).async('string');
  zip.file(presPath, presentation.replace('</p:presentation>', '<p:sldSz cx="5000000" cy="5000000"/></p:presentation>'));
  const slide = await zip.file(pagePath).async('string');
  const extra = shape(10, 'draft_basic_sanit_year', '2025', 5100000)
    + shape(11, 'draft_restored', 'Value', 5100000)
    + shape(12, 'draft_edge_background', '', 4990000)
    + shape(13, 'fishing_caption', 'Fishing', 5100000);
  zip.file(pagePath, slide.replace('</p:spTree>', extra + '</p:spTree>'));
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  input.layout.sheets[0].elements.push({
    id: 'p1-draft_restored', name: 'draft_restored', nameIndex: 1, kind: 'text', box: [535, 0, 105, 10],
  });
  global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => bytes }));
  const result = await exportTemplate({
    code: 'KEN',
    pageOverrides: { 1: { text: { 'p1-draft_restored': [['Restored']] }, boxes: { 'p1-draft_restored': [12, 8, 105, 10] } } },
  }, '/templates/test.pptx', { ...input.layout, templateId: 'template_3', manualTreemaps: [] });
  const clean = await unzip(result);
  const doc = parse(await clean.file(pagePath).async('string'));
  expect(byName(doc, 'draft_basic_sanit_year')).toBeUndefined();
  expect(shapeText(doc, 'draft_restored')).toBe('Restored');
  expect(byName(doc, 'draft_edge_background')).toBeDefined();
  expect(byName(doc, 'fishing_caption')).toBeDefined();
});

test('concurrent requests keep template layouts and contents isolated', async () => {
  const inputs = await Promise.all([fixture('_one'), fixture('_two')]);
  global.fetch = jest.fn(async (url) => ({
    ok: true, arrayBuffer: async () => inputs[url === '/one.pptx' ? 0 : 1].bytes,
  }));
  const blobs = await Promise.all(inputs.map((input, index) => exportTemplate({
    code: 'KEN', text: { 'p1-title': [[`Country ${index + 1}`]], 'p1-pop': [['42']] },
  }, index === 0 ? '/one.pptx' : '/two.pptx', input.layout)));
  for (const [index, blob] of blobs.entries()) {
    const output = await unzip(blob);
    const suffix = index === 0 ? '_one' : '_two';
    for (const page of [1, 2, 3]) {
      const doc = parse(await output.file(`ppt/slides/slide${page}.xml`).async('string'));
      expect(shapeText(doc, `title${suffix}`)).toBe(`Country ${index + 1}`);
      expect(shapeText(doc, `value${suffix}`)).toBe('42');
    }
  }
});

test('rejects a layout that omits a template page', async () => {
  const input = await fixture();
  global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => input.bytes }));
  await expect(exportTemplate({ code: 'KEN' }, '/test.pptx', {
    sheets: input.layout.sheets.slice(0, 2),
  })).rejects.toThrow('число листов макета не совпадает с шаблоном');
});

test('clearing a numbered placeholder removes its automatic numbering choice', async () => {
  const input = await fixture();
  const zip = await JSZip.loadAsync(input.bytes);
  const part = 'ppt/slides/slide3.xml';
  const source = parse(await zip.file(part).async('string'));
  const body = byName(source, 'new_body');
  const paragraph = body.getElementsByTagNameNS(A, 'p')[0];
  const props = source.createElementNS(A, 'a:pPr');
  props.appendChild(source.createElementNS(A, 'a:buAutoNum'));
  props.firstChild.setAttribute('type', 'arabicPeriod');
  props.appendChild(source.createElementNS(A, 'a:defRPr'));
  paragraph.insertBefore(props, paragraph.firstChild);
  zip.file(part, new XMLSerializer().serializeToString(source));
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => bytes }));
  const blob = await exportTemplate({
    code: 'GHA', pageOverrides: { 3: { text: { 'p3-new_body': [['']] } } },
  }, '/test.pptx', input.layout);
  const output = await unzip(blob);
  const doc = parse(await output.file(part).async('string'));
  const actual = byName(doc, 'new_body').getElementsByTagNameNS(A, 'pPr')[0];
  expect(actual.getElementsByTagNameNS(A, 'buAutoNum')).toHaveLength(0);
  expect(actual.getElementsByTagNameNS(A, 'buNone')).toHaveLength(1);
  expect(Array.from(actual.childNodes).filter((node) => node.nodeType === 1)
    .map((node) => node.localName)).toEqual(['buNone', 'defRPr']);
});

test.each([
  ['empty text', [['']], ['']],
  ['one new paragraph', [['New country content']], ['New country content']],
  ['empty array', [], ['']],
  ['explicit template paragraph', [null], ['GHANA DATA']],
  ['explicit template body', null, ['GHANA DATA', 'OLD TAIL']],
])('replaces the complete template paragraph array: %s', async (name, replacement, expected) => {
  const input = await fixture();
  const zip = await JSZip.loadAsync(input.bytes);
  const part = 'ppt/slides/slide3.xml';
  const source = parse(await zip.file(part).async('string'));
  const body = byName(source, 'new_body').getElementsByTagNameNS(P, 'txBody')[0];
  const second = body.getElementsByTagNameNS(A, 'p')[0].cloneNode(true);
  second.getElementsByTagNameNS(A, 't')[0].textContent = 'OLD TAIL';
  body.appendChild(second);
  zip.file(part, new XMLSerializer().serializeToString(source));
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => bytes }));
  const observed = [];
  const blob = await exportTemplate({
    code: 'GHA', pageOverrides: { 3: { text: { 'p3-new_body': replacement } } },
    onFilledNode: (node, id, page) => {
      if (id === 'p3-new_body') observed.push({
        page,
        paragraphs: Array.from(node.getElementsByTagNameNS(A, 'p'))
          .map((paragraph) => Array.from(paragraph.getElementsByTagNameNS(A, 't'))
            .map((text) => text.textContent).join('')),
      });
    },
  }, '/test.pptx', input.layout);
  const output = await unzip(blob);
  const doc = parse(await output.file(part).async('string'));
  const actual = Array.from(byName(doc, 'new_body').getElementsByTagNameNS(A, 'p'))
    .map((paragraph) => Array.from(paragraph.getElementsByTagNameNS(A, 't'))
      .map((text) => text.textContent).join(''));
  expect(actual).toEqual(expected);
  expect(observed).toEqual([{ page: 3, paragraphs: expected }]);
});

const chartFixture = async (sourceCount = 3) => {
  const input = await fixture();
  const zip = await JSZip.loadAsync(input.bytes);
  const slide = parse(await zip.file('ppt/slides/slide1.xml').async('string'));
  const frame = parse(`<p:graphicFrame xmlns:p="${P}" xmlns:a="${A}" xmlns:r="${R}" xmlns:c="${C}"><p:nvGraphicFramePr><p:cNvPr id="20" name="gdp_chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="1000" y="1000"/><a:ext cx="3000000" cy="2000000"/></p:xfrm><a:graphic><a:graphicData uri="${C}"><c:chart r:id="rIdChart"/></a:graphicData></a:graphic></p:graphicFrame>`).documentElement;
  slide.getElementsByTagNameNS(P, 'spTree')[0].appendChild(slide.importNode(frame, true));
  zip.file('ppt/slides/slide1.xml', new XMLSerializer().serializeToString(slide));
  zip.file('ppt/slides/_rels/slide1.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdChart" Type="${R}/chart" Target="../charts/chart1.xml"/></Relationships>`);
  const series = ['ADB', 'IMF', 'Regional'].map((name, index) => `<c:ser><c:idx val="${5 + index * 2}"/><c:order val="${index}"/><c:tx><c:strRef><c:f>old!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${name}</c:v></c:pt></c:strCache></c:strRef></c:tx><c:spPr><a:ln w="${10000 + index}"><a:solidFill><a:srgbClr val="${['C0DAEE', '4190CB', '112C3F'][index]}"/></a:solidFill><a:prstDash val="${['dash', 'solid', 'dot'][index]}"/></a:ln></c:spPr><c:marker><c:symbol val="${['circle', 'diamond', 'square'][index]}"/><c:size val="${4 + index}"/></c:marker><c:dLbls><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${800 + index * 100}"/></a:pPr></a:p></c:txPr><c:showVal val="0"/></c:dLbls><c:cat><c:numRef><c:f>old!$A$2:$A$3</c:f><c:numCache><c:formatCode>0</c:formatCode><c:ptCount val="2"/><c:pt idx="0"><c:v>2025</c:v></c:pt><c:pt idx="1"><c:v>2026</c:v></c:pt></c:numCache></c:numRef></c:cat><c:val><c:numRef><c:f>old!$B$2:$B$3</c:f><c:numCache><c:formatCode>0.0</c:formatCode><c:ptCount val="2"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="1"><c:v>2</c:v></c:pt></c:numCache></c:numRef></c:val><c:smooth val="${index % 2}"/></c:ser>`).join('');
  const entries = [0, 1, 2].map((index) => `<c:legendEntry><c:idx val="${index}"/><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${800 + index * 100}"/></a:pPr></a:p></c:txPr></c:legendEntry>`).join('');
  zip.file('ppt/charts/chart1.xml', `<c:chartSpace xmlns:c="${C}" xmlns:a="${A}"><c:chart><c:plotArea><c:layout/><c:lineChart><c:grouping val="standard"/>${series}</c:lineChart></c:plotArea><c:legend><c:legendPos val="t"/>${entries}<c:layout/></c:legend></c:chart></c:chartSpace>`);
  if (sourceCount === 2) {
    const chart = parse(await zip.file('ppt/charts/chart1.xml').async('string'));
    const original = Array.from(chart.getElementsByTagNameNS(C, 'ser'));
    original[2].parentNode.removeChild(original[2]);
    original[0].getElementsByTagNameNS(A, 'srgbClr')[0].setAttribute('val', '4190CB');
    original[1].getElementsByTagNameNS(A, 'srgbClr')[0].setAttribute('val', '112C3F');
    original.slice(0, 2).forEach((node, index) => {
      const extensions = chart.createElementNS(C, 'c:extLst');
      const extension = chart.createElementNS(C, 'c:ext');
      extension.setAttribute('uri', '{C3380CC4-5D6E-409C-BE32-E72D297353CC}');
      const identity = chart.createElementNS('http://schemas.microsoft.com/office/drawing/2014/chart', 'c16:uniqueId');
      identity.setAttribute('val', `{${String(index).padStart(8, '0')}-D37A-4DAB-8558-2B9D2DAEDBC6}`);
      extension.appendChild(identity);
      extensions.appendChild(extension);
      node.appendChild(extensions);
    });
    const extraEntry = chart.getElementsByTagNameNS(C, 'legendEntry')[2];
    extraEntry.parentNode.removeChild(extraEntry);
    zip.file('ppt/charts/chart1.xml', new XMLSerializer().serializeToString(chart));
  }
  input.layout.sheets[0].elements.push({ id: 'p1-gdp_chart', name: 'gdp_chart', kind: 'chart', box: [0, 0, 300, 200] });
  return { bytes: await zip.generateAsync({ type: 'uint8array' }), layout: input.layout };
};

const exportChartFixture = async (series, sourceCount = 3, categories = ['2030', '2031']) => {
  const input = await chartFixture(sourceCount);
  global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => input.bytes }));
  const blob = await exportTemplate({ code: 'BRN', charts: {
    'p1-gdp_chart': { categories, series },
  } }, '/series.pptx', input.layout);
  const output = await unzip(blob);
  return parse(await output.file('ppt/charts/chart1.xml').async('string'));
};

test('selects the IMF source series and retains its native line, marker and label style', async () => {
  const doc = await exportChartFixture([{ name: 'Brunei, IMF', values: [6.6, 4.1], sourceSeriesIndex: 1, color: '#FF0000' }]);
  const series = Array.from(doc.getElementsByTagNameNS(C, 'ser'));
  expect(series).toHaveLength(1);
  const own = series[0];
  expect(own.getElementsByTagNameNS(C, 'idx')[0].getAttribute('val')).toBe('7');
  expect(own.getElementsByTagNameNS(C, 'order')[0].getAttribute('val')).toBe('0');
  expect(own.getElementsByTagNameNS(C, 'tx')[0].textContent).toContain('Brunei, IMF');
  expect(own.getElementsByTagNameNS(A, 'ln')[0].getAttribute('w')).toBe('10001');
  expect(own.getElementsByTagNameNS(A, 'srgbClr')[0].getAttribute('val')).toBe('4190CB');
  expect(own.getElementsByTagNameNS(A, 'prstDash')[0].getAttribute('val')).toBe('solid');
  expect(own.getElementsByTagNameNS(C, 'symbol')[0].getAttribute('val')).toBe('diamond');
  expect(own.getElementsByTagNameNS(C, 'smooth')[0].getAttribute('val')).toBe('1');
  expect(own.getElementsByTagNameNS(A, 'defRPr')[0].getAttribute('sz')).toBe('900');
  const value = own.getElementsByTagNameNS(C, 'val')[0];
  expect(value.getElementsByTagNameNS(C, 'f')[0].textContent).toBe("'data'!$B$2:$B$3");
  expect(Array.from(value.getElementsByTagNameNS(C, 'pt')).map((node) => Number(node.textContent))).toEqual([6.6, 4.1]);
  const entries = Array.from(doc.getElementsByTagNameNS(C, 'legendEntry'));
  expect(entries).toHaveLength(1);
  expect(entries[0].getElementsByTagNameNS(C, 'idx')[0].getAttribute('val')).toBe('0');
  expect(entries[0].getElementsByTagNameNS(A, 'defRPr')[0].getAttribute('sz')).toBe('900');
});

test('reorders selected source series with their styles and remaps legend positions', async () => {
  const doc = await exportChartFixture([
    { name: 'Regional', values: [3, 4], sourceSeriesIndex: 2 },
    { name: 'ADB', values: [5, 6], sourceSeriesIndex: 0 },
  ]);
  const series = Array.from(doc.getElementsByTagNameNS(C, 'ser'));
  expect(series.map((node) => node.getElementsByTagNameNS(C, 'idx')[0].getAttribute('val'))).toEqual(['9', '5']);
  expect(series.map((node) => node.getElementsByTagNameNS(C, 'order')[0].getAttribute('val'))).toEqual(['0', '1']);
  expect(series.map((node) => node.getElementsByTagNameNS(C, 'symbol')[0].getAttribute('val'))).toEqual(['square', 'circle']);
  expect(series.map((node) => node.getElementsByTagNameNS(C, 'val')[0].getElementsByTagNameNS(C, 'f')[0].textContent)).toEqual(["'data'!$B$2:$B$3", "'data'!$C$2:$C$3"]);
  const entries = Array.from(doc.getElementsByTagNameNS(C, 'legendEntry'));
  expect(entries.map((node) => [node.getElementsByTagNameNS(C, 'idx')[0].getAttribute('val'), node.getElementsByTagNameNS(A, 'defRPr')[0].getAttribute('sz')])).toEqual([['1', '800'], ['0', '1000']]);
});

test('keeps positional series selection when sourceSeriesIndex is absent', async () => {
  const doc = await exportChartFixture([{ name: 'Legacy', values: [3, 4] }]);
  const series = Array.from(doc.getElementsByTagNameNS(C, 'ser'));
  expect(series).toHaveLength(1);
  expect(series[0].getElementsByTagNameNS(C, 'symbol')[0].getAttribute('val')).toBe('circle');
  expect(series[0].getElementsByTagNameNS(C, 'idx')[0].getAttribute('val')).toBe('5');
});

test.each([[3], [-1], [1, 1]])('rejects invalid source series selection: %j', async (...indices) => {
  await expect(exportChartFixture(indices.map((sourceSeriesIndex) => ({ sourceSeriesIndex, values: [1, 2] })))).rejects.toThrow('sourceSeriesIndex');
});

test('adds a WB forecast clone while retaining both original IMF and world styles', async () => {
  const doc = await exportChartFixture([
    { name: 'WB, June 2026', values: [null, 3, 4.5, 4.2, null], cloneSourceSeriesIndex: 0, color: '#C0DAEE' },
    { name: 'Country, IMF', values: [1, 3, 5, 6, 7], sourceSeriesIndex: 0, color: '#FF0000' },
    { name: 'World, IMF', values: [2, 2, 2, 2, 2], sourceSeriesIndex: 1 },
  ], 2, ['2024', '2025', '2026', '2027', '2028']);
  const series = Array.from(doc.getElementsByTagNameNS(C, 'ser'));
  expect(series).toHaveLength(3);
  expect(series.map((node) => node.getElementsByTagNameNS(C, 'idx')[0].getAttribute('val'))).toEqual(['8', '5', '7']);
  expect(series.map((node) => node.getElementsByTagNameNS(C, 'order')[0].getAttribute('val'))).toEqual(['0', '1', '2']);
  expect(series.map((node) => Array.from(node.getElementsByTagName('*')).find((part) => part.localName === 'uniqueId').getAttribute('val'))).toEqual([
    '{00000008-D37A-4DAB-8558-2B9D2DAEDBC6}',
    '{00000000-D37A-4DAB-8558-2B9D2DAEDBC6}',
    '{00000001-D37A-4DAB-8558-2B9D2DAEDBC6}',
  ]);
  expect(series.map((node) => node.getElementsByTagNameNS(A, 'ln')[0].getElementsByTagNameNS(A, 'srgbClr')[0].getAttribute('val'))).toEqual(['C0DAEE', '4190CB', '112C3F']);
  expect(series.map((node) => node.getElementsByTagNameNS(A, 'ln')[0].getAttribute('w'))).toEqual(['10000', '10000', '10001']);
  const marker = series[0].getElementsByTagNameNS(C, 'marker')[0];
  expect(marker.getElementsByTagNameNS(C, 'symbol')[0].getAttribute('val')).toBe('circle');
  expect(Array.from(marker.getElementsByTagNameNS(A, 'srgbClr')).map((node) => node.getAttribute('val'))).toEqual(['C0DAEE', 'C0DAEE']);
  expect(series[1].getElementsByTagNameNS(C, 'marker')[0].getElementsByTagNameNS(C, 'spPr')).toHaveLength(0);
  expect(series[0].getElementsByTagNameNS(A, 'defRPr')[0].getAttribute('sz')).toBe('800');
  const values = series[0].getElementsByTagNameNS(C, 'val')[0];
  expect(values.getElementsByTagNameNS(C, 'ptCount')[0].getAttribute('val')).toBe('5');
  expect(Array.from(values.getElementsByTagNameNS(C, 'pt')).map((node) => [node.getAttribute('idx'), Number(node.textContent)])).toEqual([['1', 3], ['2', 4.5], ['3', 4.2]]);
  expect(series.map((node) => node.getElementsByTagNameNS(C, 'val')[0].getElementsByTagNameNS(C, 'f')[0].textContent)).toEqual(["'data'!$B$2:$B$6", "'data'!$C$2:$C$6", "'data'!$D$2:$D$6"]);
  const legend = Array.from(doc.getElementsByTagNameNS(C, 'legendEntry'));
  expect(legend.map((node) => [node.getElementsByTagNameNS(C, 'idx')[0].getAttribute('val'), node.getElementsByTagNameNS(A, 'defRPr')[0].getAttribute('sz')])).toEqual([['1', '800'], ['2', '900'], ['0', '800']]);
});

test('allocates separate IDs to repeated donor clones and can omit the original donor', async () => {
  const doc = await exportChartFixture([
    { name: 'Clone A', values: [1, 2], cloneSourceSeriesIndex: 0, color: '#C0DAEE' },
    { name: 'Clone B', values: [3, 4], cloneSourceSeriesIndex: 0, color: '#AABBCC' },
    { name: 'World', values: [5, 6], sourceSeriesIndex: 1 },
  ], 2);
  const series = Array.from(doc.getElementsByTagNameNS(C, 'ser'));
  expect(series.map((node) => node.getElementsByTagNameNS(C, 'idx')[0].getAttribute('val'))).toEqual(['8', '9', '7']);
  const identities = series.map((node) => Array.from(node.getElementsByTagName('*')).find((part) => part.localName === 'uniqueId').getAttribute('val'));
  expect(new Set(identities).size).toBe(3);
  expect(series.map((node) => node.getElementsByTagNameNS(A, 'ln')[0].getElementsByTagNameNS(A, 'srgbClr')[0].getAttribute('val'))).toEqual(['C0DAEE', 'AABBCC', '112C3F']);
});

test.each([
  { cloneSourceSeriesIndex: -1 },
  { cloneSourceSeriesIndex: 3 },
  { cloneSourceSeriesIndex: null },
  { cloneSourceSeriesIndex: 0, sourceSeriesIndex: 0 },
])('rejects invalid or ambiguous clone metadata: %j', async (metadata) => {
  await expect(exportChartFixture([{ ...metadata, values: [1, 2] }])).rejects.toThrow('cloneSourceSeriesIndex');
});

test('extends a five-source generation chart with unique IDs, complete caches and all nine colors', async () => {
  const input = await chartFixture();
  const zip = await JSZip.loadAsync(input.bytes);
  const chart = parse(await zip.file('ppt/charts/chart1.xml').async('string'));
  const line = chart.getElementsByTagNameNS(C, 'lineChart')[0];
  const bar = chart.createElementNS(C, 'c:barChart');
  const direction = chart.createElementNS(C, 'c:barDir');
  direction.setAttribute('val', 'bar');
  bar.appendChild(direction);
  while (line.firstChild) bar.appendChild(line.firstChild);
  line.parentNode.replaceChild(bar, line);
  bar.getElementsByTagNameNS(C, 'grouping')[0].setAttribute('val', 'stacked');
  const original = Array.from(bar.getElementsByTagNameNS(C, 'ser'));
  while (original.length < 5) {
    const clone = original[original.length - 1].cloneNode(true);
    bar.appendChild(clone);
    original.push(clone);
  }
  const sourceIds = [0, 1, 3, 4, 5];
  original.forEach((node, index) => {
    node.getElementsByTagNameNS(C, 'idx')[0].setAttribute('val', String(sourceIds[index]));
    node.getElementsByTagNameNS(C, 'order')[0].setAttribute('val', String(index));
    for (const name of ['marker', 'smooth']) {
      const part = node.getElementsByTagNameNS(C, name)[0];
      if (part) part.parentNode.removeChild(part);
    }
    const properties = node.getElementsByTagNameNS(C, 'spPr')[0];
    const fill = chart.createElementNS(A, 'a:solidFill');
    const rgb = chart.createElementNS(A, 'a:srgbClr');
    rgb.setAttribute('val', 'AABBCC');
    fill.appendChild(rgb);
    properties.insertBefore(fill, properties.firstChild);
    const extensions = chart.createElementNS(C, 'c:extLst');
    const extension = chart.createElementNS(C, 'c:ext');
    extension.setAttribute('uri', '{C3380CC4-5D6E-409C-BE32-E72D297353CC}');
    const identity = chart.createElementNS('http://schemas.microsoft.com/office/drawing/2014/chart', 'c16:uniqueId');
    identity.setAttribute('val', `{${String(index).padStart(8, '0')}-D37A-4DAB-8558-2B9D2DAEDBC6}`);
    extension.appendChild(identity);
    extensions.appendChild(extension);
    node.appendChild(extensions);
  });
  zip.file('ppt/charts/chart1.xml', new XMLSerializer().serializeToString(chart));
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => bytes }));
  const rows = Array.from({ length: 9 }, (_, index) => ({
    name: `Energy ${index + 1}`, values: [(index + 1) / 45], color: `#${(0x102030 + index * 0x10203).toString(16).padStart(6, '0')}`,
  }));
  const blob = await exportTemplate({ code: 'CHN', charts: { 'p1-gdp_chart': { categories: ['China'], series: rows } } }, '/energy.pptx', input.layout);
  const output = await unzip(blob);
  const result = parse(await output.file('ppt/charts/chart1.xml').async('string'));
  const series = Array.from(result.getElementsByTagNameNS(C, 'ser'));
  expect(series).toHaveLength(9);
  expect(series.map((node) => node.getElementsByTagNameNS(C, 'idx')[0].getAttribute('val'))).toEqual(['0', '1', '3', '4', '5', '6', '7', '8', '9']);
  expect(series.map((node) => node.getElementsByTagNameNS(C, 'order')[0].getAttribute('val'))).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8']);
  const identities = series.map((node) => Array.from(node.getElementsByTagName('*')).find((part) => part.localName === 'uniqueId').getAttribute('val'));
  expect(new Set(identities).size).toBe(9);
  series.forEach((node, index) => {
    const value = node.getElementsByTagNameNS(C, 'val')[0];
    expect(value.getElementsByTagNameNS(C, 'ptCount')[0].getAttribute('val')).toBe('1');
    expect(Number(value.getElementsByTagNameNS(C, 'pt')[0].textContent)).toBeCloseTo(rows[index].values[0], 8);
    const properties = node.getElementsByTagNameNS(C, 'spPr')[0];
    const fill = Array.from(properties.childNodes).find((part) => part.namespaceURI === A && part.localName === 'solidFill');
    expect(fill.firstChild.getAttribute('val')).toBe(rows[index].color.slice(1).toUpperCase());
  });
  expect(series[8].getElementsByTagNameNS(C, 'val')[0].getElementsByTagNameNS(C, 'f')[0].textContent).toBe("'data'!$J$2:$J$2");
});

test.each(['generation_chart', 'gdp_chart'])('keeps KPI years visible using transparent generation backgrounds only: %s', async (name) => {
  const input = await chartFixture();
  const zip = await JSZip.loadAsync(input.bytes);
  const chart = parse(await zip.file('ppt/charts/chart1.xml').async('string'));
  for (const owner of [chart.documentElement, chart.getElementsByTagNameNS(C, 'plotArea')[0]]) {
    const properties = chart.createElementNS(C, 'c:spPr');
    const fill = chart.createElementNS(A, 'a:solidFill');
    const rgb = chart.createElementNS(A, 'a:srgbClr');
    rgb.setAttribute('val', 'F6F6F6');
    fill.appendChild(rgb);
    properties.appendChild(fill);
    const line = chart.createElementNS(A, 'a:ln');
    line.setAttribute('w', '0');
    properties.appendChild(line);
    owner.appendChild(properties);
  }
  zip.file('ppt/charts/chart1.xml', new XMLSerializer().serializeToString(chart));
  const slide = parse(await zip.file('ppt/slides/slide1.xml').async('string'));
  const frame = slide.getElementsByTagNameNS(P, 'graphicFrame')[0];
  const before = new XMLSerializer().serializeToString(frame.getElementsByTagNameNS(P, 'xfrm')[0]);
  frame.getElementsByTagNameNS(P, 'cNvPr')[0].setAttribute('name', name);
  zip.file('ppt/slides/slide1.xml', new XMLSerializer().serializeToString(slide));
  const slot = input.layout.sheets[0].elements.find((item) => item.name === 'gdp_chart');
  slot.id = `p1-${name}`;
  slot.name = name;
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => bytes }));
  const blob = await exportTemplate({ code: 'VNM', text: { 'p1-pop': [['2023']] }, charts: {
    [slot.id]: { categories: ['2025', '2026'], series: [{ name: 'Country', values: [0.4, 0.6] }] },
  } }, '/background.pptx', input.layout);
  const output = await unzip(blob);
  const result = parse(await output.file('ppt/charts/chart1.xml').async('string'));
  for (const owner of [result.documentElement, result.getElementsByTagNameNS(C, 'plotArea')[0]]) {
    const properties = Array.from(owner.childNodes).find((node) => node.namespaceURI === C && node.localName === 'spPr');
    const types = Array.from(properties.childNodes).filter((node) => node.nodeType === 1).map((node) => node.localName);
    expect(types).toEqual(name === 'generation_chart' ? ['noFill', 'ln'] : ['solidFill', 'ln']);
  }
  const filledSlide = parse(await output.file('ppt/slides/slide1.xml').async('string'));
  const after = new XMLSerializer().serializeToString(filledSlide.getElementsByTagNameNS(P, 'graphicFrame')[0].getElementsByTagNameNS(P, 'xfrm')[0]);
  expect(after).toBe(before);
  expect(shapeText(filledSlide, 'value')).toBe('2023');
});
