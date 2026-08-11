import React, { useEffect, useMemo, useRef, useState } from 'react';
import SheetElement from '../SheetElement/SheetElement';
import { useSheet } from '../../contexts/SheetContext';
import { applyContent, blankElement, hasContentFor } from '../../utils/content';
import {
  RESOURCE_CHART_ID,
  ALIGN_TOP_TO,
  NO_WRAP_IDS,
  RESOURCE_PLOT,
  TRADE_TOTALS,
  RESOURCE_RANK_IDS,
  TEMPLATE_COUNTRY,
  TREEMAP_ID,
  TREEMAP_LEGACY_OVERLAYS,
} from '../../utils/constants/constants';
import layout from '../../data/sheet/layout.json';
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

  const [, chartY, , chartH] = chart.box;
  const band = (chartH - RESOURCE_PLOT.top - RESOURCE_PLOT.bottom) / rows;

  return elements.map((element) => {
    const index = RESOURCE_RANK_IDS.indexOf(element.id);
    if (index === -1 || index >= rows) return element;
    const center = chartY + RESOURCE_PLOT.top + band * (index + 0.5);
    const [x, , w, h] = element.box;
    return { ...element, box: [x, center - h / 2, w, h] };
  });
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

const alignTradeTotals = (elements) => {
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

const Sheet = ({ page, children }) => {
  const { content, country, isEditing, selectedId, setSelectedId, edits } = useSheet();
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

  // Фон листа задан заливкой слайда: у первой страницы он светлее второй.
  const background = layout.sheets.find((item) => item.index === page)?.bg || '#FFFFFF';

  const elements = useMemo(() => {
    const sheet = layout.sheets.find((item) => item.index === page);
    if (!sheet) return null;
    const hasCountryTreemap = Boolean(content?.charts?.[TREEMAP_ID]?.nodes);
    const sourceElements = hasCountryTreemap
      ? sheet.elements.filter((element) => !TREEMAP_LEGACY_OVERLAYS.has(element.id))
      : sheet.elements;

    // Для страны шаблона содержимое листа — её собственные данные.
    // Для остальных незаполненный блок остаётся пустым, иначе на листе
    // окажутся чужие цифры под их названием.
    if (country.code === TEMPLATE_COUNTRY) {
      return alignTops(unwrapNoWrap(alignTradeTotals(alignResourceRanks(
        sourceElements.map((element) => applyContent(element, content))
      ))));
    }

    // blankElement отдаёт null для оформления чужих данных — его не рисуем
    return alignTops(unwrapNoWrap(alignTradeTotals(alignResourceRanks(
      sourceElements
        .map((element) => (
          hasContentFor(element, content) ? applyContent(element, content) : blankElement(element)
        ))
        .filter(Boolean)
    ))));
  }, [page, content, country]);

  // Правится текст: блоки листа, у которых он есть в шаблоне.
  const editable = useMemo(() => {
    if (!isEditing) return [];
    const sheet = layout.sheets.find((item) => item.index === page);
    return (sheet?.elements || []).filter((element) => element.text?.paragraphs?.length);
  }, [page, isEditing]);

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
        {elements.map((element) => (
          <SheetElement key={element.id} element={element} />
        ))}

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
