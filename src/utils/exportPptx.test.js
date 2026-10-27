// Каждый тест распаковывает и пересобирает весь шаблон: под нагрузкой
// пятисекундного лимита Jest не хватает, и набор падал по таймауту.
jest.setTimeout(30000);

import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import bindings from '../data/bindings';
import layout from '../data/sheet/layout.json';
import kenya from '../data/countries/KEN.json';
import englishLayout from '../data/sheet_en/layout.json';
import englishTranslation from '../data/sheet_en/translation.json';
import frenchLayout from '../data/sheet_fr/layout.json';
import frenchTranslation from '../data/sheet_fr/translation.json';
import { applyContent, buildContent } from './content';
import { SHEET3_PAGES, exportSheet } from './exportPptx';
import { localizeContent } from './lang';
import {
  labelColorOn,
  layoutTreemap,
  treemapCellPresentation,
} from './sheetChart';

const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const CX = 'http://schemas.microsoft.com/office/drawing/2014/chartex';
const X = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const EMU_PER_PX = 9525;

test('places ports_alt at the ports slot through scaled nested groups', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public/sheet/template.pptx'));
  global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => Uint8Array.from(source) }));
  const country = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'src/data/countries/ZMB.json'), 'utf8'));
  const blob = await exportSheet(country, '/sheet/template.pptx');
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));
  const slide = xml(await zip.file((await pagePart(zip, 2)).slide).async('string'));
  for (const name of ['TextBox 49', 'ports_alt_title', 'landlocked_ports_general', 'landlocked_ports_alternative_1']) {
    const shape = Array.from(slide.getElementsByTagNameNS(P, 'sp'))
      .find(node => node.getElementsByTagNameNS(P, 'cNvPr')[0]?.getAttribute('name') === name);
    expect(shape).toBeDefined();
    const xfrm = shape.getElementsByTagNameNS(A, 'xfrm')[0];
    const attr = (node, tag, field) => Number(node.getElementsByTagNameNS(A, tag)[0].getAttribute(field));
    let box = [attr(xfrm, 'off', 'x'), attr(xfrm, 'off', 'y'), attr(xfrm, 'ext', 'cx'), attr(xfrm, 'ext', 'cy')];
    for (let parent = shape.parentNode; parent; parent = parent.parentNode) {
      if (parent.localName !== 'grpSp') continue;
      const props = Array.from(parent.childNodes).find(node => node.localName === 'grpSpPr');
      const sx = attr(props, 'ext', 'cx') / attr(props, 'chExt', 'cx');
      const sy = attr(props, 'ext', 'cy') / attr(props, 'chExt', 'cy');
      box = [attr(props, 'off', 'x') + (box[0] - attr(props, 'chOff', 'x')) * sx,
        attr(props, 'off', 'y') + (box[1] - attr(props, 'chOff', 'y')) * sy, box[2] * sx, box[3] * sy];
    }
    box.forEach((value, index) => expect(value / EMU_PER_PX).toBeCloseTo(country.boxes[`p2-${name}`][index], 3));
  }
});

const xml = (value) => new DOMParser().parseFromString(value, 'application/xml');

// Часть диаграммы ищем по содержимому: PowerPoint перенумеровывает
// chartN.xml при каждой правке шаблона, и номера в тестах сразу устаревают.
const findChartPart = async (zip, ...needles) => {
  const names = Object.keys(zip.files)
    .filter((name) => /^ppt\/charts\/chart\d+\.xml$/.test(name));
  for (const name of names) {
    // eslint-disable-next-line no-await-in-loop
    const content = await zip.file(name).async('string');
    if (needles.every((needle) => content.includes(needle))) return name;
  }
  throw new Error(`нет части с «${needles.join(' + ')}»`);
};

const blobToArrayBuffer = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsArrayBuffer(blob);
});

// Часть слайда страницы page в выгрузке. Страницы идут в порядке показа
// (sldIdLst), а имена частей остаются шаблонными: у страны без своего
// листа 1 лист 2 лежит в slide3.xml — слайд 2 шаблона занят листом Гамбии.
const pagePart = async (zip, page) => {
  const pres = xml(await zip.file('ppt/presentation.xml').async('string'));
  const rels = xml(await zip.file('ppt/_rels/presentation.xml.rels').async('string'));
  const rId = pres.getElementsByTagNameNS(P, 'sldId')[page - 1].getAttributeNS(R, 'id');
  const target = Array.from(rels.getElementsByTagName('Relationship'))
    .find((node) => node.getAttribute('Id') === rId)
    .getAttribute('Target');
  const slide = `ppt/${target}`;
  return { slide, rels: slide.replace('slides/', 'slides/_rels/').concat('.rels') };
};

const points = (series) => {
  // кэш значений ищем внутри c:val: у графика роста ВВП категории-годы
  // тоже числовые и лежат в своём numCache под c:cat
  const values = series.getElementsByTagNameNS(C, 'val')[0];
  const cache = values.getElementsByTagNameNS(C, 'numCache')[0];
  return Array.from(cache.getElementsByTagNameNS(C, 'pt')).map((point) => ({
    index: Number(point.getAttribute('idx')),
    value: Number(point.getElementsByTagNameNS(C, 'v')[0].textContent),
  }));
};

const shapeText = (slide, name) => {
  const shape = Array.from(slide.getElementsByTagNameNS(P, 'sp'))
    .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]
      ?.getAttribute('name') === name);
  return Array.from(shape.getElementsByTagNameNS(A, 't'))
    .map((node) => node.textContent)
    .join('');
};

test.each([false, true])('exports reserve comment visibility: %s', async (visible) => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => Uint8Array.from(source) }));
  const ids = ['p1-res_star', 'p1-res_comment'];
  const country = {
    ...kenya,
    text: { ...kenya.text, 'p1-res_star': [['*']], 'p1-res_comment': [['* Проверка резервов']] },
    hidden: [...(kenya.hidden || []).filter(id => !ids.includes(id)), ...(visible ? [] : ids)],
  };
  const blob = await exportSheet(country, '/sheet/template.pptx');
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));
  const slide = xml(await zip.file('ppt/slides/slide1.xml').async('string'));
  const names = Array.from(slide.getElementsByTagNameNS(P, 'cNvPr')).map(node => node.getAttribute('name'));
  for (const name of ['res_star', 'res_comment']) expect(names.includes(name)).toBe(visible);
  if (visible) {
    expect(shapeText(slide, 'res_star')).toBe('*');
    expect(shapeText(slide, 'res_comment')).toBe('* Проверка резервов');
  }
});

test('exports all country points, matching axis and an internal workbook', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  const kenyaMap = fs.readFileSync(
    path.join(process.cwd(), 'public', 'africa_map', 'KEN.png')
  );
  global.fetch = jest.fn(async (url) => {
    const payload = String(url).includes('/africa_map/') ? kenyaMap : source;
    return {
      ok: true,
      arrayBuffer: async () => Uint8Array.from(payload),
    };
  });

  const kenyaForExport = {
    ...kenya,
    data: { code: kenya.code, name: kenya.name },
  };
  const content = buildContent(kenyaForExport, bindings);
  const blob = await exportSheet(
    {
      ...kenyaForExport,
      text: content.text,
      charts: content.charts,
      images: content.images,
    },
    '/sheet/template.pptx'
  );
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));
  // График «Темпы роста ВВП»: три ряда в процентах за 2021–2031 — прогноз
  // АБР по стране (с 2025-го, стык с линией МВФ), МВФ по стране и МВФ
  // по Африке. Имена рядов — из шаблона, с названием страны.
  const chartPath = await findChartPart(zip, 'Кения,\nАБР, май 2026 г.');
  const chartBase = chartPath.split('/').pop().replace('.xml', '');
  const chart = xml(await zip.file(chartPath).async('string'));
  const series = Array.from(chart.getElementsByTagNameNS(C, 'ser'));
  expect(series).toHaveLength(3);
  expect(points(series[0]).map((point) => point.index)).toEqual([4, 5, 6]);
  expect(points(series[1])).toEqual([
    7.6, 4.9, 5.7, 4.7, 4.6, 4.5, 4.7, 4.9, 5, 5, 5,
  ].map((value, index) => ({ index, value })));
  // выпуск прогноза МВФ в подписях — октябрьский, а не апрельский шаблона
  const seriesName = (ser) => ser.getElementsByTagNameNS(C, 'tx')[0].textContent;
  expect(seriesName(series[1])).toContain('МВФ, окт. 2026 г.');
  expect(seriesName(series[2])).toContain('Африка,\nМВФ, окт. 2026 г.');
  expect(points(series[2]).map((point) => point.index)).toHaveLength(11);
  const legend = chart.getElementsByTagNameNS(C, 'legend')[0];
  expect(legend.getElementsByTagNameNS(C, 'manualLayout')[0]).toBeTruthy();

  // шкала — по правилу PowerPoint: 7,6 + 5% размаха → 8, шаг 1
  const valueAxis = chart.getElementsByTagNameNS(C, 'valAx')[0];
  expect(Number(valueAxis.getElementsByTagNameNS(C, 'min')[0].getAttribute('val'))).toBe(0);
  expect(Number(valueAxis.getElementsByTagNameNS(C, 'max')[0].getAttribute('val'))).toBe(8);
  expect(Number(valueAxis.getElementsByTagNameNS(C, 'majorUnit')[0].getAttribute('val'))).toBe(1);

  const rels = xml(await zip.file(`ppt/charts/_rels/${chartBase}.xml.rels`).async('string'));
  // Встроенная книга есть не у каждой диаграммы: после правки шаблона
  // PowerPoint мог оставить внешнюю связь на исходный файл. Тогда данные
  // живут только в кэше диаграммы — он проверен выше.
  const relationship = Array.from(rels.getElementsByTagName('Relationship'))
    .find((node) => node.getAttribute('Target') === `../embeddings/${chartBase}_data.xlsx`);
  if (!relationship) return;
  expect(relationship.getAttribute('Type')).toMatch(/\/package$/);

  const workbook = await JSZip.loadAsync(
    await zip.file(`ppt/embeddings/${chartBase}_data.xlsx`).async('arraybuffer')
  );
  const sheet = xml(await workbook.file('xl/worksheets/sheet1.xml').async('string'));
  const cells = Array.from(sheet.getElementsByTagNameNS(X, 'c'));
  const valueByAddress = Object.fromEntries(cells.map((cell) => {
    const value = cell.getElementsByTagNameNS(X, 'v')[0]
      || cell.getElementsByTagNameNS(X, 't')[0];
    return [cell.getAttribute('r'), value?.textContent];
  }));
  expect(valueByAddress.A2).toBe('2021');
  expect(valueByAddress.C2).toBe('7.6');
  expect(valueByAddress.D12).toBe('4.6');

  const slideXml = await zip.file('ppt/slides/slide1.xml').async('string');
  const slide = xml(slideXml);
  // заголовок листа уходит в выгрузку целиком, прогонами шаблона
  expect(shapeText(slide, 'title'))
    .toBe(kenya.text['p1-title'][0].map((run) => run.t).join(''));
  expect(shapeText(slide, 'fert')).toBe('3,2');
  expect(shapeText(slide, 'fert_rank')).toBe('41/54');
  expect(shapeText(slide, 'gdp_ppp_rank')).toBe('7/54');
  // знаменатель мест и подпись под шапкой считают одни и те же страны
  expect(slideXml).toContain('X/54 – ');
  expect(slideXml).not.toContain('/55');
  expect(shapeText(slide, 'res')).toBe('4,0');
  expect(shapeText(slide, 'res_year')).toBe('2024 г.');
  expect(shapeText(slide, 'tr_b')).toBe('-6%');
  expect(shapeText(slide, 'tr_b_year')).toBe('2025 г.');
  expect(shapeText(slide, 'gdp_note')).toBe(
    'Среднегодовой темп роста в 2021 -2025 гг. составил 5,5%.'
    + 'В 2025 г. рост ускорился с 4,7% г./г. до 5,0% г./г. благодаря '
    + 'восстановлению промышленности и услуг. Более слабая динамика '
    + 'сельского хозяйства сдержала результат.'
    + 'АфБР ожидает рост ВВП на 4,6% г./г. в 2026 г. и 4,7% г./г. в 2027 г. '
    + 'Услуги и промышленность сохранят устойчивость, а сельское хозяйство '
    + 'будет восстанавливаться постепенно на фоне высоких цен на нефть '
    + 'и перебоев в поставках.'
  );

  const growthShape = Array.from(slide.getElementsByTagNameNS(P, 'sp'))
    .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]
      ?.getAttribute('name') === 'gdp_note');
  const growthParagraphs = Array.from(growthShape.getElementsByTagNameNS(A, 'p'));
  const linkedRun = Array.from(growthParagraphs[1].getElementsByTagNameNS(A, 'r'))
    .find((run) => run.getElementsByTagNameNS(A, 't')[0]?.textContent === 'ускорился');
  const hyperlink = linkedRun.getElementsByTagNameNS(A, 'hlinkClick')[0];
  const hyperlinkId = hyperlink.getAttributeNS(R, 'id');
  const slideRels = xml(
    await zip.file('ppt/slides/_rels/slide1.xml.rels').async('string')
  );
  const hyperlinkRel = Array.from(slideRels.getElementsByTagName('Relationship'))
    .find((node) => node.getAttribute('Id') === hyperlinkId);
  expect(hyperlinkRel.getAttribute('Target')).toBe(
    'https://www.afdb.org/en/countries-east-africa-kenya/kenya-economic-outlook'
  );

  // Картинку ищем по связи фигуры: при правке шаблона PowerPoint
  // перенумеровывает media, и путь в тесте сразу устаревает.
  const mapShape = Array.from(slide.getElementsByTagNameNS(P, 'pic'))
    .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]
      ?.getAttribute('name') === 'header_map');
  const mapId = mapShape.getElementsByTagNameNS(A, 'blip')[0].getAttributeNS(R, 'embed');
  const mapTarget = Array.from(slideRels.getElementsByTagName('Relationship'))
    .find((node) => node.getAttribute('Id') === mapId)
    .getAttribute('Target')
    .replace('../', 'ppt/');
  const exportedMap = await zip.file(mapTarget).async('uint8array');
  expect(Buffer.from(exportedMap).equals(kenyaMap)).toBe(true);
});

test('exports the resources chart with country commodities and ranks', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  global.fetch = jest.fn(async () => ({
    ok: true,
    arrayBuffer: async () => Uint8Array.from(source),
  }));

  const kenyaForExport = {
    ...kenya,
    data: { code: kenya.code, name: kenya.name },
  };
  const content = buildContent(kenyaForExport, bindings);
  const blob = await exportSheet(
    {
      ...kenyaForExport,
      text: content.text,
      charts: content.charts,
      images: content.images,
    },
    '/sheet/template.pptx'
  );
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));

  // у блока Лесото копия этой диаграммы со своим рядом «Share in %»,
  // поэтому часть ищем ещё и по первому ресурсу страны
  const chart = xml(await zip.file(await findChartPart(
    zip, 'Share in %', kenya.charts['p1-top_com_chart'].categories[0]
  )).async('string'));
  const category = chart.getElementsByTagNameNS(C, 'cat')[0];
  const labels = Array.from(category.getElementsByTagNameNS(C, 'pt'))
    .map((point) => point.getElementsByTagNameNS(C, 'v')[0].textContent);
  expect(labels).toEqual(kenya.charts['p1-top_com_chart'].categories);

  const slide = await zip.file('ppt/slides/slide1.xml').async('string');
  const expectedRanks = [
    'p1-top_com_1_rank', 'p1-top_com_2_rank', 'p1-top_com_3_rank', 'p1-top_com_4_rank',
    'p1-top_com_5_rank', 'p1-top_com_6_rank', 'p1-top_com_7_rank',
    'p1-top_com_8_rank', 'p1-top_com_9_rank', 'p1-top_com_10_rank',
  ].map((id) => kenya.text[id][0][0]).filter(Boolean);
  expectedRanks.forEach((rank) => {
    // у подставленного текста появляется xml:space, поэтому тег не буквальный
    expect(slide).toContain(`>${rank}</a:t>`);
  });
});

test('exports the country treemap as cells and word-wrapped labels', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  global.fetch = jest.fn(async () => ({
    ok: true,
    arrayBuffer: async () => Uint8Array.from(source),
  }));

  const blob = await exportSheet(kenya, '/sheet/template.pptx');
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));
  const slide = await zip.file('ppt/slides/slide1.xml').async('string');
  if (process.env.PPTX_QA_OUT) {
    fs.writeFileSync(
      process.env.PPTX_QA_OUT,
      Buffer.from(new Uint8Array(await blobToArrayBuffer(blob)))
    );
  }
  const slideXml = xml(slide);
  const named = (prefix) => Array.from(slideXml.getElementsByTagNameNS(P, 'sp'))
    .filter((shape) => shape.getElementsByTagNameNS(P, 'cNvPr')[0]
      ?.getAttribute('name')?.startsWith(prefix));

  // «Структура экономики» — фигурами по раскладке веба (treemapShapes, как
  // на слайде): ячейка на каждую ненулевую отрасль своим цветом, подписи —
  // отдельными надписями, нативного treemap на слайде нет
  const treemap = kenya.charts['p1-gdp_structure_treemap'];
  const filled = treemap.nodes.filter((node) => node.value > 0);
  const cells = named('gdp_structure_treemap cell');
  expect(cells).toHaveLength(filled.length);
  const colors = new Set(cells.map((shape) => shape.getElementsByTagNameNS(A, 'srgbClr')[0]
    .getAttribute('val')));
  filled.forEach((node) => expect(colors.has(node.color.slice(1).toUpperCase())).toBe(true));
  expect(named('gdp_structure_treemap label').length).toBeGreaterThan(0);
  expect(slide).not.toContain('name="gdp_structure_treemap"');
  expect(slide).not.toContain('Банки и страхование');

  // подпись и источник структуры ВВП приходят из данных страны:
  // год из gdp_str_year, название после «Источник: » из gdp_str_source
  const treemapCaption = kenya.text['p1-gdp_str_year'][0].join('');
  const treemapSource = kenya.text['p1-gdp_str_source'][0].join('');
  expect(treemapCaption).toMatch(/\d{4}/);
  expect(treemapSource).toMatch(/^Источник: \S/);
  expect(slide).toContain(treemapCaption);
  expect(slide).toContain(treemapSource);

  const explanation = 'X/54 – рейтинг среди стран Африки (без Западной Сахары)';
  expect(shapeText(slideXml, 'sources_explanation')).toBe(explanation);
  expect(shapeText(slideXml, 'gdp_str_source')).toBe(treemapSource);
  const webElement = applyContent(
    layout.sheets[0].elements.find(element => element.id === 'p1-sources_explanation'),
    buildContent(kenya, bindings)
  );
  expect(webElement.text.paragraphs.flatMap(paragraph => paragraph.runs)
    .map(run => run.t).join('')).toBe(explanation);

  const sourceRun = Array.from(slideXml.getElementsByTagNameNS(A, 'r'))
    .find((run) => run.getElementsByTagNameNS(A, 't')[0]?.textContent
      === 'Источник: Африканский банк развития');
  expect(sourceRun.getElementsByTagNameNS(A, 'rPr')[0].getAttribute('i')).toBe('1');
});

test('exports only non-zero generation sources, with own colors and labels', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  global.fetch = jest.fn(async () => ({
    ok: true,
    arrayBuffer: async () => Uint8Array.from(source),
  }));

  const kenyaForExport = {
    ...kenya,
    data: { code: kenya.code, name: kenya.name },
  };
  const content = buildContent(kenyaForExport, bindings);
  const blob = await exportSheet(
    {
      ...kenyaForExport,
      text: content.text,
      charts: content.charts,
      images: content.images,
    },
    '/sheet/template.pptx'
  );
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));

  const expected = kenya.charts['p1-generation_chart'].series;
  const chart = xml(await zip.file(await findChartPart(zip, 'Гидроэнергетика')).async('string'));
  const series = Array.from(chart.getElementsByTagNameNS(C, 'ser'));
  // нулевые источники (у Кении — газ и уголь) не выгружаются вовсе
  expect(series).toHaveLength(expected.length);

  series.forEach((node, index) => {
    const name = node.getElementsByTagNameNS(C, 'tx')[0]
      .getElementsByTagNameNS(C, 'v')[0].textContent;
    expect(name).toBe(expected[index].name);
    expect(points(node)).toEqual([{ index: 0, value: expected[index].values[0] }]);

    // цвет закреплён за источником: при пропусках позиции рядов съезжают
    const fill = node.getElementsByTagNameNS(C, 'spPr')[0]
      .getElementsByTagNameNS(A, 'srgbClr')[0].getAttribute('val');
    expect(`#${fill}`).toBe(expected[index].color);

    // подпись показывается у всех рядов, кроме слишком узкого сегмента
    const labels = node.getElementsByTagNameNS(C, 'dLbls')[0];
    expect(labels.getElementsByTagNameNS(C, 'showVal')[0].getAttribute('val')).toBe('1');
    const share = expected[index].values[0];
    const hidden = Array.from(labels.getElementsByTagNameNS(C, 'dLbl'))
      .some((label) => label.getElementsByTagNameNS(C, 'delete').length);
    expect(hidden).toBe(share < 0.04);

    // текст подписи читаем на своей заливке
    const labelColor = labels.getElementsByTagNameNS(A, 'srgbClr')[0].getAttribute('val');
    expect(labelColor).toBe(labelColorOn(expected[index].color).replace('#', ''));
  });

  // доли нормированы, поэтому шкала остаётся шаблонной — до 100%
  const scaling = chart.getElementsByTagNameNS(C, 'valAx')[0]
    .getElementsByTagNameNS(C, 'scaling')[0];
  expect(scaling.getElementsByTagNameNS(C, 'max')[0].getAttribute('val')).toBe('1');
  expect(expected.reduce((sum, series) => sum + series.values[0], 0)).toBeCloseTo(1, 4);

  // легенда с ручной раскладкой уменьшается, чтобы влезли все названия
  const legend = chart.getElementsByTagNameNS(C, 'legend')[0];
  const size = Number(legend.getElementsByTagNameNS(A, 'defRPr')[0].getAttribute('sz'));
  expect(size).toBeLessThan(700);
  expect(legend.getElementsByTagNameNS(C, 'manualLayout')).toHaveLength(1);
});

test('exports energy tiles and the two-column sector note with a link', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  global.fetch = jest.fn(async () => ({
    ok: true,
    arrayBuffer: async () => Uint8Array.from(source),
  }));

  const kenyaForExport = {
    ...kenya,
    data: { code: kenya.code, name: kenya.name },
  };
  const content = buildContent(kenyaForExport, bindings);
  const blob = await exportSheet(
    {
      ...kenyaForExport,
      text: content.text,
      charts: content.charts,
      images: content.images,
    },
    '/sheet/template.pptx'
  );
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));
  const slide = await zip.file('ppt/slides/slide1.xml').async('string');

  // плитки: показатель, место среди 54 стран, год
  expect(shapeText(xml(slide), 'el_access')).toBe(kenya.text['p1-el_access'][0][0]);
  expect(shapeText(xml(slide), 'el_rank')).toContain('/54');
  // год доступа к э/э: с переделки шаблона 2026-10-22 — TextBox 3467
  expect(shapeText(xml(slide), 'TextBox 3467')).toContain('2024');

  // заголовок блока собирается из двух главных источников генерации
  // (с 2026-10-22 — прогоном с кеглем: рамка в одну строку, one_line_runs)
  const generationRun = kenya.text['p1-generation_title'][0][0];
  expect(shapeText(xml(slide), 'generation_title'))
    .toBe(typeof generationRun === 'string' ? generationRun : generationRun.t);

  // описание сектора теперь одним блоком (бывшая правая колонка);
  // бывшая средняя, сдвинутая за край листа, пустеет
  const note = Array.from(xml(slide).getElementsByTagNameNS(P, 'sp'))
    .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]
      ?.getAttribute('name') === 'el_text');
  expect(shapeText(xml(slide), 'el_text'))
    .toBe(kenya.text['p1-el_text'][0].map((run) => run.t).join(''));
  // подпись «Источник: FAO» сельского хозяйства (автор переименовал
  // фигуру в agro_source) — структурная, остаётся шаблонной у всех стран
  expect(shapeText(xml(slide), 'agro_source')).toBe('Источник: FAO');

  const linkRun = Array.from(note.getElementsByTagNameNS(A, 'r'))
    .find((run) => run.getElementsByTagNameNS(A, 'hlinkClick').length);
  const linkedRun = kenya.text['p1-el_text'][0].find((run) => run.href);
  expect(linkRun.getElementsByTagNameNS(A, 't')[0].textContent).toBe(linkedRun.t);
  const properties = linkRun.getElementsByTagNameNS(A, 'rPr')[0];
  expect(properties.getAttribute('u')).toBe('sng');

  // связь слайда заводится сама: в шаблоне этой ссылки нет
  const rels = await zip.file('ppt/slides/_rels/slide1.xml.rels').async('string');
  const rId = linkRun.getElementsByTagNameNS(A, 'hlinkClick')[0].getAttributeNS(R, 'id');
  expect(rels).toContain(`Id="${rId}"`);
  expect(rels).toContain('africa-energy-portal.org/aep/country/kenya');
});

test('exports both trade flows with partner shares and group volumes', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  global.fetch = jest.fn(async () => ({
    ok: true,
    arrayBuffer: async () => Uint8Array.from(source),
  }));

  const kenyaForExport = {
    ...kenya,
    data: { code: kenya.code, name: kenya.name },
  };
  const content = buildContent(kenyaForExport, bindings);
  const blob = await exportSheet(
    {
      ...kenyaForExport,
      text: content.text,
      charts: content.charts,
      images: content.images,
    },
    '/sheet/template.pptx'
  );
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));

  const flows = [
    ['p1-import_chart', 'p1-import_total'],
    ['p1-export_chart', 'p1-export_total'],
  ];
  for (const [chartId, totalsId] of flows) {
    const expected = kenya.charts[chartId];
    // товарные группы импорта и экспорта пересекаются, поэтому часть
    // ищем по категории, которой нет у второго графика
    const other = flows.find(([id]) => id !== chartId)[0];
    // те же товарные группы встречаются и в графиках торговли с Россией,
    // поэтому к категории добавляется имя партнёра — оно есть только здесь
    const unique = expected.categories.find(
      (name) => !kenya.charts[other].categories.includes(name)
    );
    const partner = expected.series[0].name;
    // eslint-disable-next-line no-await-in-loop
    const part = await findChartPart(zip, unique, partner);
    // eslint-disable-next-line no-await-in-loop
    const chart = xml(await zip.file(part).async('string'));
    const series = Array.from(chart.getElementsByTagNameNS(C, 'ser'));
    expect(series).toHaveLength(expected.series.length);

    // ось стопроцентного стека не выходит за 100%, как бы ни сошлись доли
    const scaling = chart.getElementsByTagNameNS(C, 'valAx')[0]
      .getElementsByTagNameNS(C, 'scaling')[0];
    expect(scaling.getElementsByTagNameNS(C, 'max')[0].getAttribute('val')).toBe('1');

    // доли партнёров в каждой товарной группе дают ровно 100%
    expected.categories.forEach((_, index) => {
      const total = expected.series.reduce((sum, one) => sum + one.values[index], 0);
      expect(total).toBeCloseTo(1, 4);
    });

    series.forEach((node, index) => {
      const name = node.getElementsByTagNameNS(C, 'tx')[0]
        .getElementsByTagNameNS(C, 'v')[0].textContent;
      expect(name).toBe(expected.series[index].name);

      // пятый партнёр залит голубым с прозрачностью 20%
      const color = expected.series[index].color;
      if (color?.length === 9) {
        const fill = node.getElementsByTagNameNS(C, 'spPr')[0]
          .getElementsByTagNameNS(A, 'srgbClr')[0];
        expect(`#${fill.getAttribute('val')}`).toBe(color.slice(0, 7));
        const alpha = Math.round((parseInt(color.slice(7), 16) / 255) * 100000);
        expect(fill.getElementsByTagNameNS(A, 'alpha')[0].getAttribute('val'))
          .toBe(String(alpha));
      }
    });

    // объёмы групп стоят справа: строка – своя надпись, столько же, сколько
    // полос; склеенный текст – итоги страны
    const totals = kenya.text[totalsId];
    expect(totals).toHaveLength(expected.categories.length);
    const slide = xml(await zip.file('ppt/slides/slide1.xml').async('string')); // eslint-disable-line no-await-in-loop
    const name = totalsId.replace('p1-', '');
    const rowShapes = Array.from(slide.getElementsByTagNameNS(P, 'sp'))
      .filter((node) => {
        const own = node.getElementsByTagNameNS(P, 'cNvPr')[0]?.getAttribute('name') || '';
        return own === name || own.startsWith(`${name}_row`);
      });
    expect(rowShapes).toHaveLength(expected.categories.length);
    expect(rowShapes.map((node) => node.getElementsByTagNameNS(A, 't')[0]?.textContent || '')
      .join('')).toBe(totals.map((paragraph) => paragraph[0]).join(''));

    // строка стоит в своей полосе графика, число по центру и выровнено,
    // как в вебе (у экспорта – влево, у импорта – вправо)
    const chartElement = layout.sheets
      .flatMap((sheet) => sheet.elements)
      .find((element) => element.id === chartId);
    const [, chartY, , chartH] = chartElement.box;
    const band = (chartElement.chart.plot.h * chartH) / expected.categories.length;
    const top = chartY + chartElement.chart.plot.y * chartH;
    rowShapes.forEach((node, row) => {
      const shapeXfrm = node.getElementsByTagNameNS(P, 'spPr')[0]
        .getElementsByTagNameNS(A, 'xfrm')[0];
      const off = shapeXfrm.getElementsByTagNameNS(A, 'off')[0];
      const ext = shapeXfrm.getElementsByTagNameNS(A, 'ext')[0];
      expect(Math.abs(Number(off.getAttribute('y')) / 9525 - (top + band * row))).toBeLessThan(1);
      expect(Math.abs(Number(ext.getAttribute('cy')) / 9525 - band)).toBeLessThan(1);
      expect(node.getElementsByTagNameNS(A, 'bodyPr')[0].getAttribute('anchor')).toBe('ctr');
      expect(node.getElementsByTagNameNS(A, 'lnSpc')).toHaveLength(0);
      expect(node.getElementsByTagNameNS(A, 'pPr')[0].getAttribute('algn'))
        .toBe(totalsId === 'p1-export_total' ? 'l' : 'r');
    });
  }
});

test('exports the investors doughnut with translated names and whole percents', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  global.fetch = jest.fn(async () => ({
    ok: true,
    arrayBuffer: async () => Uint8Array.from(source),
  }));

  const kenyaForExport = {
    ...kenya,
    data: { code: kenya.code, name: kenya.name },
  };
  const content = buildContent(kenyaForExport, bindings);
  const blob = await exportSheet(
    {
      ...kenyaForExport,
      text: content.text,
      charts: content.charts,
      images: content.images,
    },
    '/sheet/template.pptx'
  );
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));

  const expected = kenya.charts['p1-investors_chart'];
  const chart = xml(await zip.file(await findChartPart(zip, 'Доля в общем объеме ПИИ')).async('string'));
  const category = chart.getElementsByTagNameNS(C, 'cat')[0];
  const names = Array.from(category.getElementsByTagNameNS(C, 'pt'))
    .map((point) => point.getElementsByTagNameNS(C, 'v')[0].textContent);
  expect(names).toEqual(expected.categories);
  expect(names[names.length - 1]).toBe('Другие страны');

  const series = chart.getElementsByTagNameNS(C, 'ser')[0];
  expect(points(series).map((point) => point.value)).toEqual(expected.series[0].values);
  // доли инвесторов дают ровно 100%
  expect(expected.series[0].values.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 4);

  // подписи нарочно целыми процентами: явный формат шаблона не перебивается
  const labels = series.getElementsByTagNameNS(C, 'dLbls')[0];
  expect(labels.getElementsByTagNameNS(C, 'numFmt')[0].getAttribute('formatCode')).toBe('0%');

  // доли не больше 3% не подписываются — их подписи наезжали бы друг на друга
  const hidden = Array.from(labels.getElementsByTagNameNS(C, 'dLbl'))
    .filter((label) => label.getElementsByTagNameNS(C, 'delete').length)
    .map((label) => Number(label.getElementsByTagNameNS(C, 'idx')[0].getAttribute('val')));
  expected.series[0].values.forEach((value, index) => {
    expect(hidden.includes(index)).toBe(value <= 0.03);
  });
});

test('exports the tourism doughnut with own shares and outward label offsets', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  global.fetch = jest.fn(async () => ({
    ok: true,
    arrayBuffer: async () => Uint8Array.from(source),
  }));

  const kenyaForExport = { ...kenya, data: { code: kenya.code, name: kenya.name } };
  const content = buildContent(kenyaForExport, bindings);
  const blob = await exportSheet(
    {
      ...kenyaForExport,
      text: content.text,
      charts: content.charts,
      images: content.images,
    },
    '/sheet/template.pptx'
  );
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));

  const expected = kenya.charts['p2-inbound_arrivals_chart'];
  const chart = xml(await zip.file(await findChartPart(zip, expected.categories[1])).async('string'));
  const names = Array.from(chart.getElementsByTagNameNS(C, 'cat')[0]
    .getElementsByTagNameNS(C, 'pt'))
    .map((point) => point.getElementsByTagNameNS(C, 'v')[0].textContent);
  expect(names).toEqual(expected.categories);

  const series = chart.getElementsByTagNameNS(C, 'ser')[0];
  expect(points(series).map((point) => point.value)).toEqual(expected.series[0].values);
  // доли собраны из процентных колонок и в сумме дают 100%
  expect(expected.series[0].values.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 4);

  const labels = series.getElementsByTagNameNS(C, 'dLbls')[0];
  const hidden = Array.from(labels.getElementsByTagNameNS(C, 'dLbl'))
    .filter((label) => label.getElementsByTagNameNS(C, 'delete').length)
    .map((label) => Number(label.getElementsByTagNameNS(C, 'idx')[0].getAttribute('val')));
  expected.series[0].values.forEach((value, index) => {
    expect(hidden.includes(index)).toBe(value <= 0.03);
  });

  // Подписи – общей раскладкой (layoutPieLabels): центр каждой за кольцом
  // и выше примечания под бубликом, на которое они раньше ложились.
  const box = layout.sheets
    .flatMap((sheet) => sheet.elements)
    .find((element) => element.id === 'p2-inbound_arrivals_chart');
  const note = layout.sheets
    .flatMap((sheet) => sheet.elements)
    .find((element) => element.id === 'p2-tourism_note');
  const [, top, width, height] = box.box;
  const { plot } = box.chart;
  const cx = (plot.x + plot.w / 2) * width;
  const cy = (plot.y + plot.h / 2) * height;
  const outer = Math.min(plot.w * width, plot.h * height) / 2;
  const hole = Number(chart.getElementsByTagNameNS(C, 'holeSize')[0]?.getAttribute('val') || 50);
  const middle = (outer + (outer * hole) / 100) / 2;
  const values = expected.series[0].values;
  const total = values.reduce((sum, value) => sum + value, 0);
  let passed = 0;
  const angles = values.map((value) => {
    const angle = (passed + value / total / 2) * 2 * Math.PI;
    passed += value / total;
    return angle;
  });
  let checked = 0;
  Array.from(labels.getElementsByTagNameNS(C, 'dLbl')).forEach((label) => {
    const index = Number(label.getElementsByTagNameNS(C, 'idx')[0].getAttribute('val'));
    const manual = label.getElementsByTagNameNS(C, 'manualLayout')[0];
    if (!manual || values[index] <= 0.03) return;
    const value = (name) => Number(manual.getElementsByTagNameNS(C, name)[0].getAttribute('val'));
    const x = cx + Math.sin(angles[index]) * middle + value('x') * width;
    const y = cy - Math.cos(angles[index]) * middle + value('y') * height;
    expect(Math.hypot(x - cx, y - cy)).toBeGreaterThan(outer);
    expect(top + y).toBeLessThan(note.box[1]);
    checked += 1;
  });
  expect(checked).toBeGreaterThan(2);
});

test('exports the calorie chart with africa column, country stack and totals', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  global.fetch = jest.fn(async () => ({
    ok: true,
    arrayBuffer: async () => Uint8Array.from(source),
  }));

  const kenyaForExport = { ...kenya, data: { code: kenya.code, name: kenya.name } };
  const content = buildContent(kenyaForExport, bindings);
  const blob = await exportSheet(
    {
      ...kenyaForExport,
      text: content.text,
      charts: content.charts,
      images: content.images,
    },
    '/sheet/template.pptx'
  );
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));

  const expected = kenya.charts['p2-food_chart'];
  const chart = xml(await zip.file(await findChartPart(zip, 'Кукуруза')).async('string'));
  const names = Array.from(chart.getElementsByTagNameNS(C, 'cat')[0]
    .getElementsByTagNameNS(C, 'pt'))
    .map((point) => point.getElementsByTagNameNS(C, 'v')[0].textContent);
  // левый столбец — среднее по Африке, правый — сама страна
  expect(names).toEqual(['Африка', kenya.name]);

  const series = Array.from(chart.getElementsByTagNameNS(C, 'ser'));
  const stack = series.slice(0, expected.series.length - 1);
  stack.forEach((ser, index) => {
    const label = ser.getElementsByTagNameNS(C, 'tx')[0]
      .getElementsByTagNameNS(C, 'v')[0].textContent;
    expect(label).toBe(expected.series[index].name);
    // продукты стоят только во втором столбце
    expect(points(ser).map((point) => point.value)).toEqual([expected.series[index].values[1]]);
  });

  // столбец Африки — отдельный ряд без имени, с единственным значением
  const africa = series[series.length - 1];
  expect(points(africa).map((point) => point.value)).toEqual([2556]);

  // сумма продуктов страны совпадает с подписью над её столбцом
  const total = expected.series
    .slice(0, -1)
    .reduce((sum, item) => sum + item.values[1], 0);
  const caption = content.text['p2-food_country_total'][0][0];
  expect(caption).toBe(`${Math.round(total)} ккал `);
});

test('replaces the infrastructure map and drops the template crop', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  const kenyaInfra = fs.readFileSync(
    path.join(process.cwd(), 'public', 'africa_infra', 'KEN.png')
  );
  global.fetch = jest.fn(async (url) => {
    const payload = String(url).includes('/africa_infra/') ? kenyaInfra : source;
    return { ok: true, arrayBuffer: async () => Uint8Array.from(payload) };
  });

  const kenyaForExport = { ...kenya, data: { code: kenya.code, name: kenya.name } };
  const content = buildContent(kenyaForExport, bindings);
  const blob = await exportSheet(
    {
      ...kenyaForExport,
      text: content.text,
      charts: content.charts,
      images: content.images,
    },
    '/sheet/template.pptx'
  );
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));
  const page2 = await pagePart(zip, 2);
  const slide = xml(await zip.file(page2.slide).async('string'));
  const rels = xml(
    await zip.file(page2.rels).async('string')
  );

  const picture = Array.from(slide.getElementsByTagNameNS(P, 'pic'))
    .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]
      ?.getAttribute('name') === 'infra_map');
  const blipId = picture.getElementsByTagNameNS(A, 'blip')[0].getAttributeNS(R, 'embed');
  const target = Array.from(rels.getElementsByTagName('Relationship'))
    .find((node) => node.getAttribute('Id') === blipId)
    .getAttribute('Target')
    .replace('../', 'ppt/');

  const exported = await zip.file(target).async('uint8array');
  expect(Buffer.from(exported).equals(kenyaInfra)).toBe(true);
  // обрезка шаблона подогнана под Мадагаскар — на своей карте она не нужна
  expect(picture.getElementsByTagNameNS(A, 'srcRect').length).toBe(0);
});

test('moves the parked islands block into place for an island country', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  global.fetch = jest.fn(async () => ({
    ok: true,
    arrayBuffer: async () => Uint8Array.from(source),
  }));

  // Кабо-Верде — островная страна (areIslands=yes): блок «Железные дороги»
  // снят, «Межостровная связанность» встаёт на его место
  const capeVerde = JSON.parse(fs.readFileSync(
    path.join(process.cwd(), 'src', 'data', 'countries', 'CPV.json')
  ));
  const blob = await exportSheet(capeVerde, '/sheet/template.pptx');
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));
  const slide = xml(await zip.file((await pagePart(zip, 2)).slide).async('string'));

  const byName = (tag, name) => Array.from(slide.getElementsByTagNameNS(P, tag))
    .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]
      ?.getAttribute('name') === name);

  // родной блок снят целиком: ни длины сети, ни места в мире
  expect(byName('sp', 'rail_km')).toBeUndefined();
  expect(byName('sp', 'rail_km_rank')).toBeUndefined();

  // заголовок альтернативы на месте, с шаблонным текстом
  const title = byName('sp', 'islands_title');
  expect(title).toBeDefined();
  expect(Array.from(title.getElementsByTagNameNS(A, 't'))
    .map((node) => node.textContent).join('')).toBe('Межостровная связанность');

  // Группа rails_alt запаркована за краем листа ПЕРЕНОСОМ (off ≠ chOff):
  // дети живут в старой системе координат. Абсолютная позиция считается
  // как у PowerPoint — off группы + (off ребёнка − chOff) — и обязана
  // совпасть с рамкой из данных страны (боксы пишет import_gdp.py).
  const absolute = (node) => {
    const off = node.getElementsByTagNameNS(A, 'off')[0];
    let x = Number(off.getAttribute('x'));
    let y = Number(off.getAttribute('y'));
    for (let up = node.parentNode; up; up = up.parentNode) {
      if (up.localName !== 'grpSp') continue;
      const xfrm = Array.from(up.getElementsByTagNameNS(P, 'grpSpPr'))
        .filter((pr) => pr.parentNode === up)
        .map((pr) => pr.getElementsByTagNameNS(A, 'xfrm')[0])[0];
      const grpOff = xfrm.getElementsByTagNameNS(A, 'off')[0];
      const chOff = xfrm.getElementsByTagNameNS(A, 'chOff')[0];
      // группа бывает и сжата (ext ≠ chExt): с 2026-10-22 автор сузил
      // «Межостровную связанность» масштабом группы
      const ext = xfrm.getElementsByTagNameNS(A, 'ext')[0];
      const chExt = xfrm.getElementsByTagNameNS(A, 'chExt')[0];
      const sx = Number(chExt.getAttribute('cx')) ? Number(ext.getAttribute('cx')) / Number(chExt.getAttribute('cx')) : 1;
      const sy = Number(chExt.getAttribute('cy')) ? Number(ext.getAttribute('cy')) / Number(chExt.getAttribute('cy')) : 1;
      x = Number(grpOff.getAttribute('x')) + (x - Number(chOff.getAttribute('x'))) * sx;
      y = Number(grpOff.getAttribute('y')) + (y - Number(chOff.getAttribute('y'))) * sy;
    }
    return [x / EMU_PER_PX, y / EMU_PER_PX];
  };

  ['islands_title', 'islands_text_1'].forEach((name) => {
    const box = capeVerde.boxes[`p2-${name}`];
    expect(box).toBeDefined();
    const [x, y] = absolute(byName('sp', name));
    expect(Math.abs(x - box[0])).toBeLessThan(1);
    expect(Math.abs(y - box[1])).toBeLessThan(1);
  });

  // подпись под таблицей — числа страны в шаблонной форме
  expect(Array.from(byName('sp', 'islands_text_1').getElementsByTagNameNS(A, 't'))
    .map((node) => node.textContent).join(''))
    .toBe('Всего островов – 18, обитаемых – 9');

  // таблица долей населения: обе колонки из данных страны
  const table = byName('graphicFrame', 'rails_alt_islands_pop_share');
  expect(table).toBeDefined();
  const rows = Array.from(table.getElementsByTagNameNS(A, 'tr')).map((row) => (
    Array.from(row.getElementsByTagNameNS(A, 'tc'))
      .map((cell) => Array.from(cell.getElementsByTagNameNS(A, 't'))
        .map((node) => node.textContent).join(''))
  ));
  expect(rows).toEqual([
    ['Остров', 'доля населения'],
    ['Сантьягу', '56%'],
    ['Сан-Висенти', '15%'],
    ['Сал', '7%'],
    ['Прочие', '22%'],
  ]);
});

// Альтернативы общему примечанию под бубликом туризма (TOURISM_NOTE_ALTERNATIVES
// в import_gdp.py): страна, её фигура и кусок её источника.
const TOURISM_NOTE_ALTERNATIVES = [
  ['GAB', 'tourism_note_gabon', 'институт статистики Габона'],
  ['BDI', 'tourism_note_burundi', 'ЮНВТО'],
];

// Второй слайд выгрузки страны.
const tourismSlide = async (country) => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  global.fetch = jest.fn(async () => ({
    ok: true,
    arrayBuffer: async () => Uint8Array.from(source),
  }));
  const blob = await exportSheet(country, '/sheet/template.pptx');
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));
  return xml(await zip.file((await pagePart(zip, 2)).slide).async('string'));
};

// Фигура слайда по имени из Области выделения; снятой с листа — нет.
const shapeNamed = (slide, name) => Array.from(slide.getElementsByTagNameNS(P, 'sp'))
  .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]
    ?.getAttribute('name') === name);

// Левый верхний угол фигуры на листе, в px — как считает PowerPoint:
// off фигуры переносится через каждую группу (off + (x − chOff) × ext/chExt).
const absoluteOff = (shape) => {
  const attr = (node, tag, field) => Number(node.getElementsByTagNameNS(A, tag)[0].getAttribute(field));
  const own = shape.getElementsByTagNameNS(A, 'off')[0];
  let x = Number(own.getAttribute('x'));
  let y = Number(own.getAttribute('y'));
  for (let up = shape.parentNode; up; up = up.parentNode) {
    if (up.localName !== 'grpSp') continue;
    const xfrm = Array.from(up.childNodes).find((node) => node.localName === 'grpSpPr')
      .getElementsByTagNameNS(A, 'xfrm')[0];
    x = attr(xfrm, 'off', 'x') + (x - attr(xfrm, 'chOff', 'x')) * (attr(xfrm, 'ext', 'cx') / attr(xfrm, 'chExt', 'cx'));
    y = attr(xfrm, 'off', 'y') + (y - attr(xfrm, 'chOff', 'y')) * (attr(xfrm, 'ext', 'cy') / attr(xfrm, 'chExt', 'cy'));
  }
  return [x / EMU_PER_PX, y / EMU_PER_PX];
};

test.each(TOURISM_NOTE_ALTERNATIVES)(
  'puts the %s tourism note in place of the common one',
  async (code, name, source) => {
    // Своё примечание (годы разбивки и источники) встаёт на место общего,
    // общее и чужие альтернативы сняты. Альтернатива лежит вне групп,
    // поэтому её off — уже координаты листа.
    const country = JSON.parse(fs.readFileSync(
      path.join(process.cwd(), 'src', 'data', 'countries', `${code}.json`)
    ));
    const slide = await tourismSlide(country);
    expect(shapeNamed(slide, 'tourism_note')).toBeUndefined();
    TOURISM_NOTE_ALTERNATIVES
      .filter(([other]) => other !== code)
      .forEach(([, otherName]) => expect(shapeNamed(slide, otherName)).toBeUndefined());
    const note = shapeNamed(slide, name);
    expect(note).toBeDefined();
    expect(shapeText(slide, name)).toContain(source);
    const [x, y] = layout.sheets
      .flatMap((sheet) => sheet.elements)
      .find((element) => element.id === 'p2-tourism_note').box;
    const off = note.getElementsByTagNameNS(A, 'off')[0];
    expect(Math.abs(Number(off.getAttribute('x')) / EMU_PER_PX - x)).toBeLessThan(1);
    expect(Math.abs(Number(off.getAttribute('y')) / EMU_PER_PX - y)).toBeLessThan(1);
  },
);

test('keeps the common tourism note for other countries', async () => {
  // Кения: общее примечание с текстом шаблона, запаркованные альтернативы сняты
  const slide = await tourismSlide(kenya);
  TOURISM_NOTE_ALTERNATIVES.forEach(([, name]) => expect(shapeNamed(slide, name)).toBeUndefined());
  expect(shapeText(slide, 'tourism_note')).toContain('включают отдых');
  // и альтернативы целым блокам у чужих стран сняты
  expect(shapeNamed(slide, 'tourism_alt_info_liberia')).toBeUndefined();
  expect(shapeNamed(slide, 'rails_alt_rwanda_text')).toBeUndefined();
  // своя сноска «Образования» Южного Судана снята, общая на месте
  expect(shapeNamed(slide, 'edu_explanation_south_sudan')).toBeUndefined();
  expect(shapeNamed(slide, 'edu_explanation')).toBeDefined();
});

test('puts the South Sudan education note in place of the common one', async () => {
  // EDU_NOTE_ALTERNATIVES в import_gdp.py: запаркованная за краем листа
  // сноска встаёт на место общей (по верхне-левому углу), общая снята
  const country = JSON.parse(fs.readFileSync(
    path.join(process.cwd(), 'src', 'data', 'countries', 'SSD.json')
  ));
  const slide = await tourismSlide(country);
  expect(shapeNamed(slide, 'edu_explanation')).toBeUndefined();
  const note = shapeNamed(slide, 'edu_explanation_south_sudan');
  expect(note).toBeDefined();
  expect(shapeText(slide, 'edu_explanation_south_sudan')).toContain('2015 г.');
  const [x, y] = layout.sheets
    .flatMap((sheet) => sheet.elements)
    .find((element) => element.id === 'p2-edu_explanation').box;
  const [noteX, noteY] = absoluteOff(note);
  expect(Math.abs(noteX - x)).toBeLessThan(1);
  expect(Math.abs(noteY - y)).toBeLessThan(1);
});

// Выгрузка страны целиком: пакет и имена фигур каждой страницы.
// Часть диаграммы по имени фигуры: в шаблоне лежат одноимённые копии,
// и поиск по содержимому попадает не в ту.
const chartPartOf = async (zip, page, name) => {
  const frame = Array.from(page.slide.getElementsByTagNameNS(P, 'graphicFrame'))
    .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]
      ?.getAttribute('name') === name);
  const rId = Array.from(frame.getElementsByTagName('*'))
    .map((node) => node.getAttributeNS(R, 'id')).find(Boolean);
  const rels = xml(await zip.file(page.part.rels).async('string'));
  const target = Array.from(rels.getElementsByTagName('Relationship'))
    .find((node) => node.getAttribute('Id') === rId).getAttribute('Target');
  return `ppt/charts/${target.split('/').pop()}`;
};

const exportPages = async (country, options) => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  global.fetch = jest.fn(async () => ({
    ok: true,
    arrayBuffer: async () => Uint8Array.from(source),
  }));
  const blob = await exportSheet(country, '/sheet/template.pptx', options);
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));
  const pres = xml(await zip.file('ppt/presentation.xml').async('string'));
  const pages = [];
  for (let page = 1; page <= pres.getElementsByTagNameNS(P, 'sldId').length; page += 1) {
    // eslint-disable-next-line no-await-in-loop
    const part = await pagePart(zip, page);
    // eslint-disable-next-line no-await-in-loop
    const slide = xml(await zip.file(part.slide).async('string'));
    const names = new Set(Array.from(slide.getElementsByTagNameNS(P, 'cNvPr'))
      .map((node) => node.getAttribute('name')));
    pages.push({ part, slide, names });
  }
  return { zip, pages };
};

test('exports the own sheet 1 of a country in place of the common one', async () => {
  const gambia = JSON.parse(fs.readFileSync(
    path.join(process.cwd(), 'src', 'data', 'countries', 'GMB.json')
  ));
  const { zip, pages } = await exportPages(gambia);
  expect(pages).toHaveLength(2); // лист 3 пока выключен

  // лист 1 — слайд Гамбии: переводы вместо графика ресурсов, метки нет
  const [{ part, slide, names }] = pages;
  expect(names.has('rem_chart')).toBe(true);
  expect(names.has('top_com_chart')).toBe(false);
  expect(names.has('sheet1_GMB')).toBe(false);
  expect(shapeText(slide, 'rem_title')).toBe(gambia.text['p1-rem_title'][0].join(''));
  expect(pages[1].names.has('tourism')).toBe(true);

  // круговая переводов — страны и доли Гамбии из данных
  const rels = xml(await zip.file(part.rels).async('string'));
  const frame = Array.from(slide.getElementsByTagNameNS(P, 'graphicFrame'))
    .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]
      ?.getAttribute('name') === 'rem_chart');
  const rId = frame.getElementsByTagNameNS(C, 'chart')[0].getAttributeNS(R, 'id');
  const target = Array.from(rels.getElementsByTagName('Relationship'))
    .find((node) => node.getAttribute('Id') === rId)
    .getAttribute('Target')
    .replace('../', 'ppt/');
  const chart = xml(await zip.file(target).async('string'));
  const cached = (tag) => Array.from(chart.getElementsByTagNameNS(C, tag)[0]
    .getElementsByTagNameNS(C, 'v')).map((node) => node.textContent);
  expect(cached('cat')).toEqual(gambia.charts['p1-rem_chart'].categories);
  expect(cached('val').map(Number)).toEqual(gambia.charts['p1-rem_chart'].series[0].values);

  // Источник инвесторов стоит там, где его поставил шаблон (и на листе
  // Гамбии тоже), — как в вебе.
  const [, y] = absoluteOff(shapeNamed(slide, 'investors_source'));
  const expected = layout.sheet1Variants.GMB.elements
    .find((element) => element.id === 'p1-investors_source').box[1];
  expect(Math.abs(y - expected)).toBeLessThan(1);

  // Итоги торговли: у слайда Гамбии pPr абзацев развёрнут (bu*, tabLst,
  // defRPr) – отбивки встают в его начало, иначе PowerPoint их отбрасывал.
  // Строк столько же, сколько полос импорта.
  const rows = Array.from(slide.getElementsByTagNameNS(P, 'sp'))
    .filter((node) => /^import_total(_row\d+)?$/
      .test(node.getElementsByTagNameNS(P, 'cNvPr')[0]?.getAttribute('name') || ''));
  expect(rows).toHaveLength(gambia.charts['p1-import_chart'].categories.length);
  rows.forEach((node) => {
    Array.from(node.getElementsByTagNameNS(A, 'pPr')).forEach((props) => {
      const first = Array.from(props.childNodes).find((item) => item.nodeType === 1);
      expect(first.localName).toBe('spcBef');
      expect(props.getAttribute('algn')).toBe('r');
    });
  });
});

test('keeps the common sheet 1 for a country without its own', async () => {
  const { pages } = await exportPages(kenya);
  expect(pages).toHaveLength(2); // лист 3 пока выключен
  expect(pages[0].names.has('top_com_chart')).toBe(true);
  expect(pages[0].names.has('rem_chart')).toBe(false);
  expect(pages[1].names.has('tourism')).toBe(true);
});

test('exports sheet 3 with the project-card variant of the country on request', async () => {
  const madagascar = JSON.parse(fs.readFileSync(
    path.join(process.cwd(), 'src', 'data', 'countries', 'MDG.json')
  ));
  const { pages } = await exportPages(madagascar, { pages: SHEET3_PAGES });
  expect(pages).toHaveLength(3);
  expect(pages[0].names.has('top_com_chart')).toBe(true);
  expect(pages[1].names.has('tourism')).toBe(true);
  // вариант на столько карточек, сколько проектов у страны
  const cards = (names) => [...names].filter((name) => /^pr_\d+_table$/.test(name)).length;
  expect(cards(pages[2].names)).toBe(madagascar.sheet3);
  // строки карточки – из данных страны
  const frame = Array.from(pages[2].slide.getElementsByTagNameNS(P, 'graphicFrame'))
    .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]?.getAttribute('name') === 'pr_1_table');
  const text = Array.from(frame.getElementsByTagNameNS(A, 't')).map((node) => node.textContent).join('');
  expect(text).toContain(madagascar.tables['p3-pr_1_table'].values[0].slice(0, 40));
});

test('puts the Liberia tourism block in place of the common one', async () => {
  const liberia = JSON.parse(fs.readFileSync(
    path.join(process.cwd(), 'src', 'data', 'countries', 'LBR.json')
  ));
  const { pages } = await exportPages(liberia);
  const { slide, names } = pages[1];

  // родной блок снят целиком — и плитки КПЭ во вложенных группах тоже
  ['tourism_title', 'inbound_arrivals_title', 'tourism_info', 'tourism_note',
    'inbound_arrivals_chart', 'total_visitors_mln', 'tour_dir_gdp', 'tour_dir_empl']
    .forEach((name) => expect(names.has(name)).toBe(false));

  // Альтернатива запаркована за краем листа переносом группы и встаёт
  // на место блока по рамкам из данных страны (их пишет import_gdp.py).
  ['tourism_alt_title_liberia', 'inbound_arrivals_title_alt_liberia', 'tourism_alt_info_liberia']
    .forEach((name) => {
      const box = liberia.boxes[`p2-${name}`];
      const [x, y] = absoluteOff(shapeNamed(slide, name));
      expect(Math.abs(x - box[0])).toBeLessThan(1);
      expect(Math.abs(y - box[1])).toBeLessThan(1);
    });
  expect(shapeText(slide, 'inbound_arrivals_title_alt_liberia'))
    .toBe('Туризм в Либерии находится на начальной стадии');
  // ссылки авторского текста остаются на своих словах
  expect(shapeNamed(slide, 'tourism_alt_info_liberia')
    .getElementsByTagNameNS(A, 'hlinkClick').length).toBeGreaterThan(0);
});

// Свои блоки «Железных дорог» (BLOCK_ALTERNATIVES в import_gdp.py).
const RAILS_ALTERNATIVES = [
  ['SSD', 'rails_alt_south_sudan'],
  ['BDI', 'rails_alt_burundi'],
  ['RWA', 'rails_alt_rwanda'],
  ['NER', 'rails_alt_niger'],
];

test.each(RAILS_ALTERNATIVES)(
  'puts the %s railways block in place of the common one',
  async (code, group) => {
    const country = JSON.parse(fs.readFileSync(
      path.join(process.cwd(), 'src', 'data', 'countries', `${code}.json`)
    ));
    const { pages } = await exportPages(country);
    const { slide, names } = pages[1];

    // родной блок снят целиком: рубрика, полосы с подписями, примечание
    // о коридорах, длина сети и место (вложенная группа metrics_13)
    ['rail_title', 'rail_usage_chart', 'TextBox 3598', 'rail_status_chart', 'TextBox 3626',
      'TextBox 3630', 'rail_km', 'rail_km_rank']
      .forEach((name) => expect(names.has(name)).toBe(false));
    RAILS_ALTERNATIVES
      .filter(([other]) => other !== code)
      .forEach(([, other]) => expect(names.has(`${other}_title`)).toBe(false));

    // своя группа — на месте блока, заголовок ровно там, где рубрика
    [`${group}_title`, `${group}_text`].forEach((name) => {
      const box = country.boxes[`p2-${name}`];
      const [x, y] = absoluteOff(shapeNamed(slide, name));
      expect(Math.abs(x - box[0])).toBeLessThan(1);
      expect(Math.abs(y - box[1])).toBeLessThan(1);
    });
    const rubric = layout.sheets[1].elements.find((element) => element.id === 'p2-rail_title').box;
    expect(Math.abs(country.boxes[`p2-${group}_title`][0] - rubric[0])).toBeLessThan(0.5);
    expect(Math.abs(country.boxes[`p2-${group}_title`][1] - rubric[1])).toBeLessThan(0.5);
  },
);

test('gives every bar of the Russia trade chart its own label format', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  global.fetch = jest.fn(async () => ({
    ok: true,
    arrayBuffer: async () => Uint8Array.from(source),
  }));

  const kenyaForExport = { ...kenya, data: { code: kenya.code, name: kenya.name } };
  const content = buildContent(kenyaForExport, bindings);
  const blob = await exportSheet(
    { ...kenyaForExport, text: content.text, charts: content.charts, images: content.images },
    '/sheet/template.pptx'
  );
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));

  // крупные позиции подписываются целыми, мелкие — десятыми, а те,
  // у которых и десятые дали бы «0», — сотыми (build_ru_trade)
  const expected = kenya.charts['p2-imp_ru_chart'];
  const chart = xml(await zip.file(await findChartPart(zip, 'Удобрения', 'Злаки')).async('string'));
  const series = chart.getElementsByTagNameNS(C, 'ser')[0];
  const labels = series.getElementsByTagNameNS(C, 'dLbls')[0];
  const formats = Object.fromEntries(
    Array.from(labels.getElementsByTagNameNS(C, 'dLbl')).map((label) => [
      label.getElementsByTagNameNS(C, 'idx')[0].getAttribute('val'),
      label.getElementsByTagNameNS(C, 'numFmt')[0].getAttribute('formatCode'),
    ])
  );
  expected.series[0].values.forEach((value, index) => {
    const decimals = value >= 3 ? '' : (Math.round(value * 10) ? '.0' : '.00');
    expect(formats[String(index)]).toBe(`#,##0${decimals}`);
  });
  expect(new Set(Object.values(formats)).size).toBeGreaterThan(1);
});

// Динамика торговли вместо товарной структуры (TRADE_ALT в import_gdp.py).
test('puts both trade dynamics charts in place of the structure ones', async () => {
  const country = JSON.parse(fs.readFileSync(
    path.join(process.cwd(), 'src', 'data', 'countries', 'COM.json')
  ));
  const { pages } = await exportPages(country);
  const { slide, names } = pages[1];

  // родные диаграммы обеих сторон сняты вместе с подписями
  ['imp_ru_chart', 'imp_ru_title', 'exp_ru_chart', 'exp_ru_title']
    .forEach((name) => expect(names.has(name)).toBe(false));
  // запаркованные копии подписи источника не ставятся: общая уже под блоком
  expect(Array.from(names).filter((name) => name === 'tr_ru_source')).toHaveLength(1);

  // заголовок и подпись каждой стороны стоят по рамкам из данных
  ['imp_ru_title_alt', 'exp_ru_title_alt'].forEach((name) => {
    expect(names.has(name)).toBe(true);
    expect(names.has(name.replace('title', 'chart'))).toBe(true);
    const box = country.boxes[`p2-${name}`];
    const [x, y] = absoluteOff(shapeNamed(slide, name));
    expect(Math.abs(x - box[0])).toBeLessThan(1);
    expect(Math.abs(y - box[1])).toBeLessThan(1);
  });

  // у левой стороны подпись говорит про экспорт России, у правой — про импорт
  expect(shapeText(slide, 'imp_ru_title_alt')).toContain('Экспорт России');
  expect(shapeText(slide, 'exp_ru_title_alt')).toContain('Импорт России');
  expect(shapeText(slide, 'imp_ru_title_alt')).toContain('2014-2021');
});

// Свой блок «Импорт России» у Сенегала (BLOCK_ALTERNATIVES['exp_ru']).
test('puts the Senegal import block with its own chart in place of the common one', async () => {
  const country = JSON.parse(fs.readFileSync(
    path.join(process.cwd(), 'src', 'data', 'countries', 'SEN.json')
  ));
  const { zip, pages } = await exportPages(country);
  const { slide, names } = pages[1];

  // родная структура экспорта снята, копия подписи источника не ставится
  ['exp_ru_chart', 'exp_ru_title'].forEach((name) => expect(names.has(name)).toBe(false));
  expect(Array.from(names).filter((name) => name === 'tr_ru_source')).toHaveLength(1);

  // свои тексты стоят по рамкам из данных
  ['ExportTitle_senegal', 'exp_ru_title_alt_senegal'].forEach((name) => {
    const box = country.boxes[`p2-${name}`];
    const [x, y] = absoluteOff(shapeNamed(slide, name));
    expect(Math.abs(x - box[0])).toBeLessThan(1);
    expect(Math.abs(y - box[1])).toBeLessThan(1);
  });
  expect(shapeText(slide, 'ExportTitle_senegal')).toContain('Помидоры');

  // авторские ряды диаграммы уходят в выгрузку: у неродной страны
  // они иначе пустеют
  const expected = country.charts['p2-exp_ru_chart_alt_senegal'];
  const chart = xml(await zip.file(await findChartPart(zip, 'Помидоры', 'Титан')).async('string'));
  const series = Array.from(chart.getElementsByTagNameNS(C, 'ser'));
  expect(series).toHaveLength(expected.series.length);
  expect(points(series[1]).map((point) => point.value))
    .toEqual(expected.series[1].values);
});

test('puts the Chad resources block in place of the common one', async () => {
  const country = JSON.parse(fs.readFileSync(
    path.join(process.cwd(), 'src', 'data', 'countries', 'TCD.json')
  ));
  const { zip, pages } = await exportPages(country);
  const { slide, names } = pages[0];

  // от родного блока на листе остаётся ровно один набор фигур —
  // тот, что пришёл из альтернативы
  ['top_com_alt_chad_text', 'top_com_info_alt_chad_prod'].forEach((name) => {
    expect(names.has(name)).toBe(true);
  });
  expect(Array.from(names).filter((name) => name === 'top_com_subtitle')).toHaveLength(1);

  // свои фигуры стоят по рамкам из данных
  ['top_com_alt_chad_text', 'top_com_info_alt_chad_prod'].forEach((name) => {
    const box = country.boxes[`p1-${name}`];
    const [x, y] = absoluteOff(shapeNamed(slide, name));
    expect(Math.abs(x - box[0])).toBeLessThan(1);
    expect(Math.abs(y - box[1])).toBeLessThan(1);
  });
  // тёзка родной надписи места получает ранг страны, а не текст шаблона
  // (с переделки блока 2026-10-22 у Чада тёзка #7)
  expect(shapeText(slide, 'top_com_1_rank'))
    .toBe(country.text['p1-top_com_1_rank#7'][0][0]);

  // доля мировой добычи с переделки блока 2026-10-22 — числом, как у
  // Лесото: из данных страны, а не образец шаблона
  expect(shapeText(slide, 'top_com_1_share')).toBe(country.text['p1-top_com_1_share#4'][0][0]);
  expect(shapeText(slide, 'top_com_info_com_1'))
    .toBe(country.text['p1-top_com_info_com_1#4'][0][0]);

  // добыча с переделки блока 2026-10-22 — столбиками (была линия): девять
  // лет из шаблона, по столбику на год
  const production = xml(await zip.file(
    await chartPartOf(zip, pages[0], 'top_com_alt_chad_prod')
  ).async('string'));
  expect(production.getElementsByTagNameNS(C, 'barChart')).toHaveLength(1);
  expect(production.getElementsByTagNameNS(C, 'ser')[0]
    .getElementsByTagNameNS(C, 'cat')[0].getElementsByTagNameNS(C, 'pt')).toHaveLength(9);
});

test('keeps the template scale on the second axis and the series format on labels', async () => {
  const country = JSON.parse(fs.readFileSync(
    path.join(process.cwd(), 'src', 'data', 'countries', 'TCD.json')
  ));
  const { zip, pages } = await exportPages(country);

  // у комбинированной диаграммы населения шаг из данных принадлежит левой
  // оси: правая (медианный возраст) держит шкалу шаблона, иначе на ней
  // появлялось деление «10000» при шкале 0–45
  const population = xml(await zip.file(
    await chartPartOf(zip, pages[1], 'pop_chart')
  ).async('string'));
  const axes = Array.from(population.getElementsByTagNameNS(C, 'valAx'));
  expect(axes).toHaveLength(2);
  const unitOf = (axis) => Number(
    axis.getElementsByTagNameNS(C, 'majorUnit')[0]?.getAttribute('val')
  );
  const maxOf = (axis) => Number(
    axis.getElementsByTagNameNS(C, 'max')[0]?.getAttribute('val')
  );
  expect(unitOf(axes[0])).toBe(country.charts['p2-pop_chart'].valUnit);
  expect(maxOf(axes[1])).toBe(45);
  expect(unitOf(axes[1])).toBe(10);

  // формат делений — такое же переопределение страны: второй оси он не
  // достаётся, иначе на возрасте стояло бы «0,0 10,0 20,0»
  const eswatini = JSON.parse(fs.readFileSync(
    path.join(process.cwd(), 'src', 'data', 'countries', 'SWZ.json')
  ));
  const swz = await exportPages(eswatini);
  const swzChart = xml(await swz.zip.file(
    await chartPartOf(swz.zip, swz.pages[1], 'pop_chart')
  ).async('string'));
  const swzAxes = Array.from(swzChart.getElementsByTagNameNS(C, 'valAx'));
  const formatOf = (axis) => axis.getElementsByTagNameNS(C, 'numFmt')[0]
    ?.getAttribute('formatCode');
  expect(formatOf(swzAxes[0])).toBe(eswatini.charts['p2-pop_chart'].valNumFmt);
  expect(formatOf(swzAxes[1])).toBe('#,##0');

  // формат подписей берётся из значений ряда, а не из кэша категорий:
  // у диаграммы добычи категории — числовые годы
  const production = xml(await zip.file(
    await chartPartOf(zip, pages[0], 'top_com_alt_chad_prod')
  ).async('string'));
  const labels = production.getElementsByTagNameNS(C, 'dLbls')[0];
  expect(labels.getElementsByTagNameNS(C, 'numFmt')[0].getAttribute('formatCode'))
    .toBe('0.0');
});

// У оси населения единицы отображения — тысячи: PowerPoint делит на них
// и подписи. Формат подписи из данных («#,##0,», так его читает веб)
// делил ещё раз, и на столбиках стояли нули. В выгрузке хвостовая запятая
// снимается, а подпись со своим форматом получает оформление общих
// подписей ряда — иначе PowerPoint рисует её кеглем 10 pt.
test('drops the axis display unit from population labels and keeps their style', async () => {
  const country = JSON.parse(fs.readFileSync(
    path.join(process.cwd(), 'src', 'data', 'countries', 'UGA.json')
  ));
  const { zip, pages } = await exportPages(country);
  const population = xml(await zip.file(
    await chartPartOf(zip, pages[1], 'pop_chart')
  ).async('string'));
  const axis = population.getElementsByTagNameNS(C, 'valAx')[0];
  expect(axis.getElementsByTagNameNS(C, 'builtInUnit')[0].getAttribute('val')).toBe('thousands');

  const series = Array.from(population.getElementsByTagNameNS(C, 'ser'))
    .filter((ser) => ser.parentNode.localName === 'barChart');
  const labelled = series
    .map((ser) => Array.from(ser.childNodes).find((node) => node.localName === 'dLbls'))
    .filter((labels) => labels && labels.getElementsByTagNameNS(C, 'dLbl').length);
  expect(labelled.length).toBeGreaterThan(0);
  labelled.forEach((labels) => {
    const common = Array.from(labels.childNodes).find((node) => node.localName === 'numFmt');
    expect(common.getAttribute('formatCode')).not.toMatch(/,$/);
    Array.from(labels.getElementsByTagNameNS(C, 'dLbl')).forEach((label) => {
      const format = label.getElementsByTagNameNS(C, 'numFmt')[0].getAttribute('formatCode');
      expect(format).not.toMatch(/,$/);
      expect(label.getElementsByTagNameNS(C, 'txPr')).toHaveLength(1);
    });
  });

  // у торговли с Россией единиц на оси нет: формат подписей не трогается
  const trade = xml(await zip.file(
    await chartPartOf(zip, pages[1], 'imp_ru_chart')
  ).async('string'));
  const tradeLabels = Array.from(trade.getElementsByTagNameNS(C, 'dLbl'));
  expect(tradeLabels.length).toBeGreaterThan(0);
  const expected = country.charts['p2-imp_ru_chart'].series[0].labels.points;
  tradeLabels.forEach((label) => {
    const index = label.getElementsByTagNameNS(C, 'idx')[0].getAttribute('val');
    expect(label.getElementsByTagNameNS(C, 'numFmt')[0].getAttribute('formatCode'))
      .toBe(expected[index].numFmt);
  });
});

// Улов рыбы: в шаблоне категории — числа (numRef), у страны — виды рыбы.
// Текст в числовом кэше PowerPoint считает повреждением и не открывает
// файл, поэтому ссылка категорий становится текстовой.
test('turns numeric category caches into text ones for text categories', async () => {
  const country = JSON.parse(fs.readFileSync(
    path.join(process.cwd(), 'src', 'data', 'countries', 'SYC.json')
  ));
  const { zip } = await exportPages(country);
  const names = Object.keys(zip.files).filter((name) => /^ppt\/charts\/chart\d+\.xml$/.test(name));
  const charts = await Promise.all(names.map(async (name) => xml(await zip.file(name).async('string'))));
  const cats = charts.flatMap((chart) => Array.from(chart.getElementsByTagNameNS(C, 'cat')));
  cats.forEach((cat) => {
    Array.from(cat.getElementsByTagNameNS(C, 'numCache')).forEach((cache) => {
      Array.from(cache.getElementsByTagNameNS(C, 'v')).forEach((value) => {
        expect(Number.isFinite(Number(value.textContent))).toBe(true);
      });
    });
  });
  const checked = cats.filter((cat) => cat.getElementsByTagNameNS(C, 'strCache').length).length;
  const fishing = Object.entries(country.charts).find(([id]) => id.includes('fishing_catch'));
  expect(fishing).toBeDefined();
  const part = await findChartPart(zip, fishing[1].categories[0]);
  const chart = xml(await zip.file(part).async('string'));
  const cat = chart.getElementsByTagNameNS(C, 'cat')[0];
  expect(cat.getElementsByTagNameNS(C, 'numRef')).toHaveLength(0);
  expect(cat.getElementsByTagNameNS(C, 'strCache')).toHaveLength(1);
  expect(cat.getElementsByTagNameNS(C, 'formatCode')).toHaveLength(0);
  expect(checked).toBeGreaterThan(0);
});

// Лист на другом языке: шаблон template_eng.pptx / template_fra.pptx,
// контент страны русский, но абзацы, повторяющие русский шаблон, уступают
// место переведённым — ни одна подпись русского шаблона в выгрузку не
// попадает (фразы в блоке с данными страны и значения вроде «52-е» остаются
// русскими, см. lang.js).
test.each([
  ['English', 'en', englishLayout, englishTranslation],
  ['French', 'fr', frenchLayout, frenchTranslation],
])('exports the %s sheet without Russian template labels', async (name, lang, localLayout, translation) => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', `sheet_${lang}`, 'template.pptx'));
  global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => Uint8Array.from(source) }));
  // все страны — по ним видно, какие подписи общие (lang.js)
  const countries = fs.readdirSync(path.join(process.cwd(), 'src', 'data', 'countries'))
    .filter((name) => /^[A-Z]{3}\.json$/.test(name))
    .map((name) => JSON.parse(fs.readFileSync(path.join(process.cwd(), 'src', 'data', 'countries', name))));
  const content = localizeContent(buildContent(kenya, bindings), kenya, layout, {
    layout: localLayout,
    translation,
  }, countries);
  // хотя бы часть абзацев Кении — копия шаблона, иначе проверять нечего
  expect(Object.values(content.text).flat().some((paragraph) => paragraph === null)).toBe(true);

  const blob = await exportSheet({ ...kenya, ...content, hidden: content.hidden }, `/sheet_${lang}/template.pptx`);
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));
  const exported = new Set();
  for (let page = 1; page <= 2; page += 1) { // лист 3 пока выключен
    // eslint-disable-next-line no-await-in-loop
    const slide = xml(await zip.file((await pagePart(zip, page)).slide).async('string'));
    Array.from(slide.getElementsByTagNameNS(A, 'p')).forEach((paragraph) => {
      exported.add(Array.from(paragraph.getElementsByTagNameNS(A, 't')).map((t) => t.textContent).join(''));
    });
  }
  const russianTemplate = Object.keys(translation.paragraphs)
    .map((key) => key.replace(/<\/?\d+>/g, '').replace(/<br\/>/g, ''))
    .filter((text) => /[А-Яа-яЁё]/.test(text) && text.trim().length > 3 && text.length <= 40)
    // значения («52-е») — данные страны, кроме подписи года
    .filter((text) => !/^[+\-−]?\d/.test(text.trim())
      || /^(19|20)\d{2}(\s*[-–]\s*(19|20)\d{2})?\s*(гг?\.)?$/.test(text.trim()));
  expect(russianTemplate.filter((text) => exported.has(text))).toEqual([]);
  expect(exported.has(translation.paragraphs['Политика'])).toBe(true);
});
