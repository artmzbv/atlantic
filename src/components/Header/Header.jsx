import React from 'react';
import CountrySelect from '../CountrySelect/CountrySelect';
import CountryNotes from '../CountryNotes/CountryNotes';
import ExportButton from '../ExportButton/ExportButton';
import CountryThemes from '../CountryThemes/CountryThemes';
import { useSheet } from '../../contexts/SheetContext';
import { showRoute } from '../../utils/route';
import { PAGES } from '../../utils/constants/constants';
import { countEdits, toCountryFile, downloadJson } from '../../utils/edits';
import { LANGS, LANG_LABELS, ui } from '../../utils/lang';
import './Header.css';

const Header = ({ view = 'sheet', setView }) => {
  const {
    country, countries, setCountry, page, setPage,
    isEditing, edits, resetAll, lang, setLang,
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
          <h1 className="header__title">{ui(lang, 'title')}</h1>
          {/* Язык листа: английский — тот же дашборд из template_eng.pptx,
              контент стран пока русский (utils/lang.js). */}
          <div className="header__langs" role="group" aria-label="Language">
            {LANGS.map((item) => (
              <button
                key={item}
                type="button"
                className={`header__lang ${lang === item ? 'header__lang_active' : ''}`}
                aria-pressed={lang === item}
                onClick={() => setLang(item)}
              >
                {LANG_LABELS[item]}
              </button>
            ))}
          </div>
        </div>

        {/* Выгрузка — справа в первом ряду: три кнопки помещаются на всех
            языках, второй ряд остаётся переключателям */}
        <ExportButton view={view} />

        <div className="header__controls">
          {/* Переключатель формата: дашборд и отдельный слайд. Адрес
              меняется, чтобы ссылку можно было отправить. */}
          <div className="header__pages">
            {['sheet', 'slide', 'atlas'].map((mode) => (
              <button
                key={mode}
                type="button"
                className={`header__page ${view === mode ? 'header__page_active' : ''}`}
                onClick={() => {
                  if (setView) setView(mode);
                  showRoute(mode, mode === 'atlas' ? null : country.code);
                }}
              >
                {ui(lang, mode)}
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
                  {ui(lang, 'page')} {item}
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
            lang={lang}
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

        </div>
      </div>
    </header>
  );
};

export default Header;
