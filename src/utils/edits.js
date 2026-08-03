// Правки текста, сделанные прямо в дашборде.
//
// Хранятся в localStorage по коду страны и имеют ту же форму, что файл
// src/data/countries/КОД.json. Поэтому правка сразу видна и на листе,
// и в выгрузке PPTX, а готовый набор скачивается файлом страны и кладётся
// в проект без переделки.

const STORAGE_KEY = 'sheet-edits';

const readAll = () => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch (error) {
    // битый JSON в хранилище — начинаем с чистого листа
    return {};
  }
};

export const loadEdits = (code) => readAll()[code] || {};

export const saveEdits = (code, edits) => {
  const all = readAll();
  all[code] = edits;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
};

export const clearEdits = (code) => {
  const all = readAll();
  delete all[code];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
};

export const countEdits = (edits) => Object.keys(edits || {}).length;

// Правки + контент страны → файл, готовый лечь в src/data/countries.
export const toCountryFile = (country, edits) => ({
  _comment: 'Контент страны — только отличия от макета листа. '
    + 'Ключ: id объекта в src/data/sheet/layout.json.',
  code: country.code,
  name: country.name,
  text: { ...country.text, ...edits },
  charts: country.charts || {},
  ...(country.data?.gdpGrowth !== undefined ? { data: country.data } : {}),
});

export const downloadJson = (data, fileName) => {
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
