import React, { useEffect, useRef, useState } from 'react';
import { downloadSheet } from '../../utils/exportPptx';
import { downloadSlide, slideFileName } from '../../utils/exportSlide';
import { pagesReady, pagesToPdf } from '../../utils/exportPdf';
import { slideSize } from '../../utils/slideContent';
import { PAGES } from '../../utils/constants/constants';
import {
  allOneFileName, countryFileName, everythingFileName, exportAllOne, exportCountry, exportEverything,
  saveBlob,
} from '../../utils/exportAll';
import { useSheet } from '../../contexts/SheetContext';
import { sheetFileName, templateUrl, ui } from '../../utils/lang';
import './ExportButton.css';

// Выгрузка — две кнопки. «Скачать PPTX ▾» с меню: эта страна, страна на
// трёх языках, все страны одной презентацией (язык экрана, раздел на
// страну) и всё сразу (все страны × языки × дашборд и слайд) — zip.
// «Скачать PDF» — эта страна файлом через локальный сервер. Формат — как на
// открытой вкладке: дашборд или слайд. Подстановка идёт по тому же
// контенту, которым нарисован экран (exportAll.js, countryContent.js).
const ExportButton = ({ view = 'sheet' }) => {
  const {
    country, countryName, countries, sheetContent, slideSource, lang, sheetLang, setPrinting,
    sheetLayout,
  } = useSheet();
  // имя файла — с названием страны на языке экрана
  const named = { ...country, name: countryName };
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  // идущая выгрузка: { kind: 'one' | 'trio' | 'allOne' | 'all', done, total }
  const [job, setJob] = useState(null);
  const stopped = useRef(false);
  const rootRef = useRef(null);

  // меню закрывается кликом мимо и Escape
  useEffect(() => {
    if (!open) return undefined;
    const onClick = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const run = async (kind, task) => {
    setOpen(false);
    setError('');
    setJob({ kind, done: 0, total: 0 });
    try {
      await task();
    } catch (err) {
      setError(`${ui(lang, 'failed')}: ${err.message}`);
    } finally {
      setJob(null);
    }
  };

  const pptx = () => run('one', async () => {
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
  });

  // Векторный PDF: печатается копия HTML/SVG в натуральную величину.
  // Все листы дашборда App рисует на это время через printing.
  const pdf = () => run('pdf', async () => {
    const toPdf = (name) => name.replace(/\.pptx$/, '.pdf');
    if (view === 'slide') {
      const { w, h } = slideSize();
      const pages = await pagesReady('.slide__page', 1);
      await pagesToPdf(pages.slice(0, 1), w, h, toPdf(slideFileName(named)));
      return;
    }
    setPrinting(true);
    try {
      const pages = await pagesReady('.print-pages .sheet__page', PAGES.length);
      await pagesToPdf(pages, sheetLayout.w, sheetLayout.h, toPdf(sheetFileName(named, sheetLang)));
    } finally {
      setPrinting(false);
    }
  });

  const trio = () => run('trio', async () => {
    const result = await exportCountry({
      view, country, countries, onProgress: (done, total) => setJob({ kind: 'trio', done, total }),
    });
    saveBlob(result.blob, countryFileName(view, sheetLang, countryName));
    if (result.failed.length) setError(ui(lang, 'allFailed', { count: result.failed.length }));
  });

  // withSheet3 — дашборд вместе с листом 3 (карточки проектов)
  const allOne = (withSheet3 = false) => {
    stopped.current = false;
    return run('allOne', async () => {
      const result = await exportAllOne({
        view,
        lang: sheetLang,
        countries,
        onProgress: (done, total) => setJob({ kind: 'allOne', done, total }),
        isStopped: () => stopped.current,
        withSheet3,
      });
      if (!result) return;
      saveBlob(result.blob, allOneFileName(view, sheetLang, withSheet3));
      if (result.failed.length) setError(ui(lang, 'allOneFailed', { names: result.failed.join(', ') }));
    });
  };

  const everything = () => {
    stopped.current = false;
    return run('all', async () => {
      const result = await exportEverything({
        onProgress: (done, total) => setJob({ kind: 'all', done, total }),
        isStopped: () => stopped.current,
      });
      if (!result) return;
      saveBlob(result.blob, everythingFileName(lang));
      if (result.failed.length) setError(ui(lang, 'allFailed', { count: result.failed.length }));
    });
  };

  // большую выгрузку можно остановить повторным нажатием
  const stoppable = Boolean(job) && (job.kind === 'all' || job.kind === 'allOne');
  const onMain = () => {
    if (stoppable) {
      stopped.current = true;
      return;
    }
    if (!job) setOpen((value) => !value);
  };

  let label = `${ui(lang, 'download')} ▾`;
  if (job && job.kind === 'one') label = ui(lang, 'busy');
  if (job && job.kind === 'trio') label = ui(lang, 'countryBusy', job);
  if (job && job.kind === 'allOne') label = ui(lang, 'allOneBusy', job);
  if (job && job.kind === 'all') label = ui(lang, 'allBusy', job);

  const format = ui(lang, view).toLowerCase();
  const items = [
    { key: 'pptx', title: ui(lang, 'menuOne'), hint: `${countryName} · ${format}`, onClick: pptx },
    { key: 'trio', title: ui(lang, 'menuCountry'), hint: `${countryName} · RU · ENG · FR · ${format}`, onClick: trio },
    {
      key: 'allOne',
      title: ui(lang, 'menuAllOne'),
      hint: `${sheetLang === 'en' ? 'ENG' : sheetLang.toUpperCase()} · ${format} · ${ui(lang, 'menuAllOneHint')}`,
      onClick: () => allOne(),
    },
    // лист 3 есть только у дашборда
    ...(view === 'slide' ? [] : [{
      key: 'allOne3',
      title: ui(lang, 'menuAllOne3'),
      hint: `${sheetLang === 'en' ? 'ENG' : sheetLang.toUpperCase()} · ${format} · ${ui(lang, 'menuAllOneHint')}`,
      onClick: () => allOne(true),
    }]),
    { key: 'all', title: ui(lang, 'menuAll'), hint: ui(lang, 'menuAllHint'), onClick: everything },
  ];

  return (
    <div className="export" ref={rootRef}>
      {error && <span className="export__error">{error}</span>}
      <button
        className="export__button"
        type="button"
        onClick={onMain}
        disabled={Boolean(job) && !stoppable}
        aria-haspopup="menu"
        aria-expanded={open}
        title={stoppable ? ui(lang, 'allStop') : undefined}
      >
        {label}
      </button>
      <button
        className="export__button export__button_all"
        type="button"
        onClick={pdf}
        disabled={Boolean(job)}
        title={`${countryName} · ${format} · ${ui(lang, 'menuPdfHint')}`}
      >
        {job && job.kind === 'pdf' ? ui(lang, 'busy') : ui(lang, 'downloadPdf')}
      </button>
      {open && (
        <div className="export__menu" role="menu">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              className="export__item"
              onClick={item.onClick}
            >
              <span className="export__item-title">{item.title}</span>
              <span className="export__item-hint">{item.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default ExportButton;
