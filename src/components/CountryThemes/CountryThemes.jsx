import React, {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';
import PickerMenu from '../Slide/PickerMenu';
import { useSheet } from '../../contexts/SheetContext';
import { DIRECTION_MAX, directionGroups } from '../../utils/slideContent';
import { directionLabel, slideText as t } from '../../utils/slideLang';
import {
  CHOICE_EVENT, clearDirections, directionsOrigin, readCharts, readDirections, readMap,
  writeCharts, writeDirections, writeMap,
} from '../../utils/slideChoice';
import './CountryThemes.css';

// «Темы стран»: кнопка в шапке слайда на месте «Лист 1». Наведение
// показывает таблицу — все страны и выбранные у них темы (направления
// правой колонки слайда, без суб-направлений). Таблица открыта, пока над ней мышь или открыт
// список выбора; уходит — когда мышь ушла, по Esc или клику мимо.
//
// Тема в ячейке — «чип»: щелчок открывает тот же список, что у блока
// направления на слайде (PickerMenu: список направлений, поиск, «тема N» у занятых),
// крестик убирает тему сразу, «Отменить» в шапке таблицы её возвращает.
// Предвыбор (страну ещё не трогали, темы — из разметки её проектов)
// показан бледнее. Щелчок по стране открывает её слайд.

const OPEN_DELAY = 120;
const CLOSE_DELAY = 280;
const UNDO_MS = 6000;
const SLOTS = Array.from({ length: DIRECTION_MAX }, (_, index) => index);

// Новый список тем страны после выбора на месте slot: тема из соседней
// ячейки меняется с этой местами, пустая ячейка добавляет тему в конец.
const withTheme = (list, slot, title) => {
  const next = [...list];
  const from = next.indexOf(title);
  if (slot >= next.length) {
    if (from < 0) next.push(title);
    return next;
  }
  if (from >= 0 && from !== slot) next[from] = next[slot];
  next[slot] = title;
  return next;
};

const CountryThemes = () => {
  const {
    country, countries, setCountry, sheetLang: lang,
  } = useSheet();
  const [open, setOpen] = useState(false);
  // «Темы по умолчанию»: вопрос «Вы уверены?» на месте кнопки
  const [confirming, setConfirming] = useState(false);
  const [menu, setMenu] = useState(null);       // { code, name, slot, rect }
  const [undo, setUndo] = useState(null);       // { code, name, list, title }
  const [version, setVersion] = useState(0);
  const root = useRef(null);
  const menuRef = useRef(null);
  const hoverTimer = useRef(null);
  const undoTimer = useRef(null);
  const queued = useRef(null);      // ячейка, по которой щёлкнули, пока список уходил
  const [shift, setShift] = useState(0);

  // ключ — русское название (так хранится выбор), подписи — на языке слайда
  const groups = useMemo(() => [{
    title: t('Направления', 'Directions'),
    items: directionGroups().map((group) => ({ key: group.title, title: directionLabel(group.title) })),
    // подписи из slideLang.js — модульный язык: пересчёт при его смене
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }], [lang]);
  const sorted = useMemo(
    () => [...countries].sort((a, b) => a.name.localeCompare(b.name, lang)),
    [countries, lang]
  );
  const rows = useMemo(() => (open ? sorted.map((item) => ({
    code: item.code,
    name: item.name,
    list: readDirections(item.code),
    origin: directionsOrigin(item.code),
  })) : []),
  // version — выбор поменяли (здесь или на слайде)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [open, sorted, version]);

  useEffect(() => {
    const onChoice = () => setVersion((value) => value + 1);
    window.addEventListener(CHOICE_EVENT, onChoice);
    return () => window.removeEventListener(CHOICE_EVENT, onChoice);
  }, []);

  useEffect(() => () => {
    clearTimeout(hoverTimer.current);
    clearTimeout(undoTimer.current);
  }, []);

  const closeAll = useCallback(() => {
    clearTimeout(hoverTimer.current);
    setMenu(null);
    setOpen(false);
  }, []);

  // Клик мимо и Esc закрывают таблицу. Список выбора живёт поверх
  // страницы (иначе его обрезала бы прокрутка таблицы): клик в нём —
  // клик внутри, а Esc в нём закрывает сначала только его.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => {
      const inside = (root.current && root.current.contains(event.target))
        || (event.target.closest && event.target.closest('.direction-menu'));
      if (!inside) closeAll();
    };
    const onKey = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !menu) closeAll();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, menu, closeAll]);

  const later = (fn, delay) => {
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(fn, delay);
  };
  // Мышь над кнопкой, таблицей или её списком — спрашиваем у самого
  // браузера: список живёт отдельно от таблицы, и счёт входов-выходов
  // сбивался бы.
  const hovered = () => Boolean(root.current && root.current.matches(':hover'))
    || Boolean(document.querySelector('.country-themes__anchor:hover'));
  const closeIfAway = () => later(() => {
    if (!hovered()) setOpen(false);
  }, CLOSE_DELAY);

  const onEnter = () => later(() => setOpen(true), open ? 0 : OPEN_DELAY);
  // пока открыт список выбора, таблица не уходит из-под него
  const onLeave = () => {
    if (menu) {
      clearTimeout(hoverTimer.current);
      return;
    }
    closeIfAway();
  };
  // Список закрылся (выбрали, убрали тему, Esc). Таблица остаётся: мышь
  // могла стоять там, где был список, — за краем таблицы. Уйдёт она,
  // только когда мышь по-настоящему двинется наружу (слушатель ниже).
  const menuDone = () => {
    clearTimeout(hoverTimer.current);
    setMenu(null);
  };
  useEffect(() => {
    if (!open || menu) return undefined;
    const onMove = () => {
      if (!hovered()) closeIfAway();
    };
    document.addEventListener('mousemove', onMove);
    return () => document.removeEventListener('mousemove', onMove);
    // hovered и closeIfAway берут свежие значения через ref и таймер
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, menu]);

  // щёлкнули по ячейке, пока прошлый список доигрывал исчезновение, —
  // её список открывается сразу после
  useEffect(() => {
    if (menu || !queued.current) return;
    const next = queued.current;
    queued.current = null;
    setMenu(next);
  }, [menu]);

  // Таблица не выходит за край окна: в узком окне сдвигается влево.
  useLayoutEffect(() => {
    if (!open || !root.current) return;
    const card = root.current.querySelector('.country-themes__card');
    if (!card) return;
    const left = root.current.getBoundingClientRect().left;
    const room = document.documentElement.clientWidth - 16;
    setShift(Math.min(0, room - left - card.offsetWidth));
  }, [open]);

  const save = (code, list) => writeDirections(code, list);

  const remove = (row, slot) => {
    const title = row.list[slot];
    save(row.code, row.list.filter((_, index) => index !== slot));
    clearTimeout(undoTimer.current);
    setUndo({
      code: row.code, name: row.name, list: row.list, title,
    });
    undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
  };

  const restore = () => {
    if (!undo) return;
    clearTimeout(undoTimer.current);
    save(undo.code, undo.list);
    setUndo(null);
  };

  // Всё к исходному состоянию: темы — к предвыбору (clearDirections),
  // графики рядов — по умолчанию (пустая правка: дев-сервер убирает
  // страну из файла выбора). В браузере и в файле выбора.
  const resetAll = () => {
    changed.forEach((row) => {
      if (row.origin === 'chosen') clearDirections(row.code);
      if (row.charts) writeCharts(row.code, {});
      // левая колонка, выбранная вручную (места или карта), — снова по
      // умолчанию: графики под направления
      if (row.map) writeMap(row.code, null);
    });
    clearTimeout(undoTimer.current);
    setUndo(null);
    setConfirming(false);
  };

  useEffect(() => {
    if (!open) setConfirming(false);
  }, [open]);

  // Повторный щелчок по той же ячейке закрывает список, по другой —
  // список сначала доигрывает исчезновение и открывается на новом месте.
  const openMenu = (row, slot, event) => {
    const cell = event.currentTarget.closest('.country-themes__cell');
    const next = {
      code: row.code, name: row.name, slot, rect: cell.getBoundingClientRect(),
    };
    const current = menuRef.current;
    if (current && current.isLeaving()) {
      queued.current = next;
      return;
    }
    if (!menu || !current) setMenu(next);
    else if (menu.code === row.code && menu.slot === slot) current.close();
    else current.switchTo(() => setMenu(next));
  };

  const focusCell = (code, slot) => requestAnimationFrame(() => {
    const target = root.current
      && root.current.querySelector(`[data-cell="${code}-${slot}"] .country-themes__open`);
    if (target) target.focus({ preventScroll: true });
  });

  const menuRow = menu && rows.find((row) => row.code === menu.code);
  let picker = null;
  if (menu && menuRow) {
    const { list } = menuRow;
    const at = (key) => list.indexOf(key);
    const isNew = menu.slot >= list.length;
    picker = createPortal(
      <div
        className="country-themes__anchor"
        style={{
          left: menu.rect.left, top: menu.rect.top, width: menu.rect.width, height: menu.rect.height,
        }}
      >
        <PickerMenu
          key={`${menu.code}-${menu.slot}`}
          ref={menuRef}
          ids={`theme-menu-${menu.code}-${menu.slot}`}
          slotLabel={`${menu.name} · ${t('тема', 'theme')} ${Math.min(menu.slot, list.length) + 1}`}
          currentKey={isNew ? null : list[menu.slot]}
          groups={groups}
          usedLabel={(key) => (at(key) >= 0 && at(key) !== menu.slot ? `${t('тема', 'theme')} ${at(key) + 1}` : null)}
          isLocked={(key) => isNew && at(key) >= 0}
          lockedTitle={(key) => `${t('Уже стоит темой', 'Already theme')} ${at(key) + 1}`}
          placeholder={t('Поиск: энергия, логистика…', 'Search: energy, logistics…')}
          searchLabel={t('Поиск темы', 'Search themes')}
          dialogLabel={`${t('Тема страны', 'Theme of')} «${menu.name}»`}
          groupsLabel={t('Направления', 'Directions')}
          footer={isNew ? [] : [{
            label: t('Убрать тему', 'Remove theme'),
            onClick: () => {
              remove(menuRow, menu.slot);
              menuDone();
            },
          }]}
          focusOwn={() => focusCell(menu.code, menu.slot)}
          keepOpenOn=".country-themes__open"
          onChoose={(key) => {
            save(menu.code, withTheme(list, menu.slot, key));
            focusCell(menu.code, Math.min(menu.slot, list.length));
            menuDone();
          }}
          onClose={(restoreFocus) => {
            if (restoreFocus) focusCell(menu.code, menu.slot);
            menuDone();
          }}
        />
      </div>,
      document.body
    );
  }

  const chosen = rows.filter((row) => row.origin === 'chosen').length;
  // страны, где что-то меняли: темы, графики рядов или графики вместо карты
  const changed = rows
    .map((row) => ({
      ...row,
      charts: Object.keys(readCharts(row.code)).length > 0,
      map: readMap(row.code) !== null,
    }))
    .filter((row) => row.origin === 'chosen' || row.charts || row.map);

  // Галочка у страны: стоит — темы выбраны; поставить — подтвердить
  // предвыбор как есть, снять — вернуть страну к предвыбору.
  const confirm = (row) => {
    if (row.origin === 'chosen') clearDirections(row.code);
    else writeDirections(row.code, row.list);
  };

  return (
    <div
      ref={root}
      className="country-themes"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
    >
      <button
        type="button"
        className={`header__page ${open ? 'header__page_active' : ''}`}
        aria-expanded={open}
        aria-controls="country-themes-table"
        // щелчок только открывает: наведение могло открыть таблицу раньше
        // щелчка, и тот бы её тут же закрыл
        onClick={() => {
          clearTimeout(hoverTimer.current);
          setOpen(true);
        }}
      >
        {t('Темы стран', 'Country themes')}
      </button>

      {open && (
        <div className="country-themes__pop" style={shift ? { left: shift } : undefined}>
          <div id="country-themes-table" className="country-themes__card" role="region" aria-label={t('Темы стран', 'Country themes')}>
            <div className="country-themes__head">
              <span className="country-themes__title">{t('Темы стран', 'Country themes')}</span>
              {!confirming && (undo ? (
                <span className="country-themes__undo" role="status">
                  {`«${undo.title}» убрана у страны «${undo.name}»`}
                  <button type="button" className="country-themes__undo-button" onClick={restore}>Отменить</button>
                </span>
              ) : (
                <span className="country-themes__count">
                  {t(`выбрано у ${chosen} из ${rows.length} · бледным – предвыбор, галочка подтверждает его`,
                    `chosen for ${chosen} of ${rows.length} · pale – suggested, the tick confirms it`,
                    `choisi pour ${chosen} sur ${rows.length} · en pâle : présélection, la coche la confirme`)}
                </span>
              ))}
              {confirming ? (
                <span className="country-themes__confirm" role="alert">
                  {t(`Вы уверены? Темы и графики по умолчанию вернутся у ${changed.length} ${changed.length % 10 === 1 && changed.length % 100 !== 11 ? 'страны' : 'стран'}`,
                    `Are you sure? Default themes and charts will return for ${changed.length} ${changed.length === 1 ? 'country' : 'countries'}`,
                    `Vous êtes sûr ? Les thèmes et graphiques par défaut reviendront pour ${changed.length} pays`)}
                  <button type="button" className="country-themes__confirm-yes" onClick={resetAll}>
                    {t('Да, вернуть', 'Yes, restore', 'Oui, rétablir')}
                  </button>
                  <button type="button" className="country-themes__undo-button" onClick={() => setConfirming(false)}>
                    {t('Отмена', 'Cancel', 'Annuler')}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className="country-themes__reset"
                  disabled={!changed.length}
                  title={t('Вернуть темы и графики по умолчанию для всех стран',
                    'Restore default themes and charts for all countries',
                    'Rétablir les thèmes et graphiques par défaut pour tous les pays')}
                  onClick={() => setConfirming(true)}
                >
                  {t('Всё по умолчанию', 'Reset to defaults', 'Tout par défaut')}
                </button>
              )}
            </div>
            <div
              className="country-themes__scroll"
              onScroll={() => menuRef.current && menuRef.current.close()}
            >
              <table className="country-themes__table">
                <thead>
                  <tr>
                    <th scope="col">{t('Страна', 'Country')}</th>
                    {SLOTS.map((slot) => <th key={slot} scope="col">{t('Тема', 'Theme')} {slot + 1}</th>)}
                    <th scope="col" className="country-themes__check-head">{t('Выбрано', 'Chosen')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.code}
                      className={[
                        'country-themes__row',
                        row.code === country.code ? 'country-themes__row_current' : '',
                        row.origin === 'suggested' ? 'country-themes__row_suggested' : '',
                      ].filter(Boolean).join(' ')}
                    >
                      <th scope="row">
                        <button
                          type="button"
                          className="country-themes__country"
                          onClick={() => setCountry(row.code)}
                        >
                          {row.name}
                        </button>
                      </th>
                      {SLOTS.map((slot) => {
                        const title = row.list[slot];
                        const isOpen = Boolean(menu) && menu.code === row.code && menu.slot === slot;
                        let cell = null;
                        if (title) {
                          cell = (
                            <div className={`country-themes__chip ${isOpen ? 'is-open' : ''}`}>
                              <button
                                type="button"
                                className="country-themes__open"
                                aria-haspopup="dialog"
                                aria-expanded={isOpen}
                                onClick={(event) => openMenu(row, slot, event)}
                              >
                                <span className="country-themes__theme">{directionLabel(title)}</span>
                              </button>
                              <button
                                type="button"
                                className="country-themes__remove"
                                aria-label={`Убрать тему «${title}» у страны «${row.name}»`}
                                title={t('Убрать тему', 'Remove theme')}
                                onClick={() => remove(row, slot)}
                              >
                                <svg viewBox="0 0 16 16" aria-hidden="true">
                                  <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                                </svg>
                              </button>
                            </div>
                          );
                        } else if (slot === row.list.length) {
                          cell = (
                            <button
                              type="button"
                              className={`country-themes__open country-themes__add ${isOpen ? 'is-open' : ''}`}
                              aria-haspopup="dialog"
                              aria-expanded={isOpen}
                              onClick={(event) => openMenu(row, slot, event)}
                            >
                              {t('+ Тема', '+ Theme')}
                            </button>
                          );
                        }
                        return (
                          <td key={slot} className="country-themes__cell" data-cell={`${row.code}-${slot}`}>
                            {cell}
                          </td>
                        );
                      })}
                      <td className="country-themes__check">
                        <input
                          type="checkbox"
                          className="country-themes__confirm"
                          checked={row.origin === 'chosen'}
                          disabled={row.origin === 'none'}
                          aria-label={`Темы страны «${row.name}» выбраны`}
                          title={row.origin === 'chosen'
                            ? 'Темы выбраны – снять, чтобы вернуть предвыбор'
                            : 'Предвыбор – отметить, чтобы перевести в выбор'}
                          onChange={() => confirm(row)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {picker}
    </div>
  );
};

export default CountryThemes;
