import React, { useEffect, useMemo, useRef, useState } from 'react';
import SheetElement from '../SheetElement/SheetElement';
import WorldMap from '../WorldMap/WorldMap';
import { foodTotalWebBox } from '../../utils/foodTotalPositions';
import { useSheet } from '../../contexts/SheetContext';
import {
  applyContent, blankElement, hasContentFor, sheetOf,
} from '../../utils/content';
import {
  DASH_TREEMAP_LABELS, columnTotalPositions, columnTotalText, pieAvoidRects, rankColumnRight,
  textLines, webPlot,
} from '../../utils/sheetChart';
import {
  RESOURCE_CHART_ID,
  AIRPORT_CARDS,
  ALIGN_TOP_TO,
  COLUMN_TOTALS,
  COLUMN_TOTAL_GAP,
  FOOD_COLUMN_GAPS,
  TEXT_BELOW,
  PIE_CENTER_LABELS,
  NO_WRAP_IDS,
  RESOURCE_PLOT,
  RESOURCE_PLOT_LEFT,
  TRADE_TOTALS,
  RESOURCE_RANK_IDS,
  RESOURCE_RANK_GAP,
  RESOURCE_RANK_MIN_GAP,
  RESOURCE_RANK_PAD,
  RESOURCE_RANK_TITLE_ID,
  ROADS_CHART_ID,
  ROADS_KM_IDS,
  ROW_TICKS,
  TEMPLATE_COUNTRY,
  TEXT_ABOVE_GAP,
  textAboveLimit,
  TREEMAP_ID,
  TREEMAP_LEGACY_OVERLAYS,
} from '../../utils/constants/constants';
import layout from '../../data/sheet/layout.json';
import { contentForTemplatePage } from '../../utils/templates';
import './Sheet.css';

// Лист брифа. Внутри — координатная система оригинального A3 (в пикселях при 96 dpi),
// наружу лист вписывается в ширину контейнера через transform: scale.
// Ничего резинового: пропорции те же, что в PowerPoint.
// Места блока «Ресурсы» встают напротив своих полос: строки графика делят
// область построения поровну, и у страны с шестью ресурсами шесть строк.
// Формула одна на веб и оба экспорта — иначе надписи разъедутся с полосами.
const alignResourceRanks = (elements) => {
  const chart = elements.find((element) => element.id === RESOURCE_CHART_ID);
  const rows = chart?.chart?.categories?.length;
  if (!rows) return elements;

  // график получает те же отступы, по которым расставляются надписи
  chart.chart = {
    ...chart.chart,
    plotInsets: RESOURCE_PLOT,
  };

  const [chartX, chartY, chartW, chartH] = chart.box;
  const band = (chartH - RESOURCE_PLOT.top - RESOURCE_PLOT.bottom) / rows;

  // Колонка мест стоит над осью X: правый край текста упирается в её конец.
  // Место под неё освобождает шкала — максимум оси всегда дальше полос.
  const textRight = rankColumnRight(chart.chart, chart.box, {
    plotRight: RESOURCE_PLOT.right,
    plotLeft: RESOURCE_PLOT_LEFT,
    gap: RESOURCE_RANK_GAP,
    minGap: RESOURCE_RANK_MIN_GAP,
    labelFont: chart.chart.series?.[0]?.labels?.font?.sz || 8,
  });
  const rankRight = (textRight ?? chartX + chartW - RESOURCE_PLOT.right) + RESOURCE_RANK_PAD;
  // текст в шаблоне прижат влево — прижимаем вправо, иначе у страны
  // с однозначными местами колонка уезжает от оси
  const alignRight = (text) => (text?.paragraphs ? {
    ...text,
    paragraphs: text.paragraphs.map((paragraph) => ({ ...paragraph, align: 'right' })),
  } : text);

  return elements.map((element) => {
    // шапка колонки прижимается к оси, но по вертикали не двигается
    if (element.id === RESOURCE_RANK_TITLE_ID) {
      const [, y, w, h] = element.box;
      return { ...element, box: [rankRight - w, y, w, h], text: alignRight(element.text) };
    }
    const index = RESOURCE_RANK_IDS.indexOf(element.id);
    if (index === -1 || index >= rows) return element;
    const center = chartY + RESOURCE_PLOT.top + band * (index + 0.5);
    const [, , w, h] = element.box;
    return {
      ...element,
      box: [rankRight - w, center - h / 2, w, h],
      text: alignRight(element.text),
    };
  });
};

// Колонки, стоящие напротив строк графиков: боксы километров «Автодорог»
// и выноски из ROW_TICKS (дороги и обе колонки объёмов торговли). Строки
// делят область построения поровну, подпись с выноской встают напротив
// своей строки; у страны со строками короче шаблона лишние снимаются
// с листа — пустого места не остаётся. Формула та же в обеих выгрузках.
const ROW_ELEMENT_INDEX = new Map();
ROADS_KM_IDS.forEach((id, index) => {
  ROW_ELEMENT_INDEX.set(id, { chart: ROADS_CHART_ID, index });
});
ROW_TICKS.forEach(({ chart, ids }) => {
  ids.forEach((id, index) => ROW_ELEMENT_INDEX.set(id, { chart, index }));
});

// Иконка самолёта снимается вместе с пустой карточкой аэропорта: у страны
// с одним-двумя аэропортами она висела бы рядом с пустотой. Правило то же
// в обеих выгрузках.
const hideEmptyAirportCards = (elements) => {
  const byId = new Map(elements.map((element) => [element.id, element]));
  const emptyIcons = new Set(AIRPORT_CARDS
    .filter(({ text }) => {
      const card = byId.get(text);
      if (!card) return true;
      const paragraphs = card.text?.paragraphs || [];
      return !paragraphs.some((paragraph) => (paragraph.runs || [])
        .some((run) => (run.t || '').trim()));
    })
    .map(({ icon }) => icon));
  return elements.filter((element) => !emptyIcons.has(element.id));
};

const alignRowColumns = (elements) => {
  const byId = new Map(elements.map((element) => [element.id, element]));

  return elements
    .map((element) => {
      const slot = ROW_ELEMENT_INDEX.get(element.id);
      if (!slot) return element;
      const chart = byId.get(slot.chart);
      const rows = chart?.chart?.categories?.length;
      const plot = chart?.chart?.plot;
      if (!rows || !plot) return element;
      if (slot.index >= rows) return null; // лишняя строка снимается целиком
      const [, chartY, , chartH] = chart.box;
      const band = (plot.h * chartH) / rows;
      const center = chartY + plot.y * chartH + band * (slot.index + 0.5);
      const [x, , w, h] = element.box;
      return { ...element, box: [x, center - h / 2, w, h] };
    })
    .filter(Boolean);
};

// Названия над карточками: позиция берётся из шаблона, но бокс не подходит
// к карточке ближе зазора, а текст прижат к низу бокса — перенос на вторую
// строку при чужих метриках шрифта растёт вверх, в свободное место,
// а не ложится на таблицу. Правило то же в обеих выгрузках.
const liftTextAbove = (elements) => {
  const byId = new Map(elements.map((element) => [element.id, element]));
  elements.forEach((element) => {
    const limit = textAboveLimit(element.id);
    const anchor = limit && byId.get(limit);
    if (!anchor) return;
    const [x, y, w, h] = element.box;
    element.box = [x, Math.min(y, anchor.box[1] - TEXT_ABOVE_GAP - h), w, h];
    if (element.text) element.text = { ...element.text, anchor: 'flex-end' };
  });
  return elements;
};

// Строки в колонке объёмов ставим по строкам графика: в шаблоне высота
// блока под них не подогнана, и к нижним полосам числа уезжают на пол-строки.
// Подписи из ALIGN_TOP_TO прижимаются к верху блока-ориентира: шрифты и
// отступы у пар одинаковые, поэтому выравнивание боксов выравнивает текст.
const alignTops = (elements) => {
  const byId = new Map(elements.map((element) => [element.id, element]));
  ALIGN_TOP_TO.forEach(({ id, target }) => {
    const element = byId.get(id);
    const anchor = byId.get(target);
    if (!element || !anchor) return;
    const [x, , w, h] = element.box;
    element.box = [x, anchor.box[1], w, h];
  });
  return elements;
};

// Блоки из NO_WRAP_IDS показываются в одну строку: бокс в шаблоне узкий,
// и «Источник: МВФ» рвался на две.
const unwrapNoWrap = (elements) => elements.map((element) => (
  NO_WRAP_IDS.includes(element.id) && element.text
    ? { ...element, text: { ...element.text, wrap: false } }
    : element
));

export const alignTradeTotals = (elements) => {
  const byId = new Map(elements.map((element) => [element.id, element]));

  TRADE_TOTALS.forEach(({ chart: chartId, totals: totalsId }) => {
    const chart = byId.get(chartId);
    const totals = byId.get(totalsId);
    const rows = chart?.chart?.categories?.length;
    const plot = chart?.chart?.plot;
    if (!rows || !plot || !totals?.text) return;

    const [, chartY, , chartH] = chart.box;
    const pitch = (plot.h * chartH) / rows;
    const [x, , w] = totals.box;
    totals.box = [x, chartY + plot.y * chartH, w, plot.h * chartH];
    totals.text = { ...totals.text, rowPitch: pitch };
  });

  return elements;
};

// Плашка в середине кольца центрируется по области построения бублика:
// в шаблоне она выставлена на глаз и съезжает при каждом сдвиге диаграммы.
const centerPieLabels = (elements) => {
  const byId = new Map(elements.map((element) => [element.id, element]));

  PIE_CENTER_LABELS.forEach(({ id, chart: chartId }) => {
    const label = byId.get(id);
    const chart = byId.get(chartId);
    const plot = chart?.chart?.plot;
    if (!label || !plot) return;

    const [chartX, chartY, chartW, chartH] = chart.box;
    const [, , w, h] = label.box;
    label.box = [
      chartX + (plot.x + plot.w / 2) * chartW - w / 2,
      chartY + (plot.y + plot.h / 2) * chartH - h / 2,
      w,
      h,
    ];
  });

  return elements;
};

// Итоги над столбцами калорийности: в шаблоне они стоят на высоте столбцов
// Мадагаскара, поэтому у страны с другим рационом цифра оказывалась внутри
// столбца. Считаем вершину столбца по шкале — той же, что рисует график.
export const alignColumnTotals = (elements) => {
  const byId = new Map(elements.map((element) => [element.id, element]));

  COLUMN_TOTALS.forEach(({ id, chart: chartId, index }) => {
    const label = byId.get(id);
    const chart = byId.get(chartId);
    if (!label || !chart?.chart) return;
    const drawn = id.startsWith('p1-') && chart.chart.plot && chart.chart.categories
      ? { ...chart.chart, plot: webPlot(chart.chart, chart.box) }
      : chart.chart;
    const labels = COLUMN_TOTALS.filter((item) => item.chart === chartId)
      .sort((x, y) => x.index - y.index)
      .map((item) => {
        const own = byId.get(item.id);
        return own ? { ...own, text: columnTotalText(own.text) } : null;
      });
    const box = columnTotalPositions(drawn, chart.box, labels, COLUMN_TOTAL_GAP)[index];
    if (!box) return;
    label.box = box;
    // текст в шаблоне прижат влево, и подпись вставала не по центру столбца
    if (label.text?.paragraphs) {
      label.text = labels[index].text;
    }
  });

  return elements;
};

// Подпись опускается под заголовок, если тот занял больше одной строки:
// в шаблоне блоки стоят впритык под однострочный заголовок Мадагаскара.
const pushBelow = (elements) => {
  const byId = new Map(elements.map((element) => [element.id, element]));

  TEXT_BELOW.forEach(({ id, after, limit }) => {
    const element = byId.get(id);
    const anchor = byId.get(after);
    const run = anchor?.text?.paragraphs?.[0]?.runs?.[0];
    if (!element || !run) return;

    const lines = textLines(
      anchor.text.paragraphs.map((paragraph) => (paragraph.runs || [])
        .map((item) => item.t || '').join('')).join(' '),
      anchor.box[2],
      run.sz,
      run.b
    );
    if (lines < 2) return;

    const [x, y, w, h] = element.box;
    let shift = (lines - 1) * (run.sz || 0) * 1.2;

    // ниже верхней границы области построения подпись не опускается:
    // иначе она ложится на столбцы соседнего графика
    const chart = limit && byId.get(limit);
    const plot = chart?.chart?.plot;
    if (plot) {
      const top = chart.box[1] + plot.y * chart.box[3];
      shift = Math.max(Math.min(shift, top - (y + h)), 0);
    }
    element.box = [x, y + shift, w, h];
  });

  return elements;
};

// Элементы страницы листа для страны — ровно то, что рисует лист: контент
// страны, альтернативные блоки, выравнивания. Слайд берёт отсюда целые
// блоки дашборда, поэтому сборка вынесена из компонента. sheetLayout —
// макет на языке листа: у английского та же геометрия, другой текст.
export const sheetElements = (page, content, country, sheetLayout = layout) => {
  const sheet = sheetOf(sheetLayout, page, country);
  if (!sheet) return null;
  if (sheetLayout.templateId) {
    const own = contentForTemplatePage(content, page);
    const hidden = new Set(own.hidden || []);
    const manual = (sheetLayout.manualTreemaps || []).filter((spec) => spec.page === page);
    const replaced = new Set(manual.flatMap((spec) => [...(spec.cellNames || []), ...(spec.labelNames || [])]));
    const elements = sheet.elements.filter((element) => !hidden.has(element.id) && !replaced.has(element.name)).map((element) => {
      const replacement = own.text?.[element.id];
      const target = element.text && Array.isArray(replacement) ? {
        ...element,
        text: { ...element.text, paragraphs: element.text.paragraphs.slice(0, Math.max(1, replacement.length)) },
      } : element;
      if (country.code === sheetLayout.templateCountry || hasContentFor(element, own)) return applyContent(target, own);
      return blankElement(element);
    }).filter(Boolean);
    manual.forEach((spec) => {
      const chart = own.charts?.[spec.id];
      if (!chart?.nodes) return;
      const original = layout.sheets.flatMap((item) => item.elements).find((element) => element.id === spec.id);
      elements.push({
        id: spec.id, name: spec.namePrefix, kind: 'chart', box: spec.box,
        chart: {
            ...original?.chart, ...chart, kind: 'treemap',
            manualTreemap: true, parentLabel: 'none', cellLabels: null,
          },
      });
    });
    const food = elements.find(element => element.name === 'food_chart');
    return food ? elements.map(element => {
      const box = foodTotalWebBox(element, food, FOOD_COLUMN_GAPS[food.id]);
      return box === element.box ? element : { ...element, box };
    }) : elements;
  }
  const hasCountryTreemap = Boolean(content?.charts?.[TREEMAP_ID]?.nodes);
  const sourceElements = (hasCountryTreemap
    ? sheet.elements.filter((element) => !TREEMAP_LEGACY_OVERLAYS.has(element.id))
    : sheet.elements)
    // «Структура экономики» — подписи ячеек по словам, как на слайде
    // (DASH_TREEMAP_LABELS; в выгрузке — фигурами, treemapShapes)
    .map((element) => (hasCountryTreemap && element.id === TREEMAP_ID && element.chart
      ? { ...element, chart: { ...element.chart, cellLabels: DASH_TREEMAP_LABELS } }
      : element));

  // Блоки, снятые с листа данными страны (hidden): пустые места диаграмм
  // под примечанием о железных дорогах. Правило то же в обеих выгрузках.
  const hidden = new Set(content?.hidden || []);
  const visibleElements = sourceElements.filter((element) => !hidden.has(element.id));

  // Для страны шаблона содержимое листа — её собственные данные.
  // Для остальных незаполненный блок остаётся пустым, иначе на листе
  // окажутся чужие цифры под их названием.
  if (country.code === TEMPLATE_COUNTRY) {
    return pushBelow(alignColumnTotals(centerPieLabels(liftTextAbove(alignTops(unwrapNoWrap(hideEmptyAirportCards(alignRowColumns(alignTradeTotals(alignResourceRanks(
      visibleElements.map((element) => applyContent(element, content))
    ))))))))));
  }

  // blankElement отдаёт null для оформления чужих данных — его не рисуем
  return pushBelow(alignColumnTotals(centerPieLabels(liftTextAbove(alignTops(unwrapNoWrap(hideEmptyAirportCards(alignRowColumns(alignTradeTotals(alignResourceRanks(
    visibleElements
      .map((element) => (
        hasContentFor(element, content) ? applyContent(element, content) : blankElement(element)
      ))
      .filter(Boolean)
  ))))))))));
};

const Sheet = ({ page, children }) => {
  const {
    sheetContent: content, sheetLayout, country, isEditing, selectedId, setSelectedId, edits, worldMapViews, printing,
  } = useSheet();
  const holderRef = useRef(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const holder = holderRef.current;
    if (!holder) return undefined;

    const fit = () => setScale(holder.clientWidth / layout.w);
    fit();

    const observer = new ResizeObserver(fit);
    observer.observe(holder);
    return () => observer.disconnect();
  }, []);

  // Лист 3 у каждой страны — свой вариант раскладки (по числу карточек
  // проектов, выбирает импорт; пока выключен), лист 1 — свой слайд страны,
  // если он есть.
  const sheetFor = (target) => sheetOf(sheetLayout, target, country);

  // Фон листа задан заливкой слайда: у первой страницы он светлее второй.
  const background = sheetFor(page)?.bg || '#FFFFFF';

  const elements = useMemo(
    () => sheetElements(page, content, country, sheetLayout),
    [page, content, country, sheetLayout]
  );

  // Подписи кольца не ложатся на тексты листа рядом с диаграммой (примечание
  // под бубликом туризма, плитки справа): кольцу передаются их рамки
  // (sheetChart.js, pieAvoidRects). Так же считает выгрузка.
  const shownElements = useMemo(() => elements.map((element) => {
    const kind = element.chart?.kind;
    if (kind !== 'doughnut' && kind !== 'pie') return element;
    const others = elements
      .filter((other) => other !== element && other.kind === 'text')
      .map((other) => ({
        box: other.box,
        text: (other.text?.paragraphs || [])
          .map((paragraph) => (paragraph.runs || []).map((run) => run.t || '').join(''))
          .join(' '),
      }));
    return { ...element, pieAvoid: pieAvoidRects(element.box, others) };
  }), [elements]);

  // Правится текст: блоки листа, у которых он есть в шаблоне.
  const editable = useMemo(() => {
    if (!isEditing) return [];
    const sheet = sheetOf(sheetLayout, page, country);
    return (sheet?.elements || []).filter((element) => element.text?.paragraphs?.length);
  }, [page, isEditing, country, sheetLayout]);

  if (!elements) return null;

  return (
    <div className="sheet" ref={holderRef} style={{ height: layout.h * scale }}>
      <div
        className="sheet__page"
        style={{
          width: layout.w,
          height: layout.h,
          transform: `scale(${scale})`,
          background,
        }}
      >
        {shownElements.map((element) => (element.image?.worldMap && worldMapViews
          ? <WorldMap key={country.code} country={country} box={element.box} views={worldMapViews} printing={printing} />
          : <SheetElement key={element.id} element={element} />))}

        {/* В режиме правки поверх листа лежат рамки текстовых блоков.
            Берутся из макета, а не из нарисованного: пустой блок тоже
            нужно уметь выбрать и заполнить. Сам лист не меняется. */}
        {isEditing && editable.map((element) => {
          const [x, y, w, h] = element.box;
          const classes = [
            'sheet__hit',
            selectedId === element.id ? 'sheet__hit_selected' : '',
            edits[element.id] ? 'sheet__hit_changed' : '',
          ].filter(Boolean).join(' ');

          return (
            <button
              key={`hit-${element.id}`}
              type="button"
              className={classes}
              style={{ left: x, top: y, width: Math.max(w, 10), height: Math.max(h, 10) }}
              title={element.id}
              onClick={() => setSelectedId(element.id)}
            />
          );
        })}
        {children}
      </div>
    </div>
  );
};

export default Sheet;
