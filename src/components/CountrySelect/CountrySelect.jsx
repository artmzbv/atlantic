import React, { useEffect, useMemo, useRef, useState } from 'react';
import { fillStats } from '../../utils/coverage';
import './CountrySelect.css';

// Выбор страны и прогресс заполнения — один контрол: в списке каждая
// страна показана с баром и процентом заполненности (по канону сшивки,
// см. utils/coverage.js). Полностью заполненные — в топе, с галочкой
// слева и 100% справа; остальные — по убыванию заполненности.
const CountrySelect = ({ value, countries, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  // строка, выделенная с клавиатуры: стрелки двигают, Enter выбирает
  const [focusIndex, setFocusIndex] = useState(0);
  const anchor = useRef(null);
  const card = useRef(null);

  // контент стран статичен в рамках сессии — считаем один раз
  const stats = useMemo(() => fillStats(countries), [countries]);
  const current = stats.find((row) => row.code === value);

  // поиск по имени или коду; порядок остаётся «по заполненности»
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? stats.filter((row) => row.name.toLowerCase().includes(needle)
      || row.code.toLowerCase().includes(needle))
    : stats;

  const toggle = () => {
    setQuery('');
    // список открывается с подсветкой на текущей стране
    setFocusIndex(Math.max(0, stats.findIndex((row) => row.code === value)));
    setIsOpen((open) => !open);
  };

  const pick = (code) => {
    onChange(code);
    setIsOpen(false);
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
      if (!anchor.current?.contains(evt.target)) setIsOpen(false);
    };
    const onKey = (evt) => {
      if (evt.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen]);

  return (
    <div className="country-select" ref={anchor}>
      <span className="country-select__label">Страна</span>
      {/* карточка позиционируется от этой обёртки — прикреплена к полю */}
      <div className="country-select__control">
        <button
          type="button"
          className={`country-select__field ${isOpen ? 'country-select__field_open' : ''}`}
          onClick={toggle}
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
              placeholder="Поиск страны…"
              value={query}
              autoFocus
              onChange={(evt) => { setQuery(evt.target.value); setFocusIndex(0); }}
              onKeyDown={onSearchKey}
            />
            {visible.length === 0 && (
              <div className="country-select__empty">Ничего не найдено</div>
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
                title={`закрыто блоков: ${row.filled} из ${row.total}`
                  + (row.gaps.length ? `\nНет: ${row.gaps.map((gap) => (
                    gap.filled === 0 ? gap.name : `${gap.name} ${gap.filled}/${gap.total}`
                  )).join(', ')}` : '')}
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
                <span className="country-select__roadmap">
                  {`ДК: ${row.hasRoadmap ? 'есть' : 'нет'}`}
                </span>
                {row.gaps.length > 0 && (
                  <span className="country-select__miss">
                    {`Нет: ${row.gaps.map((gap) => (
                      gap.filled === 0 ? gap.name : `${gap.name} ${gap.filled}/${gap.total}`
                    )).join(' · ')}`}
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
