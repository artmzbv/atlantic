import React, { useEffect, useRef, useState } from 'react';
import notes from '../../data/notes.json';
import { useSheet } from '../../contexts/SheetContext';
import { ui } from '../../utils/lang';
import './CountryNotes.css';

// Порядок агентств в заметке: сначала Coface, затем Allianz — и в сильных
// сторонах, и в слабых, чтобы колонки читались одинаково.
const AGENCIES = [
  { key: 'coface', title: 'Coface' },
  { key: 'allianz', title: 'Allianz' },
];

const COLUMNS = [
  { key: 'strength', title: 'Сильные стороны' },
  { key: 'weak', title: 'Слабые стороны' },
];

const NotesColumn = ({ note, column }) => (
  <div className="country-notes__column">
    <h3 className="country-notes__heading">{column.title}</h3>
    {AGENCIES.map(({ key, title }) => {
      const points = note[key]?.[column.key] || [];
      // агентство без оценки не показывается — пустой заголовок обещал бы текст
      if (!points.length) return null;
      return (
        <section key={key} className="country-notes__agency">
          <h4 className="country-notes__source">{title}</h4>
          <ul className="country-notes__list">
            {points.map((point) => (
              <li key={point} className="country-notes__point">{point}</li>
            ))}
          </ul>
        </section>
      );
    })}
  </div>
);

const CountryNotes = () => {
  const { country, lang } = useSheet();
  const [isOpen, setIsOpen] = useState(false);
  const [top, setTop] = useState(0);
  const timer = useRef(null);
  const anchor = useRef(null);

  const note = notes[country.code];

  // курсор идёт от кнопки к самой карточке через зазор, поэтому закрытие
  // откладывается: за это время мышь успевает дойти до заметки
  const open = () => {
    clearTimeout(timer.current);
    // карточка встаёт под кнопкой, а не поверх шапки — иначе она закрывает
    // и выбор страны, и саму кнопку
    const box = anchor.current?.getBoundingClientRect();
    if (box) setTop(box.bottom + 8);
    setIsOpen(true);
  };

  const close = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setIsOpen(false), 160);
  };

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { setIsOpen(false); }, [country.code]);

  if (!note) return null;

  return (
    <div
      className="country-notes"
      ref={anchor}
      onMouseEnter={open}
      onMouseLeave={close}
    >
      <button
        type="button"
        className={`header__page ${isOpen ? 'header__page_active' : ''}`}
        onFocus={open}
        onBlur={close}
      >
        {ui(lang, 'note')}
      </button>

      {isOpen && (
        <div className="country-notes__card" role="tooltip" style={{ top }}>
          <div className="country-notes__columns">
            {COLUMNS.map((column) => (
              <NotesColumn key={column.key} note={note} column={column} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default CountryNotes;
