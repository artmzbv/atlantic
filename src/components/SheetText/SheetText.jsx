import React from 'react';
import { TITLE_ID } from '../../utils/constants/constants';
import './SheetText.css';

const SheetRun = ({ run, elementId }) => {
  const style = {
    fontSize: run.sz,
    fontWeight: run.b ? 700 : 400,
    fontStyle: run.i ? 'italic' : undefined,
    textDecoration: run.u ? 'underline' : 'none',
    color: run.color,
    fontFamily: run.font,
    // PowerPoint uses slightly tighter Arial metrics than Chromium.
    // Keep explicit tracking from the source file; otherwise apply a
    // small proportional correction so browser line breaks match PPTX.
    letterSpacing:
      run.spc ??
      (elementId !== TITLE_ID && run.font?.toLowerCase() === 'arial'
        ? `${-run.sz * 0.02}px`
        : undefined),
  };

  if (run.href) {
    return (
      <a
        href={run.href}
        target="_blank"
        rel="noreferrer noopener"
        style={style}
      >
        {run.t}
      </a>
    );
  }

  return <span style={style}>{run.t}</span>;
};

// Пустой абзац-отбивка занимает строку, как в PowerPoint: кегль берётся
// у ближайшего непустого абзаца, иначе отбивки схлопывались и блок
// «Политика» стоял плотнее, чем в выгрузке.
const emptyParagraphHeight = (paragraphs, index) => {
  const around = [...paragraphs.slice(0, index).reverse(), ...paragraphs.slice(index + 1)];
  const donor = around.find((paragraph) => paragraph.runs?.length);
  return (donor?.runs[0]?.sz || 12) * 1.2;
};

// Текстовый блок листа: абзацы и прогоны со стилями из PowerPoint.
// Размеры уже переведены в пиксели, поэтому ничего не пересчитываем.
const SheetText = ({ text, elementId }) => (
  <div
    className="sheet-text"
    style={{
      justifyContent: text.anchor,
      // rowPitch: строки стоят по полосам графика от верха области
      // построения — вертикальные поля бокса сдвигали бы всю колонку
      // объёмов на 5 px ниже полос
      padding: text.rowPitch
        ? `0 ${text.pad[2]}px 0 ${text.pad[0]}px`
        : `${text.pad[1]}px ${text.pad[2]}px ${text.pad[3]}px ${text.pad[0]}px`,
      whiteSpace: text.wrap ? 'pre-wrap' : 'pre',
    }}
  >
    {text.paragraphs.map((paragraph, index) => (
      // порядок абзацев фиксирован макетом, поэтому индекс здесь безопасен
      <p
        key={index}
        className="sheet-text__p"
        style={{
          textAlign: paragraph.align,
          minHeight: paragraph.runs.length
            ? undefined
            : emptyParagraphHeight(text.paragraphs, index),
          // rowPitch: строка занимает ровно полосу графика (колонки объёмов
          // в блоке торговли), поэтому высота задаётся жёстко, а отбивки
          // шаблона не нужны — иначе к нижним полосам числа уезжают
          height: text.rowPitch ? `${text.rowPitch}px` : undefined,
          // строки колонки объёмов не сжимаются: у Кабо-Верде в экспорте
          // пять групп из десяти, и flex ужимал строки вдвое — числа
          // переставали стоять напротив своих полос
          flexShrink: text.rowPitch ? 0 : undefined,
          whiteSpace: text.rowPitch ? 'nowrap' : undefined,
          display: text.rowPitch ? 'flex' : undefined,
          alignItems: text.rowPitch ? 'center' : undefined,
          justifyContent: text.rowPitch
            ? ({ right: 'flex-end', center: 'center' }[paragraph.align] || 'flex-start')
            : undefined,
          lineHeight: text.rowPitch ? 1.2 : (paragraph.lineSpacing || undefined),
          marginTop: text.rowPitch ? 0 : (paragraph.spaceBefore || undefined),
          marginBottom: text.rowPitch ? 0 : (paragraph.spaceAfter || undefined),
          paddingLeft: paragraph.bullet ? paragraph.marginLeft : undefined,
          position: paragraph.bullet ? 'relative' : undefined,
        }}
      >
        {/* абзац без текста маркер не рисует: списки проектов добиваются
            пустыми абзацами до числа абзацев шаблона, и у страны с одним
            проектом под ним висел «сирота»-буллит */}
        {paragraph.bullet && paragraph.runs.some((run) => String(run.t ?? '').trim()) && (
          <span
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: paragraph.marginLeft,
              fontSize: paragraph.runs[0].sz,
              fontWeight: paragraph.runs[0].b ? 700 : 400,
              fontFamily: paragraph.runs[0].font,
              color: paragraph.runs[0].color,
            }}
          >
            {paragraph.bullet}
          </span>
        )}
        {paragraph.runs.map((run, runIndex) => (
          <SheetRun
            key={runIndex}
            run={run}
            elementId={elementId}
          />
        ))}
      </p>
    ))}
  </div>
);

export default SheetText;
