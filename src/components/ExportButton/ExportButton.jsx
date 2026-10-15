import React, { useState } from 'react';
import { downloadSheet } from '../../utils/exportPptx';
import { downloadSlide } from '../../utils/exportSlide';
import { useSheet } from '../../contexts/SheetContext';
import { templateUrl, ui } from '../../utils/lang';
import './ExportButton.css';

// Выгрузка в PPTX прямо из браузера: шаблон лежит рядом с сайтом,
// подстановка идёт по тому же контенту, которым нарисован экран. На вкладке
// «Слайд» выгружается слайд (с выбранными направлениями и рядами), иначе —
// листы дашборда на языке листа: английский — из template_eng.pptx.
const ExportButton = ({ view = 'sheet' }) => {
  const {
    country, sheetContent, slideSource, lang, sheetLang,
  } = useSheet();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState('');

  const handleClick = async () => {
    setIsBusy(true);
    setError('');
    try {
      if (view === 'slide') {
        // слайд на языке листа: шаблоны и текст — из slideLang.js
        await downloadSlide(country, slideSource);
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
      await downloadSheet(
        sheet,
        templateUrl(sheetLang),
        `${country.name}_${ui(sheetLang, 'fileSuffix')}${sheetLang === 'ru' ? '' : `_${sheetLang.toUpperCase()}`}.pptx`
      );
    } catch (err) {
      setError(`${ui(lang, 'failed')}: ${err.message}`);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="export">
      {error && <span className="export__error">{error}</span>}
      <button className="export__button" type="button" onClick={handleClick} disabled={isBusy}>
        {isBusy ? ui(lang, 'busy') : ui(lang, 'download')}
      </button>
    </div>
  );
};

export default ExportButton;
