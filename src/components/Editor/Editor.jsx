import React, { useMemo } from 'react';
import { useSheet } from '../../contexts/SheetContext';
import layout from '../../data/sheet/layout.json';
import { sheetOf } from '../../utils/content';
import './Editor.css';

// Панель правки текста выбранного блока.
//
// Текст правится по абзацам и прогонам. Прогон — кусок с одним стилем,
// поэтому границы прогонов сохраняются: иначе при выгрузке в PPTX потерялись
// бы жирные и подчёркнутые куски внутри абзаца.

// лист тот же, что рисуется: у страны со своим листом 1 — её слайд
const findElement = (page, country, id) => {
  const sheet = sheetOf(layout, page, country);
  return sheet?.elements.find((element) => element.id === id) || null;
};

const marksOf = (run) => [
  run?.b ? 'жирный' : '',
  run?.i ? 'курсив' : '',
  run?.u ? 'подчёркнутый' : '',
].filter(Boolean).join(', ');

const Editor = () => {
  const {
    page, country, selectedId, setSelectedId, content, edits, updateText, resetElement,
  } = useSheet();

  const element = useMemo(
    () => (selectedId ? findElement(page, country, selectedId) : null),
    [page, country, selectedId]
  );

  if (!element) {
    return (
      <aside className="editor editor_empty">
        Выберите блок на листе, чтобы поправить текст.
      </aside>
    );
  }

  // что показывать в полях: правка, иначе контент страны, иначе шаблон
  const applied = content.text?.[element.id];
  const paragraphs = element.text.paragraphs.map((paragraph, index) => {
    const source = applied?.[index];
    if (source === undefined) return paragraph.runs.map((run) => run.t);
    return Array.isArray(source) ? source : [source];
  });

  const setRun = (paragraphIndex, runIndex, text) => {
    const next = paragraphs.map((runs) => [...runs]);
    next[paragraphIndex][runIndex] = text;
    updateText(element.id, next);
  };

  const isChanged = Boolean(edits[element.id]);

  return (
    <aside className="editor">
      <header className="editor__header">
        <div>
          <h2 className="editor__title">Текст блока</h2>
          <p className="editor__id">{element.id}</p>
        </div>
        <button className="editor__close" type="button" onClick={() => setSelectedId(null)}>
          ×
        </button>
      </header>

      {paragraphs.map((runs, paragraphIndex) => (
        // eslint-disable-next-line react/no-array-index-key
        <div className="editor__paragraph" key={paragraphIndex}>
          {paragraphs.length > 1 && (
            <span className="editor__hint">Абзац {paragraphIndex + 1}</span>
          )}
          {runs.map((text, runIndex) => {
            const run = element.text.paragraphs[paragraphIndex].runs[runIndex];
            const marks = marksOf(run);

            return (
              // eslint-disable-next-line react/no-array-index-key
              <label className="editor__run" key={runIndex}>
                {(runs.length > 1 || marks) && (
                  <span className="editor__hint">
                    {runs.length > 1 ? `Прогон ${runIndex + 1}` : 'Стиль'}
                    {marks && ` · ${marks}`}
                  </span>
                )}
                <textarea
                  className="editor__input"
                  rows={Math.min(8, Math.max(2, Math.ceil((text?.length || 1) / 40)))}
                  value={text}
                  onChange={(evt) => setRun(paragraphIndex, runIndex, evt.target.value)}
                />
              </label>
            );
          })}
        </div>
      ))}

      {isChanged && (
        <button className="editor__reset" type="button" onClick={() => resetElement(element.id)}>
          Вернуть исходное
        </button>
      )}
    </aside>
  );
};

export default Editor;
