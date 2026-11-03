import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import Icon from './AtlasIcon';

const AtlasSelect = ({ options, value, onChange, label, className = '', triggerClassName = '' }) => {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [menu, setMenu] = useState({ above: false, height: 360 });
  const root = useRef(null);
  const button = useRef(null);
  const list = useRef(null);
  const closeTimer = useRef(null);
  const listId = useId();
  const selected = options.find(option => option.value === value);

  const placeMenu = useCallback(() => {
    const bounds = button.current.getBoundingClientRect();
    const below = window.innerHeight - bounds.bottom - 12;
    const above = bounds.top - 12;
    const flip = below < 300 && above > below;
    setMenu({ above: flip, height: Math.max(80, Math.min(360, flip ? above : below)) });
  }, []);
  const show = () => {
    clearTimeout(closeTimer.current);
    if (!open) {
      placeMenu();
      setActive(Math.max(0, options.findIndex(option => option.value === value)));
      setOpen(true);
    }
  };
  const hide = () => { clearTimeout(closeTimer.current); setOpen(false); };
  const pick = next => { hide(); onChange(next); };

  useEffect(() => () => clearTimeout(closeTimer.current), []);
  useEffect(() => {
    if (!open) return undefined;
    const outside = event => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('resize', placeMenu);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', placeMenu);
    };
  }, [open, placeMenu]);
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
      setActive(index => event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    } else if (open && ['Enter', ' '].includes(event.key)) {
      event.preventDefault(); pick(options[active].value);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const next = options.map((_, index) => (active + index + 1) % options.length)
        .find(index => options[index].label.toLocaleLowerCase('ru').startsWith(event.key.toLocaleLowerCase('ru')));
      if (next !== undefined) {
        event.preventDefault();
        if (!open) placeMenu();
        setOpen(true); setActive(next);
      }
    }
  };

  return <div className={`atlas-dropdown ${className}`} ref={root} onMouseEnter={show}
    onMouseLeave={() => { closeTimer.current = setTimeout(hide, 180); }} onKeyDown={onKeyDown}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) hide(); }}>
    <button type="button" role="combobox" aria-label={label} aria-haspopup="listbox"
      aria-expanded={open} aria-controls={open ? listId : undefined}
      aria-activedescendant={open ? `${listId}-${active}` : undefined}
      className={`atlas-select atlas-dropdown__trigger ${triggerClassName}`} ref={button} onClick={show} title={selected?.label}>
      <span className="atlas-dropdown__value">{selected?.label}</span><Icon name="chevron" size={14} />
    </button>
    {open && <div className={`atlas-dropdown__menu${menu.above ? ' atlas-dropdown__menu_above' : ''}`}>
      <div className="atlas-dropdown__options" role="listbox" aria-label={label} id={listId} ref={list} style={{ maxHeight: menu.height }}>
        {options.map((option, index) => <button key={option.value} id={`${listId}-${index}`} type="button" role="option"
          aria-selected={option.value === value} tabIndex={-1}
          className={`atlas-dropdown__option${index === active ? ' atlas-dropdown__option_focus' : ''}`}
          onMouseEnter={() => setActive(index)} onClick={() => pick(option.value)}>
          <span>{option.label}</span>{option.value === value && <span aria-hidden="true">✓</span>}
        </button>)}
      </div>
    </div>}
  </div>;
};

export default AtlasSelect;
