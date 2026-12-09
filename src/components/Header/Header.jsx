import React from 'react';
import CountrySelect from '../CountrySelect/CountrySelect';
import CountryNotes from '../CountryNotes/CountryNotes';
import ExportButton from '../ExportButton/ExportButton';
import DebtRefresh, { useDebtRefresh } from './DebtRefresh';
import CountryThemes from '../CountryThemes/CountryThemes';
import { useSheet } from '../../contexts/SheetContext';
import { PAGES } from '../../utils/constants/constants';
import { countEdits, toCountryFile, downloadJson } from '../../utils/edits';
import { ui } from "../../utils/labels";
import { showRoute } from '../../utils/route';
import './Header.css';

import RefreshPanel from './TradeRefresh';

const Header = ({ view = 'sheet', setView }) => {
  const {
    country, countries, setCountry, setDebtSnapshot, setTradeRows, setFdiSnapshot, page, setPage,
    isEditing, edits, resetAll, templateId, setTemplateId, templates,
  } = useSheet();

  const changed = countEdits(edits);
  const debt = useDebtRefresh(setDebtSnapshot);
  const fdi = useDebtRefresh(setFdiSnapshot, 'fdi');

  // Правки живут в браузере. Файл страны кладётся в src/data/countries,
  // после чего контент едет вместе с проектом, а не только в этом браузере.
  const handleSave = () => {
    downloadJson(toCountryFile(country, edits), `${country.code}.json`);
  };

  return (
    <header className="header">
      <div className="header__inner">
        <div className="header__brand">
          <h1 className="header__title">{ui('title')}</h1>
        </div>

        {/* Выгрузка расположена справа от названия. */}
        <ExportButton view={view} />

        <div className="header__controls">
          <div className="header__navigation">
            {templates.length > 1 && <div className="header__pages" role="group" aria-label="Шаблон брифа">
              {templates.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  className={`header__page ${templateId === template.id && view === 'sheet' ? 'header__page_active' : ''}`}
                  aria-pressed={templateId === template.id && view === 'sheet'}
                  onClick={() => {
                    setTemplateId(template.id);
                    if (setView) setView('sheet');
                    showRoute('sheet', country.code);
                  }}
                >
                  {template.label}
                </button>
              ))}
            </div>}

            {/* Кнопки листов нужны только брифу. На слайде место
                переключателя занимает таблица «Темы стран». */}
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
                    {ui('page')} {item}
                  </button>
                ))}
              </div>
              {view === 'slide' && <CountryThemes />}
            </div>
          </div>

          <CountrySelect value={country.code} countries={countries} onChange={setCountry} mode={view} />
          <RefreshPanel country={country} countries={countries} onRows={setTradeRows} debt={debt} fdi={fdi} />

          <div className="header__secondary">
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
        <DebtRefresh debt={debt} />
      </div>
    </header>
  );
};

export default Header;
