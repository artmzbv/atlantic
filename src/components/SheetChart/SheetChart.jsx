import React from 'react';
import {
  BarChart,
  Bar,
  ComposedChart,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
  LabelList,
} from 'recharts';
import {
  GLYPH_WIDTH,
  LEGEND_MARKER,
  layoutPieLabels,
  toRows,
  toSlices,
  seriesKey,
  seriesColor,
  makeFormatter,
  barSize,
  layoutTreemap,
  treemapCellPresentation,
  treemapWordLabel,
  treemapPercent,
  textWidth,
  treemapGroupFontSize,
  labelText,
  labelOffset,
  clipLabel,
  categoryAxisPlan,
  fitsInsideSegment,
  hiddenShareLabel,
  fitLegendBox,
  slidePieGridBox,
  slidePieLegend,
  SLIDE_LEGEND_ROWS,
  hasLabels,
  legendLayout,
  niceScale,
} from '../../utils/sheetChart';
import { GROWTH_LABEL_CENTER_GAP } from '../../utils/growthPointLabels';
import './SheetChart.css';

// Диаграмма листа: тип, ряды, цвета, подписи и легенда берутся из PowerPoint.
// Ничего не додумывается — если в оригинале подписи выключены, их не будет.
// Анимации и подсказки не нужны: это копия печатного листа.

const DEFAULT_LABEL_SIZE = 8;

// Доля сектора, начиная с которой у бублика подписывается значение.
const PIE_LABEL_MIN_SHARE = 0.03;

// Линия оси и деления берутся из шаблона: в оригинале ось значений серая
// (tx1 с осветлением, 0,5 pt) и с делениями наружу, ось категорий — без делений.
// Область построения горизонтальной диаграммы без осей (железные дороги):
// PowerPoint раскладывает её сам, и легенда с ручной раскладкой на это не
// влияет — сверху остаётся место легенды по умолчанию (41 px), снизу 15,
// по бокам ~15. Замерено по выгрузке шаблона; полоса выходит той же
// толщины и на том же месте, что в PowerPoint.
const HIDDEN_AXIS_PLOT = { top: 41, bottom: 15, left: 14.5, right: 15 };

const axisLineProps = (line) => (line ? { stroke: line.color, strokeWidth: line.w } : false);

const tickLineProps = (line, mark) => (
  mark && mark !== 'none' && line ? { stroke: line.color, strokeWidth: line.w } : false
);

const axisTick = (font) => ({
  fontSize: font?.sz || 8,
  fill: font?.color || '#595959',
  fontFamily: 'Arial',
});

// Состав легенды. У круговых в легенде категории, у остальных — ряды.
// В накопительной диаграмме со столбцами PowerPoint перечисляет ряды сверху
// вниз, то есть в обратном порядке; у горизонтальной (barDir="bar") порядок
// прямой — так в блоке торговли легенда начинается с «Экспорт».
const legendPayload = (chart, stacked) => {
  if (chart.kind === 'doughnut' || chart.kind === 'pie') {
    return toSlices(chart).map((slice) => ({
      value: slice.name,
      type: 'square',
      id: slice.name,
      color: slice.color,
    }));
  }

  // ряд без имени в легенду не попадает: у графика калорийности столбец
  // Африки — служебный ряд, его запись выглядела бы пустым квадратом.
  // Записи, удалённые из легенды в шаблоне (legendEntry/delete), тоже
  // не показываются: у статусов железных дорог их шесть из десяти.
  const deleted = new Set(chart.legend?.deleted || []);
  const items = chart.series
    .map((series, index) => ({
      value: series.name,
      type: 'square',
      id: seriesKey(index),
      color: seriesColor(series, index),
      kind: series.kind,
      index,
    }))
    .filter((item) => String(item.value || '').trim() && !deleted.has(item.index));
  if (!stacked || chart.barDir === 'bar') return items;

  // Переворачивается только стопка столбцов: ряды других типов (линия
  // медианного возраста) PowerPoint оставляет в конце списка.
  const columns = items.filter((item) => item.kind !== 'line');
  const rest = items.filter((item) => item.kind === 'line');
  return [...columns.reverse(), ...rest];
};

// В линейном графике шаблон PowerPoint использует не стандартные квадраты,
// а короткие образцы линий с маркером. Узкий бокс легенды — вертикальный
// список внутри поля графика; широкий бокс над графиком («Темпы роста ВВП»)
// — пункты в ряд, колонками одинаковой ширины, по центру бокса по высоте.
// Переносы в именах рядов (\n) из шаблона сохраняются.
// Раскладка легенды в ряд — как её делает PowerPoint при длинных именах
// (Южно-Африканская Республика): пункты переносятся на вторую строку ряда
// колонками одинаковой ширины, а кегль ужимается, чтобы строки влезли
// в бокс по высоте и имя — в колонку по ширине. Ширина имени оценивается
// по самой длинной строке (имена двухстрочные, с переносом из шаблона).
const LINE_LEGEND_MARKER = 31; // образец линии с отступами, px
const lineLegendRowLayout = (names, boxW, boxH, base) => {
  const count = names.length;
  if (!count || !boxW || !boxH) return { fontSize: base, columns: count || 1 };
  const longest = Math.max(...names.map((name) => Math.max(
    ...String(name).split('\n').map((line) => line.length)
  )));
  const lines = Math.max(...names.map((name) => String(name).split('\n').length));
  let best = { fontSize: 0, columns: count };
  for (let columns = count; columns >= 1; columns -= 1) {
    const rows = Math.ceil(count / columns);
    const byWidth = (boxW / columns - LINE_LEGEND_MARKER) / (GLYPH_WIDTH * longest);
    const byHeight = boxH / (rows * lines * 1.2);
    const fontSize = Math.min(base, byWidth, byHeight);
    if (fontSize > best.fontSize) best = { fontSize, columns };
  }
  return { fontSize: Number(Math.max(best.fontSize, 4).toFixed(2)), columns: best.columns };
};

const PowerPointLineLegend = ({
  payload = [], font, row = false, box = null, spread = false, clamp = (size) => size,
}) => {
  const fitted = row && box
    ? lineLegendRowLayout(payload.map((entry) => entry.value), box.w, box.h, font?.sz || 8)
    : null;
  return (
  <ul
    className={`sheet-chart__line-legend${row ? ' sheet-chart__line-legend_row' : ''}${
      spread && !row ? ' sheet-chart__line-legend_spread' : ''}`}
    style={{
      fontSize: clamp(fitted ? fitted.fontSize : (font?.sz || 8)),
      color: font?.color || '#595959',
      '--legend-basis': fitted ? `calc(100% / ${fitted.columns})` : undefined,
    }}
  >
    {payload.map((entry) => (
      <li key={entry.id || entry.value}>
        <svg aria-hidden="true" viewBox="0 0 30 8">
          <line x1="1" y1="4" x2="29" y2="4" stroke={entry.color} strokeWidth="1.5" />
          <circle cx="15" cy="4" r="2.5" fill={entry.color} />
        </svg>
        <span>{String(entry.value).includes('\n')
          ? entry.value
          : String(entry.value).replace(/\s*\(/, '\n(')}</span>
      </li>
    ))}
  </ul>
  );
};

// Значения, по которым строится шкала: у накопительных — суммы по категории.
const scaleValues = (chart, stacked) => {
  if (!stacked) return chart.series.flatMap((series) => series.values);
  return (chart.categories || []).map((category, index) =>
    chart.series.reduce((sum, series) => sum + (series.values[index] || 0), 0)
  );
};

// Многострочная подпись: PowerPoint переносит категорию и значение построчно.
const LabelLines = ({ x, y, lines, font, anchor = 'middle', centered = false }) => (
  <text
    x={x}
    y={y}
    textAnchor={anchor}
    dominantBaseline={centered ? 'central' : undefined}
    fontSize={font?.sz || DEFAULT_LABEL_SIZE}
    fontWeight={font?.b ? 700 : 400}
    fill={font?.color || '#404040'}
    fontFamily="Arial"
  >
    {lines.map((line, index) => (
      // строки подписи заданы порядком, одинаковый текст встречается — ключ по позиции
      <tspan key={index} x={x} dy={index === 0
        ? (centered ? -(lines.length - 1) * (font?.sz || DEFAULT_LABEL_SIZE) * 1.15 / 2 : 0)
        : (font?.sz || DEFAULT_LABEL_SIZE) * 1.15}>
        {line}
      </tspan>
    ))}
  </text>
);

// Подпись категории, повёрнутая на 90° (catRot в шаблоне): годы темпов
// роста ВВП на слайде стоят вертикально, как у PowerPoint, — снизу вверх,
// концом к оси.
const RotatedTick = ({ x, y, payload, font, angle }) => (
  <text
    x={x}
    y={y}
    transform={`rotate(${angle}, ${x}, ${y})`}
    textAnchor={angle < 0 ? 'end' : 'start'}
    dy={(font.fontSize || 8) * 0.36}
    fontSize={font.fontSize}
    fill={font.fill}
    fontFamily={font.fontFamily}
  >
    {payload.value}
  </text>
);

// Подпись категории в одну строку с многоточием — так её рисует PowerPoint.
const ClippedTick = ({ x, y, payload, font, width }) => (
  <text
    x={x}
    y={y}
    dy={(font.fontSize || 8) * 0.36}
    textAnchor="end"
    fontSize={font.fontSize}
    fill={font.fill}
    fontFamily={font.fontFamily}
  >
    {clipLabel(payload.value, width, font.fontSize, font.fontFamily, x)}
  </text>
);

// Подпись категории по раскладке PowerPoint (categoryAxisPlan): целиком,
// длинная — в несколько строк, центр строк на середине полосы. bold —
// номера категорий, выделенных жирным (boldCats, slideContent.js).
// белая линия между ячейками treemap «Структуры экономики», px
const TREEMAP_CELL_LINE = 0.75;

const PlannedTick = ({
  x, y, payload, font, plan, categories, titles, bold, fullLabels,
}) => {
  const index = (categories || []).indexOf(payload.value);
  const lines = plan.lines[index] || [String(payload.value ?? '')];
  const size = font.fontSize || 8;
  const first = size * 0.36 - ((lines.length - 1) * size * 1.2) / 2;
  return (
    <text
      x={x}
      y={y}
      textAnchor="end"
      fontSize={font.fontSize}
      fill={font.fill}
      fontFamily={font.fontFamily}
      fontWeight={(bold || []).includes(index) ? 700 : undefined}
    >
      {fullLabels && <title>{titles?.[index] ?? payload.value}</title>}
      {lines.map((line, i) => (
        <tspan key={i} x={x} dy={i === 0 ? first : size * 1.2}>{line}</tspan>
      ))}
    </text>
  );
};

// Подпись категории с переносами: в шаблоне «Африка южнее Сахары» разбита
// на две строки, а recharts рисует tick одной строкой и перенос теряется.
const MultilineTick = ({ x, y, payload, font }) => {
  const lines = String(payload?.value ?? '').split('\n');
  const size = font.fontSize || 8;
  return (
    <text
      x={x}
      y={y}
      textAnchor="middle"
      fontSize={size}
      fill={font.fill}
      fontFamily={font.fontFamily}
    >
      {lines.map((line, index) => (
        // строки заданы порядком, одинаковый текст встречается — ключ по позиции
        <tspan key={index} x={x} dy={index === 0 ? size * 0.95 : size * 1.15}>
          {line}
        </tspan>
      ))}
    </text>
  );
};

const readableTextColor = () => '#FFFFFF';

// Кегль легенды подбирается по измеренным пунктам: оценка ширины текста по
// числу знаков в браузере промахивается на десяток процентов, и шесть
// коротких названий партнёров зря переносились на вторую строку.
// Замер двухфазный и одноразовый: сначала легенда рисуется шаблонным кеглем
// («measure»), в layout-эффекте до отрисовки кадра пункты измеряются и
// раскладка ставится окончательно («done»). Повторных замеров нет — иначе
// смена раскладки меняла зазоры, зазоры меняли замер, и у Кабо-Верде цикл
// упирался в «Maximum update depth exceeded».
const useLegendFontSize = (ref, box, base, key) => {
  const initial = { fontSize: base, columns: 1, inline: false, phase: 'measure' };
  const [layout, setLayout] = React.useState(initial);
  const width = box?.w;
  const height = box?.h;

  React.useLayoutEffect(() => {
    // сменилась страна или размер блока — меряем заново от шаблонного кегля
    setLayout({ fontSize: base, columns: 1, inline: false, phase: 'measure' });
  }, [base, key, width, height]);

  React.useLayoutEffect(() => {
    if (layout.phase !== 'measure') return;
    const node = ref.current;
    if (!node || !width || !height) return;
    const items = Array.from(node.children);
    if (!items.length) return;
    // На слайде график вписан масштабом (слайд и место ряда), и экранные
    // ширины меньше макетных — меряем в px макета. На дашборде делитель 1.
    const ratio = node.closest('.slide__page')
      ? (node.getBoundingClientRect().width / node.offsetWidth) || 1
      : 1;

    // Пункт растянут своей колонкой, поэтому меряется само содержимое
    // диапазоном; зазор между пунктами добавляется оценкой — в момент
    // замера он нулевой.
    const widths = items.map((item) => {
      const range = document.createRange();
      range.selectNodeContents(item);
      const content = range.getBoundingClientRect().width / ratio;
      range.detach();
      return content + base * 0.5;
    });
    setLayout({ ...legendLayout(widths, { w: width, h: height }, base), phase: 'done' });
  }, [layout.phase, ref, width, height, base]);

  return layout;
};

const NO_MARGIN = {
  top: 0, right: 0, bottom: 0, left: 0,
};

const SheetChart = ({
  chart, width, height, inset: frameInset = 0, avoid = [],
}) => {
  // у treemap на слайде поле своё, как у PowerPoint (slideChart → cellLabels)
  const inset = chart?.cellLabels?.inset ?? frameInset;
  const treemapUid = React.useId().replace(/:/g, '');
  const legendRef = React.useRef(null);

  // Легенда с ручной раскладкой в ВЕРХНЕЙ части рамки: recharts умеет только
  // top/bottom/left/right, поэтому она рисуется оверлеем, а кегль под неё
  // подбирается замером. Хуки обязаны идти до любых ранних возвратов.
  const barLegendBox = chart?.barDir === 'bar' && chart.legend?.box
    && chart.legend.box.y < 0.5 ? chart.legend.box : null;
  const barLegendEntries = barLegendBox
    ? legendPayload(chart, chart.grouping === 'stacked' || chart.grouping === 'percentStacked')
    : null;
  // legend.ppt задаёт раскладку PowerPoint и сохраняет кегль шаблона.
  const pptLegend = barLegendBox ? chart.legend.ppt || null : null;
  const barLegend = useLegendFontSize(
    legendRef,
    barLegendBox && !pptLegend && { w: barLegendBox.w * width, h: barLegendBox.h * height },
    chart?.legend?.font?.sz || 8,
    barLegendEntries?.map((entry) => entry.value).join('|')
  );

  if (!chart) return null;

  // формат оси: страна может переопределить его в данных (ресурсы: «0%»)
  const format = makeFormatter(chart.valNumFmt || chart.axis?.valFormat);
  const rows = toRows(chart);
  const valTick = axisTick(chart.axis?.valFont || chart.font);
  const catTick = axisTick(chart.axis?.catFont || chart.font);
  const legendFont = chart.legend?.font;
  // Порог кегля легенды на слайде (withLegendFloor, slideRows.js): подбор
  // кегля по рамке не опускается ниже него, «ровно» — ставит его.
  const clampLegend = (size) => (chart.legend?.exactSz
    || Math.max(size, chart.legend?.minSz || 0));
  // маркер линии на слайде — как в шаблоне: кружок размера 2 (2 pt ≈ 2,7 px),
  // крупные точки закрывали подписи столбцов («20» у населения Анголы)
  const slideDot = chart.legend?.slide ? 1.35 : 0;
  // пункты боковой легенды слайда делят рамку по высоте, как у PowerPoint
  const slideSide = Boolean(chart.legend?.slide)
    && (chart.legend?.pos === 'r' || chart.legend?.pos === 'l');
  const isStacked = chart.grouping === 'stacked' || chart.grouping === 'percentStacked';
  const horizontal = chart.barDir === 'bar';
  const lineLegendBox = chart.kind === 'line' ? chart.legend?.box : null;
  // Легенда круговых стоит в боксе шаблона (расширенном под длинные имена),
  // а не «как получится» справа: иначе веб и выгрузка расходятся.
  const isPie = chart.kind === 'doughnut' || chart.kind === 'pie';
  const pieLegendNames = isPie ? toSlices(chart).map((slice) => slice.name) : null;
  // на слайде — колонками по три в рамке шаблона, как у PowerPoint
  // (slidePieLegend; пометку grid ставит slideChart)
  const pieGrid = isPie && chart.legend?.box && chart.legend.grid
    ? slidePieLegend(pieLegendNames, chart.legend.box.w * width, legendFont?.sz || 8)
    : null;
  // рамка сетки — под ровно столько колонок, как у PowerPoint в выгрузке
  const pieGridBox = pieGrid
    ? slidePieGridBox(pieLegendNames, chart.legend.box.w * width, pieGrid.fontSize, pieGrid.columns)
    : null;
  // на слайде в высокой рамке — одна колонка в кегле шаблона с переносом
  // длинных названий по ширине рамки (пометку wrap ставит slideChart)
  const pieWrap = isPie && Boolean(chart.legend?.box) && Boolean(chart.legend.wrap);
  const pieLegendBox = isPie && chart.legend?.box
    ? (pieGrid || pieWrap
      ? chart.legend.box
      : fitLegendBox(pieLegendNames, chart.legend.box, legendFont?.sz || 8, width))
    : null;
  // кегль подбирается той же формулой, что и в выгрузке: у длинных названий
  // («Брит. Виргинские о-ва») он уменьшается, чтобы имя встало в строку
  const pieLegendFont = pieGrid ? pieGrid.fontSize : pieWrap ? (legendFont?.sz || 8) : pieLegendBox
    ? legendLayout(
      pieLegendNames.map(
        (name) => (LEGEND_MARKER + GLYPH_WIDTH * String(name).length) * (legendFont?.sz || 8)
      ),
      { w: pieLegendBox.w * width, h: pieLegendBox.h * height },
      legendFont?.sz || 8,
      true
    ).fontSize
    : null;

  // Вертикальные столбцы: область построения берётся из ручной рамки
  // шаблона, а не оценивается по ширине осей. Иначе столбцы выходят другой
  // ширины и подписи-итоги, посчитанные по рамке, не попадают на вершины.
  // Комбинированная диаграмма: столбцы на левой оси, линия — на правой
  // (медианный возраст в блоке населения).
  // у treemap рядов нет вовсе, поэтому список берётся с запасом
  const lineSeries = (chart.series || []).filter((series) => series.kind === 'line');
  const barSeries = (chart.series || []).filter((series) => series.kind !== 'line');
  const combined = lineSeries.length > 0 && barSeries.length > 0;
  // «Единицы отображения» PowerPoint: подписи делятся, данные остаются
  const dispUnit = chart.axis?.valDispUnit || 1;

  const columnPlot = chart.barDir !== 'bar' && chart.plot ? {
    left: Math.round(chart.plot.x * width),
    top: Math.round(chart.plot.y * height),
    bottom: Math.round((1 - chart.plot.y - chart.plot.h) * height),
    width: chart.plot.w * width,
  } : null;
  // PowerPoint выводит метки оси за левый край области построения, браузер
  // же обрезает их по ширине оси: если шаблонной полосы не хватает,
  // отдаём под метки ровно столько, сколько им нужно
  if (columnPlot) {
    const axisFormat = makeFormatter(chart.valNumFmt || chart.axis?.valFormat);
    const stacked = chart.grouping === 'stacked' || chart.grouping === 'percentStacked';
    const scale = niceScale(scaleValues(chart, stacked), chart.axis || {});
    // ширину меряем по делениям шкалы: «100%» длиннее любого значения ряда
    const longest = (scale?.ticks || []).reduce(
      (max, tick) => Math.max(max, String(axisFormat(tick) ?? '').length), 0
    );
    const fontSize = chart.axis?.valFont?.sz || chart.font?.sz || 8;
    columnPlot.left = Math.max(
      columnPlot.left,
      // цифры и «%» в Arial шире средней буквы, поэтому запас щедрый
      Math.ceil(GLYPH_WIDTH * fontSize * longest) + 10
    );
    // повёрнутые на 90° подписи категорий (годы ВВП на слайде): PowerPoint
    // поднимает низ области построения, чтобы они целиком встали над краем
    // рамки, а не легли на подпись источника (рендер выгрузки)
    if (chart.axis?.catRot) {
      const catSize = chart.axis?.catFont?.sz || 8;
      const longestCat = Math.max(0, ...(chart.categories || [])
        .map((name) => textWidth(name, catSize)));
      const labelBand = Math.ceil(longestCat + catSize * 0.5 + 2);
      // У столбиков, если подписи в шаблонную полосу не влезают, PowerPoint
      // ручную рамку не соблюдает, а раскладывает низ сам: под осью длина
      // подписи плюс ~2 кегля (добыча Лесото: рамка 20 px, в рендере
      // выгрузки ось на 33 px выше низа графика). Влезают – рамка как есть
      // (Эсватини 38 px; Чад и Южный Судан – рамка import_gdp, 32 px).
      // Линейный график ВВП на слайде – прежним правилом.
      const relaid = chart.kind !== 'line' && columnPlot.bottom < labelBand
        ? Math.ceil(longestCat + catSize * 2)
        : labelBand;
      columnPlot.bottom = Math.max(columnPlot.bottom, relaid);
    }
  }

  // Легенда вертикальных столбцов рисуется оверлеем: компонент recharts
  // резервирует под себя ширину внутри графика, из-за чего область
  // построения становится у́же шаблонной и столбцы сужаются.
  const columnLegendBox = columnPlot && chart.legend && chart.legend.pos === 'r'
    ? (chart.legend.box
      // рамка легенды задана в шаблоне — она у́же места справа от графика
      ? {
        left: chart.legend.box.x * width,
        top: chart.legend.box.y * height,
        width: chart.legend.box.w * width,
        height: chart.legend.box.h * height,
      }
      : {
        left: (chart.plot.x + chart.plot.w) * width + 6,
        top: columnPlot.top,
        width: Math.max(width - (chart.plot.x + chart.plot.w) * width - 6, 10),
        height: chart.plot.h * height,
      })
    : null;

  // кегль ужимается той же формулой, что в выгрузках: длинные имена
  // продуктов («Прочие растительные масла») переносятся на несколько
  // строк, и без ужимки нижние пункты вылезали за бокс — PowerPoint
  // такие режет, и веб расходился с выгрузкой
  const columnLegendNames = columnLegendBox
    ? legendPayload(chart, isStacked).map((entry) => String(entry.value))
    : null;
  const columnLegendFont = columnLegendBox
    ? legendLayout(
      columnLegendNames.map(
        (name) => (LEGEND_MARKER + GLYPH_WIDTH * name.length) * (legendFont?.sz || 8)
      ),
      { w: columnLegendBox.width, h: columnLegendBox.height },
      legendFont?.sz || 8,
      false,
      columnLegendNames
    ).fontSize
    : null;

  // Столбцы с линией (население с медианным возрастом): значки легенды у
  // PowerPoint — широкие полоски, у линии — отрезок; подписи от этого
  // переносятся раньше. На слайде веб рисует так же.
  const wideKeys = slideSide && (chart.series || []).some((series) => series.kind === 'line');
  const columnLegendOverlay = columnLegendBox && (
    <div
      className={`sheet-chart__pie-legend-overlay${slideSide
        ? ' sheet-chart__pie-legend-overlay_ppt sheet-chart__pie-legend-overlay_wrap' : ''}`}
      style={{
        left: columnLegendBox.left,
        top: columnLegendBox.top,
        width: columnLegendBox.width,
        height: columnLegendBox.height,
        fontSize: clampLegend(columnLegendFont),
        color: legendFont?.color || '#595959',
        // на слайде пункты — равными долями рамки, по середине своей доли,
        // как у PowerPoint (пункт в две строки выходит за долю)
        ...(slideSide ? {
          gridTemplateRows: `repeat(${legendPayload(chart, isStacked).length}, 1fr)`,
          alignContent: 'stretch',
        } : {}),
      }}
    >
      {legendPayload(chart, isStacked).map((entry) => (
        <span
          style={slideSide ? { alignSelf: 'center' } : undefined}
          key={entry.id || entry.value}
          className={`sheet-chart__pie-legend-item sheet-chart__pie-legend-item_wrap${
            wideKeys ? ' sheet-chart__pie-legend-item_wide' : ''}${
            wideKeys && entry.kind === 'line' ? ' sheet-chart__pie-legend-item_line' : ''}`}
        >
          <i style={{ background: entry.color }} />
          <span>{entry.value}</span>
        </span>
      ))}
    </div>
  );

  // Легенда PowerPoint: положение, кегль и цвет как в оригинале.
  // У накопительных диаграмм порядок в легенде обратный порядку рядов.
  // Для линейного графика применяем manualLayout из PPTX: легенда специально
  // размещена поверх правой части области построения.
  const legend = chart.legend && !lineLegendBox && !pieLegendBox && !columnLegendBox && !(
    horizontal && chart.legend?.box && chart.legend.box.y < 0.5
  ) && (
    <Legend
      layout={chart.legend.pos === 'r' || chart.legend.pos === 'l'
        ? 'vertical' : 'horizontal'}
      align={
        ({ r: 'right', l: 'left', t: 'center', b: 'center' }[chart.legend.pos] || 'center')
      }
      verticalAlign={({ t: 'top', b: 'bottom' }[chart.legend.pos] || 'middle')}
      iconSize={legendFont?.sz || 7}
      formatter={(value) => (
        <span style={{ color: legendFont?.color || '#595959' }}>{value}</span>
      )}
      payload={legendPayload(chart, isStacked)}
      wrapperStyle={{
        fontSize: clampLegend(legendFont?.sz || 8),
        fontFamily: 'Arial',
        lineHeight: 1.35,
      }}
    />
  );

  const legendColumns = chart.legend?.columnWidths;
  const pptBasis = pptLegend && pptLegend.mode === 'grid'
    ? `calc(100% / ${pptLegend.columns})`
    : 'auto';
  const barLegendOverlay = barLegendBox && (
    <div
      ref={legendRef}
      className={pptLegend
        ? `sheet-chart__bar-legend-overlay sheet-chart__bar-legend-overlay_ppt sheet-chart__bar-legend-overlay_${pptLegend.mode}${
          slideSide ? ' sheet-chart__bar-legend-overlay_side' : ''}`
        : 'sheet-chart__bar-legend-overlay'}
      style={{
        display: legendColumns ? 'block' : undefined,
        left: barLegendBox.x * width,
        top: barLegendBox.y * height,
        width: barLegendBox.w * width,
        height: barLegendBox.h * height,
        fontSize: clampLegend(pptLegend ? (legendFont?.sz || 8) : barLegend.fontSize),
        color: legendFont?.color || '#595959',
        alignContent: pptLegend?.distributeRows ? 'space-around' : undefined,
        // в строку пункты идут по своей ширине, колонками — поровну
        '--legend-basis': pptLegend
          ? pptBasis
          : (barLegend.inline ? 'auto' : `calc(100% / ${barLegend.columns})`),
        '--legend-indent': pptLegend?.indent ? `${pptLegend.indent}px` : undefined,
        gap: pptLegend || !barLegend.inline ? 0 : `0 ${barLegend.fontSize * 0.5}px`,
      }}
    >
      {barLegendEntries.map((entry, index) => (
        <span key={entry.id || entry.value} className="sheet-chart__bar-legend-item"
          style={legendColumns ? { position: 'absolute', top: 0, height: '100%', alignItems: 'center',
            left: `${legendColumns.slice(0, index).reduce((total, part) => total + part, 0) * 100}%`,
            width: `${legendColumns[index] * 100}%` } : undefined}>
          <i style={{ background: entry.color }} />
          <span>{entry.value}</span>
        </span>
      ))}
    </div>
  );

  const pieLegendOverlay = pieLegendBox && (
    <div
      className={`sheet-chart__pie-legend-overlay sheet-chart__pie-legend-overlay_ppt${
        pieWrap ? ' sheet-chart__pie-legend-overlay_wrap' : ''}`}
      style={{
        left: pieLegendBox.x * width,
        top: pieLegendBox.y * height,
        width: pieGridBox ? pieGridBox.width : pieLegendBox.w * width,
        height: pieLegendBox.h * height,
        fontSize: clampLegend(pieLegendFont),
        color: legendFont?.color || '#595959',
        ...(pieGrid ? {
          gridTemplateColumns: `repeat(${pieGrid.columns}, 1fr)`,
          gridTemplateRows: `repeat(${SLIDE_LEGEND_ROWS}, 1fr)`,
          gridAutoFlow: 'row',
          justifyContent: 'stretch',
          alignContent: 'stretch',
        } : {}),
      }}
    >
      {legendPayload(chart, isStacked).map((entry) => (
        <span
          key={entry.id || entry.value}
          className="sheet-chart__pie-legend-item"
          style={pieGridBox && pieGridBox.indent ? { paddingLeft: pieGridBox.indent } : undefined}
        >
          <i style={{ background: entry.color }} />
          <span>{entry.value}</span>
        </span>
      ))}
    </div>
  );

  // Manual layout легенды в PPTX — это свободно расположенный объект поверх
  // области построения. Если оставить его компонентом Recharts Legend,
  // библиотека резервирует под него ширину слева и сжимает сам график.
  const lineLegendOverlay = lineLegendBox && (
    <div
      className="sheet-chart__line-legend-overlay"
      style={{
        left: lineLegendBox.x * width,
        top: lineLegendBox.y * height,
        width: lineLegendBox.w * width,
        height: lineLegendBox.h * height,
      }}
    >
      <PowerPointLineLegend
        payload={legendPayload(chart, isStacked)}
        font={legendFont}
        row={lineLegendBox.w > 0.5}
        box={{ w: lineLegendBox.w * width, h: lineLegendBox.h * height }}
        spread={Boolean(chart.legend?.slide)}
        clamp={clampLegend}
      />
    </div>
  );

  if (chart.kind === 'treemap') {
    // плитки раскладываются в рамке с полем — так же их вписывает PowerPoint
    const { groups, cells } = layoutTreemap(
      chart.nodes, width - inset * 2, height - inset * 2, chart.parentLabel, chart.econSharePrecision
    );
    if (!cells.length) {
      return (
        <svg
          className="sheet-chart sheet-chart_treemap"
          width={width}
          height={height}
          role="img"
          aria-label={chart.emptyLabel || 'Нет отраслевых данных'}
        >
          <rect width={width} height={height} fill="transparent" />
          <text
            x={width / 2}
            y={height / 2}
            textAnchor="middle"
            dominantBaseline="middle"
            fill="#6D7D88"
            fontFamily="Arial"
            fontSize={9}
          >
            {/* Подпись диаграммы без данных. */}
            {chart.emptyLabel || 'Нет отраслевых данных'}
          </text>
        </svg>
      );
    }
    // Подписи ячеек на слайде рисуются отдельным слоем поверх всех ячеек.
    const slideCellLabel = (cell, index) => {
      const slideLabels = chart.cellLabels;
      const color = cell.color || '#80B5DC';
      // структура экономики: «Название, NN%» по словам, по центру ячейки
      // внизу (treemapWordLabel; та же подпись в выгрузке)
      if (slideLabels.words) {
        const label = treemapWordLabel(cell, slideLabels);
        if (!label) return null;
        // вертикальная — по центру ячейки, снизу вверх (поворот на −90°)
        if (label.vertical) {
          const cx = cell.rect.x + cell.rect.w / 2;
          const cy = cell.rect.y + cell.rect.h / 2;
          const first = cy - (label.lines.length * label.step) / 2;
          return (
            <text
              key={`label-${index}`}
              className="sheet-chart__treemap-label"
              fill={readableTextColor(color)}
              fontFamily="Arial"
              fontSize={label.fontSize}
              fontWeight={400}
              textAnchor="middle"
              transform={`rotate(-90 ${cx} ${cy})`}
            >
              {label.lines.map((line, lineIndex) => (
                <tspan key={lineIndex} x={cx} y={first + lineIndex * label.step + label.step * 0.8}>
                  {line}
                </tspan>
              ))}
            </text>
          );
        }
        const top = cell.rect.y + cell.rect.h - slideLabels.padY - label.lines.length * label.step;
        return (
          <text
            key={`label-${index}`}
            className="sheet-chart__treemap-label"
            fill={readableTextColor(color)}
            fontFamily="Arial"
            fontSize={label.fontSize}
            fontWeight={400}
            textAnchor="middle"
          >
            {label.lines.map((line, lineIndex) => (
              <tspan
                key={lineIndex}
                x={cell.rect.x + cell.rect.w / 2}
                y={top + lineIndex * label.step + label.step * 0.8}
              >
                {line}
              </tspan>
            ))}
          </text>
        );
      }
      const cellHeight = Math.max(cell.rect.h, 0);
      const fontSize = slideLabels.fontSize;
      const lines = [...String(cell.name).trim().split(/\s+/), treemapPercent(cell.value, cell.sharePrecision)];
      const widest = Math.max(...lines.map((line) => textWidth(line, fontSize)));
      // ячейка у правого края мозаики: подпись, как у PowerPoint, может
      // выйти в пустое поле справа (у Малави «Индия» в узкой полосе)
      const contentRight = width - inset * 2;
      // группа отстоит от края на 0,75 px (layoutTreemap) — допуск 2 px
      const atRight = cell.rect.x + cell.rect.w >= contentRight - 2;
      const clipId = `treemap-label-${treemapUid}-${index}`;
      // узкая ячейка: с отступом слева подпись упиралась в правый край
      // (у Малави «Индия») — тогда она встаёт по центру ячейки, поля
      // слева и справа поровну
      const left = widest + slideLabels.padLeft * 2 > cell.rect.w
        ? Math.max((cell.rect.w - widest) / 2, 0.5)
        : slideLabels.padLeft;
      return (
        <g key={`label-${index}`}>
          <defs>
            <clipPath id={clipId}>
              <rect
                x={cell.rect.x + 1}
                y={cell.rect.y + 1}
                width={Math.max((atRight ? contentRight + inset : cell.rect.x + cell.rect.w)
                  - cell.rect.x - 2, 0)}
                height={Math.max(cellHeight - 2, 0)}
              />
            </clipPath>
          </defs>
          <text
            className="sheet-chart__treemap-label"
            x={cell.rect.x + left}
            y={cell.rect.y + cellHeight - slideLabels.padBottom
              - (lines.length - 1) * slideLabels.step}
            fill={readableTextColor(color)}
            fontFamily="Arial"
            fontSize={fontSize}
            fontWeight={400}
            // раскладка ячеек у веба и PowerPoint местами разная (у PowerPoint
            // своя, не squarify): слово шире ячейки обрезается её краем, а не
            // ложится на подпись соседа
            clipPath={`url(#${clipId})`}
          >
            {lines.map((line, lineIndex) => (
              <tspan
                key={lineIndex}
                x={cell.rect.x + left + widest / 2}
                textAnchor="middle"
                dy={lineIndex === 0 ? 0 : slideLabels.step}
              >
                {line}
              </tspan>
            ))}
          </text>
        </g>
      );
    };
    return (
      <svg
        className="sheet-chart sheet-chart_treemap"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Структура ВВП по отраслям"
      >
        <g transform={inset ? `translate(${inset}, ${inset})` : undefined}>
          {groups.map((group) => (
            <g key={`group-${group.name}`}>
              <rect
                x={group.rect.x}
                y={group.rect.y}
                width={group.rect.w}
                height={group.rect.h}
                fill="transparent"
                stroke="none"
              />
              {group.headerHeight > 0 && (
                <text
                  x={group.rect.x + 4}
                  y={group.rect.y + group.headerHeight - 3.5}
                  fill="#4190CB"
                  fontFamily="Arial"
                  fontSize={treemapGroupFontSize(group)}
                  fontWeight={400}
                >
                  {group.name}
                </text>
              )}
            </g>
          ))}

          {cells.map((cell, index) => {
            const color = cell.color || '#80B5DC';
            const presentation = treemapCellPresentation(cell);
            const { cellWidth, cellHeight, percent } = presentation;
            // на слайде подписи рисуются отдельным слоем поверх ячеек
            // (slideCellLabel): название по словам и доля, блок внизу слева
            const slideLabels = chart.cellLabels || null;
            const manual = chart.manualTreemap === true;
            const labelPad = manual ? 3 : 4.5;
            const clipPad = manual ? 3 : 1;
            const { fontSize, lines } = presentation;
            const clipId = `treemap-${treemapUid}-${index}`;

            return (
              <g key={`${cell.group || 'root'}-${cell.name}-${index}`}>
                <title>
                  {`${cell.group ? `${cell.group} / ` : ''}${cell.name}: ${percent}`}
                </title>
                <defs>
                  <clipPath id={clipId}>
                    <rect
                      x={cell.rect.x + clipPad}
                      y={cell.rect.y + clipPad}
                      width={Math.max(cellWidth - clipPad * 2, 0)}
                      height={Math.max(cellHeight - clipPad * 2, 0)}
                    />
                  </clipPath>
                </defs>
                {/* у «Структуры экономики» ячейки разделены белой линией,
                    как у PowerPoint (и в выгрузке, exportSlide.js) */}
                <rect
                  x={cell.rect.x}
                  y={cell.rect.y}
                  width={cellWidth}
                  height={cellHeight}
                  fill={color}
                  stroke={manual || (slideLabels && slideLabels.words) ? '#FFFFFF' : 'none'}
                  strokeWidth={chart.cellStroke ?? (manual ? 0.75 : (slideLabels && slideLabels.words ? TREEMAP_CELL_LINE : undefined))}
                />
                {!slideLabels && lines.length > 0 && (
                  <text
                    className="sheet-chart__treemap-label"
                    x={cell.rect.x + labelPad}
                    y={cell.rect.y + (manual ? 3 : 4) + fontSize}
                    fill={manual ? '#FFFFFF' : readableTextColor(color)}
                    fontFamily="Arial"
                    fontSize={fontSize}
                    fontWeight={400}
                    clipPath={`url(#${clipId})`}
                  >
                    {lines.map((line, lineIndex) => (
                      <tspan
                        key={lineIndex}
                        x={cell.rect.x + labelPad}
                        dy={lineIndex === 0 ? 0 : fontSize * 1.12}
                        fontWeight={400}
                      >
                        {line}
                      </tspan>
                    ))}
                  </text>
                )}
              </g>
            );
          })}
          {chart.cellLabels && cells.map(slideCellLabel)}
        </g>
      </svg>
    );
  }

  if (chart.kind === 'doughnut' || chart.kind === 'pie') {
    const slices = toSlices(chart);
    const labels = chart.series[0]?.labels || chart.labels;
    const total = slices.reduce((sum, slice) => sum + (slice.value || 0), 0);
    // Кольцо вписывается в область построения из шаблона — так его строит
    // и PowerPoint. Без этого веб рисовал бублик по всей рамке и он выходил
    // крупнее, чем в выгрузке.
    const plot = chart.plot;
    const pieBox = plot ? {
      cx: (plot.x + plot.w / 2) * width,
      cy: (plot.y + plot.h / 2) * height,
      size: Math.min(plot.w * width, plot.h * height),
    } : null;
    const outer = pieBox
      ? pieBox.size / 2
      : Math.min(width, height) / 2 - (hasLabels(labels) ? 16 : 0);
    const inner = chart.kind === 'doughnut' ? (outer * (chart.holeSize || 50)) / 100 : 0;

    // Подписи выносятся за кольцо. Доли не больше 3% не подписываются:
    // их подписи неизбежно наезжали бы друг на друга. Занятые места
    // запоминаются, и подпись, попавшая на соседнюю, сдвигается дальше
    // по окружности — цифры не пересекаются ни между собой, ни с кольцом.
    const placedLabels = [];
    // легенда — тоже занятое место: у Мадагаскара «36%» въезжало в неё
    if (pieLegendBox || chart.legend?.box) {
      const box = pieLegendBox || chart.legend.box;
      placedLabels.push({
        left: box.x * width - 2,
        right: (box.x + box.w) * width + 2,
        top: box.y * height - 2,
        bottom: (box.y + box.h) * height + 2,
      });
    }
    // Авторская диаграмма из шаблона: подписи расставлены руками,
    // сдвиг хранится долями рамки — ставим их туда, где их поставил автор,
    // а не на окружность. Так же поступают обе выгрузки.
    const manualOffset = (index) => (chart.keepLabelOffsets
      ? labels?.points?.[index] : null);
    const sliceLines = slices.map((slice, index) => {
      const share = total ? slice.value / total : 0;
      if (share <= PIE_LABEL_MIN_SHARE + 1e-9) return null;
      return labelText({
        labels: {
          ...labels,
          numFmt: labels?.numFmt || chart.series[0]?.format || chart.axis?.valFormat,
        },
        category: slice.name,
        value: slice.value,
        percent: share,
        index,
      }) || null;
    });
    // общая раскладка подписей кольца (sheetChart.js, layoutPieLabels): та же
    // и в выгрузке; авторские ручные сдвиги (keepLabelOffsets) — как были
    const positions = hasLabels(labels) && chart.pieLabelPosition !== 'ctr' ? layoutPieLabels({
      values: slices.map((slice) => slice.value),
      lines: sliceLines.map((list, index) => (manualOffset(index) ? null : list)),
      font: labels?.font || {},
      width,
      height,
      cx: pieBox ? pieBox.cx : width / 2,
      cy: pieBox ? pieBox.cy : height / 2,
      outer,
      avoid: [...placedLabels, ...avoid],
    }) : [];
    const renderLabel = ({ cx, cy, midAngle, outerRadius, index }) => {
      const lines = sliceLines[index];
      if (!lines) return null;

      const radian = -midAngle * (Math.PI / 180);

      if (chart.pieLabelPosition === 'ctr') {
        const middle = (outerRadius + inner) / 2;
        return (
          <LabelLines
            x={cx + Math.cos(radian) * middle}
            y={cy + Math.sin(radian) * middle}
            lines={lines}
            font={labels?.points?.[index]?.font || labels?.font}
            anchor="middle"
            centered
          />
        );
      }

      // ручной сдвиг автора: отсчитывается от середины кольца, как в PowerPoint
      const manual = manualOffset(index);
      if (manual && (manual.dx !== undefined || manual.dy !== undefined)) {
        const middle = (outerRadius + inner) / 2;
        return (
          <LabelLines
            x={cx + Math.cos(radian) * middle + (manual.dx || 0) * width}
            y={cy + Math.sin(radian) * middle + (manual.dy || 0) * height}
            lines={lines}
            font={labels?.points?.[index]?.font || labels?.font}
            anchor="middle"
            centered
          />
        );
      }

      const position = positions[index];
      if (!position) return null;
      const { x, y } = position;

      return (
        <LabelLines
          x={x}
          y={y}
          lines={lines}
          font={labels?.points?.[index]?.font || labels?.font}
          anchor="middle"
          centered
        />
      );
    };

    return (
      <div className="sheet-chart__pie-wrap" style={{ width, height }}>
        {pieLegendOverlay}
        {/* без полей recharts (по 5 px): центр кольца — ровно центр ручной
            рамки, как у PowerPoint; с полями кольцо уезжало на 5 px вправо
            и вниз от подписи «Всего…», стоящей по шаблону */}
        <PieChart width={width} height={height} margin={pieBox ? NO_MARGIN : undefined}>
          {legend}
          <Pie
            data={slices}
            dataKey="value"
            nameKey="name"
            cx={pieBox ? pieBox.cx : '50%'}
            cy={pieBox ? pieBox.cy : '50%'}
            innerRadius={inner}
            outerRadius={outer}
            startAngle={90}
            endAngle={-270}
            isAnimationActive={false}
            stroke="none"
            label={hasLabels(labels) ? renderLabel : false}
            labelLine={false}
          >
            {slices.map((slice) => (
              <Cell key={slice.name} fill={slice.color} />
            ))}
          </Pie>
        </PieChart>
      </div>
    );
  }

  // Формат подписи. «General» в PowerPoint означает «как в исходной таблице»,
  // сам по себе он ничего не форматирует: с ним доля 0,042 превращается в «0»
  // вместо «4,2%». В таком случае берём формат соседнего ряда, где он задан
  // явно, и только потом формат оси.
  const explicitFormat = chart.series
    .map((item) => item.format)
    .find((fmt) => fmt && fmt !== 'General');

  const labelFormat = (series) => {
    const own = series.format && series.format !== 'General' ? series.format : null;
    return own || explicitFormat || chart.axis?.valFormat;
  };

  // Расстановка подписей у линий.
  //
  // На одном графике подписи легко наезжают друг на друга и на ось значений:
  // ряды идут близко, а на стыке факта и прогноза точки просто совпадают.
  // Поэтому для каждой подписи перебираем места вокруг точки — сверху, снизу,
  // по бокам, по диагоналям — и берём первое, которое влезает в поле графика
  // и не пересекается с уже поставленными. Порядок мест повторяет привычку
  // PowerPoint: сначала над точкой, потом под ней.
  //
  // Место каждой подписи запоминается по её точке: recharts дёргает отрисовку
  // подписи несколько раз за проход, и без этого повторный вызов видел бы
  // место занятым самим собой и уводил подпись в сторону.
  const placed = [];
  const chosen = new Map();

  const PAD = 3;
  const plotBounds = {
    left: (chart.axis?.valVisible === false ? 0 : 26) + PAD,
    right: width - PAD,
    top: PAD,
    bottom: height - 16,
  };

  const overlaps = (a, b) => !(a.x + a.w <= b.x || b.x + b.w <= a.x
    || a.y + a.h <= b.y || b.y + b.h <= a.y);

  const insideBounds = (r) => r.x >= plotBounds.left && r.x + r.w <= plotBounds.right
    && r.y >= plotBounds.top && r.y + r.h <= plotBounds.bottom;

  // Место подписи: прямоугольник и точка привязки текста.
  const placement = (px, py, w, h) => [
    { x: px - w / 2, y: py - PAD - h, anchor: 'middle' },          // над точкой
    { x: px - w / 2, y: py + PAD, anchor: 'middle' },              // под точкой
    { x: px + PAD, y: py - h / 2, anchor: 'start' },               // справа
    { x: px - PAD - w, y: py - h / 2, anchor: 'end' },             // слева
    { x: px + PAD, y: py - PAD - h, anchor: 'start' },             // справа сверху
    { x: px - PAD - w, y: py - PAD - h, anchor: 'end' },           // слева сверху
    { x: px + PAD, y: py + PAD, anchor: 'start' },                 // справа снизу
    { x: px - PAD - w, y: py + PAD, anchor: 'end' },               // слева снизу
  ];

  const putLabel = (key, px, py, lines, font, position) => {
    const known = chosen.get(key);
    if (known) return known;

    const size = font?.sz || DEFAULT_LABEL_SIZE;
    const longest = Math.max(...lines.map((line) => String(line).length));
    const w = longest * size * 0.55;
    const h = lines.length * size * 1.2;

    const spots = placement(px, py, w, h);
    if (position === 'b') [spots[0], spots[1]] = [spots[1], spots[0]];
    const free = spots.find((spot) => {
      const rect = { x: spot.x, y: spot.y, w, h };
      return insideBounds(rect) && !placed.some((other) => overlaps(rect, other));
    });

    // ничего не подошло — ставим над точкой, как в PowerPoint по умолчанию
    const spot = free || spots[0];
    placed.push({ x: spot.x, y: spot.y, w, h });

    const anchorX = spot.anchor === 'middle' ? spot.x + w / 2
      : (spot.anchor === 'start' ? spot.x : spot.x + w);
    const result = { x: anchorX, y: spot.y + size, anchor: spot.anchor };
    chosen.set(key, result);
    return result;
  };

  // Стык факта и прогноза: в этом году у рядов одно и то же значение,
  // и подпись задваивается. Оставляем её только у первого ряда — проверяем
  // по данным, а не по ходу отрисовки, чтобы результат не зависел от того,
  // сколько раз recharts перерисует подпись.
  const isDuplicateLabel = (seriesIndex, index, value) =>
    chart.series.some((other, i) => i < seriesIndex
      && hasLabels(other.labels)
      && other.values[index] === value);

  // Подписи столбцов и точек линии: значение из ряда плюс ручной сдвиг.
  const renderSeriesLabels = (series, seriesIndex) => {
    if (!hasLabels(series.labels)) return null;
    return (
      <LabelList
        dataKey={seriesKey(seriesIndex)}
        content={(props) => {
          const { x, y, width: barWidth, height: barHeight, value, index } = props;

          // пропуск в ряду (прогноз начинается не с первого года) —
          // подписи быть не должно, иначе на разрыве рисуется ноль
          if (value === null || value === undefined) return null;

          // recharts отдаёт индекс отображаемой строки, а категории,
          // точечные правки и шрифты подписей нумеруются по порядку данных.
          // У горизонтальных полос строки развёрнуты (категории идут снизу
          // вверх, как в PowerPoint), поэтому индекс возвращается к данным.
          const dataIndex = horizontal ? rows.length - 1 - index : index;

          const lines = labelText({
            // формат подписи не задан — берётся формат оси, как в PowerPoint
            labels: {
              ...series.labels,
              numFmt: series.labels.numFmt || labelFormat(series),
            },
            category: chart.categories?.[dataIndex],
            // «единицы отображения» делят и подписи точек: в блоке
            // населения ось подписана миллионами, данные лежат тысячами
            value: series.kind === 'line' ? value : value / dispUnit,
            seriesName: series.name,
            index: dataIndex,
          });
          if (!lines) return null;

          // у полосы генерации на слайде доли 3% и меньше не подписываются
          // (slideChart → labelMaxHidden; то же в выгрузке)
          if (isStacked && chart.labelMaxHidden !== undefined) {
            const total = chart.series.reduce(
              (sum, item) => sum + (Number(item.values?.[dataIndex]) || 0), 0
            );
            if (total && hiddenShareLabel(value / total, chart.labelMaxHidden)) return null;
          }

          // дедупликация нужна только линиям — на стыке факта и прогноза
          // значение совпадает. В накопительной полосе одинаковые доли
          // (уголь и ГЭС по 37%) — это разные сегменты со своими подписями.
          if (chart.kind === 'line' && !series.labels.points?.[dataIndex]?.showVal
            && isDuplicateLabel(seriesIndex, index, value)) return null;

          // У линий подпись ставится в свободное место вокруг точки,
          // у столбчатых — как в PowerPoint, от края столбца.
          if (chart.kind === 'line') {
            const font = series.labels.points?.[index]?.font || series.labels.font;
            const { dx: ox, dy: oy } = labelOffset(series.labels, index, width, height);
            const position = series.labels.points?.[dataIndex]?.position;
            if (chart.keepAuthoredGrowthLabels && position) {
              const gap = position === 't' ? -GROWTH_LABEL_CENTER_GAP : GROWTH_LABEL_CENTER_GAP;
              return <LabelLines x={x + ox} y={y + gap + oy} lines={lines} font={font} centered />;
            }
            const spot = putLabel(`${seriesIndex}:${index}`, x + ox, y + oy, lines, font, position);
            return (
              <LabelLines x={spot.x} y={spot.y} lines={lines} font={font} anchor={spot.anchor} />
            );
          }

          const { dx, dy } = labelOffset(series.labels, dataIndex, width, height);
          const inside = series.labels.position === 'ctr'
            || series.labels.position === 'inEnd'
            || isStacked;

          // подпись внутри сегмента, который её уже, не рисуется: у долей
          // в пару процентов проценты соседей налезали бы друг на друга
          const segment = horizontal ? barWidth : barHeight;
          const labelFont = series.labels.points?.[dataIndex]?.font || series.labels.font;
          const fontSize = series.labels.font?.sz || DEFAULT_LABEL_SIZE;
          const fitSize = Number.isFinite(chart.segmentLabelPadding) ? labelFont?.sz || fontSize : fontSize;
          if (inside && isStacked
            && !fitsInsideSegment(segment || 0, lines[0], fitSize, chart.segmentLabelPadding, labelFont?.b)) return null;
          // outEnd у горизонтальной полосы — подпись СПРАВА от столбика,
          // за его краем, как это рисует PowerPoint (блок «Ресурсы»)
          const cx = horizontal && !inside
            ? x + (barWidth || 0) + 4 + dx
            : x + (barWidth || 0) / 2 + dx;
          const cy = inside || horizontal
            ? y + (barHeight || 0) / 2 + (series.labels.font?.sz || DEFAULT_LABEL_SIZE) / 3 + dy
            : y - 4 + dy;

          return (
            <LabelLines
              x={cx}
              y={cy}
              lines={lines}
              font={labelFont}
              anchor={horizontal && !inside ? 'start' : 'middle'}
            />
          );
        }}
      />
    );
  };

  // Отступы области построения, если заданы (блок «Ресурсы»): полосы должны
  // лечь в ту же сетку, по которой расставлены надписи мест.
  // Под подписи категорий отводим столько же, сколько отвёл PowerPoint:
  // если в шаблоне задана ручная рамка области построения — ровно её отступ,
  // иначе столько, сколько просит самая длинная подпись (так PowerPoint
  // размещает ось сам), но не больше 45% ширины графика.
  // При ручной рамке длинная подпись не режется: PowerPoint сдвигает левый
  // край полос под неё, а не помещающуюся переносит (categoryAxisPlan).
  // У «Ресурсов» (plotInsets, внешние группы) полосы держат сетку надписей.
  const categoryPlan = horizontal && (chart.plot?.x || chart.fullCategoryLabels) && chart.axis?.catVisible !== false
    && !chart.plotInsets && !chart.categoriesOuter
    ? categoryAxisPlan(chart.categories, {
      width,
      fontSize: catTick.fontSize,
      fontFamily: catTick.fontFamily,
      manualLeft: (chart.plot?.x || 0) * width,
      fullLabels: chart.fullCategoryLabels,
      labelInset: chart.categoryLabelInset,
      band: ((chart.plot?.h || 0.85) * height) / Math.max((chart.categories || []).length, 1),
    })
    : null;
  const categoryWidth = categoryPlan
    ? Math.round(categoryPlan.left)
    : chart.plot?.x
    ? Math.round(chart.plot.x * width)
    : Math.min(
      Math.round(width * 0.45),
      Math.round(GLYPH_WIDTH * (catTick.fontSize || 8) * (chart.categories || [])
        .reduce((max, name) => Math.max(max, String(name).length), 0)) + 10
    );

  // Ручная рамка области построения в шаблоне задана как inner: в ней лежат
  // только полосы, а подписи осей стоят снаружи (замерено по выгрузке
  // PowerPoint). У горизонтальных диаграмм она даёт поля графика целиком —
  // иначе полосы выходили тоньше и выше, чем в PowerPoint, и не совпадали
  // с колонками километров и объёмов, которые стоят по той же рамке.
  const insets = chart.plotInsets || (chart.barDir === 'bar' && chart.plot ? {
    top: chart.plot.y * height,
    bottom: (1 - chart.plot.y - chart.plot.h) * height,
    left: categoryPlan ? categoryPlan.left : chart.plot.x * width,
    right: (1 - chart.plot.x - chart.plot.w) * width,
  } : null);
  // Под подписи оси значений у горизонтальных полос отведена полоса
  // ручной рамки. Когда она тоньше строки (у блока Лесото под осью 5 px),
  // подписи вылезали из рамки на соседний текст — там ось остаётся
  // без подписей: одна полоса и так подписана значением.
  const valueTickRoom = insets
    ? insets.bottom >= (chart.axis?.valFont?.sz || 9.33) * 1.2
    : true;
  // Справа оставляем столько же, сколько отвёл PowerPoint ручной рамкой:
  // иначе последняя подпись оси («100%») центрируется по краю рисунка
  // и обрезается наполовину.
  const plotRight = chart.plot?.w !== undefined && chart.plot?.x !== undefined
    ? Math.max(Math.round((1 - chart.plot.x - chart.plot.w) * width), 6)
    : 6;
  const common = {
    width,
    height,
    margin: {
      top: columnPlot ? columnPlot.top : (insets ? insets.top : 6),
      // у комбинированной диаграммы правое поле занимает вторая ось,
      // иначе оно вычитается дважды и область построения схлопывается
      right: combined ? 0 : (insets?.right ?? plotRight),
      // Рамка области построения — inner: столбцы стоят ровно в ней,
      // а подписи категорий занимают полосу под ней (высота оси X равна
      // этой полосе). Без оси категорий полоса остаётся полем.
      bottom: columnPlot && chart.axis?.catVisible === false ? columnPlot.bottom : 0,
      left: 0,
    },
  };

  // У стопроцентного стека шкала по определению 0–100%: в шаблоне граница
  // не задана, и лишняя миллионная от округления долей уводила ось на 120%.
  const scaleAxis = chart.grouping === 'percentStacked'
    ? { ...chart.axis, valMin: 0, valMax: 1 }
    // шаг оси страна может задать сама: у торговли с Россией суммы разного
    // порядка, и шаблонный шаг давал то десяток делений, то одно
    : {
      ...(chart.axis || {}),
      valUnit: chart.valUnit ?? chart.axis?.valUnit,
      // максимум страна может задать сама: у сельского хозяйства
      // шаблонная ось зафиксирована под цифры Мадагаскара
      valMin: chart.valMin ?? chart.axis?.valMin,
      valMax: chart.valMax ?? chart.axis?.valMax,
      // потолок шкалы: доля мировой добычи не бывает больше 100%
      valCeiling: chart.valCeiling ?? chart.axis?.valCeiling,
      // запас до конца оси в долях деления (у ресурсов — половина)
      valHeadroom: chart.valHeadroom ?? chart.axis?.valHeadroom,
    };
  // у комбинированной диаграммы шкалу левой оси задают только столбцы,
  // иначе линия медианного возраста растягивает её под себя
  const scale = niceScale(
    scaleValues(combined ? { ...chart, series: barSeries } : chart, isStacked),
    scaleAxis
  );
  const secondScale = combined
    ? niceScale(
      lineSeries.flatMap((series) => series.values),
      chart.axis2 || {}
    )
    : null;
  const secondTicks = secondScale?.ticks;
  const valueAxisProps = scale
    ? { domain: [scale.min, scale.max], ticks: scale.ticks, allowDataOverflow: true, interval: 0 }
    : {};

  if (chart.kind === 'line') {
    // PowerPoint ставит точки линейного графика по центрам полос категорий
    // (crossBetween="between"): первая точка отстоит от оси на полполосы,
    // а последняя — от правого края, и подпись «2031» не режется.
    // Без ручной рамки области построения ширину под подписи оси считаем
    // по самой длинной из них: фиксированных 26 px хватало «80», но не
    // «1 000», и первая цифра срезалась краем рисунка.
    const valueTickLabels = (valueAxisProps.ticks || [])
      .map((value) => String(format(value)));
    const lineAxisWidth = columnPlot ? columnPlot.left : Math.max(
      26,
      Math.round(Math.max(0, ...valueTickLabels.map((text) => text.length))
        * (chart.axis?.valFont?.sz || 9.33) * 0.58) + 8
    );
    const lineBand = (width - lineAxisWidth - (common.margin.right || 0))
      / Math.max(rows.length, 1);
    // шаг подписей категорий: по ширине самой длинной из них
    const catSize = chart.axis?.catFont?.sz || 9.33;
    const catRoom = Math.max(...rows.map((row) => String(row.label ?? '').length), 1)
      * catSize * 0.6 + 6;
    const lineCategoryStep = Math.max(
      1,
      Math.ceil(rows.length / Math.max(
        Math.floor((width - lineAxisWidth) / catRoom), 1
      ))
    );
    return (
      <div className="sheet-chart__line-wrap" style={{ width, height }}>
        <LineChart
          {...common}
          data={rows}
          // повёрнутые годы (ВВП на слайде) длиннее поля под осью и, как у
          // PowerPoint, выходят за нижний край рамки — рисунок их не режет
          className={chart.axis?.catRot ? 'sheet-chart_col' : undefined}
        >
          {chart.axis?.valGrid && <CartesianGrid stroke="#D9D9D9" vertical={false} />}
          <XAxis
            dataKey="label"
            // PowerPoint прореживает подписи категорий, когда они не
            // помещаются: у добычи Лесото девять лет в узкой рамке
            // сливались в «201620172018…». Считаем, сколько влезает.
            interval={chart.axis?.catRot ? 0 : lineCategoryStep - 1}
            tick={chart.axis?.catRot
              ? <RotatedTick font={catTick} angle={chart.axis.catRot} />
              : catTick}
            tickLine={tickLineProps(chart.axis?.catLine, chart.axis?.catTick)}
            axisLine={axisLineProps(chart.axis?.catLine) || { stroke: '#D9D9D9' }}
            height={columnPlot ? Math.max(Math.round(columnPlot.bottom), 1) : undefined}
            padding={{ left: lineBand / 2, right: lineBand / 2 }}
          />
          {chart.axis?.valVisible !== false && (
            <YAxis
              {...valueAxisProps}
              tick={chart.axis?.valLabels !== false ? valTick : false}
              tickLine={tickLineProps(chart.axis?.valLine, chart.axis?.valTick)}
              axisLine={axisLineProps(chart.axis?.valLine)}
              tickFormatter={format}
              width={lineAxisWidth}
            />
          )}
          {chart.series.map((series, index) => (
            <Line
              key={seriesKey(index)}
              dataKey={seriesKey(index)}
              name={series.name}
              stroke={seriesColor(series, index)}
              strokeWidth={1.5}
              dot={{ r: slideDot || 2, strokeWidth: 0, fill: seriesColor(series, index) }}
              isAnimationActive={false}
              connectNulls
            >
              {renderSeriesLabels(series, index)}
            </Line>
          ))}
        </LineChart>
        {lineLegendOverlay}
      </div>
    );
  }

  // PowerPoint откладывает категории горизонтальной диаграммы снизу вверх
  const plotRows = horizontal ? [...rows].reverse() : rows;
  // область построения без осей и полей — из неё считается ширина столбца
  const valueAxisSize = chart.axis?.valVisible === false ? 0 : 30;
  // у горизонтальной диаграммы ось значений лежит снизу, под её подписи
  // уходит 18 px. Если ось удалена в шаблоне (железные дороги), PowerPoint
  // раскладывает область построения сам — по HIDDEN_AXIS_PLOT, а легенда
  // с ручной раскладкой лежит поверх неё и места не занимает.
  // С ручной рамкой области построения (ж/д на слайде) поля берутся из неё:
  // константы HIDDEN_AXIS_PLOT откалиброваны под ж/д дашборда без рамки.
  const manualHiddenPlot = horizontal && chart.axis?.valVisible === false && chart.plot;
  const hiddenAxisPlot = horizontal && chart.axis?.valVisible === false
    ? (manualHiddenPlot
      ? {
        top: chart.plot.y * height,
        bottom: (1 - chart.plot.y - chart.plot.h) * height,
        left: chart.plot.x * width,
        right: (1 - chart.plot.x - chart.plot.w) * width,
      }
      : HIDDEN_AXIS_PLOT)
    : null;
  const valueAxisInset = 18;
  // с рамкой области построения легенда-оверлей места не занимает:
  // полосы стоят в рамке, как в PowerPoint
  const legendInsetTop = barLegendBox && !hiddenAxisPlot && !insets
    ? (barLegendBox.y + barLegendBox.h) * height + 2
    : 0;
  const plotSize = horizontal
    ? (hiddenAxisPlot
      ? height - hiddenAxisPlot.top - hiddenAxisPlot.bottom
      : insets
        ? height - insets.top - insets.bottom
        : height - valueAxisInset - legendInsetTop)
    : (columnPlot?.width ?? width - valueAxisSize - (chart.legend?.pos === 'r' ? 90 : 12));
  const size = barSize(plotSize, rows.length, chart.gapWidth);

  const ChartFrame = combined ? ComposedChart : BarChart;
  const barChart = (
    <ChartFrame
      {...common}
      // Подписи категорий вертикальных столбцов стоят под областью
      // построения и могут выходить за нижний край рамки диаграммы —
      // PowerPoint рамкой не режет (у еды под осью всего 15 px, и SVG
      // обрезал «Африку» наполовину), поэтому overflow отпускается
      className={columnPlot ? 'sheet-chart_col' : undefined}
      height={height - legendInsetTop}
      // без оси значений поля области построения — как их ставит PowerPoint
      margin={hiddenAxisPlot
        ? {
          top: hiddenAxisPlot.top,
          bottom: hiddenAxisPlot.bottom,
          // при ручной рамке слева уже стоит скрытая ось категорий шириной
          // в отступ рамки (categoryWidth)
          left: manualHiddenPlot
            ? 0
            : hiddenAxisPlot.left - (chart.axis?.catVisible === false ? 4 : 0),
          right: hiddenAxisPlot.right,
        }
        : common.margin}
      data={plotRows}
      layout={horizontal ? 'vertical' : 'horizontal'}
    >
      {chart.axis?.valGrid && (
        <CartesianGrid stroke="#D9D9D9" vertical={horizontal} horizontal={!horizontal} />
      )}
      {horizontal ? (
        <>
          {/* линии и деления осей — из шаблона: у ресурсов ось X с
              делениями наружу, вертикальная линия у категорий */}
          <XAxis
            {...valueAxisProps}
            type="number"
            hide={chart.axis?.valVisible === false}
            // подписи оси скрыты в шаблоне (tickLblPos="none") — только деления
            tick={valueTickRoom && chart.axis?.valLabels !== false ? valTick : false}
            tickLine={tickLineProps(chart.axis?.valLine, chart.axis?.valTick)}
            axisLine={axisLineProps(chart.axis?.valLine)}
            tickFormatter={format}
            height={insets ? insets.bottom : undefined}
            interval={chart.fullCategoryLabels ? 'preserveStartEnd' : valueAxisProps.interval}
            // длина делений и отступ меток — как у PowerPoint, если их задал
            // слайд; у дашборда undefined, и действуют умолчания recharts
            tickSize={chart.valTickSize}
            tickMargin={chart.valTickMargin}
          />
          <YAxis
            type="category"
            dataKey="label"
            interval={0}
            tick={chart.axis?.catVisible === false
              ? false
              : categoryPlan
                ? <PlannedTick font={catTick} plan={categoryPlan} categories={chart.categories}
                    titles={chart.categoryTitles} bold={chart.boldCats} fullLabels={chart.fullCategoryLabels} />
                : <ClippedTick font={catTick} width={categoryWidth - 12} />}
            tickLine={tickLineProps(chart.axis?.catLine, chart.axis?.catTick)}
            axisLine={axisLineProps(chart.axis?.catLine)}
            // скрытая ось категорий не занимает места, но ручная рамка
            // области построения всё равно действует: у полосы источников
            // энергии полоса и «0%» иначе выезжали за фон блока
            width={chart.axis?.catVisible === false
              ? (chart.plot?.x ? categoryWidth : 4)
              : categoryWidth}
          />
        </>
      ) : (
        <>
          {chart.axis?.catVisible !== false && (
            <XAxis
              dataKey="label"
              interval={0}
              // повёрнутые подписи (catRot) — и у столбиков: у добычи Лесото
              // девять лет в узкой рамке стоят вертикально, как в PowerPoint
              tick={chart.axis?.catRot
                ? <RotatedTick font={catTick} angle={chart.axis.catRot} />
                : <MultilineTick font={catTick} />}
              tickLine={tickLineProps(chart.axis?.catLine, chart.axis?.catTick)}
              axisLine={axisLineProps(chart.axis?.catLine) || { stroke: '#D9D9D9' }}
              height={columnPlot ? Math.max(Math.round(columnPlot.bottom), 1) : undefined}
              // подписи стоят на шаблонном расстоянии от оси: отступы
              // recharts по умолчанию (6+2) опускали их на ~7 px ниже,
              // и у еды с водой они слипались с «Источник: …» (замерено
              // по COM-рендеру шаблона: зазор подписи от оси ~4 px)
              tickSize={columnPlot ? 0 : undefined}
              tickMargin={columnPlot ? 1 : undefined}
            />
          )}
          {chart.axis?.valVisible !== false && (
            <YAxis
              {...valueAxisProps}
              tick={chart.axis?.valLabels !== false ? valTick : false}
              // линия и деления оси — как в шаблоне, а не «по умолчанию»
              tickLine={tickLineProps(chart.axis?.valLine, chart.axis?.valTick)}
              axisLine={axisLineProps(chart.axis?.valLine)}
              tickFormatter={(value) => format(value / dispUnit)}
              width={columnPlot ? columnPlot.left : 30}
              // имя оси нужно только комбинированным: у остальных
              // recharts ждёт ось с идентификатором по умолчанию
              yAxisId={combined ? 'left' : undefined}
              // в шаблонную рамку метки помещаются впритык: длинное деление
              // и широкий отступ recharts срезали у «2500» первую цифру
              tickSize={columnPlot ? 3 : undefined}
              tickMargin={columnPlot ? 1 : undefined}
            />
          )}
          {combined && chart.axis2?.valVisible !== false && (
            <YAxis
              yAxisId="right"
              orientation="right"
              // границы берём у посчитанной шкалы, а не у шаблонной рамки:
              // у Маврикия медианный возраст 2050 года (49,1) выходил за
              // шаблонные 45, деления «50» и «60» пропадали, а точка линии
              // уезжала выше области построения. Ту же шкалу пишут обе выгрузки
              domain={secondScale
                ? [secondScale.min, secondScale.max]
                : [chart.axis2?.valMin ?? 0, chart.axis2?.valMax ?? 'auto']}
              ticks={secondTicks}
              tick={axisTick(chart.axis2?.valFont)}
              tickLine={tickLineProps(chart.axis2?.valLine, chart.axis2?.valTick)}
              axisLine={axisLineProps(chart.axis2?.valLine)}
              tickFormatter={makeFormatter(chart.axis2?.valFormat)}
              width={Math.max(plotRight, 24)}
              tickSize={3}
              tickMargin={1}
              allowDataOverflow
            />
          )}
        </>
      )}
      {legend}
      {chart.series.map((series, index) => (series.kind === 'line' ? (
        // ряд второй оси рисуется линией — так его показывает PowerPoint
        <Line
          key={seriesKey(index)}
          yAxisId="right"
          dataKey={seriesKey(index)}
          name={series.name}
          stroke={seriesColor(series, index)}
          strokeWidth={2}
          dot={{ r: slideDot || 3, strokeWidth: 0, fill: seriesColor(series, index) }}
          isAnimationActive={false}
          connectNulls
        />
      ) : (
        <Bar
          key={seriesKey(index)}
          yAxisId={combined ? 'left' : undefined}
          dataKey={seriesKey(index)}
          name={series.name}
          fill={seriesColor(series, index)}
          barSize={size}
          stackId={isStacked ? 'stack' : undefined}
          isAnimationActive={false}
        >
          {/* Cell идут по порядку точек, поэтому рисуются все: если задать
              только переопределённые, цвет достанется первым категориям.
              В шаблоне так перекрашены отдельные столбцы калорийности. */}
          {series.points && Object.keys(series.points).length > 0 && rows.map((row, pointIndex) => (
            <Cell
              key={row.label ?? pointIndex}
              fill={series.points[pointIndex] || seriesColor(series, index)}
            />
          ))}
          {renderSeriesLabels(series, index)}
        </Bar>
      )))}
    </ChartFrame>
  );

  // Разделители двухуровневой оси категорий: PowerPoint отделяет группы
  // («Ресурсы/Использование» каждой культуры) горизонтальными линиями
  // от границы зоны внешнего уровня до оси — вертикальной черты у него
  // нет. Отступ границы от края рисунка замерен по выгрузке PowerPoint.
  const GROUP_BRACKET_INSET = 8;
  const groupStarts = horizontal && insets && chart.categoriesOuter
    ? Object.keys(chart.categoriesOuter).map(Number).sort((a, b) => a - b)
    : null;
  let groupBrackets = null;
  if (groupStarts && groupStarts.length > 0) {
    const count = (chart.categories || []).length || 1;
    const plotTop = insets.top;
    const plotHeight = height - insets.top - insets.bottom;
    const band = plotHeight / count;
    // полосы идут сверху вниз в обратном порядке данных, поэтому граница
    // группы с началом s лежит на band-отметке count - s; края — 0 и count
    const edges = new Set([0, count]);
    groupStarts.forEach((start) => edges.add(count - start));
    groupBrackets = (
      <svg
        width={width}
        height={height}
        style={{
          position: 'absolute', left: 0, top: legendInsetTop, pointerEvents: 'none',
        }}
      >
        {[...edges].map((edge) => (
          <line
            key={edge}
            x1={GROUP_BRACKET_INSET}
            y1={plotTop + band * edge}
            x2={insets.left}
            y2={plotTop + band * edge}
            stroke="#000000"
            strokeWidth="0.8"
          />
        ))}
      </svg>
    );
  }

  if (columnLegendBox) {
    return (
      <div className="sheet-chart__bar-wrap" style={{ width, height }}>
        {columnLegendOverlay}
        {barChart}
      </div>
    );
  }

  if (!barLegendBox) {
    if (!groupBrackets) return barChart;
    return (
      <div className="sheet-chart__bar-wrap" style={{ width, height }}>
        {barChart}
        {groupBrackets}
      </div>
    );
  }

  // легенда-оверлей сверху, график — в нижней части рамки
  return (
    <div className="sheet-chart__bar-wrap" style={{ width, height }}>
      {barLegendOverlay}
      <div style={{ position: 'absolute', left: 0, top: legendInsetTop }}>
        {barChart}
      </div>
      {groupBrackets}
    </div>
  );
};

export default SheetChart;
