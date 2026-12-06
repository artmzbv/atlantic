import list from './list.json';

// Список стран – из справочника data.xlsx (scripts/import_countries.py).
// Названия для МВФ, Всемирного банка и интерфейса остаются в справочнике.
//
// Контент подхватывается автоматически: любой КОД.json в этой папке
// становится контентом страны, дописывать его в код не нужно.
// Файлы создают scripts/extract_content.py и scripts/import_gdp.py.
const files = require.context('./', false, /^\.\/[A-Z]{3}\.json$/);

const CONTENT = files.keys().reduce((acc, key) => {
  const code = key.replace(/^\.\/|\.json$/g, '');
  acc[code] = files(key);
  return acc;
}, {});

const isFilled = (content) =>
  ['text', 'charts', 'images', 'tables'].some((field) => Object.keys(content?.[field] || {}).length)
  || Object.entries(content?.data || {}).some(([key, value]) => !/^(?:sourceProfile|sourceSheet|rankTotal)$/.test(key)
    && value !== null && value !== undefined && value !== '');

export const COUNTRIES = list.map((country) => {
  const content = CONTENT[country.code];
  return {
    ...country,
    text: content?.text || {},
    charts: content?.charts || {},
    images: content?.images || {},
    // переопределения разметки из данных страны: рамки блоков и блоки,
    // снятые с листа (см. content.js)
    boxes: content?.boxes || {},
    hidden: content?.hidden || [],
    // значения строк таблиц карточек проектов (колонка названий строк
    // остаётся шаблонной разметкой)
    tables: content?.tables || {},
    // Вариант листа 3 (число карточек в раскладке) – выбран импортом.
    sheet3: content?.sheet3 || 2,
    data: { ...country, ...(content?.data || {}) },
    // лист без контента показывается каркасом, и об этом честно сообщается
    hasContent: isFilled(content),
  };
});

export const getCountry = (code) =>
  COUNTRIES.find((country) => country.code === code) || COUNTRIES[0];
