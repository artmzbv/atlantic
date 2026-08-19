// Расчётные поля: значения, которые считаются из данных страны, а не пишутся руками.
//
// Ключ — id объекта в src/data/sheet/layout.json, значение — то же, что в
// ручных переопределениях (абзацы или данные диаграммы). Всё, что задано
// вручную в файле страны, перекрывает посчитанное здесь.
//
// Пока датасеты не подключены, карта пустая — лист живёт на ручном контенте.
// Пример, как это выглядит, когда данные появятся:
//
//   'p1-6': [[`${country.name}: ${country.tagline}`]],
//   'p1-40': { series: [{ values: gdpGrowth(data) }] },

import { formatNumber } from '../utils/format';
import {
  DIGITAL_MAP_ID,
  HEADER_MAP_ID,
  INFRA_MAP_ID,
  TEMPLATE_COUNTRY,
  TITLE_ID,
} from '../utils/constants/constants';

const bindings = (data) => {
  if (!data || !Object.keys(data).length) return { text: {}, charts: {}, images: {} };

  const text = {};
  const charts = {};
  const images = {};

  // Название страны в заголовке листа появляется сразу, без заполнения контента:
  // «ЧАД: ». Второй прогон — место под формулировку, её пишет аналитик.
  // У страны шаблона заголовок уже свой, поэтому её не трогаем.
  if (data.name && data.code !== TEMPLATE_COUNTRY) {
    text[TITLE_ID] = [[`${data.name.toLocaleUpperCase('ru-RU')}: `, '']];
  }

  // Пример живой привязки: KPI роста ВВП в шапке листа.
  if (data.gdpGrowth !== undefined) {
    text['p1-8'] = [[`${formatNumber(data.gdpGrowth)}%`, ' рост ВВП']];
  }

  if (data.code) {
    const publicUrl = process.env.PUBLIC_URL || '';
    images[HEADER_MAP_ID] = {
      url: `${publicUrl}/africa_map/${data.code}.png`,
    };
    // карта инфраструктуры уже кадрирована под рамку блока, поэтому обрезку
    // шаблона снимаем: она была подогнана под картинку Мадагаскара
    images[INFRA_MAP_ID] = {
      url: `${publicUrl}/africa_infra/${data.code}.png`,
      crop: null,
    };
    // карта цифрового блока снята по своей стране и уже в пропорциях рамки,
    // поэтому ложится в слот как есть
    images[DIGITAL_MAP_ID] = {
      url: `${publicUrl}/africa_digit/${data.code}.png`,
    };
  }

  return { text, charts, images };
};

export default bindings;
