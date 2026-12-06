import JSZip from 'jszip';
import { exportTemplate } from './exportPptx';

const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const X = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const xml = value => new DOMParser().parseFromString(value, 'application/xml');
const workbook = async (marker, prefixed) => {
 const zip = new JSZip();
 zip.file('marker.txt', marker);
 zip.file('xl/workbook.xml', `<workbook xmlns="${X}" xmlns:r="${R}"><sheets><sheet name="data" sheetId="1" r:id="rId1"/></sheets></workbook>`);
 zip.file('xl/_rels/workbook.xml.rels', prefixed
  ? `<ns0:Relationships xmlns:ns0="${REL}"><ns0:Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/></ns0:Relationships>`
  : `<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`);
 zip.file('xl/worksheets/sheet1.xml', `<worksheet xmlns="${X}"><dimension ref="A1:B7"/><sheetData><row r="1"/></sheetData></worksheet>`);
 return zip.generateAsync({ type: 'uint8array' });
};
const fixture = async (legacy, prefixed) => {
 const zip = new JSZip();
 zip.file('ppt/presentation.xml', `<p:presentation xmlns:p="${P}" xmlns:r="${R}"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>`);
 zip.file('ppt/_rels/presentation.xml.rels', `<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${R}/slide" Target="slides/slide1.xml"/></Relationships>`);
 zip.file('ppt/slides/slide1.xml', `<p:sld xmlns:p="${P}" xmlns:a="${A}" xmlns:r="${R}" xmlns:c="${C}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="2" name="ethnic_groups_chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="1428750"/></p:xfrm><a:graphic><a:graphicData uri="${C}"><c:chart r:id="rIdChart"/></a:graphicData></a:graphic></p:graphicFrame></p:spTree></p:cSld></p:sld>`);
 zip.file('ppt/slides/_rels/slide1.xml.rels', `<Relationships xmlns="${REL}"><Relationship Id="rIdChart" Type="${R}/chart" Target="../charts/chart27.xml"/></Relationships>`);
 zip.file('ppt/charts/chart27.xml', `<c:chartSpace xmlns:c="${C}" xmlns:a="${A}" xmlns:r="${R}"><c:chart><c:plotArea><c:layout/><c:doughnutChart><c:varyColors val="1"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>Доля</c:v></c:tx><c:cat><c:strRef><c:f>'data'!$A$2:$A$7</c:f><c:strCache><c:ptCount val="6"/></c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>'data'!$B$2:$B$7</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="6"/></c:numCache></c:numRef></c:val></c:ser><c:holeSize val="60"/></c:doughnutChart></c:plotArea></c:chart><c:externalData r:id="rIdBook"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`);
 zip.file('ppt/charts/_rels/chart27.xml.rels', prefixed
  ? `<ns0:Relationships xmlns:ns0="${REL}"><ns0:Relationship Id="rIdBook" Type="${R}/package" Target="../embeddings/current_ethnic.xlsx"/></ns0:Relationships>`
  : `<Relationships xmlns="${REL}"><Relationship Id="rIdBook" Type="${R}/package" Target="../embeddings/current_ethnic.xlsx"/></Relationships>`);
 zip.file('ppt/embeddings/unrelated.xlsx', await workbook('unrelated', prefixed));
 zip.file('ppt/embeddings/current_ethnic.xlsx', await workbook('current-ethnic', prefixed));
 if (legacy) zip.file('ppt/embeddings/Microsoft_Excel_Worksheet.xlsx', await workbook('legacy-base', prefixed));
 return zip;
};

test.each([[false, false], [false, true], [true, false], [true, true]])('fills the current chart workbook with legacy preference=%s and prefixed relationships=%s', async (legacy, prefixed) => {
 const zip = await fixture(legacy, prefixed);
 const unrelatedBefore = await zip.file('ppt/embeddings/unrelated.xlsx').async('uint8array');
 const bytes = await zip.generateAsync({ type: 'uint8array' });
 const oldFetch = global.fetch;
 global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => bytes }));
 const chart = { categories: ['Метисы', 'Индейцы', 'Прочие'], series: [{ name: 'Этнический состав', values: [.62, .21, .1] }] };
 const layout = { templateId: 'template_3', sheets: [{ index: 1, elements: [{ id: 'p1-ethnic_groups_chart', name: 'ethnic_groups_chart', kind: 'chart', box: [0, 0, 200, 150], chart: { kind: 'pie', series: [{ values: [] }] } }] }] };
 try {
  const blob = await exportTemplate({ code: 'MEX', charts: { 'p1-ethnic_groups_chart': chart } }, '/fixture.pptx', layout);
  const buffer = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsArrayBuffer(blob); });
  const output = await JSZip.loadAsync(buffer);
  const book = await JSZip.loadAsync(await output.file('ppt/embeddings/chart27_data.xlsx').async('arraybuffer'));
  expect(await book.file('marker.txt').async('string')).toBe(legacy ? 'legacy-base' : 'current-ethnic');
  const sheet = xml(await book.file('xl/worksheets/sheet1.xml').async('string'));
  const cells = Object.fromEntries(Array.from(sheet.getElementsByTagNameNS(X, 'c')).map(cell => [cell.getAttribute('r'), cell.textContent]));
  expect([cells.A2, cells.A3, cells.A4]).toEqual(chart.categories);
  expect([cells.B2, cells.B3, cells.B4].map(Number)).toEqual([.62, .21, .1]);
  expect(Array.from(await output.file('ppt/embeddings/unrelated.xlsx').async('uint8array'))).toEqual(Array.from(unrelatedBefore));
  const relationships = xml(await output.file('ppt/charts/_rels/chart27.xml.rels').async('string'));
  expect(relationships.getElementsByTagNameNS(REL, 'Relationship')[0].getAttribute('Target')).toBe('../embeddings/chart27_data.xlsx');
 } finally { global.fetch = oldFetch; }
});


test('creates every explicit point color when a country has more ethnic groups than the source chart', async () => {
 const zip = await fixture(false, false);
 const bytes = await zip.generateAsync({ type: 'uint8array' });
 const oldFetch = global.fetch;
 global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => bytes }));
 const colors = ['#1E3B56', '#3F94CE', '#80B5DC', '#C0DAEE', '#586C76', '#D9D9D9'];
 const chart = { categories: ['A', 'B', 'C', 'D', 'E', 'Прочие'], series: [{ values: [40, 20, 10, 10, 10, 10], points: colors }] };
 const layout = { templateId: 'template_3', sheets: [{ index: 1, elements: [{ id: 'p1-ethnic_groups_chart', name: 'ethnic_groups_chart', kind: 'chart', box: [0, 0, 200, 150], chart: { kind: 'doughnut', series: [{ values: [] }] } }] }] };
 try {
  const blob = await exportTemplate({ code: 'IDN', charts: { 'p1-ethnic_groups_chart': chart } }, '/fixture.pptx', layout);
  const buffer = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsArrayBuffer(blob); });
  const output = await JSZip.loadAsync(buffer);
  const doc = xml(await output.file('ppt/charts/chart27.xml').async('string'));
  const points = Array.from(doc.getElementsByTagNameNS(C, 'dPt'));
  expect(points.map(point => Number(point.getElementsByTagNameNS(C, 'idx')[0].getAttribute('val')))).toEqual([0, 1, 2, 3, 4, 5]);
  expect(points.map(point => point.getElementsByTagNameNS(A, 'srgbClr')[0].getAttribute('val'))).toEqual(colors.map(color => color.slice(1)));
 } finally { global.fetch = oldFetch; }
});
