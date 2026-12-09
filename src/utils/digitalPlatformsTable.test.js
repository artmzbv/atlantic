import { applyContent } from './content';
import { prepareTemplateContent } from './templateContent';

const testCountry = { code: 'BRN', name: 'Бруней', data: {} };
const tableId = 'p2-digital_platforms_table';
const sourceId = 'p2-digital_platforms_source';
const textCell = t => ({ text: { paragraphs: [{ runs: [{ t, sz: 9 }] }] } });
const authoredRows = [
  ['Сфера', 'Платформа / оператор', 'Охват и статус'],
  ['Госуслуги и цифровой ID', 'xxxx', 'xxxx'],
  ['Платежи', 'xxxx', 'xxxx'],
  ['Маркетплейсы', 'xxxx', 'xxxx'],
  ['Городские сервисы', 'xxxx', 'xxxx'],
];
const tableElement = {
  id: tableId, name: 'digital_platforms_table', kind: 'table', box: [10, 20, 300, 110],
  table: { cols: [70, 110, 120], rows: authoredRows.map((row, index) => ({
    h: index === 0 ? 18 : 23, cells: row.map(textCell),
  })) },
};
const sourceElement = {
  id: sourceId, name: 'digital_platforms_source', kind: 'text', box: [10, 140, 150, 15],
  text: { paragraphs: [{ runs: [{ t: 'Источник: ' }, { t: 'DPI Project', href: 'https://example.com' }] }] },
};
const target = { templateId: 'template_3', sheets: [{ index: 2, elements: [tableElement, sourceElement] }] };

const renderedRows = (content) => applyContent(tableElement, content).table.rows
  .map(({ cells }) => cells.map(cell => cell.text.paragraphs[0].runs[0].t));

test.each([false, true])('aligns legacy platform rows by sphere, forPowerPoint=%s', (forPowerPoint) => {
  const legacyRows = [
    ['Сфера', 'Платформа / оператор', 'Охват и статус'],
    ['Платежи', 'Оператор платежей', 0],
    ['Городские сервисы', 'Городской портал', 'Доступен'],
    ['Цифровой ID', 'ID оператор', '80%'],
    ['Госуслуги', 'Портал госуслуг', '#N/A'],
    ['Маркетплейсы', 'Маркетплейс', 'н/д'],
    ['Прочее', 'Посторонний оператор', '100%'],
  ];
  const result = prepareTemplateContent(testCountry, { tables: { [tableId]: { cells: legacyRows } } },
    target, { forPowerPoint }).pageOverrides[2];
  expect(renderedRows(result)).toEqual([
    authoredRows[0],
    ['Госуслуги и цифровой ID', 'Портал госуслуг / ID оператор', '80%'],
    ['Платежи', 'Оператор платежей', '0'],
    ['Маркетплейсы', 'Маркетплейс', 'н/д'],
    ['Городские сервисы', 'Городской портал', 'Доступен'],
  ]);
});

test('uses the merged row and falls back to legacy data for a missing cell', () => {
  const input = { ...testCountry, data: { digital_platforms_table: [
    ['Госуслуги и цифровой ID', 'Общая платформа', ''],
    ['Госуслуги', 'Старый портал', '80%'],
    ['Цифровой ID', 'Старый оператор ID', '80%'],
    ['Платежи', 'МЕСТО ДЛЯ АНАЛИТИКИ', '-'],
  ] } };
  const result = prepareTemplateContent(input, {}, target).pageOverrides[2];
  expect(renderedRows(result)).toEqual([
    authoredRows[0],
    ['Госуслуги и цифровой ID', 'Общая платформа', '80%'],
    ['Платежи', 'н/д', 'н/д'],
    ['Маркетплейсы', 'н/д', 'н/д'],
    ['Городские сервисы', 'н/д', 'н/д'],
  ]);
});

test('retains the authored frame and source when country platform data is absent', () => {
  const result = prepareTemplateContent(testCountry, {}, target).pageOverrides[2];
  const applied = applyContent(tableElement, result);
  expect(applied.box).toEqual(tableElement.box);
  expect(applied.table.cols).toEqual(tableElement.table.cols);
  const authoredHeights = tableElement.table.rows.map(row => row.h);
  expect(applied.table.rows.map(row => row.h)).toEqual(authoredHeights);
  expect(result.tables[tableId].rowHeights).toEqual(authoredHeights);
  expect(applied.table.rowHeights).toEqual(authoredHeights);
  expect(renderedRows(result)).toEqual(authoredRows.map((row, index) => index === 0 ? row : [row[0], 'н/д', 'н/д']));
  expect(result.text[sourceId]).toBeUndefined();
  expect(applyContent(sourceElement, result).text).toEqual(sourceElement.text);
});

test.each([false, true])('uses all Sheet1 fields in row order, forPowerPoint=%s', (forPowerPoint) => {
  const values = {
    digital_platforms_table: { byRow: true, cells: [
      ['Госуслуги и цифровой ID', 'Портал', 'Доступен'],
      ['Цифровые платежи', 'Платёжная система', 'Работает'],
      ['Маркетплейсы', 'Сервис', 'С 2024 года'],
      ['Городские сервисы', 'Приложение', 'Длинное описание охвата платформы '.repeat(5).trim()],
    ] },
    digital_platforms_source: [['Источники – portal.example, payment.example']],
  };
  const page = prepareTemplateContent({ ...testCountry, data: values }, {}, target, { forPowerPoint }).pageOverrides[2];
  expect(renderedRows(page)).toEqual([authoredRows[0], ...values.digital_platforms_table.cells]);
  expect(page.tables[tableId].cellScales[4][2]).toBeLessThan(1);
  expect(page.text[sourceId][0].runs?.[0]?.t ?? page.text[sourceId][0][0]).toBe(values.digital_platforms_source[0][0]);

  const blank = prepareTemplateContent({ ...testCountry, data: { digital_platforms_source: [['']] } },
    {}, target, { forPowerPoint }).pageOverrides[2];
  expect(blank.text[sourceId]).toEqual([['']]);
});
