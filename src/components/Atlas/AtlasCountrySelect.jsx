import React, { useEffect, useId, useRef, useState } from 'react';
import Icon from './AtlasIcon';

const AtlasCountrySelect = ({ country, countries, onCountry }) => {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef(null);
  const button = useRef(null);
  const list = useRef(null);
  const closeTimer = useRef(null);
  const listId = useId();

  const show = () => {
    clearTimeout(closeTimer.current);
    if (!open) {
      setActive(Math.max(0, countries.findIndex(item => item.code === country.code)));
      setOpen(true);
    }
  };
  const hide = () => { clearTimeout(closeTimer.current); setOpen(false); };
  const pick = code => { hide(); onCountry(code); };

  useEffect(() => () => clearTimeout(closeTimer.current), []);
  useEffect(() => {
    if (!open) return undefined;
    const outside = event => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  useEffect(() => {
    const option = list.current?.children[active];
    if (!open || !option) return;
    const panel = list.current;
    if (option.offsetTop < panel.scrollTop) panel.scrollTop = option.offsetTop;
    if (option.offsetTop + option.offsetHeight > panel.scrollTop + panel.clientHeight) {
      panel.scrollTop = option.offsetTop + option.offsetHeight - panel.clientHeight;
    }
  }, [open, active]);

  const onKeyDown = event => {
    if (event.key === 'Escape') {
      event.preventDefault(); hide(); button.current?.focus();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      if (!open) { show(); return; }
      setActive(index => event.key === 'Home' ? 0 : event.key === 'End' ? countries.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + countries.length) % countries.length);
    } else if (open && ['Enter', ' '].includes(event.key)) {
      event.preventDefault(); pick(countries[active].code);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const next = countries.map((_, index) => (active + index + 1) % countries.length)
        .find(index => countries[index].name.toLocaleLowerCase('ru').startsWith(event.key.toLocaleLowerCase('ru')));
      if (next !== undefined) { event.preventDefault(); setOpen(true); setActive(next); }
    }
  };

  return <div className="atlas-country-nav__switch" ref={root} onMouseEnter={show}
    onMouseLeave={() => { closeTimer.current = setTimeout(hide, 180); }} onKeyDown={onKeyDown}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) hide(); }}>
    <button type="button" role="combobox" aria-label="Страна" aria-haspopup="listbox"
      aria-expanded={open} aria-controls={open ? listId : undefined}
      aria-activedescendant={open ? `${listId}-${countries[active].code}` : undefined}
      className="atlas-select atlas-country-nav__select" ref={button} onClick={show} title={country.name}>
      <span className="atlas-country-nav__value">{country.name}</span><Icon name="chevron" size={14} />
    </button>
    {open && <div className="atlas-country-nav__dropdown">
      <div className="atlas-country-nav__options" role="listbox" aria-label="Выбор страны" id={listId} ref={list}>
        {countries.map((item, index) => <button key={item.code} id={`${listId}-${item.code}`} type="button" role="option"
          aria-selected={item.code === country.code} tabIndex={-1}
          className={`atlas-country-nav__option${index === active ? ' atlas-country-nav__option_focus' : ''}`}
          onMouseEnter={() => setActive(index)} onClick={() => pick(item.code)}>
          <span>{item.name}</span>{item.code === country.code && <span aria-hidden="true">✓</span>}
        </button>)}
      </div>
    </div>}
  </div>;
};

export default AtlasCountrySelect;
