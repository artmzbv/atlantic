import template3 from '../data/templates/template_3/layout.json';
import template1 from '../data/templates/template_1/layout.json';
import template2 from '../data/templates/template_2/layout.json';
import { prepareTemplateContent, prepareTemplateLayout } from './templateContent';
import { niceScale, makeFormatter, labelText, layoutTreemap, categoryAxisPlan } from './sheetChart';
import { applyContent } from './content';

const country = { code: 'BRN', name: 'Бруней', data: { sourceProfile: 'selected-countries', rankTotal: 12 } };
const plain = (value) => Array.isArray(value) ? value.map(plain).join('')
  : value && typeof value === 'object' ? plain(value.runs || value.t) : String(value ?? '');
const element = (name, value, extra = {}) => ({
  id: `p2-${name}`, targetId: `p2-${name}`, targetPage: 2, name, kind: 'text',
  box: [0, 0, 500, 100], text: { paragraphs: [{ runs: [{ t: value, sz: 12 }] }] }, ...extra,
});
const layout = (elements) => ({ templateId: 'template_2', templateCountry: 'GHA', sheets: [{ index: 2, elements }] });

test.each([false, true])('starts the Canadian agro chart at zero with signed stocks, forPowerPoint=%s', (forPowerPoint) => {
  const canada = require('../data/countries/CAN.json');
  const layout = prepareTemplateLayout(template3);
  const sheet = layout.sheets.find(page => page.elements.some(item => item.name === 'agro_chart'));
  const slot = sheet.elements.find(item => item.name === 'agro_chart');
  const original = canada.charts['p1-agro_chart'];
  const prepared = prepareTemplateContent(canada, { charts: canada.charts }, layout, { forPowerPoint });
  const chart = applyContent(slot, prepared.pageOverrides[sheet.index]).chart;
  expect(chart.series.map(item => item.values)).toEqual(original.series.map(item => item.values));
  expect(chart.series.some(item => item.values.some(value => value < 0))).toBe(true);
  const scale = niceScale(chart.series.flatMap(item => item.values), {
    ...chart.axis, valMin: chart.valMin, valMax: chart.valMax, valUnit: chart.valUnit,
  });
  expect(scale.ticks).toEqual([0, 10, 20, 30, 40]);
});

test('keeps wrapped and top-aligned politics text when expanding the PowerPoint textbox', () => {
  const germany = require('../data/countries/DEU.json');
  const target = prepareTemplateLayout(template3);
  const page = target.sheets[0];
  const slot = page.elements.find(item => item.name === 'pol_text');
  const prepared = prepareTemplateContent(germany, { text: germany.text }, target, { forPowerPoint: true });
  const box = prepared.pageOverrides[page.index].boxes[slot.id];
  expect(box[3]).toBeGreaterThan(slot.box[3]);
  expect(prepared.templateTextStyles[slot.id]).toMatchObject({ wrap: true, anchor: 'flex-start', preserveSize: true });
});

test.each([template1, template3])('keeps the GDP value axis readable in $templateId', (template) => {
  const target = prepareTemplateLayout(template);
  const { index, elements } = target.sheets.find(sheet => sheet.elements.some(item => item.name === 'gdp_chart' && item.chart));
  const slot = elements.find(item => item.name === 'gdp_chart' && item.chart);
  const values = [6.5, 12, .5, 2.6, 4.6, -3.3, 7.9];
  const inputs = { charts: { 'p1-gdp_chart': { series: [{ name: 'Саудовская Аравия, МВФ', values }] } } };
  for (const forPowerPoint of [false, true]) {
    const prepared = prepareTemplateContent({ ...country, code: 'SAU' }, inputs, target, { forPowerPoint });
    const chart = applyContent(slot, prepared.pageOverrides[index]).chart;
    expect(chart).toMatchObject({ valMin: -4, valMax: 14, valUnit: 2 });
    expect(chart.series[0].values).toEqual(values);
  }
});

test.each([template1, template3])('preserves complete prose in exported $templateId', (template) => {
  const target = prepareTemplateLayout(template);
  const names = new Set(['description', 'news_internal_1', 'news_international_1', 'inv_pr_list', 'pr_ru_list']);
  const slots = target.sheets.flatMap(({ index, elements }) => elements.filter(item => names.has(item.name))
    .map(item => ({ item, page: index })));
  const prose = 'Длинный текст с деталями инвестиционного проекта и его участниками. '.repeat(10)
    + 'Последнее предложение остаётся в блоке.';
  const text = Object.fromEntries(slots.map(({ item }) => [item.canonicalId || item.sourceId || item.id, [[prose]]]));
  const result = prepareTemplateContent(country, { text }, target, { forPowerPoint: true });

  expect(slots).toHaveLength(template.templateId === 'template_3' ? 5 : 3);
  for (const { item, page } of slots) {
    expect(plain(result.pageOverrides[page].text[item.id])).toContain(prose);
  }
});

test.each([false, true])('keeps authored GDP label years and labels each line from its outer side, forPowerPoint=%s', (forPowerPoint) => {
  const target = prepareTemplateLayout(template3);
  const chart = { categories: ['2024', '2025', '2026', '2027', '2028'], series: [
    { name: 'Бруней, МВФ', values: [4, 0, 3.5, null, 2] },
    { name: 'Мир, МВФ', values: [2, 8, 3.5, 3.4, 3.1] },
  ] };
  const output = prepareTemplateContent(country, { charts: { 'p1-gdp_chart': chart } }, target, { forPowerPoint });
  const [countrySeries, worldSeries] = output.pageOverrides[2].charts['p1-gdp_chart'].series;
  expect(Object.keys(countrySeries.labels.points)).toEqual(['1', '2']);
  expect(Object.keys(worldSeries.labels.points)).toEqual(['1', '2', '3']);
  expect(Object.values(countrySeries.labels.points)).toEqual([
    { showVal: true, position: 'b' },
    { showVal: true, position: 't' },
  ]);
  expect(Object.values(worldSeries.labels.points)).toEqual([
    { showVal: true, position: 't' },
    { showVal: true, position: 'b' },
    { showVal: true, position: 'b' },
  ]);
});

test.each([false, true])('flips GDP label sides when the lines cross, forPowerPoint=%s', (forPowerPoint) => {
  const argentina = require('../data/countries/ARG.json');
  const target = prepareTemplateLayout(template3);
  const content = prepareTemplateContent(argentina, { charts: argentina.charts }, target, { forPowerPoint });
  const [national, world] = content.pageOverrides[2].charts['p1-gdp_chart'].series;
  expect(national.labels.points[4].position).toBe('t');
  expect(world.labels.points[4].position).toBe('b');
  expect(national.labels.points[5].position).toBe('b');
  expect(world.labels.points[5].position).toBe('t');
});

test.each([false, true])('fills the infrastructure source slot, forPowerPoint=%s', (forPowerPoint) => {
  const target = prepareTemplateLayout(template3);
  const original = prepareTemplateContent(country, {}, target, { forPowerPoint }).pageOverrides[1];
  expect(plain(original.text['p1-infra_source'])).toBe('Источник:');
  expect(original.hidden).toContain('p1-infra_map_source');
  const input = { ...country, data: { ...country.data, infra_source: 'Национальная транспортная статистика' } };
  const page = prepareTemplateContent(input, {}, target, { forPowerPoint }).pageOverrides[1];
  expect(plain(page.text['p1-infra_source'])).toBe('Источник: Национальная транспортная статистика');
  expect(page.boxes['p1-infra_source'][2]).toBeGreaterThan(200);
});

test.each([template1, template3])('sets the calorie axis step and raises its legend in $templateId', (template) => {
  const target = prepareTemplateLayout(template);
  const sheet = target.sheets.find(item => item.elements.some(element => element.name === 'food_chart'));
  const element = sheet.elements.find(item => item.name === 'food_chart');
  const canonical = { charts: { 'p2-food_chart': {
    categories: ['Мир', 'Бруней'], series: [{ name: 'Рис', values: [3100, 4200] }],
    valUnit: 500, valAuto: true,
  } } };
  for (const forPowerPoint of [false, true]) {
    const result = prepareTemplateContent(country, canonical, target, { forPowerPoint }).pageOverrides[sheet.index];
    const chart = result.charts[element.id];
    expect(chart.valUnit).toBe(1000);
    expect(chart.legendBox).toMatchObject({ x: element.chart.legend.box.x, w: element.chart.legend.box.w });
    expect(chart.legendBox.y).toBeCloseTo(element.chart.legend.box.y - 4 / element.box[3], 6);
    expect(chart.authoredLegendBoxAdjusted).toBe(true);
    expect(applyContent(element, result).chart.valUnit).toBe(1000);
  }
});

test.each([false, true])('raises the education enrollment title in template 3, forPowerPoint=%s', (forPowerPoint) => {
  const target = prepareTemplateLayout(template3);
  const title = target.sheets[0].elements.find(item => item.name === 'enrollment_title');
  const { pageOverrides } = prepareTemplateContent(country, {}, target, { forPowerPoint });
  const placed = applyContent(title, pageOverrides[1]);
  expect(placed.box).toEqual([title.box[0], title.box[1] - 5, ...title.box.slice(2)]);
  expect(placed.text).toEqual(title.text);
});

test.each([false, true])('shows complete trade titles with the template style, forPowerPoint=%s', (forPowerPoint) => {
  const target = prepareTemplateLayout(template3);
  const { elements } = target.sheets.find(sheet => sheet.index === 3);
  const title = elements.find(item => item.name === 'export_title');
  const caption = elements.find(item => item.name === 'export_caption' && item.box[0] > 0);
  const otherTitle = elements.find(item => item.name === 'import_title');
  const inFull = 'Главная группа экспорта – электрооборудование без аппаратуры связи и дисплейных модулей';
  const importText = 'Главная группа импорта – нефть сырая';
  const { pageOverrides, templateTextStyles } = prepareTemplateContent(country,
    { text: { 'p1-export_subtitle': [[inFull]], 'p1-import_subtitle': [[importText]] } }, target, { forPowerPoint });
  const page = { ...pageOverrides[3], templateTextStyles };
  const applied = applyContent(title, page);
  expect(applied.text.paragraphs[0].runs[0]).toMatchObject({
    ...title.text.paragraphs[0].runs[0], t: inFull,
  });
  expect(applied.text.wrap).toBe(true);
  expect(applied.box.slice(0, 2)).toEqual(title.box.slice(0, 2));
  expect(applyContent(caption, page).box[1]).toBeGreaterThan(caption.box[1]);
  expect(applyContent(otherTitle, page).box).toEqual(otherTitle.box);
  expect(plain(page.text[otherTitle.id])).toBe(importText);
});

test.each([false, true])('keeps the authored reserve number and unit sizes in template 3, forPowerPoint=%s', (forPowerPoint) => {
  const target = prepareTemplateLayout(template3);
  const { elements } = target.sheets.find(sheet => sheet.index === 3);
  const reserve = elements.find(item => item.name === 'res');
  const caption = elements.find(item => item.name === 'res_year');
  const result = prepareTemplateContent({ ...country, data: { res_year: 2025 } },
    { text: { 'p1-res': [['15,6']] } }, target, { forPowerPoint });
  const page = result.pageOverrides[3];
  const value = applyContent(reserve, page);
  const note = applyContent(caption, page);
  expect(value.text.paragraphs[0].runs.map(({ t, sz }) => [t, sz])).toEqual([['15,6', 34.67], [' мес.', 18.67]]);
  expect(note.text.paragraphs[0].runs[0]).toMatchObject({ t: 'резервы в месяцах импорта, 2025 г.', sz: 13.33 });
  expect(value.box[2]).toBeGreaterThan(reserve.box[2]);
  expect(value.box.slice(0, 2)).toEqual(reserve.box.slice(0, 2));
});

test.each([false, true])('keeps the two authored numeric digital world references in template 3, forPowerPoint=%s', (forPowerPoint) => {
  const target = prepareTemplateLayout(template3);
  const input = { ...country, data: { ...country.data, price_mob_internet_source_sheet: 'dig' } };
  const { pageOverrides } = prepareTemplateContent(input, {}, target, { forPowerPoint });
  const { elements } = target.sheets.find(sheet => sheet.index === 2);
  const mobile = elements.find(item => item.name === 'price_mob_internet_benchmark');
  const broadband = elements.find(item => item.semanticName === 'fixed_internet_world_reference');

  for (const [element, number, captionName] of [
    [mobile, '2,6', 'price_mob_internet_world_caption'],
    [broadband, '128', 'fixed_internet_world_caption'],
  ]) {
    const caption = elements.find(item => item.name === captionName);
    const reference = applyContent(element, pageOverrides[2]);
    const description = applyContent(caption, pageOverrides[2]);
    expect(reference.text.paragraphs.map(plain)).toEqual([number]);
    expect(description.text.paragraphs.map(plain)).toEqual(['среднее по миру']);
    expect(reference.text.paragraphs[0].runs[0].sz).toBe(21.33);
    expect(description.text.paragraphs[0].runs[0].sz).toBe(8);
  }
});

test.each([false, true])('keeps separate authored food heading and caption in template 3, forPowerPoint=%s', (forPowerPoint) => {
  const target = prepareTemplateLayout(template3);
  const { elements } = target.sheets.find(sheet => sheet.index === 1);
  const heading = elements.find(item => item.name === 'food_info');
  const caption = elements.find(item => item.name === 'food_caption');
  const note = 'ккал на человека в сутки, 2023 г.';
  const input = { text: { [heading.sourceId || heading.id]: [[`Калорийность рациона, ${note}`]] } };
  const result = prepareTemplateContent(country, input, target, { forPowerPoint });
  const page = { ...result, ...result.pageOverrides[1] };
  const title = applyContent(heading, page);
  const units = applyContent(caption, page);

  expect(title.text.paragraphs.map(plain)).toEqual(['Калорийность рациона']);
  expect(units.text.paragraphs.map(plain)).toEqual([note]);
  expect(title.text.paragraphs[0].runs[0]).toMatchObject({ sz: 10.67, b: true });
  expect(units.text.paragraphs[0].runs[0]).toMatchObject({ sz: 9.33 });
  expect(title.box).toEqual(heading.box);
  expect(units.box).toEqual(caption.box);
});

test.each([false, true])('clears the authored food caption when country food data is absent, forPowerPoint=%s', (forPowerPoint) => {
  const target = prepareTemplateLayout(template3);
  const { elements } = target.sheets.find(sheet => sheet.index === 1);
  const caption = elements.find(item => item.name === 'food_caption');
  const result = prepareTemplateContent(country, {}, target, { forPowerPoint });
  expect(plain(result.pageOverrides[1].text[caption.id])).toBe('');
});

test.each([false, true])('uses the authored water comparison and the imported year, forPowerPoint=%s', (forPowerPoint) => {
  const third = prepareTemplateLayout(template3);
  const first = prepareTemplateLayout(template1);
  const chart = {
    categories: ['Африка южнее Сахары', 'Мир', 'Бруней'],
    series: [{ name: 'Доступ к воде', values: [.67, .91, 1], points: { 2: '#4190CB' } }],
    countryCategoryIndex: 2, benchmarkCategoryIndex: 1, sourceYear: 2024,
  };
  const input = { charts: { 'p2-water_chart': chart }, text: {
    'p2-water_title': [['Доступ к воде']], 'p2-water_source': [['Источник: Всемирный банк']],
  } };
  const page = prepareTemplateContent(country, input, third, { forPowerPoint }).pageOverrides[1];
  const slot = third.sheets[0].elements.find(element => element.name === 'water_chart');
  expect(page.charts[slot.id].categories).toEqual(['Мир', 'Бруней']);
  expect(page.charts[slot.id].series[0].values).toEqual([.91, 1]);
  expect(applyContent(slot, page).chart.series[0].points).toEqual({ 0: '#D6DCE5', 1: '#508BC2' });
  expect(plain(page.text['p1-water_caption_short'])).toBe('% населения, 2024 г.');
  expect(plain(page.text['p2-water_source'])).toBe('Источник: Всемирный банк');
  const other = prepareTemplateContent(country, input, first, { forPowerPoint }).pageOverrides[3];
  expect(other.charts['p2-water_chart'].categories).toEqual(chart.categories);
});

test.each([template1, template2])('keeps map legend icons visible when country map data is missing in $templateId', (template) => {
  const prepared = prepareTemplateLayout(template);
  const result = prepareTemplateContent(country, {}, prepared);
  const icons = prepared.sheets.flatMap(sheet => sheet.elements.map(item => ({ item, page: sheet.index })))
    .filter(({ item }) => item.kind === 'image' && (item.groupPath || []).includes('infra_legend'));
  expect(icons).toHaveLength(2);
  for (const { item, page } of icons) {
    expect(item.referenceStructural).toBe(true);
    expect(result.pageOverrides[page].hidden).not.toContain(item.id);
  }
});

test('keeps the three authored bare page headers instead of inserting a country review title', () => {
  const result = prepareTemplateContent(country, { text: { 'p1-title': [['Бруней: обзор страны']] } }, prepareTemplateLayout(template2));
  const expected = ['КЛЮЧЕВАЯ ИНФОРМАЦИЯ', 'ЭКОНОМИЧЕСКИЙ ПРОФИЛЬ', 'ВНЕШНЕЭКОНОМИЧЕСКИЕ СВЯЗИ'];
  for (const [index, sheet] of template2.sheets.entries()) {
    const slot = sheet.elements.find(item => item.name === 'title');
    expect(plain(result.pageOverrides[sheet.index].text[slot.id]).replace(/\s+/gu, ' ').trim()).toBe(expected[index]);
  }
});

test('uses the matching full template labels only for the opted-in template 2 shapes', () => {
  const result = prepareTemplateContent(country, { text: { 'p2-edu_subtitle': [['Валовой коэффициент охвата*']] } }, prepareTemplateLayout(template2));
  const labels = template2.sheets.flatMap(sheet => sheet.elements.map(element => ({ element, page: sheet.index })))
    .filter(({ element }) => typeof element.referenceLabel === 'string');
  expect(labels.length).toBeGreaterThan(0);
  for (const { element, page } of labels) {
    if (element.name === 'TextBox 3454') continue;
    expect(plain(result.pageOverrides[page].text[element.id])).toBe(element.referenceLabel);
  }
  expect(plain(result.pageOverrides[1].text['p2-edu_subtitle'])).toBe('Валовой коэффициент охвата*');
  const mergedTitles = template2.sheets.flatMap(sheet => sheet.elements.map(element => ({ element, page: sheet.index })))
    .filter(({ element }) => /_title_rect$/.test(element.name) && plain(element.text?.paragraphs).trim());
  expect(mergedTitles.length).toBeGreaterThan(0);
  for (const { element, page } of mergedTitles) {
    expect(plain(result.pageOverrides[page].text[element.id]).replace(/\s+/gu, ' ').trim())
      .toBe(plain(element.text.paragraphs).replace(/\s+/gu, ' ').trim());
  }
  const health = result.pageOverrides[1].text['p2-TextBox 81'];
  expect(plain(health)).toBe('Расходы на здравоохранение «из кармана», % текущих расходов');
  expect(health[0].runs[0].sz).toBeGreaterThan(6);
  expect(template1.sheets.flatMap(sheet => sheet.elements).some(element => element.referenceLabel)).toBe(false);
});

test.each([template1, template2])('keeps dynamic industry and service subgroups with fresh source metadata in $templateId', (template) => {
  const nodes = [
    { path: ['Сельское хозяйство'], value: .2, color: '#173A54' },
    ...Array.from({ length: 4 }, (_, index) => ({ path: ['Промышленность', `Промышленная группа ${index + 1}`], value: .1, color: '#4190CB' })),
    ...Array.from({ length: 7 }, (_, index) => ({ path: ['Сфера услуг', `Динамическая услуга ${index + 1}`], value: .05, color: '#80B5DC' })),
    { path: ['Налоги на продукты'], value: .05, color: '#D9D9D9' },
  ];
  const input = { charts: { 'p1-gdp_structure_treemap': { nodes } }, text: {
    'p1-gdp_str_source': [['Источник: национальная статистика, 2025 г.']],
    'p1-gdp_str_year': [['Структура ВВП, 2025 г.']],
  } };
  const before = JSON.stringify(input);
  const result = prepareTemplateContent(country, input, prepareTemplateLayout(template));
  expect(result.charts['p1-gdp_structure_treemap'].nodes).toEqual(nodes);
  expect(plain(result.pageOverrides[2].text['p1-gdp_str_source'])).toBe('Источник: национальная статистика, 2025 г.');
  const placed = layoutTreemap(nodes, 480, 200, 'none');
  expect(placed.groups.map(group => group.name).sort()).toEqual(['Промышленность', 'Сфера услуг']);
  expect(placed.cells).toHaveLength(13);
  expect(placed.cells.filter(cell => cell.group === 'Промышленность')).toHaveLength(4);
  expect(placed.cells.filter(cell => cell.group === 'Сфера услуг')).toHaveLength(7);
  expect(placed.cells.every(cell => cell.rect.w > 0 && cell.rect.h > 0)).toBe(true);
  expect(JSON.stringify(input)).toBe(before);
});

test('clears the old tax placeholder only for the updated economy chart', () => {
  const target = layout([
    element('TextBox 3391', 'Налоги 5%', { canonicalId: 'p1-TextBox 3391' }),
    element('gdp_str_source', 'АфБР, 2022 г.', { canonicalId: 'p1-gdp_str_source' }),
    element('gdp_str_year', 'Структура ВВП, 2022 г.', { canonicalId: 'p1-gdp_str_year' }),
  ]);
  const input = { charts: { 'p1-gdp_structure_treemap': { econSharePrecision: 1, nodes: [{ path: ['Промышленность'], value: .122 }] } },
    text: { 'p1-TextBox 3391': [['Налоги 5%']], 'p1-gdp_str_source': [['Источник: национальная статистика']],
      'p1-gdp_str_year': [['Структура экономики, % ВВП']] } };
  const page = prepareTemplateContent(country, input, target).pageOverrides[2];
  expect(plain(page.text['p2-TextBox 3391'])).toBe('');
  expect(page.hidden).toContain('p2-TextBox 3391');
  expect(plain(page.text['p2-gdp_str_source'])).toBe('Источник: национальная статистика');
  expect(plain(page.text['p2-gdp_str_year'])).toBe('Структура экономики, % ВВП');
  delete input.charts['p1-gdp_structure_treemap'].econSharePrecision;
  expect(plain(prepareTemplateContent(country, input, target).pageOverrides[2].text['p2-TextBox 3391'])).toBe('Налоги 5%');
});

test.each([template1, template2])('keeps Russia trade units and rounds labels to tenths in $templateId', (template) => {
  const charts = {};
  for (const side of ['imp_ru', 'exp_ru']) charts[`p2-${side}_chart`] = {
    categories: ['Топливо и энергия без каменного угля, сырой нефти и нефтяного газа', 'Удобрения'],
    series: [{ name: '2025', values: [.12, .023], color: '#FF0000',
      labels: { points: { 0: { numFmt: '#,##0.00' }, 1: { numFmt: '#,##0.00' } } } }],
    nativeTitle: side === 'imp_ru' ? 'Экспорт РФ, тыс. долл. США, 2025 г.' : 'Импорт РФ, долл. США, 2025 г.',
    valAuto: true, valUnit: 1, labelNumFmt: '#,##0',
  };
  const input = { charts, text: {
    'p2-imp_ru_title': [['Экспорт России, тыс. долл. США, 2025 г.']],
    'p2-exp_ru_title': [['Импорт России, долл. США, 2025 г.']],
    'p2-tr_ru_source': [['Источник: UN Comtrade по данным Брунея']],
  } };
  const before = JSON.stringify(input);
  const page = prepareTemplateContent(country, input, prepareTemplateLayout(template)).pageOverrides[3];
  for (const side of ['imp_ru', 'exp_ru']) {
    const target = template.sheets[2].elements.find(item => item.name === `${side}_chart`);
    expect(plain(page.text[`p2-${side}_title`])).toBe(plain(input.text[`p2-${side}_title`]));
    const chart = page.charts[`p2-${side}_chart`];
    expect(chart.nativeTitle).toBe(charts[`p2-${side}_chart`].nativeTitle);
    expect(chart.categories).toEqual(['Топливо и энергия без каменного угля, сырой нефти и нефтяного газа', 'Удобрения']);
    expect(chart.series[0].color).toBe(target.chart.series[0].color);
    const rendered = applyContent(target, page).chart;
    expect(rendered.valAuto).toBe(true);
    expect(rendered.axis.valMax).toBeUndefined();
    expect(rendered.series[0].labels.numFmt).toBe('#,##0');
    expect(rendered.series[0].values).toEqual([.12, .023]);
    const points = rendered.series[0].labels.points;
    expect(makeFormatter(points[0].numFmt)(.12)).toBe('0,1');
    expect(makeFormatter(points[1].numFmt)(.023)).toBe('<0,1');
    expect(makeFormatter(points[1].numFmt)(.12)).toBe('0,1');
  }
  expect(plain(page.text['p2-tr_ru_source'])).toBe('Источник: UN Comtrade по данным Брунея');
  expect(JSON.stringify(input)).toBe(before);
});

test('limits four-digit axis labels only in the narrow Russia trade panel', () => {
  const input = { charts: { 'p2-exp_ru_chart': { categories: ['Золото'], valUnit: 1000, valAuto: true,
    series: [{ values: [2866.95], labels: { points: { 0: { numFmt: '#,##0' } } } }] } } };
  const narrow = prepareTemplateContent(country, input, prepareTemplateLayout(template2)).pageOverrides[3].charts['p2-exp_ru_chart'];
  expect(narrow.valUnit).toBe(2000);
  expect(narrow.valMax).toBe(4000);
  expect(narrow.series[0].values).toEqual([2866.95]);
  expect(narrow.series[0].labels.points[0].numFmt).toBe('#,##0');
  const wide = prepareTemplateContent(country, input, prepareTemplateLayout(template1)).pageOverrides[3].charts['p2-exp_ru_chart'];
  expect(wide.valUnit).toBe(1000);
  expect(wide.valMax).toBeUndefined();
});

test.each([template1, template2])('keeps all Russia project paragraphs and hyperlinks in $templateId', (template) => {
  const projects = Array.from({ length: 9 }, (_, index) => [{ t: `Проект ${index + 1}: полный исходный текст.`, href: `https://example.com/project/${index + 1}` }]);
  const page = prepareTemplateContent(country, { text: { 'p2-pr_ru_list': projects } }, prepareTemplateLayout(template)).pageOverrides[3];
  const actual = page.text['p2-pr_ru_list'];
  const offset = template.templateId === 'template_1' ? 1 : 0;
  expect(actual).toHaveLength(9 + offset);
  if (offset) expect(plain(actual[0])).toBe('Российские компании и проекты');
  for (let index = 0; index < 9; index++) {
    expect(plain(actual[index + offset])).toBe(plain(projects[index]));
    expect(actual[index + offset].runs[0].href).toBe(projects[index][0].href);
    expect(actual[index + offset].runs[0].b).toBe(false);
  }
});

test.each([template1, template2])('uses $templateId trade colors without changing source data', (template) => {
  const charts = {};
  for (const side of ['import', 'export']) {
    const target = template.sheets.flatMap(sheet => sheet.elements).find(item => item.name === `${side}_chart`);
    charts[`p1-${side}_chart`] = { categories: ['Автомобили и транспорт без легковых автомобилей'],
      series: target.chart.series.map((series, index) => ({ name: `Партнёр ${index + 1}`, values: [.1], color: '#FF0000' })) };
  }
  const input = { charts, text: { 'p1-import_total': [['100']], 'p1-export_total': [['200']] } };
  const before = JSON.stringify(input);
  const result = prepareTemplateContent(country, input, prepareTemplateLayout(template));
  const page = result.pageOverrides[template.templateId === 'template_1' ? 2 : 3];
  for (const side of ['import', 'export']) {
    const target = template.sheets.flatMap(sheet => sheet.elements).find(item => item.name === `${side}_chart`);
    expect(page.charts[`p1-${side}_chart`].series.map(series => series.color)).toEqual(target.chart.series.map(series => series.color));
    expect(page.charts[`p1-${side}_chart`].categories).toEqual(['Авто и транспорт без легковых автомобилей']);
    const rendered = applyContent(target, page).chart;
    expect(rendered.series.map(series => series.color)).toEqual(target.chart.series.map(series => series.color));
    expect(rendered.series.map(series => series.values)).toEqual(charts[`p1-${side}_chart`].series.map(series => series.values));
    expect(rendered.legend.pos).toBe(target.chart.legend.pos);
    expect(rendered.legend.deleted).toEqual([]);
  }
  expect(JSON.stringify(input)).toBe(before);
});

test.each([template1, template3])('keeps the trade plot width with long Vietnamese labels in $templateId', (template) => {
  const sheet = template.sheets.find(page => page.elements.some(item => item.name === 'import_chart'));
  const slot = sheet.elements.find(item => item.name === 'import_chart');
  const title = 'Электрооборудование без интегральных схем и дисплейных модулей';
  const input = { charts: { 'p1-import_chart': { categories: [title], series: [{ name: 'Китай', values: [.62] }] } } };
  const prepared = prepareTemplateContent(country, input, prepareTemplateLayout(template));
  const chart = applyContent(slot, prepared.pageOverrides[sheet.index]).chart;
  const options = { width: slot.box[2], fontSize: chart.axis.catFont.sz,
    manualLeft: slot.chart.plot.x * slot.box[2], band: 17,
    labelInset: chart.categoryLabelInset, fullLabels: chart.fullCategoryLabels };
  const plan = categoryAxisPlan(chart.categories, options);
  expect(plan.left).toBe(options.manualLeft);
  expect(plan.lines[0][0]).toMatch(/…$/u);
  expect(chart.categoryTitles).toEqual([title]);
  expect(chart.series[0].values).toEqual([.62]);
});

test('matches two visible trade categories to their totals before reversing padded rows', () => {
  const input = { charts: { 'p1-import_chart': {
    categories: ['Электрооборудование', 'Механическое оборудование'],
    series: [{ name: 'Китай', values: [.3, .4], color: '#FF0000' }],
  } }, text: { 'p1-import_total': [['100'], ['200'], ...Array.from({ length: 8 }, () => [''])] } };
  const before = JSON.stringify(input);
  const page = prepareTemplateContent(country, input, prepareTemplateLayout(template2)).pageOverrides[3];
  expect(page.charts['p1-import_chart'].categories).toEqual(['Эл. оборуд.', 'Мех. оборуд.']);
  expect(page.charts['p1-import_chart'].series[0].values).toEqual([.3, .4]);
  expect(plain(page.text['p1-import_total'])).toBe('100');
  expect(plain(page.text['p3-import_total_row2'])).toBe('200');
  for (let row = 3; row <= 10; row++) expect(plain(page.text[`p3-import_total_row${row}`])).toBe('');
  const slot = template2.sheets[2].elements.find(item => item.name === 'import_chart');
  const oldInlineLayout = { templateId: 'template_2', sheets: [{ index: 3, elements: [{ ...slot,
    chart: { ...slot.chart, categories: ['Старая группа (1)', 'Другая группа (2)'] },
  }] }] };
  const oldPage = prepareTemplateContent(country, input, prepareTemplateLayout(oldInlineLayout)).pageOverrides[3];
  expect(oldPage.charts[slot.id].categories).toEqual(['Эл. оборуд. (200)', 'Мех. оборуд. (100)']);
  expect(JSON.stringify(input)).toBe(before);
});

test('exports the native trade legends with aligned partner amounts', () => {
  const profile = require('../data/countries/VNM.json');
  const target = prepareTemplateLayout(template3);
  const output = prepareTemplateContent(profile, { charts: profile.charts, text: profile.text }, target, { forPowerPoint: true });
  const page = output.pageOverrides[3];

  for (const [side, suffix] of [['export', 'exp'], ['import', 'imp']]) {
    const chart = page.charts[`p1-${side}_chart`];
    expect(chart.preserveAuthoredLegend).toBe(true);
    expect(chart.nativeLegendItems).toBeUndefined();
    expect(page.boxes[`p3-sum_1_${suffix}`][1]).toBe(page.boxes[`p3-${side}_totals_unit`][1]);
  }
});

test('keeps the authored trade legend position and font with long partner names', () => {
  const target = template1.sheets[1].elements.find(item => item.name === 'export_chart');
  const input = { charts: { 'p1-export_chart': { categories: ['Золото'], series: [
    { name: 'Мексика', values: [.2] }, { name: 'Канада', values: [.2] },
    { name: 'Китай', values: [.2] }, { name: 'Прочая Азия, н.у.д.', values: [.2] },
    { name: 'Прочие', values: [.2] },
  ] } } };
  const page = prepareTemplateContent(country, input, prepareTemplateLayout(template1)).pageOverrides[2];
  const { x, y, w, h } = target.chart.legend.box;
  const legend = page.charts['p1-export_chart'].legendBox;
  expect(legend).toMatchObject({ x, y, w });
  expect(legend.h).toBeGreaterThanOrEqual(h);
  const rendered = applyContent(target, page).chart;
  expect(rendered.plot).toEqual(target.chart.plot);
  expect(rendered.legend.font).toEqual(target.chart.legend.font);
  expect(rendered.legend.box.y).toBe(target.chart.legend.box.y);
  expect(rendered.legend.box).toEqual(legend);
  input.charts['p1-export_chart'].series[3].name = 'Япония';
  const short = prepareTemplateContent(country, input, prepareTemplateLayout(template1)).pageOverrides[2];
  const shortLegend = short.charts['p1-export_chart'].legendBox;
  expect(shortLegend).toMatchObject({ x, y, w });
  expect(shortLegend.h).toBeGreaterThanOrEqual(h);
  expect(shortLegend.h).toBeLessThanOrEqual(legend.h);
});

test('uses raw fields for new text, table, chart and image blocks', () => {
  const input = {
    ...country,
    data: { ...country.data, public_finances_source: 'Минфин Брунея',
      public_finances_table: { cells: [['Показатель', '2025'], ['Доходы', '15']] },
      digital_platforms_text: 'Платформа Брунея', ru_trade_share: 0,
      ethnic_groups_chart: { categories: ['Группа'], series: [{ values: [1] }] },
      administrative_map: { url: '/maps/BRN.png' } },
  };
  const target = layout([
    element('public_finances_source', 'Минфин Ганы'),
    element('digital_platforms_text', 'Здесь будет текст'),
    element('ru_trade_share', '15%'),
    element('public_finances_table', '', { kind: 'table', text: undefined }),
    element('ethnic_groups_chart', '', { kind: 'chart', text: undefined, chart: {} }),
    element('administrative_map', '', { kind: 'image', text: undefined }),
  ]);
  const result = prepareTemplateContent(input, {}, target).pageOverrides[2];
  expect(plain(result.text['p2-public_finances_source'])).toContain('Минфин Брунея');
  expect(plain(result.text['p2-digital_platforms_text'])).toContain('Платформа Брунея');
  expect(plain(result.text['p2-ru_trade_share'])).toContain('0%');
  expect(result.tables['p2-public_finances_table'].cells[1]).toEqual(['Доходы', '15']);
  expect(result.charts['p2-ethnic_groups_chart'].series[0].values).toEqual([1]);
  expect(result.images['p2-administrative_map'].url).toBe('/maps/BRN.png');
  expect(result.hidden).not.toContain('p2-administrative_map');
});

test('fills public finances by row and clears unrelated sample values', () => {
  const target = prepareTemplateLayout(template3);
  const input = { ...country, data: { ...country.data, rev: 15.18, exp: 0, def: -0.044,
    rev_av: 20.338, exp_av: 29.894, def_av: -9.556, debt: 124.4, debt_av: 122.18, 'debt_$_bln': 38277.5068,
    'rev_$_bln': 1000, 'exp_$_mln': 2500, 'def_$_mln': -1500 } };
  const result = prepareTemplateContent(input, {}, target).pageOverrides[2];
  const table = target.sheets[1].elements.find(item => item.name === 'public_finances_table');
  const rendered = applyContent(table, result);
  const rows = rendered.table.rows.map(row => row.cells.map(cell => plain(cell.text.paragraphs)));
  expect(rows[0][1]).toContain('ср. за 5 лет');
  expect(rows[0][3]).toContain('млрд $');
  expect(rows.slice(1).map(row => row.slice(1, 4).map(value => value.replace(/\s/gu, ' ')))).toEqual([
    ['20,3%', '15,2%', '1 000,0'],
    ['29,9%', '0,0%', '2,5 трлн'],
    ['-9,6%', '-0,04%', '-1,5 трлн'],
    ['122,2%', '124,4%', '38,3 трлн'],
  ]);
  expect(plain(result.text['p2-public_finances_source'])).toBe('Источник: МВФ');
});

test.each([template1, template2])('clears missing country data and foreign benchmarks in $templateId', (template) => {
  const target = prepareTemplateLayout(template);
  const canonical = { text: { 'p1-el_losses': [['12,7']], 'p1-gdp_n': [['15,0']] }, charts: {
    'p1-gdp_chart': { categories: ['2025'], series: [
      { name: 'Бруней, МВФ', values: [1] }, { name: 'Африка, МВФ', values: [4.5] },
    ] },
  } };
  const before = JSON.stringify(canonical);
  const result = prepareTemplateContent({ ...country, data: { ...country.data, gdp_n_year: 2025, gdp_2025_imf: 1 } }, canonical, target);
  for (const sheet of target.sheets) {
    const local = result.pageOverrides[sheet.index];
    for (const item of sheet.elements) {
      if (/africa|saharan|benchmark/.test(item.name) && item.text) expect(plain(local.text[item.id])).not.toMatch(/Африк|АЮС|16%/);
      if (['description', 'pol_text', 'el_text', 'inf_mort_year', 'beds_per_10000_year', 'status_id', 'status_dpi', 'mode_IPS_ru'].includes(item.name)) {
        expect(plain(local.text[item.id])).toBe('');
      }
      if (item.name === 'el_losses') expect(plain(local.text[item.id])).not.toContain('/');
      if (item.name === 'gdp_n_year') expect(plain(local.text[item.id])).toContain('2025');
      if (item.name === 'infra_map' || item.name === 'digit_map' || item.name === 'header_map') expect(local.hidden).toContain(item.id);
      if (item.name === 'gdp_chart') expect(local.charts[item.id].series.map((series) => series.name)).toEqual(['Бруней, МВФ']);
    }
  }
  expect(JSON.stringify(canonical)).toBe(before);
});

test('keeps supplied raw years and zero values while rejecting workbook errors', () => {
  const target = layout([element('el_losses_year', '2023'), element('investors_total', 'Гана 10'), element('new_kpi', '99'),
    element('school_enrollment_primary_year', '2024 г.; 97% в АЮС')]);
  const result = prepareTemplateContent({ ...country, data: { ...country.data, el_losses_year: '2024', investors_total: 0, new_kpi: '#N/A',
    school_enrollment_primary: 90, school_enrollment_primary_year: '2023' } }, {}, target).pageOverrides[2];
  expect(plain(result.text['p2-el_losses_year'])).toContain('2024');
  expect(plain(result.text['p2-investors_total'])).toContain('0');
  expect(plain(result.text['p2-new_kpi'])).toBe('');
  expect(plain(result.text['p2-school_enrollment_primary_year'])).toBe('2023 г.');
});

test('keeps the existing African country benchmark behavior', () => {
  const target = layout([element('el_losses', '12% / 16%'), element('gdp_legend_africa_text', 'Африка, МВФ')]);
  target.sheets[0].elements[0].canonicalId = 'p1-el_losses';
  const result = prepareTemplateContent({ code: 'KEN', name: 'Кения' }, { text: { 'p1-el_losses': [['8%']] } }, target).pageOverrides[2];
  expect(plain(result.text['p2-el_losses'])).toContain('8% / 16%');
  expect(plain(result.text['p2-gdp_legend_africa_text'])).toContain('Африка, МВФ');
});

test.each([template1, template2])('removes unsupported descriptive captions and access dates in $templateId', (template) => {
  const target = prepareTemplateLayout(template);
  const canonical = { text: { 'p1-TextBox 3467': [['2024 г.']] } };
  const result = prepareTemplateContent(country, canonical, target);
  for (const sheet of target.sheets) {
    const local = result.pageOverrides[sheet.index];
    for (const item of sheet.elements) {
      if (['investors_title', 'generation_title', 'inbound_arrivals_title', 'airports_title', 'ports_title', 'airports_caption', 'ports_caption'].includes(item.name)) {
        expect(plain(local.text[item.id])).not.toMatch(/Франци|Великобрит|газ и гидро|Нигери|США|Аккр|Тема|Такоради|Секонди|действует/);
      }
      if (['TextBox 3391', 'TextBox 3467', 'el_access_year', 'debt_caption', 'debt_source', 'debt_legend_rect'].includes(item.name)) {
        expect(plain(local.text[item.id])).toBe('');
      }
    }
  }
  const dated = prepareTemplateContent({ ...country, data: { ...country.data, el_access_year: '2025' } }, canonical, target);
  for (const sheet of target.sheets) {
    for (const item of sheet.elements.filter((entry) => ['TextBox 3467', 'el_access_year'].includes(entry.name))) {
      expect(plain(dated.pageOverrides[sheet.index].text[item.id])).toContain('2025');
    }
  }
});

const population = (large = false) => ({
  categories: ['2000', '2025', '2050'], valAuto: true, valUnit: large ? 500000 : 100, labelNumFmt: '#,##0.0,',
  series: [
    { name: 'Люди до 15 лет', kind: 'bar', values: large ? [311607.228, 218182.044, 125320.828] : [98.9555, 96.185, 80.868] },
    { name: 'Люди в возрасте 15–59 лет', kind: 'bar', values: large ? [828711.364, 893017.853, 630960.823] : [213.314, 317.161, 301.91] },
    { name: 'Люди 60 лет и старше', kind: 'bar', values: large ? [129262.5835, 304896.195, 504007.443] : [14.1545, 52.987, 136.773] },
    { name: 'Медианный возраст, лет', kind: 'line', axis: 'secondary', values: large ? [28.961, 40.108, 52.141] : [24.764, 32.71, 41.321] },
  ],
});

test.each([template1, template2])('adapts population units and scales from Brunei to China in $templateId', (template) => {
  const target = prepareTemplateLayout(template);
  const physical = target.sheets.find((sheet) => sheet.elements.some((item) => item.name === 'pop_chart'));
  const slot = physical.elements.find((item) => item.name === 'pop_chart');
  for (const large of [false, true]) {
    const original = population(large);
    const before = JSON.stringify(original);
    const content = prepareTemplateContent(country, { charts: { 'p2-pop_chart': original }, text: {
      'p2-pop_subtitle': [['Собственный прогноз населения']],
    } }, target).pageOverrides[physical.index];
    const chart = content.charts[slot.id];
    const unit = slot.chart.axis?.valMax <= 100 ? 1000 : 1;
    expect(chart.series[0].values[1]).toBeCloseTo(original.series[0].values[1] / unit, 8);
    expect(chart.series[3].values).toEqual(original.series[3].values);
    expect(chart.series[3].kind).toBe('line');
    expect(chart.series[3].axis).toBe('secondary');
    expect(chart.valAuto).toBe(true);
    expect(chart.valUnit).toBe(original.valUnit / unit);
    expect(makeFormatter(chart.valNumFmt)(0.1)).toBe('0');
    expect(makeFormatter(chart.valNumFmt)(10.6)).toBe('11');
    expect(JSON.stringify(original)).toBe(before);
    if (template.templateId === 'template_2') {
      for (const legend of physical.elements.filter((item) => /^pop_legend_\d+_text$/.test(item.name))) {
        expect(plain(content.text[legend.id])).not.toBe('');
        expect(content.hidden).not.toContain(legend.id);
      }
      expect(plain(content.text['p2-pop_subtitle'])).toBe(large ? 'Население будет падать' : 'Население будет расти');
    }
  }
});

test('secondary age scale expands beyond both template maxima', () => {
  const ages = [40.752, 49.792, 52.755];
  for (const template of [template1, template2]) {
    const chart = template.sheets.flatMap((sheet) => sheet.elements).find((item) => item.name === 'pop_chart').chart;
    const scale = niceScale(ages, chart.axis2);
    expect(scale.max).toBeGreaterThanOrEqual(Math.max(...ages));
    expect(scale.max).toBeGreaterThan(chart.axis2.valMax);
    expect(scale.max).toBe(60);
  }
});

test.each([template1, template2])('maps GDP country and world series to their native styles in $templateId', (template) => {
  const target = prepareTemplateLayout(template);
  const sheet = target.sheets.find((item) => item.elements.some((entry) => entry.name === 'gdp_chart'));
  const slot = sheet.elements.find((item) => item.name === 'gdp_chart');
  const countryValues = [-1.6, null, 1.1, 4.1, 1, 1.9, 1.3, 2.7, 2.2, 6.6, 4.1];
  const worldValues = [6.6, 3.6, 3.5, 3.3, 3.2, 3.1, 3.1, 3.2, 3.2, 3.2, 3.2];
  const input = { text: { 'p1-gdp_note': [['CAGR из Excel – 0,6%.']] }, charts: { 'p1-gdp_chart': {
    categories: Array.from({ length: 11 }, (_, index) => String(2021 + index)), valAuto: true,
    series: [{ name: 'Бруней, МВФ', values: countryValues, color: '#ABCDEF' },
      { name: 'Мир, МВФ', values: worldValues, color: '#ABCDEF' }],
  } } };
  const before = JSON.stringify(input);
  const page = prepareTemplateContent(country, input, target).pageOverrides[sheet.index];
  const result = page.charts[slot.id];
  const indices = slot.chart.series.length === 3 ? [1, 2] : [0, 1];
  expect(result.series.map((series) => series.sourceSeriesIndex)).toEqual(indices);
  expect(result.series.map((series) => series.color)).toEqual(indices.map((index) => slot.chart.series[index].color));
  expect(result.series[0].values).toEqual(countryValues);
  expect(result.series[1].values).toEqual(worldValues);
  expect(result.series[0].values[1]).toBeNull();
  expect(result.valAuto).toBe(false);
  expect(plain(page.text['p1-gdp_note'])).toBe('CAGR из Excel – 0,6%.');
  const preview = applyContent(slot, { charts: { [slot.id]: result } }).chart;
  expect(preview.series.map((series) => series.color)).toEqual(indices.map((index) => slot.chart.series[index].color));
  expect(preview.series[0].values).toEqual(countryValues);
  if (sheet.elements.some(item => item.name === 'gdp_legend_africa_text')) {
    expect(plain(page.text['p2-gdp_legend_africa_text'])).toBe('Мир, МВФ');
    expect(page.hidden).not.toContain('p2-gdp_legend_africa_icon');
    expect(page.hidden).not.toContain('p2-gdp_legend_africa_text');
  }
  expect(JSON.stringify(input)).toBe(before);
});

test('preview uses source series style only when the chart explicitly requests it', () => {
  const slot = { id: 'p1-chart', kind: 'chart', chart: { kind: 'line', series: [
    { values: [77], color: '#AABBCC', marker: { symbol: 'none' }, line: { width: 1 } },
    { values: [88], color: '#112233', marker: { symbol: 'circle' }, line: { width: 3 } },
  ] } };
  const mapped = applyContent(slot, { charts: { 'p1-chart': { series: [{ sourceSeriesIndex: 1, values: [5] }] } } }).chart.series[0];
  expect(mapped.values).toEqual([5]);
  expect(mapped.color).toBe('#112233');
  expect(mapped.marker).toEqual({ symbol: 'circle' });
  expect(mapped.line).toEqual({ width: 3 });
  const original = applyContent(slot, { charts: { 'p1-chart': { series: [{ values: [5] }] } } }).chart.series[0];
  expect(original.color).toBe('#AABBCC');
  expect(original.marker).toEqual({ symbol: 'none' });
});

test.each([template1, template2])('keeps WB forecasts and gives them a separate native style in $templateId', (template) => {
  const target = prepareTemplateLayout(template);
  const sheet = target.sheets.find((item) => item.elements.some((entry) => entry.name === 'gdp_chart'));
  const slot = sheet.elements.find((item) => item.name === 'gdp_chart');
  const wbValues = [null, null, null, null, 1, 1.8, 2, null, null, null, null];
  const input = { text: { 'p1-gdp_note': [['CAGR из Excel – 0,6%.']] }, charts: { 'p1-gdp_chart': {
    categories: Array.from({ length: 11 }, (_, index) => String(2021 + index)),
    series: [{ name: 'Бруней, Всемирный банк, июнь 2026 г.', values: wbValues, kind: 'line' },
      { name: 'Бруней, МВФ', values: [1, 1, 1, 1, 1, 1.9, 1.3, 2.7, 2.2, 6.6, 4.1], kind: 'line' },
      { name: 'Мир, МВФ', values: Array(11).fill(3), kind: 'line' }],
  } } };
  const before = JSON.stringify(input);
  const prepared = prepareTemplateContent(country, input, target);
  const page = prepared.pageOverrides[sheet.index];
  const chart = page.charts[slot.id];
  expect(chart.series).toHaveLength(3);
  const wb = chart.series.find((series) => /Всемирный банк/.test(series.name));
  expect(wb.values).toEqual(wbValues);
  const nativeForecastColor = slot.chart.series.length === 3 ? slot.chart.series[0].color : '#C0DAEE';
  expect(wb.color).toBe(nativeForecastColor);
  expect(plain(page.text['p1-gdp_note'])).toContain('CAGR из Excel – 0,6%.');
  expect(plain(page.text['p1-gdp_note'])).toContain('Прогноз ВБ (июнь 2026 г.): 2026 – 1,8%; 2027 – 2%.');
  expect(plain(page.text['p1-gdp_source'])).toContain('Всемирный банк – июнь 2026 г.');
  const preview = applyContent(slot, { charts: { [slot.id]: chart } }).chart;
  expect(preview.series.find((series) => /Всемирный банк/.test(series.name)).color).toBe(nativeForecastColor);
  if (slot.chart.series.length === 3) {
    expect(chart.series.map((series) => series.sourceSeriesIndex)).toEqual([0, 1, 2]);
    expect(wb.cloneSourceSeriesIndex).toBeUndefined();
    expect(prepared.templateBoxes).toEqual({});
  } else {
    expect(chart.series.map((series) => series.sourceSeriesIndex)).toEqual([0, 1, undefined]);
    expect(wb.cloneSourceSeriesIndex).toBe(0);
    expect(plain(page.text['p2-gdp_legend_country_text'])).toContain('ВБ (прогноз)');
    expect(plain(page.text['p2-gdp_legend_country_text'])).toContain('Мир, МВФ');
    expect(page.hidden).toEqual(expect.arrayContaining(['p2-gdp_legend_country_icon', 'p2-gdp_legend_africa_icon', 'p2-gdp_legend_africa_text']));
    const legend = sheet.elements.find((item) => item.name === 'gdp_legend_country_text');
    const visible = applyContent(legend, { ...prepared, text: page.text });
    expect(visible.box[2]).toBe(456);
    const node = new DOMParser().parseFromString('<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1000000" cy="100000"/></a:xfrm></p:spPr></p:sp>', 'application/xml').documentElement;
    prepared.onFilledNode(node, legend.id, sheet.index);
    expect(Number(node.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/main', 'ext')[0].getAttribute('cx')))
      .toBe(Math.round(1000000 * 456 / legend.box[2]));
  }
  expect(JSON.stringify(input)).toBe(before);
});

test('does not mistake the English World Bank name for the world benchmark', () => {
  const target = prepareTemplateLayout(template2);
  const chart = { categories: ['2026', '2027'], series: [
    { name: 'Brunei, World Bank', values: [1.8, 2] }, { name: 'Brunei, IMF', values: [1.9, 1.3] },
  ] };
  const result = prepareTemplateContent(country, { charts: { 'p1-gdp_chart': chart } }, target);
  const page = result.pageOverrides[2];
  const forecast = page.charts['p1-gdp_chart'].series.find((series) => /World Bank/.test(series.name));
  const slot = template2.sheets[1].elements.find(item => item.name === 'gdp_chart');
  if (slot.chart.series.length === 3) {
    expect(forecast.sourceSeriesIndex).toBe(0);
    expect(forecast.cloneSourceSeriesIndex).toBeUndefined();
  } else expect(forecast.cloneSourceSeriesIndex).toBe(0);
  expect(plain(page.text['p2-gdp_legend_country_text'])).not.toContain('Мир, МВФ');
});

test('fits the compact template 2 WB note at its native font size', () => {
  const cagr = 6.217840998788349;
  const canonical = { text: { 'p1-gdp_note': [['Среднегодовой темп роста в 2021–2025 гг. – 6,2%. Прогноз Всемирного банка (июнь 2026 г.): 2026 – 6,8%; 2027 – 7,1%.']] }, charts: {
    'p1-gdp_chart': { categories: ['2025', '2026', '2027'], series: [
      { name: 'Вьетнам, ВБ', values: [8, 6.8, 7.1] }, { name: 'Вьетнам, МВФ', values: [8, 8.4, 7.5] },
    ] },
  } };
  const item = { code: 'VNM', name: 'Вьетнам', data: { sourceProfile: 'selected-countries', CAGR: cagr } };
  const result = prepareTemplateContent(item, canonical, prepareTemplateLayout(template2));
  const note = result.pageOverrides[2].text['p1-gdp_note'];
  expect(plain(note)).toBe('Среднегодовой рост 2021–2025 – 6,2%. ВБ (06.2026): 2026 – 6,8%; 2027 – 7,1%.');
  expect(note).toHaveLength(1);
  const noteSlot = template2.sheets[1].elements.find(item => item.name === 'gdp_note');
  expect(Math.min(...note.flatMap((paragraph) => paragraph.runs.map((run) => run.sz)))).toBeGreaterThanOrEqual(noteSlot.text.paragraphs[0].runs[0].sz * .99);
  const original = prepareTemplateContent(item, canonical, prepareTemplateLayout(template1));
  expect(plain(original.pageOverrides[2].text['p1-gdp_note'])).toBe(plain(canonical.text['p1-gdp_note']));
  const noWB = { ...canonical, charts: { 'p1-gdp_chart': { ...canonical.charts['p1-gdp_chart'], series: canonical.charts['p1-gdp_chart'].series.slice(1) } } };
  expect(plain(prepareTemplateContent(item, noWB, prepareTemplateLayout(template2)).pageOverrides[2].text['p1-gdp_note']))
    .toBe(plain(canonical.text['p1-gdp_note']));
});

const generationNames = ['Газ', 'Уголь', 'Нефтепродукты и прочее ископаемое топливо', 'Ветроэнергетика', 'Биоэнергетика',
  'Солнечная энергетика', 'Гидроэнергетика', 'Атомная энергетика', 'Прочие возобновляемые источники'];
const energy = (count = 9) => ({ categories: ['Бруней'], series: generationNames.slice(0, count).map((name, index) => ({
  name, values: [[0.22, 0.18, 0.13, 0.12, 0.1, 0.09, 0.08, 0.05, 0.03][index]],
  color: `#${(0x102030 + index * 0x10203).toString(16).padStart(6, '0')}`,
})) });

test.each([template1, template2])('keeps every available generation source and fractional units in $templateId', (template) => {
  const canonical = { charts: { 'p1-generation_chart': energy() } };
  const before = JSON.stringify(canonical);
  const result = prepareTemplateContent(country, canonical, prepareTemplateLayout(template));
  const page = result.pageOverrides[2];
  const chart = page.charts['p1-generation_chart'];
  expect(chart.series).toHaveLength(9);
  expect(chart.series.map((series) => series.sourceName || series.name)).toEqual(generationNames);
  if (template.templateId === 'template_2') expect(chart.series.map((series) => series.name)).toEqual(generationNames);
  expect(chart.series.map((series) => series.color)).toEqual(canonical.charts['p1-generation_chart'].series.map((series) => series.color));
  expect(chart.series.reduce((sum, series) => sum + series.values[0], 0)).toBeCloseTo(1, 8);
  expect(chart.nativeTitle).toBe('Структура выработки электроэнергии, %');
  expect(plain(page.text['p1-el_text'])).toBe('');
  expect(JSON.stringify(canonical)).toBe(before);
  const slot = template.sheets[1].elements.find(item => item.name === 'generation_chart');
  const rendered = applyContent(slot, page).chart;
  expect(rendered.series.map(series => series.name)).toEqual(chart.series.map(series => series.name));
  expect(rendered.series.map(series => series.values[0])).toEqual([.22, .18, .13, .12, .1, .09, .08, .05, .03]);
  expect(rendered.series.map(series => series.color)).toEqual(chart.series.map(series => series.color));
  expect(rendered.legend.pos).toBe(slot.chart.legend.pos);
  expect(rendered.legend.font).toEqual(slot.chart.legend.font);
  expect(rendered.legend.deleted).toEqual([]);
  const labelFormat = rendered.series[0].labels.numFmt;
  expect(labelFormat).toContain('%');
  expect(makeFormatter(labelFormat)(rendered.series[0].values[0])).toMatch(/^22(?:,0)?%$/u);
  expect(page.hidden).not.toContain(slot.id);
  expect(result.templateBoxes['p2-generation_legend_gas_text']).toBeUndefined();
  expect(plain(page.text[template.templateId === 'template_2' ? 'p2-generation_source' : 'p1-TextBox 3448'])).toBe('');
  expect(JSON.stringify(canonical)).toBe(before);
});

test('keeps the existing four-slot generation legend and hides only missing entries', () => {
  const oldLegend = layout(['gas', 'oil', 'solar', 'hydro'].flatMap(key => [
    element(`generation_legend_${key}_text`, 'Подпись'),
    element(`generation_legend_${key}_icon`, '', { kind: 'shape', referenceStructural: true, fill: '#4190CB' }),
  ]));
  const canonical = { charts: { 'p1-generation_chart': energy(2) } };
  const before = JSON.stringify(canonical);
  const result = prepareTemplateContent(country, canonical, prepareTemplateLayout(oldLegend));
  const page = result.pageOverrides[2];
  expect(result.templateBoxes['p2-generation_legend_gas_text']).toBeUndefined();
  expect(plain(page.text['p2-generation_legend_gas_text'])).toBe('Газ');
  expect(plain(page.text['p2-generation_legend_oil_text'])).toBe('Уголь');
  expect(page.hidden).not.toContain('p2-generation_legend_gas_icon');
  expect(page.hidden).toEqual(expect.arrayContaining(['p2-generation_legend_solar_icon', 'p2-generation_legend_hydro_icon']));
  expect(JSON.stringify(canonical)).toBe(before);
});

test.each([false, true])('fills the education source from template three when the lookup returns zero, forPowerPoint=%s', (forPowerPoint) => {
  const layout = prepareTemplateLayout(template3);
  const slot = layout.sheets[0].elements.find(element => element.name === 'edu_source');
  const label = (data, content = {}) => plain(prepareTemplateContent(
    { ...country, data }, content, layout, { forPowerPoint },
  ).pageOverrides[1].text[slot.id]);

  expect(label({ school_enrollment_primary: 102, edu_source: 0 })).toBe(plain(slot.text.paragraphs));
  expect(label({ school_enrollment_primary: 102, edu_source: 'Статистическое ведомство' })).toBe('Источник: Статистическое ведомство');
  expect(label({ school_enrollment_primary: 102, edu_source: 0 }, {
    text: { [slot.id]: [['Источники: ЮНЕСКО, национальная статистика']] },
  })).toBe('Источники: ЮНЕСКО, национальная статистика');
  expect(label({ edu_source: 0 })).toBe('');
});

const educationData = {
  sourceProfile: 'selected-countries', education_benchmark_scope: 'world', edu_source: 'ЮНЕСКО',
  school_enrollment_primary: 102.3, school_enrollment_primary_year: 2024,
  school_enrollment_secondary: 99.4, school_enrollment_secondary_year: 2023,
  school_enrollment_tertiary: 112, school_enrollment_tertiary_year: 2022,
  'gov_exp_on_edu_%_gdp': 4.4, 'gov_exp_on_edu_%_gdp_year': 2021,
  primary_world: 102, primary_world_year: 2024, secondary_world: 77, secondary_world_year: 2024,
  tertiary_world: 44, tertiary_world_year: 2024, gov_world: 3.6, gov_world_year: 2023,
};

test.each([template1, template2])('shows education percentages, actual years and world benchmarks in $templateId', (template) => {
  const target = prepareTemplateLayout(template);
  const countryData = { code: 'KOR', name: 'Республика Корея', data: educationData };
  const before = JSON.stringify(countryData);
  const result = prepareTemplateContent(countryData, {}, target);
  const page = result.pageOverrides[template.templateId === 'template_1' ? 3 : 1];
  expect(plain(page.text['p2-school_enrollment_primary'])).toBe('102,3%');
  expect(plain(page.text['p2-school_enrollment_secondary'])).toBe('99,4%');
  expect(plain(page.text['p2-school_enrollment_tertiary'])).toBe('112%');
  expect(plain(page.text['p2-gov_exp_on_edu_%_gdp'])).toBe('4,4% ВВП');
  expect(plain(page.text['p2-school_enrollment_primary_year'])).toContain('2024 г.');
  expect(plain(page.text['p2-gov_exp_on_edu_%_gdp_year'])).toContain('2021 г.');
  const note = plain(page.text['p2-edu_explanation']);
  expect(note).toContain('Значение может превышать 100%');
  expect(note).toContain('ЮНЕСКО');
  expect(note).not.toMatch(/101%|АЮС|Африк/);
  if (template.templateId === 'template_1') {
    expect(plain(page.text['p2-primary_sub_saharan_africa'])).toBe('102%');
    expect(plain(page.text['p2-tertiary_sub_saharan_africa'])).toBe('44%');
    expect(plain(page.text['p2-gov_sub_saharan_africa'])).toBe('3,6%');
    expect(plain(page.text['p2-TextBox 3843'])).toBe('Мир, 2024 г.');
    expect(plain(page.text['p2-gov_sub_saharan_africa_caption'])).toBe('Мир, 2023 г.');
    expect(page.hidden).not.toContain('p2-primary_sub_saharan_africa');
  } else {
    expect(plain(page.text['p2-school_enrollment_primary_year'])).toBe('2024 г.; Мир – 102% (2024)');
    expect(plain(page.text['p2-school_enrollment_tertiary_year'])).toBe('2022 г.; Мир – 44% (2024)');
    expect(plain(page.text['p2-gov_exp_on_edu_%_gdp_year'])).toBe('2021 г.; Мир – 3,6% (2023)');
  }
  expect(JSON.stringify(countryData)).toBe(before);
});

test.each([template1, template2])('clears zero and invalid education values and years in $templateId', (template) => {
  const target = prepareTemplateLayout(template);
  const record = { ...educationData, school_enrollment_primary: 0, school_enrollment_primary_year: 0,
    school_enrollment_tertiary: null, school_enrollment_tertiary_year: 0, school_enrollment_secondary_year: '2023-99-99',
    'gov_exp_on_edu_%_gdp_year': 9999 };
  const result = prepareTemplateContent({ code: 'USA', name: 'США', data: record }, {
    text: { 'p2-school_enrollment_primary': [['101%']], 'p2-school_enrollment_primary_year': [['2024 г.']],
      'p2-school_enrollment_tertiary': [['21%']], 'p2-school_enrollment_tertiary_year': [['2024 г.']] },
  }, target);
  const page = result.pageOverrides[template.templateId === 'template_1' ? 3 : 1];
  expect(plain(page.text['p2-school_enrollment_primary'])).toBe('');
  expect(plain(page.text['p2-school_enrollment_tertiary'])).toBe('');
  for (const field of ['school_enrollment_primary_year', 'school_enrollment_secondary_year', 'school_enrollment_tertiary_year', 'gov_exp_on_edu_%_gdp_year']) {
    expect(plain(page.text[`p2-${field}`])).not.toMatch(/0 г\.|9999|2023-99|АЮС|Африк/);
  }
  if (template.templateId === 'template_2') expect(plain(page.text['p2-school_enrollment_tertiary_year'])).toBe('Мир – 44% (2024)');
  else expect(plain(page.text['p2-school_enrollment_tertiary_year'])).toBe('');
});

test.each([template1, template2])('explains the missing Brunei generation data without drawing sample bars in $templateId', (template) => {
  const target = prepareTemplateLayout(template);
  const result = prepareTemplateContent(country, {}, target);
  const page = result.pageOverrides[2];
  const name = template.templateId === 'template_1' ? 'generation_title' : 'generation_source';
  const id = target.sheets.flatMap((sheet) => sheet.elements).find((item) => item.name === name).id;
  expect(plain(page.text[id])).toBe(template.templateId === 'template_1'
    ? 'Нет данных о структуре генерации' : 'Нет исходных данных о структуре генерации для выбранной страны.');
  expect(page.charts['p1-generation_chart']).toBeNull();
  const filled = prepareTemplateContent(country, { charts: { 'p1-generation_chart': energy(2) } }, target);
  expect(plain(filled.pageOverrides[2].text[id])).not.toContain('Нет данных');
  expect(plain(filled.pageOverrides[2].text[id])).not.toContain('Нет исходных данных');
  const legacy = prepareTemplateContent({ code: 'KEN', name: 'Кения' }, {}, target);
  expect(plain(legacy.pageOverrides[2].text[id])).not.toContain('Нет данных');
  expect(plain(legacy.pageOverrides[2].text[id])).not.toContain('Нет исходных данных');
});

test.each([template1, template2])('renders the Asian Development Bank September forecast in $templateId', (template) => {
  const target = prepareTemplateLayout(template);
  const countryData = { code: 'KOR', name: 'Республика Корея', data: { sourceProfile: 'selected-countries', CAGR: 3.4 } };
  const forecastValues = [1.1, 1.9, 2.1];
  const input = { text: { 'p1-gdp_note': [['Среднегодовой темп роста в 2021–2025 гг. – 3,4%.']] }, charts: {
    'p1-gdp_chart': { categories: ['2025', '2026', '2027'], series: [
      { name: 'Корея,\nАБР, сентябрь 2026 г.', values: forecastValues, forecastProvider: 'asian-development-bank', forecastEdition: '2026-09' },
      { name: 'Корея, МВФ', values: [1.1, 2.2, 2.3] }, { name: 'Мир, МВФ', values: [3.5, 3.1, 3.4] },
    ] },
  } };
  const before = JSON.stringify(input);
  const result = prepareTemplateContent(countryData, input, target).pageOverrides[2];
  const forecast = result.charts['p1-gdp_chart'].series.find((series) => series.forecastProvider === 'asian-development-bank');
  expect(forecast.values).toEqual(forecastValues);
  const slot = template.sheets[1].elements.find(item => item.name === 'gdp_chart');
  expect(forecast.color).toBe(slot.chart.series.length === 3 ? slot.chart.series[0].color : '#C0DAEE');
  expect(plain(result.text['p1-gdp_source'])).toContain('Азиатский банк развития – сентябрь 2026 г.');
  expect(plain(result.text['p1-gdp_source'])).not.toMatch(/Всемирный|Африканский/);
  if (template.templateId === 'template_1') {
    expect(forecast.sourceSeriesIndex).toBe(0);
    expect(forecast.cloneSourceSeriesIndex).toBeUndefined();
    expect(plain(result.text['p1-gdp_note'])).toContain('Прогноз АБР (сентябрь 2026 г.): 2026 – 1,9%; 2027 – 2,1%.');
  } else {
    if (slot.chart.series.length === 3) {
      expect(forecast.sourceSeriesIndex).toBe(0);
      expect(forecast.cloneSourceSeriesIndex).toBeUndefined();
      expect(slot.chart.legend).toBeTruthy();
      expect(template.sheets[1].elements.some(item => /^gdp_legend_/.test(item.name))).toBe(false);
    } else {
      expect(forecast.sourceSeriesIndex).toBeUndefined();
      expect(forecast.cloneSourceSeriesIndex).toBe(0);
      expect(plain(result.text['p2-gdp_legend_country_text'])).toContain('АБР (прогноз)');
      expect(plain(result.text['p2-gdp_legend_country_text'])).not.toContain('ВБ (прогноз)');
    }
    const note = result.text['p1-gdp_note'];
    expect(plain(note)).toBe('Среднегодовой рост 2021–2025 – 3,4%. АБР (09.2026): 2026 – 1,9%; 2027 – 2,1%.');
    const noteSlot = template.sheets[1].elements.find(item => item.name === 'gdp_note');
    expect(Math.min(...note[0].runs.map((run) => run.sz))).toBeGreaterThanOrEqual(noteSlot.text.paragraphs[0].runs[0].sz * .99);
  }
  expect(JSON.stringify(input)).toBe(before);
});

test('does not relabel an older African Development Bank series as the Asian bank', () => {
  const input = { charts: { 'p1-gdp_chart': { categories: ['2025', '2026', '2027'], series: [
    { name: 'Страна, АфБР, май 2026 г.', forecastProvider: 'african-development-bank', values: [4, 5, 6] },
    { name: 'Страна, МВФ', values: [4, 5.1, 6.1] },
  ] } } };
  const result = prepareTemplateContent(country, input, prepareTemplateLayout(template2)).pageOverrides[2];
  expect(plain(result.text['p1-gdp_source'])).not.toContain('Азиатский банк');
  expect(plain(result.text['p1-gdp_note'])).not.toContain('09.2026');
  expect(plain(result.text['p2-gdp_legend_country_text'])).not.toContain('АБР (прогноз)');
});

test.each([template1, template2])('fills health values without regional samples in $templateId', (template) => {
  const input = { text: {
    'p2-h_spend_sh_gdp': [['12,3%']], 'p2-h_spend_year': [['2023 г.']],
    'p2-inf_mort': [['1,8']], 'p2-inf_mort_year': [['2010 г.']],
    'p2-beds_per_10000': [['131,6']], 'p2-beds_per_10000_year': [['2022 г.']],
    'p2-fert_rate': [['0,7']], 'p1-fert': [['0,7']],
    'p2-pop_subtitle': [['51 млн человек в 2025 г.; 45 млн к 2050 г. (прогноз)']],
  } };
  const healthCountry = { ...country, data: { ...country.data, health_source_sheet: 'health', fert_rate: .7, fert_rate_year: 2024 } };
  const result = prepareTemplateContent(healthCountry, input, prepareTemplateLayout(template));
  const page = result.pageOverrides[template.templateId === 'template_1' ? 3 : 1];
  expect(plain(page.text['p2-h_spend_sh_gdp'])).toBe(template.templateId === 'template_2' ? '12,3% ВВП' : '12,3%');
  expect(plain(page.text['p2-inf_mort'])).toBe('1,8');
  expect(plain(page.text['p2-inf_mort_year'])).toBe('2010 г.');
  expect(plain(page.text['p2-beds_per_10000'])).toBe('131,6');
  expect(plain(page.text['p2-beds_per_10000_year'])).toBe('2022 г.');
  expect(plain(page.text['p2-health_source'])).toBe(template.templateId === 'template_2'
    ? '*На 1 000 живорождений.' : 'Источники: ВОЗ, Всемирный Банк, нац. источники');
  expect(plain(page.text['p2-pop_subtitle'])).not.toMatch(/млн|СКР/);
});

test.each([template1, template2])('passes the population heading through preview content in $templateId', (template) => {
  const input = { charts: { 'p2-pop_chart': { categories: ['2000','2025','2050'], series: [
    {values:[1,2,3]}, {values:[1,2,3]}, {values:[1,2,3]},
    {values:[90,80,70],axis:'secondary',kind:'line'},
  ] } } };
  const result = prepareTemplateContent(country,input,prepareTemplateLayout(template));
  const page = template.templateId === 'template_1' ? 3 : 1;
  const element = template.sheets[page-1].elements.find(item => item.name === 'pop_chart');
  const applied = applyContent(element,result.pageOverrides[page]);
  expect(plain(result.pageOverrides[page].text['p2-pop_subtitle'])).toBe('Население будет расти');
  expect(applied.chart.previewTitle).toBeUndefined();
  expect(result.pageOverrides[page].charts['p2-pop_chart'].nativeTitle).toBeUndefined();
});

test('removes the small debt legend marker when the debt chart is empty', () => {
  const marker = { id: 'p2-debt_rect', name: 'debt_rect', kind: 'shape', box: [10, 10, 7.56, 7.56], referenceStructural: true };
  const panel = { ...marker, id: 'p2-debt_panel', box: [10, 10, 200, 100] };
  const target = layout([marker, panel]);
  const missing = prepareTemplateContent(country, {}, target).pageOverrides[2];
  expect(missing.hidden).toContain(marker.id);
  expect(missing.hidden).not.toContain(panel.id);
  const supplied = prepareTemplateContent(country, { charts: { 'p1-debt_treemap': { nodes: [{ path: ['Долг'], value: 1 }] } } }, target).pageOverrides[2];
  expect(supplied.hidden).not.toContain(marker.id);
});


test('keeps template 1 trade footnotes and 7 pt totals clear of leader strokes', () => {
  const target = prepareTemplateLayout(template1);
  const entries = target.sheets.flatMap(sheet => sheet.elements.map(element => ({ element, page: sheet.index })));
  const footnote = entries.find(entry => entry.element.name === 'TextBox 3671').element;
  const provider = entries.find(entry => entry.element.name === 'import_source').element;
  const noteId = footnote.canonicalId || footnote.sourceId || footnote.id;
  const input = { text: {
    'p1-import_source': [[{ t: 'Источник: UN Comtrade.', href: 'https://example.org/provider' }]],
    [noteId]: [[{ t: '*Из групп исключены товары, показанные отдельно.', href: 'https://example.org/note' }]],
  } };
  const before = JSON.stringify(input);
  const result = prepareTemplateContent(country, input, target);
  const page = result.pageOverrides[provider.targetPage];
  const footer = page.text[provider.id].flatMap(paragraph => paragraph.runs || paragraph);
  expect(plain(footer)).toContain('*Из групп исключены товары, показанные отдельно.');
  expect(footer.filter(run => run.href).map(run => run.href)).toEqual(['https://example.org/provider', 'https://example.org/note']);
  expect(page.hidden).toContain(footnote.id);
  expect(page.hidden).not.toContain('p1-TextBox 3454');
  for (const { element } of entries.filter(entry => entry.page === provider.targetPage)) {
    const side = ['import', 'export'].find(value => (element.groupPath || []).includes(value) || element.group === value);
    if (!side) continue;
    if (element.name === 'TextBox 1') expect(page.boxes[element.id][1]).toBe(element.box[1] - 12);
    const total = entries.find(entry => entry.element.name === `${side}_total`)?.element;
    if (element.kind === 'line' && (element.box[2] === 0 || element.box[3] <= 1) && element.box[0] > total.box[0] - 12) {
      const box = page.boxes[element.id];
      expect(box[0] + box[2]).toBeLessThanOrEqual(total.box[0] - 2 + 1e-8);
      expect(box[2]).toBeLessThanOrEqual(element.box[2]);
    }
  }
  expect(JSON.stringify(input)).toBe(before);
});

test.each([false, true])('uses the authored template 3 trade footer, forPowerPoint=%s', (forPowerPoint) => {
  const target = prepareTemplateLayout(template3);
  const page = target.sheets.find(sheet => sheet.elements.some(element => element.name === 'import_source'));
  const footer = page.elements.find(element => element.name === 'import_source');
  for (const code of ['DEU', 'VNM']) {
    const profile = require(`../data/countries/${code}.json`);
    const content = prepareTemplateContent(profile, { text: profile.text }, target, { forPowerPoint });
    const rendered = applyContent(footer, content.pageOverrides[page.index]);
    expect(rendered.text.paragraphs.map(plain)).toEqual([
      '*Минпродукты – без топливно-энергетических товаров.',
      'Источники: UN Comtrade',
    ]);
    expect(rendered.text.paragraphs.map(paragraph => paragraph.runs[0].sz))
      .toEqual(footer.text.paragraphs.map(paragraph => paragraph.runs[0].sz));
    expect(rendered.box).toEqual(footer.box);
  }
});


test.each([template1, template3])('shortens only the long British Virgin Islands investor display label in $templateId', sourceLayout => {
  const target = prepareTemplateLayout(sourceLayout);
  const slot = target.sheets.flatMap(sheet => sheet.elements).find(entry => entry.name === 'investors_chart');
  const tourism = target.sheets.flatMap(sheet => sheet.elements).find(entry => entry.name === 'inbound_arrivals_chart');
  const raw = { categories: ['США', 'Каймановы о-ва', 'Брит. Виргинские о-ва', 'Япония', 'Великобритания', 'Другие страны'],
    series: [{ values: [.25, .11, .06, .06, .05, .47] }] };
  const input = { charts: { 'p1-investors_chart': raw, 'p2-inbound_arrivals_chart': raw } };
  const before = JSON.stringify({ input, sourceLayout });
  const result = prepareTemplateContent(country, input, target);
  const local = result.pageOverrides[slot.targetPage];
  const chart = applyContent(slot, { charts: local.charts }).chart;
  expect(chart.categories).toEqual(raw.categories.map(label => label === 'Брит. Виргинские о-ва' ? 'Брит. Вирг. о-ва' : label));
  expect(chart.series[0].values).toEqual(raw.series[0].values);
  expect(chart.series[0].points).toEqual(slot.chart.series[0].points);
  expect(chart.legend.box).toEqual(slot.chart.legend.box);
  expect(chart.legend.font).toEqual(slot.chart.legend.font);
  expect(chart.legend.pos).toBe(slot.chart.legend.pos);
  expect(chart.legend.deleted).toEqual([]);
  expect(chart.series[0].labels.numFmt).toBe('0%');
  expect(result.pageOverrides[tourism.targetPage].charts[tourism.id].categories).toEqual(raw.categories);
  expect(JSON.stringify({ input, sourceLayout })).toBe(before);
});


test.each([template1, template3])('shortens only the debt leaf label without changing its source hierarchy in $templateId', sourceLayout => {
  const target = prepareTemplateLayout(sourceLayout);
  const slot = target.sheets.flatMap(sheet => sheet.elements).find(entry => entry.name === 'debt_treemap');
  const gdp = target.sheets.flatMap(sheet => sheet.elements).find(entry => entry.name === 'gdp_chart');
  const raw = { nodes: [
    { path: ['Международные организации', 'Международные организации'], value: .011, color: '#80B5DC' },
    { path: ['Облигации', 'Облигации'], value: .001, color: '#C0DAEE' },
    { path: ['Двусторонние\nорганизации', 'Китай'], value: .003, color: '#112C3F' },
  ] };
  const input = { charts: { 'p1-debt_treemap': raw, 'p1-gdp_chart': raw } };
  const before = JSON.stringify({ input, sourceLayout });
  const result = prepareTemplateContent(country, input, target);
  const chart = result.pageOverrides[slot.targetPage].charts[slot.id];
  expect(chart.nodes[0]).toEqual({ ...raw.nodes[0], path: ['Международные организации', 'Межд. орг.'] });
  expect(chart.nodes.slice(1)).toEqual(raw.nodes.slice(1));
  expect(chart.nodes.map(node => node.value)).toEqual(raw.nodes.map(node => node.value));
  expect(chart.nodes.map(node => node.color)).toEqual(raw.nodes.map(node => node.color));
  expect(result.pageOverrides[gdp.targetPage].charts[gdp.id].nodes).toEqual(raw.nodes);
  expect(JSON.stringify({ input, sourceLayout })).toBe(before);
});


test('keeps authored off-slide tourism group captions and binds country years without changing their geometry', () => {
  const caption = element('TextBox 16', 'Прямой вклад туризма в ВВП, % ВВП', {
    id: 'p3-TextBox 16', targetId: 'p3-TextBox 16', targetPage: 3,
    semanticName: 'tour_dir_gdp_caption', referenceStructural: true, structural: true,
    groupPath: ['Group 19'], box: [1139.83, 290.66, 110.64, 29.08],
    text: { pad: [1, 2, 1, 2], paragraphs: [
      { runs: [{ t: 'Прямой вклад туризма', sz: 8, color: '#123456', b: true }] },
      { runs: [{ t: 'в ВВП, % ВВП', sz: 8, color: '#123456' }] },
    ] },
  });
  const year = element('TextBox 18', '2025 г.', {
    id: 'p2-tour_dir_gdp_year', targetId: 'p3-TextBox 18', targetPage: 3,
    canonicalId: 'p2-tour_dir_gdp_year', sourceId: 'p2-tour_dir_gdp_year', referenceMatched: true,
    semanticName: 'tour_dir_gdp_year', groupPath: ['Group 19'],
    box: [1140.65, 332.67, 77.29, 17.77],
    text: { pad: [1, 2, 1, 2], paragraphs: [{ runs: [{ t: '2025 г.', sz: 20 / 3 }] }] },
  });
  const target = prepareTemplateLayout({ templateId: 'template_3', templateCountry: 'GHA',
    sheets: [{ index: 3, elements: [caption, year] }] });
  const input = { text: { 'p2-tour_dir_gdp_year': [['2027 г.']] } };
  const before = JSON.stringify({ input, target });
  const result = prepareTemplateContent({ ...country, data: { ...country.data, tour_dir_gdp_year: 2027 } }, input, target);
  expect(result.pageOverrides[3].text[caption.id]).toEqual(caption.text.paragraphs);
  expect(plain(result.pageOverrides[3].text[year.id])).toBe('2027 г.');
  expect(result.templateBoxes[caption.id]).toBeUndefined();
  expect(result.templateBoxes[year.id]).toBeUndefined();
  expect(result.pageOverrides[3].hidden).not.toContain(caption.id);
  expect(result.pageOverrides[3].hidden).not.toContain(year.id);
  expect(JSON.stringify({ input, target })).toBe(before);
  const missing = prepareTemplateContent(country, {}, target);
  expect(plain(missing.pageOverrides[3].text[year.id])).toBe('');
});


test.each([[.5, .49], [.5, .51]])('binds outbound tourism fractions without normalizing %j in template 1', (first, second) => {
  const raw = { categories: ['Турция', 'Другие страны'], series: [{ name: 'Выезды', values: [first, second] }] };
  const input = { charts: { 'p2-outbound_arrivals_chart': raw }, text: {
    'p2-outbound_arrivals_info': [['Выездные туристические прибытия, 2025 г.']],
    'p2-outbound_arrivals_text': [[{ t: 'Источник: национальная статистика', href: 'https://example.org/tourism' }], ['Доли по исходному источнику.']],
  } };
  const before = JSON.stringify({ input, template1 });
  const target = prepareTemplateLayout(template1);
  const slot = target.sheets.flatMap(sheet => sheet.elements).find(item => item.name === 'outbound_arrivals_chart');
  const authored = template1.sheets.flatMap(sheet => sheet.elements).find(item => item.name === slot.name);
  expect(slot.id).toBe('p3-outbound_arrivals_chart');
  expect(slot.targetId).toBe(authored.targetId);
  expect(slot.sourceId).toBe('p2-outbound_arrivals_chart');
  expect(slot.box).toEqual(authored.box);
  const result = prepareTemplateContent(country, input, target);
  const page = result.pageOverrides[slot.targetPage];
  expect(page.charts[slot.id].series[0].values).toEqual([first, second]);
  expect(page.hidden).not.toContain(slot.id);
  const chart = applyContent(slot, { charts: page.charts }).chart;
  expect(chart.categories).toEqual(raw.categories);
  expect(chart.series[0].values).toEqual([first, second]);
  expect(chart.series[0].labels).toMatchObject({ showVal: true, showPercent: false, numFmt: '0%' });
  expect(chart.series[0].labels.font).toEqual(authored.chart.series[0].labels.font);
  expect(chart.series[0].points).toEqual(authored.chart.series[0].points);
  expect(chart.legend).toEqual({ ...authored.chart.legend, deleted: [] });
  expect(chart.plot).toEqual(authored.chart.plot);
  expect(chart.holeSize).toBe(authored.chart.holeSize);
  expect(chart.series[0].values.map(makeFormatter(chart.series[0].labels.numFmt))).toEqual(['50%', `${Math.round(second * 100)}%`]);
  for (const name of ['outbound_arrivals_info', 'outbound_arrivals_text']) {
    const item = target.sheets.flatMap(sheet => sheet.elements).find(entry => entry.name === name);
    expect(plain(page.text[item.id])).toBe(plain(input.text[`p2-${name}`]));
    expect(page.hidden).not.toContain(item.id);
  }
  const paragraph = page.text['p3-outbound_arrivals_text'][0];
  expect((paragraph.runs || paragraph)[0].href).toBe('https://example.org/tourism');
  expect(JSON.stringify({ input, template1 })).toBe(before);
});

test('keeps missing outbound tourism blank and does not add its slots to template 3', () => {
  const target = prepareTemplateLayout(template1);
  const result = prepareTemplateContent(country, {}, target);
  const slots = target.sheets.flatMap(sheet => sheet.elements).filter(item => /^outbound_arrivals_/.test(item.name || ''));
  expect(slots.length).toBeGreaterThan(0);
  for (const slot of slots) {
    const page = result.pageOverrides[slot.targetPage];
    if (slot.chart) expect(page.charts[slot.id]).toBeNull();
    else if (slot.text) expect(plain(page.text[slot.id])).toBe('');
  }
  const third = prepareTemplateLayout(template3);
  expect(third.sheets.flatMap(sheet => sheet.elements).filter(item => /^outbound_arrivals_/.test(item.name || ''))).toHaveLength(0);
  const other = prepareTemplateContent(country, { charts: { 'p2-outbound_arrivals_chart': {
    categories: ['Другие страны'], series: [{ values: [.99] }],
  } } }, third);
  expect(Object.values(other.pageOverrides).flatMap(page => Object.keys(page.charts)).filter(key => /outbound_arrivals/.test(key))).toHaveLength(0);
});

test.each([false, true])('splits typed resource rows into the two authored charts, forPowerPoint=%s', forPowerPoint => {
  const target = prepareTemplateLayout(template3);
  const input = { charts: { 'p1-top_com_chart': {
    categories: ['Без классификации', 'Рений', 'Нефть', 'Галлий', 'Природный газ'],
    sourceIndices: [5, 4, 3, 2, 1],
    series: [{ values: [.01, .125, .2, .35, .5], labels: { points: { 1: { numFmt: '0.0%', dx: .01 } } } }],
  } } };
  const typed = { ...country, code: 'CHN', data: { ...country.data,
    top_1_res_type: 'Крупнотоннажное', top_2_res_type: 'Малотоннажное',
    top_3_res_type: 'Крупнотоннажное', top_4_res_type: 'Малотоннажное',
    top_com_1_rank: 1, top_com_2_rank: 2, top_com_3_rank: 3, top_com_4_rank: 4,
  } };
  const before = JSON.stringify(input);
  const { pageOverrides } = prepareTemplateContent(typed, input, target, { forPowerPoint });
  const page = pageOverrides[1];
  const axisStarts = [];
  for (const [number, categories, shares] of [
    [1, ['Нефть (3-е)', 'Природный газ (1-е)'], [.2, .5]],
    [2, ['Рений (4-е)', 'Галлий (2-е)'], [.125, .35]],
  ]) {
    const id = 'p1-top_com_chart_res_type_' + number;
    const slot = target.sheets[0].elements.find(element => element.id === id);
    axisStarts.push(slot.box[0] + slot.box[2] * page.charts[id].plot.x);
    expect(page.hidden).not.toContain(id);
    expect(page.charts[id].categories).toEqual(forPowerPoint ? [...categories].reverse() : categories);
    expect(page.charts[id].series[0].values).toEqual(forPowerPoint ? [...shares].reverse() : shares);
    if (number === 2) expect(page.charts[id].series[0].labels.points[forPowerPoint ? 1 : 0]).toEqual({ dx: .01 });
  }
  expect(axisStarts[0]).toBeCloseTo(axisStarts[1]);
  expect(JSON.stringify(input)).toBe(before);
  const untyped = prepareTemplateContent({ ...country, code: 'SGP' }, {}, target, { forPowerPoint }).pageOverrides[1];
  expect(untyped.hidden).toEqual(expect.arrayContaining([
    'p1-top_com_chart_res_type_1', 'p1-top_com_chart_res_type_2',
  ]));
});

test.each([false, true])('uses tenths only below 2 percent and whole resource axis ticks, forPowerPoint=%s', forPowerPoint => {
  const values = [.019, .02, .021, .002];
  const labels = ['1,9%', '2%', '2%', '0,2%'];
  const input = { charts: { 'p1-top_com_chart': {
    categories: ['A', 'B', 'C', 'D'],
    sourceIndices: [1, 2, 3, 4],
    series: [{ values, labels: { points: { 0: { numFmt: '0%' }, 1: { numFmt: '0.0%' } } } }],
    valUnit: .005,
    labelNumFmt: '0.0%',
    valNumFmt: '0.0%',
  } } };
  const typed = { ...country, data: { ...country.data,
    top_1_res_type: 'Крупнотоннажное', top_2_res_type: 'Крупнотоннажное',
    top_3_res_type: 'Крупнотоннажное', top_4_res_type: 'Малотоннажное',
  } };
  for (const [template, names, expected] of [
    [template1, ['top_com_chart'], [labels]],
    [template3, ['top_com_chart_res_type_1', 'top_com_chart_res_type_2'], [labels.slice(0, 3), labels.slice(3)]],
  ]) {
    const target = prepareTemplateLayout(template);
    const page = prepareTemplateContent(typed, input, target, { forPowerPoint }).pageOverrides[1];
    names.forEach((name, index) => {
      const slot = target.sheets[0].elements.find(element => element.name === name);
      const chart = applyContent(slot, page).chart;
      const series = chart.series[0];
      const reverse = forPowerPoint && template === template3;
      const expectedLabels = reverse ? [...expected[index]].reverse() : expected[index];
      expect(series.values.map((value, pointIndex) =>
        labelText({ labels: series.labels, value, index: pointIndex })?.[0])).toEqual(expectedLabels);
      expect(chart).toMatchObject({ valNumFmt: '0%', valUnit: .01, valCeiling: 1 });
      const scale = niceScale(series.values, chart);
      const axisLabels = scale.ticks.map(makeFormatter(chart.valNumFmt));
      expect(axisLabels).toEqual(index === 1 ? ['0%', '1%'] : ['0%', '1%', '2%', '3%']);
    });
  }
});

test.each([false, true])('keeps the authored relocated urban tile and map legend, forPowerPoint=%s', forPowerPoint => {
  const target = prepareTemplateLayout(template3);
  const china = require('../data/countries/CHN.json');
  const result = prepareTemplateContent(china, china, target, { forPowerPoint }).pageOverrides[1];
  const slots = target.sheets[0].elements;
  for (const name of ['urb_title', 'urb_2025', 'urb_year']) {
    const element = slots.find(item => item.name === name);
    expect(applyContent(element, result).box).toEqual(element.box);
    expect(result.hidden).not.toContain(element.id);
  }
  expect(plain(result.text[slots.find(item => item.name === 'urb_2025').id])).toBe('66%');
  for (const [name, label] of [
    ['infra_legend_iron_text', 'Железная руда'], ['infra_legend_limestone_text', 'Известняк'],
    ['infra_legend_capital_text', 'Столица'], ['infra_legend_auto_text', 'Автодороги'],
    ['infra_legend_rails_exist_text', 'Существующие ж/д'],
  ]) {
    const element = slots.find(item => item.name === name);
    expect(result.hidden).not.toContain(element.id);
    expect(plain(result.text[element.id])).toBe(label);
  }
  expect(result.hidden).toContain(slots.find(item => item.name === 'infra_map_source').id);
});
