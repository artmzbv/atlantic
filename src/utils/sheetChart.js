// Подготовка данных диаграмм листа: из выгрузки PowerPoint в вид,
// который понимают recharts и собственный treemap.

import { SERIES_COLORS } from './constants/palette';

// Ключ серии в строке данных — индекс, чтобы одинаковые названия не схлопывались.
export const seriesKey = (index) => `s${index}`;

export const toRows = (chart) =>
  (chart.categories || []).map((category, index) => {
    const row = { label: category };
    chart.series.forEach((series, seriesIndex) => {
      row[seriesKey(seriesIndex)] = series.values[index];
    });
    return row;
  });

// Круговые: цвет задаётся точке, а не ряду.
export const toSlices = (chart) => {
  const series = chart.series[0];
  if (!series) return [];
  return (chart.categories || []).map((category, index) => ({
    name: category,
    value: series.values[index],
    color: series.points?.[index] || series.color || SERIES_COLORS[index % SERIES_COLORS.length],
  }));
};

export const seriesColor = (series, index) =>
  series.color || SERIES_COLORS[index % SERIES_COLORS.length];

// Формат подписей из numFmt PowerPoint: поддерживаем проценты и разряды.
export const makeFormatter = (formatCode) => {
  if (!formatCode) return (value) => formatNumber(value);
  // Разряды разделяются, только если так задано в формате: «#,##0» и
  // «#\ ##0» — с разделителем, «0» — без. У торговли формат «0», и лишний
  // пробел («1 187» вместо «1187») расходился бы с шаблоном.
  const grouped = /,|\\ /.test(formatCode);
  if (formatCode.includes('%')) {
    const decimals = (formatCode.split('.')[1] || '').replace(/[^0]/g, '').length;
    return (value) => `${formatNumber(value * 100, decimals, grouped)}%`;
  }
  const decimals = (formatCode.split('.')[1] || '').replace(/[^0]/g, '').length;
  return (value) => formatNumber(value, decimals, grouped);
};

const formatNumber = (value, decimals = 0, grouped = true) => {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  return new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: grouped,
  }).format(value);
};

// Текст подписи точки: собирается из тех же флагов, что стоят в PowerPoint
// (категория, значение, процент, имя ряда). Явно заданный текст важнее всего.
export const labelText = ({ labels, category, value, percent, seriesName, index }) => {
  const manual = labels?.points?.[index];
  if (manual?.delete) return null;
  // всегда массив строк: подпись может быть многострочной
  if (manual?.text) return manual.text.split('\n');

  const format = makeFormatter(labels?.numFmt);
  const parts = [];
  if (labels?.showSer && seriesName) parts.push(seriesName);
  if (labels?.showCat && category) parts.push(category);
  if (labels?.showVal && value !== null && value !== undefined) parts.push(format(value));
  if (labels?.showPercent && percent !== undefined) parts.push(`${Math.round(percent * 100)}%`);
  return parts.length ? parts : null;
};

// Ручной сдвиг подписи мышью в PowerPoint — доли от размеров области диаграммы.
export const labelOffset = (labels, index, width, height) => {
  const manual = labels?.points?.[index];
  return {
    dx: (manual?.dx || 0) * width,
    dy: (manual?.dy || 0) * height,
  };
};

export const hasLabels = (labels) =>
  Boolean(labels && (labels.showVal || labels.showCat || labels.showPercent || labels.showSer));

// Шкала значений «как в PowerPoint»: шаг из ряда 1/2/2.5/5×10ⁿ,
// максимум округляется вверх до шага. Без этого recharts даёт свои деления
// (2 800 с шагом 700 там, где в оригинале 3 000 с шагом 500).
export const niceScale = (values, axis = {}) => {
  const numbers = values.filter((value) => typeof value === 'number' && !Number.isNaN(value));
  if (!numbers.length) return null;

  const dataMax = Math.max(...numbers, 0);
  const dataMin = Math.min(...numbers, 0);
  if (dataMax === 0 && dataMin === 0) return null;

  const step = axis.valUnit || pickStep(dataMax - dataMin);

  // Границы шкалы берутся из шаблона, но данные страны могут в них не влезть:
  // ось «Темпы роста ВВП» зафиксирована на 5%, а у Кении факт 2021 года — 7,6%.
  // В таком случае шкалу раздвигаем, иначе линия уходит за пределы графика.
  const pinnedMax = axis.valMax !== undefined && axis.valMax >= dataMax ? axis.valMax : null;
  const pinnedMin = axis.valMin !== undefined && axis.valMin <= dataMin ? axis.valMin : null;

  const max = pinnedMax !== null ? pinnedMax : Math.ceil(dataMax / step) * step;
  const min = pinnedMin !== null ? pinnedMin : Math.floor(dataMin / step) * step;

  const ticks = [];
  for (let value = min; value <= max + step / 1000; value += step) {
    ticks.push(Number(value.toFixed(10)));
  }
  return { min, max, ticks };
};

const pickStep = (range) => {
  if (!range) return 1;
  // PowerPoint дробит шкалу мельче, чем recharts: обычно 5-8 интервалов
  const rough = range / 8;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const normalized = rough / magnitude;
  const nice = [1, 2, 2.5, 5, 10].find((candidate) => normalized <= candidate) || 10;
  return nice * magnitude;
};

// Ширина столбца по правилам PowerPoint: gapWidth — это зазор в процентах
// ОТ ШИРИНЫ СТОЛБЦА, а не от полосы категории. Считаем в пикселях сами:
// recharts иначе делит полосу между рядами и столбцы выходят уже оригинала.
export const barSize = (plotSize, categoryCount, gapWidth) => {
  if (!plotSize || !categoryCount) return undefined;
  const gap = gapWidth === null || gapWidth === undefined ? 150 : gapWidth;
  return Math.max((plotSize / categoryCount) / (1 + gap / 100), 1);
};

// --------------------------------------------------------------- treemap

// Squarified treemap: тот же принцип раскладки, что в PowerPoint —
// прямоугольники стремятся к квадратам. Перед раскладкой значения
// сортируются по убыванию: это не даёт мелким отраслям превращаться в
// длинные нечитаемые полосы.
const squarify = (items, x, y, w, h) => {
  const out = [];
  const queue = items
    .filter((item) => Number.isFinite(item.value) && item.value > 0)
    .map((item, index) => ({ ...item, order: item.order ?? index }))
    .sort((a, b) => b.value - a.value || a.order - b.order);
  const total = queue.reduce((sum, item) => sum + item.value, 0);
  if (!total || w <= 0 || h <= 0) return out;

  let area = w * h;
  let scale = area / total;
  let box = { x, y, w, h };

  // Направление нарезки выбирается один раз по всей области и дальше не
  // меняется. PowerPoint делает так же: широкую область он режет столбцами
  // до конца. Если переключаться по каждому остатку (как в исходном
  // squarified), крупная ячейка ложится полосой сверху, и раскладка на листе
  // перестаёт совпадать с выгрузкой.
  const horizontal = w >= h;
  const side = horizontal ? h : w;

  // Насколько вытянут худший прямоугольник ряда — критерий из статьи о squarified.
  const worst = (row, side, rowScale) => {
    const sum = row.reduce((acc, item) => acc + item.value * rowScale, 0);
    const max = Math.max(...row.map((item) => item.value * rowScale));
    const min = Math.min(...row.map((item) => item.value * rowScale));
    return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
  };

  while (queue.length) {
    const row = [queue.shift()];
    const rowScale = scale;

    while (
      queue.length
      && worst(row, side, rowScale) >= worst([...row, queue[0]], side, rowScale)
    ) {
      row.push(queue.shift());
    }

    const rowSum = row.reduce((sum, item) => sum + item.value * rowScale, 0);
    const thickness = rowSum / side;
    let offset = horizontal ? box.y : box.x;
    const placedBox = box;

    row.forEach((item) => {
      const length = (item.value * rowScale) / thickness;
      out.push({
        ...item,
        rect: horizontal
          ? { x: placedBox.x, y: offset, w: thickness, h: length }
          : { x: offset, y: placedBox.y, w: length, h: thickness },
      });
      offset += length;
    });

    if (horizontal) {
      box = { x: box.x + thickness, y: box.y, w: box.w - thickness, h: box.h };
    } else {
      box = { x: box.x, y: box.y + thickness, w: box.w, h: box.h - thickness };
    }
    area = box.w * box.h;
    const rest = queue.reduce((sum, item) => sum + item.value, 0);
    scale = rest ? area / rest : scale;
  }

  return out;
};

const insetRect = (rect, inset) => ({
  x: rect.x + inset,
  y: rect.y + inset,
  w: Math.max(rect.w - inset * 2, 0),
  h: Math.max(rect.h - inset * 2, 0),
});

export const TREEMAP_MIN_FONT_SIZE = 5.4;
export const TREEMAP_MAX_FONT_SIZE = 11;

// Эти функции используются и SVG в дашборде, и PowerPoint-экспортом.
// Любое изменение размеров или переносов должно одинаково менять оба рендера.
export const treemapFontSize = (cellWidth, cellHeight) => {
  const areaSize = Math.sqrt(Math.max(cellWidth * cellHeight, 0)) / 10;
  const widthSize = cellWidth / 9;
  const heightSize = cellHeight / 5;
  return Math.max(
    TREEMAP_MIN_FONT_SIZE,
    Math.min(TREEMAP_MAX_FONT_SIZE, areaSize, widthSize, heightSize)
  );
};

export const wrapTreemapLabel = (name, cellWidth, cellHeight, fontSize) => {
  const maxChars = Math.max(Math.floor((cellWidth - 8) / (fontSize * 0.54)), 4);
  const maxLines = Math.max(
    Math.min(Math.floor((cellHeight - 15) / (fontSize * 1.12)), 3),
    0
  );
  if (!maxLines) return [];

  const words = String(name).split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';

  words.forEach((word) => {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
      return;
    }
    if (current) lines.push(current);
    current = word.length <= maxChars ? word : `${word.slice(0, Math.max(maxChars - 1, 1))}…`;
  });
  if (current) lines.push(current);

  if (lines.length > maxLines) {
    const visible = lines.slice(0, maxLines);
    const last = visible.length - 1;
    visible[last] = `${visible[last].slice(0, Math.max(maxChars - 1, 1))}…`;
    return visible;
  }
  return lines;
};

export const treemapGroupFontSize = (group) => Math.max(
  TREEMAP_MIN_FONT_SIZE,
  Math.min(9.3, group.headerHeight * 0.62, group.rect.w / 18)
);

export const treemapCellPresentation = (cell) => {
  const cellWidth = Math.max(cell.rect.w, 0);
  const cellHeight = Math.max(cell.rect.h, 0);
  const percent = `${Math.round(cell.value * 100)}%`;
  const fontSize = treemapFontSize(cellWidth, cellHeight);
  const caption = `${cell.name}, ${percent}`;
  const labelLines = wrapTreemapLabel(caption, cellWidth, cellHeight, fontSize);
  const canShowPercent = cellWidth >= 25 && cellHeight >= 16;
  return {
    cellWidth,
    cellHeight,
    percent,
    fontSize,
    lines: labelLines.length ? labelLines : (canShowPercent ? [percent] : []),
  };
};

// Смешанная иерархия: самостоятельные отрасли лежат в корне, а сервисные
// отрасли сгруппированы внутри единственного родительского узла «Услуги».
// Возвращаем отдельно рамки групп и листья — компонент рисует для родителя
// белую строку-заголовок, как в исходном PowerPoint.
export const layoutTreemap = (nodes, width, height, parentLabel = 'banner') => {
  const roots = [];
  const groupsByName = new Map();

  (nodes || []).forEach((node, order) => {
    const path = (node.path || []).filter(Boolean);
    const value = Number(node.value);
    if (!path.length || !Number.isFinite(value)) return;

    const leaf = {
      name: path[path.length - 1],
      value,
      color: node.color,
      order,
    };

    if (path.length === 1) {
      roots.push({ ...leaf, type: 'leaf' });
      return;
    }

    const groupName = path[0];
    if (!groupsByName.has(groupName)) {
      const group = {
        name: groupName,
        type: 'group',
        value: 0,
        children: [],
        order,
      };
      groupsByName.set(groupName, group);
      roots.push(group);
    }
    const group = groupsByName.get(groupName);
    group.value += value;
    group.children.push(leaf);
  });

  const placedRoots = squarify(roots, 0, 0, width, height);
  const groups = [];
  const cells = [];

  placedRoots.forEach((root) => {
    if (root.type === 'leaf') {
      cells.push({ ...root, group: null });
      return;
    }

    const outer = insetRect(root.rect, 0.75);
    // Полоса с названием группы. У диаграммы долга шаблон просит
    // parentLabelLayout="overlapping": там группу подписывает отдельная
    // надпись «Двусторонние», и полоса её бы дублировала. В остальных
    // случаях полоса нужна — иначе у страны без старых подписей Мадагаскара
    // группы останутся безымянными. Выгрузка следует тому же правилу.
    const headerHeight = parentLabel !== 'overlapping' && outer.h >= 34 && outer.w >= 62
      ? Math.min(15, Math.max(11, outer.h * 0.14))
      : 0;
    groups.push({
      name: root.name,
      rect: outer,
      headerHeight,
      value: root.value,
    });

    const content = {
      x: outer.x,
      y: outer.y + headerHeight,
      w: outer.w,
      h: Math.max(outer.h - headerHeight, 0),
    };
    squarify(root.children, content.x, content.y, content.w, content.h)
      .forEach((leaf) => cells.push({ ...leaf, group: root.name }));
  });

  return { groups, cells };
};
