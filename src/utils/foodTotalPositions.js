import { barSize, webPlot } from './sheetChart';

const validBox = (box) => Array.isArray(box) && box.length === 4
  && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0;
const indexIn = (index, count) => Number.isInteger(index) && index >= 0 && index < count;
const slotRole = (slot) => {
  const name = String(slot.name || slot.id || '').replace(/^p\d+-/, '').replace(/#\d+$/, '');
  if (/^food_(?:world|africa)_total$/.test(name)) return 'world';
  if (/^food_(?:country_total|world_country)$/.test(name)) return 'country';
  return null;
};

// Рамки итогов меняют только x; возвращённая область построения общая для UI и PPTX.
export const foodTotalPositions = (sourceChart, preparedChart, chartBox, slots = []) => {
  const empty = { boxes: {}, centers: {}, categoryCenters: [], plot: null };
  if (!sourceChart || !preparedChart || !validBox(chartBox)
    || !Array.isArray(preparedChart.categories) || !preparedChart.categories.length) return empty;
  const plot = preparedChart.plot || sourceChart.plot;
  if (!plot || ![plot.x, plot.y, plot.w, plot.h].every(Number.isFinite) || plot.w <= 0 || plot.h <= 0) return empty;
  const chart = {
    ...sourceChart, ...preparedChart, plot: { ...plot },
    axis: { ...sourceChart.axis, ...preparedChart.axis,
      ...(preparedChart.valAuto ? { valMax: undefined } : {}),
      ...(preparedChart.valDispUnit !== undefined ? { valDispUnit: preparedChart.valDispUnit } : {}),
    },
    series: preparedChart.series || [],
  };
  if (chart.barDir === 'bar') return empty;
  const resolved = webPlot(chart, chartBox);
  const count = chart.categories.length;
  const categoryCenters = chart.categories.map((_, index) => chartBox[0]
    + chartBox[2] * (resolved.x + resolved.w * (index + .5) / count));
  const benchmark = chart.categories.findIndex(name => /^(?:мир|world|африка|africa)$/iu.test(String(name).trim()));
  const worldIndex = indexIn(chart.benchmarkCategoryIndex, count) ? chart.benchmarkCategoryIndex : benchmark;
  const countryIndex = indexIn(chart.countryCategoryIndex, count) ? chart.countryCategoryIndex
    : worldIndex >= 0 && count === 2 ? 1 - worldIndex : -1;
  const indices = { world: worldIndex, country: countryIndex };
  const centers = Object.fromEntries(Object.entries(indices).filter(([, index]) => indexIn(index, count))
    .map(([role, index]) => [role, categoryCenters[index]]));
  const boxes = {};
  for (const slot of slots) {
    const role = slotRole(slot);
    if (!role || !slot.id || !validBox(slot.box) || !Number.isFinite(centers[role])) continue;
    boxes[slot.id] = [centers[role] - slot.box[2] / 2, slot.box[1], slot.box[2], slot.box[3]];
  }
  return { boxes, centers, categoryCenters, plot: resolved };
};

// PowerPoint округляет внутреннюю область диаграммы отдельно от рамок текста.
export const nativeFoodTotalBox = (name, box, registeredTemplate) => (
  registeredTemplate && validBox(box) && slotRole({ name })
    ? [box[0] + .8, box[1], box[2], box[3]] : box
);

// Recharts округляет правое поле и отступ явно заданной ширины столбца.
export const foodTotalWebBox = (slot, element, gapWidth) => {
  const role = slotRole(slot);
  const chart = element?.chart;
  const count = chart?.categories?.length || 0;
  if (!role || !validBox(slot.box) || !validBox(element?.box) || !chart?.plot || !count) return slot.box;
  const world = chart.categories.findIndex(name => /^(?:мир|world|африка|africa)$/iu.test(String(name).trim()));
  const index = role === 'world' ? world : count === 2 && world >= 0 ? 1 - world : -1;
  if (index < 0) return slot.box;
  const width = element.box[2];
  const left = Math.round(chart.plot.x * width);
  const right = Math.max(Math.round((1 - chart.plot.x - chart.plot.w) * width), 6);
  const band = (width - left - right) / count;
  const size = barSize(chart.plot.w * width, count, gapWidth ?? chart.gapWidth);
  const center = element.box[0] + left + band * index + Math.floor((band - size) / 2) + size / 2;
  return [center - slot.box[2] / 2, slot.box[1], slot.box[2], slot.box[3]];
};
