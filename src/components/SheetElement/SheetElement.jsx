import React from 'react';
import SheetText from '../SheetText/SheetText';
import SheetChart from '../SheetChart/SheetChart';
import { FOOD_COLUMN_GAPS, TREEMAP_INSETS } from '../../utils/constants/constants';
import './SheetElement.css';

// Диспетчер: один объект листа → нужный примитив.
// Геометрия у всех одна и та же — абсолютные пиксели исходного макета.
const SheetElement = ({ element }) => {
  const [x, y, w, h] = element.box;
  const arrowId = React.useId();
  const style = {
    left: x,
    top: y,
    width: w,
    height: h,
    transform: element.rot ? `rotate(${element.rot}deg)` : undefined,
  };

  // Место под контент, которого у страны ещё нет.
  if (element.blank) {
    return <div className="sheet-el sheet-el_blank" style={style} />;
  }

  switch (element.kind) {
    case 'image': {
      const image = element.image || {};
      const src = image.svg || image.src;
      const url = image.url || (src ? `${process.env.PUBLIC_URL}/sheet/${src}` : null);
      if (!url) return null;
      const crop = image.crop;

      // Пропорции пришедшей картинки: объект вписывается в слот шаблона —
      // по ширине, а если холст выше слота, то по высоте, — оставаясь
      // в верхнем левом углу; рамка блока обнимает карту без пустого
      // пространства и никогда не выходит за слот. Правило то же в обеих
      // выгрузках.
      let boxWidth = w;
      let boxHeight = h;
      if (image.aspect) {
        boxHeight = w / image.aspect;
        if (boxHeight > h) {
          boxHeight = h;
          boxWidth = h * image.aspect;
        }
      }
      const fitted = image.aspect ? { ...style, width: boxWidth, height: boxHeight } : style;

      // Обводка картинки из шаблона: у карты блока «Логистика и
      // инфраструктура» рамка 3 pt, и в выгрузках она остаётся сама собой,
      // так как живёт в объекте шаблона. Здесь её надо нарисовать явно —
      // иначе веб расходится с PPTX. Рамка рисуется внутрь бокса, чтобы
      // картинка под ней лежала теми же пикселями, что и в PowerPoint.
      const frame = element.line
        ? {
          outline: `${element.line.w}px ${element.line.dash ? 'dashed' : 'solid'} ${element.line.color}`,
          outlineOffset: -element.line.w,
        }
        : {};

      // без обрезки картинка просто растягивается по рамке, как в PowerPoint
      if (!crop) {
        return (
          <img className="sheet-el sheet-el_image" style={{ ...fitted, ...frame }} src={url} alt="" />
        );
      }

      // srcRect: рамка показывает кусок исходника — считаем размер и сдвиг
      const scaleX = 1 / (1 - crop.l - crop.r);
      const scaleY = 1 / (1 - crop.t - crop.b);
      return (
        <div className="sheet-el sheet-el_crop" style={{ ...style, ...frame }}>
          <img
            className="sheet-el__source"
            src={url}
            alt=""
            style={{
              width: w * scaleX,
              height: h * scaleY,
              left: -crop.l * w * scaleX,
              top: -crop.t * h * scaleY,
            }}
          />
        </div>
      );
    }

    case 'table': {
      // Таблица PowerPoint (карточки проектов на листе «Сотрудничество
      // с Россией»): сетка колонок и строк из шаблона, ячейки со своими
      // заливками, границами и полями. Объединений в шаблоне нет.
      const table = element.table;
      if (!table) return null;
      const fiscal = element.name === 'public_finances_table' && table.rows.length > 1;
      // PowerPoint отводит шапке госфинансов остаток высоты рамки,
      // сохраняя исходную высоту всех строк с данными.
      const headerHeight = fiscal
        ? Math.max(table.rows[0].h, h - table.rows.slice(1).reduce((sum, row) => sum + row.h, 0))
        : undefined;
      const border = (line) => (line ? line.w + 'px solid ' + line.color : undefined);
      return (
        <div
          className="sheet-el"
          style={{ ...style, display: 'flex', flexDirection: 'column' }}
        >
          {table.rows.map((row, rowIndex) => {
            const height = table.rowHeights?.[rowIndex]
              ?? (fiscal ? (rowIndex === 0 ? headerHeight : row.h) : undefined);
            return (
              <div
                // eslint-disable-next-line react/no-array-index-key
                key={rowIndex}
                style={{ display: 'flex', height, minHeight: height ?? (row.h || undefined), flexShrink: 0 }}
              >
                {row.cells.map((cell, cellIndex) => {
                  if (cell.merged) return null;
                  const borders = {
                    borderLeft: row.cells[cellIndex - 1]?.lines?.r ? undefined : border(cell.lines.l),
                    borderRight: border(cell.lines.r),
                    borderTop: table.rows[rowIndex - 1]?.cells[cellIndex]?.lines?.b ? undefined : border(cell.lines.t),
                    borderBottom: border(cell.lines.b),
                  };
                  return (
                    <div
                      // eslint-disable-next-line react/no-array-index-key
                      key={cellIndex}
                      style={{
                        width: cell.span > 1
                          ? table.cols.slice(cellIndex, cellIndex + cell.span).reduce((sum, col) => sum + col, 0)
                          : table.cols[cellIndex],
                        boxSizing: 'border-box',
                        background: cell.fill || undefined,
                        ...(fiscal ? {} : borders),
                        padding: cell.margins.map((margin) => margin + 'px').join(' '),
                        overflow: 'hidden',
                        position: 'relative',
                      }}
                    >
                      {/* Линии таблицы в PowerPoint не сдвигают текст внутри ячеек. */}
                      {fiscal && (
                        <div aria-hidden="true" className="sheet-el__overlay" style={{ inset: 0, ...borders }} />
                      )}
                      {cell.text && (
                        <SheetText
                          elementId={element.id + '-r' + rowIndex + 'c' + cellIndex}
                          text={fiscal ? {
                            ...cell.text,
                            // Процентный интервал PPTX считается от обычной высоты строки Arial.
                            paragraphs: cell.text.paragraphs.map((paragraph) => (
                              paragraph.lineSpacing ? { ...paragraph, lineSpacing: 1.2 * paragraph.lineSpacing } : paragraph
                            )),
                          } : cell.text}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      );
    }


    case 'line': {
      const { headEnd, tailEnd } = element.line || {};
      if (headEnd || tailEnd) {
        const width = Math.max(w, 1);
        const height = Math.max(h, 1);
        const color = element.line.color;
        const thickness = element.line.w;
        const markerSize = (size) => Math.max(thickness, 1) * ({ sm: 4, med: 5, lg: 6 }[size] || 5);
        const marker = (end, side) => end && (
          <marker
            id={`${arrowId}-${side}`}
            viewBox="0 0 10 10"
            refX="10"
            refY="5"
            markerWidth={markerSize(end.len)}
            markerHeight={markerSize(end.w)}
            markerUnits="userSpaceOnUse"
            orient="auto-start-reverse"
            preserveAspectRatio="none"
          >
            <path d="M0 0 L10 5 L0 10 Z" fill={color} />
          </marker>
        );

        return (
          <svg
            className="sheet-el"
            style={{ ...style, width, height, overflow: 'visible' }}
            viewBox={`0 0 ${width} ${height}`}
          >
            <defs>
              {marker(headEnd, 'head')}
              {marker(tailEnd, 'tail')}
            </defs>
            <line
              x1={element.flipH ? w : 0}
              y1={element.flipV ? h : 0}
              x2={element.flipH ? 0 : w}
              y2={element.flipV ? 0 : h}
              stroke={color}
              strokeWidth={thickness}
              strokeLinecap="round"
              strokeDasharray={element.line.dash ? [thickness * 3, thickness * 2] : undefined}
              markerStart={headEnd ? `url(#${arrowId}-head)` : undefined}
              markerEnd={tailEnd ? `url(#${arrowId}-tail)` : undefined}
            />
          </svg>
        );
      }

      // соединительная линия: горизонталь, вертикаль или диагональ
      const isDiagonal = w > 1 && h > 1;
      if (!isDiagonal) {
        // пунктирная линия (образец «планируемые ж/д» в легенде карты)
        // рисуется рамкой: у сплошной заливки штрихов нет
        const dash = element.line?.dash;
        const thickness = Math.max(element.line?.w || 1, 1);
        const color = element.line?.color || '#000';
        if (dash && h <= 1) {
          return (
            <div
              className="sheet-el"
              style={{
                ...style,
                width: Math.max(w, 1),
                height: 0,
                borderTop: `${thickness}px dashed ${color}`,
              }}
            />
          );
        }
        return (
          <div
            className="sheet-el"
            style={{
              ...style,
              width: Math.max(w, element.line?.w || 1),
              height: Math.max(h, element.line?.w || 1),
              background: color,
            }}
          />
        );
      }
      return (
        <svg className="sheet-el" style={style} viewBox={`0 0 ${w} ${h}`}>
          <line
            x1={element.flipH ? w : 0}
            y1={element.flipV ? h : 0}
            x2={element.flipH ? 0 : w}
            y2={element.flipV ? 0 : h}
            stroke={element.line?.color || '#000'}
            strokeWidth={element.line?.w || 1}
          />
        </svg>
      );
    }

    case 'chart': {
      // Заголовок рисуется поверх диаграммы отдельной фигурой, поэтому сам
      // график начинается под ним — иначе легенда и линии лезут на заголовок.
      // С ручной рамкой области построения (plot) PowerPoint ставит легенду
      // и полосы долями ВСЕЙ диаграммы, и фигура поверх их не двигает: так
      // у ж/д на слайде. У диаграмм дашборда фигур поверх нет совсем.
      const overlayTop = element.chart?.plot ? 0 : Math.max(
        0,
        ...(element.chart?.shapes || [])
          .filter((shape) => shape.box[1] < 0.3)
          .map((shape) => (shape.box[1] + shape.box[3]) * h)
      );

      return (
        <div className="sheet-el" style={style}>
          <div style={{ position: 'absolute', top: overlayTop, left: 0 }}>
            <SheetChart
              chart={FOOD_COLUMN_GAPS[element.id] === undefined ? element.chart : {
                ...element.chart, gapWidth: FOOD_COLUMN_GAPS[element.id],
              }}
              width={w}
              height={h - overlayTop}
              inset={element.chart?.manualTreemap ? 0 : (TREEMAP_INSETS[element.id] || 0)}
              avoid={element.pieAvoid}
            />
          </div>

          {/* Фигуры, нарисованные поверх диаграммы прямо в PowerPoint:
              так сделан заголовок «Темпы роста ВВП и прогнозы».
              Координаты — доли от размера диаграммы. */}
          {(element.chart?.shapes || []).map((shape, index) => (
            <div
              // порядок фигур фиксирован макетом, индекс безопасен
              key={index}
              className="sheet-el__overlay"
              style={{
                left: shape.box[0] * w,
                top: shape.box[1] * h,
                width: shape.box[2] * w,
                height: shape.box[3] * h,
              }}
            >
              <SheetText text={shape.text} />
            </div>
          ))}
        </div>
      );
    }

    case 'text':
    case 'shape':
    default:
      return (
        <div
          className="sheet-el"
          style={{
            ...style,
            background: element.fillCss || element.fill,
            border: element.line
              ? `${element.line.w}px ${element.line.dash ? 'dashed' : 'solid'} ${element.line.color}`
              : undefined,
            clipPath: element.geom === 'triangle' ? 'polygon(50% 0%, 100% 100%, 0% 100%)' : undefined,
            // eslint-disable-next-line no-nested-ternary
            borderRadius: element.cornerRadius ?? (element.geom === 'roundRect' ? 4
              : element.geom === 'ellipse' ? '50%' : undefined),
          }}
        >
          {element.text && <SheetText text={element.text} elementId={element.id} />}
        </div>
      );
  }
};

export default SheetElement;
