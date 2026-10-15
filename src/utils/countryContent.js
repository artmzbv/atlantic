// Контент страны таким, каким его рисует экран: данные страны (на языке
// листа — их перевод из countries_<язык>), расчётные привязки, правки из
// браузера, карта и шаблонные абзацы на языке. Один и тот же для экрана
// (SheetContext) и для выгрузки всех стран сразу (exportAll.js).

import bindings from '../data/bindings';
import ruLayout from '../data/sheet/layout.json';
import { buildContent } from './content';
import { localizeContent, localizeMaps } from './lang';

// правки — последний слой: их видит и лист, и выгрузка PPTX
export const baseContent = (country, edits = {}) => {
  const base = buildContent(country, bindings);
  return {
    text: { ...base.text, ...edits },
    charts: base.charts,
    images: base.images,
    boxes: base.boxes,
    hidden: base.hidden,
    tables: base.tables,
  };
};

// данные страны на языке — перевод (loadCountryLanguage), если он есть
export const translatedCountry = (country, data) => (data
  ? {
    ...country, text: data.text, charts: data.charts, tables: data.tables,
  }
  : country);

// Контент на языке листа. bundle — макет и словарь языка (loadLanguage),
// translated — перевод данных страны или null, countries — все страны
// (по ним видно, какие места абзацев — подписи), explicit — для слайда
// (lang.js, localizeContent).
export const screenContent = ({
  country, edits, lang, bundle, translated, countries, explicit = false,
}) => {
  if (lang === 'ru' || !bundle) return baseContent(country, edits);
  const local = localizeMaps(
    baseContent(translatedCountry(country, translated), edits), lang, country.code
  );
  return localizeContent(local, country, ruLayout, bundle, countries, { explicit });
};
