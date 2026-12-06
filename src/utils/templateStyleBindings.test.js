import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import { TEMPLATES as ACTIVE_TEMPLATES, TEMPLATE_CATALOG, renderTemplate, contentForTemplatePage } from './templates';
import { baseContent } from './countryContent';
import { prepareTemplateContent } from './templateContent';
import { applyContent } from './content';
import listing from '../data/countries/list.json';
const TEMPLATES = Object.values(TEMPLATE_CATALOG);

jest.setTimeout(30000);
HTMLCanvasElement.prototype.getContext = jest.fn(() => null);

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const flat = value => Array.isArray(value) ? value.map(flat).join('')
  : value && typeof value === 'object' ? flat(value.paragraphs ?? value.runs ?? value.t) : String(value ?? '');
const country = code => {
  const record = require(`../data/countries/${code}.json`);
  const entry = listing.find(item => item.code === code);
  return { ...entry, ...record, data: { ...entry, ...record.data } };
};
const entryNamed = (template, name) => template.layout.sheets.flatMap(sheet => sheet.elements
  .map(element => ({ element, page: sheet.index }))).find(entry => entry.element.name === name);
const shown = (template, code, name) => {
  const input = country(code);
  const prepared = prepareTemplateContent(input, baseContent(input), template.layout);
  const entry = entryNamed(template, name);
  return applyContent(entry.element, contentForTemplatePage(prepared, entry.page));
};

test.each(['VNM', 'SGP', 'USA'])('keeps the authored rating font for multi-character %s ratings', code => {
  const template = TEMPLATES[1];
  const original = entryNamed(template, 'sov_r').element;
  const actual = shown(template, code, 'sov_r');
  expect(actual.text.paragraphs[0].runs[0].sz).toBe(original.text.paragraphs[0].runs[0].sz);
  expect(actual.box[0]).toBe(original.box[0]);
  expect(actual.box[1]).toBe(original.box[1]);
  expect(actual.box[2]).toBeGreaterThan(100);
  expect(actual.text.paragraphs[0].runs[0].b).toBe(false);
});

test.each(['BRA', 'IND', 'ZAF'])('keeps the template font for decimal infant mortality in %s', code => {
  const template = TEMPLATES[1];
  const original = entryNamed(template, 'inf_mort').element;
  const actual = shown(template, code, 'inf_mort');
  const benchmark = entryNamed(template, 'inf_mort_5_benchmark_value').element;
  const run = actual.text.paragraphs[0].runs[0];
  expect(run.t).toMatch(/^\d+,\d+$/);
  expect(run.sz).toBe(original.text.paragraphs[0].runs[0].sz);
  expect(run.font).toBe(original.text.paragraphs[0].runs[0].font);
  expect(actual.box.slice(0, 2)).toEqual(original.box.slice(0, 2));
  expect(actual.box[2]).toBeGreaterThan(original.box[2]);
  expect(actual.box[0] + actual.box[2]).toBeLessThanOrEqual(benchmark.box[0] + benchmark.text.pad[0]);
});

test('keeps unchanged section headings at their authored font size', () => {
  const template = TEMPLATES[1];
  for (const name of ['pol_title_rect', 'edu_title_rect', 'health_title_rect', 'trade_title_rect']) {
    const original = entryNamed(template, name).element;
    const actual = shown(template, 'VNM', name);
    expect(actual.text.paragraphs[0].runs[0].sz).toBe(original.text.paragraphs[0].runs[0].sz);
  }
});

test.each(TEMPLATES)('binds every requested source/note for all countries in $id', template => {
  for (const { code } of listing) {
    expect(flat(shown(template, code, 'investors_source').text).trim()).toBe('Источник: МВФ (IMF DIP), 2024 г.');
    const caveat = flat(shown(template, code, 'investors_russia_note').text);
    expect(caveat).toContain('российской юрисдикции');
    expect(caveat).not.toMatch(/0%/u);
    expect(flat(shown(template, code, 'tourism_source').text)).toBe(flat(country(code).text['p2-tourism_source']));
    expect(flat(shown(template, code, 'pol_source').text)).toBe(flat(country(code).text['p1-pol_source']));
  }
});

test('uses integer ethnic labels while keeping exact chart values', () => {
  const input = country('MYS');
  const prepared = prepareTemplateContent(input, baseContent(input), TEMPLATES[1].layout);
  const ethnic = TEMPLATES[1].layout.sheets.flatMap(sheet => sheet.elements.map(element => ({ element, page: sheet.index })))
    .find(({ element }) => element.semanticName === 'ethnic_groups_chart');
  const chart = prepared.pageOverrides[ethnic.page].charts[ethnic.element.id];
  expect(chart.labelNumFmt).toBe('0');
  expect(chart.series[0].values[0]).toBe(58.3);
  const manual = shown(TEMPLATES[0], 'MYS', 'eth_value_1');
  expect(flat(manual.text)).toBe('58%');
  expect(input.data.eth_value_1).toBe(58.3);
});

test('keeps off-slide tourism fields filled without moving them onto the slide', () => {
  const template = TEMPLATES[1];
  for (const { code } of listing) {
    const input = country(code);
    for (const name of ['tour_dir_empl', 'tour_dir_gdp']) {
      const actual = shown(template, code, name);
      expect(actual.box[0]).toBeGreaterThan(template.layout.w);
      expect(flat(actual.text)).toBe(flat(input.text[`p2-${name}`]));
    }
  }
});

test('exports supplemental source fields and the authored rating size as editable text', async () => {
  const previous = global.fetch;
  global.fetch = async url => {
    const bytes = fs.readFileSync(path.join(process.cwd(), 'public', String(url).replace(/^\//u, '')));
    return { ok: true, arrayBuffer: async () => Uint8Array.from(bytes) };
  };
  const buffer = blob => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsArrayBuffer(blob);
  });
  try {
    const input = country('VNM');
    for (const template of ACTIVE_TEMPLATES) {
      const output = await JSZip.loadAsync(await buffer(await renderTemplate(input, baseContent(input), template)));
      for (const name of ['investors_russia_note', 'investors_source', 'tourism_source', 'pol_source', 'sov_r']) {
        const entry = entryNamed(template, name);
        if (!entry) continue;
        const doc = new DOMParser().parseFromString(await output.file(`ppt/slides/slide${entry.page}.xml`).async('string'), 'application/xml');
        const shape = Array.from(doc.getElementsByTagNameNS(P, 'sp'))
          .find(node => node.getElementsByTagNameNS(P, 'cNvPr')[0]?.getAttribute('name') === name);
        expect(shape).toBeDefined();
        const text = Array.from(shape.getElementsByTagNameNS(A, 't')).map(node => node.textContent).join('');
        expect(text.trim()).not.toBe('');
        if (name === 'sov_r') {
          expect(text).toBe('BB+');
          expect(shape.getElementsByTagNameNS(A, 'rPr')[0].getAttribute('sz')).toBe('2600');
        }
      }
      if (template.id === 'template_3') {
        const slide = await output.file('ppt/slides/slide2.xml').async('string');
        const doc = new DOMParser().parseFromString(slide, 'application/xml');
        const shapes = Array.from(doc.getElementsByTagNameNS(P, 'sp'));
        const assertPanel = (name, expected) => {
          const matches = shapes.filter(node => {
            const properties = node.getElementsByTagNameNS(P, 'cNvPr')[0];
            return properties?.getAttribute('name') === name
              && !['1', 'true'].includes(properties.getAttribute('hidden'));
          }).map(node => Array.from(node.getElementsByTagNameNS(A, 'p')).map(paragraph =>
            Array.from(paragraph.getElementsByTagNameNS(A, 't')).map(run => run.textContent).join('').trim()));
          expect(matches).toContainEqual(expected);
        };
        assertPanel('benchmark_made_rec_paym_value', ['47%']);
        assertPanel('benchmark_made_rec_paym_authored_caption', ['для стран с доходом выше среднего']);
        assertPanel('fixed_internet_world_reference', ['128']);
        assertPanel('fixed_internet_world_caption', ['среднее по миру']);
        assertPanel('price_mob_internet_benchmark', ['2,6']);
        assertPanel('price_mob_internet_world_caption', ['среднее по миру']);
        assertPanel('datacenters_rank_caption', ['место в мире']);
        const tourismSlide = await output.file('ppt/slides/slide3.xml').async('string');
        const tourismDoc = new DOMParser().parseFromString(tourismSlide, 'application/xml');
        const tourismShapes = Array.from(tourismDoc.getElementsByTagNameNS(P, 'sp'));
        for (const [name, expected] of [
          ['tourism_ru_arrivals_title', 'Поездок россиян в страну'],
          ['tourism_ru_arrivals_value', '–'],
          ['tourism_ru_share_title', 'Доля россиян в прибытиях'],
          ['tourism_ru_share_value', '–'],
          ['Rectangle 746', 'Место для вашей аналитики'],
        ]) {
          const panel = tourismShapes.find(node => node.getElementsByTagNameNS(P, 'cNvPr')[0]?.getAttribute('name') === name);
          expect(panel).toBeDefined();
          expect(Array.from(panel.getElementsByTagNameNS(A, 't')).map(run => run.textContent).join('')).toBe(expected);
        }
      }
    }
  } finally {
    global.fetch = previous;
  }
});

test('shows FDI stock percentage points and the source year without multiplying by 100', () => {
  const template = TEMPLATES[1];
  for (const { code } of listing) {
    const input = country(code);
    const value = shown(template, code, 'fdi_stock');
    expect(flat(value.text)).toBe(flat(input.text['p1-fdi_stock']));
    expect(value.box[2]).toBeGreaterThanOrEqual(250);
    expect(value.text.paragraphs[0].runs[0].sz).toBe(entryNamed(template, 'fdi_stock').element.text.paragraphs[0].runs[0].sz);
    const hasStock = Boolean(flat(input.text['p1-fdi_stock']));
    expect(flat(shown(template, code, 'fdi_year').text)).toBe(hasStock ? `Накопленные ПИИ, ${input.data.fdi_stock_year} г.` : '');
    const caption = shown(template, code, 'fdi_year');
    const sourceCaption = entryNamed(template, 'fdi_year').element;
    expect(caption.box).toEqual(sourceCaption.box);
    expect(caption.text.wrap).toBe(true);
    expect(caption.text.paragraphs[0].runs[0].sz).toBe(sourceCaption.text.paragraphs[0].runs[0].sz);
    if (hasStock) expect(input.data.fdi_stock_year).toBeGreaterThan(2000);
  }
  expect(flat(shown(template, 'SGP', 'fdi_stock').text)).toBe('549% ВВП');
  expect(country('SGP').data.fdi_stock).toBe(549.28);
});
