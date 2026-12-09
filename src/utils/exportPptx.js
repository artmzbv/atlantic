import { chartWorkbookData, categoryLevelPoints } from './chartWorkbookData';
import JSZip from 'jszip';
import layout from '../data/sheet/layout.json';
import { applyContent } from './content';
import { removeOffSlideDrafts } from './mergePptx';
import { nativeFoodTotalBox } from './foodTotalPositions';
import {
  AIRPORT_CARDS,
  ALIGN_TOP_TO,
  COLUMN_TOTALS,
  COLUMN_TOTAL_GAP,
  FOOD_COLUMN_GAPS,
  TEXT_BELOW,
  NO_WRAP_IDS,
  RESOURCE_CHART_ID,
  RESOURCE_PLOT,
  RESOURCE_PLOT_LEFT,
  RESOURCE_RANK_IDS,
  RESOURCE_RANK_GAP,
  RESOURCE_RANK_MIN_GAP,
  RESOURCE_RANK_PAD,
  RESOURCE_RANK_TITLE_ID,
  ROADS_CHART_ID,
  ROADS_KM_IDS,
  ROW_TICKS,
  TEMPLATE_COUNTRY,
  TEXT_ABOVE_GAP,
  textAboveLimit,
  TRADE_TOTALS,
  TREEMAP_ID,
  TREEMAP_LEGACY_OVERLAYS,
  LABEL_TABLES,
} from './constants/constants';
import {
  GLYPH_WIDTH,
  fitLegendBox,
  fitsInsideSegment,
  slidePieGridBox,
  slidePieLegend,
  slidePieNeedsGrid,
  labelColorOn,
  layoutTreemap,
  columnTotalPositions,
  webPlot,
  columnTotalText,
  textLines,
  legendLayout,
  makeFormatter,
  niceScale,
  rankColumnRight,
  labelText,
  layoutPieLabels,
  pieAvoidRects,
  toSlices,
  treemapCellPresentation,
  treemapGroupFontSize,
  GENERATION_HIDDEN_PERCENT,
  hiddenShareLabel,
  DASH_TREEMAP_LABELS,
} from './sheetChart';
import { treemapShapes } from './treemapShapes';
import { GROWTH_LABEL_CENTER_GAP } from './growthPointLabels';

// Элементы колонок, стоящих напротив строк графиков: id → график и номер
// строки сверху. Заполняется из тех же констант, что в Sheet.jsx.
const ROW_ELEMENT_INDEX = new Map();
ROADS_KM_IDS.forEach((rowId, index) => {
  ROW_ELEMENT_INDEX.set(rowId, { chart: ROADS_CHART_ID, index });
});
ROW_TICKS.forEach(({ chart, ids }) => {
  ids.forEach((rowId, index) => ROW_ELEMENT_INDEX.set(rowId, { chart, index }));
});

// Сборка PPTX в браузере: берём тот же шаблон, из которого снят макет,
// и подставляем в него контент страны. Пересоздания слайдов нет — оформление,
// мастер-слайды, картинки и настройки диаграмм остаются нетронутыми.
//
// ВАЖНО: правила обхода и идентификаторы объектов обязаны совпадать с
// scripts/fill_template.py (там та же подстановка для запуска из консоли).
// Меняешь одно — правь второе, иначе выгрузки разойдутся.

const NS = {
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  c: 'http://schemas.openxmlformats.org/drawingml/2006/chart',
  cx: 'http://schemas.microsoft.com/office/drawing/2014/chartex',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  mc: 'http://schemas.openxmlformats.org/markup-compatibility/2006',
  x: 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
};

// Листы страны. Совпадает с PAGES в src/utils/constants/constants.js.
// Лист 3 пока выключен (2026-10-23): на экране и в обычных выгрузках его
// нет, но общий файл всех стран можно скачать и с ним (SHEET3_PAGES).
const PAGES = [1, 2 /* , 3 */];
export const SHEET3_PAGES = [1, 2, 3];
const NO_WRAP_HEADER_IDS = new Set([
  'p1-gdp_ppp',
  'p1-gdp_n',
  'p1-pop',
  'p1-fert',
  'p1-sur',
  'p1-gdp_pc_ppp',
  'p1-res',
  'p1-tr_b',
  'p1-res_year',
  'p1-tr_b_year',
  // места шапки: «37/54» (36,7 px) шире поля рамки ВВП по ППС
  // (29,7 px) – PowerPoint рвал его на «37/5» + «4»
  'p1-gdp_ppp_rank',
  'p1-gdp_n_rank',
  'p1-pop_rank',
  'p1-fert_rank',
  'p1-sur_rank',
  'p1-gdp_pc_ppp_rank',
]);
const MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const PACKAGE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/package';
const HYPERLINK_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink';
const HYPERLINK_COLOR_NS = 'http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor';
const PACKAGE_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const BASE_WORKBOOK = 'ppt/embeddings/Microsoft_Excel_Worksheet.xlsx';
const EMU_PER_PX = 9525;
const PX_PER_FONT_UNIT = 75; // sz="700" в XML — это 9,33 px листа
// Маркер с отступами занимает у PowerPoint около 2,2 кегля — снято с
// выгрузки: при меньшей оценке шестой партнёр не влезал в легенду.
const LEGEND_MARKER = 2.2;
const TREEMAP_SHAPE_PREFIX = 'DashboardTreemap';
// Поле нативного treemap PowerPoint внутри рамки диаграммы — те же 9,5 px,
// что подобраны для графика долга. Правило то же в fill_template.py.
const TREEMAP_SHAPE_INSET = 9.5;

const children = (node, ns, name) =>
  Array.from(node.childNodes).filter(
    (child) => child.nodeType === 1 && child.namespaceURI === ns && child.localName === name
  );

const child = (node, ns, name) => children(node, ns, name)[0] || null;

// Векторный слой картинки: PowerPoint хранит SVG расширением к a:blip и
// рисует именно его, а растровая часть остаётся запасной. Подменять слот
// картинки, не сняв слой, бессмысленно — правило то же в scripts/fill_template.py.
const SVG_BLIP_URI = '{96DAC541-7B7A-43D3-8B79-37D633B846F1}';

const dropSvgLayer = (blip) => {
  const list = child(blip, NS.a, 'extLst');
  if (!list) return;
  children(list, NS.a, 'ext')
    .filter((ext) => (ext.getAttribute('uri') || '').toUpperCase() === SVG_BLIP_URI)
    .forEach((ext) => list.removeChild(ext));
  if (!children(list, NS.a, 'ext').length) list.parentNode.removeChild(list);
};

// Геометрия объекта. Её отсутствие означает, что объект пропускается —
// так же, как при снятии макета, иначе разъедется нумерация.
// Заполнитель макета (p:ph) без своей рамки — заголовок слайда: место
// ему даёт макет слайда, и разбор шаблона (extract_layout.py) его тоже
// берёт. Текст подставляется как у обычной фигуры.
const isPlaceholder = (node) => {
  const nv = child(node, NS.p, 'nvSpPr');
  const pr = nv && child(nv, NS.p, 'nvPr');
  return Boolean(pr && child(pr, NS.p, 'ph'));
};

const hasXfrm = (node) => {
  const spPr = child(node, NS.p, 'spPr');
  if (spPr && child(spPr, NS.a, 'xfrm')) return true;
  const grpSpPr = child(node, NS.p, 'grpSpPr');
  if (grpSpPr && child(grpSpPr, NS.a, 'xfrm')) return true;
  return Boolean(child(node, NS.p, 'xfrm'));
};

const shapeName = (node, position) => {
  const cNvPr = node.getElementsByTagNameNS(NS.p, 'cNvPr')[0];
  const name = cNvPr && cNvPr.getAttribute('name');
  return name || `shape${position}`;
};

// Тёзки в шаблоне есть нарочно (у блока Лесото та же диаграмма доли
// мировой добычи), и базовый id отдан фигуре на листе, а не первой
// в файле. Нумеруем по порядку, как extract_layout.py, а сам id берём
// из макета — иначе содержимое уходит в запаркованную копию.
let nameIds = null;
// Пока выгружается слайд, макет — слайдовый (withLayout): id и объекты
// берутся из него, а не из листов дашборда.
let layoutOverride = null;
const layoutIds = () => {
  if (layoutOverride) return layoutOverride.ids;
  if (!nameIds) {
    nameIds = new Map(ALL_ELEMENTS.map((element) => [
      `${element.id.split('-')[0]}-|${element.name}|${element.nameIndex || 1}`,
      element.id,
    ]));
  }
  return nameIds;
};

// id всех фигур макета — чтобы запасной id фигуры вне макета не совпал с живой
const knownIds = new WeakMap();
const isLayoutId = (ids, id) => {
  if (!knownIds.has(ids)) knownIds.set(ids, new Set(ids.values()));
  return knownIds.get(ids).has(id);
};

const makeId = (node, seen, prefix, position) => {
  const name = shapeName(node, position);
  const key = `${prefix}${name}`;
  seen[key] = (seen[key] || 0) + 1;
  const ids = layoutIds();
  const id = ids.get(`${prefix}|${name}|${seen[key]}`);
  if (id) return id;
  // фигура вне макета (остаток прежней вёрстки в контейнере «null»): её
  // базовый id мог отойти живой тёзке (extract_layout.py отдаёт свободный
  // базовый id фигуре на листе) — тогда содержимое страны ложилось и сюда
  const fallback = seen[key] === 1 ? key : `${key}#${seen[key]}`;
  return isLayoutId(ids, fallback) ? `${fallback}~${seen[key]}` : fallback;
};

const appendElement = (parent, namespace, qualifiedName, attributes = {}) => {
  const element = parent.ownerDocument.createElementNS(namespace, qualifiedName);
  Object.entries(attributes).forEach(([name, value]) => {
    element.setAttribute(name, String(value));
  });
  parent.appendChild(element);
  return element;
};

const appendShapeGeometry = (shapeProperties, box) => {
  const transform = appendElement(shapeProperties, NS.a, 'a:xfrm');
  appendElement(transform, NS.a, 'a:off', {
    x: Math.round(box.x),
    y: Math.round(box.y),
  });
  appendElement(transform, NS.a, 'a:ext', {
    cx: Math.max(Math.round(box.w), 1),
    cy: Math.max(Math.round(box.h), 1),
  });
  const geometry = appendElement(shapeProperties, NS.a, 'a:prstGeom', { prst: 'rect' });
  appendElement(geometry, NS.a, 'a:avLst');
};

const appendNoLine = (shapeProperties) => {
  const line = appendElement(shapeProperties, NS.a, 'a:ln');
  appendElement(line, NS.a, 'a:noFill');
};

const createRectShape = (doc, id, name, box, color) => {
  const shape = doc.createElementNS(NS.p, 'p:sp');
  const nonVisual = appendElement(shape, NS.p, 'p:nvSpPr');
  appendElement(nonVisual, NS.p, 'p:cNvPr', { id, name });
  appendElement(nonVisual, NS.p, 'p:cNvSpPr');
  appendElement(nonVisual, NS.p, 'p:nvPr');

  const properties = appendElement(shape, NS.p, 'p:spPr');
  appendShapeGeometry(properties, box);
  const fill = appendElement(properties, NS.a, 'a:solidFill');
  const hex = color.replace('#', '');
  const paint = appendElement(fill, NS.a, 'a:srgbClr', { val: hex.slice(0, 6) });
  if (hex.length === 8) appendElement(paint, NS.a, 'a:alpha', {
    val: Math.round(parseInt(hex.slice(6), 16) / 255 * 100000),
  });
  appendNoLine(properties);
  return shape;
};

const appendRunProperties = (parent, fontSize, color) => {
  const properties = appendElement(parent, NS.a, 'a:rPr', {
    lang: 'ru-RU',
    sz: Math.max(Math.round(fontSize * 75), 100),
    b: '0',
    dirty: '0',
  });
  const fill = appendElement(properties, NS.a, 'a:solidFill');
  appendElement(fill, NS.a, 'a:srgbClr', { val: color.replace('#', '') });
  appendElement(properties, NS.a, 'a:latin', { typeface: 'Arial' });
  appendElement(properties, NS.a, 'a:ea', { typeface: 'Arial' });
  appendElement(properties, NS.a, 'a:cs', { typeface: 'Arial' });
  return properties;
};

const createTextShape = (
  doc,
  id,
  name,
  box,
  lines,
  {
    color = '#FFFFFF',
    fontSize = 8,
    align = 'l',
    anchor = 't',
    lineHeight = 1.12,
  } = {}
) => {
  const shape = doc.createElementNS(NS.p, 'p:sp');
  const nonVisual = appendElement(shape, NS.p, 'p:nvSpPr');
  appendElement(nonVisual, NS.p, 'p:cNvPr', { id, name });
  appendElement(nonVisual, NS.p, 'p:cNvSpPr', { txBox: '1' });
  appendElement(nonVisual, NS.p, 'p:nvPr');

  const properties = appendElement(shape, NS.p, 'p:spPr');
  appendShapeGeometry(properties, box);
  appendElement(properties, NS.a, 'a:noFill');
  appendNoLine(properties);

  const textBody = appendElement(shape, NS.p, 'p:txBody');
  appendElement(textBody, NS.a, 'a:bodyPr', {
    wrap: 'none',
    rtlCol: '0',
    anchor,
    lIns: '0',
    tIns: '0',
    rIns: '0',
    bIns: '0',
    horzOverflow: 'clip',
    vertOverflow: 'clip',
  });
  appendElement(textBody, NS.a, 'a:lstStyle');
  const paragraph = appendElement(textBody, NS.a, 'a:p');
  const paragraphProperties = appendElement(paragraph, NS.a, 'a:pPr', {
    algn: align,
    marL: '0',
    marR: '0',
    indent: '0',
  });
  const spacing = appendElement(paragraphProperties, NS.a, 'a:lnSpc');
  appendElement(spacing, NS.a, 'a:spcPct', {
    val: Math.round(lineHeight * 100000),
  });
  const before = appendElement(paragraphProperties, NS.a, 'a:spcBef');
  appendElement(before, NS.a, 'a:spcPts', { val: '0' });
  const after = appendElement(paragraphProperties, NS.a, 'a:spcAft');
  appendElement(after, NS.a, 'a:spcPts', { val: '0' });

  lines.forEach((line, index) => {
    if (index > 0) {
      const br = appendElement(paragraph, NS.a, 'a:br');
      appendRunProperties(br, fontSize, color);
    }
    const run = appendElement(paragraph, NS.a, 'a:r');
    appendRunProperties(run, fontSize, color);
    const text = appendElement(run, NS.a, 'a:t');
    text.textContent = line;
  });
  const endProperties = appendElement(paragraph, NS.a, 'a:endParaRPr', {
    lang: 'ru-RU',
    sz: Math.max(Math.round(fontSize * 75), 100),
    b: '0',
    dirty: '0',
  });
  const endFill = appendElement(endProperties, NS.a, 'a:solidFill');
  appendElement(endFill, NS.a, 'a:srgbClr', { val: color.replace('#', '') });
  appendElement(endProperties, NS.a, 'a:latin', { typeface: 'Arial' });
  appendElement(endProperties, NS.a, 'a:ea', { typeface: 'Arial' });
  appendElement(endProperties, NS.a, 'a:cs', { typeface: 'Arial' });
  return shape;
};

const nextShapeId = (doc) => {
  const ids = Array.from(doc.getElementsByTagNameNS(NS.p, 'cNvPr'))
    .map((node) => Number(node.getAttribute('id')))
    .filter(Number.isFinite);
  let current = Math.max(0, ...ids) + 1;
  return () => current++;
};

// Прежний путь: treemap структуры ВВП фигурами. Сейчас он остаётся
// нативным treemap PowerPoint (setTreemap), функция не вызывается.
// eslint-disable-next-line no-unused-vars
const replaceTreemapWithShapes = (graphicFrame, data) => {
  const doc = graphicFrame.ownerDocument;
  const transform = child(graphicFrame, NS.p, 'xfrm');
  const offset = transform && child(transform, NS.a, 'off');
  const extent = transform && child(transform, NS.a, 'ext');
  if (!offset || !extent) return;

  let replaceTarget = graphicFrame;
  while (
    replaceTarget.parentNode
    && !['spTree', 'grpSp'].includes(replaceTarget.parentNode.localName)
  ) {
    replaceTarget = replaceTarget.parentNode;
  }
  const shapeTree = replaceTarget.parentNode;
  if (!shapeTree || !['spTree', 'grpSp'].includes(shapeTree.localName)) return;

  // Рамка берётся из макета: она эффективная — с учётом сжатия группой,
  // в которую автор завернул диаграмму. Фигуры кладутся в корень слайда
  // в абсолютных координатах: группа масштабировала бы их геометрию,
  // но не кегль текста, и плитки выходили бы вытянутыми.
  const eff = elementBox(TREEMAP_ID);
  const origin = eff
    ? {
      x: (eff[0] + TREEMAP_SHAPE_INSET) * EMU_PER_PX,
      y: (eff[1] + TREEMAP_SHAPE_INSET) * EMU_PER_PX,
    }
    : {
      x: Number(offset.getAttribute('x')),
      y: Number(offset.getAttribute('y')),
    };
  const size = eff
    ? {
      w: Math.max(eff[2] - 2 * TREEMAP_SHAPE_INSET, 1) * EMU_PER_PX,
      h: Math.max(eff[3] - 2 * TREEMAP_SHAPE_INSET, 1) * EMU_PER_PX,
    }
    : {
      w: Number(extent.getAttribute('cx')),
      h: Number(extent.getAttribute('cy')),
    };
  if (![origin.x, origin.y, size.w, size.h].every(Number.isFinite)) return;

  // прежние фигуры могли лежать и внутри группы — ищем по всему слайду
  Array.from(doc.getElementsByTagNameNS(NS.p, 'sp')).forEach((node) => {
    const properties = node.getElementsByTagNameNS(NS.p, 'cNvPr')[0];
    if (properties?.getAttribute('name')?.startsWith(TREEMAP_SHAPE_PREFIX)) {
      node.parentNode.removeChild(node);
    }
  });

  const width = size.w / EMU_PER_PX;
  const height = size.h / EMU_PER_PX;
  const toEmuBox = (box) => ({
    x: origin.x + box.x * EMU_PER_PX,
    y: origin.y + box.y * EMU_PER_PX,
    w: box.w * EMU_PER_PX,
    h: box.h * EMU_PER_PX,
  });
  const createId = nextShapeId(doc);
  // Сюда попадает только treemap структуры ВВП: он рисуется фигурами, и
  // полоса с названием группы нужна — старые подписи Мадагаскара удаляются.
  const { groups, cells } = layoutTreemap(data.nodes || [], width, height);
  const shapes = [];

  if (!cells.length) {
    shapes.push(createTextShape(
      doc,
      createId(),
      `${TREEMAP_SHAPE_PREFIX} Empty`,
      {
        x: origin.x,
        y: origin.y,
        w: size.w,
        h: size.h,
      },
      [data.emptyLabel || 'Нет отраслевых данных'],
      {
        color: '#6D7D88',
        fontSize: 9,
        align: 'ctr',
        anchor: 'ctr',
        lineHeight: 1,
      }
    ));
  } else {
    groups.forEach((group, index) => {
      if (group.headerHeight <= 0) return;
      const fontSize = treemapGroupFontSize(group);
      shapes.push(createTextShape(
        doc,
        createId(),
        `${TREEMAP_SHAPE_PREFIX} Group ${index + 1}`,
        toEmuBox({
          x: group.rect.x + 4,
          y: group.rect.y,
          w: Math.max(group.rect.w - 8, 1),
          h: Math.max(group.headerHeight, 1),
        }),
        [group.name],
        {
          color: '#4190CB',
          fontSize,
          lineHeight: 1,
        }
      ));
    });

    cells.forEach((cell, index) => {
      const color = /^#[0-9A-F]{6}$/i.test(cell.color || '')
        ? cell.color.toUpperCase()
        : '#80B5DC';
      const presentation = treemapCellPresentation(cell);
      shapes.push(createRectShape(
        doc,
        createId(),
        `${TREEMAP_SHAPE_PREFIX} Cell ${index + 1}`,
        toEmuBox(cell.rect),
        color
      ));
      if (!presentation.lines.length) return;
      shapes.push(createTextShape(
        doc,
        createId(),
        `${TREEMAP_SHAPE_PREFIX} Label ${index + 1}`,
        toEmuBox({
          x: cell.rect.x + 4.5,
          y: cell.rect.y + 4,
          w: Math.max(presentation.cellWidth - 9, 1),
          h: Math.max(presentation.cellHeight - 8, 1),
        }),
        presentation.lines,
        {
          color: '#FFFFFF',
          fontSize: presentation.fontSize,
        }
      ));
    });
  }

  // фигуры — в корневой spTree слайда, в абсолютных координатах листа
  const rootTree = doc.getElementsByTagNameNS(NS.p, 'spTree')[0] || shapeTree;
  shapes.forEach((shape) => rootTree.appendChild(shape));
  shapeTree.removeChild(replaceTarget);
};

// Замена текста по абзацам и прогонам. Стили прогонов не трогаем.
// Прогоны и поля разбираются вместе: в полях a:fld (TxLink) набраны места
// «73-е» блока ресурсов, внутри у них те же rPr и a:t, что у прогона.
const paragraphRuns = (paragraph) =>
  Array.from(paragraph.childNodes).filter(
    (node) => node.nodeType === 1
      && node.namespaceURI === NS.a
      && (node.localName === 'r' || node.localName === 'fld')
      && child(node, NS.a, 't')
  );

// Маркер абзаца из контента: в шаблоне его может не быть. Так размечается
// описание энергосектора — текст приходит из таблицы абзацами, а буллиты
// к ним добавляет импорт.
const setBullet = (paragraph, bullet, marginLeft) => {
  const doc = paragraph.ownerDocument;
  let props = child(paragraph, NS.a, 'pPr');
  if (!props) {
    props = doc.createElementNS(NS.a, 'a:pPr');
    paragraph.insertBefore(props, paragraph.firstChild);
  }
  // Числовой список тоже входит в выбор типа маркера: buAutoNum нельзя
  // оставлять рядом с buNone или buChar, иначе PowerPoint не откроет файл.
  ['buNone', 'buChar', 'buAutoNum', 'buBlip', 'buFont', 'buFontTx'].forEach((name) => {
    children(props, NS.a, name).forEach((node) => props.removeChild(node));
  });
  const before = child(props, NS.a, 'tabLst') || child(props, NS.a, 'defRPr')
    || child(props, NS.a, 'extLst');
  const appendBullet = (node) => props.insertBefore(node, before);

  if (!bullet) {
    appendBullet(doc.createElementNS(NS.a, 'a:buNone'));
    // отступ без маркера — второй уровень списка (варианты трасс у Чада):
    // сдвинуты все строки абзаца, как paddingLeft в вебе
    if (marginLeft !== undefined && marginLeft !== null) {
      props.setAttribute('marL', String(Math.round(Number(marginLeft) * EMU_PER_PX)));
      props.setAttribute('indent', '0');
    }
    return;
  }

  const margin = Math.round(Number(marginLeft || 0) * EMU_PER_PX);
  props.setAttribute('marL', String(margin));
  props.setAttribute('indent', String(-margin));
  const font = doc.createElementNS(NS.a, 'a:buFont');
  font.setAttribute('typeface', 'Arial');
  font.setAttribute('pitchFamily', '34');
  font.setAttribute('charset', '0');
  appendBullet(font);
  const character = doc.createElementNS(NS.a, 'a:buChar');
  character.setAttribute('char', String(bullet));
  appendBullet(character);
};

// Копия прогона под лишний кусок текста: стиль берётся у соседа,
// ссылка живёт в своём прогоне и на соседний не переносится.
const cloneRun = (run) => {
  const clone = run.cloneNode(true);
  const props = child(clone, NS.a, 'rPr');
  if (props) {
    children(props, NS.a, 'hlinkClick').forEach((link) => props.removeChild(link));
  }
  return clone;
};

// Подчёркивание и цвет прогона из контента: у ссылки на глаголе их в шаблоне
// нет, а на листе ссылки подчёркнуты и выделены цветом. Шрифт — тоже: у мест
// половинного «Добывающего сектора» в шаблоне Calibri, а должен быть Arial,
// как у широкого (slideContent.js, alignRanks); так же рисует веб.
// Отбивка после абзаца, px (как spaceAfter в content.js). В pPr она идёт
// после межстрочного и отбивки до — и перед маркерами.
const setSpaceAfter = (paragraph, value) => {
  const doc = paragraph.ownerDocument;
  let props = child(paragraph, NS.a, 'pPr');
  if (!props) {
    props = doc.createElementNS(NS.a, 'a:pPr');
    paragraph.insertBefore(props, paragraph.firstChild);
  }
  children(props, NS.a, 'spcAft').forEach((node) => props.removeChild(node));
  const spacing = doc.createElementNS(NS.a, 'a:spcAft');
  const points = doc.createElementNS(NS.a, 'a:spcPts');
  points.setAttribute('val', String(Math.round(Number(value || 0) * 75)));
  spacing.appendChild(points);
  const next = Array.from(props.childNodes)
    .find((node) => node.nodeType === 1 && !['lnSpc', 'spcBef'].includes(node.localName));
  props.insertBefore(spacing, next || null);
};

const setRunStyle = (run, value) => {
  if (value.u === undefined && value.color === undefined && !value.font && value.b === undefined) return;
  let props = child(run, NS.a, 'rPr');
  if (!props) {
    props = run.ownerDocument.createElementNS(NS.a, 'a:rPr');
    props.setAttribute('lang', 'ru-RU');
    props.setAttribute('dirty', '0');
    run.insertBefore(props, run.firstChild);
  }
  // жирный из контента — как в вебе (applyRun): заголовки маршрутов ж/д
  if (value.b !== undefined) props.setAttribute('b', value.b ? '1' : '0');
  if (value.u !== undefined) {
    props.setAttribute('u', value.u ? 'sng' : 'none');
    if (!value.u) {
      // явный «без подчёркивания» снимает и шаблонную гиперссылку:
      // PowerPoint иначе рисует прогон ссылочным цветом с чертой
      children(props, NS.a, 'hlinkClick').forEach((node) => props.removeChild(node));
    }
  }
  if (value.color) {
    children(props, NS.a, 'solidFill').forEach((node) => props.removeChild(node));
    const fill = props.ownerDocument.createElementNS(NS.a, 'a:solidFill');
    const srgb = props.ownerDocument.createElementNS(NS.a, 'a:srgbClr');
    srgb.setAttribute('val', String(value.color).replace('#', '').toUpperCase());
    fill.appendChild(srgb);
    // заливка идёт перед шрифтами и ссылкой
    props.insertBefore(fill, props.firstChild);
  }
  if (value.font) {
    ['latin', 'ea', 'cs'].forEach((tag) => children(props, NS.a, tag)
      .forEach((node) => props.removeChild(node)));
    // шрифты — после заливки, перед ссылкой
    const before = child(props, NS.a, 'sym') || child(props, NS.a, 'hlinkClick')
      || child(props, NS.a, 'hlinkMouseOver') || child(props, NS.a, 'rtl') || child(props, NS.a, 'extLst');
    ['latin', 'ea', 'cs'].forEach((tag) => {
      const node = props.ownerDocument.createElementNS(NS.a, `a:${tag}`);
      node.setAttribute('typeface', value.font);
      props.insertBefore(node, before);
    });
  }
};

const setHyperlink = (run, href, onHyperlink) => {
  let props = child(run, NS.a, 'rPr');
  if (!props) {
    props = run.ownerDocument.createElementNS(NS.a, 'a:rPr');
    props.setAttribute('lang', 'ru-RU');
    props.setAttribute('dirty', '0');
    run.insertBefore(props, run.firstChild);
  }
  let hyperlink = child(props, NS.a, 'hlinkClick');
  if (!hyperlink) {
    // hlinkClick идёт последним среди свойств прогона
    hyperlink = props.ownerDocument.createElementNS(NS.a, 'a:hlinkClick');
    props.appendChild(hyperlink);
  }
  const rId = onHyperlink(href);
  if (rId) hyperlink.setAttributeNS(NS.r, 'r:id', rId);
  // Цвет ссылки — цвет текста прогона (#AD1B66), а не синий цвет ссылки
  // темы: без пометки hlinkClr="tx" PowerPoint красил новые ссылки
  // (карточки портов) синим, а шаблонные — розовым
  if (!hyperlink.getElementsByTagNameNS(HYPERLINK_COLOR_NS, 'hlinkClr').length) {
    const doc = props.ownerDocument;
    let list = child(hyperlink, NS.a, 'extLst');
    if (!list) {
      list = doc.createElementNS(NS.a, 'a:extLst');
      hyperlink.appendChild(list);
    }
    const ext = doc.createElementNS(NS.a, 'a:ext');
    ext.setAttribute('uri', '{A12FA001-AC4F-418D-AE19-62706E023703}');
    const color = doc.createElementNS(HYPERLINK_COLOR_NS, 'ahyp:hlinkClr');
    color.setAttribute('val', 'tx');
    ext.appendChild(color);
    list.appendChild(ext);
  }
};

const setParagraphs = (txBody, paragraphs, onHyperlink) => {
  // Абзацев больше, чем в шаблоне: дописываем клоны последнего — так
  // описание энергосектора ложится в правую колонку любым числом абзацев.
  // Правило то же, что в content.js и fill_template.py.
  const own = children(txBody, NS.a, 'p');
  for (let extra = own.length; extra > 0 && extra < paragraphs.length; extra += 1) {
    const last = own[own.length - 1];
    const clone = last.cloneNode(true);
    last.parentNode.insertBefore(clone, last.nextSibling);
    own.push(clone);
  }

  // false — абзац шаблона снимается (так же в content.js); один абзац
  // в фигуре остаётся всегда — без него PowerPoint считает файл битым
  const dropped = [];
  children(txBody, NS.a, 'p').forEach((paragraph, index) => {
    if (index >= paragraphs.length) return;
    let texts = paragraphs[index];
    if (texts === false) {
      dropped.push(paragraph);
      return;
    }
    // null — замены нет, абзац остаётся как в шаблоне (так же в content.js:
    // английский лист снимает так абзацы, повторяющие русский шаблон)
    if (texts === null || texts === undefined) return;
    if (texts && !Array.isArray(texts) && texts.runs) {
      setBullet(paragraph, texts.bullet, texts.marginLeft);
      if (texts.spaceAfter !== undefined) setSpaceAfter(paragraph, texts.spaceAfter);
      texts = texts.runs;
    }

    // абзац без текста маркер не рисует: списки проектов добиваются пустыми
    // абзацами до числа абзацев шаблона, и PowerPoint оставлял под последним
    // пунктом «сироту»-буллит
    const blank = !(texts || []).some((item) => String(
      (item && typeof item === 'object' ? item.t : item) ?? ''
    ).trim());
    if (blank) setBullet(paragraph, null, null);

    // текста больше, чем прогонов в шаблоне: дописываем копии последнего,
    // иначе хвост абзаца молча потерялся бы в выгрузке
    let existing = paragraphRuns(paragraph);
    // Пустой абзац шаблона без прогонов, а у страны в нём текст (строки
    // товарных групп у третьей карточки порта — в шаблоне там два пустых
    // абзаца): прогон берётся у ближайшего абзаца выше, иначе текст
    // пропадал из выгрузки, а в вебе был
    if (!existing.length && !blank) {
      const above = children(txBody, NS.a, 'p').slice(0, index).reverse()
        .map(paragraphRuns).find((runs) => runs.length);
      const doc = paragraph.ownerDocument;
      let run;
      if (above) {
        run = cloneRun(above[above.length - 1]);
      } else {
        run = doc.createElementNS(NS.a, 'a:r');
        const end = child(paragraph, NS.a, 'endParaRPr');
        const props = doc.createElementNS(NS.a, 'a:rPr');
        if (end) {
          Array.from(end.attributes).forEach((attr) => props.setAttribute(attr.name, attr.value));
          Array.from(end.childNodes).forEach((node) => props.appendChild(node.cloneNode(true)));
        }
        run.appendChild(props);
        run.appendChild(doc.createElementNS(NS.a, 'a:t'));
      }
      paragraph.insertBefore(run, child(paragraph, NS.a, 'endParaRPr') || null);
      existing = [run];
    }
    for (let extra = existing.length; extra > 0 && extra < texts.length; extra += 1) {
      const last = existing[existing.length - 1];
      const clone = cloneRun(last);
      last.parentNode.insertBefore(clone, last.nextSibling);
      existing.push(clone);
    }

    paragraphRuns(paragraph).forEach((run, runIndex) => {
      if (runIndex < texts.length) {
        const replacement = texts[runIndex];
        const value = replacement && typeof replacement === 'object'
          ? replacement
          : { t: replacement };
        const node = child(run, NS.a, 't');
        if (node) {
          node.textContent = value.t ?? '';
          // текст с пробелами по краям PowerPoint иначе обрежет
          node.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
        }
        if (value.sz) {
          const runProperties = child(run, NS.a, 'rPr');
          if (runProperties) {
            // layout/content хранит размер в px при 96 dpi; OOXML — в 1/100 pt.
            runProperties.setAttribute('sz', String(Math.round(Number(value.sz) * 75)));
          }
        }
        setRunStyle(run, value);
        if (value.href) setHyperlink(run, value.href, onHyperlink);
      } else {
        paragraph.removeChild(run);
      }
    });
    // перенос строки в конце абзаца – остаток образца шаблона (во втором
    // пункте «Проектов России» он стоял после текста): с текстом страны он
    // давал пустую строку под пунктом, и список вылезал из панели; в вебе
    // его нет
    let tail = Array.from(paragraph.childNodes).filter((node) => node.nodeType === 1
      && node.localName !== 'endParaRPr').pop();
    while (tail && tail.localName === 'br') {
      paragraph.removeChild(tail);
      tail = Array.from(paragraph.childNodes).filter((node) => node.nodeType === 1
        && node.localName !== 'endParaRPr').pop();
    }
  });
  dropped.forEach((paragraph) => {
    if (children(txBody, NS.a, 'p').length > 1) paragraph.parentNode.removeChild(paragraph);
  });
};

// Новый шаблон получает весь массив абзацев целиком. В старом пути
// непереданные абзацы сохраняются для совместимости с прежней моделью.
const setTemplateParagraphs = (txBody, paragraphs, onHyperlink) => {
  const values = !paragraphs.length || paragraphs.every((value) => value === false)
    ? [[]] : paragraphs;
  const own = children(txBody, NS.a, 'p');
  own.slice(values.length).forEach((paragraph) => txBody.removeChild(paragraph));
  if (!children(txBody, NS.a, 'p').length) {
    txBody.appendChild(txBody.ownerDocument.createElementNS(NS.a, 'a:p'));
  }
  setParagraphs(txBody, values, onHyperlink);
};

// Все объекты макета: общие листы и свои листы 1 стран.
const ALL_ELEMENTS = [
  ...layout.sheets.flatMap((sheet) => sheet.elements),
  ...Object.values(layout.sheet1Variants || {}).flatMap((sheet) => sheet.elements),
  ...Object.values(layout.sheet2Variants || {}).flatMap((sheet) => sheet.elements),
];

// Каркас листа — рубрики, разделители, подвал. Размечен при разборе шаблона
// (scripts/extract_layout.py), здесь только читаем флаг.
const STRUCTURAL = new Set(
  ALL_ELEMENTS
    .filter((element) => element.structural)
    .map((element) => element.id)
);

// Оформление чужих данных: выноски, стрелки, маркеры легенды у карты.
// Текста в них нет, поэтому очищать нечего — их убирают со слайда целиком.
// Определяем по макету: в XML у таких фигур есть пустой txBody, и по нему
// их не отличить от текстового блока, который нужно оставить пустым.
const DECORATION = new Set(
  ALL_ELEMENTS
    .filter((element) => !element.structural && !element.text?.paragraphs?.length
      && element.kind !== 'chart' && element.kind !== 'image')
    .map((element) => element.id)
);

const isStructural = (id) => {
  if (!layoutOverride?.template) return STRUCTURAL.has(id);
  const element = layoutOverride.elements.get(id);
  return element?.structural === undefined ? STRUCTURAL.has(id) : Boolean(element.structural);
};

const isDecoration = (id) => {
  if (!layoutOverride?.template) return DECORATION.has(id);
  const element = layoutOverride.elements.get(id);
  return Boolean(element && !isStructural(id) && !element.text?.paragraphs?.length
    && element.kind !== 'chart' && element.kind !== 'image' && element.kind !== 'text');
};

// Блок без содержимого страны очищается: текст пустеет, диаграмма теряет
// значения, картинка убирается со слайда. Стили и сами рамки остаются —
// в PowerPoint остаётся пустой блок на своём месте, готовый к заполнению.
const blankNode = (node, tag, isDecoration) => {
  // картинки, выноски диаграмм, стрелки и маркеры — оформление чужих данных
  if (tag === 'pic' || tag === 'cxnSp' || isDecoration) {
    node.parentNode.removeChild(node);
    return null;
  }

  const txBody = child(node, NS.p, 'txBody');
  if (txBody) {
    children(txBody, NS.a, 'p').forEach((paragraph) => {
      paragraphRuns(paragraph).forEach((run) => {
        const text = child(run, NS.a, 't');
        if (text) text.textContent = '';
      });
    });
  }

  return tag === 'graphicFrame' ? 'chart' : null;
};

// Диаграмма без данных страны: ряды и оформление остаются, значения пустые.
// Обычные диаграммы и treemap лежат в разных пространствах имён (c: и cx:),
// поэтому ищем по имени узла, а не по namespace. Чистим только листья:
// у обычной диаграммы значение внутри <c:pt><c:v>, и текст самого pt трогать нельзя.
const blankChart = (doc) => {
  Array.from(doc.getElementsByTagName('*')).forEach((node) => {
    const isValue = node.localName === 'v' || node.localName === 'pt';
    if (isValue && node.children.length === 0) node.textContent = '';
  });
};

const fillCache = (cache, values) => {
  const doc = cache.ownerDocument;
  let count = child(cache, NS.c, 'ptCount');
  if (!count) {
    count = doc.createElementNS(NS.c, 'c:ptCount');
    const firstPoint = child(cache, NS.c, 'pt');
    cache.insertBefore(count, firstPoint);
  }
  count.setAttribute('val', String(values.length));

  // В кэше PowerPoint idx — это индекс категории, а не порядковый номер
  // существующего узла. Поэтому кэш пересоздаётся полностью и остаётся
  // разреженным: null означает пропуск, а не нулевое значение.
  children(cache, NS.c, 'pt').forEach((point) => cache.removeChild(point));
  const trailingNode = Array.from(cache.childNodes).find(
    (node) => node.nodeType === 1 && node.namespaceURI === NS.c && node.localName === 'extLst'
  ) || null;

  values.forEach((value, index) => {
    const isMissing = value === null || value === undefined
      || (typeof value === 'number' && Number.isNaN(value));
    if (isMissing) return;

    const point = doc.createElementNS(NS.c, 'c:pt');
    point.setAttribute('idx', String(index));
    const node = doc.createElementNS(NS.c, 'c:v');
    node.textContent = String(value);
    point.appendChild(node);
    cache.insertBefore(point, trailingNode);
  });
};

// Категории-текст при числовом кэше шаблона: у улова рыбы в шаблоне
// категории — нули (numRef), а у страны — виды рыбы. Текст в numCache
// PowerPoint считает повреждением и файл не открывает (COM, CPV, GNB, MUS,
// SOM, STP, SYC). Ссылка переписывается в текстовую: strRef со strCache,
// без формата числа. Правило то же в fill_template.py.
const isNumericCategory = (value) => value === null || value === undefined
  || typeof value === 'number'
  || (String(value).trim() !== '' && Number.isFinite(Number(value)));

const textCategoryCache = (cat, categories) => {
  const reference = child(cat, NS.c, 'numRef');
  if (!reference || categories.every(isNumericCategory)) return null;
  const doc = cat.ownerDocument;
  const text = doc.createElementNS(NS.c, 'c:strRef');
  const formula = child(reference, NS.c, 'f');
  if (formula) text.appendChild(formula.cloneNode(true));
  const cache = doc.createElementNS(NS.c, 'c:strCache');
  text.appendChild(cache);
  cat.replaceChild(text, reference);
  return cache;
};

// Одноуровневые категории вместо пар шаблона (flatCategories: сельское
// хозяйство в половинном блоке слайда — одна полоса на культуру, без
// «Ресурсы / Использование»): multiLvlStrRef меняется на strRef со strCache.
const flatCategoryCache = (cat) => {
  const reference = child(cat, NS.c, 'multiLvlStrRef');
  if (!reference) return null;
  const doc = cat.ownerDocument;
  const text = doc.createElementNS(NS.c, 'c:strRef');
  const formula = child(reference, NS.c, 'f');
  if (formula) text.appendChild(formula.cloneNode(true));
  const cache = doc.createElementNS(NS.c, 'c:strCache');
  text.appendChild(cache);
  cat.replaceChild(text, reference);
  return cache;
};

// Подпись категории с ручным переносом («Африка» / «южнее Сахары»): строки
// задал автор, и веб рисует ровно их (WrappedTick). PowerPoint же вдобавок
// переносит строку по ширине столбца — у воды «южнее Сахары» на грани и
// уходила на третью строку (так и в рендере шаблона). Пробелы внутри строк
// неразрывные: строк столько, сколько в шаблоне.
const keepAuthorLines = (value) => (typeof value === 'string' && value.includes('\n')
  ? value.split(/\r?\n/).map((line) => line.trim().replace(/ /g, '\u00a0')).join('\n')
  : value);

const setFormula = (reference, formula) => {
  const node = reference && child(reference, NS.c, 'f');
  if (node) node.textContent = formula;
};

const columnName = (number) => {
  let value = number;
  let name = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
};

const workbookSeriesData = (data, seriesNodes) => ({
  ...data, series: (data.series || []).map((series, index) => {
    if (series.name !== undefined) return series;
    const tx = seriesNodes[index] && child(seriesNodes[index], NS.c, 'tx');
    const value = tx?.getElementsByTagNameNS(NS.c, 'v')[0];
    return value ? { ...series, name: value.textContent } : series;
  }),
});

const setChartFormulas = (seriesNodes, data) => {
  const multiLevel = seriesNodes.some(ser => ser.getElementsByTagNameNS(NS.c, 'multiLvlStrRef').length);
  const plan = chartWorkbookData(workbookSeriesData(data, seriesNodes), { multiLevel });
  seriesNodes.forEach((ser, index) => {
    const item = plan.series[index];
    const tx = child(ser, NS.c, 'tx');
    const txRef = tx && child(tx, NS.c, 'strRef');
    setFormula(txRef, item.nameFormula);
    const txCache = txRef && child(txRef, NS.c, 'strCache');
    if (txCache) fillCache(txCache, [item.name]);

    const cat = child(ser, NS.c, 'cat');
    const multi = cat && child(cat, NS.c, 'multiLvlStrRef');
    const catRef = multi || (cat && (child(cat, NS.c, 'strRef') || child(cat, NS.c, 'numRef')));
    setFormula(catRef, plan.categoryFormula);
    if (multi) {
      const doc = multi.ownerDocument;
      let cache = child(multi, NS.c, 'multiLvlStrCache');
      if (!cache) { cache = doc.createElementNS(NS.c, 'c:multiLvlStrCache'); multi.appendChild(cache); }
      while (cache.firstChild) cache.removeChild(cache.firstChild);
      const count = doc.createElementNS(NS.c, 'c:ptCount');
      count.setAttribute('val', String((data.categories || []).length));
      cache.appendChild(count);
      plan.categoryLevels.forEach((values, levelIndex) => {
        const level = doc.createElementNS(NS.c, 'c:lvl');
        const points = levelIndex ? categoryLevelPoints(values) : values.map((value, index) => ({ index, value }));
        points.forEach(({ index: position, value }) => {
          const point = doc.createElementNS(NS.c, 'c:pt');
          point.setAttribute('idx', String(position));
          const text = doc.createElementNS(NS.c, 'c:v');
          text.textContent = value;
          point.appendChild(text); level.appendChild(point);
        });
        cache.appendChild(level);
      });
    }
    const val = child(ser, NS.c, 'val');
    setFormula(val && child(val, NS.c, 'numRef'), item.valuesFormula);
  });
};

const chartScaleValues = (doc, data) => {
  const grouping = doc.getElementsByTagNameNS(NS.c, 'grouping')[0];
  const isStacked = ['stacked', 'percentStacked'].includes(grouping?.getAttribute('val'));
  const series = data.series || [];
  if (!isStacked) return series.flatMap((item) => item.values || []);

  const count = Math.max(
    (data.categories || []).length,
    ...series.map((item) => (item.values || []).length)
  );
  return Array.from({ length: count }, (_, index) =>
    series.reduce((sum, item) => sum + (item.values?.[index] || 0), 0)
  );
};

const PLOT_TAGS = ['barChart', 'lineChart', 'areaChart', 'scatterChart',
  'pieChart', 'doughnutChart'];

const stackedValues = (series) => {
  const count = Math.max(0, ...series.map((item) => (item.values || []).length));
  return Array.from({ length: count }, (_, index) =>
    series.reduce((sum, item) => {
      const value = item.values?.[index];
      return sum + (typeof value === 'number' ? value : 0);
    }, 0));
};

// Ряды каждой оси значений: комбинированная диаграмма делит их.
// В блоке населения столбцы стоят на левой оси, а медианный возраст —
// на правой; общая шкала на обе оси растягивала правую до столбцов.
// Правило то же, что _axis_series в scripts/fill_template.py.
const axisSeriesValues = (doc, data) => {
  const series = data.series || [];
  const groups = {};
  const plotArea = doc.getElementsByTagNameNS(NS.c, 'plotArea')[0];
  if (!plotArea) return groups;

  // ряды в файле идут подряд по типам диаграмм, поэтому нумеруем их
  // сквозным счётчиком — тот же порядок, в котором приходят данные
  let position = 0;
  Array.from(plotArea.childNodes).forEach((plot) => {
    if (plot.nodeType !== 1 || plot.namespaceURI !== NS.c
      || !PLOT_TAGS.includes(plot.localName)) return;
    const stacked = ['stacked', 'percentStacked']
      .includes(child(plot, NS.c, 'grouping')?.getAttribute('val'));
    const count = children(plot, NS.c, 'ser').length;
    const items = series.slice(position, position + count);
    position += count;
    if (!items.length) return;
    const values = stacked
      ? stackedValues(items)
      : items.flatMap((item) => item.values || []);
    children(plot, NS.c, 'axId').forEach((axisId) => {
      const key = axisId.getAttribute('val');
      groups[key] = (groups[key] || []).concat(values);
    });
  });
  return groups;
};

const numericAttribute = (node, name) => {
  const value = child(node, NS.c, name)?.getAttribute('val');
  if (value === null || value === undefined || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
};

const setNumericAttribute = (parent, name, value) => {
  let node = child(parent, NS.c, name);
  if (!node) {
    node = parent.ownerDocument.createElementNS(NS.c, `c:${name}`);
    parent.appendChild(node);
  }
  node.setAttribute('val', String(Number(Number(value).toPrecision(12))));
};


// Рамка области построения у графика ресурсов: слева подписи, справа —
// колонка мест. Без неё PowerPoint растягивает полосы на всю ширину блока.

const setResourcePlotArea = (doc, box) => {
  const plot = doc.getElementsByTagNameNS(NS.c, 'plotArea')[0];
  if (!plot || !box) return;
  const [, , width, height] = box;
  let layout = child(plot, NS.c, 'layout');
  if (!layout) {
    layout = doc.createElementNS(NS.c, 'c:layout');
    plot.insertBefore(layout, plot.firstChild);
  }
  while (layout.firstChild) layout.removeChild(layout.firstChild);

  const manual = doc.createElementNS(NS.c, 'c:manualLayout');
  layout.appendChild(manual);
  const append = (name, value) => {
    const node = doc.createElementNS(NS.c, `c:${name}`);
    node.setAttribute('val', value);
    manual.appendChild(node);
  };
  append('layoutTarget', 'inner');
  append('xMode', 'edge');
  append('yMode', 'edge');
  append('x', RESOURCE_PLOT_LEFT.toFixed(6));
  append('y', (RESOURCE_PLOT.top / height).toFixed(6));
  append('w', ((width * (1 - RESOURCE_PLOT_LEFT) - RESOURCE_PLOT.right) / width).toFixed(6));
  append('h', ((height - RESOURCE_PLOT.top - RESOURCE_PLOT.bottom) / height).toFixed(6));
};

// Рамка области построения из данных (доли рамки диаграммы): сельское
// хозяйство в половинном блоке слайда — область сразу за плашками
// названий (flatCategories, slideContent.js agroHalfChart).
const setPlotLayout = (doc, plotBox) => {
  const plot = doc.getElementsByTagNameNS(NS.c, 'plotArea')[0];
  if (!plot || !plotBox) return;
  let layout = child(plot, NS.c, 'layout');
  if (!layout) {
    layout = doc.createElementNS(NS.c, 'c:layout');
    plot.insertBefore(layout, plot.firstChild);
  }
  while (layout.firstChild) layout.removeChild(layout.firstChild);
  const manual = doc.createElementNS(NS.c, 'c:manualLayout');
  layout.appendChild(manual);
  const append = (name, value) => {
    const node = doc.createElementNS(NS.c, `c:${name}`);
    node.setAttribute('val', value);
    manual.appendChild(node);
  };
  append('layoutTarget', 'inner');
  append('xMode', 'edge');
  append('yMode', 'edge');
  ['x', 'y', 'w', 'h'].forEach((name) => append(name, Number(plotBox[name]).toFixed(6)));
};

// Оси первой диаграммы области построения: у комбинированной диаграммы
// населения вторая ось (медианный возраст) живёт своим порядком величин,
// и шаг, максимум и потолок из данных к ней не относятся. Правило то же
// в fill_template.py.
const primaryAxes = (doc) => {
  const plotArea = doc.getElementsByTagNameNS(NS.c, 'plotArea')[0];
  if (!plotArea) return null;
  const plot = Array.from(plotArea.childNodes).find((node) => node.nodeType === 1
    && node.namespaceURI === NS.c && PLOT_TAGS.includes(node.localName));
  if (!plot) return null;
  return new Set(children(plot, NS.c, 'axId').map((node) => node.getAttribute('val')));
};

const setValueAxisScale = (doc, data, box) => {
  const fallback = chartScaleValues(doc, data);
  const byAxis = axisSeriesValues(doc, data);
  const primary = primaryAxes(doc);
  // подписи за краем горизонтальной полосы просят запас шкалы —
  // правило то же, что в веб-отрисовке
  const grouping = doc.getElementsByTagNameNS(NS.c, 'grouping')[0]?.getAttribute('val');
  Array.from(doc.getElementsByTagNameNS(NS.c, 'valAx')).forEach((axis) => {
    const scaling = child(axis, NS.c, 'scaling');
    if (!scaling) return;

    // каждой оси — ряды, которые к ней привязаны: у комбинированной
    // диаграммы населения левая и правая оси живут в разных порядках величин
    const own = child(axis, NS.c, 'axId')?.getAttribute('val');
    const values = own && byAxis[own]?.length ? byAxis[own] : fallback;
    // вторая ось комбинированной диаграммы держит шкалу шаблона
    const isPrimary = !primary || !own || primary.has(own);

    // У стопроцентного стека шкала по определению 0–100%: в шаблоне граница
    // не задана, и лишняя миллионная от округления долей уводила ось на 120%.
    const percent = grouping === 'percentStacked';
    const scale = niceScale(values, {
      lockValMin: isPrimary && data.lockValMin,
      valMin: percent ? 0 : ((isPrimary ? data.valMin : undefined) ?? numericAttribute(scaling, 'min')),
      // максимум страна может задать сама: у сельского хозяйства
      // шаблонная ось зафиксирована под цифры Мадагаскара
      // valAuto — граница шаблона не действует (график слайда из дашборда
      // с автоматической осью, slideContent.js)
      valMax: (isPrimary ? data.valMax : undefined)
        ?? (percent ? 1 : (isPrimary && data.valAuto ? undefined : numericAttribute(scaling, 'max'))),
      // шаг оси страна может задать сама: у торговли с Россией суммы разного
      // порядка, и шаблонный шаг давал то десяток делений, то одно
      valUnit: (isPrimary ? data.valUnit : undefined)
        ?? numericAttribute(axis, 'majorUnit'),
      // потолок шкалы: доля мировой добычи не бывает больше 100%
      valCeiling: isPrimary ? data.valCeiling : undefined,
      // запас до конца оси в долях деления (у ресурсов — половина)
      valHeadroom: isPrimary ? data.valHeadroom : undefined,
    });
    if (!scale) return;

    setNumericAttribute(scaling, 'min', scale.min);
    setNumericAttribute(scaling, 'max', scale.max);
    // Шкала уходит ниже нуля (спад ВВП у Южного Судана): подписи категорий
    // «рядом с осью» PowerPoint рисует на нулевой линии, поверх графика.
    // Опускаем их под область построения — как в вебе и fill_template.py.
    if (scale.min < 0) {
      Array.from(doc.getElementsByTagNameNS(NS.c, 'catAx')).forEach((catAxis) => {
        const labelPos = child(catAxis, NS.c, 'tickLblPos');
        if (labelPos) labelPos.setAttribute('val', 'low');
      });
    }
    if (scale.ticks.length > 1) {
      setNumericAttribute(axis, 'majorUnit', scale.ticks[1] - scale.ticks[0]);
    }

    // страна может переопределить формат делений оси (ресурсы: «0%»);
    // как шаг и максимум, он относится только к главной оси — иначе ось
    // медианного возраста получала «0,0 10,0 20,0»
    const axisFormat = isPrimary ? data.valNumFmt : data.secondaryValNumFmt;
    if (isPrimary && Number.isFinite(data.valDispUnit) && data.valDispUnit > 0) {
      let display = child(axis, NS.c, 'dispUnits');
      if (data.valDispUnit === 1) {
        if (display) axis.removeChild(display);
      } else {
        if (!display) {
          display = axis.ownerDocument.createElementNS(NS.c, 'c:dispUnits');
          axis.insertBefore(display, child(axis, NS.c, 'extLst'));
        }
        const builtin = child(display, NS.c, 'builtInUnit');
        const current = builtin?.getAttribute('val') === 'thousands' ? 1000
          : Number(child(display, NS.c, 'custUnit')?.getAttribute('val'));
        if (current !== data.valDispUnit) {
          children(display, NS.c, 'builtInUnit').forEach((unit) => display.removeChild(unit));
          children(display, NS.c, 'custUnit').forEach((unit) => display.removeChild(unit));
          const unit = axis.ownerDocument.createElementNS(NS.c, data.valDispUnit === 1000 ? 'c:builtInUnit' : 'c:custUnit');
          unit.setAttribute('val', data.valDispUnit === 1000 ? 'thousands' : String(data.valDispUnit));
          display.insertBefore(unit, display.firstChild);
        }
      }
    }
    if (axisFormat) {
      let numberFormat = child(axis, NS.c, 'numFmt');
      if (!numberFormat) {
        numberFormat = axis.ownerDocument.createElementNS(NS.c, 'c:numFmt');
        axis.insertBefore(numberFormat, child(axis, NS.c, 'majorTickMark'));
      }
      numberFormat.setAttribute('formatCode', axisFormat);
      numberFormat.setAttribute('sourceLinked', '0');
    }
  });
};

const pruneStaleLabels = (ser, values) => {
  const labels = child(ser, NS.c, 'dLbls');
  if (!labels) return;
  children(labels, NS.c, 'dLbl').forEach((label) => {
    const index = Number(child(label, NS.c, 'idx')?.getAttribute('val'));
    const value = values[index];
    const missing = !Number.isInteger(index)
      || index < 0
      || index >= values.length
      || value === null
      || value === undefined
      || (typeof value === 'number' && Number.isNaN(value));
    if (missing) labels.removeChild(label);
  });
};

const labelFlags = ['showVal', 'showCatName', 'showSerName', 'showPercent'];

const labelsEnabled = (labels) =>
  labelFlags.some((name) => child(labels, NS.c, name)?.getAttribute('val') === '1');

// Подпись одной точки: dLbl с её номером. Разметка шаблона расставлена
// под цифры Мадагаскара, поэтому от найденной подписи остаётся только
// номер — остальное собирается заново.
const upsertLabel = (labels, index) => {
  let label = children(labels, NS.c, 'dLbl').find(
    (item) => Number(child(item, NS.c, 'idx')?.getAttribute('val')) === index
  );
  if (!label) {
    label = labels.ownerDocument.createElementNS(NS.c, 'c:dLbl');
    const idx = labels.ownerDocument.createElementNS(NS.c, 'c:idx');
    idx.setAttribute('val', String(index));
    label.appendChild(idx);
    const firstNonLabel = Array.from(labels.childNodes).find(
      (node) => node.nodeType === 1 && !(node.namespaceURI === NS.c && node.localName === 'dLbl')
    ) || null;
    labels.insertBefore(label, firstNonLabel);
  }

  Array.from(label.childNodes).forEach((node) => {
    if (!(node.nodeType === 1 && node.namespaceURI === NS.c && node.localName === 'idx')) {
      label.removeChild(node);
    }
  });
  return label;
};

const upsertLabelDelete = (labels, index) => {
  // PowerPoint записывает скрытую подпись как минимальный dLbl: idx + delete.
  // Сочетание delete с оставшимся manualLayout из шаблона считается повреждением.
  const label = upsertLabel(labels, index);
  const deleted = labels.ownerDocument.createElementNS(NS.c, 'c:delete');
  deleted.setAttribute('val', '1');
  label.appendChild(deleted);
};

// Свой формат числа у одной подписи: в торговле с Россией крупные позиции
// пишутся целыми, а мелкие — десятыми и сотыми, иначе они читаются как «0».
// Порядок узлов внутри dLbl задан схемой OOXML, флаги показа обязательны:
// без них PowerPoint считает подпись пустой. Оформление (spPr, txPr)
// берётся у общих подписей ряда: подпись со своим форматом и без своего
// оформления PowerPoint рисует кеглем по умолчанию, 10 pt, — цифры торговли
// с Россией и населения выходили крупнее остальных. Правило то же, что в
// sheetChart.js и fill_template.py.
const POINT_LABEL_FLAGS = [
  ['showLegendKey', '0'], ['showVal', '1'], ['showCatName', '0'],
  ['showSerName', '0'], ['showPercent', '0'], ['showBubbleSize', '0'],
];

const upsertLabelFormat = (
  labels, index, formatCode, position = child(labels, NS.c, 'dLblPos')?.getAttribute('val'),
) => {
  const doc = labels.ownerDocument;
  const label = upsertLabel(labels, index);
  const numFmt = doc.createElementNS(NS.c, 'c:numFmt');
  numFmt.setAttribute('formatCode', formatCode);
  numFmt.setAttribute('sourceLinked', '0');
  label.appendChild(numFmt);
  ['spPr', 'txPr'].forEach((name) => {
    const style = child(labels, NS.c, name);
    if (style) label.appendChild(style.cloneNode(true));
  });
  if (position) appendElement(label, NS.c, 'c:dLblPos', { val: position });
  POINT_LABEL_FLAGS.forEach(([name, value]) => {
    const flag = doc.createElementNS(NS.c, `c:${name}`);
    flag.setAttribute('val', value);
    label.appendChild(flag);
  });
  return label;
};

const setLabelFormat = (labels, formatCode, fromCountry = false) => {
  if (!formatCode) return;
  // Явный формат подписей из шаблона не перебивается форматом ряда или
  // оси: у бублика инвесторов ряд хранит доли с форматом 0.00%, а подписи
  // нарочно округлены до 0%. Формат, заданный страной (labelNumFmt), —
  // главнее шаблона, как и в вебе: иначе у переработки рыбы вместо «137»
  // стояло «136,5», а у мелких долей добычи — «0,0%».
  const existing = child(labels, NS.c, 'numFmt');
  if (!fromCountry && existing && existing.getAttribute('sourceLinked') === '0') return;
  let numFmt = child(labels, NS.c, 'numFmt');
  if (!numFmt) {
    numFmt = labels.ownerDocument.createElementNS(NS.c, 'c:numFmt');
    const afterNumberFormat = Array.from(labels.childNodes).find(
      (node) => node.nodeType === 1
        && node.namespaceURI === NS.c
        && !['dLbl', 'delete'].includes(node.localName)
    ) || null;
    labels.insertBefore(numFmt, afterNumberFormat);
  }
  numFmt.setAttribute('formatCode', formatCode);
  numFmt.setAttribute('sourceLinked', '0');
};

// Единицы отображения оси («тысячи» у населения): PowerPoint делит на них
// и подписи значений рядов этой оси. Формат подписи из данных делит сам —
// хвостовая запятая, так его читает веб, — и в выгрузке подпись делилась
// дважды: 12 014 тыс. человек давали «0» вместо «12». Запятые, которые
// повторяют единицы оси, из формата снимаются. Правило то же в
// fill_template.py.
const UNIT_POWERS = {
  hundreds: 2,
  thousands: 3,
  tenThousands: 4,
  hundredThousands: 5,
  millions: 6,
  tenMillions: 7,
  hundredMillions: 8,
  billions: 9,
  trillions: 12,
};

const unitCommas = (doc, ser) => {
  const ids = new Set(children(ser.parentNode, NS.c, 'axId').map((node) => node.getAttribute('val')));
  const axis = Array.from(doc.getElementsByTagNameNS(NS.c, 'valAx'))
    .find((node) => ids.has(child(node, NS.c, 'axId')?.getAttribute('val')));
  const units = axis && child(axis, NS.c, 'dispUnits');
  if (!units) return 0;
  const builtIn = child(units, NS.c, 'builtInUnit')?.getAttribute('val');
  const custom = Number(child(units, NS.c, 'custUnit')?.getAttribute('val'));
  const power = builtIn ? UNIT_POWERS[builtIn] : (custom > 0 ? Math.log10(custom) : 0);
  return Number.isInteger(power) && power % 3 === 0 ? power / 3 : 0;
};

// Запятые-деление стоят сразу за последним знаком цифры (0, #, ?), дальше
// может идти подпись: '#,##0," тыс."', в кавычках — с любыми знаками.
const withoutUnit = (formatCode, commas) => (!commas || !formatCode ? formatCode
  : formatCode.split(';').map((section) => {
    const match = section.match(/^(.*[0#?])(,+)((?:"[^"]*"|[^0#?"])*)$/);
    if (!match) return section;
    const [, head, tail, rest] = match;
    return `${head}${tail.slice(0, Math.max(0, tail.length - commas))}${rest}`;
  }).join(';'));

const syncGrowthDataLabels = (seriesNodes, series, height) => {
  seriesNodes.forEach((node, index) => {
    const labels = child(node, NS.c, 'dLbls');
    const points = series[index]?.labels?.points;
    if (!labels || !points) return;
    children(labels, NS.c, 'dLbl').forEach((label) => labels.removeChild(label));
    const chart15 = 'http://schemas.microsoft.com/office/drawing/2012/chart';
    Array.from(labels.getElementsByTagNameNS(chart15, 'showLeaderLines'))
      .forEach((flag) => flag.setAttribute('val', '0'));
    for (const [pointIndex, point] of Object.entries(points)) {
      if (!point?.showVal) continue;
      const label = upsertLabelFormat(labels, Number(pointIndex), 'General', point.position);
      // У PowerPoint собственный отступ от центра маркера для Top и Bottom.
      const inset = point.position === 't' ? 16 - GROWTH_LABEL_CENTER_GAP : GROWTH_LABEL_CENTER_GAP - 17;
      const dy = (point.dy || 0) + (height > 0 ? inset / height : 0);
      if (!point.dx && !dy) continue;
      const layout = label.ownerDocument.createElementNS(NS.c, 'c:layout');
      label.insertBefore(layout, child(label, NS.c, 'numFmt'));
      const manual = appendElement(layout, NS.c, 'c:manualLayout');
      appendElement(manual, NS.c, 'c:x', { val: String(point.dx || 0) });
      appendElement(manual, NS.c, 'c:y', { val: String(dy) });
    }
  });
};

const syncDataLabels = (doc, seriesNodes, data, box) => {
  if (data.keepAuthoredGrowthLabels) {
    syncGrowthDataLabels(seriesNodes, data.series, box?.[3]);
    return;
  }
  const axisFormat = doc.getElementsByTagNameNS(NS.c, 'valAx')[0]
    ?.getElementsByTagNameNS(NS.c, 'numFmt')[0]
    ?.getAttribute('formatCode');
  const labeledSeries = [];

  seriesNodes.forEach((ser, seriesIndex) => {
    const labels = child(ser, NS.c, 'dLbls');
    if (!labels) {
      labeledSeries.push(false);
      return;
    }

    const enabled = labelsEnabled(labels);
    labeledSeries.push(enabled);
    if (!enabled) {
      // Веб смотрит на общие флаги ряда. Индивидуальные подписи исходной
      // страны не должны внезапно появляться у новой страны.
      children(labels, NS.c, 'dLbl').forEach((label) => labels.removeChild(label));
      return;
    }

    // Точечные правки подписей из данных страны: у стека дорог сегмент
    // мельче порога остаётся без подписи. Правки шаблона снимаются целиком —
    // они были расставлены под цифры Мадагаскара. Правило то же, что в
    // content.js и fill_template.py.
    const commas = unitCommas(doc, ser);
    const manualPoints = data.series?.[seriesIndex]?.labels?.points;
    if (manualPoints !== undefined) {
      children(labels, NS.c, 'dLbl').forEach((label) => labels.removeChild(label));
      Object.entries(manualPoints || {}).forEach(([index, point]) => {
        if (point?.delete) upsertLabelDelete(labels, Number(index));
        else if (point?.numFmt) {
          upsertLabelFormat(labels, Number(index), withoutUnit(point.numFmt, commas));
        }
      });
    }

    // формат ищем в значениях ряда: у диаграмм с числовыми категориями
    // (годы добычи) первым в ряду идёт кэш КАТЕГОРИЙ, и подписи значений
    // скатывались к формату оси — «6» вместо «6,3». Путь тот же,
    // что в fill_template.py
    const seriesFormat = (child(ser, NS.c, 'val') || ser)
      .getElementsByTagNameNS(NS.c, 'numCache')[0]
      ?.getElementsByTagNameNS(NS.c, 'formatCode')[0]
      ?.textContent;
    setLabelFormat(
      labels,
      // формат подписей страна может задать сама: у мелких долей шаблонные
      // десятые давали бы «0,0%» на каждой полосе
      data.nativeLabelNumFmt && data.series?.[seriesIndex]?.axis !== 'secondary'
        ? data.nativeLabelNumFmt
        : withoutUnit(data.labelNumFmt
          || (seriesFormat && seriesFormat !== 'General' ? seriesFormat : axisFormat), commas),
      Boolean(data.labelNumFmt || data.nativeLabelNumFmt)
    );

    // Одинаковые значения гасятся только у линий: там подписи стоят в одной
    // точке (стык факта и прогноза). В стеке равные доли лежат на разных
    // сегментах, и убирать вторую нельзя.
    if (!doc.getElementsByTagNameNS(NS.c, 'lineChart').length) return;

    const values = data.series?.[seriesIndex]?.values || [];
    values.forEach((value, index) => {
      if (value === null || value === undefined || Number.isNaN(value)) return;
      const duplicate = data.series.some((other, otherIndex) =>
        otherIndex < seriesIndex
        && labeledSeries[otherIndex]
        && other.values?.[index] === value
      );
      if (duplicate) upsertLabelDelete(labels, index);
    });
  });
};

// Подписи для рядов, подставленных из данных страны. В шаблоне показ
// подписей расставлен по рядам руками (у нулевых источников их нет, цвет
// текста подобран под заливку). Стоит составу рядов измениться, как эта
// разметка относится уже к другим рядам — часть значений пропадает с полосы.
// Диаграмме с одним рядом PowerPoint сам ставит заголовок — имя ряда, если
// заголовок не запрещён. У Лесото так над полосой железных дорог вырастало
// «грузовые», а сама полоса ужималась в линию. В шаблоне заголовков
// у диаграмм нет. Правило то же в fill_template.py.
const dropAutoTitle = (doc) => {
  const chart = doc.getElementsByTagNameNS(NS.c, 'chart')[0];
  if (!chart || child(chart, NS.c, 'title')) return;
  let auto = child(chart, NS.c, 'autoTitleDeleted');
  if (!auto) {
    auto = doc.createElementNS(NS.c, 'c:autoTitleDeleted');
    chart.insertBefore(auto, chart.firstChild);
  }
  auto.setAttribute('val', '1');
};

const rebuildSeriesLabels = (seriesNodes, data, shifted) => {
  if (!shifted) return;
  const source = seriesNodes
    .map((ser) => child(ser, NS.c, 'dLbls'))
    .find((labels) => labels && labelsEnabled(labels));
  if (!source) return;

  seriesNodes.forEach((ser, index) => {
    const color = labelColorOn(data.series?.[index]?.color);
    if (!color) return;
    const existing = child(ser, NS.c, 'dLbls');
    if (existing) ser.removeChild(existing);

    const labels = source.cloneNode(true);
    children(labels, NS.c, 'dLbl').forEach((label) => labels.removeChild(label));
    // цвет текста в шаблоне схемный (bg1 — белый, tx1 — чёрный),
    // поэтому заливка заменяется целиком
    Array.from(labels.getElementsByTagNameNS(NS.a, 'solidFill')).forEach((fill) => {
      while (fill.firstChild) fill.removeChild(fill.firstChild);
      const srgb = fill.ownerDocument.createElementNS(NS.a, 'a:srgbClr');
      srgb.setAttribute('val', color.replace('#', ''));
      fill.appendChild(srgb);
    });
    ser.insertBefore(labels, child(ser, NS.c, 'cat') || child(ser, NS.c, 'val'));
  });
};

// Ширина подписи значения в px — по формату из шаблона.
const labelWidth = (value, formatCode, fontPx) => {
  const code = formatCode || '';
  const decimals = code.includes('.')
    ? code.split('.')[1].split('%')[0].replace(/[^0#]/g, '').length
    : 0;
  const number = code.includes('%') ? value * 100 : value;
  const text = number.toFixed(decimals) + (code.includes('%') ? '%' : '');
  return GLYPH_WIDTH * fontPx * text.length;
};

// Гасит подписи долей, которые уже своего сегмента — правило
// fitsInsideSegment из веб-версии.
const hideTightLabels = (doc, seriesNodes, data, box) => {
  const bars = doc.getElementsByTagNameNS(NS.c, 'barChart')[0];
  const horizontal = bars && child(bars, NS.c, 'barDir')?.getAttribute('val') === 'bar';
  const stacked = bars && child(bars, NS.c, 'grouping')?.getAttribute('val') === 'stacked';
  const seriesData = data.series || [];
  if (!horizontal || !stacked || !box || !seriesData.length) return;

  const plot = manualLayoutOf(doc.getElementsByTagNameNS(NS.c, 'plotArea')[0]);
  const plotWidth = box[2] * (plot ? manualValue(plot, 'w') : 1);
  const totals = (seriesData[0].values || []).map((_, index) =>
    seriesData.reduce((sum, series) => sum + (Number(series.values?.[index]) || 0), 0));

  seriesNodes.forEach((ser, seriesIndex) => {
    const labels = child(ser, NS.c, 'dLbls');
    if (!labels || !labelsEnabled(labels)) return;
    const font = labels.getElementsByTagNameNS(NS.a, 'defRPr')[0];
    const size = font?.getAttribute('sz');
    const fontPx = size ? Number(size) / PX_PER_FONT_UNIT : 8;
    const formatCode = child(labels, NS.c, 'numFmt')?.getAttribute('formatCode') || '';
    const format = makeFormatter(formatCode);

    (seriesData[seriesIndex].values || []).forEach((value, index) => {
      if (value === null || value === undefined || !totals[index]) return;
      const segment = (plotWidth * value) / totals[index];
      const minWidth = Number.isFinite(data.nativeSegmentLabelPadding)
        ? labelWidth(value, formatCode, fontPx) + data.nativeSegmentLabelPadding
        : 0.8 * labelWidth(value, formatCode, fontPx);
      const fits = Number.isFinite(data.segmentLabelPadding)
        ? fitsInsideSegment(segment, format(value), fontPx, data.segmentLabelPadding, font?.getAttribute('b') === '1')
        : segment >= minWidth;
      if (!fits) upsertLabelDelete(labels, index);
    });
  });
};

// Внешний уровень подписей оси с номерами групп («1»…«5» у пар «Ресурсы /
// Использование» сельского хозяйства): на дашборде номера закрыты плашками
// с названиями культур, а в половинном блоке слайда плашки стоят левее, и
// номера вылезали между ними и подписями. На слайде номера стираются —
// уровень остаётся (раскладка оси та же), веб их и не рисует.
const blankNumberLevels = (doc, preserveGroups = false) => {
  Array.from(doc.getElementsByTagNameNS(NS.c, 'multiLvlStrCache')).forEach((cache) => {
    const levels = Array.from(cache.getElementsByTagNameNS(NS.c, 'lvl'));
    levels.slice(1).forEach((level) => {
      const values = Array.from(level.getElementsByTagNameNS(NS.c, 'v'));
      if (values.length && values.every((node) => /^\d+$/.test(node.textContent.trim()))) {
        values.forEach((node) => { node.textContent = preserveGroups ? '\u00a0' : ''; });
      }
    });
  });
};

// Кегль подписей категорий из данных (px макета): у Экваториальной Гвинеи
// подписи столбцов воды на слайде — 4 pt. Правило то же в вебе (content.js).
const setCategoryFont = (doc, sizePx) => {
  const axis = doc.getElementsByTagNameNS(NS.c, 'catAx')[0];
  if (!axis) return;
  const units = String(Math.round(sizePx * PX_PER_FONT_UNIT));
  Array.from(axis.getElementsByTagNameNS(NS.a, 'defRPr'))
    .forEach((node) => node.setAttribute('sz', units));
};

// Кегль легенды из данных (px макета): у половинного сельского хозяйства
// на слайде — 5 pt. Правило то же в вебе (slideContent.js, slideChart).
const setLegendFont = (doc, sizePx) => {
  const legend = doc.getElementsByTagNameNS(NS.c, 'legend')[0];
  if (!legend) return;
  const units = String(Math.round(sizePx * PX_PER_FONT_UNIT));
  Array.from(legend.getElementsByTagNameNS(NS.a, 'defRPr'))
    .forEach((node) => node.setAttribute('sz', units));
};

// Подписи оси категорий — горизонтально (rot="0"): при «авто» (-60000000)
// PowerPoint клал длинную подпись («Буркина-Фасо») наискось и сжимал
// область графика; перенос строки задают данные (slideContent.js).
const keepCategoriesHorizontal = (doc) => {
  Array.from(doc.getElementsByTagNameNS(NS.c, 'catAx')).forEach((axis) => {
    Array.from(axis.getElementsByTagNameNS(NS.a, 'bodyPr'))
      .forEach((body) => body.setAttribute('rot', '0'));
  });
};

// Подписи значений над вершинами столбцов — без ручных сдвигов шаблона:
// сдвиги отдельных подписей (layout у c:dLbl) подогнаны под образец, и у
// страны проценты над столбцами воды вставали неровно. Удалённые подписи
// (delete) остаются.
const labelsAtBarEnds = (doc) => {
  Array.from(doc.getElementsByTagNameNS(NS.c, 'dLbl')).forEach((label) => {
    children(label, NS.c, 'layout').forEach((layout) => label.removeChild(layout));
    children(label, NS.c, 'dLblPos').forEach((pos) => pos.setAttribute('val', 'outEnd'));
  });
  Array.from(doc.getElementsByTagNameNS(NS.c, 'dLbls')).forEach((labels) => {
    children(labels, NS.c, 'dLblPos').forEach((pos) => pos.setAttribute('val', 'outEnd'));
  });
};

// Рамка легенды из данных (доли рамки диаграммы): у половинного сельского
// хозяйства легенда шире шаблонной, чтобы пункты шли в одну строку.
const setNativeLegendPosition = (doc, position) => {
  if (!['t', 'b', 'l', 'r', 'tr'].includes(position)) return;
  const legend = doc.getElementsByTagNameNS(NS.c, 'legend')[0];
  if (!legend) return;
  let node = child(legend, NS.c, 'legendPos');
  if (!node) {
    node = doc.createElementNS(NS.c, 'c:legendPos');
    legend.insertBefore(node, legend.firstChild);
  }
  node.setAttribute('val', position);
};

const setLegendLayout = (doc, box) => {
  const legend = doc.getElementsByTagNameNS(NS.c, 'legend')[0];
  if (!legend || !box) return;
  let layout = child(legend, NS.c, 'layout');
  if (!layout) {
    // по схеме layout идёт после legendPos и legendEntry, перед overlay
    layout = doc.createElementNS(NS.c, 'c:layout');
    const next = ['overlay', 'spPr', 'txPr', 'extLst'].map((name) => child(legend, NS.c, name)).find(Boolean);
    legend.insertBefore(layout, next || null);
  }
  while (layout.firstChild) layout.removeChild(layout.firstChild);
  const manual = doc.createElementNS(NS.c, 'c:manualLayout');
  layout.appendChild(manual);
  const append = (name, value) => {
    const node = doc.createElementNS(NS.c, `c:${name}`);
    node.setAttribute('val', value);
    manual.appendChild(node);
  };
  append('xMode', 'edge');
  append('yMode', 'edge');
  ['x', 'y', 'w', 'h'].forEach((name) => append(name, Number(box[name]).toFixed(6)));
};

// Полоса генерации на слайде («Электроэнергетика»): доли 3% и меньше без
// подписи — правило веба (slideChart → labelMaxHidden, hiddenShareLabel).
const hideSmallShareLabels = (doc, seriesNodes, data, maxPercent) => {
  const seriesData = data.series || [];
  const totals = (seriesData[0]?.values || []).map((_, index) =>
    seriesData.reduce((sum, series) => sum + (Number(series.values?.[index]) || 0), 0));
  seriesNodes.forEach((ser, seriesIndex) => {
    const labels = child(ser, NS.c, 'dLbls');
    if (!labels || !labelsEnabled(labels)) return;
    (seriesData[seriesIndex]?.values || []).forEach((value, index) => {
      if (value === null || value === undefined || !totals[index]) return;
      if (hiddenShareLabel(Number(value) / totals[index], maxPercent)) {
        upsertLabelDelete(labels, index);
      }
    });
  });
};

// Доля сектора, начиная с которой у бублика подписывается значение —
// правило то же, что в веб-версии: подписи мелких соседних секторов
// неизбежно наезжают друг на друга.
const PIE_LABEL_MIN_SHARE = 0.03;

const hideSmallPieLabels = (doc, data) => {
  if (!doc.getElementsByTagNameNS(NS.c, 'doughnutChart').length
    && !doc.getElementsByTagNameNS(NS.c, 'pieChart').length) return;
  const seriesNodes = Array.from(doc.getElementsByTagNameNS(NS.c, 'ser'));
  seriesNodes.forEach((ser, seriesIndex) => {
    const labels = child(ser, NS.c, 'dLbls');
    if (!labels || !labelsEnabled(labels)) return;
    const values = data.series?.[seriesIndex]?.values || [];
    const total = data.pieLabelPosition === 'ctr'
      ? values.reduce((sum, value) => sum + (Number.isFinite(value) && value > 0 ? value : 0), 0) : 1;
    values.forEach((value, index) => {
      if (value === null || value === undefined || !total) return;
      if (Number(value) / total <= PIE_LABEL_MIN_SHARE + 1e-9) upsertLabelDelete(labels, index);
    });
  });
};

// Подписи круговой встают за краем кольца по углу своего сектора: шаблонные
// сдвиги посчитаны под доли Мадагаскара и у другой страны уводят процент
// в чужой сектор.
// У диаграмм запаркованных блоков доли шаблонные, а подписи автор
// расставил руками (keepLabelOffsets) — там сдвиги не трогаем.
// Позиции – общей раскладкой веба (sheetChart.js, layoutPieLabels): подпись
// не ложится на кольцо, соседей, легенду и тексты листа рядом (avoid).
// PowerPoint хранит сдвиг подписи от середины кольца на её биссектрисе.
const setPieLabelOffsets = (doc, data, box, plot, id, avoid = []) => {
  if (data.pieLabelPosition === 'ctr'
    && (doc.getElementsByTagNameNS(NS.c, 'doughnutChart').length
      || doc.getElementsByTagNameNS(NS.c, 'pieChart').length)) {
    Array.from(doc.getElementsByTagNameNS(NS.c, 'dLbls')).forEach((labels) => {
      children(labels, NS.c, 'dLbl').forEach((label) => {
        ['layout', 'dLblPos'].forEach((name) => children(label, NS.c, name).forEach((node) => label.removeChild(node)));
      });
      children(labels, NS.c, 'dLblPos').forEach((position) => labels.removeChild(position));
    });
    Array.from(doc.getElementsByTagNameNS(NS.c, 'ser')).forEach((series, seriesIndex) => {
      const labels = child(series, NS.c, 'dLbls');
      if (!labels || !labelsEnabled(labels)) return;
      Object.entries(data.series?.[seriesIndex]?.labels?.points || {}).forEach(([index, point]) => {
        const color = point?.font?.color;
        if (point?.delete || !/^#[0-9a-f]{6}$/i.test(color || '')) return;
        upsertLabelFormat(labels, Number(index), point.numFmt || child(labels, NS.c, 'numFmt')?.getAttribute('formatCode') || 'General');
        const label = children(labels, NS.c, 'dLbl').find((node) => child(node, NS.c, 'idx')?.getAttribute('val') === String(index));
        const properties = label?.getElementsByTagNameNS(NS.a, 'defRPr')[0];
        if (!properties) return;
        children(properties, NS.a, 'solidFill').forEach((node) => properties.removeChild(node));
        const fill = doc.createElementNS(NS.a, 'a:solidFill');
        const rgb = doc.createElementNS(NS.a, 'a:srgbClr');
        rgb.setAttribute('val', color.slice(1).toUpperCase());
        fill.appendChild(rgb);
        properties.insertBefore(fill, properties.firstChild);
      });
    });
    return;
  }
  if (data.keepLabelOffsets || !box) return;
  if (!doc.getElementsByTagNameNS(NS.c, 'doughnutChart').length
    && !doc.getElementsByTagNameNS(NS.c, 'pieChart').length) return;
  const holeNode = doc.getElementsByTagNameNS(NS.c, 'holeSize')[0];
  const hole = Number(holeNode?.getAttribute('val') || 50);
  const chart = (id && applyContent(layoutElement(id), { charts: { [id]: data } })?.chart) || data;
  const [, , width, height] = box;
  // The compact registered tourism frame belongs to template_3.
  const compactTourism = layoutOverride?.template
    && /(?:^|-)inbound_arrivals_chart$/.test(id || '')
    && width < 240 && height < 140;
  const legend = compactTourism && chart.legend?.box;
  const labelAvoid = legend ? [...avoid, {
    left: legend.x * width - 2,
    right: (legend.x + legend.w) * width + 2,
    top: legend.y * height - 2,
    bottom: (legend.y + legend.h) * height + 2,
  }] : avoid;
  const cx = plot ? (plot.x + plot.w / 2) * width : width / 2;
  const cy = plot ? (plot.y + plot.h / 2) * height : height / 2;
  const outer = plot ? Math.min(plot.w * width, plot.h * height) / 2 : Math.min(width, height) / 2 - 16;
  const middle = (outer + (outer * hole) / 100) / 2;
  Array.from(doc.getElementsByTagNameNS(NS.c, 'ser')).forEach((ser, seriesIndex) => {
    const labels = child(ser, NS.c, 'dLbls');
    if (!labels || !labelsEnabled(labels)) return;
    const own = { ...chart, series: [chart.series?.[seriesIndex] || chart.series?.[0]] };
    const slices = toSlices(own);
    const total = slices.reduce((sum, slice) => sum + (slice.value || 0), 0);
    const spec = own.series[0]?.labels || chart.labels;
    const lines = slices.map((slice, index) => {
      const share = total ? slice.value / total : 0;
      if (share <= PIE_LABEL_MIN_SHARE + 1e-9) return null;
      return labelText({
        labels: { ...spec, numFmt: spec?.numFmt || own.series[0]?.format || chart.axis?.valFormat },
        category: slice.name,
        value: slice.value,
        percent: share,
        index,
      }) || null;
    });
    const positions = layoutPieLabels({
      values: slices.map((slice) => slice.value),
      lines,
      // Virtual measurement padding only; authored chart font is preserved.
      font: compactTourism
        ? { ...(spec?.font || {}), sz: (spec?.font?.sz || 9.33) + 2 }
        : spec?.font || {},
      width,
      height,
      cx,
      cy,
      outer,
      avoid: labelAvoid,
    });
    let passed = 0;
    const offsets = slices.map((slice, index) => {
      const share = total ? (slice.value || 0) / total : 0;
      const angle = (passed + share / 2) * 2 * Math.PI;
      passed += share;
      const position = positions[index];
      if (!position) return null;
      return {
        x: (position.x - (cx + Math.sin(angle) * middle)) / width,
        y: (position.y - (cy - Math.cos(angle) * middle)) / height,
      };
    });
    children(labels, NS.c, 'dLbl').forEach((label) => {
      const index = Number(child(label, NS.c, 'idx')?.getAttribute('val'));
      const offset = offsets[index];
      const manual = manualLayoutOf(label);
      if (!offset || !manual) return;
      child(manual, NS.c, 'x')?.setAttribute('val', offset.x.toFixed(6));
      child(manual, NS.c, 'y')?.setAttribute('val', offset.y.toFixed(6));
    });
  });
};

// Прячет подписи оси значений, когда полоса под областью построения тоньше
// строки: у запаркованных блоков ресурсов под осью 5 px, и PowerPoint писал
// подписи поверх подписи под графиком. Правило то же в SheetChart.jsx
// (valueTickRoom) и в fill_template.py.
const hideThinValueLabels = (doc, box, id) => {
  if (!box || !id || id === RESOURCE_CHART_ID) return;
  const bars = doc.getElementsByTagNameNS(NS.c, 'barChart')[0];
  if (!bars || child(bars, NS.c, 'barDir')?.getAttribute('val') !== 'bar') return;
  const plot = chartPlot(id);
  if (!plot) return;
  const bottom = box[3] * (1 - (plot.y || 0) - (plot.h ?? 1));
  if (bottom >= (chartAxis(id)?.valFont?.sz || 9.33) * 1.2) return;
  Array.from(doc.getElementsByTagNameNS(NS.c, 'valAx')).forEach((axis) => {
    const position = child(axis, NS.c, 'tickLblPos');
    if (position) position.setAttribute('val', 'none');
  });
};

// Шаг подписей категорий линейного графика — копия lineCategoryStep из
// SheetChart.jsx: девять лет в рамке 185 px (добыча Лесото, Эсватини, Южного
// Судана) веб показывает через один, а PowerPoint прореживает их по-своему,
// поэтому шаг пишется в файл явно. Правило то же в fill_template.py.
const valueTickLabels = (doc) => {
  const axis = doc.getElementsByTagNameNS(NS.c, 'valAx')[0];
  if (!axis) return [];
  const scaling = child(axis, NS.c, 'scaling');
  const minimum = numericAttribute(scaling, 'min');
  const maximum = numericAttribute(scaling, 'max');
  const step = numericAttribute(axis, 'majorUnit');
  if (minimum === null || maximum === null || !step) return [];
  const format = makeFormatter(child(axis, NS.c, 'numFmt')?.getAttribute('formatCode') || '');
  const labels = [];
  for (let value = minimum; value <= maximum + step / 1000 && labels.length < 100; value += step) {
    labels.push(String(format(value)));
  }
  return labels;
};

const lineCategoryStep = (doc, data, box, id) => {
  const categories = data.categories || [];
  if (!box || !id || categories.length < 2) return 1;
  if (!doc.getElementsByTagNameNS(NS.c, 'lineChart')[0]) return 1;
  // повёрнутые на 90° подписи (годы ВВП на слайде) помещаются все — как
  // в шаблоне; прореживание считано под горизонтальные
  const catBody = doc.getElementsByTagNameNS(NS.c, 'catAx')[0]
    ?.getElementsByTagNameNS(NS.a, 'bodyPr')[0];
  if (['-5400000', '5400000'].includes(catBody?.getAttribute('rot'))) return 1;
  const width = box[2];
  const plot = chartPlot(id);
  const axis = chartAxis(id) || {};
  const axisWidth = plot
    ? Math.round((plot.x || 0) * width)
    : Math.max(26, Math.round(Math.max(0, ...valueTickLabels(doc).map((text) => text.length))
      * (axis.valFont?.sz || 9.33) * 0.58) + 8);
  const catSize = axis.catFont?.sz || 9.33;
  const room = Math.max(...categories.map((name) => String(name ?? '').length), 1) * catSize * 0.6 + 6;
  const fits = Math.max(Math.floor((width - axisWidth) / room), 1);
  return Math.max(1, Math.ceil(categories.length / fits));
};

const setCategoryLabelSkip = (doc, step, keepEveryLabel = false) => {
  Array.from(doc.getElementsByTagNameNS(NS.c, 'catAx')).forEach((axis) => {
    const node = child(axis, NS.c, 'tickLblSkip');
    if (step <= 1 && !keepEveryLabel) {
      if (node) axis.removeChild(node);
      return;
    }
    if (node) { node.setAttribute('val', String(step)); return; }
    const fresh = doc.createElementNS(NS.c, 'c:tickLblSkip');
    fresh.setAttribute('val', String(step));
    // порядок детей оси задан схемой: tickLblSkip идёт после lblOffset
    // и перед tickMarkSkip/noMultiLvlLbl
    const anchor = child(axis, NS.c, 'tickMarkSkip')
      || child(axis, NS.c, 'noMultiLvlLbl')
      || child(axis, NS.c, 'extLst');
    if (anchor) axis.insertBefore(fresh, anchor);
    else axis.appendChild(fresh);
  });
};

// Содержимое ячейки таблицы карточки проекта: в заглушках автора за
// текстом идёт пустой абзац — он раздувал строку в PowerPoint, и таблицы
// наезжали друг на друга. Веб заменяет содержимое одним абзацем, выгрузка
// делает так же. Правило то же в fill_template.py (_set_cell).
const setTableCell = (cell, value, scale) => {
  const body = children(cell, NS.a, 'txBody')[0];
  if (body) {
    children(body, NS.a, 'p').slice(1).forEach((extra) => body.removeChild(extra));
  }
  const runs = Array.from(cell.getElementsByTagNameNS(NS.a, 't'));
  if (body && !runs.length && String(value).trim()) {
    setParagraphs(body, [[String(value)]]);
  } else {
    runs.forEach((text, index) => {
      text.textContent = index === 0 ? value : '';
    });
  }
  if (body && scale) {
    for (const tag of ['rPr', 'defRPr', 'endParaRPr']) {
      Array.from(body.getElementsByTagNameNS(NS.a, tag)).forEach((pr) => {
        const size = pr.getAttribute('sz');
        if (size) pr.setAttribute('sz', String(Math.round(Number(size) * scale)));
      });
    }
  }
};

const manualLayoutOf = (node) => {
  const layout = node && child(node, NS.c, 'layout');
  return layout ? child(layout, NS.c, 'manualLayout') : null;
};

const manualValue = (manual, name) =>
  Number(child(manual, NS.c, name)?.getAttribute('val') || 0);

// Возвращает в легенду записи, скрытые в шаблоне: скрытие привязано к
// позиции ряда (так убраны партнёры с нулевыми долями), а у страны на этих
// местах стоят свои данные — иначе полоса есть, а записи в легенде нет.
const showLegendEntries = (doc, count, data) => {
  const legend = doc.getElementsByTagNameNS(NS.c, 'legend')[0];
  if (!legend) return;
  const names = (data?.series || []).map((series) => series.name);
  // PowerPoint нумерует записи легенды в порядке показа, а у накопительных
  // столбцов он обратный порядку рядов: idx 0 — это последний ряд.
  const barDir = doc.getElementsByTagNameNS(NS.c, 'barDir')[0]?.getAttribute('val');
  const grouping = doc.getElementsByTagNameNS(NS.c, 'grouping')[0]?.getAttribute('val');
  const shown = barDir === 'col' && (grouping === 'stacked' || grouping === 'percentStacked')
    ? [...names].reverse()
    : names;
  children(legend, NS.c, 'legendEntry').forEach((entry) => {
    const index = child(entry, NS.c, 'idx');
    const deleted = child(entry, NS.c, 'delete');
    if (!index || !deleted) return;
    const position = Number(index.getAttribute('val'));
    // ряд без имени остаётся скрытым: у графика калорийности столбец
    // Африки — служебный ряд, его запись была бы пустым квадратом
    if (position < shown.length && !String(shown[position] || '').trim()) return;
    if (position < count) legend.removeChild(entry);
  });
};

// Кегль легенды с ручной раскладкой подгоняется под имена рядов: в шаблоне
// названия источников короткие, а из данных приходят длинные русские.
const fitLegend = (doc, data, box) => {
  const legend = doc.getElementsByTagNameNS(NS.c, 'legend')[0];
  const manual = manualLayoutOf(legend);
  // у круговых в легенде стоят категории, а не ряды
  const isPie = doc.getElementsByTagNameNS(NS.c, 'doughnutChart').length
    || doc.getElementsByTagNameNS(NS.c, 'pieChart').length;
  // Ряды без имени в легенде не показываются (служебный столбец Африки
  // у калорийности) — они не отключают подгонку и не занимают место.
  // Правило то же в вебе (legendPayload) и fill_template.py.
  const names = (isPie
    ? (data.categories || [])
    : (data.series || []).map((series) => series.name)
  ).filter((name) => String(name || '').trim());
  if (!manual || !box || !names.length) return;
  // На слайде легенду раскладывает сам PowerPoint, как в его шаблоне: кегль
  // не подгоняется (оценка по числу знаков ужимала её до трёх колонок).
  // Кроме круговой: по три пункта в колонке, и если колонки не влезают в
  // рамку, кегль меньше — иначе PowerPoint выкидывает пункты (slidePieLegend,
  // то же в вебе).
  if (layoutOverride) {
    const pieNodes = isPie ? Array.from(legend.getElementsByTagNameNS(NS.a, 'defRPr')) : [];
    const pieSize = Number(pieNodes[0]?.getAttribute('sz') || 500) / PX_PER_FONT_UNIT;
    if (isPie && slidePieNeedsGrid(names.length, manualValue(manual, 'h') * box[3], pieSize)) {
      const nodes = pieNodes;
      const sizePx = pieSize;
      const plan = slidePieLegend(names, manualValue(manual, 'w') * box[2], sizePx);
      if (plan.fontSize < sizePx - 0.01) {
        nodes.forEach((node) => node.setAttribute('sz', String(Math.round(plan.fontSize * PX_PER_FONT_UNIT))));
      }
      // рамка — под ровно столько колонок, сколько в вебе (slidePieGridBox)
      const grid = slidePieGridBox(names, manualValue(manual, 'w') * box[2], plan.fontSize, plan.columns);
      const widthNode = child(manual, NS.c, 'w');
      if (widthNode) widthNode.setAttribute('val', (grid.width / box[2]).toFixed(6));
    }
    return;
  }

  const fontNodes = Array.from(legend.getElementsByTagNameNS(NS.a, 'defRPr'));
  const fontPx = Number(fontNodes[0]?.getAttribute('sz') || 700) / PX_PER_FONT_UNIT;

  // Бокс легенды расширяется вправо под самое длинное имя: иначе PowerPoint
  // переносит его на вторую строку и режет пункты, не влезшие по высоте.
  // Только у круговых: у полосовых легенда стоит над графиком, и веб рисует
  // её строго по шаблонной рамке.
  let width = manualValue(manual, 'w');
  if (isPie) {
    width = fitLegendBox(
      names, { x: manualValue(manual, 'x'), w: width }, fontPx, box[2]
    ).w;
    const widthNode = child(manual, NS.c, 'w');
    if (widthNode) widthNode.setAttribute('val', width.toFixed(6));
  }

  const legendBox = { w: width * box[2], h: manualValue(manual, 'h') * box[3] };
  fontNodes.forEach((node) => {
    const size = Number(node.getAttribute('sz') || 700) / PX_PER_FONT_UNIT;
    // в выгрузке измерить пункты нечем, поэтому ширина оценивается по числу
    // знаков — та же оценка, что и в подписях внутри сегментов
    const widths = names.map(
      (name) => (LEGEND_MARKER + GLYPH_WIDTH * String(name).length) * size
    );
    const size2 = legendLayout(
      widths, legendBox, size, Boolean(isPie), isPie ? null : names
    ).fontSize;
    node.setAttribute('sz', String(Math.max(Math.round(size2 * PX_PER_FONT_UNIT), 100)));
  });
};

const syncChartLayout = (doc) => {
  // Ручное положение легенды сохраняем: веб теперь использует тот же
  // manualLayout из шаблона, поэтому экспорт должен оставаться идентичным.

  // Recharts строит линии с connectNulls, поэтому и в PowerPoint разрывы
  // должны соединяться, если внутри ряда отсутствует промежуточное значение.
  if (doc.getElementsByTagNameNS(NS.c, 'lineChart').length) {
    const chart = doc.getElementsByTagNameNS(NS.c, 'chart')[0];
    if (!chart) return;
    let blanks = child(chart, NS.c, 'dispBlanksAs');
    if (!blanks) {
      blanks = doc.createElementNS(NS.c, 'c:dispBlanksAs');
      const showLabels = child(chart, NS.c, 'showDLblsOverMax');
      chart.insertBefore(blanks, showLabels);
    }
    blanks.setAttribute('val', 'span');
  }
};

const fillCxLevel = (level, values, { compressRepeats = false } = {}) => {
  level.setAttribute('ptCount', String(values.length));
  children(level, NS.cx, 'pt').forEach((point) => level.removeChild(point));
  const trailingNode = Array.from(level.childNodes).find(
    (node) => node.nodeType === 1
      && node.namespaceURI === NS.cx
      && node.localName === 'extLst'
  ) || null;

  let previous = null;
  values.forEach((value, index) => {
    const missing = value === null || value === undefined || value === '';
    const repeated = compressRepeats && value === previous;
    if (!missing && !repeated) {
      const point = level.ownerDocument.createElementNS(NS.cx, 'cx:pt');
      point.setAttribute('idx', String(index));
      point.textContent = String(value);
      level.insertBefore(point, trailingNode);
    }
    previous = missing ? null : value;
  });
};

const setCxFormula = (dimension, formula) => {
  const node = dimension && child(dimension, NS.cx, 'f');
  if (node) { node.textContent = formula; node.setAttribute('dir', 'col'); }
};

const upsertCxLabels = (series) => {
  let labels = child(series, NS.cx, 'dataLabels');
  if (!labels) {
    labels = series.ownerDocument.createElementNS(NS.cx, 'cx:dataLabels');
    const before = Array.from(series.childNodes).find(
      (node) => node.nodeType === 1
        && node.namespaceURI === NS.cx
        && ['dataId', 'layoutPr', 'axisId', 'extLst'].includes(node.localName)
    ) || null;
    series.insertBefore(labels, before);
  }
  // Настройки подписей правим точечно, а не пересобираем блок целиком:
  // в шаблоне рядом лежат оформление текста (txPr), разделитель и
  // cx:dataLabelHidden — именно они прячут названия групп у диаграммы долга.
  // Полная очистка их удаляла, и подписи групп проступали поверх ячеек.
  if (!labels.getAttribute('pos')) labels.setAttribute('pos', 'bestFit');

  let numberFormat = child(labels, NS.cx, 'numFmt');
  if (!numberFormat) {
    numberFormat = series.ownerDocument.createElementNS(NS.cx, 'cx:numFmt');
    labels.insertBefore(numberFormat, labels.firstChild);
  }
  numberFormat.setAttribute('formatCode', '0%');
  numberFormat.setAttribute('sourceLinked', '0');

  let visibility = child(labels, NS.cx, 'visibility');
  if (!visibility) {
    visibility = series.ownerDocument.createElementNS(NS.cx, 'cx:visibility');
    const separator = child(labels, NS.cx, 'separator');
    labels.insertBefore(visibility, separator);
  }
  visibility.setAttribute('seriesName', '0');
  visibility.setAttribute('categoryName', '1');
  visibility.setAttribute('value', '1');
};

const setTreemapColors = (series, nodes, preserveOutline = false) => {
  const points = children(series, NS.cx, 'dataPt');
  const outline = preserveOutline ? child(child(points[0], NS.cx, 'spPr'), NS.a, 'ln') : null;
  points.forEach((point) => series.removeChild(point));
  const before = Array.from(series.childNodes).find(
    (node) => node.nodeType === 1
      && node.namespaceURI === NS.cx
      && ['dataLabels', 'dataId', 'layoutPr', 'axisId', 'extLst'].includes(node.localName)
  ) || null;

  const addPoint = (index, rawColor) => {
    const color = String(rawColor || '').replace('#', '').toUpperCase();
    if (!/^[0-9A-F]{6}$/.test(color)) return;

    const point = series.ownerDocument.createElementNS(NS.cx, 'cx:dataPt');
    point.setAttribute('idx', String(index));
    const shape = series.ownerDocument.createElementNS(NS.cx, 'cx:spPr');
    const fill = series.ownerDocument.createElementNS(NS.a, 'a:solidFill');
    const rgb = series.ownerDocument.createElementNS(NS.a, 'a:srgbClr');
    rgb.setAttribute('val', color);
    fill.appendChild(rgb);
    shape.appendChild(fill);
    if (outline) shape.appendChild(outline.cloneNode(true));
    point.appendChild(shape);
    series.insertBefore(point, before);
  };

  // PowerPoint нумерует точки treemap обходом дерева: именованная ветка
  // занимает свой индекс перед листьями, лист без родителя — один индекс
  // (проверено рендером: dataPt по номерам листьев красил «Облигации»
  // цветом соседней ветки). Ветка получает цвет своего первого листа,
  // иначе листья без точки унаследовали бы чужой цвет.
  let cxIndex = 0;
  let previousParent = null;
  nodes.forEach((node) => {
    const parent = node.path.length > 1
      ? node.path.slice(0, -1).join(' / ') : null;
    if (parent !== null && parent !== previousParent) {
      addPoint(cxIndex, node.color);
      cxIndex += 1;
    }
    previousParent = parent;
    addPoint(cxIndex, node.color);
    cxIndex += 1;
  });
};

// Кегль подписей нативного treemap: «в меру маленький» — считается от
// медианной плитки страны, чтобы подписи помещались и в мелкую мозаику.
// Слово, которое всё равно не влезло, PowerPoint сам обрезает троеточием
// (vertOverflow="ellipsis" в txPr подписей). Правило то же в fill_template.py.
const TREEMAP_LABEL_MIN_FONT = 6.5;
const TREEMAP_LABEL_MAX_FONT = 8;
const treemapLabelFont = (nodes, box) => {
  const values = (nodes || [])
    .map((node) => Number(node.value))
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  if (!values.length || !box) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  const median = values[Math.floor(values.length / 2)];
  const side = Math.sqrt((median / total) * box[2] * box[3]);
  return Math.max(
    TREEMAP_LABEL_MIN_FONT,
    Math.min(TREEMAP_LABEL_MAX_FONT, 0.14 * side)
  );
};

const setCxLabelFont = (series, size) => {
  if (!size) return;
  const doc = series.ownerDocument;
  const labels = child(series, NS.cx, 'dataLabels');
  if (!labels) return;
  let txPr = child(labels, NS.cx, 'txPr');
  if (!txPr) {
    // блок оформления по образцу диаграммы долга: перенос по словам
    // и троеточие, когда слово не помещается в плитку
    txPr = doc.createElementNS(NS.cx, 'cx:txPr');
    const bodyPr = doc.createElementNS(NS.a, 'a:bodyPr');
    bodyPr.setAttribute('vertOverflow', 'ellipsis');
    bodyPr.setAttribute('horzOverflow', 'overflow');
    bodyPr.setAttribute('wrap', 'square');
    bodyPr.setAttribute('anchor', 'ctr');
    bodyPr.setAttribute('anchorCtr', '1');
    txPr.appendChild(bodyPr);
    txPr.appendChild(doc.createElementNS(NS.a, 'a:lstStyle'));
    const paragraph = doc.createElementNS(NS.a, 'a:p');
    const paragraphProperties = doc.createElementNS(NS.a, 'a:pPr');
    paragraphProperties.setAttribute('algn', 'ctr');
    paragraphProperties.appendChild(doc.createElementNS(NS.a, 'a:defRPr'));
    paragraph.appendChild(paragraphProperties);
    // кегль автоподписей PowerPoint берёт из endParaRPr, а не из defRPr —
    // проверено рендером: defRPr он игнорирует
    const endRun = doc.createElementNS(NS.a, 'a:endParaRPr');
    endRun.setAttribute('lang', 'ru-RU');
    paragraph.appendChild(endRun);
    txPr.appendChild(paragraph);
    const numberFormat = child(labels, NS.cx, 'numFmt');
    labels.insertBefore(
      txPr,
      numberFormat ? numberFormat.nextSibling : labels.firstChild
    );
  }
  const hundredths = String(Math.round(size * 100));
  ['defRPr', 'endParaRPr', 'rPr'].forEach((tag) => {
    Array.from(txPr.getElementsByTagNameNS(NS.a, tag))
      .forEach((node) => node.setAttribute('sz', hundredths));
  });
};

const hideTreemapBranchLabels = (series, nodes, keepWrapping = false) => {
  const labels = child(series, NS.cx, 'dataLabels');
  if (!labels) return;
  const body = child(labels, NS.cx, 'txPr')?.getElementsByTagNameNS(NS.a, 'bodyPr')[0];
  if (body && !keepWrapping) body.setAttribute('wrap', 'none');
  [...children(labels, NS.cx, 'dataLabel'), ...children(labels, NS.cx, 'dataLabelHidden')]
    .forEach((node) => labels.removeChild(node));
  // номера точек — обходом дерева, как в setTreemapColors: ветка занимает
  // свой номер перед листьями
  let index = 0;
  let previousParent = null;
  nodes.forEach((node) => {
    const parent = node.path.length > 1 ? node.path.slice(0, -1).join(' / ') : null;
    if (parent !== null && parent !== previousParent) {
      const hidden = series.ownerDocument.createElementNS(NS.cx, 'cx:dataLabelHidden');
      hidden.setAttribute('idx', String(index));
      labels.appendChild(hidden);
      index += 1;
    }
    previousParent = parent;
    index += 1;
  });
};

const economyTreemapDecimals = (data) => data.editableEconomy || (data.authoredEconomy && data.econSharePrecision === 1);

const setTreemap = (doc, data, box) => {
  const nodes = (data.nodes || [])
    .map((node) => ({
      ...node,
      path: (node.path || []).filter(Boolean),
      value: Number(node.value),
    }))
    .filter((node) => node.path.length && Number.isFinite(node.value) && node.value >= 0);
  const chartData = doc.getElementsByTagNameNS(NS.cx, 'chartData')[0];
  const dataNode = chartData && child(chartData, NS.cx, 'data');
  const stringDimension = dataNode && child(dataNode, NS.cx, 'strDim');
  const numberDimension = dataNode && child(dataNode, NS.cx, 'numDim');
  const numberLevel = numberDimension && child(numberDimension, NS.cx, 'lvl');
  const series = doc.getElementsByTagNameNS(NS.cx, 'series')[0];
  if (!stringDimension || !numberDimension || !numberLevel || !series) {
    throw new Error('в шаблоне treemap отсутствуют chartEx data/series');
  }

  let levels = children(stringDimension, NS.cx, 'lvl');
  while (levels.length < 2) {
    stringDimension.appendChild(doc.createElementNS(NS.cx, 'cx:lvl'));
    levels = children(stringDimension, NS.cx, 'lvl');
  }
  levels.slice(2).forEach((level) => stringDimension.removeChild(level));

  // На слайде слово подписи не рвётся посередине: PowerPoint переносил
  // «Международны / е организации» в узкой ячейке. Каждое слово — своей
  // строкой, перенос по ширине выключен (hideTreemapBranchLabels); так же
  // рисует веб (slideChart → cellLabels), так же и в образце шаблона.
  const leaves = nodes.map((node) => {
    const name = node.path[node.path.length - 1];
    return layoutOverride && !data.editableEconomy && !data.authoredEconomy
      ? String(name).trim().split(/\s+/).join('\n') : name;
  });
  const parents = nodes.map((node) => (
    node.path.length > 1 ? node.path.slice(0, -1).join(' / ') : null
  ));
  fillCxLevel(levels[0], leaves);
  fillCxLevel(levels[1], parents, { compressRepeats: true });
  fillCxLevel(numberLevel, nodes.map((node) => node.value));
  numberLevel.setAttribute('formatCode', '0%');

  const lastRow = Math.max(nodes.length + 1, 2);
  setCxFormula(stringDimension, `'data'!$A$2:$B$${lastRow}`);
  setCxFormula(numberDimension, `'data'!$C$2:$C$${lastRow}`);

  // у диаграммы долга блока cx:tx нет — заголовок ряда там не задан
  const txNode = child(series, NS.cx, 'tx');
  const txData = txNode && child(txNode, NS.cx, 'txData');
  setCxFormula(txData, `'data'!$C$1`);
  const txValue = txData && child(txData, NS.cx, 'v');
  if (txValue) txValue.textContent = 'Доля ВВП';

  setTreemapColors(series, nodes, data.authoredEconomy);
  upsertCxLabels(series);
  // На слайде кегль и раскладка подписей — из его шаблона (5 pt, название
  // и доля в две строки); подписи веток («Облигации» над листом
  // «Облигации») прячутся по данным страны, а не по номерам образца, и
  // ручные подписи образца («Международные организации 4%») снимаются.
  // Тот же вид рисует веб (slideChart → cellLabels).
  if (layoutOverride || data.editableEconomy) hideTreemapBranchLabels(series, nodes, data.authoredEconomy);
  else setCxLabelFont(series, treemapLabelFont(nodes, box));
  if (economyTreemapDecimals(data)) {
    const format = '0,0%';
    numberLevel.setAttribute('formatCode', format);
    child(child(series, NS.cx, 'dataLabels'), NS.cx, 'numFmt').setAttribute('formatCode', format);
  }
  if (data.editableEconomy) {
    const labels = child(series, NS.cx, 'dataLabels');
    const body = child(labels, NS.cx, 'txPr')?.getElementsByTagNameNS(NS.a, 'bodyPr')[0];
    if (body) body.setAttribute('wrap', 'square');
    setCxLabelFont(series, 5.5);
    const layout = child(series, NS.cx, 'layoutPr');
    const parentLabel = layout && child(layout, NS.cx, 'parentLabelLayout');
    if (parentLabel) parentLabel.setAttribute('val', 'none');
    for (const point of children(series, NS.cx, 'dataPt')) {
      const properties = child(point, NS.cx, 'spPr');
      const line = appendElement(properties, NS.a, 'a:ln', { w: '6350' });
      appendElement(appendElement(line, NS.a, 'a:solidFill'), NS.a, 'a:srgbClr', { val: 'FFFFFF' });
    }
    const chartProperties = child(doc.documentElement, NS.cx, 'spPr');
    if (chartProperties) {
      ['solidFill', 'noFill', 'gradFill', 'pattFill'].forEach(name =>
        children(chartProperties, NS.a, name).forEach(node => chartProperties.removeChild(node)));
      chartProperties.insertBefore(doc.createElementNS(NS.a, 'a:noFill'), chartProperties.firstChild);
    }
  }

  // Расположение подписи родителя («Баннер»/«Нет»/«Перекрытие») —
  // настройка автора в шаблоне, выгрузка её не переписывает: у структуры
  // ВВП стоит «Нет», у долга — «Перекрытие» с отдельной надписью на слайде.
};

// Данные ряда: кэши пересоздаются, формулы указывают на новую встроенную книгу,
// шкала повторяет niceScale из веб-версии. Цвета и валидные ручные подписи
// остаются шаблонными.
// Цвет ряда из данных страны: при пропуске нулевых рядов цвет закреплён
// за источником, а не за позицией — иначе уголь получит цвет газа.
// Восемь знаков — цвет с прозрачностью (последняя пара как в CSS),
// так задан пятый партнёр в графиках торговли.
const setSeriesFill = (ser, color) => {
  const hex = String(color).replace('#', '').toUpperCase();
  if (!/^[0-9A-F]{6}([0-9A-F]{2})?$/.test(hex)) return;
  const spPr = child(ser, NS.c, 'spPr');
  const fill = spPr && child(spPr, NS.a, 'solidFill');
  if (!fill) return;
  while (fill.firstChild) fill.removeChild(fill.firstChild);
  const clr = fill.ownerDocument.createElementNS(NS.a, 'a:srgbClr');
  clr.setAttribute('val', hex.slice(0, 6));
  if (hex.length === 8) {
    const alpha = fill.ownerDocument.createElementNS(NS.a, 'a:alpha');
    alpha.setAttribute('val', String(Math.round((parseInt(hex.slice(6), 16) / 255) * 100000)));
    clr.appendChild(alpha);
  }
  fill.appendChild(clr);
};

const setClonedSeriesIdentity = (node, nextId, uniqueIds) => {
  const idx = child(node, NS.c, 'idx');
  if (idx) idx.setAttribute('val', String(nextId));
  // Office хранит GUID ряда отдельно от idx; копия получает свой GUID.
  Array.from(node.getElementsByTagName('*')).filter((part) => part.localName === 'uniqueId')
    .forEach((part) => {
      const suffix = String(part.getAttribute('val')).match(/^\{[0-9a-f]{8}(-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\}$/i)?.[1];
      if (!suffix) return;
      let counter = nextId;
      let value;
      do {
        value = `{${counter.toString(16).padStart(8, '0')}${suffix}}`.toUpperCase();
        counter += 1;
      } while (uniqueIds.has(value));
      part.setAttribute('val', value);
      uniqueIds.add(value);
    });
};

const selectSourceSeries = (doc, templateSeries, seriesData) => {
  // sourceSeriesIndex – позиция исходного c:ser целевого шаблона до удаления рядов.
  // cloneSourceSeriesIndex копирует оформление донора в отдельный новый ряд.
  const selection = seriesData.map((item, position) => ({
    source: item.cloneSourceSeriesIndex !== undefined
      ? item.cloneSourceSeriesIndex
      : item.sourceSeriesIndex === undefined ? position : item.sourceSeriesIndex,
    clone: item.cloneSourceSeriesIndex !== undefined,
  }));
  const originals = selection.filter((item) => !item.clone).map((item) => item.source);
  if (selection.some(({ source }) => !Number.isInteger(source) || source < 0 || source >= templateSeries.length)
    || seriesData.some((item) => item.cloneSourceSeriesIndex !== undefined && item.sourceSeriesIndex !== undefined)
    || new Set(originals).size !== originals.length) {
    throw new Error('Неверный или повторяющийся sourceSeriesIndex / cloneSourceSeriesIndex диаграммы');
  }
  const sourceIds = templateSeries.map((ser) => Number(child(ser, NS.c, 'idx')?.getAttribute('val')))
    .filter(Number.isInteger);
  let nextId = Math.max(-1, ...sourceIds) + 1;
  const uniqueIds = new Set(Array.from(doc.getElementsByTagName('*'))
    .filter((node) => node.localName === 'uniqueId')
    .map((node) => String(node.getAttribute('val')).toUpperCase()));
  const selected = selection.map((item) => {
    const donor = templateSeries[item.source];
    const node = item.clone ? donor.cloneNode(true) : donor;
    if (item.clone) {
      setClonedSeriesIdentity(node, nextId, uniqueIds);
      nextId += 1;
    }
    return { ...item, node, parent: donor.parentNode };
  });
  const active = selected.map((item) => item.node);
  const parents = new Map();
  templateSeries.forEach((ser) => {
    if (!parents.has(ser.parentNode)) parents.set(ser.parentNode, []);
    parents.get(ser.parentNode).push(ser);
  });
  parents.forEach((original, parent) => {
    const anchor = original[original.length - 1].nextSibling;
    const chosen = selected.filter((item) => item.parent === parent).map((item) => item.node);
    original.forEach((ser) => parent.removeChild(ser));
    chosen.forEach((ser) => parent.insertBefore(ser, anchor));
  });
  active.forEach((ser, index) => {
    // idx сохраняет исходную палитру Office, order задаёт порядок новых данных.
    const order = child(ser, NS.c, 'order');
    if (order) order.setAttribute('val', String(index));
  });

  const legend = doc.getElementsByTagNameNS(NS.c, 'legend')[0];
  if (legend) {
    const barDir = doc.getElementsByTagNameNS(NS.c, 'barDir')[0]?.getAttribute('val');
    const grouping = doc.getElementsByTagNameNS(NS.c, 'grouping')[0]?.getAttribute('val');
    const reverse = barDir === 'col' && ['stacked', 'percentStacked'].includes(grouping);
    const sourceOrder = templateSeries.map((_, index) => index);
    const targetOrder = [...selected];
    if (reverse) { sourceOrder.reverse(); targetOrder.reverse(); }
    const sourceEntries = new Map();
    children(legend, NS.c, 'legendEntry').forEach((entry) => {
      const index = child(entry, NS.c, 'idx');
      if (index) sourceEntries.set(sourceOrder[Number(index.getAttribute('val'))], entry.cloneNode(true));
    });
    children(legend, NS.c, 'legendEntry').forEach((entry) => {
      const index = child(entry, NS.c, 'idx');
      if (!index) return;
      const source = sourceOrder[Number(index.getAttribute('val'))];
      const position = targetOrder.findIndex((item) => !item.clone && item.source === source);
      if (position < 0) legend.removeChild(entry);
      else index.setAttribute('val', String(position));
    });
    targetOrder.forEach((item, position) => {
      const original = item.clone && sourceEntries.get(item.source);
      if (!original) return;
      const entry = original.cloneNode(true);
      child(entry, NS.c, 'idx').setAttribute('val', String(position));
      const anchor = ['layout', 'overlay', 'spPr', 'txPr', 'extLst']
        .map((name) => child(legend, NS.c, name)).find(Boolean);
      legend.insertBefore(entry, anchor || null);
    });
  }
  return active;
};

const setClonedSeriesColor = (ser, color) => {
  const hex = String(color).replace('#', '').toUpperCase();
  if (!/^[0-9A-F]{6}([0-9A-F]{2})?$/.test(hex)) return;
  const paint = (properties, isLine = false) => {
    ['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill'].forEach((name) => {
      children(properties, NS.a, name).forEach((node) => properties.removeChild(node));
    });
    const fill = properties.ownerDocument.createElementNS(NS.a, 'a:solidFill');
    const rgb = appendElement(fill, NS.a, 'a:srgbClr', { val: hex.slice(0, 6) });
    if (hex.length === 8) appendElement(rgb, NS.a, 'a:alpha', {
      val: Math.round((parseInt(hex.slice(6), 16) / 255) * 100000),
    });
    const afterFill = ['ln', 'effectLst', 'effectDag', 'scene3d', 'sp3d', 'extLst']
      .map((name) => child(properties, NS.a, name)).find(Boolean);
    properties.insertBefore(fill, isLine ? properties.firstChild : afterFill || null);
  };
  const lineColor = (properties) => {
    let line = child(properties, NS.a, 'ln');
    if (!line) {
      line = properties.ownerDocument.createElementNS(NS.a, 'a:ln');
      const anchor = ['effectLst', 'effectDag', 'scene3d', 'sp3d', 'extLst']
        .map((name) => child(properties, NS.a, name)).find(Boolean);
      properties.insertBefore(line, anchor || null);
    }
    paint(line, true);
  };
  let properties = child(ser, NS.c, 'spPr');
  if (!properties) {
    properties = ser.ownerDocument.createElementNS(NS.c, 'c:spPr');
    const anchor = ['marker', 'dPt', 'dLbls', 'trendline', 'errBars', 'cat', 'val', 'smooth', 'extLst']
      .map((name) => child(ser, NS.c, name)).find(Boolean);
    ser.insertBefore(properties, anchor || null);
  }
  lineColor(properties);
  const marker = child(ser, NS.c, 'marker');
  if (marker) {
    let markerProperties = child(marker, NS.c, 'spPr');
    if (!markerProperties) {
      markerProperties = marker.ownerDocument.createElementNS(NS.c, 'c:spPr');
      marker.insertBefore(markerProperties, child(marker, NS.c, 'extLst'));
    }
    paint(markerProperties);
    lineColor(markerProperties);
  }
};

const transparentChartBackground = (doc) => {
  const plot = doc.getElementsByTagNameNS(NS.c, 'plotArea')[0];
  [doc.documentElement, plot].filter(Boolean).forEach((owner) => {
    const properties = child(owner, NS.c, 'spPr');
    if (!properties) return;
    ['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill'].forEach((name) => {
      children(properties, NS.a, name).forEach((node) => properties.removeChild(node));
    });
    const fill = doc.createElementNS(NS.a, 'a:noFill');
    const anchor = ['ln', 'effectLst', 'effectDag', 'scene3d', 'sp3d', 'extLst']
      .map((name) => child(properties, NS.a, name)).find(Boolean);
    properties.insertBefore(fill, anchor || null);
  });
};

const shouldDrawSlideLegend = (id, data) => data?.nativeLegendItems && !data.preserveAuthoredLegend
  && !/^(?:p\d+-)?(?:import|export)_chart$/.test(id || '');


const setChart = (doc, data, box, id, avoid = []) => {
  if (data.nodes) {
    setTreemap(doc, data, box);
    return;
  }

  const categories = data.categories;
  const seriesData = data.series || [];
  let seriesNodes = Array.from(doc.getElementsByTagNameNS(NS.c, 'ser'));
  const templateCount = seriesNodes.length;
  const hasSourceSeries = seriesData.some((item) => (
    item.sourceSeriesIndex !== undefined || item.cloneSourceSeriesIndex !== undefined
  ));
  // Диаграмма без единого ряда в шаблоне (пустая копия в запаркованном
  // блоке): копировать нечего, оставляем её как есть — правило то же
  // в fill_template.py
  if (!templateCount) return;
  if (hasSourceSeries) seriesNodes = selectSourceSeries(doc, seriesNodes, seriesData);

  if ((data.flatCategories || data.plotLayout) && data.plot) setPlotLayout(doc, data.plot);
  if (data.catNoRotate) keepCategoriesHorizontal(doc);
  if (data.labelsOutEnd) labelsAtBarEnds(doc);
  const preserveLegend = Boolean(data.preserveAuthoredLegend);
  if (data.legendSize && !data.keepTemplateFonts && !preserveLegend) setLegendFont(doc, data.legendSize);
  if (data.legendBox && (!preserveLegend || data.authoredLegendBoxAdjusted)) setLegendLayout(doc, data.legendBox);
  if (data.nativeLegendPos && !preserveLegend) setNativeLegendPosition(doc, data.nativeLegendPos);
  if (shouldDrawSlideLegend(id, data)) {
    const legend = doc.getElementsByTagNameNS(NS.c, 'legend')[0];
    if (legend) legend.parentNode.removeChild(legend);
  }

  if (FOOD_COLUMN_GAPS[id] !== undefined) {
    Array.from(doc.getElementsByTagNameNS(NS.c, 'barChart')).forEach((bar) => {
      setNumericAttribute(bar, 'gapWidth', FOOD_COLUMN_GAPS[id]);
    });
  }

  // Рядов в данных больше, чем в шаблоне (третий вид перевозок у железных
  // дорог): недостающие дописываются копиями последнего со своими
  // idx/order; цвет и подписи им, как и остальным, задают данные.
  // Правило то же в fill_template.py.
  let nextSeriesId = Math.max(-1, ...seriesNodes.map((ser) => Number(child(ser, NS.c, 'idx')?.getAttribute('val')))
    .filter(Number.isInteger)) + 1;
  const uniqueIds = new Set(Array.from(doc.getElementsByTagName('*'))
    .filter((node) => node.localName === 'uniqueId')
    .map((node) => String(node.getAttribute('val')).toUpperCase()));
  while (seriesNodes.length < seriesData.length) {
    const last = seriesNodes[seriesNodes.length - 1];
    const clone = last.cloneNode(true);
    setClonedSeriesIdentity(clone, nextSeriesId, uniqueIds);
    nextSeriesId += 1;
    const order = child(clone, NS.c, 'order');
    if (order) order.setAttribute('val', String(seriesNodes.length));
    last.parentNode.insertBefore(clone, last.nextSibling);
    seriesNodes.push(clone);
  }

  seriesNodes.forEach((ser, index) => {
    const next = seriesData[index];
    if (!next) {
      ser.parentNode.removeChild(ser);
      return;
    }

    // Кэши ищутся строго внутри своих узлов: в ряду первым идёт c:tx
    // (имя ряда) со своим strCache, и поиск по всему ряду записывал
    // категории в имя, а сами категории оставались шаблонными.
    if (next.values !== undefined) {
      const val = child(ser, NS.c, 'val');
      const cache = val && val.getElementsByTagNameNS(NS.c, 'numCache')[0];
      if (cache) fillCache(cache, next.values);
      pruneStaleLabels(ser, next.values);
    }
    if (categories !== undefined) {
      const cat = child(ser, NS.c, 'cat');
      const cache = cat && (
        (data.flatCategories && flatCategoryCache(cat))
        || textCategoryCache(cat, categories)
        || cat.getElementsByTagNameNS(NS.c, 'strCache')[0]
        || cat.getElementsByTagNameNS(NS.c, 'numCache')[0]
      );
      if (cache) fillCache(cache, categories.map(keepAuthorLines));
    }
    if (next.name) {
      const tx = child(ser, NS.c, 'tx');
      const cache = tx && tx.getElementsByTagNameNS(NS.c, 'strCache')[0];
      if (cache) fillCache(cache, [next.name]);
      const direct = tx && child(tx, NS.c, 'v');
      if (direct) direct.textContent = next.name;
    }
    if (next.color && !hasSourceSeries) setSeriesFill(ser, next.color);
    if (next.color && next.cloneSourceSeriesIndex !== undefined) setClonedSeriesColor(ser, next.color);
    // При сдвинутом составе рядов точечные заливки шаблона снимаются:
    // они относятся к другим рядам (у Южного Судана пять продуктов,
    // и «Ямс» красился перекрашенной точкой шаблонного «Маниока»).
    // Правило то же в content.js (applyChart) и fill_template.py.
    if (!hasSourceSeries && seriesData.length !== templateCount && !next.points) {
      children(ser, NS.c, 'dPt').forEach((point) => ser.removeChild(point));
    }
    // заливка точки в шаблоне закреплена за позицией (у графика воды так
    // выделен столбец страны), а у страны порядок столбцов свой
    if (next.points) {
      const byIndex = new Map(children(ser, NS.c, 'dPt').map((point) => [
        child(point, NS.c, 'idx')?.getAttribute('val'), point,
      ]));
      Object.entries(next.points).forEach(([position, color]) => {
        let point = byIndex.get(String(position));
        if (!point && /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(color || '')) {
          point = doc.createElementNS(NS.c, 'c:dPt');
          const idx = doc.createElementNS(NS.c, 'c:idx');
          idx.setAttribute('val', String(position));
          point.appendChild(idx);
          const properties = doc.createElementNS(NS.c, 'c:spPr');
          properties.appendChild(doc.createElementNS(NS.a, 'a:solidFill'));
          point.appendChild(properties);
          const anchor = Array.from(ser.childNodes).find(node => node.namespaceURI === NS.c
            && ['dLbls', 'trendline', 'errBars', 'cat', 'val', 'xVal', 'yVal', 'bubbleSize', 'smooth', 'extLst'].includes(node.localName));
          ser.insertBefore(point, anchor || null);
          byIndex.set(String(position), point);
        }
        if (point) setSeriesFill(point, color);
      });
    }
  });

  const activeSeries = seriesNodes.slice(0, seriesData.length);
  dropAutoTitle(doc);
  rebuildSeriesLabels(activeSeries, data, !hasSourceSeries && seriesData.length !== templateCount);
  setChartFormulas(activeSeries, data);
  setValueAxisScale(doc, data, box);
  syncDataLabels(doc, activeSeries, data, box);
  hideTightLabels(doc, activeSeries, data, box);
  if (data.catSize && !data.keepTemplateFonts) setCategoryFont(doc, data.catSize);
  const rowLabelSize = data.rowLabelSize ?? data.resourceRowsFont;
  if (rowLabelSize && !data.keepTemplateFonts) {
    const units = String(Math.round(rowLabelSize * PX_PER_FONT_UNIT));
    Array.from(doc.getElementsByTagNameNS(NS.c, 'dLbls')).forEach(labels => {
      for (const name of ['defRPr', 'rPr', 'endParaRPr']) {
        Array.from(labels.getElementsByTagNameNS(NS.a, name)).forEach(node => node.setAttribute('sz', units));
      }
    });
  }
  if (data.resourceRowsFont) {
    Array.from(doc.getElementsByTagNameNS(NS.c, 'catAx')).forEach(axis => {
      for (const name of ['tickLblSkip', 'tickMarkSkip']) {
        let node = child(axis, NS.c, name);
        if (!node) { node = doc.createElementNS(NS.c, 'c:' + name); axis.appendChild(node); }
        node.setAttribute('val', '1');
      }
    });
  }
  if (layoutOverride && !data.keepNumberedGroups) blankNumberLevels(doc, /(?:^|-)agro_chart$/.test(id || ''));
  if (layoutOverride && id && id.slice(id.indexOf('-') + 1) === 'generation_chart') {
    hideSmallShareLabels(doc, activeSeries, data, GENERATION_HIDDEN_PERCENT);
    if (layoutOverride.template) transparentChartBackground(doc);
  }
  hideThinValueLabels(doc, box, id);
  const splitResourceLabels = /(?:^|-)top_com_chart_res_type_[12]$/.test(id || '') && data.fullCategoryLabels;
  setCategoryLabelSkip(doc, lineCategoryStep(doc, data, box, id),
    Boolean(data.rowLabelSize || data.resourceRowsFont || splitResourceLabels));
  setPieLabelOffsets(doc, data, box, id ? chartPlot(id) : null, id, avoid);
  hideSmallPieLabels(doc, data);
  if (!hasSourceSeries) showLegendEntries(doc, seriesData.length, data);
  if (!data.keepTemplateFonts && !preserveLegend) fitLegend(doc, data, box);
  // на слайде рамка области — из его шаблона (как в вебе): отступы
  // RESOURCE_PLOT сняты с листа дашборда и ужимали полосы
  if (id === RESOURCE_CHART_ID && !layoutOverride) setResourcePlotArea(doc, box);
  syncChartLayout(doc);
};

const makeStringCell = (doc, address, value) => {
  const cell = doc.createElementNS(NS.x, 'c');
  cell.setAttribute('r', address);
  cell.setAttribute('t', 'inlineStr');
  const inline = doc.createElementNS(NS.x, 'is');
  const text = doc.createElementNS(NS.x, 't');
  text.textContent = String(value);
  inline.appendChild(text);
  cell.appendChild(inline);
  return cell;
};

const makeNumberCell = (doc, address, value) => {
  const cell = doc.createElementNS(NS.x, 'c');
  cell.setAttribute('r', address);
  const node = doc.createElementNS(NS.x, 'v');
  node.textContent = String(value);
  cell.appendChild(node);
  return cell;
};

const fillWorkbookSheet = (doc, data, options = {}) => {
  const sheetData = doc.getElementsByTagNameNS(NS.x, 'sheetData')[0];
  if (!sheetData) throw new Error('во встроенной книге отсутствует sheetData');

  while (sheetData.firstChild) sheetData.removeChild(sheetData.firstChild);

  if (data.nodes) {
    const nodes = data.nodes || [];
    const header = doc.createElementNS(NS.x, 'row');
    header.setAttribute('r', '1');
    header.appendChild(makeStringCell(doc, 'A1', 'Раздел'));
    header.appendChild(makeStringCell(doc, 'B1', 'Отрасль'));
    header.appendChild(makeStringCell(doc, 'C1', 'Доля ВВП'));
    sheetData.appendChild(header);

    nodes.forEach((node, index) => {
      const rowNumber = index + 2;
      const path = (node.path || []).filter(Boolean);
      const row = doc.createElementNS(NS.x, 'row');
      row.setAttribute('r', String(rowNumber));
      if (path.length > 1) {
        row.appendChild(makeStringCell(doc, `A${rowNumber}`, path.slice(0, -1).join(' / ')));
      }
      row.appendChild(makeStringCell(doc, `B${rowNumber}`, path[path.length - 1] || ''));
      if (Number.isFinite(Number(node.value))) {
        row.appendChild(makeNumberCell(doc, `C${rowNumber}`, Number(node.value)));
      }
      sheetData.appendChild(row);
    });

    const dimension = doc.getElementsByTagNameNS(NS.x, 'dimension')[0];
    if (dimension) dimension.setAttribute('ref', `A1:C${Math.max(nodes.length + 1, 1)}`);
    return;
  }

  const plan = chartWorkbookData(data, options);
  const header = doc.createElementNS(NS.x, 'row');
  header.setAttribute('r', '1');
  plan.headers.forEach((name, index) => header.appendChild(makeStringCell(doc, columnName(index + 1) + '1', name)));
  sheetData.appendChild(header);
  plan.rows.forEach((values, index) => {
    const rowNumber = index + 2;
    const row = doc.createElementNS(NS.x, 'row');
    row.setAttribute('r', String(rowNumber));
    values.forEach((value, column) => {
      if (value === null || value === undefined) return;
      const address = columnName(column + 1) + rowNumber;
      row.appendChild(typeof value === 'number' ? makeNumberCell(doc, address, value) : makeStringCell(doc, address, value));
    });
    sheetData.appendChild(row);
  });
  const dimension = doc.getElementsByTagNameNS(NS.x, 'dimension')[0];
  if (dimension) dimension.setAttribute('ref', plan.dimension);
};


const cleanWorkbookTables = async (workbook, sheetPath, sheetDoc) => {
  for (const name of ['tableParts', 'autoFilter', 'sortState']) {
    Array.from(sheetDoc.getElementsByTagNameNS(NS.x, name)).forEach(node => node.parentNode.removeChild(node));
  }
  const parts = sheetPath.split('/');
  const file = parts.pop();
  const relsPath = parts.join('/') + '/_rels/' + file + '.rels';
  const relsFile = workbook.file(relsPath);
  if (!relsFile) return;
  const rels = parse(await relsFile.async('string'));
  const removed = [];
  Array.from(rels.getElementsByTagNameNS(PACKAGE_REL_NS, 'Relationship')).forEach(node => {
    if (!(node.getAttribute('Type') || '').endsWith('/table')) return;
    const target = resolvePackagePart(sheetPath, node.getAttribute('Target'));
    removed.push('/' + target);
    workbook.remove(target);
    const targetParts = target.split('/');
    const targetFile = targetParts.pop();
    workbook.remove(targetParts.join('/') + '/_rels/' + targetFile + '.rels');
    node.parentNode.removeChild(node);
  });
  if (rels.documentElement.childNodes.length) workbook.file(relsPath, serialize(rels));
  else workbook.remove(relsPath);
  const types = parse(await workbook.file('[Content_Types].xml').async('string'));
  Array.from(types.getElementsByTagNameNS(types.documentElement.namespaceURI, 'Override')).forEach(node => {
    if (removed.includes(node.getAttribute('PartName'))) node.parentNode.removeChild(node);
  });
  workbook.file('[Content_Types].xml', serialize(types));
};

const formatTreemapWorkbook = async (workbook, sheetDoc, data) => {
  if (!Array.isArray(data.nodes)) return;
  const stylesFile = workbook.file('xl/styles.xml');
  if (!stylesFile) throw new Error('Во встроенной книге отсутствуют стили чисел');
  const styles = parse(await stylesFile.async('string'));
  const format = economyTreemapDecimals(data) ? '0.0%' : '0%';
  let formatId = 9;
  if (format !== '0%') {
    let formats = styles.getElementsByTagNameNS(NS.x, 'numFmts')[0];
    if (!formats) {
      formats = styles.createElementNS(NS.x, 'numFmts');
      styles.documentElement.insertBefore(formats, styles.documentElement.firstChild);
    }
    const existing = Array.from(formats.getElementsByTagNameNS(NS.x, 'numFmt'))
      .find(node => node.getAttribute('formatCode') === format);
    if (existing) formatId = Number(existing.getAttribute('numFmtId'));
    else {
      formatId = Math.max(163, ...Array.from(formats.getElementsByTagNameNS(NS.x, 'numFmt'))
        .map(node => Number(node.getAttribute('numFmtId')) || 0)) + 1;
      const node = styles.createElementNS(NS.x, 'numFmt');
      node.setAttribute('numFmtId', String(formatId));
      node.setAttribute('formatCode', format);
      formats.appendChild(node);
      formats.setAttribute('count', String(formats.getElementsByTagNameNS(NS.x, 'numFmt').length));
    }
  }
  const xfs = styles.getElementsByTagNameNS(NS.x, 'cellXfs')[0];
  if (!xfs) throw new Error('Во встроенной книге отсутствует cellXfs');
  const entries = children(xfs, NS.x, 'xf');
  let index = entries.findIndex(node => Number(node.getAttribute('numFmtId')) === formatId);
  if (index < 0) {
    const xf = entries[0].cloneNode(true);
    xf.setAttribute('numFmtId', String(formatId));
    xf.setAttribute('applyNumberFormat', '1');
    index = entries.length;
    xfs.appendChild(xf);
    xfs.setAttribute('count', String(index + 1));
  }
  Array.from(sheetDoc.getElementsByTagNameNS(NS.x, 'c')).forEach(node => {
    if (/^C(?:[2-9]|[1-9]\d+)$/.test(node.getAttribute('r') || '')) node.setAttribute('s', String(index));
  });
  workbook.file('xl/styles.xml', serialize(styles));
};

const makeChartWorkbook = async (zip, data, fallbackPath = null, options = {}) => {
  const base = zip.file(BASE_WORKBOOK) || (fallbackPath ? zip.file(fallbackPath) : null);
  if (!base) return null;

  const workbook = await JSZip.loadAsync(await base.async('arraybuffer'));
  const workbookPath = 'xl/workbook.xml';
  const workbookRelsPath = 'xl/_rels/workbook.xml.rels';
  const workbookDoc = parse(await workbook.file(workbookPath).async('string'));
  const workbookRels = parse(await workbook.file(workbookRelsPath).async('string'));
  const sheet = workbookDoc.getElementsByTagNameNS(NS.x, 'sheet')[0];
  if (!sheet) throw new Error('во встроенной книге отсутствует лист');
  sheet.setAttribute('name', 'data');

  const sheetRid = sheet.getAttributeNS(NS.r, 'id');
  const sheetRel = Array.from(workbookRels.getElementsByTagNameNS(PACKAGE_REL_NS, 'Relationship'))
    .find((node) => node.getAttribute('Id') === sheetRid);
  if (!sheetRel) throw new Error('не найдена связь рабочего листа встроенной книги');
  const target = sheetRel.getAttribute('Target').replace(/^\/+/, '');
  const sheetPath = target.startsWith('xl/') ? target : `xl/${target}`;
  const sheetDoc = parse(await workbook.file(sheetPath).async('string'));
  fillWorkbookSheet(sheetDoc, data, options);
  await cleanWorkbookTables(workbook, sheetPath, sheetDoc);
  await formatTreemapWorkbook(workbook, sheetDoc, data);

  workbook.file(workbookPath, serialize(workbookDoc));
  workbook.file(sheetPath, serialize(sheetDoc));
  return workbook.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
};

const attachChartWorkbook = async (zip, chartPath, chartDoc, data) => {
  const chartFile = chartPath.slice(chartPath.lastIndexOf('/') + 1);
  const chartStem = chartFile.replace(/\.xml$/i, '');
  const embeddingFile = `${chartStem}_data.xlsx`;
  const embeddingPath = `ppt/embeddings/${embeddingFile}`;
  const relsPath = `ppt/charts/_rels/${chartFile}.rels`;
  const relsFile = zip.file(relsPath);
  const externalData = chartDoc.getElementsByTagNameNS(NS.c, 'externalData')[0]
    || chartDoc.getElementsByTagNameNS(NS.cx, 'externalData')[0];
  const relsDoc = relsFile ? parse(await relsFile.async('string')) : null;
  const rId = externalData?.getAttributeNS(NS.r, 'id');
  const relationship = relsDoc && Array.from(relsDoc.getElementsByTagNameNS(PACKAGE_REL_NS, 'Relationship'))
    .find((node) => node.getAttribute('Id') === rId);
  let fallbackPath = null;
  if (relationship && relationship.getAttribute('TargetMode') !== 'External'
    && relationship.getAttribute('Type') === PACKAGE_REL) {
    const target = decodeURIComponent(relationship.getAttribute('Target') || '');
    const basePath = target.startsWith('/') ? target.slice(1)
      : chartPath.slice(0, chartPath.lastIndexOf('/') + 1) + target;
    const parts = [];
    basePath.split('/').forEach((part) => {
      if (part === '..') parts.pop();
      else if (part && part !== '.') parts.push(part);
    });
    fallbackPath = parts.join('/');
  }
  const nodes = Array.from(chartDoc.getElementsByTagNameNS(NS.c, 'ser'));
  const multiLevel = Boolean(chartDoc.getElementsByTagNameNS(NS.c, 'multiLvlStrRef').length);
  const workbookData = data.nodes ? data : workbookSeriesData(data, nodes);
  const bytes = await makeChartWorkbook(zip, workbookData, fallbackPath, { multiLevel });
  if (!bytes) return;
  zip.file(embeddingPath, bytes);
  if (!relationship) return;

  relationship.setAttribute('Type', PACKAGE_REL);
  relationship.setAttribute('Target', `../embeddings/${embeddingFile}`);
  relationship.removeAttribute('TargetMode');
  zip.file(relsPath, serialize(relsDoc));
};


// Высота карточки проекта зафиксирована рамкой из раскладки и одинакова
// у всех стран: строки получают оценку по своему тексту, а излишек рамки
// делится поровну — как flexGrow в SheetElement.jsx и в fill_template.py.
const CARD_GLYPH = 0.53;
const CARD_LINE_HEIGHT = 1.2;

const cardCellHeight = (cell, widthPx) => {
  const text = Array.from(cell.getElementsByTagNameNS(NS.a, 't'))
    .map((node) => node.textContent).join('');
  const cellProperties = children(cell, NS.a, 'tcPr')[0];
  const margin = (name, fallback) => (cellProperties
    ? Number(cellProperties.getAttribute(name) || fallback) / EMU_PER_PX
    : fallback / EMU_PER_PX);
  const marginTop = margin('marT', 45720);
  const marginBottom = margin('marB', 45720);
  const usable = Math.max(
    widthPx - margin('marL', 91440) - margin('marR', 91440), 10
  );
  const sizeNode = cell.getElementsByTagNameNS(NS.a, 'rPr')[0];
  const size = sizeNode && sizeNode.getAttribute('sz')
    ? (Number(sizeNode.getAttribute('sz')) / 100) * (4 / 3) : 16;
  const perLine = Math.max(Math.floor(usable / (size * CARD_GLYPH)), 1);
  let lines = 0;
  text.split('\n').forEach((chunk) => {
    const words = chunk.split(/\s+/).filter(Boolean);
    lines += 1;
    let lineLength = 0;
    words.forEach((word) => {
      const add = word.length + (lineLength ? 1 : 0);
      if (lineLength + add > perLine && lineLength) {
        lines += 1;
        lineLength = word.length;
      } else {
        lineLength += add;
      }
    });
  });
  return Math.max(lines, 1) * size * CARD_LINE_HEIGHT + marginTop + marginBottom;
};

const fixCardRows = (node) => {
  const ext = children(node, NS.p, 'xfrm')[0]
    ?.getElementsByTagNameNS(NS.a, 'ext')[0];
  const grid = node.getElementsByTagNameNS(NS.a, 'tblGrid')[0];
  if (!ext || !grid) return;
  const slot = Number(ext.getAttribute('cy')) / EMU_PER_PX;
  const widths = children(grid, NS.a, 'gridCol')
    .map((column) => Number(column.getAttribute('w')) / EMU_PER_PX);
  const rows = Array.from(node.getElementsByTagNameNS(NS.a, 'tr'));
  const estimates = rows.map((row) => {
    let estimate = 0;
    let column = 0;
    children(row, NS.a, 'tc').forEach((cell) => {
      if (cell.getAttribute('hMerge')) {
        column += 1;
        return;
      }
      const span = Number(cell.getAttribute('gridSpan') || 1);
      const width = widths.slice(column, column + span)
        .reduce((sum, value) => sum + value, 0);
      column += span;
      estimate = Math.max(estimate, cardCellHeight(cell, width));
    });
    return estimate;
  });
  const total = estimates.reduce((sum, value) => sum + value, 0);
  const extra = Math.max(slot - total, 0) / Math.max(rows.length, 1);
  rows.forEach((row, index) => {
    row.setAttribute('h', String(Math.round((estimates[index] + extra) * EMU_PER_PX)));
  });
};

// Обход дерева фигур: тот же порядок и те же правила, что в fill_template.py.
// groupShift — накопленные перенос и масштаб родительских групп:
// группа, запаркованная за краем листа перетаскиванием (rails_alt), хранит
// детей в старой системе координат, и абсолютную рамку из данных страны
// надо переводить в неё, иначе PowerPoint уносит фигуру за край слайда.
const walk = (nodes, prefix, seen, content, onChart, onImage, onHyperlink,
  groupShift = { x: 0, y: 0, sx: 1, sy: 1 }) => {
  nodes.forEach((node, index) => {
    const tag = node.localName;

    if (tag === 'AlternateContent') {
      const choice = child(node, NS.mc, 'Choice');
      if (choice) {
        walk(Array.from(choice.childNodes).filter((n) => n.nodeType === 1),
          prefix, seen, content, onChart, onImage, onHyperlink, groupShift);
      }
      return;
    }

    if (tag === 'grpSp') {
      if (!hasXfrm(node)) return;
      const kids = Array.from(node.childNodes).filter(
        (n) => n.nodeType === 1 && n.localName !== 'nvGrpSpPr' && n.localName !== 'grpSpPr'
      );
      const grpPr = child(node, NS.p, 'grpSpPr');
      const grpXfrm = grpPr && child(grpPr, NS.a, 'xfrm');
      const grpOff = grpXfrm && child(grpXfrm, NS.a, 'off');
      const grpChOff = grpXfrm && child(grpXfrm, NS.a, 'chOff');
      const grpExt = grpXfrm && child(grpXfrm, NS.a, 'ext');
      const grpChExt = grpXfrm && child(grpXfrm, NS.a, 'chExt');
      const sx = Number(grpChExt?.getAttribute('cx'))
        ? Number(grpExt?.getAttribute('cx')) / Number(grpChExt.getAttribute('cx')) : 1;
      const sy = Number(grpChExt?.getAttribute('cy'))
        ? Number(grpExt?.getAttribute('cy')) / Number(grpChExt.getAttribute('cy')) : 1;
      const shift = grpOff && grpChOff
        ? {
          x: groupShift.x + groupShift.sx * (Number(grpOff.getAttribute('x'))
            - sx * Number(grpChOff.getAttribute('x'))),
          y: groupShift.y + groupShift.sy * (Number(grpOff.getAttribute('y'))
            - sy * Number(grpChOff.getAttribute('y'))),
          sx: groupShift.sx * sx,
          sy: groupShift.sy * sy,
        }
        : groupShift;
      walk(kids, prefix, seen, content, onChart, onImage, onHyperlink, shift);
      return;
    }

    if (!['sp', 'pic', 'cxnSp', 'graphicFrame'].includes(tag)) return;
    if (!hasXfrm(node) && !(tag === 'sp' && isPlaceholder(node))) return;

    const id = makeId(node, seen, prefix, index);
    if (content.onNode) content.onNode(node, id);

    // Блок снят с листа целиком (hidden): пустые места диаграмм под
    // примечанием о железных дорогах. Правило то же в Sheet.jsx
    // и fill_template.py.
    if (content.hidden?.has?.(id)) {
      node.parentNode.removeChild(node);
      return;
    }

    // Рамка блока из данных страны (boxes): примечание о железных дорогах
    // у страны без своих ж/д встаёт на место длины. Правило то же
    // в content.js и fill_template.py.
    const boxOverride = nativeFoodTotalBox(
      shapeName(node, index), content.boxes?.[id], Boolean(layoutOverride?.template)
    );
    if (boxOverride) {
      const spPrBox = child(node, NS.p, 'spPr');
      // у таблиц (graphicFrame) рамка лежит не в spPr, а прямым p:xfrm
      const xfrmBox = (spPrBox && child(spPrBox, NS.a, 'xfrm'))
        || child(node, NS.p, 'xfrm');
      const offBox = xfrmBox && child(xfrmBox, NS.a, 'off');
      const extBox = xfrmBox && child(xfrmBox, NS.a, 'ext');
      if (offBox && extBox) {
        // рамка задана в координатах листа, фигура в группе живёт
        // в системе chOff — перенос группы вычитается
        offBox.setAttribute(
          'x', String(Math.round((boxOverride[0] * EMU_PER_PX - groupShift.x) / groupShift.sx))
        );
        offBox.setAttribute(
          'y', String(Math.round((boxOverride[1] * EMU_PER_PX - groupShift.y) / groupShift.sy))
        );
        extBox.setAttribute('cx', String(Math.round(boxOverride[2] * EMU_PER_PX / groupShift.sx)));
        extBox.setAttribute('cy', String(Math.round(boxOverride[3] * EMU_PER_PX / groupShift.sy)));
      }
    }

    const hasFreshTreemap = Boolean(content.charts?.[TREEMAP_ID]?.nodes);
    if (hasFreshTreemap && TREEMAP_LEGACY_OVERLAYS.has(id)) {
      node.parentNode.removeChild(node);
      return;
    }

    // Названия над карточками: позиция из шаблона, но бокс не подходит
    // к карточке ближе зазора, а текст прижат к низу бокса — перенос
    // на вторую строку растёт вверх, а не ложится на таблицу. Правило
    // то же, что liftTextAbove в Sheet.jsx и fill_template.py.
    const aboveLimit = textAboveLimit(id);
    if (aboveLimit) {
      const ownBox = elementBox(id);
      const limitBox = elementBox(aboveLimit);
      if (ownBox && limitBox) {
        const target = Math.min(
          ownBox[1], limitBox[1] - TEXT_ABOVE_GAP - ownBox[3]
        );
        const off = node.getElementsByTagNameNS(NS.a, 'off')[0];
        if (off) {
          const current = Number(off.getAttribute('y')) || 0;
          off.setAttribute(
            'y', String(Math.round(current + (target - ownBox[1]) * EMU_PER_PX))
          );
        }
        const bodyProperties = node.getElementsByTagNameNS(NS.a, 'bodyPr')[0];
        if (bodyProperties) bodyProperties.setAttribute('anchor', 'b');
      }
    }

    // Иконка самолёта снимается вместе с пустой карточкой аэропорта:
    // у страны с одним-двумя аэропортами она висела бы рядом с пустотой.
    // Правило то же, что в Sheet.jsx и fill_template.py.
    const card = AIRPORT_CARDS.find((item) => item.icon === id);
    if (card) {
      const paragraphs = content.text?.[card.text];
      const template = layoutElement(card.text)?.text?.paragraphs || [];
      const filled = Array.isArray(paragraphs) && paragraphs.some((paragraph, index) => {
        // null – абзац сохраняет текст из шаблона:
        // заполнен, если заполнен шаблон
        if (paragraph === null) return (template[index]?.runs || []).some((run) => (run.t || '').trim());
        const runs = Array.isArray(paragraph) ? paragraph : paragraph?.runs || [];
        return runs.some((run) => (typeof run === 'string' ? run : run?.t || '').trim());
      });
      if (!filled && (paragraphs !== undefined || content.blankEmpty)) {
        node.parentNode.removeChild(node);
        return;
      }
    }

    // Колонки, стоящие напротив строк графиков: боксы километров «Автодорог»
    // и выноски (дороги и обе колонки объёмов торговли). Строки делят область
    // построения поровну, лишние снимаются со слайда. Формула та же, что
    // в Sheet.jsx и fill_template.py.
    const rowSlot = ROW_ELEMENT_INDEX.get(id);
    if (rowSlot) {
      const rows = content.charts?.[rowSlot.chart]?.categories?.length;
      if (rows) {
        if (rowSlot.index >= rows) {
          node.parentNode.removeChild(node);
          return;
        }
        const rowBox = elementBox(rowSlot.chart);
        const rowPlot = chartPlot(rowSlot.chart);
        const ownBox = elementBox(id);
        const off = node.getElementsByTagNameNS(NS.a, 'off')[0];
        if (rowBox && rowPlot && ownBox && off) {
          const top = rowBox[1] + rowPlot.y * rowBox[3];
          const band = (rowPlot.h * rowBox[3]) / rows;
          const center = top + band * (rowSlot.index + 0.5);
          // выноски торговли лежат внутри групп, и их off — в системе
          // группы, поэтому пишется сдвиг от позиции шаблона, а не
          // абсолютная координата
          const delta = center - ownBox[3] / 2 - ownBox[1];
          const current = Number(off.getAttribute('y')) || 0;
          off.setAttribute('y', String(Math.round(current + delta * EMU_PER_PX)));
        }
      }
    }

    const paragraphs = content.text?.[id];
    const chartData = content.charts?.[id];
    const imageData = content.images?.[id];
    const tableValues = content.tables?.[id];

    // Явная пустота (null): данных для диаграммы нет и у страны шаблона —
    // рамка снимается со слайда, как у блока без содержимого.
    // Правило то же в content.js и fill_template.py.
    if (tag === 'graphicFrame' && chartData === null) {
      node.parentNode.removeChild(node);
      return;
    }

    // значения строк таблицы карточки проекта из данных страны: текст
    // второй ячейки каждой строки, колонка названий остаётся шаблонной;
    // cols переопределяет ширины колонок — так таблица единственного
    // проекта растягивается во всю страницу. Правило то же в content.js
    // и fill_template.py.
    if (tag === 'graphicFrame' && tableValues) {
      const values = tableValues.values || [];
      // cells: страна меняет обе колонки (острова и доля населения)
      const tableCells = tableValues.cells;
      // dropRows: строки, которых у страны нет, снимаются целиком —
      // иначе под данными висят пустые линейки
      (tableValues.dropRows || []).slice().sort((a, b) => b - a).forEach((index) => {
        const rows = Array.from(node.getElementsByTagNameNS(NS.a, 'tr'));
        if (rows[index]) rows[index].parentNode.removeChild(rows[index]);
      });
      // строка-название есть только у карточек нового образца
      const offset = tableValues.name === undefined ? 0 : 1;
      Array.from(node.getElementsByTagNameNS(NS.a, 'tr')).forEach((row, rowIndex) => {
        if (tableCells) {
          const cells = tableCells[rowIndex];
          if (cells) {
            children(row, NS.a, 'tc').forEach((cell, cellIndex) => {
              const value = cells[cellIndex];
              if (value !== undefined && value !== null) {
                setTableCell(cell, value, tableValues.cellScales?.[rowIndex]?.[cellIndex]);
              }
            });
          }
          return;
        }
        if (offset && rowIndex === 0) {
          children(row, NS.a, 'tc').slice(0, 1).forEach((cell) => {
            setTableCell(cell, tableValues.name);
          });
          return;
        }
        const value = values[rowIndex - offset];
        if (value === undefined) return;
        children(row, NS.a, 'tc').slice(1).forEach((cell) => {
          setTableCell(cell, value);
        });
      });
      if (tableValues.cols) {
        const grid = node.getElementsByTagNameNS(NS.a, 'tblGrid')[0];
        if (grid) {
          children(grid, NS.a, 'gridCol').forEach((column, columnIndex) => {
            const width = tableValues.cols[columnIndex];
            if (width) column.setAttribute('w', String(Math.round(width * EMU_PER_PX)));
          });
        }
      }
      // высота слота — приоритет: масштаб из импорта ужимает кегль
      // всей карточки (значения, название и колонку подписей)
      if (tableValues.scale) {
        ['rPr', 'endParaRPr', 'defRPr'].forEach((tagName) => {
          Array.from(node.getElementsByTagNameNS(NS.a, tagName)).forEach((pr) => {
            const size = pr.getAttribute('sz');
            if (size) pr.setAttribute('sz', String(Math.round(Number(size) * tableValues.scale)));
          });
        });
        // прогонам без явного кегля размер задаётся от базовых 12 pt —
        // как правило 16px в модели усадки и в вебе
        Array.from(node.getElementsByTagNameNS(NS.a, 'r')).forEach((run) => {
          let runProperties = children(run, NS.a, 'rPr')[0];
          if (!runProperties) {
            runProperties = run.ownerDocument.createElementNS(NS.a, 'a:rPr');
            run.insertBefore(runProperties, run.firstChild);
          }
          if (!runProperties.getAttribute('sz')) {
            runProperties.setAttribute('sz', String(Math.round(1200 * tableValues.scale)));
          }
        });
      }
      // высоты строк из импорта — один источник для веба и обеих
      // выгрузок; собственная оценка остаётся запасным путём
      if (tableValues.rowHeights) {
        Array.from(node.getElementsByTagNameNS(NS.a, 'tr')).forEach((row, rowIndex) => {
          const height = tableValues.rowHeights[rowIndex];
          if (height) row.setAttribute('h', String(Math.round(height * EMU_PER_PX)));
        });
      } else if (!tableValues.preserveRowHeights) {
        fixCardRows(node);
      }
      return;
    }

    // ничего своего для этого блока нет — оставляем его пустым.
    // Рамка из данных страны — тоже контент: статика альтернативных
    // блоков (ports_alt, rails_alt) переезжает на место без своего текста.
    // Правило то же в content.js (hasContentFor) и fill_template.py.
    if (content.blankEmpty && !isStructural(id)
      && !paragraphs && !chartData && !imageData && !boxOverride) {
      // карточка проекта: колонка с названиями строк остаётся, значения
      // пустеют. Правило то же в content.js и fill_template.py.
      if (tag === 'graphicFrame' && LABEL_TABLES.has(id)) {
        Array.from(node.getElementsByTagNameNS(NS.a, 'tr')).forEach((row) => {
          children(row, NS.a, 'tc').slice(1).forEach((cell) => {
            Array.from(cell.getElementsByTagNameNS(NS.a, 't'))
              .forEach((text) => { text.textContent = ''; });
          });
        });
        return;
      }
      // Диаграмма без данных страны убирается со слайда целиком: очищенные
      // значения PowerPoint всё равно рисует осями, а веб показывает пустой
      // блок. У Гвинеи-Бисау так оставалась пустая шкала ресурсов.
      if (tag === 'graphicFrame') {
        node.parentNode.removeChild(node);
        return;
      }

      if (blankNode(node, tag, isDecoration(id)) === 'chart') {
        const graphicData = node.getElementsByTagNameNS(NS.a, 'graphicData')[0];
        let emptyRid = null;
        if (graphicData) {
          Array.from(graphicData.getElementsByTagName('*')).some((sub) => {
            emptyRid = sub.getAttributeNS(NS.r, 'id');
            return Boolean(emptyRid);
          });
        }
        if (emptyRid) onChart(emptyRid, null);
      }
      return;
    }

    if (NO_WRAP_IDS.includes(id)) {
      const noWrapBody = child(node, NS.p, 'txBody');
      const noWrapPr = noWrapBody && child(noWrapBody, NS.a, 'bodyPr');
      if (noWrapPr) noWrapPr.setAttribute('wrap', 'none');
    }

    // шапка колонки мест едет влево вместе с числами. Рамка из контента
    // важнее: на слайде место блока задаёт раскладка ряда (exportSlide.js)
    if (id === RESOURCE_RANK_TITLE_ID && content.charts?.[RESOURCE_CHART_ID]
      && !content.boxes?.[id] && !layoutOverride) {
      pinToAxis(node, content.charts[RESOURCE_CHART_ID],
        content.boxes?.[RESOURCE_CHART_ID]);
    }

    // правило листа дашборда: на слайде место фигуры задаёт раскладка ряда,
    // а «Добывающий сектор» с его источником — в другом месте (или нет вовсе)
    const alignTo = !layoutOverride && !content.boxes?.[id]
      && ALIGN_TOP_TO.find((item) => item.id === id);
    if (alignTo) {
      const anchorBox = elementBox(alignTo.target);
      const spPrAlign = child(node, NS.p, 'spPr');
      const xfrmAlign = spPrAlign && child(spPrAlign, NS.a, 'xfrm');
      const offAlign = xfrmAlign && child(xfrmAlign, NS.a, 'off');
      if (anchorBox && offAlign) {
        offAlign.setAttribute('y', String(Math.round(anchorBox[1] * EMU_PER_PX)));
      }
    }

    if (paragraphs) {
      const txBody = child(node, NS.p, 'txBody');
      if (txBody) {
        if (layoutOverride?.template && Array.isArray(paragraphs)) {
          setTemplateParagraphs(txBody, paragraphs, onHyperlink);
        } else {
          setParagraphs(txBody, paragraphs, onHyperlink);
        }
        const authoredPppWrap = id === 'p1-gdp_ppp' && layoutOverride?.elements.get(id)?.gdpCard;
        if (NO_WRAP_HEADER_IDS.has(id) && !authoredPppWrap) {
          const bodyPr = child(txBody, NS.a, 'bodyPr');
          if (bodyPr) bodyPr.setAttribute('wrap', 'none');
        }
        const rankIndex = RESOURCE_RANK_IDS.indexOf(id);
        if (rankIndex !== -1 && !content.boxes?.[id]) {
          const resources = content.charts?.[RESOURCE_CHART_ID];
          alignResourceRank(node, rankIndex, resources?.categories?.length || 0, resources,
            content.boxes?.[RESOURCE_CHART_ID]);
        }
        const totals = TRADE_TOTALS.find((item) => item.totals === id);
        if (totals) {
          const rows = content.charts?.[totals.chart]?.categories?.length || 0;
          // слайд: рамку поставила раскладка (slideContent.js tradeTotals),
          // строки там одной надписью (копии сбили бы метки exportSlide)
          if (content.boxes?.[id]) alignTradeTotals(node, rows, content.boxes[id]);
          else splitTradeTotals(node, id, totals.chart, rows, groupShift);
        }
        const below = TEXT_BELOW.find((item) => item.id === id);
        if (below) pushBelow(node, below.after, content, below.limit);
        const column = COLUMN_TOTALS.find((item) => item.id === id);
        if (column) {
          alignColumnTotal(
            node, column.chart, column.index, content,
            groupShift, content.boxes?.[column.chart],
            // слайд: рамку итога уже поставила раскладка (slideContent.js
            // columnTotals), здесь — только текст
            Boolean(layoutOverride && content.boxes?.[id])
          );
        }
      }
    }

    if (imageData && tag === 'pic') {
      const blip = node.getElementsByTagNameNS(NS.a, 'blip')[0];
      const rId = blip?.getAttributeNS(NS.r, 'embed');
      if (rId) onImage(rId, imageData, blip, node);

      // У картинки может быть векторный слой: PowerPoint рисует его, а не
      // растровый, и подменённая карта страны осталась бы невидимой под
      // мадагаскарским SVG. Слой снимается — остаётся растр (карта цифрового
      // блока, p2-Рисунок 58).
      if (blip) dropSvgLayer(blip);

      // картинка страны приходит уже кадрированной — обрезка шаблона снимается,
      // иначе PowerPoint покажет её кусок (srcRect подогнан под Мадагаскар)
      if (imageData.crop === null) {
        const srcRect = node.getElementsByTagNameNS(NS.a, 'srcRect')[0];
        if (srcRect) srcRect.parentNode.removeChild(srcRect);
      }
      // своя обрезка (карта слайда заполняет рамку без искажения, см.
      // slideContent.js): srcRect в тысячных долях процента, сразу за blip
      if (imageData.crop && blip) {
        let srcRect = node.getElementsByTagNameNS(NS.a, 'srcRect')[0];
        if (!srcRect) {
          srcRect = node.ownerDocument.createElementNS(NS.a, 'a:srcRect');
          blip.parentNode.insertBefore(srcRect, blip.nextSibling);
        }
        ['l', 't', 'r', 'b'].forEach((side) => {
          const value = Math.round((imageData.crop[side] || 0) * 100000);
          if (value) srcRect.setAttribute(side, String(value));
          else srcRect.removeAttribute(side);
        });
      }

      // Пропорции пришедшей картинки: объект вписывается в слот шаблона —
      // по ширине, а если холст выше слота, то по высоте, — оставаясь
      // в верхнем левом углу; рамка обнимает карту без пустого пространства
      // и не выходит за слот. Правило то же в вебе и fill_template.py.
      if (imageData.aspect) {
        const ext = node.getElementsByTagNameNS(NS.a, 'xfrm')[0]
          ?.getElementsByTagNameNS(NS.a, 'ext')[0];
        const cx = Number(ext?.getAttribute('cx'));
        const cy = Number(ext?.getAttribute('cy'));
        if (ext && cx) {
          let width = cx;
          let height = Math.round(cx / imageData.aspect);
          if (cy && height > cy) {
            height = cy;
            width = Math.round(cy * imageData.aspect);
          }
          ext.setAttribute('cx', String(width));
          ext.setAttribute('cy', String(height));
        }
      }
    }

    if (chartData && tag === 'graphicFrame') {
      const graphicData = node.getElementsByTagNameNS(NS.a, 'graphicData')[0];
      let rId = null;
      if (graphicData) {
        Array.from(graphicData.getElementsByTagName('*')).some((sub) => {
          rId = sub.getAttributeNS(NS.r, 'id');
          return Boolean(rId);
        });
      }
      // рамка страны: по ней же выгрузка двигает саму фигуру,
      // и по ней веб считает правила диаграммы
      if (rId) onChart(rId, chartData, content.boxes?.[id] || elementBox(id), id);
      // структура ВВП остаётся нативным treemap PowerPoint: setChart уже
      // заменил его chartEx-данные данными страны, раскладку рисует сам
      // PowerPoint — как у графика долга
    }
    if (content.onFilledNode && node.parentNode) content.onFilledNode(node, id);
  });
};

// Свой лист 1 выгружаемой страны (layout.sheet1Variants): пока идёт её
// выгрузка, объекты листа 1 берутся с её слайда — подгонка (места, выноски,
// итоги) считает от её раскладки, а не от общего листа 1.
let variantElements = null;
// префиксы листов, у которых у страны свой слайд: «p1-» (Гамбия), «p2-» (Эритрея)
let variantPrefixes = new Set();

// Объект макета по id. Пока выгружается страна со своим листом 1, объекты
// листа 1 берутся только с её слайда: фигуры общего листа, которых у неё
// нет, не годятся в ориентиры (иначе подпись уехала бы к чужому блоку).
const layoutElement = (id) => {
  if (layoutOverride) return layoutOverride.elements.get(id) || null;
  if (variantElements && variantPrefixes.has(id.slice(0, 3))) return variantElements.get(id) || null;
  return layout.sheets
    .flatMap((sheet) => sheet.elements)
    .find((element) => element.id === id) || null;
};

// Рамка объекта из макета: по ней считаются раскладка легенды
// и позиции надписей мест в блоке «Ресурсы».
const elementBox = (id) => layoutElement(id)?.box || null;

// рамка страны важнее макетной: по ней выгрузка ставит саму диаграмму,
// и по ней же веб считает полосы строк
const resourceChartBox = (override) => override || elementBox(RESOURCE_CHART_ID);

// Формат и кегль подписей полос в блоке «Ресурсы»: у данных страны их нет,
// а формат делений оси («5%») для оценки ширины «4,9%» не годится.
const RESOURCE_LABEL = (() => {
  const chart = layout.sheets
    .flatMap((sheet) => sheet.elements)
    .find((element) => element.id === RESOURCE_CHART_ID)?.chart;
  const labels = (chart?.series || [])
    .map((series) => series.labels)
    .find(Boolean);
  return {
    format: labels?.numFmt || chart?.axis?.valFormat || null,
    font: labels?.font?.sz || 8,
  };
})();

// Ручная рамка области построения из макета (доли рамки графика).
const chartPlot = (id) => layoutElement(id)?.chart?.plot || null;

const chartAxis = (id) => layoutElement(id)?.chart?.axis || null;

// Ставит надпись места напротив своей полосы: строки делят область
// построения на равные полосы. Формула общая с веб-версией и fill_template.
const alignResourceRank = (node, index, rows, chart, override) => {
  const chartBox = resourceChartBox(override);
  if (!chartBox || !rows || index >= rows) return;
  const spPr = child(node, NS.p, 'spPr');
  const xfrm = spPr && child(spPr, NS.a, 'xfrm');
  const off = xfrm && child(xfrm, NS.a, 'off');
  const ext = xfrm && child(xfrm, NS.a, 'ext');
  if (!off || !ext) return;
  const [, chartY, , chartH] = chartBox;
  const band = (chartH - RESOURCE_PLOT.top - RESOURCE_PLOT.bottom) / rows;
  const centerPx = chartY + RESOURCE_PLOT.top + band * (index + 0.5);
  const height = Number(ext.getAttribute('cy'));
  off.setAttribute('y', String(Math.round(centerPx * EMU_PER_PX - height / 2)));
  pinToAxis(node, chart, override);
};

// Колонка мест стоит над осью X: правый край текста упирается в её конец.
// Текст в шаблоне выровнен по левому краю рамки — прижимаем вправо, иначе
// у страны с однозначными местами колонка уезжает от оси.
const pinToAxis = (node, chart, override) => {
  const chartBox = resourceChartBox(override);
  if (!chartBox) return;
  const spPr = child(node, NS.p, 'spPr');
  const xfrm = spPr && child(spPr, NS.a, 'xfrm');
  const off = xfrm && child(xfrm, NS.a, 'off');
  const ext = xfrm && child(xfrm, NS.a, 'ext');
  if (!off || !ext) return;
  const [chartX, , chartW] = chartBox;
  const textRight = rankColumnRight(chart, chartBox, {
    plotRight: RESOURCE_PLOT.right,
    plotLeft: RESOURCE_PLOT_LEFT,
    gap: RESOURCE_RANK_GAP,
    minGap: RESOURCE_RANK_MIN_GAP,
    labelFont: RESOURCE_LABEL.font,
    labelFormat: chart.labelNumFmt || RESOURCE_LABEL.format,
  });
  const rightPx = (textRight ?? chartX + chartW - RESOURCE_PLOT.right) + RESOURCE_RANK_PAD;
  off.setAttribute('x', String(Math.round(rightPx * EMU_PER_PX - Number(ext.getAttribute('cx')))));

  Array.from(node.getElementsByTagNameNS(NS.a, 'p')).forEach((paragraph) => {
    let props = child(paragraph, NS.a, 'pPr');
    if (!props) {
      props = paragraph.ownerDocument.createElementNS(NS.a, 'a:pPr');
      paragraph.insertBefore(props, paragraph.firstChild);
    }
    props.setAttribute('algn', 'r');
  });
};

// Подпись опускается под заголовок, если тот занял больше одной строки:
// в шаблоне блоки стоят впритык под однострочный заголовок Мадагаскара.
const pushBelow = (node, anchorId, content, limitId) => {
  const box = elementBox(anchorId);
  const element = layoutElement(anchorId);
  const run = element?.text?.paragraphs?.[0]?.runs?.[0];
  if (!box || !run) return;

  const paragraphs = content.text?.[anchorId]
    || (element.text?.paragraphs || []).map((paragraph) => (paragraph.runs || [])
      .map((item) => item.t || ''));
  const text = paragraphs
    .flat()
    .map((item) => (typeof item === 'string' ? item : item?.t || ''))
    .join('');
  if (textLines(text, box[2], run.sz, run.b) < 2) return;

  const spPr = child(node, NS.p, 'spPr');
  const xfrm = spPr && child(spPr, NS.a, 'xfrm');
  const off = xfrm && child(xfrm, NS.a, 'off');
  const ext = xfrm && child(xfrm, NS.a, 'ext');
  if (!off) return;
  const lines = textLines(text, box[2], run.sz, run.b);
  let shift = (lines - 1) * (run.sz || 0) * 1.2;

  // ниже верхней границы области построения подпись не опускается:
  // иначе она ложится на столбцы соседнего графика
  const limitBox = limitId && elementBox(limitId);
  const limitPlot = limitId && chartPlot(limitId);
  if (limitBox && limitPlot && ext) {
    const top = limitBox[1] + (limitPlot.y || 0) * limitBox[3];
    const bottom = (Number(off.getAttribute('y')) + Number(ext.getAttribute('cy'))) / EMU_PER_PX;
    shift = Math.max(Math.min(shift, top - bottom), 0);
  }
  off.setAttribute('y', String(Math.round(Number(off.getAttribute('y')) + shift * EMU_PER_PX)));
};

// Подпись-итог встаёт над вершиной своего столбца: в шаблоне блок стоит
// на высоте столбцов Мадагаскара, и у страны с другим рационом цифра
// оказывается внутри столбца.
// groupShift — перевод координат группы (подпись блока слайда живёт в
// группе блока); chartBox — рамка графика из данных, если блок переставлен.
const alignColumnTotal = (node, chartId, index, content,
  groupShift = { x: 0, y: 0, sx: 1, sy: 1 }, chartBox = null, placed = false) => {
  const box = chartBox || elementBox(chartId);
  const chartData = content.charts?.[chartId];
  if (!box || !chartData) return;
  // ось — та, по которой нарисован график: valAuto снимает границу шаблона
  const axis = chartAxis(chartId) || {};
  const drawn = {
    ...chartData, plot: chartPlot(chartId),
    axis: chartData.valAuto ? { ...axis, valMax: undefined } : axis,
  };
  const labels = COLUMN_TOTALS.filter((item) => item.chart === chartId)
    .sort((a, b) => a.index - b.index)
    .map((item) => {
      const element = layoutElement(item.id);
      if (!element) return null;
      const own = applyContent(element, content);
      return { ...own, text: columnTotalText(own.text) };
    });
  // На слайде — та же область построения, что рисует веб (webPlot): поле
  // под метки оси не уже, чем им нужно, правый край шаблонный. По ней же
  // подписи стоят в вебе, и в новом шаблоне слайда она совпадает со
  // столбцами PowerPoint; подписи образца стоят левее столбцов.
  const plotted = chartId.startsWith('p1-') && drawn.plot && drawn.categories
    ? { ...drawn, plot: webPlot({ ...drawn, font: layoutElement(chartId)?.chart?.font }, box) }
    : drawn;
  const position = columnTotalPositions(plotted, box, labels, COLUMN_TOTAL_GAP)[index];
  if (!position) return;

  const spPr = child(node, NS.p, 'spPr');
  const xfrm = spPr && child(spPr, NS.a, 'xfrm');
  const off = xfrm && child(xfrm, NS.a, 'off');
  const ext = xfrm && child(xfrm, NS.a, 'ext');
  if (!off || !ext) return;

  if (!placed) {
    const [left, top, width, height] = position;
    const x = left * EMU_PER_PX;
    const y = top * EMU_PER_PX;
    off.setAttribute('x', String(Math.round((x - groupShift.x) / groupShift.sx)));
    off.setAttribute('y', String(Math.round((y - groupShift.y) / groupShift.sy)));
    ext.setAttribute('cx', String(Math.round(width * EMU_PER_PX / groupShift.sx)));
    ext.setAttribute('cy', String(Math.round(height * EMU_PER_PX / groupShift.sy)));
  }

  // текст в шаблоне прижат влево, и подпись вставала не по центру столбца
  const txBody = child(node, NS.p, 'txBody');
  if (!txBody) return;
  setParagraphs(txBody, labels[index].text.paragraphs.map((paragraph) => paragraph.runs));
  const bodyPr = child(txBody, NS.a, 'bodyPr');
  if (bodyPr) {
    ['lIns', 'rIns', 'tIns', 'bIns'].forEach((key) => bodyPr.setAttribute(key, '0'));
    bodyPr.setAttribute('wrap', 'none');
    bodyPr.setAttribute('anchor', 't');
  }
  children(txBody, NS.a, 'p').forEach((paragraph) => {
    let props = child(paragraph, NS.a, 'pPr');
    if (!props) {
      props = paragraph.ownerDocument.createElementNS(NS.a, 'a:pPr');
      paragraph.insertBefore(props, paragraph.firstChild);
    }
    props.setAttribute('algn', 'ctr');
  });
};

// Отбивки абзаца – по схеме a:pPr первыми (до bu*, tabLst, defRPr): у слайда
// Гамбии pPr развёрнут, и в конце PowerPoint их молча отбрасывал.
// lineSpacing – точный интервал в EMU-пунктах (null – без интервала).
const setTradeSpacing = (paragraph, lineSpacing) => {
  const doc = paragraph.ownerDocument;
  let props = child(paragraph, NS.a, 'pPr');
  if (!props) {
    props = doc.createElementNS(NS.a, 'a:pPr');
    paragraph.insertBefore(props, paragraph.firstChild);
  }
  ['lnSpc', 'spcBef', 'spcAft'].forEach((name) => {
    children(props, NS.a, name).forEach((old) => props.removeChild(old));
  });
  const first = props.firstChild;
  const insert = (name, val) => {
    const spacing = doc.createElementNS(NS.a, `a:${name}`);
    const points = doc.createElementNS(NS.a, 'a:spcPts');
    points.setAttribute('val', String(val));
    spacing.appendChild(points);
    props.insertBefore(spacing, first);
  };
  if (lineSpacing != null) insert('lnSpc', lineSpacing);
  insert('spcBef', 0);
  insert('spcAft', 0);
  return props;
};

// Колонка объёмов на слайде: рамку из контента (slideContent.js tradeTotals)
// ставит общий путь рамок с пересчётом в координаты группы, здесь – только
// шаг строки по полосам графика.
const alignTradeTotals = (node, rows, placed) => {
  const txBody = child(node, NS.p, 'txBody');
  if (!rows || !txBody) return;
  const band = placed[3] / rows;
  // текст прижимаем к верху: строка занимает ровно полосу
  const bodyPr = child(txBody, NS.a, 'bodyPr');
  if (bodyPr) {
    bodyPr.setAttribute('anchor', 't');
    bodyPr.setAttribute('tIns', '0');
    bodyPr.setAttribute('bIns', '0');
    // у Египта объёмы пятизначные, а правый бокс в шаблоне с переносом:
    // «9 980» разваливалось на «998» и «0» в соседних строках
    bodyPr.setAttribute('wrap', 'none');
  }
  children(txBody, NS.a, 'p').forEach((paragraph) => {
    setTradeSpacing(paragraph, Math.round(band * 75));
  });
};

const ALIGN_ATTR = { left: 'l', right: 'r', center: 'ctr', justify: 'just' };

// Колонка объёмов листа: строка – своя надпись высотой в полосу графика,
// число по центру полосы и выровнено, как в вебе (SheetText rowPitch:
// flex-строка, align-items: center; выравнивание – из абзацев макета).
// Одна надпись с точным lnSpc в полосы не попадала: PowerPoint округляет
// интервал до целого pt (12,41 → 12) и ставит базовую линию на ~3/4 строки
// (Гвинея-Бисау: +19 px). У экспорта algn="r" задан lstStyle шаблона, веб
// его не видит – и PowerPoint заводил выноску на четырёхзначные числа.
const splitTradeTotals = (node, totalsId, chartId, rows, groupShift) => {
  const box = elementBox(chartId);
  const plot = chartPlot(chartId);
  const spPr = child(node, NS.p, 'spPr');
  const xfrm = spPr && child(spPr, NS.a, 'xfrm');
  const txBody = child(node, NS.p, 'txBody');
  if (!rows || !box || !plot || !xfrm || !child(xfrm, NS.a, 'off') || !txBody) return;
  const doc = node.ownerDocument;
  // полосы – в координатах фигуры (группа блока может быть сдвинута)
  const [, chartY, , chartH] = box;
  const top = ((chartY + (plot.y || 0) * chartH) * EMU_PER_PX - groupShift.y) / groupShift.sy;
  const band = ((plot.h || 1) * chartH * EMU_PER_PX) / groupShift.sy / rows;

  const bodyPr = child(txBody, NS.a, 'bodyPr');
  if (bodyPr) {
    bodyPr.setAttribute('anchor', 'ctr');
    bodyPr.setAttribute('tIns', '0');
    bodyPr.setAttribute('bIns', '0');
    // у Египта объёмы пятизначные: «9 980» не рвётся
    bodyPr.setAttribute('wrap', 'none');
    // spAutoFit ужал бы рамку под строку – число ушло бы к верху полосы
    ['spAutoFit', 'normAutofit'].forEach((name) => {
      children(bodyPr, NS.a, name).forEach((fit) => {
        bodyPr.replaceChild(doc.createElementNS(NS.a, 'a:noAutofit'), fit);
      });
    });
  }
  const align = ALIGN_ATTR[layoutElement(totalsId)?.text?.paragraphs?.[0]?.align];
  const paragraphs = children(txBody, NS.a, 'p');
  paragraphs.forEach((paragraph) => {
    const props = setTradeSpacing(paragraph, null);
    if (align) props.setAttribute('algn', align);
  });

  const place = (shape, row) => {
    const shapeXfrm = child(child(shape, NS.p, 'spPr'), NS.a, 'xfrm');
    child(shapeXfrm, NS.a, 'off').setAttribute('y', String(Math.round(top + band * row)));
    const ext = child(shapeXfrm, NS.a, 'ext');
    if (ext) ext.setAttribute('cy', String(Math.round(band)));
    const body = child(shape, NS.p, 'txBody');
    children(body, NS.a, 'p').forEach((paragraph, index) => {
      if (index !== row) body.removeChild(paragraph);
    });
  };
  const count = Math.min(rows, paragraphs.length);
  const props = node.getElementsByTagNameNS(NS.p, 'cNvPr')[0];
  const name = props?.getAttribute('name') || 'total';
  const nextId = nextShapeId(doc);
  let previous = node;
  for (let row = 1; row < count; row += 1) {
    const copy = node.cloneNode(true);
    const copyProps = copy.getElementsByTagNameNS(NS.p, 'cNvPr')[0];
    if (copyProps) {
      copyProps.setAttribute('id', String(nextId()));
      // makeId не спутает копию с колонкой
      copyProps.setAttribute('name', `${name}_row${row + 1}`);
      children(copyProps, NS.a, 'extLst').forEach((old) => copyProps.removeChild(old));
    }
    place(copy, row);
    previous.parentNode.insertBefore(copy, previous.nextSibling);
    previous = copy;
  }
  place(node, 0);
};

const parse = (xml) => new DOMParser().parseFromString(xml, 'application/xml');
const serialize = (doc) => new XMLSerializer().serializeToString(doc);

// В выгрузке остаются только листы страны: слайд шаблона вне PAGES —
// не контент, поэтому его удаляем из пакета.
// PowerPoint строг к ссылкам, поэтому вычищаем всё: сам слайд, его rels,
// заметки, запись в презентации, связь и объявление типа содержимого.
const keepOnlyPages = async (zip, pages) => {
  const presPath = 'ppt/presentation.xml';
  const presRelsPath = 'ppt/_rels/presentation.xml.rels';

  const presDoc = parse(await zip.file(presPath).async('string'));
  const presRels = parse(await zip.file(presRelsPath).async('string'));
  const types = parse(await zip.file('[Content_Types].xml').async('string'));

  const sldIdLst = presDoc.getElementsByTagNameNS(NS.p, 'sldIdLst')[0];
  const slideIds = children(sldIdLst, NS.p, 'sldId');
  const relById = {};
  Array.from(presRels.getElementsByTagName('Relationship')).forEach((rel) => {
    relById[rel.getAttribute('Id')] = rel;
  });

  const dropPart = (path) => {
    zip.remove(path);
    const dir = path.slice(0, path.lastIndexOf('/'));
    const file = path.slice(path.lastIndexOf('/') + 1);
    zip.remove(`${dir}/_rels/${file}.rels`);
    Array.from(types.getElementsByTagNameNS(types.documentElement.namespaceURI, 'Override')).forEach((node) => {
      if (node.getAttribute('PartName') === `/${path}`) node.parentNode.removeChild(node);
    });
  };

  for (let index = 0; index < slideIds.length; index += 1) {
    if (pages.includes(index + 1)) continue;

    const rId = slideIds[index].getAttributeNS(NS.r, 'id');
    const rel = relById[rId];
    if (!rel) continue;
    const target = (rel.getAttribute('Target') || '').replace('../', '');
    const slidePath = target.startsWith('ppt/') ? target : `ppt/${target}`;

    // заметки этого слайда больше ни на что не ссылаются — уходят вместе с ним
    const relsFile = zip.file(`ppt/slides/_rels/${slidePath.split('/').pop()}.rels`);
    if (relsFile) {
      const slideRels = parse(await relsFile.async('string'));
      Array.from(slideRels.getElementsByTagName('Relationship')).forEach((node) => {
        const to = node.getAttribute('Target') || '';
        if (to.includes('notesSlide')) dropPart(`ppt/${to.replace('../', '')}`);
      });
    }

    dropPart(slidePath);
    rel.parentNode.removeChild(rel);
    sldIdLst.removeChild(slideIds[index]);
  }

  // оставшиеся слайды — в порядке страниц: свой лист 1 страны может стоять
  // в шаблоне где угодно, а в выгрузке он первый
  pages
    .map((number) => slideIds[number - 1])
    .filter(Boolean)
    .forEach((node) => sldIdLst.appendChild(node));

  zip.file(presPath, serialize(presDoc));
  zip.file(presRelsPath, serialize(presRels));
  zip.file('[Content_Types].xml', serialize(types));
};

// Части слайдов в порядке показа: sldIdLst → связь → файл. Номера слайдов
// в макете порядковые, и по ним нельзя собирать имя части.
const slidePartsInOrder = async (zip) => {
  const presDoc = parse(await zip.file('ppt/presentation.xml').async('string'));
  const presRels = parse(await zip.file('ppt/_rels/presentation.xml.rels').async('string'));
  const targets = {};
  Array.from(presRels.getElementsByTagName('Relationship')).forEach((rel) => {
    targets[rel.getAttribute('Id')] = rel.getAttribute('Target') || '';
  });
  const sldIdLst = presDoc.getElementsByTagNameNS(NS.p, 'sldIdLst')[0];
  return children(sldIdLst, NS.p, 'sldId').map((sld) => {
    const target = targets[sld.getAttributeNS(NS.r, 'id')] || '';
    return target.startsWith('/') ? target.slice(1) : `ppt/${target}`;
  });
};

// Карта rId → путь к части (диаграмме) для конкретного слайда.
const relsMap = (doc) => {
  const map = {};
  Array.from(doc.getElementsByTagName('Relationship')).forEach((rel) => {
    const target = rel.getAttribute('Target') || '';
    map[rel.getAttribute('Id')] = target.replace('../', 'ppt/');
  });
  return map;
};

// Тексты листа рядом с кольцом, на которые не ложатся его подписи (как
// pieAvoid в Sheet.jsx): непустые текстовые фигуры страницы диаграммы с
// рамками страны.
const pieAvoid = (id, box, content) => {
  if (!id || !box) return [];
  const prefix = id.slice(0, id.indexOf('-') + 1);
  const hidden = content.hidden instanceof Set ? content.hidden : new Set(content.hidden || []);
  let elements;
  if (layoutOverride) elements = Array.from(layoutOverride.elements.values());
  else if (variantElements && variantPrefixes.has(prefix)) elements = Array.from(variantElements.values());
  else elements = layout.sheets.flatMap((sheet) => sheet.elements);
  const runsText = (paragraphs) => (Array.isArray(paragraphs) ? paragraphs : [])
    .map((paragraph) => {
      const runs = Array.isArray(paragraph) ? paragraph : (paragraph?.runs || []);
      return runs.map((run) => (run && typeof run === 'object' ? run.t || '' : String(run ?? ''))).join('');
    })
    .join(' ');
  const others = elements
    .filter((element) => (layoutOverride?.template || element.id.startsWith(prefix)) && element.id !== id
      && element.kind === 'text' && !hidden.has(element.id))
    .map((element) => {
      const own = content.text?.[element.id];
      let text = '';
      if (own !== undefined && own !== null) text = runsText(own);
      else if (element.structural) {
        text = (element.text?.paragraphs || [])
          .map((paragraph) => (paragraph.runs || []).map((run) => run.t || '').join('')).join(' ');
      }
      return { box: content.boxes?.[element.id] || element.box, text };
    });
  return pieAvoidRects(box, others);
};

// Подстановка контента в один слайд пакета: тексты, рамки, скрытие по id,
// диаграммы и картинки. Так заполняются листы дашборда и слайд.
const appendNativeLegendItems = (doc, spTree, edit) => {
  if (!shouldDrawSlideLegend(edit.id, edit.data)) return;
  const legend = edit.data?.nativeLegendItems;
  if (!legend?.items?.length || !edit.box) return;
  const ids = Array.from(doc.getElementsByTagNameNS(NS.p, 'cNvPr'))
    .map((node) => Number(node.getAttribute('id'))).filter(Number.isFinite);
  let nextId = Math.max(0, ...ids) + 1;
  const [x, y, w, h] = edit.box;
  const box = legend.box;
  const left = x + w * box.x;
  const top = y + h * box.y;
  const width = w * box.w;
  const height = h * box.h;
  const rows = Math.ceil(legend.items.length / legend.columns);
  const rowHeight = height / rows;
  const lineCounts = legend.columns === 1 ? legend.items.map(item => item.lines?.length || 1) : null;
  const lineHeight = lineCounts ? height / lineCounts.reduce((sum, count) => sum + count, 0) : rowHeight;
  let nextRowTop = top;
  const fontSize = legend.font?.sz || 6.19;
  const marker = fontSize * .65;
  const gap = fontSize * .2;
  const split = legend.split || .5;
  const columnWidths = legend.columnWidths || (legend.columns === 2
    ? [split, 1 - split] : Array(legend.columns).fill(1 / legend.columns));
  const emu = (rect) => Object.fromEntries(Object.entries(rect)
    .map(([key, value]) => [key, value * EMU_PER_PX]));
  legend.items.forEach((item, index) => {
    const column = Math.floor(index / rows);
    const row = index % rows;
    const columnLeft = left + width * columnWidths.slice(0, column).reduce((sum, part) => sum + part, 0);
    const columnWidth = width * columnWidths[column] - gap;
    const rowTop = lineCounts ? nextRowTop : top + row * rowHeight;
    const itemHeight = lineCounts ? lineHeight * lineCounts[index] : rowHeight;
    nextRowTop += itemHeight;
    const name = `${edit.id}_native_legend_${index + 1}`;
    spTree.appendChild(createRectShape(doc, nextId++, `${name}_icon`, emu({
      x: columnLeft, y: rowTop + (itemHeight - marker) / 2, w: marker, h: marker,
    }), item.color || '#000000'));
    spTree.appendChild(createTextShape(doc, nextId++, `${name}_text`, emu({
      x: columnLeft + marker + gap, y: rowTop,
      w: columnWidth - marker - gap, h: itemHeight,
    }), item.lines || [item.name], { color: legend.font?.color || '#000000', fontSize, anchor: 'ctr', lineHeight: 1 }));
  });
};

const SVG_DRAWING_NS = 'http://schemas.microsoft.com/office/drawing/2016/SVG/main';
const IMAGE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';

const mapRaster = async (data) => {
  const img = new Image();
  img.src = data.url;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(data.width * 2);
  canvas.height = Math.round(data.height * 2);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('Не удалось создать PNG для карты.');
  return new Uint8Array(await png.arrayBuffer());
};

const addMapMedia = (zip, relationships, stem, extension, data) => {
  const matches = Array.from(relationships.getElementsByTagNameNS(PACKAGE_REL_NS, 'Relationship'));
  const ids = new Set(matches.map(item => item.getAttribute('Id')));
  let number = matches.length + 1;
  while (ids.has('rId' + number) || zip.file('ppt/media/' + stem + '-' + number + '.' + extension)) {
    number += 1;
  }
  const id = 'rId' + number;
  const name = stem + '-' + number + '.' + extension;
  const relation = relationships.createElementNS(PACKAGE_REL_NS, 'Relationship');
  relation.setAttribute('Id', id);
  relation.setAttribute('Type', IMAGE_REL);
  relation.setAttribute('Target', '../media/' + name);
  relationships.documentElement.appendChild(relation);
  zip.file('ppt/media/' + name, data);
  return id;
};

const appendMapLabels = (picture, data) => {
  if (!data.mapLabels?.length) return;
  const transform = child(child(picture, NS.p, 'spPr'), NS.a, 'xfrm');
  const off = child(transform, NS.a, 'off');
  const extent = child(transform, NS.a, 'ext');
  const left = Number(off.getAttribute('x'));
  const top = Number(off.getAttribute('y'));
  const scaleX = Number(extent.getAttribute('cx')) / data.width;
  const scaleY = Number(extent.getAttribute('cy')) / data.height;
  const doc = picture.ownerDocument;
  const nextId = nextShapeId(doc);
  const abovePicture = picture.nextSibling;
  for (const { text, box: [x1, y1, x2, y2], size, color } of data.mapLabels) {
    const box = { x: left + x1 * scaleX, y: top + y1 * scaleY, w: (x2 - x1) * scaleX, h: (y2 - y1) * scaleY };
    const shape = createTextShape(doc, nextId(), 'Карта – ' + text, box, [text], {
      color, fontSize: size * scaleY / EMU_PER_PX, align: 'ctr', anchor: 'ctr', lineHeight: 1,
    });
    picture.parentNode.insertBefore(shape, abovePicture);
  }
};

const embedMapSnapshot = async (zip, relationships, slidePath, { data, blip, rId }) => {
  const stem = slidePath.split('/').pop().replace(/\.xml$/, '') + '-world-map-' + rId;
  let png;
  if (data.svg) png = await mapRaster(data);
  else {
    const response = await fetch(data.url);
    if (!response.ok) throw new Error('Не удалось открыть снимок карты.');
    png = new Uint8Array(await response.arrayBuffer());
  }
  blip.setAttributeNS(NS.r, 'r:embed', addMapMedia(zip, relationships, stem, 'png', png));
  if (!data.svg) return;

  // PNG is the picture fallback. PowerPoint uses the attached SVG when supported.
  const svgId = addMapMedia(zip, relationships, stem, 'svg', data.svg);
  const doc = blip.ownerDocument;
  const list = child(blip, NS.a, 'extLst') || blip.appendChild(doc.createElementNS(NS.a, 'a:extLst'));
  const ext = doc.createElementNS(NS.a, 'a:ext');
  ext.setAttribute('uri', SVG_BLIP_URI);
  const vector = doc.createElementNS(SVG_DRAWING_NS, 'asvg:svgBlip');
  vector.setAttributeNS(NS.r, 'r:embed', svgId);
  ext.appendChild(vector);
  list.appendChild(ext);

  const typePart = '[Content_Types].xml';
  const types = parse(await zip.file(typePart).async('string'));
  const typeNs = types.documentElement.namespaceURI;
  if (!children(types.documentElement, typeNs, 'Default').some(type => type.getAttribute('Extension') === 'svg')) {
    const svgType = types.createElementNS(typeNs, 'Default');
    svgType.setAttribute('Extension', 'svg');
    svgType.setAttribute('ContentType', 'image/svg+xml');
    const before = child(types.documentElement, typeNs, 'Override') || null;
    types.documentElement.insertBefore(svgType, before);
    zip.file(typePart, serialize(types));
  }
};

const fillSlidePart = async (zip, slidePath, prefix, content) => {
  const slideFile = slidePath && zip.file(slidePath);
  if (!slideFile) return;

  const doc = parse(await slideFile.async('string'));
  const relsPath = `ppt/slides/_rels/${slidePath.split('/').pop()}.rels`;
  const relsDoc = parse(await zip.file(relsPath).async('string'));
  const rels = relsMap(relsDoc);
  const spTree = doc.getElementsByTagNameNS(NS.p, 'spTree')[0];
  const nodes = Array.from(spTree.childNodes).filter(
    (n) => n.nodeType === 1 && n.localName !== 'nvGrpSpPr' && n.localName !== 'grpSpPr'
  );

  // диаграммы лежат отдельными частями — правим их после обхода слайда
  const chartEdits = [];
  const imageEdits = [];
  walk(nodes, prefix, {}, content, (rId, data, box, id) => {
    const target = rels[rId];
    if (target) chartEdits.push({ target, data, box, id });
  }, (rId, data, blip, picture) => {
    const target = rels[rId];
    if (target) imageEdits.push({ target, rId, data, blip, picture });
  }, (href) => {
    const relationships = Array.from(relsDoc.getElementsByTagName('Relationship'));
    // Клонированные абзацы могут ссылаться на одну связь шаблона.
    // Подбираем связь по адресу, чтобы новая ссылка не меняла чужую.
    const identical = relationships.find(node => node.getAttribute('Type') === HYPERLINK_REL
      && node.getAttribute('TargetMode') === 'External' && node.getAttribute('Target') === href);
    if (identical) return identical.getAttribute('Id');

    const used = new Set(relationships.map((node) => node.getAttribute('Id')));
    let next = relationships.length + 1;
    while (used.has(`rId${next}`)) next += 1;
    const created = relsDoc.createElementNS(PACKAGE_REL_NS, 'Relationship');
    created.setAttribute('Id', `rId${next}`);
    created.setAttribute('Type', HYPERLINK_REL);
    created.setAttribute('Target', href);
    created.setAttribute('TargetMode', 'External');
    relsDoc.documentElement.appendChild(created);
    return `rId${next}`;
  });

  for (const edit of chartEdits) {
    const chartFile = zip.file(edit.target);
    if (!chartFile) continue;
    const chartDoc = parse(await chartFile.async('string'));
    if (edit.data) {
      setChart(chartDoc, edit.data, edit.box, edit.id, pieAvoid(edit.id, edit.box, content));
      if (typeof edit.data.nativeTitle === 'string') {
        const title = chartDoc.getElementsByTagNameNS(NS.c, 'title')[0];
        if (title) Array.from(title.getElementsByTagNameNS(NS.a, 't')).forEach((node, index) => {
          node.textContent = index === 0 ? edit.data.nativeTitle : '';
        });
      }
      await attachChartWorkbook(zip, edit.target, chartDoc, edit.data);
      appendNativeLegendItems(doc, spTree, edit);
    } else {
      blankChart(chartDoc);
    }
    zip.file(edit.target, serialize(chartDoc));
  }

  for (const edit of imageEdits) {
    if (edit.data.worldMap) {
      await embedMapSnapshot(zip, relsDoc, slidePath, edit);
      appendMapLabels(edit.picture, edit.data);
      continue;
    }
    const imageResponse = await fetch(edit.data.url);
    if (!imageResponse.ok) {
      throw new Error(`карта не найдена (${imageResponse.status})`);
    }
    zip.file(edit.target, new Uint8Array(await imageResponse.arrayBuffer()));
  }

  zip.file(slidePath, serialize(doc));
  zip.file(relsPath, serialize(relsDoc));
};

const templatePageContent = (country, page, templateCountry) => {
  const own = country.pageOverrides?.[page] || {};
  const toList = (value) => (value instanceof Set ? [...value] : value || []);
  return {
    text: { ...(country.text || {}), ...(own.text || {}) },
    charts: { ...(country.charts || {}), ...(own.charts || {}) },
    images: { ...(country.images || {}), ...(own.images || {}) },
    tables: { ...(country.tables || {}), ...(own.tables || {}) },
    boxes: { ...(own.boxes || {}) },
    hidden: new Set([...toList(country.hidden), ...toList(own.hidden)]),
    blankEmpty: country.code !== templateCountry,
    onNode: own.onNode || country.onNode,
    onFilledNode: own.onFilledNode || country.onFilledNode
      ? (node, id) => (own.onFilledNode || country.onFilledNode)(node, id, page)
      : undefined,
  };
};

// Расположение страниц шаблона и логические ключи данных независимы:
// p2-infra_map может физически стоять на первом листе нового шаблона.
const withTemplateLayout = async (targetLayout, fn) => {
  const ids = new Map();
  const all = [];
  (targetLayout.sheets || []).forEach((sheet, offset) => {
    const prefix = `p${sheet.index || offset + 1}-`;
    const counts = {};
    (sheet.elements || []).forEach((element) => {
      counts[element.name] = (counts[element.name] || 0) + 1;
      ids.set(`${prefix}|${element.name}|${element.nameIndex || counts[element.name]}`, element.id);
      all.push(element);
    });
  });
  const previous = layoutOverride;
  const context = {
    template: true,
    elements: new Map(all.map((element) => [element.id, element])),
    ids,
    page: null,
  };
  layoutOverride = context;
  try {
    return await fn(context);
  } finally {
    layoutOverride = previous;
  }
};

// Во втором шаблоне мозаики нарисованы фигурами. Старые ячейки заменяются
// новыми редактируемыми фигурами по данным выбранной страны.

const resolvePackagePart = (source, target) => {
  const parts = target.startsWith('/') ? [] : source.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
};

// Исходная диаграмма сохраняет совместимый ChartEx и собственные связи.
const editableTreemapDonor = async (zip) => {
  for (const slidePath of await slidePartsInOrder(zip)) {
    const doc = parse(await zip.file(slidePath).async('string'));
    const relsPath = slidePath.replace('/slides/', '/slides/_rels/') + '.rels';
    const relsFile = zip.file(relsPath);
    if (!relsFile) continue;
    const rels = parse(await relsFile.async('string'));
    for (const chart of Array.from(doc.getElementsByTagNameNS(NS.cx, 'chart'))) {
      const rid = chart.getAttributeNS(NS.r, 'id');
      const relation = Array.from(rels.getElementsByTagNameNS(PACKAGE_REL_NS, 'Relationship'))
        .find(node => node.getAttribute('Id') === rid);
      if (!relation || relation.getAttribute('TargetMode') === 'External') continue;
      const path = resolvePackagePart(slidePath, relation.getAttribute('Target'));
      const chartFile = zip.file(path);
      if (!chartFile) continue;
      const chartXml = await chartFile.async('string');
      const chartDoc = parse(chartXml);
      const series = chartDoc.getElementsByTagNameNS(NS.cx, 'series')[0];
      if (series?.getAttribute('layoutId') !== 'treemap') continue;
      let frame = chart;
      while (frame && frame.localName !== 'graphicFrame') frame = frame.parentNode;
      if (!frame) continue;
      const chartRelsPath = path.replace('/charts/', '/charts/_rels/') + '.rels';
      const chartRels = zip.file(chartRelsPath);
      if (!chartRels) throw new Error('Нет связей встроенной книги диаграммы-образца');
      const types = parse(await zip.file('[Content_Types].xml').async('string'));
      const type = Array.from(types.getElementsByTagNameNS(types.documentElement.namespaceURI, 'Override'))
        .find(node => node.getAttribute('PartName') === '/' + path)?.getAttribute('ContentType');
      if (!type) throw new Error('Нет типа содержимого диаграммы-образца');
      return { frame: serialize(frame), chart: chartXml, rels: await chartRels.async('string'),
        type, relationshipType: relation.getAttribute('Type') };
    }
  }
  throw new Error('В шаблоне нет редактируемой диаграммы Treemap с книгой Excel');
};

const fillManualTreemap = async (zip, slidePath, spec, content, donor) => {
  const data = content.charts?.[spec.id];
  const hidden = content.hidden.has(spec.id);
  if (!hidden && !Array.isArray(data?.nodes) && !content.blankEmpty && data !== null) return;
  const doc = parse(await zip.file(slidePath).async('string'));
  const tree = doc.getElementsByTagNameNS(NS.p, 'spTree')[0];
  const originalChildren = Array.from(tree.childNodes);
  const prefix = spec.namePrefix || spec.id.slice(spec.id.indexOf('-') + 1);
  const names = new Set([
    ...(spec.shapeNames || []),
    ...(spec.cellNames || []),
    ...(spec.labelNames || []),
    ...(spec.targetIds || []).map((id) => id.slice(id.indexOf('-') + 1)),
  ]);
  const old = Array.from(doc.getElementsByTagNameNS(NS.p, 'cNvPr'))
    .filter((node) => {
      const name = node.getAttribute('name') || '';
      return names.has(name) || name.startsWith(`${prefix}_cell_`) || name.startsWith(`${prefix}_label_`)
        || name.startsWith(`${prefix} cell `) || name.startsWith(`${prefix} label `);
    })
    .map((properties) => {
      let node = properties;
      while (node && !['sp', 'pic', 'cxnSp', 'graphicFrame'].includes(node.localName)) node = node.parentNode;
      return node;
    }).filter(Boolean);
  const tops = old.map((node) => {
    let top = node;
    while (top.parentNode && top.parentNode !== tree) top = top.parentNode;
    return top;
  });
  const first = Math.min(...tops.map((node) => originalChildren.indexOf(node)).filter((index) => index >= 0));
  old.forEach((node) => { if (node.parentNode) node.parentNode.removeChild(node); });
  const anchor = Number.isFinite(first)
    ? originalChildren.slice(first).find((node) => node.parentNode === tree) || null
    : null;
  if (!hidden && Array.isArray(data?.nodes) && spec.box?.length === 4) {
    if (!donor) throw new Error('Не найден образец редактируемой структуры экономики');
    const stem = 'editable_' + spec.id.replace(/[^a-z0-9_]/gi, '_');
    const chartPath = 'ppt/charts/' + stem + '.xml';
    const chartRelsPath = 'ppt/charts/_rels/' + stem + '.xml.rels';
    const chartDoc = parse(donor.chart);
    const chartData = { ...data, editableEconomy: true };
    setTreemap(chartDoc, chartData, spec.box);
    zip.file(chartPath, serialize(chartDoc));
    zip.file(chartRelsPath, donor.rels);
    await attachChartWorkbook(zip, chartPath, chartDoc, chartData);

    const relsPath = slidePath.replace('/slides/', '/slides/_rels/') + '.rels';
    const slideRels = parse(await zip.file(relsPath).async('string'));
    const relationships = Array.from(slideRels.getElementsByTagNameNS(PACKAGE_REL_NS, 'Relationship'));
    const lastId = Math.max(0, ...relationships.map(node => Number((node.getAttribute('Id') || '').replace(/^rId/, '')) || 0));
    const rid = 'rId' + (lastId + 1);
    const relation = slideRels.createElementNS(PACKAGE_REL_NS, 'Relationship');
    relation.setAttribute('Id', rid);
    relation.setAttribute('Type', donor.relationshipType);
    relation.setAttribute('Target', '../charts/' + stem + '.xml');
    slideRels.documentElement.appendChild(relation);
    zip.file(relsPath, serialize(slideRels));

    const frame = doc.importNode(parse(donor.frame).documentElement, true);
    const properties = frame.getElementsByTagNameNS(NS.p, 'cNvPr')[0];
    properties.setAttribute('id', String(nextShapeId(doc)()));
    properties.setAttribute('name', prefix);
    children(properties, NS.a, 'extLst').forEach(node => properties.removeChild(node));
    const nvPr = frame.getElementsByTagNameNS(NS.p, 'nvPr')[0];
    if (nvPr) children(nvPr, NS.p, 'extLst').forEach(node => nvPr.removeChild(node));
    const transform = child(frame, NS.p, 'xfrm');
    const offset = child(transform, NS.a, 'off');
    const extent = child(transform, NS.a, 'ext');
    const [left, top, width, height] = spec.box;
    offset.setAttribute('x', String(Math.round(left * EMU_PER_PX)));
    offset.setAttribute('y', String(Math.round(top * EMU_PER_PX)));
    extent.setAttribute('cx', String(Math.round(width * EMU_PER_PX)));
    extent.setAttribute('cy', String(Math.round(height * EMU_PER_PX)));
    frame.getElementsByTagNameNS(NS.cx, 'chart')[0].setAttributeNS(NS.r, 'r:id', rid);
    tree.insertBefore(frame, anchor);

    const types = parse(await zip.file('[Content_Types].xml').async('string'));
    const override = types.createElementNS(types.documentElement.namespaceURI, 'Override');
    override.setAttribute('PartName', '/' + chartPath);
    override.setAttribute('ContentType', donor.type);
    types.documentElement.appendChild(override);
    zip.file('[Content_Types].xml', serialize(types));
  }
  zip.file(slidePath, serialize(doc));
};

const appendSupplementalText = async (zip, slidePath, sheet) => {
  const supplements = (sheet.elements || []).filter(element => element.supplementalText);
  if (!supplements.length) return;
  const doc = parse(await zip.file(slidePath).async('string'));
  const tree = doc.getElementsByTagNameNS(NS.p, 'spTree')[0];
  const nextId = nextShapeId(doc);
  for (const element of supplements) {
    const shapes = Array.from(doc.getElementsByTagNameNS(NS.p, 'sp'));
    if (shapes.some(node => shapeName(node) === element.name)) continue;
    const donor = shapes.find(node => shapeName(node) === element.supplementalText.donorName);
    if (!donor) throw new Error(`Не найден стиль подписи ${element.name}`);
    const node = donor.cloneNode(true);
    const props = node.getElementsByTagNameNS(NS.p, 'cNvPr')[0];
    props.setAttribute('id', String(nextId()));
    props.setAttribute('name', element.name);
    children(props, NS.a, 'extLst').forEach(extra => props.removeChild(extra));
    const transform = child(child(node, NS.p, 'spPr'), NS.a, 'xfrm');
    const [x, y, width, height] = element.box;
    const off = child(transform, NS.a, 'off');
    const ext = child(transform, NS.a, 'ext');
    off.setAttribute('x', String(Math.round(x * EMU_PER_PX)));
    off.setAttribute('y', String(Math.round(y * EMU_PER_PX)));
    ext.setAttribute('cx', String(Math.round(width * EMU_PER_PX)));
    ext.setAttribute('cy', String(Math.round(height * EMU_PER_PX)));
    const body = child(node, NS.p, 'txBody');
    children(body, NS.a, 'p').slice(1).forEach(paragraph => body.removeChild(paragraph));
    const paragraph = child(body, NS.a, 'p');
    children(paragraph, NS.a, 'br').forEach(line => paragraph.removeChild(line));
    const style = element.text.paragraphs[0].runs[0];
    const runProps = Array.from(node.getElementsByTagNameNS(NS.a, 'rPr'));
    runProps.forEach(properties => {
      properties.setAttribute('i', style.i ? '1' : '0');
      properties.setAttribute('b', style.b ? '1' : '0');
      properties.setAttribute('sz', String(Math.round(style.sz * 75)));
    });
    const bodyPr = child(body, NS.a, 'bodyPr');
    ['lIns', 'tIns', 'rIns', 'bIns'].forEach((key, index) => bodyPr.setAttribute(key,
      String(Math.round(element.text.pad[index] * EMU_PER_PX))));
    bodyPr.setAttribute('wrap', element.text.wrap ? 'square' : 'none');
    tree.appendChild(node);
  }
  zip.file(slidePath, serialize(doc));
};

const addReviewNotes = async (zip, slidePath, text) => {
  const relsPath = `ppt/slides/_rels/${slidePath.split('/').pop()}.rels`;
  const rels = relsMap(parse(await zip.file(relsPath).async('string')));
  const path = Object.values(rels).find((target) => target.startsWith('ppt/notesSlides/'));
  const file = path && zip.file(path);
  if (!file) return;
  const doc = parse(await file.async('string'));
  const body = Array.from(doc.getElementsByTagNameNS(NS.p, 'sp')).find((shape) =>
    shape.getElementsByTagNameNS(NS.p, 'ph')[0]?.getAttribute('type') === 'body');
  const textBody = child(body, NS.p, 'txBody');
  if (!textBody) return;
  text.split('\n').forEach((line) => {
    const paragraph = appendElement(textBody, NS.a, 'a:p');
    const run = appendElement(paragraph, NS.a, 'a:r');
    appendElement(run, NS.a, 'a:t').textContent = line;
  });
  zip.file(path, serialize(doc));
};

const generatePresentation = async (zip) => {
  const path = 'docProps/core.xml';
  const file = zip.file(path);
  if (file) {
    const doc = parse(await file.async('string'));
    const namespace = 'http://purl.org/dc/elements/1.1/';
    const root = doc.documentElement;
    let author = root.getElementsByTagNameNS(namespace, 'creator')[0];
    if (!author) {
      author = doc.createElementNS(namespace, 'dc:creator');
      root.appendChild(author);
    }
    author.textContent = 'Artem Zubov';
    zip.file(path, serialize(doc));
  }
  return zip.generateAsync({ type: 'blob', mimeType: MIME, compression: 'DEFLATE' });
};

let templateExportQueue = Promise.resolve();

// Новый путь сохраняет все страницы целевого шаблона и его геометрию.
export const exportTemplate = (country, templateUrl, targetLayout, { templateCountry = 'GHA' } = {}) => {
  const run = async () => {
    const response = await fetch(templateUrl);
    if (!response.ok) throw new Error(`шаблон не найден (${response.status})`);
    const zip = await JSZip.loadAsync(await response.arrayBuffer());
    const parts = await slidePartsInOrder(zip);
    const treemapSource = targetLayout?.manualTreemaps?.length ? await editableTreemapDonor(zip) : null;
    const sheets = targetLayout?.sheets || [];
    if (!sheets.length || sheets.length !== parts.length) {
      throw new Error('число листов макета не совпадает с шаблоном');
    }
    await withTemplateLayout(targetLayout, async (context) => {
      for (const [offset, sheet] of sheets.entries()) {
        const page = sheet.index || offset + 1;
        const slidePath = parts[(sheet.slide || offset + 1) - 1];
        if (!slidePath) throw new Error(`лист ${page} отсутствует в шаблоне`);
        // Одинаковые ключи на разных страницах используют рамку своей страницы.
        context.page = page;
        context.elements = new Map((sheet.elements || []).map((element) => [element.id, element]));
        const content = templatePageContent(country, page, templateCountry);
        await appendSupplementalText(zip, slidePath, sheet);
        await fillSlidePart(zip, slidePath, `p${page}-`, content);
        if (country.reviewNotes?.[page]) await addReviewNotes(zip, slidePath, country.reviewNotes[page]);
        for (const spec of targetLayout.manualTreemaps || []) {
          if (spec.page === page) await fillManualTreemap(zip, slidePath, spec, content, treemapSource);
        }
      }
    });
    if (targetLayout.templateId === 'template_3') await removeOffSlideDrafts(zip);
    return generatePresentation(zip);
  };
  const result = templateExportQueue.then(run);
  templateExportQueue = result.catch(() => {});
  return result;
};

// pages – какие листы страны выгружать (по умолчанию PAGES; с листом 3 –
// SHEET3_PAGES).
export const exportSheet = async (country, templateUrl, { pages = PAGES } = {}) => {
  const response = await fetch(templateUrl);
  if (!response.ok) {
    throw new Error(`шаблон не найден (${response.status})`);
  }

  const zip = await JSZip.loadAsync(await response.arrayBuffer());
  const content = {
    text: country.text || {},
    charts: country.charts || {},
    images: country.images || {},
    // переопределения разметки из данных страны: рамки блоков и блоки,
    // снятые с листа (см. content.js)
    boxes: country.boxes || {},
    hidden: new Set(country.hidden || []),
    // значения строк таблиц карточек проектов
    tables: country.tables || {},
    // содержимое шаблона принадлежит только своей стране
    blankEmpty: country.code !== TEMPLATE_COUNTRY,
    // выгрузка слайда метит фигуры их id (exportSlide.js); листу не нужно
    onNode: country.onNode,
  };

  // Слайды страниц (номера в порядке показа): лист 1 — свой слайд страны,
  // если он есть в шаблоне (метка sheet1_<ISO>); лист 3 — вариант с числом
  // карточек проектов страны (выбирает импорт; выгружается, только если
  // попросили pages). Остальные слайды удаляются.
  const sheet1Variant = layout.sheet1Variants?.[country.code] || null;
  // свой лист 2 страны (метка sheet2_<ISO>, Эритрея) – так же
  const sheet2Variant = layout.sheet2Variants?.[country.code] || null;
  const pageSlides = {
    1: sheet1Variant?.slide ?? layout.sheets[0]?.slide ?? 1,
    2: sheet2Variant?.slide ?? layout.sheets[1]?.slide ?? 2,
  };
  const sheet3Variant = pages.includes(3)
    ? layout.sheet3Variants?.[String(country.sheet3 || 2)] || null
    : null;
  if (pages.includes(3)) pageSlides[3] = sheet3Variant?.slide ?? layout.sheets[2]?.slide ?? 3;
  const slideParts = await slidePartsInOrder(zip);
  // у варианта листа 3 свои карточки (p3-pr_3_table и дальше есть только
  // в вариантах на 3+ проекта) – объекты листа 3 берутся с его слайда
  const variants = [sheet1Variant, sheet2Variant, sheet3Variant].filter(Boolean);
  variantElements = variants.length
    ? new Map(variants.flatMap((variant) => variant.elements.map((element) => [element.id, element])))
    : null;
  variantPrefixes = new Set([sheet1Variant && 'p1-', sheet2Variant && 'p2-', sheet3Variant && 'p3-']
    .filter(Boolean));

  try {
    for (const page of pages) {
      const slidePath = slideParts[pageSlides[page] - 1];
      await fillSlidePart(zip, slidePath, `p${page}-`, content);
    }
    // «Структура экономики» — фигурами по раскладке веба, подписи по словам
    // (как на слайде; решение автора, 2026-10-22)
    const treemap = layoutElement(TREEMAP_ID);
    if (treemap && treemap.chart && content.charts?.[TREEMAP_ID]?.nodes) {
      await treemapShapes(zip, slideParts[pageSlides[1] - 1], {
        ...treemap.chart, nodes: content.charts[TREEMAP_ID].nodes, cellLabels: DASH_TREEMAP_LABELS,
      }, content.boxes?.[TREEMAP_ID] || treemap.box, TREEMAP_ID.slice(TREEMAP_ID.indexOf('-') + 1));
    }
  } finally {
    variantElements = null;
    variantPrefixes = new Set();
  }

  await keepOnlyPages(zip, pages.map((page) => pageSlides[page]));

  return generatePresentation(zip);
};

export const downloadSheet = async (country, templateUrl, fileName) => {
  const blob = await exportSheet(country, templateUrl);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName || `${country.name}_лист.pptx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

// --- для выгрузки слайда (exportSlide.js) ---------------------------------

// Выполнить fn, пока макет — слайдовый: элементы и id по именам фигур.
export const withLayout = async (elements, fn) => {
  const ids = new Map();
  const counts = {};
  elements.forEach((element) => {
    const prefix = element.id.split('-')[0];
    const key = `${prefix}-|${element.name}`;
    counts[key] = (counts[key] || 0) + 1;
    ids.set(`${key}|${element.nameIndex || counts[key]}`, element.id);
  });
  layoutOverride = { elements: new Map(elements.map((element) => [element.id, element])), ids };
  try {
    return await fn();
  } finally {
    layoutOverride = null;
  }
};

// id фигур слайда по тем же правилам, что при подстановке (makeId).
export const shapeIdsOf = (spTree, prefix) => {
  const ids = new Map();
  const seen = {};
  const visit = (nodes) => nodes.forEach((node, index) => {
    const tag = node.localName;
    if (tag === 'AlternateContent') {
      const choice = child(node, NS.mc, 'Choice');
      if (choice) visit(Array.from(choice.childNodes).filter((n) => n.nodeType === 1));
      return;
    }
    if (tag === 'grpSp') {
      visit(Array.from(node.childNodes).filter(
        (n) => n.nodeType === 1 && n.localName !== 'nvGrpSpPr' && n.localName !== 'grpSpPr'
      ));
      return;
    }
    if (!['sp', 'pic', 'cxnSp', 'graphicFrame'].includes(tag) || !hasXfrm(node)) return;
    ids.set(node, makeId(node, seen, prefix, index));
  });
  visit(Array.from(spTree.childNodes).filter(
    (n) => n.nodeType === 1 && n.localName !== 'nvGrpSpPr' && n.localName !== 'grpSpPr'
  ));
  return ids;
};

export {
  NS, MIME, EMU_PER_PX, parse, serialize, fillSlidePart, slidePartsInOrder, relsMap, child, children, blankNumberLevels,
};

