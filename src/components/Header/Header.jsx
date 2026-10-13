import React from 'react';
import CountrySelect from '../CountrySelect/CountrySelect';
import CountryNotes from '../CountryNotes/CountryNotes';
import ExportButton from '../ExportButton/ExportButton';
import CountryThemes from '../CountryThemes/CountryThemes';
import { useSheet } from '../../contexts/SheetContext';
import { showRoute } from '../../utils/route';
import { PAGES } from '../../utils/constants/constants';
import { countEdits, toCountryFile, downloadJson } from '../../utils/edits';
import './Header.css';

const Header = ({ view = 'sheet', setView }) => {
  const {
    country, countries, setCountry, page, setPage,
    isEditing, edits, resetAll,
  } = useSheet();

  const changed = countEdits(edits);

  // Правки живут в браузере. Файл страны кладётся в src/data/countries,
  // после чего контент едет вместе с проектом, а не только в этом браузере.
  const handleSave = () => {
    downloadJson(toCountryFile(country, edits), `${country.code}.json`);
  };

  return (
    <header className="header">
      <div className="header__inner">
        <div className="header__brand">
          <h1 className="header__title">Мини-бриф по стране</h1>
        </div>

        <div className="header__controls">
          {/* Переключатель формата: дашборд и отдельный слайд. Адрес
              меняется, чтобы ссылку можно было отправить. */}
          <div className="header__pages">
            {[['sheet', 'Дашборд'], ['slide', 'Слайд']].map(([mode, title]) => (
              <button
                key={mode}
                type="button"
                className={`header__page ${view === mode ? 'header__page_active' : ''}`}
                onClick={() => {
                  if (setView) setView(mode);
                  showRoute(mode, country.code);
                }}
              >
                {title}
              </button>
            ))}
          </div>

          {/* Кнопки листов нужны только дашборду. На слайде они прячутся,
              но место держат: шапка не дёргается, «Дашборд» и «Слайд» и всё
              справа остаются на своих местах. На месте «Лист 1» у слайда —
              «Темы стран». */}
          <div className="header__sheets">
            <div
              className={`header__pages ${view === 'sheet' ? '' : 'header__pages_hidden'}`}
              aria-hidden={view !== 'sheet'}
            >
              {PAGES.map((item) => (
                <button
                  key={item}
                  type="button"
                  className={`header__page ${page === item ? 'header__page_active' : ''}`}
                  tabIndex={view === 'sheet' ? undefined : -1}
                  onClick={() => setPage(item)}
                >
                  Лист {item}
                </button>
              ))}
            </div>
            {view === 'slide' && <CountryThemes />}
          </div>

          <CountrySelect
            value={country.code}
            countries={countries}
            onChange={setCountry}
            mode={view}
          />

          <CountryNotes />

          {/* Временно скрыто: кнопка ручного редактирования текста.
          <button
            type="button"
            className={`header__page ${isEditing ? 'header__page_active' : ''}`}
            onClick={() => setIsEditing(!isEditing)}
          >
            {isEditing ? 'Готово' : 'Править текст'}
          </button>
          */}

          {isEditing && changed > 0 && (
            <>
              <button type="button" className="header__page" onClick={handleSave}>
                Скачать {country.code}.json ({changed})
              </button>
              <button type="button" className="header__page" onClick={resetAll}>
                Сбросить
              </button>
            </>
          )}

          <ExportButton view={view} />
        </div>
      </div>
    </header>
  );
};

export default Header;
