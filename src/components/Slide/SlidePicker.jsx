import React, {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import Slide from './Slide';
import DirectionMenu from './DirectionMenu';
import ChartMenu from './ChartMenu';
import { missingBlocks } from '../../utils/slideContent';
import {
  chartItem, missingCharts, resolveRows, withChoice, withoutPart,
} from '../../utils/slideRows';
import {
  choiceFile, readCharts, readDirections, showDirections, writeCharts, writeDirections,
} from '../../utils/slideChoice';
import { downloadJson } from '../../utils/edits';
import { useSheet } from '../../contexts/SheetContext';

// Экран формата слайда: слева сводка рядов, справа сам слайд. Направления
// выбираются кликом по блоку правой колонки, графики — кликом по месту
// в ряду: у блока выпадает список. Ряды идут за первыми тремя
// направлениями, их графики по умолчанию — из привязки к направлению.
// Выбор живёт в адресе и в браузере; кнопка отдаёт файл для проекта,
// чтобы его увидела выгрузка и коллега.
const slotKey = (slot) => (slot.kind === 'dir' ? `dir-${slot.slot}` : `chart-${slot.row}-${slot.part}`);

const SlidePicker = () => {
  const { country, content, setCountry } = useSheet();

  // страна берётся из адреса: ссылка на слайд открывает нужную сразу
  useEffect(() => {
    const code = (new URLSearchParams(window.location.search)
      .get('country') || '').toUpperCase();
    if (code && code !== country.code) setCountry(code);
  }, [country.code, setCountry]);

  const [directions, setDirections] = useState([]);
  const [charts, setCharts] = useState({});
  const [active, setActive] = useState(null);
  const menuRef = useRef(null);

  useEffect(() => {
    const list = readDirections(country.code);
    setDirections(list);
    setCharts(readCharts(country.code));
    setActive(null);
    // В адрес — только когда открыта страна из адреса: при первом показе
    // в контексте ещё страна по умолчанию, и запись подменила бы ссылку.
    const linked = (new URLSearchParams(window.location.search).get('country') || '').toUpperCase();
    if (list.length && (!linked || linked === country.code)) showDirections(country.code, list);
  }, [country.code]);

  // страна отдаётся слайду вместе с правками листа: контент один и тот же
  const source = useMemo(() => ({ ...country, ...content }), [country, content]);
  // блоки, под которые у страны нет данных, в ряды не встают
  const missing = useMemo(
    () => new Set([...missingBlocks(source), ...missingCharts(source)]),
    [source]
  );
  const rows = useMemo(() => resolveRows(directions, charts, missing), [directions, charts, missing]);

  const saveDirections = (next) => {
    setDirections(next);
    writeDirections(country.code, next);
  };
  const saveCharts = (next) => {
    setCharts(next);
    writeCharts(country.code, next);
  };

  // Фокус возвращается на блок, с которого открывали список. Если места
  // больше нет (в половину выбрали широкий график) — на первое место ряда.
  const focusSlot = (slot) => requestAnimationFrame(() => {
    const target = slot && (document.querySelector(`[data-slot="${slotKey(slot)}"]`)
      || (slot.kind === 'chart' && document.querySelector(`[data-slot="chart-${slot.row}-0"]`)));
    if (target) target.focus({ preventScroll: true });
  });

  // Направление для блока: занятое в другом блоке меняется с ним местами,
  // пустое место добавляет направление в конец. Список к этому моменту
  // уже доиграл исчезновение.
  const chooseDirection = (title) => {
    focusSlot(active);
    const slot = active.slot;
    const next = [...directions];
    const from = next.indexOf(title);
    if (slot >= next.length) {
      if (from < 0) {
        next.push(title);
        saveDirections(next);
      }
      setActive(null);
      return;
    }
    if (from >= 0 && from !== slot) next[from] = next[slot];
    next[slot] = title;
    saveDirections(next);
    setActive(null);
  };

  const removeDirection = () => {
    focusSlot(active);
    saveDirections(directions.filter((_, index) => index !== active.slot));
    setActive(null);
  };

  // Правки ряда хранятся по его направлению: переставил направления —
  // графики переехали вместе с ними.
  const activeRow = active && active.kind === 'chart' ? rows[active.row] : null;

  // Последний выбор побеждает: выбранный график снимается с правок
  // направлений, которых сейчас нет на слайде, — вернёшь направление,
  // и он не встанет во второй ряд.
  const chooseChart = (key) => {
    focusSlot(active);
    if (key !== activeRow.keys[active.part]) {
      const onSlide = new Set(rows.map((row) => row.title));
      const cleaned = Object.fromEntries(Object.entries(charts).map(([title, keys]) => [
        title,
        onSlide.has(title) || !Array.isArray(keys) ? keys : keys.map((item) => (item === key ? null : item)),
      ]));
      saveCharts({ ...cleaned, [activeRow.title]: withChoice(activeRow, active.part, key) });
    }
    setActive(null);
  };

  const removeChart = () => {
    focusSlot(active);
    saveCharts({ ...charts, [activeRow.title]: withoutPart(activeRow, active.part) });
    setActive(null);
  };

  const resetRow = () => {
    focusSlot(active);
    const next = { ...charts };
    delete next[activeRow.title];
    saveCharts(next);
    setActive(null);
  };

  // restore — список закрыли клавиатурой: фокус обратно на блок;
  // при клике мимо фокус остаётся там, куда кликнули
  const closeMenu = useCallback((restore) => {
    if (restore) focusSlot(active);
    setActive(null);
  }, [active]);

  // Повторный клик по тому же месту закрывает список плавно, клик по
  // другому — сначала доигрывает исчезновение, потом открывает новый.
  // Пока список исчезает, клики не принимаются: иначе отложенный выбор
  // потерялся бы вместе со старым списком.
  const clickSlot = (slot) => {
    const menu = menuRef.current;
    if (menu && menu.isLeaving()) return;
    if (!active || !menu) {
      setActive(slot);
    } else if (slotKey(slot) === slotKey(active)) {
      menu.close();
    } else {
      menu.switchTo(() => setActive(slot));
    }
  };

  let menu = null;
  if (active && active.kind === 'dir') {
    menu = (
      <DirectionMenu
        key={slotKey(active)}
        ref={menuRef}
        slot={active.slot}
        directions={directions}
        onChoose={chooseDirection}
        onRemove={removeDirection}
        onClose={closeMenu}
      />
    );
  } else if (activeRow) {
    menu = (
      <ChartMenu
        key={slotKey(active)}
        ref={menuRef}
        rows={rows}
        row={activeRow}
        part={active.part}
        missing={missing}
        onChoose={chooseChart}
        onRemove={removeChart}
        onReset={resetRow}
        onClose={closeMenu}
      />
    );
  }

  return (
    <div className="slide-picker">
      <div className="slide-picker__list">
        <p className="slide-picker__hint">Слайд страны «{country.name}»</p>
        <ol className="slide-picker__rows">
          {rows.map((row) => (
            <li key={row.title} className="slide-picker__row">
              <span className="slide-picker__row-title">{row.category}</span>
              <span className="slide-picker__row-charts">
                {row.keys.some(Boolean)
                  ? row.keys.filter(Boolean).map((key) => chartItem(key).title).join(' · ')
                  : 'пусто'}
                {row.custom && <span className="slide-picker__note">изменено вручную</span>}
              </span>
            </li>
          ))}
        </ol>
        <p className="slide-picker__hint slide-picker__hint_gap">
          Карта и заголовок на слайде всегда. Направления — кликом по блоку справа,
          графики — кликом по графику в ряду или по пустому месту.
        </p>
        <button
          type="button"
          className="header__page"
          onClick={() => downloadJson(choiceFile(country.code, directions, charts), 'choice.json')}
        >
          Скачать выбор
        </button>
      </div>

      <div className="slide-picker__sheet">
        <Slide
          country={source}
          directions={directions}
          rows={rows}
          active={active}
          onSlotClick={clickSlot}
          menu={menu}
        />
      </div>
    </div>
  );
};

export default SlidePicker;
