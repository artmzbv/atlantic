import React, { useState } from 'react';
import { downloadSheet } from '../../utils/exportPptx';
import { downloadSlide } from '../../utils/exportSlide';
import { useSheet } from '../../contexts/SheetContext';
import './ExportButton.css';

// Выгрузка в PPTX прямо из браузера: шаблон лежит рядом с сайтом,
// подстановка идёт по тому же контенту, которым нарисован экран. На вкладке
// «Слайд» выгружается слайд (с выбранными направлениями и рядами), иначе —
// листы дашборда.
const ExportButton = ({ view = 'sheet' }) => {
  const { country, content } = useSheet();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState('');

  const handleClick = async () => {
    setIsBusy(true);
    setError('');
    try {
      if (view === 'slide') {
        await downloadSlide(country, content);
        return;
      }
      // в файл уходит ровно то, что нарисовано на листе: ручной контент
      // вместе с посчитанными привязками, а не только файл страны
      const sheet = {
        ...country,
        text: content.text,
        charts: content.charts,
        images: content.images,
        boxes: content.boxes,
        hidden: content.hidden,
        tables: content.tables,
      };
      await downloadSheet(sheet, `${process.env.PUBLIC_URL}/sheet/template.pptx`);
    } catch (err) {
      setError(`Не удалось собрать файл: ${err.message}`);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="export">
      {error && <span className="export__error">{error}</span>}
      <button className="export__button" type="button" onClick={handleClick} disabled={isBusy}>
        {isBusy ? 'Собираю…' : 'Скачать PPTX'}
      </button>
    </div>
  );
};

export default ExportButton;
