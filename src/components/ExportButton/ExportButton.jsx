import React, { useEffect, useRef, useState } from 'react';
import { slideFileName } from '../../utils/exportSlide';
import { pagesReady, pagesToPdf } from '../../utils/exportPdf';
import { slideSize } from '../../utils/slideContent';
import { PAGES } from '../../utils/constants/constants';
import {
  allOneFileName, allTemplateFileName, everythingFileName, exportAllOne, exportAllTemplate, exportEverything,
  exportableCountries,
  saveBlob,
} from '../../utils/exportAll';
import { useSheet } from '../../contexts/SheetContext';
import { sheetFileName, ui } from "../../utils/labels";
import { TEMPLATES, countryTemplatesFileName, exportCountryTemplates, renderTemplate, resolveTemplate, templateFileName } from '../../utils/templates';
import './ExportButton.css';

// Выгрузка брифа или слайда в PPTX, общего файла стран и архива слайдов.
const ExportButton = ({ view = 'sheet' }) => {
  const {
    country, countryName, countries, content, setPrinting,
    sheetLayout, templateId, worldMapViews,
  } = useSheet();
  // Имя файла включает название страны.
  const named = { ...country, name: countryName };
  const activeTemplate = resolveTemplate(templateId);
  const singleTemplate = TEMPLATES.length === 1;
  const countryCount = exportableCountries(countries).length;
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  // Идущая выгрузка: тип, выполненное количество и общий объём.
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
      setError(`${ui('failed')}: ${err.message}`);
    } finally {
      setJob(null);
    }
  };

  const pptx = () => run('one', async () => {
    const snapshot = worldMapViews ? { ...named, mapView: worldMapViews.current[named.code] } : named;
    if (singleTemplate) {
      const blob = await renderTemplate(snapshot, content, activeTemplate);
      saveBlob(blob, templateFileName(named, activeTemplate));
      return;
    }
    const blob = await exportCountryTemplates({ country: snapshot, content });
    saveBlob(blob, countryTemplatesFileName(named));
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
      await pagesToPdf(pages, sheetLayout.w, sheetLayout.h, toPdf(sheetFileName(named)));
    } finally {
      setPrinting(false);
    }
  });

  const allOne = () => {
    stopped.current = false;
    return run('allOne', async () => {
      const result = await exportAllOne({
        view,
        countries,
        worldMapViews: worldMapViews ? { ...worldMapViews.current } : undefined,
        onProgress: (done, total) => setJob({ kind: 'allOne', done, total }),
        isStopped: () => stopped.current,
      });
      if (!result) return;
      saveBlob(result.blob, allOneFileName());
      if (result.failed.length) setError(ui('allOneFailed', { names: result.failed.join(', ') }));
    });
  };

  const selectedTemplate = () => {
    const template = activeTemplate;
    stopped.current = false;
    return run('templateAll', async () => {
      const result = await exportAllTemplate({
        template,
        countries,
        worldMapViews: worldMapViews ? { ...worldMapViews.current } : undefined,
        onProgress: (done, total) => setJob({ kind: 'templateAll', done, total, templateLabel: template.label }),
        isStopped: () => stopped.current,
      });
      if (!result) return;
      saveBlob(result.blob, allTemplateFileName(template));
      if (result.failed.length) setError(ui('allFailed', { count: result.failed.length }));
    });
  };

  const everything = () => {
    stopped.current = false;
    return run('all', async () => {
      const result = await exportEverything({
        worldMapViews: worldMapViews ? { ...worldMapViews.current } : undefined,
        onProgress: (done, total) => setJob({ kind: 'all', done, total }),
        isStopped: () => stopped.current,
      });
      if (!result) return;
      saveBlob(result.blob, everythingFileName());
      if (result.failed.length) setError(ui('allFailed', { count: result.failed.length }));
    });
  };

  // большую выгрузку можно остановить повторным нажатием
  const stoppable = Boolean(job) && (job.kind === 'all' || job.kind === 'allOne' || job.kind === 'templateAll');
  const onMain = () => {
    if (stoppable) {
      stopped.current = true;
      return;
    }
    if (!job) setOpen((value) => !value);
  };

  let label = `${ui('download')} ▾`;
  if (job && job.kind === 'one') label = ui('busy');
  if (job && job.kind === 'allOne') label = ui('allOneBusy', job);
  if (job && job.kind === 'all') label = ui('allBusy', job);
  if (job && job.kind === 'templateAll') label = `${job.templateLabel || activeTemplate.label}: ${job.done} из ${job.total}`;

  const format = ui(view).toLowerCase();
  const items = [
    { key: 'pptx', title: singleTemplate ? `Эта страна – ${activeTemplate.label.toLowerCase()}` : ui('menuOne'),
      hint: singleTemplate ? `${countryName} · PPTX` : `${countryName} · два шаблона`, onClick: pptx },
    {
      key: 'templateAll',
      title: `Страны – ${activeTemplate.label.toLowerCase()}`,
      hint: `${countryCount} отдельных PPTX в ZIP`,
      onClick: selectedTemplate,
    },
    {
      key: 'allOne',
      title: singleTemplate ? 'Все страны – общая презентация' : ui('menuAllOne'),
      hint: singleTemplate ? 'одна общая презентация в ZIP' : 'две общие презентации в ZIP',
      onClick: () => allOne(),
    },
    ...(!singleTemplate ? [{ key: 'all', title: ui('menuAll'), hint: ui('menuAllHint'), onClick: everything }] : []),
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
        title={stoppable ? ui('allStop') : undefined}
      >
        {label}
      </button>
      <button
        className="export__button export__button_all"
        type="button"
        onClick={pdf}
        disabled={Boolean(job)}
        title={`${countryName} · ${format} · ${ui('menuPdfHint')}`}
      >
        {job && job.kind === 'pdf' ? ui('busy') : ui('downloadPdf')}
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
