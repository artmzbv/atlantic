import JSZip from 'jszip';
import template1 from '../data/templates/template_1/layout.json';
import template2 from '../data/templates/template_2/layout.json';
import { prepareTemplateContent, prepareTemplateLayout } from './templateContent';
import { contentForTemplatePage } from './templates';
import { applyContent } from './content';
import { exportTemplate } from './exportPptx';

const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const country = { code: 'BRN', name: 'Бруней', data: { sourceProfile: 'selected-countries', resources_rank_scope: 'world' } };
const input = { text: { 'p1-top_com_1_rank': [['41-е']], 'p1-top_com_2_rank': [['42-е']] }, charts: {
 'p1-top_com_chart': { rankScope: 'world', valNumFmt: '0.0%', categories: ['Нефть', 'Природный газ'], series: [{ values: [.001072921575, .00238676124] }] },
} };

test('aligns exactly two world rank labels to the native template plot and keeps readable text', () => {
 const prepared = prepareTemplateContent(country, input, prepareTemplateLayout(template1));
 const page = prepared.pageOverrides[1];
 const chart = template1.sheets[0].elements.find(el => el.name === 'top_com_chart');
 const renderedChart = applyContent(chart, contentForTemplatePage(prepared, 1)).chart;
 expect(renderedChart.series[0].labels.points).toEqual({});
 expect(renderedChart.series[0].labels.numFmt).toBe('0.0%');
 for (const [index, rank] of ['41-е', '42-е'].entries()) {
  const id = `p1-top_com_${index + 1}_rank`;
  const box = page.boxes[id];
  const center = chart.box[1] + chart.box[3] * (chart.chart.plot.y + chart.chart.plot.h * (index + .5) / 2);
  expect(box[1] + box[3] / 2).toBeCloseTo(center, 8);
  expect(page.text[id][0].runs[0].t).toBe(rank);
  expect(page.text[id][0].runs[0].sz).toBeGreaterThanOrEqual(9.2);
  const slot = template1.sheets[0].elements.find(el => el.id === id);
  const visible = applyContent(slot, contentForTemplatePage(prepared, 1));
  expect(visible.box).toEqual(box);
  expect(visible.text.pad).toEqual([0, 0, 0, 0]);
 }
 expect(page.hidden).toEqual(expect.arrayContaining(Array.from({ length: 8 }, (_, i) => `p1-top_com_${i + 3}_rank`)));
 const secondPrepared = prepareTemplateContent(country, input, prepareTemplateLayout(template2));
 const second = secondPrepared.pageOverrides[1];
 expect(second.charts['p1-top_com_chart'].categories).toEqual(['Нефть', 'Природный газ']);
 const secondSlot = template2.sheets[0].elements.find(el => el.name === 'top_com_chart');
 expect(applyContent(secondSlot, second).chart.series[0].labels.numFmt).toBe('0.0%');
 for (const [index, rank] of ['41-е', '42-е'].entries()) {
  const id = `p1-top_com_${index + 1}_rank`;
  const box = second.boxes[id];
  const plot = second.charts[secondSlot.id].plot;
  const center = secondSlot.box[1] + secondSlot.box[3] * (plot.y + plot.h * (index + .5) / 2);
  expect(box[1] + box[3] / 2).toBeCloseTo(center, 8);
  expect(second.text[id][0].runs.map(run => run.t).join('')).toBe(rank);
  expect(second.hidden).not.toContain(id);
  const target = template2.sheets[0].elements.find(el => el.id === id);
  const visible = applyContent(target, { ...secondPrepared, ...second });
  expect(visible.box).toEqual(box);
  expect(visible.text.pad).toEqual([0, 0, 0, 0]);
  expect(second.text[id][0].runs[0].sz).toBeGreaterThanOrEqual(9.2);
 }
 expect(second.hidden).toEqual(expect.arrayContaining(Array.from({ length: 8 }, (_, i) => `p1-top_com_${i + 3}_rank`)));
});

test('exports grouped world rank positions once in page coordinates without the legacy alignment', async () => {
 const sourceFetch = global.fetch;
 const chart = template1.sheets[0].elements.find(el => el.name === 'top_com_chart');
 const ranks = template1.sheets[0].elements.filter(el => /^top_com_\d+_rank$/.test(el.name));
 const target = prepareTemplateLayout({ templateId: 'template_1', templateCountry: 'GHA', sheets: [{ index: 1, elements: [chart, ...ranks] }] });
 const prepared = prepareTemplateContent(country, input, target);
 const zip = new JSZip();
 zip.file('ppt/presentation.xml', `<p:presentation xmlns:p="${P}" xmlns:r="${R}"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>`);
 zip.file('ppt/_rels/presentation.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/slide" Target="slides/slide1.xml"/></Relationships>`);
 const body = ranks.map((el, index) => `<p:sp><p:nvSpPr><p:cNvPr id="${index + 3}" name="${el.name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${Math.round((el.box[0] - 100) * 9525 / 2)}" y="${Math.round((el.box[1] - 200) * 9525 / 2)}"/><a:ext cx="${Math.round(el.box[2] * 9525 / 2)}" cy="${Math.round(el.box[3] * 9525 / 2)}"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr sz="700"/><a:t>99-е</a:t></a:r></a:p></p:txBody></p:sp>`).join('');
 zip.file('ppt/slides/slide1.xml', `<p:sld xmlns:p="${P}" xmlns:a="${A}" xmlns:r="${R}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:grpSp><p:nvGrpSpPr><p:cNvPr id="2" name="ranks"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="952500" y="1905000"/><a:ext cx="9525000" cy="9525000"/><a:chOff x="0" y="0"/><a:chExt cx="4762500" cy="4762500"/></a:xfrm></p:grpSpPr>${body}</p:grpSp></p:spTree></p:cSld></p:sld>`);
 zip.file('ppt/slides/_rels/slide1.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>');
 const bytes = await zip.generateAsync({ type: 'uint8array' });
 global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => bytes }));
 try {
  const blob = await exportTemplate({ ...country, ...prepared }, '/test.pptx', target);
  const buffer = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsArrayBuffer(blob); });
  const result = await JSZip.loadAsync(buffer);
  const doc = new DOMParser().parseFromString(await result.file('ppt/slides/slide1.xml').async('string'), 'application/xml');
  const shapes = Array.from(doc.getElementsByTagNameNS(P, 'sp'));
  expect(shapes).toHaveLength(2);
  for (const [index, shape] of shapes.entries()) {
   const off = shape.getElementsByTagNameNS(A, 'off')[0];
   const ext = shape.getElementsByTagNameNS(A, 'ext')[0];
   const center = (Number(off.getAttribute('y')) * 2 + 1905000 + Number(ext.getAttribute('cy'))) / 9525;
   const expected = prepared.pageOverrides[1].boxes[`p1-top_com_${index + 1}_rank`];
   expect(center).toBeCloseTo(expected[1] + expected[3] / 2, 3);
   expect(shape.getElementsByTagNameNS(A, 'bodyPr')[0].getAttribute('tIns')).toBe('0');
   expect(shape.getElementsByTagNameNS(A, 'pPr')[0].getAttribute('algn')).toBe('r');
   expect(Number(shape.getElementsByTagNameNS(A, 'rPr')[0].getAttribute('sz'))).toBeGreaterThanOrEqual(690);
  }
 } finally { global.fetch = sourceFetch; }
});


test('right-aligns the third native world rank even when its authored paragraph is left-aligned', () => {
 const source = { ...input, text: { ...input.text, 'p1-top_com_3_rank': [['33-е']] }, charts: {
  'p1-top_com_chart': { ...input.charts['p1-top_com_chart'], categories: ['Нефть', 'Газ', 'Уголь'],
   series: [{ values: [.001, .002, .003] }] },
 } };
 const before = JSON.stringify(source);
 const prepared = prepareTemplateContent(country, source, prepareTemplateLayout(template1));
 const doc = new DOMParser().parseFromString(`<p:sp xmlns:p="${P}" xmlns:a="${A}"><p:spPr><a:xfrm><a:off x="1234" y="5678"/><a:ext cx="300000" cy="200000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="l"/><a:r><a:rPr sz="700"/><a:t>33-е</a:t></a:r></a:p></p:txBody></p:sp>`, 'application/xml');
 const geometry = new XMLSerializer().serializeToString(doc.getElementsByTagNameNS(P, 'spPr')[0]);
 prepared.onFilledNode(doc.documentElement, 'p1-top_com_3_rank', 1);
 expect(doc.getElementsByTagNameNS(A, 'pPr')[0].getAttribute('algn')).toBe('r');
 expect(doc.getElementsByTagNameNS(A, 'rPr')[0].getAttribute('sz')).toBe('700');
 expect(new XMLSerializer().serializeToString(doc.getElementsByTagNameNS(P, 'spPr')[0])).toBe(geometry);
 expect(JSON.stringify(source)).toBe(before);
});
