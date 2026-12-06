// Подготовка данных диаграмм листа: из выгрузки PowerPoint в вид,
// который понимают recharts и собственный treemap.

import { SERIES_COLORS } from './constants/palette';
import { arialTextWidth } from './templateTextFit';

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

export const RESOURCE_BAR_LABEL_FORMAT = '[<0.02]0.0%;0%';
export const RUSSIA_TRADE_SMALL_LABEL_FORMAT = '[>=0.05]#,##0.0;[>0]"<0,1";0';

// Формат подписей из numFmt PowerPoint: поддерживаем проценты и разряды.
export const makeFormatter = (formatCode) => {
  if (!formatCode) return (value) => formatNumber(value);
  if (formatCode === RESOURCE_BAR_LABEL_FORMAT) {
    const tenths = makeFormatter('0.0%');
    const integers = makeFormatter('0%');
    return (share) => share < .02 ? tenths(share) : integers(share);
  }
  if (formatCode === RUSSIA_TRADE_SMALL_LABEL_FORMAT) {
    return (value) => value > 0 && value < .05 ? '<0,1' : formatNumber(value, value >= .05 ? 1 : 0);
  }
  // «General» у PowerPoint — число как есть: выплаты Японии Джибути 3,5 так
  // и подписаны «3,5», а не округлены до «4»
  if (/^general$/i.test(formatCode)) {
    return (value) => (value === null || value === undefined || Number.isNaN(value) ? ''
      : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2, useGrouping: false })
        .format(value));
  }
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

// Числа подписей оформляются по правилам русского языка.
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

  // формат может стоять у самой точки: в торговле с Россией крупные
  // позиции пишутся целыми, а мелкие – с точностью до десятых
  const format = makeFormatter(manual?.numFmt || labels?.numFmt);
  const parts = [];
  if (labels?.showSer && seriesName) parts.push(seriesName);
  if (labels?.showCat && category) parts.push(category);
  if ((manual?.showVal ?? labels?.showVal) && value !== null && value !== undefined) parts.push(format(value));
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
  Boolean(labels && (labels.showVal || labels.showCat || labels.showPercent || labels.showSer
    || Object.values(labels.points || {}).some(point => point?.showVal && !point.delete)));

// Кегль легенды под шаблонный бокс. PowerPoint кладёт пункты подряд и
// переносит строку по факту, поэтому раскладка считается так же: пункт
// занимает свою ширину, а не колонку по самому длинному названию — иначе
// шесть коротких партнёров зря разъезжались на две строки.
export const GLYPH_WIDTH = 0.53; // средняя ширина знака Arial в долях кегля
const LEGEND_LINE_HEIGHT = 1.5; // строка легенды в PowerPoint выше кегля
const LEGEND_MIN_SIZE = 4; // мельче легенда нечитаема даже на A3

// Высота строки вертикальной легенды-колонки: строки переносов внутри
// пункта у PowerPoint плотнее, чем зазор между пунктами, поэтому
// множитель меньше общего LEGEND_LINE_HEIGHT. Калибровка по шаблону:
// шесть пунктов калорийности Мадагаскара стоят шаблонным кеглем 9,33
// в боксе 74 px — модель обязана их не ужимать.
const LEGEND_VERTICAL_LINE = 1.28;

// Сколько строк займёт пункт вертикальной легенды: жадный перенос
// по словам, как его делает PowerPoint; первая строка короче на маркер.
const legendItemLines = (name, columnWidth, size) => {
  const words = String(name).split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  let lines = 1;
  let room = columnWidth - LEGEND_MARKER * size;
  let empty = true; // строка пока пуста — пробел перед словом не нужен
  words.forEach((word) => {
    const width = word.length * GLYPH_WIDTH * size;
    const needed = width + (empty ? 0 : GLYPH_WIDTH * size);
    if (needed <= room) {
      room -= needed;
      empty = false;
      return;
    }
    lines += 1;
    room = columnWidth - width;
    empty = false;
  });
  return lines;
};

// widths — ширины пунктов при кегле fontSize (с зазором между ними).
// PowerPoint сначала пробует уложить легенду одной строкой подряд, а если
// не выходит — раскладывает колонками по самому длинному названию и лишние
// строки просто обрезает по высоте бокса. Кегль подбирается под ту же
// раскладку: иначе в выгрузке пропадали последний партнёр и источник.
// Запас 2% по ширине — на округление ширин браузером, 5% по высоте —
// PowerPoint режет строку, которая упирается в край.
// strictWidth — требовать, чтобы пункт вставал в строку целиком. Так стоит
// легенда круговых: она вертикальная, и перенос длинного имени сдвигает
// нижние пункты за край бокса, где PowerPoint их обрезает.
// names — тексты пунктов; с ними вертикальная колонка (columns=1)
// считает переносы длинных имён по словам («Прочие растительные масла»
// у Гамбии занимал три строки, и нижние пункты калорийности резались).
export const legendLayout = (widths, box, fontSize, strictWidth = false, names = null) => {
  if (!widths.length || !box?.w || !box?.h) return { fontSize, columns: 1, inline: false };

  const total = widths.reduce((sum, width) => sum + width, 0);
  const longest = Math.max(...widths);
  for (let size = fontSize; size >= LEGEND_MIN_SIZE; size -= 0.05) {
    const scale = size / fontSize;
    const inline = total * scale <= box.w * 0.98;
    const columns = inline
      ? widths.length
      : Math.max(1, Math.floor((box.w * 0.98) / (longest * scale)));
    if (!inline && columns === 1 && names && !strictWidth) {
      const lines = names.reduce(
        (sum, name) => sum + legendItemLines(name, box.w * 0.98, size), 0
      );
      if (lines * LEGEND_VERTICAL_LINE * size <= box.h * 0.98) {
        return { fontSize: Number(size.toFixed(2)), columns: 1, inline: false };
      }
      continue; // eslint-disable-line no-continue
    }
    const rows = Math.ceil(widths.length / columns);
    const tooWide = strictWidth && !inline
      && longest * scale > (box.w * 0.98) / columns;
    if (!tooWide && rows * LEGEND_LINE_HEIGHT * size <= box.h * 0.95) {
      // inline — пункты идут подряд по своей ширине; иначе колонки одинаковой
      // ширины, и тогда ширина колонки посчитана по самому длинному названию
      return { fontSize: Number(size.toFixed(2)), columns, inline };
    }
  }
  return { fontSize: LEGEND_MIN_SIZE, columns: 1, inline: false };
};

// Маркер с отступами занимает у PowerPoint около 2,2 кегля.
export const LEGEND_MARKER = 2.2;

// Бокс легенды под имена пунктов. В шаблоне он подогнан под названия
// Мадагаскара, а у других стран они длиннее: PowerPoint не расширяет бокс,
// а переносит название на вторую строку и режет то, что не влезло по высоте
// (у Мадагаскара так пропадали «Другие страны»). Поэтому бокс расширяется
// вправо до края рамки — ровно настолько, чтобы пункт вставал в одну строку.
// Легенда круговой на слайде — так, как её раскладывает PowerPoint в
// шаблоне: по три пункта в колонке, колонок сколько нужно, рамка шаблона.
// Если колонки в рамку не влезают, кегль уменьшается (не ниже 4 pt):
// иначе PowerPoint оставляет одну колонку и выкидывает пункты, не влезшие
// по высоте (у Кении — «Танзанию» и «Прочие»). Колонка — самое длинное
// имя плюс значок и поле, 2,3 кегля (замерено по рендеру PowerPoint:
// «Великобритания» встаёт в две колонки при 4,5 pt и не встаёт при 5 pt).
export const SLIDE_LEGEND_ROWS = 3;
const SLIDE_LEGEND_MIN = 5.33;   // 4 pt
// Легенда круговой на слайде колонками по три — только когда в одну
// колонку пункты не помещаются по высоте рамки (туризм). Высокую рамку
// (импорт продовольствия Экв. Гвинеи) PowerPoint заполняет одной
// колонкой, длинные названия переносит.
export const slidePieNeedsGrid = (count, boxHeight, fontSize) =>
  count * (fontSize || 8) * 1.2 > boxHeight;

// Сетка легенды круговой на слайде так, как её кладёт PowerPoint (legendPlan,
// slideFit.js): колонок столько, сколько влезает пунктов шириной 1,049
// текста + 4,6 px, пункт — по центру своей колонки, маркер в 3,5 px от его
// края. Рамка сужается до ширины, при которой колонок ровно columns: в
// широкой рамке PowerPoint ставил короткие названия (туризм у Эфиопии) в
// три колонки по два, а веб — в две по три (решение автора, 2026-10-21:
// как в вебе). indent — отступ маркера от края колонки.
export const slidePieGridBox = (names, boxWidth, fontSize, columns) => {
  const longest = Math.max(0, ...names.map((name) => textWidth(String(name), fontSize)));
  const entry = 1.049 * longest + 4.6;
  const width = Math.min(boxWidth, (columns + 1) * entry - 1);
  if (width < columns * entry) return { width: boxWidth, indent: 0 };
  return { width, indent: Number((Math.max(0, (width / columns - entry) / 2) + 3.5).toFixed(2)) };
};

export const slidePieLegend = (names, boxWidth, fontSize) => {
  const columns = Math.max(1, Math.ceil(names.length / SLIDE_LEGEND_ROWS));
  const longest = Math.max(1, ...names.map((name) => String(name).length));
  const fits = (size) => columns * (GLYPH_WIDTH * longest * size + 2.3 * size) <= boxWidth;
  let size = fontSize;
  while (size > SLIDE_LEGEND_MIN && !fits(size)) size -= 0.05;
  return { columns, fontSize: Number(Math.max(size, SLIDE_LEGEND_MIN).toFixed(2)) };
};

export const fitLegendBox = (names, box, fontSize, chartWidth) => {
  if (!box || !names?.length || !chartWidth) return box;
  const longest = Math.max(
    ...names.map((name) => (LEGEND_MARKER + GLYPH_WIDTH * String(name).length) * fontSize)
  );
  const room = Math.max(1 - box.x - 0.015, box.w);   // до правого края рамки
  const width = Math.min(Math.max(box.w, longest / chartWidth), room);
  return { ...box, w: width };
};

// Вершина столбца накопительной диаграммы в пикселях листа: по ней встают
// подписи-итоги, нарисованные в шаблоне отдельными блоками.
export const columnTop = (chart, index, box) => {
  const plot = chart?.plot;
  const categories = chart?.categories?.length;
  if (!plot || !categories || index >= categories) return null;

  const totals = chart.categories.map((_, position) => chart.series.reduce(
    (sum, series) => {
      const value = series.values?.[position];
      return sum + (typeof value === 'number' ? value : 0);
    }, 0
  ));
  const scale = niceScale(totals, chart.axis || {});
  const max = scale?.max;
  if (!max) return null;

  const [x, y, w, h] = box;
  // Ручная рамка области построения — inner: столбцы занимают её целиком,
  // подписи категорий стоят под ней. Так же рисует веб (SheetChart).
  const bars = Math.max(plot.h * h, 1);
  return {
    center: x + (plot.x + (plot.w * (index + 0.5)) / categories) * w,
    top: y + plot.y * h + bars * (1 - totals[index] / max),
    // левый край области построения — там ось значений
    left: x + plot.x * w,
  };
};

// Подписи итогов над соседними столбцами («2556 ккал», «2581 ккал») шире
// шага столбцов: на одной высоте они наезжают друг на друга. Тогда правая
// поднимается над левой. widths — ширины текстов подписей по порядку
// столбцов, height — высота подписи, gap — зазор над столбцом; ответ —
// на сколько px поднять подпись index.
export const totalLift = (chart, box, index, widths, height, gap) => {
  if (!index) return 0;
  const a = columnTop(chart, index - 1, box);
  const b = columnTop(chart, index, box);
  if (!a || !b) return 0;
  if (Math.abs(b.center - a.center) >= (widths[index - 1] + widths[index]) / 2 + 4) return 0;
  const topA = a.top - height - gap;
  const topB = b.top - height - gap;
  if (topB + height <= topA - 2 || topB >= topA + height + 2) return 0;
  return topB - (topA - height - 2);
};

// Ширина подписи по числу знаков: цифры и буквы жирного Arial — около
// 0,6 кегля.
export const labelWidth = (text, fontSize) => String(text || '').trim().length * fontSize * 0.6;

const totalRunWidth = (run) => {
  const size = run.sz || 12;
  const font = `${run.i ? 'italic ' : ''}${run.b ? 'bold ' : ''}${size}px ${run.font || 'Arial'}`;
  return measureText(String(run.t || ''), font) ?? labelWidth(run.t, size);
};

// Над столбцами — только числа; единицы остаются в описании графика.
// Сохраняем пробелы в числах. Запятые тысяч из английского перевода — пробелы.
export const columnTotalText = (text) => {
  const paragraphs = (text?.paragraphs || []).map((paragraph) => {
    const runs = paragraph.runs || [];
    const value = runs.map((run) => run.t || '').join('')
      .replace(/\s*(?:ккал|kcal(?:\/jour)?)\s*$/i, '').trimEnd();
    const number = /^\d{1,3}(?:,\d{3})+$/.test(value) ? value.replace(/,/g, ' ') : value;
    let offset = 0;
    return {
      ...paragraph,
      runs: runs.map((run) => {
        const start = offset;
        offset += String(run.t || '').length;
        return { ...run, t: number.slice(start, offset) };
      }).filter((run) => run.t),
    };
  });
  return {
    ...text, pad: [0, 0, 0, 0], wrap: false, anchor: 'flex-start',
    paragraphs: paragraphs.map((paragraph) => ({
      ...paragraph, align: 'center', spaceBefore: 0, spaceAfter: 0, lineSpacing: 1.2,
    })),
  };
};

// Область построения, как её рисует веб (SheetChart): под метки оси полоса
// не уже, чем им нужно, — у маленького графика слайда шире шаблонной, и
// столбцы на экране правее, чем в PowerPoint. Подписи над столбцами слайда
// считаются по видимой области.
export const webPlot = (chart, box) => {
  const totals = chart.categories.map((_, position) => chart.series.reduce((sum, series) => {
    const value = series.values?.[position];
    return sum + (typeof value === 'number' ? value : 0);
  }, 0));
  const scale = niceScale(totals, chart.axis || {});
  const format = makeFormatter(chart.valNumFmt || chart.axis?.valFormat);
  const longest = (scale?.ticks || []).reduce(
    (max, tick) => Math.max(max, String(format(tick) ?? '').length), 0
  );
  const fontSize = chart.axis?.valFont?.sz || chart.font?.sz || 8;
  const left = Math.max(chart.plot.x * box[2], Math.ceil(GLYPH_WIDTH * fontSize * longest) + 10);
  // правый край области построения остаётся шаблонным: столбцы не сдвигаются,
  // а сужаются (SheetChart: поле справа — шаблонное, слева — под метки)
  const x = left / box[2];
  return { ...chart.plot, x, w: Math.max(chart.plot.x + chart.plot.w - x, 0.01) };
};

// Итоги над столбцами: рамка по реальному тексту без внутренних полей.
// Проверяем уже размещённые прямоугольники, включая сдвиг от оси,
// а не только центры столбцов и слишком низкие рамки из шаблона.
// centers — центры подписей по горизонтали, если они известны точнее
// расчёта (в PPTX слайда — из шаблона: там подписи стоят над столбцами так,
// как их рисует PowerPoint).
export const columnTotalPositions = (chart, box, labels, gap = 3, centers = []) => {
  const placed = [];
  return labels.map((label, index) => {
    const spot = columnTop(chart, index, box);
    const paragraphs = label?.text?.paragraphs || [];
    if (!spot || !paragraphs.length) return null;
    const width = 2 + Math.max(...paragraphs.map((paragraph) => (
      (paragraph.runs || []).reduce((sum, run) => sum + totalRunWidth(run), 0)
    )));
    const height = 2 + paragraphs.reduce((sum, paragraph) => (
      sum + Math.max(...(paragraph.runs || []).map((run) => (run.sz || 12) * 1.2), 1)
    ), 0);
    const center = Number.isFinite(centers[index]) ? centers[index] : spot.center;
    const left = Math.max(center - width / 2, spot.left + 2);
    let top = spot.top - height - gap;
    for (let attempt = 0; attempt < placed.length; attempt += 1) {
      const currentTop = top;
      const collision = placed.find(([x, y, w, h]) => left < x + w + 3 && left + width + 3 > x
        && currentTop < y + h + 2.99 && currentTop + height + 2.99 > y);
      if (!collision) break;
      top = collision[1] - height - 3;
    }
    const result = [left, top, width, height];
    placed.push(result);
    return result;
  });
};

// Оценка по числу
// знаков: жирный Arial шире обычного примерно на пятую часть.
export const textLines = (text, boxWidth, fontSize, bold = false) => {
  const room = boxWidth - 19.2; // внутренние поля блока в PowerPoint
  if (room <= 0 || !fontSize) return 1;
  const glyph = bold ? 0.64 : GLYPH_WIDTH;
  return Math.max(Math.ceil((glyph * fontSize * String(text).length) / room), 1);
};

export const PIE_LABEL_MARGIN = 11; // px листа от края кольца до подписи

// Сдвиги подписей круговой: доли страны → позиция за краем кольца.
// В шаблоне подписи растащены мышью под доли Мадагаскара, и у другой страны
// те же сдвиги уносят процент в чужой сектор. Сам PowerPoint умеет ставить
// подпись бублика только внутри кольца, где чёрный текст теряется на тёмной
// заливке, поэтому сдвиги считаются заново — так же, как их рисует веб.
export const pieLabelOffsets = (values, box, plot, hole) => {
  const total = values.reduce(
    (sum, value) => sum + (value === null || value === undefined ? 0 : Number(value)), 0
  );
  if (!total || !box) return [];

  const [, , width, height] = box;
  const size = plot
    ? Math.min((plot.w || 1) * width, (plot.h || 1) * height)
    : Math.min(width, height);
  const outer = size / 2;
  const middle = (outer + (outer * (hole || 50)) / 100) / 2;
  const shift = outer + PIE_LABEL_MARGIN - middle;

  let passed = 0;
  return values.map((value) => {
    const share = value === null || value === undefined ? 0 : Number(value) / total;
    // сектора идут от 12 часов по часовой стрелке
    const angle = ((90 - (passed + share / 2) * 360) * Math.PI) / 180;
    passed += share;
    return {
      x: (Math.cos(angle) * shift) / width,
      y: (-Math.sin(angle) * shift) / height,
    };
  });
};

// Раскладка подписей кольца (решение автора, 2026-10-24): подпись — за краем
// кольца у своего сектора и не ложится ни на кольцо, ни на соседние
// подписи, ни на легенду и тексты листа рядом с диаграммой (avoid —
// примечание под кольцом, плитки справа). Место ищется отдалением от кольца
// и сдвигом по своей дуге, крупные доли раскладываются первыми; места нет —
// подпись остаётся на биссектрисе у кольца, как раньше. Одна раскладка для
// веба (SheetChart.jsx) и выгрузки (exportPptx.js, setPieLabelOffsets).
// values — значения секторов, lines — строки подписи сектора (null — без
// подписи), cx/cy/outer — центр и внешний радиус кольца в px рамки,
// avoid — занятые места {left, right, top, bottom} в px рамки. Результат —
// центры подписей {x, y} (null у сектора без подписи).
export const PIE_LABEL_RING_GAP = 3;  // px от кольца до края подписи
const PIE_LABEL_FRAME_PAD = 1;
const PIE_LABEL_MAX_GAP = 24;         // насколько ещё можно отойти от кольца

export const layoutPieLabels = ({
  values, lines, font = {}, width, height, cx, cy, outer, avoid = [],
}) => {
  const total = values.reduce((sum, value) => sum + (Number(value) || 0), 0);
  if (!total) return values.map(() => null);
  const size = font.sz || 9.33;
  const bold = Boolean(font.b);
  const sizes = lines.map((list) => (list ? {
    w: Math.max(...list.map((line) => textWidth(line, size) * (bold ? 1.08 : 1))) + 2,
    h: size * 1.15 * list.length,
  } : null));
  let passed = 0;
  const angles = values.map((value) => {
    const share = (Number(value) || 0) / total;
    const middle = (passed + share / 2) * 2 * Math.PI; // от 12 часов по часовой
    passed += share;
    return { middle, share };
  });
  const rect = (x, y, { w, h }) => ({
    left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2,
  });
  // ближняя к центру точка рамки подписи должна лежать за кольцом
  const clearOfRing = (box) => {
    const nx = Math.min(Math.max(cx, box.left), box.right);
    const ny = Math.min(Math.max(cy, box.top), box.bottom);
    return Math.hypot(nx - cx, ny - cy) >= outer + PIE_LABEL_RING_GAP;
  };
  const at = (angle, radius) => ({
    x: cx + Math.sin(angle) * radius, y: cy - Math.cos(angle) * radius,
  });
  // радиус, на котором подпись впервые не задевает кольцо
  const nearest = (angle, box) => {
    for (let radius = outer; radius < outer + 200; radius += 0.5) {
      const { x, y } = at(angle, radius);
      if (clearOfRing(rect(x, y, box))) return radius;
    }
    return outer + 200;
  };
  const overlaps = (a, b) => a.left < b.right && b.left < a.right
    && a.top < b.bottom && b.top < a.bottom;
  const placed = [];
  const free = (box) => box.left >= PIE_LABEL_FRAME_PAD && box.right <= width - PIE_LABEL_FRAME_PAD
    && box.top >= PIE_LABEL_FRAME_PAD && box.bottom <= height - PIE_LABEL_FRAME_PAD
    && !avoid.some((other) => overlaps(other, box))
    && !placed.some((other) => overlaps(other, box));

  const result = values.map(() => null);
  const order = values.map((_, index) => index)
    .filter((index) => sizes[index])
    .sort((a, b) => angles[b].share - angles[a].share);
  order.forEach((index) => {
    const box = sizes[index];
    const { middle, share } = angles[index];
    // сдвиг – по всей своей дуге, почти до края сектора: у «Прочих» (49%
    // у Ганы) середина слева у края рамки, а свободно в левом верхнем углу
    const maxShift = share * 180 * 0.85 * (Math.PI / 180);
    let found = null;
    for (let gap = 0; !found && gap <= PIE_LABEL_MAX_GAP; gap += 2) {
      for (let step = 0; !found && step * (Math.PI / 180) <= maxShift; step += 1) {
        for (const direction of step ? [1, -1] : [1]) {
          const angle = middle + direction * step * (Math.PI / 180);
          const { x, y } = at(angle, nearest(angle, box) + gap);
          if (free(rect(x, y, box))) {
            found = { x, y };
            break;
          }
        }
      }
    }
    // места нет — на биссектрисе у кольца, как раньше, но целиком в рамке:
    // у «Прочих» слева (Гана, Алжир) кольцо почти касается края, и веб
    // обрезал подпись до «%», а PowerPoint сам вталкивает её внутрь
    if (!found) {
      const { x, y } = at(middle, nearest(middle, box));
      found = {
        x: Math.min(width - box.w / 2 - PIE_LABEL_FRAME_PAD, Math.max(box.w / 2 + PIE_LABEL_FRAME_PAD, x)),
        y: Math.min(height - box.h / 2 - PIE_LABEL_FRAME_PAD, Math.max(box.h / 2 + PIE_LABEL_FRAME_PAD, y)),
      };
    }
    placed.push(rect(found.x, found.y, box));
    result[index] = found;
  });
  return result;
};

// Тексты листа, на которые не должны ложиться подписи кольца: непустые
// текстовые фигуры, пересекающие рамку диаграммы (примечание под кольцом,
// плитки КПЭ справа). others — [{box, text}] в px листа; результат — в px
// рамки диаграммы.
export const pieAvoidRects = (chartBox, others) => {
  if (!chartBox) return [];
  const [left, top, width, height] = chartBox;
  return others
    .filter(({ box, text }) => box && String(text || '').trim()
      && box[0] < left + width && box[0] + box[2] > left
      && box[1] < top + height && box[1] + box[3] > top)
    .map(({ box }) => ({
      left: box[0] - left,
      right: box[0] + box[2] - left,
      top: box[1] - top,
      bottom: box[1] + box[3] - top,
    }));
};

// Ширина текста настоящим шрифтом (canvas). Без canvas (тесты) — null,
// и считается по средней ширине знака.
let measureContext;
const measureText = (text, font) => {
  if (measureContext === undefined) {
    try {
      measureContext = typeof document === 'undefined'
        ? null
        : document.createElement('canvas').getContext('2d') || null;
    } catch (error) {
      measureContext = null;
    }
  }
  if (!measureContext) return null;
  measureContext.font = font;
  return measureContext.measureText(text).width;
};

// Ширина строки шрифтом Arial (canvas; без него — по средней ширине знака).
export const textWidth = (text, fontSize, fontFamily = 'Arial') => {
  const value = String(text ?? '');
  return measureText(value, `${fontSize}px ${fontFamily}`) ?? GLYPH_WIDTH * fontSize * value.length;
};

// Подпись категории по ширине оси: PowerPoint не переносит её на вторую
// строку, а обрезает и ставит многоточие. Recharts переносит, и у длинных
// названий товарных групп строки соседних полос налезают друг на друга.
// room — место до левого края графика: подпись прижата к оси справа, и
// длинная кириллица с прописными, которую средняя ширина знака считает
// уже, чем на деле, вылезала за край — у «Ювелирные алма…» пропадала «Ю».
// Такая подпись дорезается по настоящей ширине шрифта; остальные — как
// были.
export const clipLabel = (text, width, fontSize, fontFamily = 'Arial', room = Infinity) => {
  const value = String(text ?? '');
  const size = fontSize || 8;
  const glyph = GLYPH_WIDTH * size;
  const fits = Math.floor(width / glyph);
  let label = value;
  if (Number.isFinite(fits) && fits < value.length) {
    label = fits > 1 ? `${value.slice(0, fits - 1).trimEnd()}…` : '';
  }
  const font = `${size}px ${fontFamily || 'Arial'}`;
  const measured = measureText(label, font);
  if (!label || !Number.isFinite(room) || measured === null || measured <= room) return label;
  const body = label.endsWith('…') ? label.slice(0, -1) : label;
  for (let end = body.length - 1; end > 0; end -= 1) {
    const head = `${body.slice(0, end).trimEnd()}…`;
    if (measureText(head, font) <= room) return head;
  }
  return '';
};

// Ось категорий горизонтальных полос при ручной рамке области построения.
// PowerPoint подпись не режет: если она не помещается слева от рамки, он
// сдвигает левый край полос вправо (правый край стоит на месте) до
// «самая широкая подпись + отступ», а слишком длинную подпись переносит
// по словам. Замерено по его раскладке (COM, roads_chart слайда, кегли
// 5 и 7 пт, ширина 167 и 300 пт): отступ = 0,87 кегля + 1,45 пт + поле
// у края диаграммы (5 пт при кегле до 6 пт, иначе 2 пт); строка не шире
// 0,08 ширины диаграммы + 55 пт. Строк — сколько помещается в полосу
// категории; не поместившееся кончается многоточием, как у PowerPoint.
// Размеры — в px макета (1 пт = 4/3 px). Выгрузке правило не нужно:
// раскладку там делает сам PowerPoint.
const PX_PER_PT = 4 / 3;
export const categoryAxisPlan = (categories, {
  width, fontSize, manualLeft, band, fontFamily = 'Arial', fullLabels = false, labelInset,
}) => {
  const size = fontSize || 8;
  const font = `${size}px ${fontFamily || 'Arial'}`;
  const measureLine = (text) => measureText(text, font) ?? GLYPH_WIDTH * size * text.length;
  const pointSize = size / PX_PER_PT;
  const gap = (0.87 * pointSize + 1.45 + (pointSize < 6 ? 5 : 2.05)) * PX_PER_PT;
  const fixed = Number.isFinite(labelInset);
  const cap = fixed ? Math.max(1, manualLeft - gap - labelInset)
    : Math.max(manualLeft, fullLabels ? width * 0.6 : (0.08 * (width / PX_PER_PT) + 55) * PX_PER_PT);
  const maxLines = Math.max(1, Math.floor((band || size * 1.2) / (size * 1.2)));
  const clip = (text) => {
    if (measureLine(text) <= cap) return text;
    let end = text.length - 1;
    while (end > 1 && measureLine(`${text.slice(0, end).trimEnd()}…`) > cap) end -= 1;
    return `${text.slice(0, end).trimEnd()}…`;
  };

  const lines = (categories || []).map((name) => {
    const text = String(name ?? '');
    if (measureLine(text) <= cap) return [text];
    const words = text.split(/\s+/).filter(Boolean);
    const out = [];
    let current = '';
    words.forEach((word) => {
      const candidate = current ? `${current} ${word}` : word;
      if (!current || measureLine(candidate) <= cap) {
        current = candidate;
        return;
      }
      out.push(current);
      current = word;
    });
    if (current) out.push(current);
    if (out.length > maxLines) {
      const kept = out.slice(0, maxLines);
      kept[maxLines - 1] = clip(`${kept[maxLines - 1]} ${out.slice(maxLines).join(' ')}…`);
      return kept.map(clip);
    }
    return out.map(clip);
  });

  const widest = Math.max(0, ...lines.flat().map(measureLine));
  return { left: fixed ? manualLeft : Math.max(manualLeft, widest + gap), lines };
};

// Влезает ли подпись внутрь сегмента накопительной полосы. Узкие доли в
// шаблоне гасились вручную, но состав рядов у стран разный, поэтому решает
// ширина самого сегмента: иначе соседние проценты наезжают друг на друга.
export const fitsInsideSegment = (segmentPx, text, fontSize, padding, bold = false) => {
  const size = fontSize || 8;
  const width = Number.isFinite(padding)
    ? arialTextWidth(text, size, bold) + padding
    : 0.8 * GLYPH_WIDTH * size * String(text).length;
  return segmentPx >= width;
};

// Доля в полосе генерации на слайде («Электроэнергетика»), у которой подпись
// гасится: 3% и меньше (по округлённой подписи) — решение автора. Правило
// одно для веба (slideChart → labelMaxHidden) и выгрузки (exportPptx.js).
export const GENERATION_HIDDEN_PERCENT = 3;
export const hiddenShareLabel = (share, maxPercent) =>
  Number.isFinite(share) && Math.round(share * 100) <= maxPercent;

// Цвет подписи внутри сегмента: на тёмной заливке белый, на светлой чёрный.
// В шаблоне это расставлено руками по рядам, но состав рядов у стран разный
// (нулевые источники выпадают), поэтому цвет считается от самой заливки.
export const labelColorOn = (fill) => {
  const hex = String(fill || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return null;
  const channel = (offset) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  return luminance > 0.4 ? '#000000' : '#FFFFFF';
};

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
  // Границу шаблона держим с допуском: доли структуры генерации сходятся
  // в 100% лишь до пятого знака, и лишняя стотысячная поднимала ось до 120%.
  const slack = Math.abs(axis.valMax || axis.valMin || dataMax || 1) * 1e-4;
  const pinnedMax = axis.valMax !== undefined && axis.valMax >= dataMax - slack
    ? axis.valMax : null;
  const pinnedMin = axis.valMin !== undefined && (axis.lockValMin || axis.valMin <= dataMin + slack)
    ? axis.valMin : null;

  // Автоматическая граница — как её ставит PowerPoint: к крайнему значению
  // прибавляется 5% размаха, и уже это округляется до деления. Так у темпов
  // роста 4,8 даёт ось до 6, а экспорт в 150 — ось до 200, как в шаблоне;
  // без запаса верхняя точка ложилась на край графика.
  const span = dataMax - dataMin;
  let max = pinnedMax !== null
    ? pinnedMax
    : Math.ceil((dataMax + 0.05 * span) / step) * step;
  const min = pinnedMin !== null
    ? pinnedMin
    : Math.floor((dataMin < 0 ? dataMin - 0.05 * span : dataMin) / step) * step;
  if (pinnedMax === null && axis.valCeiling !== undefined && max > axis.valCeiling) {
    max = axis.valCeiling;
  }

  // Запас между самым большим значением и концом оси — доля деления,
  // заданная данными (у ресурсов половина: иначе полоса упирается в край
  // шкалы и колонке мест в мире не остаётся места — Ангола, 19,2% при оси
  // до 20%). Правило зависит только от данных: сколько пикселей займут
  // подписи, шкале знать не нужно. Выше потолка шкала не растёт — доля
  // мировой добычи не бывает больше 100%.
  // Деление здесь берётся не крупнее четверти оси: у оси в одно-два деления
  // половина деления — это половина графика, и лишнее деление сжимало
  // полосы вдвое (Бурунди, 0,057% при оси до 0,2% вместо 0,1% — решение
  // автора, 2026-10-20).
  const headroom = axis.valHeadroom || 0;
  if (pinnedMax === null && headroom
    && max - dataMax < Math.min(step, (max - min) / 4) * headroom
    && (axis.valCeiling === undefined || max + step <= axis.valCeiling)) {
    max += step;
  }

  const ticks = [];
  for (let value = min; value <= max + step / 1000; value += step) {
    // Ноль нормализуется: у оси с отрицательной частью накопление шага
    // приходит в ноль снизу (−2,8·10⁻¹⁷ у Южного Судана), toFixed даёт
    // «−0.0000000000», а формат «0%» печатает такое деление как «−0%».
    const tick = Number(value.toFixed(10));
    ticks.push(tick === 0 ? 0 : tick);
  }
  return { min, max, ticks };
};

// --------------------------------------------------- колонка мест в мире

// Ширина подписей категорий у горизонтальных полос — столько же, сколько
// отводит PowerPoint: по самой длинной подписи, но не больше 45% графика.
export const categoryColumn = (chart, width, fontSize = 8) => (
  chart.plot?.x
    ? Math.round(chart.plot.x * width)
    : Math.min(
      Math.round(width * 0.45),
      Math.round(GLYPH_WIDTH * fontSize * (chart.categories || [])
        .reduce((max, name) => Math.max(max, String(name).length), 0)) + 10
    )
);

// Правый край надписей мест в мире, в пикселях листа.
//
// Колонка стоит над осью X — её правый край прижат к концу оси. Место под
// неё освобождает шкала: максимум оси всегда дальше самой длинной полосы.
// Там, где шкала упёрлась в потолок (доля добычи не бывает больше 100%:
// у ЮАР 83% при оси до 100%), колонка отходит вправо ровно настолько,
// чтобы не наехать на подпись полосы.
// Ширина подписи значения за краем полосы, в пикселях. Формат берётся
// у подписей ряда: на оси у ресурсов целые проценты («5%»), а над полосой
// стоит «4,9%» — вдвое шире.
export const barLabelWidth = (chart, fontSize = 8, formatCode = null) => {
  // valNumFmt — это формат делений оси («5%»), для подписи он не годится
  const format = makeFormatter(
    chart.series?.[0]?.labels?.numFmt || chart.axis?.valFormat
      || formatCode || chart.valNumFmt
  );
  const longest = (chart.series || []).reduce((max, series) => Math.max(
    max,
    ...(series.values || []).map((value) => String(format(value) ?? '').length)
  ), 0);
  return GLYPH_WIDTH * fontSize * longest;
};

export const rankColumnRight = (chart, box, options) => {
  if (!chart || !box) return null;
  const {
    plotRight, plotLeft, gap, minGap, labelFont = 8, labelFormat = null,
    rankFont = 9.33,
  } = options;

  const width = box[2];
  // левый край области построения: доля ширины графика (в выгрузке — ручная
  // рамка, в вебе — колонка подписей ресурсов)
  const plotStart = box[0] + plotLeft * width;
  const plotWidth = width * (1 - plotLeft) - plotRight;
  const axisRight = box[0] + width - plotRight;
  if (plotWidth <= 0) return axisRight - gap;

  const values = (chart.series || []).flatMap((series) => series.values || []);
  const numbers = values.filter((value) => typeof value === 'number' && !Number.isNaN(value));
  if (!numbers.length) return axisRight - gap;

  // шкала берётся ровно та, по которой рисуются полосы
  const scale = niceScale(numbers, {
    ...(chart.axis || {}),
    valUnit: chart.valUnit ?? chart.axis?.valUnit,
    valMax: chart.valMax ?? chart.axis?.valMax,
    valCeiling: chart.valCeiling,
    valHeadroom: chart.valHeadroom,
  });
  if (!scale || !scale.max) return axisRight - gap;

  // конец самой длинной полосы вместе с её подписью
  const rankWidth = chart.rankChars ? GLYPH_WIDTH * rankFont * chart.rankChars : 21;
  const dataMax = Math.max(...numbers, 0);
  const barEnd = plotStart + (dataMax / scale.max) * plotWidth;
  const labelEnd = barEnd + 6 + barLabelWidth(chart, labelFont, labelFormat);

  return Math.max(axisRight - gap, labelEnd + minGap + rankWidth);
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

// Подпись ячейки treemap «Структуры экономики» на слайде: «Название,
// NN%», перенос только по словам — PowerPoint в узких ячейках рвал слова
// («Про|мыш|ленн|ость»). Не влезает полное название — короткое
// (TREEMAP_SHORT), не влезает и оно — короткое мельче, до minSize; иначе
// ячейка без подписи (одной доли без названия не ставим; пустых ячеек
// у Сейшел быть не должно — решение автора, 2026-10-21). Одна и та же у
// веба и выгрузки (там мозаика — фигурами, exportSlide.js). Размеры — в
// единицах ячейки; ответ — строки и их кегль с шагом или null.
// Подписи ячеек treemap «Структуры экономики» на дашборде — по тем же
// правилам, что на слайде (treemapWordLabel; решение автора, 2026-10-22):
// кегль шаблона дашборда 6 pt (8 px), короткое название — не мельче 5 pt,
// поле мозаики — как у нативного treemap дашборда (9,5 px)
export const DASH_TREEMAP_LABELS = {
  fontSize: 8, padX: 3.5, padY: 5, step: 9.6, inset: 9.5, words: true, minSize: 6.67,
};

const TREEMAP_SHORT = {
  'Сельское хозяйство': 'С/х',
  Добыча: 'Доб.',
  Промышленность: 'Пром.',
  Строительство: 'Строит.',
  'Торговля, гостиницы и рестораны': 'Торговля',
  'Транспорт, склады и коммуникации': 'Транспорт',
  'Финансы, страхование, бизнес и недвижимость': 'Финансы',
  'Гос. услуги и безопасность': 'Гос. услуги',
  Образование: 'Образ.',
  Здравоохранение: 'Здрав.',
  'Искусство, развлечения и отдых': 'Досуг',
  'Фин. посредничество': 'Фин. посред.',
  Agriculture: 'Agric.',
  Mining: 'Min.',
  Industry: 'Ind.',
  Utilities: 'Util.',
  Construction: 'Constr.',
  'Trade, hotels and restaurants': 'Trade',
  'Transport, storage and telecom': 'Transport',
  'Finance, insurance, business and real estate': 'Finance',
  'Public administration and security': 'Public adm.',
  Education: 'Educ.',
  'Arts, entertainment and recreation': 'Arts',
  'Financial intermediation': 'Fin. interm.',
  Extraction: 'Extract.',
  Industrie: 'Ind.',
  'Énergie, eau': 'Énergie',
  'Commerce, hôtels et restaurants': 'Commerce',
  'Transports, stockage et télécoms': 'Transports',
  'Finance, assurance, immobilier et services aux entreprises': 'Finance',
  'Adm. publique et sécurité': 'Adm. publique',
  Éducation: 'Éduc.',
  'Arts, spectacles et loisirs': 'Arts',
  'Intermédiation financière': 'Interm. fin.',
};
export const treemapPercent = (value, precision) => {
  if (precision !== 1) return `${Math.round(value * 100)}%`;
  return `${(value * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`;
};

export const treemapWordLabel = (cell, {
  fontSize, padX, padY, step, minSize = fontSize, percentOnOwnLine = false,
}) => {
  const percent = treemapPercent(cell.value, cell.sharePrecision);
  const room = cell.rect.w - padX * 2;
  const height = cell.rect.h - padY * 2;
  const name = String(cell.name).trim();
  // vertical — подпись снизу вверх в узкой высокой ячейке: длина строки
  // по высоте ячейки, строки — по ширине
  const attempt = (label, size, vertical = false) => {
    const lineStep = step * (size / fontSize);
    const width = (line) => textWidth(line, size);
    const [along, across] = vertical ? [cell.rect.h - padY * 2, cell.rect.w - padX * 2] : [room, height];
    const lines = [];
    const caption = percentOnOwnLine ? label : `${label}, ${percent}`;
    caption.split(/\s+/).forEach((word) => {
      const last = lines.length ? lines[lines.length - 1] : null;
      if (last !== null && width(`${last} ${word}`) <= along) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    });
    if (percentOnOwnLine) lines.push(percent);
    const fits = lines.length * lineStep <= across + 0.01 && lines.every((line) => width(line) <= along + 0.01);
    return fits ? {
      lines, fontSize: size, step: lineStep, vertical,
    } : null;
  };
  const short = TREEMAP_SHORT[name];
  const small = minSize < fontSize ? minSize : null;
  return attempt(name, fontSize)
    || (short ? attempt(short, fontSize) : null)
    || (small ? attempt(short || name, small) : null)
    // узкая высокая ячейка (у Комор транспорт, у Сейшел мелкие услуги) —
    // подпись вертикально, чтобы ячейка не осталась пустой
    || (cell.rect.h > cell.rect.w ? (attempt(name, fontSize, true)
      || (short ? attempt(short, fontSize, true) : null)
      || (small ? attempt(short || name, small, true) : null)) : null);
};

export const treemapCellPresentation = (cell) => {
  const cellWidth = Math.max(cell.rect.w, 0);
  const cellHeight = Math.max(cell.rect.h, 0);
  const percent = treemapPercent(cell.value, cell.sharePrecision);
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
export const layoutTreemap = (nodes, width, height, parentLabel = 'banner', sharePrecision) => {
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
      ...(sharePrecision === 1 ? { sharePrecision } : {}),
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
    // Полоса с названием группы — только при parentLabelLayout="banner",
    // как это делает PowerPoint. У долга шаблон просит "overlapping"
    // (группу подписывает отдельная надпись «Двусторонние»), у структуры
    // ВВП — «Нет»: группы без полосы. Настройка автора в шаблоне.
    const headerHeight = parentLabel === 'banner' && outer.h >= 34 && outer.w >= 62
      ? Math.min(15, Math.max(11, outer.h * 0.14))
      : 0;
    groups.push({
      name: root.name,
      rect: outer,
      headerHeight,
      value: root.value,
      ...(sharePrecision === 1 ? { sharePrecision } : {}),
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
