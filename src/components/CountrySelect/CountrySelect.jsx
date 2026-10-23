import React, {
  useEffect, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import { fillStats } from '../../utils/coverage';
import { slideStats } from '../../utils/slideProgress';
import { CHOICE_EVENT } from '../../utils/slideChoice';
import { ui } from '../../utils/lang';
import './CountrySelect.css';

// Выбор страны и прогресс заполнения — один контрол: в списке каждая
// страна показана с баром и процентом заполненности (по канону сшивки,
// см. utils/coverage.js). Полностью заполненные — в топе, с галочкой
// слева и 100% справа; остальные — по убыванию заполненности.
//
// Во вкладке «Слайд» бар другой — готовность слайда страны
// (utils/slideProgress.js): сколько мест занято темами и графиками и выбраны
// ли темы вручную. Он пересчитывается при каждой правке выбора — на слайде
// или в таблице «Темы стран». После бара там только процент, а откуда темы
// и чего не хватает — во второй строке. У готового слайда (галочка, 100%)
// второй строки нет — как у дашборда без пробелов.
//
// Список раскрывается уже при наведении на поле (с короткой задержкой,
// чтобы не вспыхивать под пролетающей мышью) и уходит, когда мышь ушла,
// если в поиске ничего не набрано. Щелчок по полю только открывает:
// наведение уже открыло список, и щелчок не должен его захлопнуть.
const OPEN_DELAY = 120;
const CLOSE_DELAY = 280;

// подпись пробела дашборда: блок, с долей закрытого, если начат
const gapText = (gap) => (gap.filled === 0 ? gap.name : `${gap.name} ${gap.filled}/${gap.total}`);

const CountrySelect = ({
  value, countries, onChange, mode = 'sheet', lang = 'ru',
}) => {
  const slide = mode === 'slide';
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  // строка, выделенная с клавиатуры: стрелки двигают, Enter выбирает
  const [focusIndex, setFocusIndex] = useState(0);
  const anchor = useRef(null);
  const control = useRef(null);
  const card = useRef(null);
  const timer = useRef(null);

  // контент стран статичен в рамках сессии — считаем один раз
  const sheetStats = useMemo(() => fillStats(countries), [countries]);
  // готовность слайдов зависит от выбора — пересчёт при каждой его правке;
  // до первой отрисовки, чтобы в шапке не мелькнул процент дашборда
  const [slideRows, setSlideRows] = useState(null);
  useLayoutEffect(() => {
    if (!slide) return undefined;
    const update = () => setSlideRows(slideStats(countries));
    update();
    window.addEventListener(CHOICE_EVENT, update);
    return () => window.removeEventListener(CHOICE_EVENT, update);
  }, [slide, countries]);
  const stats = slide && slideRows ? slideRows : sheetStats;
  const current = stats.find((row) => row.code === value);

  // поиск по имени или коду; порядок остаётся «по заполненности»
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? stats.filter((row) => row.name.toLowerCase().includes(needle)
      || row.code.toLowerCase().includes(needle))
    : stats;

  const open = () => {
    clearTimeout(timer.current);
    if (isOpen) return;
    setQuery('');
    // список открывается с подсветкой на текущей стране
    setFocusIndex(Math.max(0, stats.findIndex((row) => row.code === value)));
    setIsOpen(true);
  };

  const close = () => {
    clearTimeout(timer.current);
    setIsOpen(false);
  };

  const onEnter = () => {
    clearTimeout(timer.current);
    if (!isOpen) timer.current = setTimeout(open, OPEN_DELAY);
  };

  // набранный поиск не теряется, если мышь на миг соскочила со списка
  const onLeave = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (control.current && control.current.matches(':hover')) return;
      if (query.trim()) return;
      setIsOpen(false);
    }, CLOSE_DELAY);
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  const pick = (code) => {
    onChange(code);
    close();
  };

  // выделенная строка не выходит за край прокрутки
  useEffect(() => {
    card.current?.querySelector(`[data-idx="${focusIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [focusIndex, isOpen]);

  const onSearchKey = (evt) => {
    if (evt.key === 'ArrowDown') {
      evt.preventDefault();
      setFocusIndex((index) => Math.min(index + 1, visible.length - 1));
    } else if (evt.key === 'ArrowUp') {
      evt.preventDefault();
      setFocusIndex((index) => Math.max(index - 1, 0));
    } else if (evt.key === 'Enter' && visible[focusIndex]) {
      pick(visible[focusIndex].code);
    }
  };

  // закрытие кликом мимо карточки и по Escape
  useEffect(() => {
    if (!isOpen) return undefined;
    const onClick = (evt) => {
      if (!anchor.current?.contains(evt.target)) close();
    };
    const onKey = (evt) => {
      if (evt.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen]);

  return (
    <div className={slide ? 'country-select country-select_slide' : 'country-select'} ref={anchor}>
      <span className="country-select__label">{ui(lang, 'country')}</span>
      {/* карточка позиционируется от этой обёртки — прикреплена к полю */}
      <div
        className="country-select__control"
        ref={control}
        onMouseEnter={onEnter}
        onMouseLeave={onLeave}
      >
        <button
          type="button"
          className={`country-select__field ${isOpen ? 'country-select__field_open' : ''}`}
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          onClick={open}
        >
          <span className="country-select__current">{current?.name || value}</span>
          <span className="country-select__meta">{current ? `${current.percent}%` : ''}</span>
          <span className="country-select__caret" aria-hidden="true">▾</span>
        </button>

        {isOpen && (
          <div className="country-select__card" role="listbox" ref={card}>
            <input
              type="text"
              className="country-select__search"
              placeholder={ui(lang, 'search')}
              value={query}
              autoFocus
              onChange={(evt) => { setQuery(evt.target.value); setFocusIndex(0); }}
              onKeyDown={onSearchKey}
            />
            {visible.length === 0 && (
              <div className="country-select__empty">{ui(lang, 'nothing')}</div>
            )}
            {visible.map((row, index) => (
              <button
                key={row.code}
                type="button"
                role="option"
                data-code={row.code}
                data-idx={index}
                aria-selected={row.code === value}
                className={`country-select__row ${row.code === value ? 'country-select__row_active' : ''}`
                  + `${index === focusIndex ? ' country-select__row_focus' : ''}`}
                onMouseEnter={() => setFocusIndex(index)}
                title={slide
                  ? `занято мест на слайде: ${row.filled} из ${row.total}\n${row.status}`
                    + (row.gaps.length ? `\n${row.gaps.join(', ')}` : '')
                  : `закрыто блоков: ${row.filled} из ${row.total}`
                    + (row.gaps.length ? `\nНет: ${row.gaps.map(gapText).join(', ')}` : '')}
                onClick={() => pick(row.code)}
              >
                <span className={`country-select__check ${row.complete ? 'country-select__check_done' : ''}`}>
                  {row.complete ? '✓' : ''}
                </span>
                <span className="country-select__name">{row.name}</span>
                <span className="country-select__bar">
                  <span
                    className="country-select__fill"
                    style={{ width: `${row.percent}%` }}
                  />
                </span>
                <span className="country-select__percent">{`${row.percent}%`}</span>
                {/* «ДК: есть/нет» — по карточкам листа 3; не нужен (решение
                    автора, 2026-10-23)
                {!slide && (
                  <span className="country-select__roadmap">
                    {`ДК: ${row.hasRoadmap ? 'есть' : 'нет'}`}
                  </span>
                )} */}
                {slide && !row.complete && (
                  <span className="country-select__miss">
                    {[row.status, ...row.gaps].join(' · ')}
                  </span>
                )}
                {!slide && row.gaps.length > 0 && (
                  <span className="country-select__miss">
                    {`Нет: ${row.gaps.map(gapText).join(' · ')}`}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default CountrySelect;
