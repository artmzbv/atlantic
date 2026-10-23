// Контент страны таким, каким его рисует экран: данные страны (на языке
// листа — их перевод из countries_<язык>), расчётные привязки, правки из
// браузера, карта и шаблонные абзацы на языке. Один и тот же для экрана
// (SheetContext) и для выгрузки всех стран сразу (exportAll.js).

import bindings from '../data/bindings';
import ruLayout from '../data/sheet/layout.json';
import { TREEMAP_ID } from './constants/constants';
import { buildContent } from './content';
import { localizeContent, localizeMaps } from './lang';
import { DASH_TREEMAP_LABELS, layoutTreemap } from './sheetChart';

// «Структура экономики» на дашборде (как на слайде, strEconLabel в
// slideContent.js): подпись «Услуги» (TextBox 3391) стоит над группой
// услуг мозаики страны, по её левому краю — как в образце шаблона; группы
// нет — подпись снимается. Рамка общая у листа и выгрузки.
const SERVICES_LABEL_ID = 'p1-TextBox 3391';
const servicesLabel = (content) => {
  const nodes = content.charts?.[TREEMAP_ID]?.nodes;
  const elements = ruLayout.sheets[0].elements;
  const frame = elements.find((element) => element.id === TREEMAP_ID);
  const label = elements.find((element) => element.id === SERVICES_LABEL_ID);
  if (!nodes || !frame || !frame.chart || !label) return content;
  const { inset } = DASH_TREEMAP_LABELS;
  const services = (list, box) => layoutTreemap(list, box[2] - inset * 2, box[3] - inset * 2, 'none')
    .groups[0] || null;
  const box = content.boxes?.[TREEMAP_ID] || frame.box;
  const own = services(nodes, box);
  const sample = services(frame.chart.nodes, frame.box);
  if (!own || !sample) return { ...content, hidden: [...(content.hidden || []), SERVICES_LABEL_ID] };
  const dx = label.box[0] - (frame.box[0] + inset + sample.rect.x);
  return {
    ...content,
    boxes: {
      ...content.boxes,
      [SERVICES_LABEL_ID]: [box[0] + inset + own.rect.x + dx, label.box[1] + (box[1] - frame.box[1]),
        label.box[2], label.box[3]],
    },
  };
};

// правки — последний слой: их видит и лист, и выгрузка PPTX
export const baseContent = (country, edits = {}) => {
  const base = buildContent(country, bindings);
  return servicesLabel({
    text: { ...base.text, ...edits },
    charts: base.charts,
    images: base.images,
    boxes: base.boxes,
    hidden: base.hidden,
    tables: base.tables,
  });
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
