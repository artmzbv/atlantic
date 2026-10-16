// Язык вкладки «Слайд». Модули слайда (slideContent, slideRows,
// exportSlide) раскладывают слайд на уровне модуля, поэтому язык им
// передаётся здесь, а не через React: SheetContext ставит его перед
// отрисовкой слайда и выгрузкой (setSlideLanguage).
//
// Слайд на другом языке — копия slide_1.pptx с переведённым текстом
// (slide_1_eng.pptx, slide_1_fra.pptx; макеты src/data/slide_<язык>) и блоки
// дашборда на том же языке (src/data/sheet_<язык>). Геометрия и id у них те
// же, что у русских, поэтому раскладка рядов не меняется — меняется текст.
// Справочник направлений и названия графиков в меню — из
// src/data/slide_<язык>/catalog.json; ключи выбора остаются русскими
// (choice.json).

import ruSheetLayout from '../data/sheet/layout.json';
import ruSlideLayout from '../data/slide/layout.json';
import uiFrench from '../data/slide_fr/ui.json';

const RUSSIAN = {
  lang: 'ru', sheetLayout: ruSheetLayout, slideLayout: ruSlideLayout, catalog: null,
};
let current = RUSSIAN;

export const slideLanguage = () => current;

// bundle — {layout, translation} дашборда на языке (lang.js), slide —
// {layout, catalog} слайда на нём же (loadSlideLanguage).
const languageOf = (lang, bundle, slide) => (lang !== 'ru' && bundle && slide
  ? {
    lang, sheetLayout: bundle.layout, slideLayout: slide.layout, catalog: slide.catalog,
  }
  : RUSSIAN);

// выгрузка на другом языке (withSlideLanguage): язык экрана, пришедший за
// это время, только запоминается и встаёт после выгрузки
let held = null;

export const setSlideLanguage = (lang, bundle, slide) => {
  const next = languageOf(lang, bundle, slide);
  const base = held ? held.screen : current;
  const value = next.lang !== base.lang || next.slideLayout !== base.slideLayout ? next : base;
  if (held) held.screen = value;
  else current = value;
};

// Слайд на другом языке, чем экран («Скачать страну» — на трёх языках):
// язык ставится на время fn и потом возвращается к языку экрана.
export const withSlideLanguage = async (lang, bundle, slide, fn) => {
  const hold = { screen: current };
  held = hold;
  current = languageOf(lang, bundle, slide);
  try {
    return await fn();
  } finally {
    held = null;
    current = hold.screen;
  }
};

// Пути — явные: сборщик кладёт в отдельный кусок только то, что здесь названо.
const LOADERS = {
  en: () => Promise.all([
    import('../data/slide_en/layout.json'),
    import('../data/slide_en/catalog.json'),
  ]),
  fr: () => Promise.all([
    import('../data/slide_fr/layout.json'),
    import('../data/slide_fr/catalog.json'),
  ]),
};
const loaded = new Map();
export const loadSlideLanguage = (lang) => {
  if (!LOADERS[lang]) return Promise.reject(new Error(`нет языка ${lang}`));
  if (!loaded.has(lang)) {
    const bundle = LOADERS[lang]().then(([layout, catalog]) => ({
      layout: layout.default || layout,
      catalog: catalog.default || catalog,
    }));
    // сбой загрузки не запоминается: следующая попытка загрузит снова
    bundle.catch(() => loaded.delete(lang));
    loaded.set(lang, bundle);
  }
  return loaded.get(lang);
};

// Шаблоны выгрузки слайда на текущем языке.
export const slideTemplates = () => {
  const base = process.env.PUBLIC_URL || '';
  const { lang } = current;
  return lang === 'ru'
    ? { slide: `${base}/slide/slide_1.pptx`, sheet: `${base}/sheet/template.pptx` }
    : { slide: `${base}/slide_${lang}/slide_1.pptx`, sheet: `${base}/sheet_${lang}/template.pptx` };
};

// Надписи из справочников на текущем языке. Ключи — русские названия:
// направление, суб-направление ({title, details}), раздел меню графиков,
// ключ графика.
export const directionLabel = (title) => (current.catalog?.directions || {})[title] || title;

export const itemLabel = (item) => {
  const local = (current.catalog?.items || {})[item.title];
  return local ? { ...item, ...local } : item;
};

export const sectionLabel = (title) => (current.catalog?.sections || {})[title] || title;

export const chartLabel = (key, title) => (current.catalog?.charts || {})[key] || title;

// Надпись интерфейса слайда на текущем языке. Французская — из словаря
// src/data/slide_fr/ui.json по английской; строку с подстановкой (числа)
// французской передают третьим аргументом.
export const slideText = (ru, en, fr) => {
  if (current.lang === 'en') return en;
  if (current.lang === 'fr') return fr ?? uiFrench[en] ?? en;
  return ru;
};

// Суффикс файла выгрузки: «_EN», «_FR»; у русского — нет.
export const langSuffix = () => (current.lang === 'ru' ? '' : `_${current.lang.toUpperCase()}`);
