import React, {
  useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import SheetElement from '../SheetElement/SheetElement';
import { applyContent } from '../../utils/content';
import { alignColumnTotals, alignTradeTotals } from '../Sheet/Sheet';
import {
  slideContent, slideSheet, slideSize, directionLayout, slideChart, missingBlocks, DIRECTION_IDS,
  legendFloor, legendNames,
} from '../../utils/slideContent';
import {
  MAP_FRAME, ROWS, allSlideMembers, leftPlaces, leftRow, missingCharts, placeView, rowHeader,
  rowPlaces, withLegendFloor, withPlainLinks, withTextFloor,
} from '../../utils/slideRows';
import { slideText as t } from '../../utils/slideLang';
import './Slide.css';

// Формат слайда 1280x720: отдельный макет над тем же контентом страны.
// Дашборд ничего отсюда не читает. Слайд собирает автор в PowerPoint,
// мы подставляем данные выбранной страны.
//
// Средняя колонка — ряды графиков (slideRows.js): рубрика с названием
// направления и один широкий или два половинных блока. Блоки шаблона
// слайда рисуются из его фигур, блоки дашборда — из листа страны,
// вписанные в место ряда.
//
// Поверх блоков направлений и мест в рядах лежат кликабельные зоны.
// menu — выпадающий список у активной зоны: он лежит в рамке слайда, а не
// в самом слайде, поэтому не обрезается его краем и не масштабируется
// вместе с ним. Это только веб-слой, в выгрузку он не попадает.
//
// left — графики вместо карты (места левой колонки, resolveLeft) или null —
// на месте карта; onMapToggle — переключатель «карта / графики».
export const slotKey = (slot) => {
  if (slot.kind === 'dir') return `dir-${slot.slot}`;
  if (slot.kind === 'left') return `left-${slot.slot}`;
  return `chart-${slot.row}-${slot.part}`;
};
const sameSlot = (a, b) => Boolean(a && b) && slotKey(a) === slotKey(b);

// Переключатель «карта / графики» — над правым краем карты, в полосе между
// названием страны и картой. Только веб: в выгрузку не попадает, в PDF
// прячется вместе с зонами клика (exportPdf.js).
const TOGGLE_WIDTH = 170;
const TOGGLE_BOX = [MAP_FRAME[0] + MAP_FRAME[2] - TOGGLE_WIDTH, MAP_FRAME[1] - 19, TOGGLE_WIDTH, 16];

const NATIVE = allSlideMembers();
const HEADERS = new Set(ROWS.map((row) => row.header));

// Блок на месте ряда: фигуры в своей системе координат, вписанные масштабом.
const Placed = ({ view }) => (
  <div
    className={`slide__chart ${view.clip ? 'slide__chart_clip' : ''}`}
    style={{
      left: view.x,
      top: view.y,
      width: view.bbox[2] * view.scale,
      height: view.bbox[3] * view.scale,
    }}
  >
    <div
      className="slide__chart-inner"
      style={{ width: view.bbox[2], height: view.bbox[3], transform: `scale(${view.scale})` }}
    >
      <div className="slide__chart-origin" style={{ left: -view.bbox[0], top: -view.bbox[1] }}>
        {view.elements.map((element) => <SheetElement key={element.id} element={element} />)}
      </div>
    </div>
  </div>
);

const Slide = ({
  country, directions, rows, left = null, active, onSlotClick, onMapToggle, menu,
}) => {
  const frameRef = useRef(null);
  const [scale, setScale] = useState(1);
  const { w, h } = slideSize();

  // Слайд целиком в окне: масштаб — по ширине места и по высоте окна под
  // шапкой (до нижнего поля страницы), что теснее; по ширине слайд встаёт
  // по центру. Считается до первой отрисовки, чтобы слайд не мелькал в
  // полный размер; шапка может переноситься в две строки — за ней тоже
  // следим. Масштаб браузера (Ctrl+ / Ctrl−) меняет devicePixelRatio:
  // слайд растёт вместе со страницей (с прокруткой), а не ужимается
  // обратно под окно. Отсчёт — от масштаба, с которым страницу открыли.
  const baseRatio = useRef(window.devicePixelRatio || 1);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const room = frame && frame.parentElement;
    if (!room) return undefined;
    const fit = () => {
      const page = frame.closest('.app__content');
      const below = page ? parseFloat(window.getComputedStyle(page).paddingBottom) || 0 : 0;
      const top = frame.getBoundingClientRect().top + window.scrollY;
      const height = document.documentElement.clientHeight - top - below;
      const zoom = (window.devicePixelRatio || 1) / baseRatio.current;
      setScale(Math.max(0.2, Math.min(room.clientWidth / w, height / h) * zoom));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(room);
    const header = document.querySelector('.header');
    if (header) observer.observe(header);
    window.addEventListener('resize', fit);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [w, h]);

  const mapOff = Boolean(left);
  const elements = useMemo(() => {
    const content = slideContent(country, directions, { mapOff });
    const hidden = new Set(content.hidden);
    // значение длиннее образца — в одну строку по своей рамке (pushValues)
    const noWrap = new Set(content.noWrap || []);
    // подписи «… ккал» — над вершинами своих столбцов, как на листе
    // колонка объёмов импорта — строками напротив полос, как на дашборде
    return alignTradeTotals(alignColumnTotals((slideSheet().elements || [])
      .filter((element) => !hidden.has(element.id))
      .map((element) => ({ ...slideChart(applyContent(element, content)) }))
      .map((element) => (noWrap.has(element.id) && element.text
        ? { ...element, text: { ...element.text, wrap: false } }
        : element))))
      // Рамка направления уже обнимает свой текст. Якорь шаблона «снизу»
      // при лишней строке (браузер перенёс иначе, чем замер) поднял бы
      // текст на блок выше; от верха рамки строка уходит в зазор под ней.
      .map((element) => (DIRECTION_IDS.includes(element.id) && element.text
        ? { ...element, text: { ...element.text, anchor: 'flex-start' } }
        : element));
  }, [country, directions, mapOff]);

  // блоки шаблона и рубрики рядов рисуют ряды, остальное — как есть
  const base = useMemo(
    () => elements.filter((element) => !NATIVE.has(element.id) && !HEADERS.has(element.id)),
    [elements]
  );

  // и блоки дашборда без данных: по ним блок шаблона без данных решает,
  // встать ли на его место альтернативе страны (placedItem)
  const missing = useMemo(
    () => new Set([...missingBlocks(country), ...missingCharts(country)]),
    [country]
  );
  const rowViews = useMemo(() => {
    const sheetCache = new Map();
    return (rows || []).map((row) => ({
      row,
      header: rowHeader(row),
      places: rowPlaces(row, left).map((place) => ({
        place,
        view: place.key
          ? placeView({
            place, row, slideElements: elements, country, sheetCache, missing, context: { rows, left },
          })
          : null,
      })),
    }));
  }, [rows, left, elements, country, missing]);

  // места слева (графики вместо карты): тот же блок, что в половине ряда
  const leftViews = useMemo(() => {
    if (!left) return [];
    const sheetCache = new Map();
    return leftPlaces(left, rows).map((place) => ({
      place,
      view: place.key
        ? placeView({
          place, row: leftRow(place.left, place.key), slideElements: elements, country, sheetCache, missing,
          context: { rows, left },
        })
        : null,
    }));
  }, [left, rows, elements, country, missing]);

  // порог кегля легенд — по легендам всех диаграмм на слайде (legendFloor):
  // у Буркина-Фасо и Экв. Гвинеи с названием страны в легенде — 4 pt всем
  const floor = useMemo(() => {
    const views = [
      ...rowViews.flatMap((item) => item.places.map((spot) => spot.view)),
      ...leftViews.map((spot) => spot.view),
    ].filter(Boolean);
    const names = views.flatMap((view) => view.elements)
      .flatMap((element) => legendNames(element.chart));
    return legendFloor(country && country.code, names);
  }, [rowViews, leftViews, country]);

  // зоны клика направлений — по фактическим рамкам и месту под следующее
  const directionSlots = useMemo(() => {
    const column = directionLayout(directions);
    return [...column.blocks.map((block) => block.box), column.next].filter(Boolean);
  }, [directions]);
  const filled = (directions || []).length;

  const anchor = (() => {
    if (!menu || !active) return null;
    if (active.kind === 'dir') return directionSlots[active.slot] || null;
    if (active.kind === 'left') {
      const spot = leftViews.find((item) => item.place.left === active.slot);
      return spot ? spot.place.box : null;
    }
    const view = rowViews.find((item) => item.row.index === active.row);
    const spot = view && view.places.find((item) => item.place.part === active.part);
    return spot ? spot.place.box : null;
  })();

  const slotButton = (slot, box, label, empty, plus) => {
    const [x, y, width, height] = box;
    const open = sameSlot(active, slot);
    const classes = [
      'slide__slot',
      slot.kind === 'chart' || slot.kind === 'left' ? 'slide__slot_chart' : '',
      empty ? 'slide__slot_empty' : '',
      open ? 'slide__slot_active' : '',
    ].filter(Boolean).join(' ');
    return (
      <button
        key={slotKey(slot)}
        type="button"
        data-slot={slotKey(slot)}
        className={classes}
        style={{ left: x, top: y, width, height }}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        // второй клик двойного клика не закрывает только что
        // открытый список и не уводит фокус из его поиска
        onMouseDown={(event) => {
          if (event.detail > 1 && open) event.preventDefault();
        }}
        onClick={(event) => {
          if (event.detail > 1) return;
          onSlotClick(slot);
        }}
      >
        {empty && <span className="slide__slot-plus">{plus}</span>}
      </button>
    );
  };

  return (
    <div className="slide-frame" ref={frameRef} style={{ width: w * scale }}>
      <div className="slide" style={{ height: h * scale }}>
        <div
          className="slide__page"
          style={{ width: w, height: h, transform: `scale(${scale})`, background: slideSheet().bg || '#FFFFFF' }}
        >
          {base.map((element) => (
            <SheetElement key={element.id} element={element} />
          ))}

          {rowViews.map(({ row, header, places }) => (
            <React.Fragment key={`row-${row.index}`}>
              {header && <SheetElement element={header} />}
              {places.map(({ place, view }) => (view
                ? <Placed key={`place-${row.index}-${place.part}`} view={withPlainLinks(withTextFloor(withLegendFloor(view, floor)))} />
                : null))}
            </React.Fragment>
          ))}

          {leftViews.map(({ place, view }) => (view
            ? <Placed key={`left-${place.left}`} view={withPlainLinks(withTextFloor(withLegendFloor(view, floor)))} />
            : null))}

          {/* зона левой колонки: наведение на карту (или места вместо неё)
              показывает переключатель; лежит под кнопками мест, их клики не перехватывает */}
          {onSlotClick && onMapToggle && (
            <div
              className="slide__map-zone"
              style={{
                left: MAP_FRAME[0],
                top: TOGGLE_BOX[1],
                width: MAP_FRAME[2],
                height: ROWS[ROWS.length - 1].top + ROWS[ROWS.length - 1].height - TOGGLE_BOX[1],
              }}
            />
          )}

          {onSlotClick && leftViews.map(({ place, view }) => slotButton(
            { kind: 'left', slot: place.left },
            place.box,
            view ? t('Сменить график', 'Change chart') : t('Добавить график', 'Add chart'),
            !view,
            t('+ Добавить график', '+ Add chart'),
          ))}

          {onSlotClick && onMapToggle && (
            <button
              type="button"
              className="slide__map-toggle"
              style={{
                left: TOGGLE_BOX[0], top: TOGGLE_BOX[1], width: TOGGLE_BOX[2], height: TOGGLE_BOX[3],
              }}
              onClick={onMapToggle}
            >
              {left
                ? t('Вернуть карту', 'Restore map', 'Rétablir la carte')
                : t('Графики вместо карты', 'Charts instead of map', 'Graphiques au lieu de la carte')}
            </button>
          )}

          {onSlotClick && rowViews.map(({ row, places }) => places.map(({ place, view }) => slotButton(
            { kind: 'chart', row: row.index, part: place.part },
            place.box,
            view ? t('Сменить график', 'Change chart') : t('Добавить график', 'Add chart'),
            // место с графиком, которому нечего показать, — тоже пустое
            !view,
            t('+ Добавить график', '+ Add chart'),
          )))}

          {onSlotClick && directionSlots.map((box, index) => (
            // пустых мест показываем одно — следующее за последним выбранным
            index > filled ? null : slotButton(
              { kind: 'dir', slot: index },
              box,
              index === filled ? t('Добавить направление', 'Add direction') : t('Сменить направление', 'Change direction'),
              index === filled,
              t('+ Добавить направление', '+ Add direction'),
            )
          ))}
        </div>
      </div>
      {anchor && (
        <div
          className="slide__menu-anchor"
          style={{
            left: anchor[0] * scale,
            top: anchor[1] * scale,
            width: anchor[2] * scale,
            height: anchor[3] * scale,
          }}
        >
          {menu}
        </div>
      )}
    </div>
  );
};

export default Slide;
