import React, { useRef, useState } from 'react';
import { downloadSheet } from '../../utils/exportPptx';
import { downloadSlide } from '../../utils/exportSlide';
import {
  allFileName, countryFileName, exportAll, exportCountry, exportableCountries, saveBlob,
} from '../../utils/exportAll';
import { useSheet } from '../../contexts/SheetContext';
import { sheetFileName, templateUrl, ui } from '../../utils/lang';
import './ExportButton.css';

// Выгрузка в PPTX прямо из браузера: шаблон лежит рядом с сайтом,
// подстановка идёт по тому же контенту, которым нарисован экран. На вкладке
// «Слайд» выгружается слайд (с выбранными направлениями и рядами), иначе —
// листы дашборда на языке листа: английский — из template_eng.pptx.
// «Скачать всё» — то же для всех стран сразу, одним zip (exportAll.js).
const ExportButton = ({ view = 'sheet' }) => {
  const {
    country, countryName, countries, sheetContent, slideSource, lang, sheetLang,
  } = useSheet();
  // имя файла — с названием страны на языке экрана
  const named = { ...country, name: countryName };
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState('');
  // ход «Скачать всё»: {done, total}, пока идёт; повторный клик — стоп
  const [all, setAll] = useState(null);
  const stopped = useRef(false);
  // ход «Скачать страну»: {done, total} по языкам
  const [trio, setTrio] = useState(null);

  const handleClick = async () => {
    setIsBusy(true);
    setError('');
    try {
      if (view === 'slide') {
        // слайд на языке листа: шаблоны и текст — из slideLang.js
        await downloadSlide(named, slideSource);
        return;
      }
      // в файл уходит ровно то, что нарисовано на листе: ручной контент
      // вместе с посчитанными привязками, а не только файл страны
      const sheet = {
        ...country,
        text: sheetContent.text,
        charts: sheetContent.charts,
        images: sheetContent.images,
        boxes: sheetContent.boxes,
        hidden: sheetContent.hidden,
        tables: sheetContent.tables,
      };
      await downloadSheet(sheet, templateUrl(sheetLang), sheetFileName(named, sheetLang));
    } catch (err) {
      setError(`${ui(lang, 'failed')}: ${err.message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const handleAll = async () => {
    if (all) {
      stopped.current = true;
      return;
    }
    stopped.current = false;
    setError('');
    setAll({ done: 0, total: exportableCountries(countries).length });
    try {
      // язык — тот, которым экран уже нарисован (на нём стоят шаблоны слайда)
      const result = await exportAll({
        view,
        lang: sheetLang,
        countries,
        onProgress: (done, total) => setAll({ done, total }),
        isStopped: () => stopped.current,
      });
      if (result) {
        saveBlob(result.blob, allFileName(view, sheetLang));
        if (result.failed.length) setError(ui(lang, 'allFailed', { count: result.failed.length }));
      }
    } catch (err) {
      setError(`${ui(lang, 'failed')}: ${err.message}`);
    } finally {
      setAll(null);
    }
  };

  // «Скачать страну»: эта страна на трёх языках
  const handleCountry = async () => {
    setError('');
    setTrio({ done: 0, total: 3 });
    try {
      const result = await exportCountry({
        view, country, countries, onProgress: (done, total) => setTrio({ done, total }),
      });
      saveBlob(result.blob, countryFileName(view, sheetLang, countryName));
      if (result.failed.length) setError(ui(lang, 'allFailed', { count: result.failed.length }));
    } catch (err) {
      setError(`${ui(lang, 'failed')}: ${err.message}`);
    } finally {
      setTrio(null);
    }
  };

  const busy = isBusy || Boolean(all) || Boolean(trio);
  const format = ui(lang, view).toLowerCase();

  return (
    <div className="export">
      {error && <span className="export__error">{error}</span>}
      <button
        className="export__button export__button_all"
        type="button"
        onClick={handleCountry}
        disabled={busy}
        title={ui(lang, 'countryTitle', { name: countryName, format })}
      >
        {trio ? ui(lang, 'countryBusy', trio) : ui(lang, 'downloadCountry')}
      </button>
      <button
        className="export__button export__button_all"
        type="button"
        onClick={handleAll}
        disabled={isBusy || Boolean(trio)}
        title={all ? ui(lang, 'allStop') : ui(lang, 'allTitle', { format })}
      >
        {all ? ui(lang, 'allBusy', all) : ui(lang, 'downloadAll')}
      </button>
      <button className="export__button" type="button" onClick={handleClick} disabled={busy}>
        {isBusy ? ui(lang, 'busy') : ui(lang, 'download')}
      </button>
    </div>
  );
};

export default ExportButton;
