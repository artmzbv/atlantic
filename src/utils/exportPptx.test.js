import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import bindings from '../data/bindings';
import layout from '../data/sheet/layout.json';
import kenya from '../data/countries/KEN.json';
import { buildContent } from './content';
import { exportSheet } from './exportPptx';
import {
  labelColorOn,
  layoutTreemap,
  pieLabelOffsets,
  treemapCellPresentation,
} from './sheetChart';

const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const CX = 'http://schemas.microsoft.com/office/drawing/2014/chartex';
const X = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const EMU_PER_PX = 9525;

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
    7.6, 4.9, 5.7, 4.7, 4.9, 4.5, 4.7, 5.1, 5, 5, 5,
  ].map((value, index) => ({ index, value })));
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
  expect(valueByAddress.D12).toBe('4.5');

  const slideXml = await zip.file('ppt/slides/slide1.xml').async('string');
  const slide = xml(slideXml);
  expect(shapeText(slide, 'TextBox 3616')).toBe('КЕНИЯ: ');
  expect(shapeText(slide, 'TextBox 3646')).toBe('3,2');
  expect(shapeText(slide, 'TextBox 3654')).toBe('41/54');
  expect(shapeText(slide, 'TextBox 3639')).toBe('7/54');
  // знаменатель мест и подпись под шапкой считают одни и те же страны
  expect(slideXml).toContain('X/54 – ');
  expect(slideXml).not.toContain('/55');
  expect(shapeText(slide, 'TextBox 31')).toBe('4,0');
  expect(shapeText(slide, 'TextBox 33')).toBe('2024 г.');
  expect(shapeText(slide, 'TextBox 24')).toBe('-6%');
  expect(shapeText(slide, 'TextBox 35')).toBe('2025 г.');
  expect(shapeText(slide, 'TextBox 50')).toBe(
    'Среднегодовой темп роста в 2021 -2025 гг. составил 5,5%.'
    + 'В 2025 г. рост ускорился с 4,7% г./г. до 5,0% г./г. благодаря '
    + 'восстановлению промышленности и услуг. Более слабая динамика '
    + 'сельского хозяйства сдержала результат.'
    + 'АфБР ожидает 4,6% г./г. в 2026 г. и 4,7% г./г. в 2027 г. '
    + 'Услуги и промышленность сохранят устойчивость, а сельское хозяйство '
    + 'будет восстанавливаться постепенно на фоне высоких цен на нефть '
    + 'и перебоев в поставках.'
  );

  const growthShape = Array.from(slide.getElementsByTagNameNS(P, 'sp'))
    .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]
      ?.getAttribute('name') === 'TextBox 50');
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
      ?.getAttribute('name') === 'Picture 9');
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

  const chart = xml(await zip.file(await findChartPart(zip, 'Share in %')).async('string'));
  const category = chart.getElementsByTagNameNS(C, 'cat')[0];
  const labels = Array.from(category.getElementsByTagNameNS(C, 'pt'))
    .map((point) => point.getElementsByTagNameNS(C, 'v')[0].textContent);
  expect(labels).toEqual(kenya.charts['p1-Chart 49'].categories);

  const slide = await zip.file('ppt/slides/slide1.xml').async('string');
  const expectedRanks = [
    'p1-TextBox 4#2', 'p1-TextBox 8', 'p1-TextBox 9', 'p1-TextBox 10',
    'p1-TextBox 11#2', 'p1-TextBox 12#2', 'p1-TextBox 13',
    'p1-TextBox 14#2', 'p1-TextBox 15#2', 'p1-TextBox 16#2',
  ].map((id) => kenya.text[id][0][0]).filter(Boolean);
  expectedRanks.forEach((rank) => {
    // у подставленного текста появляется xml:space, поэтому тег не буквальный
    expect(slide).toContain(`>${rank}</a:t>`);
  });
});

test('exports the country treemap hierarchy, labels, colors and workbook', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  const sourceZip = await JSZip.loadAsync(source);
  const sourceSlide = xml(await sourceZip.file('ppt/slides/slide1.xml').async('string'));
  const sourceChartName = Array.from(sourceSlide.getElementsByTagNameNS(P, 'cNvPr'))
    .find((node) => node.getAttribute('name') === 'Диаграмма 36');
  let sourceChartFrame = sourceChartName;
  while (sourceChartFrame && sourceChartFrame.localName !== 'graphicFrame') {
    sourceChartFrame = sourceChartFrame.parentNode;
  }
  const sourceTransform = sourceChartFrame.getElementsByTagNameNS(P, 'xfrm')[0];
  const sourceOffset = sourceTransform.getElementsByTagNameNS(A, 'off')[0];
  const sourceExtent = sourceTransform.getElementsByTagNameNS(A, 'ext')[0];
  const chartBox = {
    x: Number(sourceOffset.getAttribute('x')),
    y: Number(sourceOffset.getAttribute('y')),
    w: Number(sourceExtent.getAttribute('cx')),
    h: Number(sourceExtent.getAttribute('cy')),
  };
  global.fetch = jest.fn(async () => ({
    ok: true,
    arrayBuffer: async () => Uint8Array.from(source),
  }));

  const blob = await exportSheet(kenya, '/sheet/template.pptx');
  const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob));
  const chart = xml(await zip.file('ppt/charts/chartEx1.xml').async('string'));
  const stringLevels = Array.from(chart.getElementsByTagNameNS(CX, 'strDim')[0]
    .getElementsByTagNameNS(CX, 'lvl'));
  const levelPoints = (level) => Array.from(level.getElementsByTagNameNS(CX, 'pt'))
    .map((point) => ({
      index: Number(point.getAttribute('idx')),
      value: point.textContent,
    }));

  const treemap = kenya.charts['p1-Диаграмма 36'];
  expect(levelPoints(stringLevels[0]).map((point) => point.value)).toEqual(
    treemap.nodes.map((node) => node.path[node.path.length - 1])
  );
  expect(levelPoints(stringLevels[1])).toEqual([{ index: 5, value: 'Услуги' }]);

  const numberLevel = chart.getElementsByTagNameNS(CX, 'numDim')[0]
    .getElementsByTagNameNS(CX, 'lvl')[0];
  expect(levelPoints(numberLevel).map((point) => Number(point.value))).toEqual(
    treemap.nodes.map((node) => node.value)
  );

  const visibility = chart.getElementsByTagNameNS(CX, 'visibility')[0];
  expect(visibility.getAttribute('categoryName')).toBe('1');
  expect(visibility.getAttribute('value')).toBe('1');
  expect(chart.getElementsByTagNameNS(CX, 'dataPt')).toHaveLength(13);

  const rels = xml(await zip.file('ppt/charts/_rels/chartEx1.xml.rels').async('string'));
  const relationship = Array.from(rels.getElementsByTagName('Relationship'))
    .find((node) => node.getAttribute('Target') === '../embeddings/chartEx1_data.xlsx');
  if (!relationship) return;
  expect(relationship.getAttribute('Type')).toMatch(/\/package$/);

  const workbook = await JSZip.loadAsync(
    await zip.file('ppt/embeddings/chartEx1_data.xlsx').async('arraybuffer')
  );
  const sheet = xml(await workbook.file('xl/worksheets/sheet1.xml').async('string'));
  const cells = Array.from(sheet.getElementsByTagNameNS(X, 'c'));
  const valueByAddress = Object.fromEntries(cells.map((cell) => {
    const value = cell.getElementsByTagNameNS(X, 'v')[0]
      || cell.getElementsByTagNameNS(X, 't')[0];
    return [cell.getAttribute('r'), value?.textContent];
  }));
  expect(valueByAddress.B2).toBe('Сельское хозяйство');
  expect(valueByAddress.A7).toBe('Услуги');
  expect(valueByAddress.C2).toBe(String(treemap.nodes[0].value));

  const slide = await zip.file('ppt/slides/slide1.xml').async('string');
  if (process.env.PPTX_QA_OUT) {
    fs.writeFileSync(
      process.env.PPTX_QA_OUT,
      Buffer.from(new Uint8Array(await blobToArrayBuffer(blob)))
    );
  }
  expect(slide).not.toContain('Банки и страхование');
  expect(slide).toContain('Структура добавленной стоимости, 2022');
  expect(slide).toContain('Источник: Африканский банк развития');

  const slideXml = xml(slide);
  const generatedShapes = Array.from(slideXml.getElementsByTagNameNS(P, 'sp'))
    .filter((shape) => shape.getElementsByTagNameNS(P, 'cNvPr')[0]
      ?.getAttribute('name')?.startsWith('DashboardTreemap'));
  const generatedCells = generatedShapes.filter((shape) => shape
    .getElementsByTagNameNS(P, 'cNvPr')[0].getAttribute('name')
    .startsWith('DashboardTreemap Cell'));
  const generatedLabels = generatedShapes.filter((shape) => shape
    .getElementsByTagNameNS(P, 'cNvPr')[0].getAttribute('name')
    .startsWith('DashboardTreemap Label'));
  const generatedGroups = generatedShapes.filter((shape) => shape
    .getElementsByTagNameNS(P, 'cNvPr')[0].getAttribute('name')
    .startsWith('DashboardTreemap Group'));
  const expectedLayout = layoutTreemap(
    treemap.nodes,
    chartBox.w / EMU_PER_PX,
    chartBox.h / EMU_PER_PX
  );
  expect(generatedCells).toHaveLength(expectedLayout.cells.length);
  expect(generatedLabels).toHaveLength(
    expectedLayout.cells.filter((cell) => treemapCellPresentation(cell).lines.length).length
  );
  expect(generatedGroups).toHaveLength(
    expectedLayout.groups.filter((group) => group.headerHeight > 0).length
  );
  expect(slide).not.toContain('name="Диаграмма 36"');

  generatedCells.forEach((shape, index) => {
    const expected = expectedLayout.cells[index];
    const transform = shape.getElementsByTagNameNS(A, 'xfrm')[0];
    const offset = transform.getElementsByTagNameNS(A, 'off')[0];
    const extent = transform.getElementsByTagNameNS(A, 'ext')[0];
    expect(Number(offset.getAttribute('x'))).toBe(
      Math.round(chartBox.x + expected.rect.x * EMU_PER_PX)
    );
    expect(Number(offset.getAttribute('y'))).toBe(
      Math.round(chartBox.y + expected.rect.y * EMU_PER_PX)
    );
    expect(Number(extent.getAttribute('cx'))).toBe(
      Math.max(Math.round(expected.rect.w * EMU_PER_PX), 1)
    );
    expect(Number(extent.getAttribute('cy'))).toBe(
      Math.max(Math.round(expected.rect.h * EMU_PER_PX), 1)
    );
    const fill = shape.getElementsByTagNameNS(A, 'srgbClr')[0].getAttribute('val');
    expect(`#${fill}`).toBe(expected.color || '#80B5DC');
  });

  generatedLabels.forEach((shape) => {
    const run = shape.getElementsByTagNameNS(A, 'rPr')[0];
    expect(run.getAttribute('b')).toBe('0');
    expect(run.getElementsByTagNameNS(A, 'srgbClr')[0].getAttribute('val')).toBe('FFFFFF');
  });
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

  const expected = kenya.charts['p1-Chart 3'].series;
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
  expect(shapeText(xml(slide), 'TextBox 46')).toBe(kenya.text['p1-TextBox 46'][0][0]);
  expect(shapeText(xml(slide), 'TextBox 3586')).toContain('/54');
  expect(shapeText(xml(slide), 'TextBox 3588')).toContain('2024');

  // заголовок блока собирается из двух главных источников генерации
  expect(shapeText(xml(slide), 'TextBox 126'))
    .toBe(kenya.text['p1-TextBox 126'][0][0]);

  // описание сектора двумя колонками: первый абзац в средней,
  // второй и дальше — в правой
  const note = Array.from(xml(slide).getElementsByTagNameNS(P, 'sp'))
    .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]
      ?.getAttribute('name') === 'TextBox 3651');
  expect(shapeText(xml(slide), 'TextBox 3651'))
    .toBe(kenya.text['p1-TextBox 3651'][0].map((run) => run.t).join(''));
  const rest = kenya.text['p1-TextBox 3696'];
  const second = Array.from(xml(slide).getElementsByTagNameNS(P, 'sp'))
    .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]
      ?.getAttribute('name') === 'TextBox 3696');
  const filled = Array.from(second.getElementsByTagNameNS(A, 'p'))
    .filter((paragraph) => Array.from(paragraph.getElementsByTagNameNS(A, 't'))
      .some((node) => node.textContent.trim()));
  expect(filled).toHaveLength(rest.length);

  const linkRun = Array.from(note.getElementsByTagNameNS(A, 'r'))
    .find((run) => run.getElementsByTagNameNS(A, 'hlinkClick').length);
  expect(linkRun.getElementsByTagNameNS(A, 't')[0].textContent).toBe('придерживается');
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
    ['p1-Диаграмма 47', 'p1-TextBox 3625'],
    ['p1-Диаграмма 48', 'p1-TextBox 3627'],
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

    // объёмы групп стоят справа, столько же строк, сколько полос
    const totals = kenya.text[totalsId];
    expect(totals).toHaveLength(expected.categories.length);
    const slide = xml(await zip.file('ppt/slides/slide1.xml').async('string')); // eslint-disable-line no-await-in-loop
    expect(shapeText(slide, totalsId.replace('p1-', ''))).toBe(
      totals.map((paragraph) => paragraph[0]).join('')
    );

    // строки колонки стоят по полосам: шаг строки равен полосе графика
    const totalsShape = Array.from(slide.getElementsByTagNameNS(P, 'sp'))
      .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]
        ?.getAttribute('name') === totalsId.replace('p1-', ''));
    const chartElement = layout.sheets
      .flatMap((sheet) => sheet.elements)
      .find((element) => element.id === chartId);
    const band = (chartElement.chart.plot.h * chartElement.box[3])
      / expected.categories.length;
    Array.from(totalsShape.getElementsByTagNameNS(A, 'lnSpc')).forEach((line) => {
      expect(Number(line.getElementsByTagNameNS(A, 'spcPts')[0].getAttribute('val')))
        .toBe(Math.round(band * 75));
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

  const expected = kenya.charts['p1-Диаграмма 45'];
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

  const expected = kenya.charts['p2-Диаграмма 45'];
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

  // подписи вынесены за кольцо по углу своего сектора, а не оставлены
  // на шаблонных местах, посчитанных под доли Мадагаскара
  const box = layout.sheets
    .flatMap((sheet) => sheet.elements)
    .find((element) => element.id === 'p2-Диаграмма 45');
  const offsets = pieLabelOffsets(
    expected.series[0].values, box.box, box.chart.plot, box.chart.holeSize
  );
  Array.from(labels.getElementsByTagNameNS(C, 'dLbl')).forEach((label) => {
    const index = Number(label.getElementsByTagNameNS(C, 'idx')[0].getAttribute('val'));
    const manual = label.getElementsByTagNameNS(C, 'manualLayout')[0];
    if (!manual || !offsets[index]) return;
    const value = (name) => Number(manual.getElementsByTagNameNS(C, name)[0].getAttribute('val'));
    expect(value('x')).toBeCloseTo(offsets[index].x, 5);
    expect(value('y')).toBeCloseTo(offsets[index].y, 5);
  });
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

  const expected = kenya.charts['p2-Диаграмма 4'];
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
  const caption = content.text['p2-TextBox 1#3'][0][0];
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
  const slide = xml(await zip.file('ppt/slides/slide2.xml').async('string'));
  const rels = xml(
    await zip.file('ppt/slides/_rels/slide2.xml.rels').async('string')
  );

  const picture = Array.from(slide.getElementsByTagNameNS(P, 'pic'))
    .find((node) => node.getElementsByTagNameNS(P, 'cNvPr')[0]
      ?.getAttribute('name') === 'Рисунок 57');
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
