import React, {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import Slide from './Slide';
import DirectionMenu from './DirectionMenu';
import ChartMenu from './ChartMenu';
import { missingBlocks } from '../../utils/slideContent';
import {
  missingCharts, resolveRows, restorePart, withChoice, withoutPart,
} from '../../utils/slideRows';
import {
  CHOICE_EVENT, readCharts, readDirections, writeCharts, writeDirections,
} from '../../utils/slideChoice';
import { readRoute, showRoute } from '../../utils/route';
import { useSheet } from '../../contexts/SheetContext';

// Экран формата слайда — сам слайд на всю ширину. Направления выбираются
// кликом по блоку правой колонки, графики — кликом по месту в ряду: у блока
// выпадает список. Темы всех стран — в таблице «Темы стран» в шапке. Ряды идут за первыми тремя
// направлениями, их графики по умолчанию — из привязки к направлению.
// Выбор живёт в браузере (slideChoice.js), в адресе — только экран
// и страна (route.js).
const slotKey = (slot) => (slot.kind === 'dir' ? `dir-${slot.slot}` : `chart-${slot.row}-${slot.part}`);

const SlidePicker = () => {
  // slideSource — контент на языке слайда (на английском — с явным
  // английским текстом шаблонных абзацев, SheetContext)
  const {
    country, slideSource, setCountry, sheetLang,
  } = useSheet();

  // Страна берётся из адреса (#/slide/KEN) один раз, при открытии; дальше
  // адрес идёт за выбранной страной. Пока в контексте ещё страна по
  // умолчанию, адрес не переписывается — иначе ссылка потерялась бы.
  const linked = useRef(false);
  useEffect(() => {
    if (!linked.current) {
      linked.current = true;
      const code = readRoute().country;
      if (code && code !== country.code) {
        setCountry(code);
        return;
      }
    }
    showRoute('slide', country.code);
  }, [country.code, setCountry]);

  const [directions, setDirections] = useState([]);
  const [charts, setCharts] = useState({});
  const [active, setActive] = useState(null);
  const menuRef = useRef(null);

  // Выбор страны читается при смене страны. Запись выбора в файл проекта
  // пересобирает модули на лету, и React перезапускает эффекты — без
  // проверки открытый в этот момент список закрывался бы.
  const shownCode = useRef(null);
  useEffect(() => {
    if (shownCode.current === country.code) return;
    shownCode.current = country.code;
    const list = readDirections(country.code);
    setDirections(list);
    setCharts(readCharts(country.code));
    setActive(null);
  }, [country.code]);

  // темы страны поменяли в таблице «Темы стран» в шапке
  useEffect(() => {
    const onChoice = (event) => {
      if (event.detail && event.detail.code !== country.code) return;
      setDirections(readDirections(country.code));
      setCharts(readCharts(country.code));
    };
    window.addEventListener(CHOICE_EVENT, onChoice);
    return () => window.removeEventListener(CHOICE_EVENT, onChoice);
  }, [country.code]);

  // страна отдаётся слайду вместе с правками листа: контент один и тот же
  const source = useMemo(() => ({ ...country, ...slideSource }), [country, slideSource]);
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
  // и он не встанет во второй ряд. Правка, от которой ничего не
  // осталось, убирается совсем: ряд вернётся с графиками по умолчанию,
  // а не пустым «изменено вручную».
  const withoutElsewhere = (source, key) => {
    const onSlide = new Set(rows.map((row) => row.title));
    const cleaned = {};
    Object.entries(source).forEach(([title, keys]) => {
      if (onSlide.has(title) || !Array.isArray(keys) || !keys.includes(key)) {
        cleaned[title] = keys;
        return;
      }
      const rest = keys.map((item) => (item === key ? null : item));
      if (rest.some(Boolean)) cleaned[title] = rest;
    });
    return cleaned;
  };

  const chooseChart = (key) => {
    focusSlot(active);
    if (key !== activeRow.keys[active.part]) {
      saveCharts({
        ...withoutElsewhere(charts, key),
        [activeRow.title]: withChoice(activeRow, active.part, key),
      });
    }
    setActive(null);
  };

  // Первоначальный график места — какой стоял бы в ряду без правки
  // (остальные ряды как есть): его и возвращает пункт меню.
  const restore = useMemo(() => {
    if (!activeRow) return null;
    const others = { ...charts };
    delete others[activeRow.title];
    const initial = resolveRows(directions, others, missing)[activeRow.index].keys;
    return restorePart(activeRow, active.part, initial);
  }, [activeRow, active, charts, directions, missing]);

  const restoreChart = () => {
    focusSlot(active);
    const next = { ...restore.keys.reduce(withoutElsewhere, charts) };
    if (restore.next) next[activeRow.title] = restore.next;
    else delete next[activeRow.title];
    saveCharts(next);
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
  // Клик, пока список исчезает, запоминается и открывается, когда старый
  // список уйдёт: отложенный выбор в нём не теряется, а клик не пропадает.
  const queued = useRef(null);
  const clickSlot = (slot) => {
    const menu = menuRef.current;
    if (menu && menu.isLeaving()) {
      queued.current = slot;
      return;
    }
    queued.current = null;
    if (!active || !menu) {
      setActive(slot);
    } else if (slotKey(slot) === slotKey(active)) {
      menu.close();
    } else {
      menu.switchTo(() => {
        const next = queued.current || slot;
        queued.current = null;
        setActive(next);
      });
    }
  };

  // запомненный клик: место могло исчезнуть после выбора — тогда без списка
  useEffect(() => {
    const slot = queued.current;
    if (active || !slot) return;
    queued.current = null;
    if (document.querySelector(`[data-slot="${slotKey(slot)}"]`)) setActive(slot);
  }, [active]);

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
        restore={restore}
        onRestore={restoreChart}
        onReset={resetRow}
        onClose={closeMenu}
      />
    );
  }

  return (
    <div className="slide-picker">
      <div className="slide-picker__sheet">
        <Slide
          // другой язык — другой текст шаблона и высоты блоков: слайд
          // пересчитывается заново
          key={sheetLang}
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
