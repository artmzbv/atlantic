import { digitalMetricStyle } from './digitalMetricStyle';
import { TEMPLATE_CATALOG, contentForTemplatePage } from './templates';
import { prepareTemplateContent } from './templateContent';
import { applyContent } from './content';
import { arialTextWidth } from './templateTextFit';
import { baseContent } from './countryContent';
import listing from '../data/countries/list.json';
const TEMPLATES = Object.values(TEMPLATE_CATALOG);

const flat = value => Array.isArray(value) ? value.map(flat).join('')
  : value && typeof value === 'object' ? flat(value.paragraphs ?? value.runs ?? value.t) : String(value ?? '');
const load = code => ({ ...listing.find(country => country.code === code), ...require(`../data/countries/${code}.json`) });

test('preserves authored sizes and leaves unrelated metrics untouched', () => {
  const element = { name: 'datacenters', box: [935.89, 1101.55, 31.34, 35.54], text: { pad: [9.6, 4.8, 9.6, 4.8] } };
  const before = JSON.stringify(element);
  expect(digitalMetricStyle(element, { datacenters_source_sheet: 'dig' }).box).toEqual([935.89, 1101.55, 90, 35.54]);
  expect(digitalMetricStyle({ ...element, name: 'gdp_n' }, { datacenters_source_sheet: 'dig' })).toBeNull();
  expect(digitalMetricStyle(element, {})).toBeNull();
  expect(JSON.stringify(element)).toBe(before);
});

test.each(TEMPLATES)('binds both metrics for all listed countries in $id without shrinking counts', template => {
  const entries = template.layout.sheets.flatMap(sheet => sheet.elements.map(element => ({ element, page: sheet.index })));
  for (const { code } of listing) {
    const country = load(code);
    const before = JSON.stringify(country);
    const prepared = prepareTemplateContent(country, baseContent(country), template.layout);
    for (const name of ['ind_internet', 'datacenters']) {
      const entry = entries.find(entry => entry.element.name === name);
      const actual = applyContent(entry.element, contentForTemplatePage(prepared, entry.page));
      expect(flat(actual.text)).toBe(flat(country.text[`p2-${name}`]));
      expect(actual.text.paragraphs[0].runs[0].sz).toBe(entry.element.text.paragraphs[0].runs[0].sz);
      if (code === 'USA' && name === 'datacenters') {
        expect(flat(actual.text).replace(/\s/gu, '')).toBe(String(country.data.data_centers));
        expect(actual.box[2]).toBe(Math.max(90, entry.element.box[2]));
      }
    }
    if (template.id === 'template_3') {
      const entry = entries.find(entry => entry.element.name === 'datacenters_caption');
      const year = country.data.datacenters_year;
      const count = load('USA').data.data_centers;
      expect(flat(prepared.pageOverrides[entry.page].text[entry.element.id]).replace(/\s/gu, ''))
        .toBe(`ЦОДов${year ? `,${year}г.` : ''}(1-еместоуСША–${count})`);
      const rank = entries.find(entry => entry.element.name === 'datacenters_rank');
      const rankText = applyContent(rank.element, contentForTemplatePage(prepared, rank.page)).text;
      const hasRank = Number(country.data.datacenters_rank) > 0;
      expect(flat(rankText)).toBe(hasRank ? String(country.data.datacenters_rank) : '');
      expect(rankText.paragraphs[0].runs[0].sz).toBe(rank.element.text.paragraphs[0].runs[0].sz);
      const rankCaption = entries.find(entry => entry.element.name === 'datacenters_rank_caption');
      const rankPage = contentForTemplatePage(prepared, rank.page);
      const rankBox = applyContent(rank.element, rankPage).box;
      const caption = applyContent(rankCaption.element, rankPage);
      const panel = entries.find(entry => entry.element.name === 'digital_rect' && entry.page === rank.page).element;
      expect(caption.box.slice(1)).toEqual(rankCaption.element.box.slice(1));
      expect(caption.box[0] + caption.box[2]).toBeLessThanOrEqual(panel.box[0] + panel.box[2]);
      if (hasRank) expect(flat(caption.text)).toBe('место в мире');
      const rankRight = rankBox[0] + rankText.pad[0]
        + arialTextWidth(flat(rankText), rankText.paragraphs[0].runs[0].sz);
      if (hasRank) expect(caption.box[0] + caption.text.pad[0] - rankRight).toBeCloseTo(5);
      expect(rankBox[2]).toBeGreaterThanOrEqual(rank.element.box[2]);
      const internet = entries.find(entry => entry.element.name === 'ind_internet_caption');
      if (country.data.ind_internet_year) {
        expect(flat(prepared.pageOverrides[internet.page].text[internet.element.id])).toContain(String(country.data.ind_internet_year));
      }
    }
    expect(JSON.stringify(country)).toBe(before);
  }
});

test.each([false, true])('keeps the authored digital benchmark figures and qualifier, forPowerPoint=%s', forPowerPoint => {
  const template = TEMPLATES[1];
  const country = load('USA');
  const prepared = prepareTemplateContent(country, baseContent(country), template.layout, { forPowerPoint });
  const page = template.layout.sheets.find(sheet => sheet.elements.some(element => element.name === 'datacenters'));
  const content = contentForTemplatePage(prepared, page.index);
  for (const [name, expected] of [
    ['fixed_internet_world_reference', '128'],
    ['price_mob_internet_benchmark', '2,6'],
    ['benchmark_made_rec_paym_value', '47%'],
    ['benchmark_made_rec_paym_authored_caption', 'для стран с доходом выше среднего'],
  ]) {
    const matches = page.elements.filter(element => element.name === name);
    expect(matches).toHaveLength(1);
    expect(content.hidden).not.toContain(matches[0].id);
    const rendered = applyContent(matches[0], content);
    expect(flat(rendered.text)).toBe(expected);
    expect(rendered.box).toEqual(matches[0].box);
    expect(rendered.text.paragraphs[0].runs[0].sz).toBe(matches[0].text.paragraphs[0].runs[0].sz);
  }
  const source = page.elements.find(element => element.name === 'digit_source');
  const rendered = applyContent(source, content);
  expect(rendered.text.paragraphs).toHaveLength(1);
  expect(rendered.text.paragraphs[0].runs.find(run => run.t === 'World Bank').href).toBe(country.data.ind_internet_source_url);
  expect(flat(rendered.text)).toContain('Data Center Map');
});


test.each(TEMPLATES)('binds the added digital metrics, years and explicit benchmark in $id', template => {
  const entries = template.layout.sheets.flatMap(sheet => sheet.elements.map(element => ({ element, page: sheet.index })));
  for (const { code } of listing) {
    const country = load(code);
    const prepared = prepareTemplateContent(country, baseContent(country), template.layout);
    for (const name of ['made_rec_paym', 'benchmark_made_rec_paym_value', 'price_mob_internet', 'median_speed_fixed_internet_ookla']) {
      const entry = entries.find(entry => (entry.element.semanticName || entry.element.name) === name);
      const actual = applyContent(entry.element, contentForTemplatePage(prepared, entry.page));
      const expected = flat(country.text[`p2-${name}`]);
      const suffix = expected && template.id === 'template_3' && name === 'median_speed_fixed_internet_ookla' ? ' Мбит/с' : '';
      expect(flat(actual.text)).toBe(expected + (suffix || ''));
      expect(actual.text.paragraphs[0].runs[0].sz).toBe(entry.element.text.paragraphs[0].runs[0].sz);
      if (expected && template.id === 'template_3' && name === 'median_speed_fixed_internet_ookla') {
        expect(actual.text.paragraphs[0].runs[1].sz).toBe(entry.element.text.paragraphs[0].runs[1].sz);
      }
      if (name === 'median_speed_fixed_internet_ookla') {
        expect(actual.box[2]).toBe(expected ? template.id === 'template_3' ? 115 : 48 : entry.element.box[2]);
      }
    }
    const caption = entries.find(entry => (entry.element.semanticName || entry.element.name) === 'benchmark_made_rec_paym_caption');
    if (caption) {
      const text = flat(applyContent(caption.element, contentForTemplatePage(prepared, caption.page)).text);
      if (flat(country.text['p2-benchmark_made_rec_paym_value'])) expect(text).toContain('Страны с доходом выше среднего');
      else expect(text).toBe('');
    }
    if (template.id === 'template_1') {
      const priceYear = entries.find(entry => entry.element.name === 'price_mob_internet_year');
      const expected = country.data.price_mob_internet_year ? `${country.data.price_mob_internet_year} г.` : '';
      expect(flat(applyContent(priceYear.element, contentForTemplatePage(prepared, priceYear.page)).text)).toBe(expected);
    }
  }
});

test('renders the Japan center count and preserves missing Brunei payments', () => {
  const japan = load('JPN');
  expect(flat(japan.text['p2-datacenters'])).toBe(String(japan.data.data_centers));
  expect(load('BRN').data.made_rec_paym).toBeNull();
  expect(flat(load('BRN').text['p2-made_rec_paym'])).toBe('');
});


test('keeps pasted health comparisons separate from digital speed and preserves their authored values', () => {
  const template = TEMPLATES[1];
  const country = load('SGP');
  const prepared = prepareTemplateContent(country, baseContent(country), template.layout);
  const sheet = template.layout.sheets[0];
  expect(new Set(sheet.elements.map(element => element.id)).size).toBe(sheet.elements.length);
  for (const [name, expected] of [
    ['h_life_world_reference', '63'],
    ['h_life_world_year_reference', '2023'],
    ['inf_mort_world_reference', '28'],
    ['inf_mort_world_year_reference', '2024'],
    ['inf_mort_5_benchmark_value', '37'],
    ['inf_mort_5_benchmark_year', '2024'],
  ]) {
    const slot = sheet.elements.find(element => element.name === name);
    expect(slot).toBeDefined();
    const actual = applyContent(slot, contentForTemplatePage(prepared, sheet.index));
    expect(flat(actual.text)).toContain(expected);
    expect(flat(actual.text)).not.toContain('451');
  }
});


test('retains the authored world speed value in the first template', () => {
  const template = TEMPLATES[0];
  const country = load('SGP');
  const prepared = prepareTemplateContent(country, baseContent(country), template.layout);
  const sheet = template.layout.sheets.find(sheet => sheet.elements.some(element => element.name === 'datacenters'));
  const reference = sheet.elements.find(element => element.semanticName === 'fixed_internet_world_reference');
  expect(flat(applyContent(reference, contentForTemplatePage(prepared, sheet.index)).text)).toBe('128');
  const source = sheet.elements.find(element => element.name === 'digit_source');
  const actual = applyContent(source, contentForTemplatePage(prepared, sheet.index));
  expect(actual.box[0] + actual.box[2]).toBeLessThan(317.45);
  expect(flat(actual.text)).toContain('Bestbroadbanddeals');
  expect(flat(actual.text)).toContain('Global Findex');
});


test('keeps the authored world-comparison values and their separate years in education blocks', () => {
  const template = TEMPLATES[1];
  const country = load('USA');
  const prepared = prepareTemplateContent(country, baseContent(country), template.layout);
  const sheet = template.layout.sheets[0];
  const content = contentForTemplatePage(prepared, sheet.index);
  for (const [key, value, year] of [
    ['primary', '102%', '2024 г.'], ['secondary', '77%', '2024 г.'],
    ['tertiary', '44%', '2024 г.'], ['gov', '3,6%', '2023 г.'],
  ]) {
    const shape = sheet.elements.find(element => element.name === key + '_sub_saharan_africa');
    const yearShape = sheet.elements.find(element => element.name === key + '_world_year');
    const actual = applyContent(shape, content);
    expect(flat(actual.text)).toBe(value);
    expect(actual.text.paragraphs[0].runs[0].sz).toBe(shape.text.paragraphs[0].runs[0].sz);
    expect(flat(applyContent(yearShape, content).text)).toBe(year);
  }
});
