import React, {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import Slide, { slotKey } from './Slide';
import DirectionMenu from './DirectionMenu';
import ChartMenu from './ChartMenu';
import { missingBlocks } from '../../utils/slideContent';
import {
  leftRow, missingCharts, resolveSlide, restorePart, withChoice, withoutPart,
} from '../../utils/slideRows';
import {
  CHOICE_EVENT, MAP_SLOTS, readCharts, readDirections, readMap, writeCharts, writeDirections,
  writeMap,
} from '../../utils/slideChoice';
import { readRoute, showRoute } from '../../utils/route';
import { useSheet } from '../../contexts/SheetContext';

// Экран формата слайда — сам слайд на всю ширину. Направления выбираются
// кликом по блоку правой колонки, графики — кликом по месту в ряду: у блока
// выпадает список. Темы всех стран — в таблице «Темы стран» в шапке. Ряды идут за первыми тремя
// направлениями, их графики по умолчанию — из привязки к направлению.
// Выбор живёт в браузере (slideChoice.js), в адресе — только экран
// и страна (route.js). В левой колонке по умолчанию вместо карты — графики
// под направления рядов (slideRows.js, resolveSlide): места по уровням
// рядов, по половинному графику; их можно сменить, вернуть по умолчанию
// или вернуть карту (переключатель над колонкой).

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
  // левая колонка как сохранена: null — по умолчанию, false — карта,
  // массив — места выбраны вручную (slideChoice.readMap)
  const [mapSlots, setMapSlots] = useState(null);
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
    setMapSlots(readMap(country.code));
    setActive(null);
  }, [country.code]);

  // темы страны поменяли в таблице «Темы стран» в шапке
  useEffect(() => {
    const onChoice = (event) => {
      if (event.detail && event.detail.code !== country.code) return;
      setDirections(readDirections(country.code));
      setCharts(readCharts(country.code));
      setMapSlots(readMap(country.code));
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
  // ряды и места слева — одним правилом с выгрузкой (resolveSlide)
  const resolved = useMemo(
    () => resolveSlide(directions, charts, mapSlots, missing),
    [directions, charts, mapSlots, missing]
  );
  const { rows, left } = resolved;
  const leftCustom = Array.isArray(mapSlots);
  // места слева — для списка графиков как «ряды»: занятое там не ставится
  // в другое место. Подобранные по умолчанию ряды не держат: график,
  // выбранный в ряд, уйдёт с места слева, и туда подберётся другой.
  const leftRows = useMemo(
    () => (left || []).map((key, index) => leftRow(index, key, leftCustom)),
    [left, leftCustom]
  );

  const saveDirections = (next) => {
    setDirections(next);
    writeDirections(country.code, next);
  };
  const saveCharts = (next) => {
    setCharts(next);
    writeCharts(country.code, next);
  };
  const saveMap = (next) => {
    setMapSlots(next);
    writeMap(country.code, next);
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
  // место слева — «ряд» из одного половинного графика
  const activeLeft = active && active.kind === 'left' && left
    ? leftRow(active.slot, left[active.slot], leftCustom) : null;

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
    const initial = resolveSlide(directions, others, mapSlots, missing).rows[activeRow.index].keys;
    return restorePart(activeRow, active.part, initial);
  }, [activeRow, active, charts, directions, missing, mapSlots]);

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

  // Места слева: выбор пишется в своё место, остальные — как стоят сейчас
  // (выбранные вручную — как сохранены, чтобы график без данных у этой
  // страны не стирался из выбора; подобранные — как подобраны). С этого
  // момента места страны выбраны вручную.
  const leftBase = () => Array.from({ length: MAP_SLOTS }, (_, index) => (
    (leftCustom ? mapSlots : left || [])[index] || null));
  const chooseLeft = (key) => {
    focusSlot(active);
    const next = leftBase();
    next[active.slot] = key;
    saveMap(next);
    setActive(null);
  };
  const removeLeft = () => {
    focusSlot(active);
    const next = leftBase();
    next[active.slot] = null;
    saveMap(next);
    setActive(null);
  };
  // места слева — снова по умолчанию, под направления
  const resetLeft = () => {
    focusSlot(active);
    saveMap(null);
    setActive(null);
  };

  // Карта ↔ графики: графики встают пустыми местами, «Вернуть карту»
  // снимает их выбор. Открытый список закрывается.
  // Список, который ещё доигрывает исчезновение после выбора, держит этот
  // выбор до конца анимации: переключение в этот миг сняло бы список вместе
  // с ним — такой клик пропускаем (повторный уже сработает).
  const toggleMap = () => {
    if (menuRef.current && menuRef.current.isLeaving()) return;
    setActive(null);
    // графики → карта; карта → графики по умолчанию
    saveMap(left ? false : null);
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
  } else if (activeLeft) {
    menu = (
      <ChartMenu
        key={slotKey(active)}
        ref={menuRef}
        rows={[...rows, ...leftRows]}
        row={activeLeft}
        part={0}
        missing={missing}
        onChoose={chooseLeft}
        onRemove={removeLeft}
        restore={null}
        onReset={resetLeft}
        onClose={closeMenu}
      />
    );
  } else if (activeRow) {
    menu = (
      <ChartMenu
        key={slotKey(active)}
        ref={menuRef}
        rows={leftCustom ? [...rows, ...leftRows] : rows}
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
          left={left}
          active={active}
          onSlotClick={clickSlot}
          onMapToggle={toggleMap}
          menu={menu}
        />
      </div>
    </div>
  );
};

export default SlidePicker;
