import JSZip from 'jszip';
import layout from '../data/sheet/layout.json';
import {
  RESOURCE_CHART_ID,
  RESOURCE_PLOT,
  RESOURCE_RANK_IDS,
  TEMPLATE_COUNTRY,
  TREEMAP_ID,
  TREEMAP_LEGACY_OVERLAYS,
} from './constants/constants';
import {
  layoutTreemap,
  niceScale,
  treemapCellPresentation,
  treemapGroupFontSize,
} from './sheetChart';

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

const PAGES = [1, 2];
const NO_WRAP_HEADER_IDS = new Set([
  'p1-TextBox 3638',
  'p1-TextBox 3657',
  'p1-TextBox 3663',
  'p1-TextBox 3646',
  'p1-TextBox 3668',
  'p1-TextBox 3642',
  'p1-TextBox 31',
  'p1-TextBox 24',
  'p1-TextBox 33',
  'p1-TextBox 35',
]);
const MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const PACKAGE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/package';
const BASE_WORKBOOK = 'ppt/embeddings/Microsoft_Excel_Worksheet.xlsx';
const EMU_PER_PX = 9525;
const TREEMAP_SHAPE_PREFIX = 'DashboardTreemap';

const children = (node, ns, name) =>
  Array.from(node.childNodes).filter(
    (child) => child.nodeType === 1 && child.namespaceURI === ns && child.localName === name
  );

const child = (node, ns, name) => children(node, ns, name)[0] || null;

// Геометрия объекта. Её отсутствие означает, что объект пропускается —
// так же, как при снятии макета, иначе разъедется нумерация.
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

const makeId = (node, seen, prefix, position) => {
  const key = `${prefix}${shapeName(node, position)}`;
  seen[key] = (seen[key] || 0) + 1;
  return seen[key] === 1 ? key : `${key}#${seen[key]}`;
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
  appendElement(fill, NS.a, 'a:srgbClr', { val: color.replace('#', '') });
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

  const origin = {
    x: Number(offset.getAttribute('x')),
    y: Number(offset.getAttribute('y')),
  };
  const size = {
    w: Number(extent.getAttribute('cx')),
    h: Number(extent.getAttribute('cy')),
  };
  if (![origin.x, origin.y, size.w, size.h].every(Number.isFinite)) return;

  Array.from(shapeTree.childNodes).forEach((node) => {
    if (node.nodeType !== 1 || node.localName !== 'sp') return;
    const properties = node.getElementsByTagNameNS(NS.p, 'cNvPr')[0];
    if (properties?.getAttribute('name')?.startsWith(TREEMAP_SHAPE_PREFIX)) {
      shapeTree.removeChild(node);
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
      ['Нет отраслевых данных'],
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

  shapes.forEach((shape) => shapeTree.insertBefore(shape, replaceTarget));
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

const setParagraphs = (txBody, paragraphs, onHyperlink) => {
  children(txBody, NS.a, 'p').forEach((paragraph, index) => {
    if (index >= paragraphs.length) return;
    const texts = paragraphs[index];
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
        if (value.href) {
          const runProperties = child(run, NS.a, 'rPr');
          const hyperlink = runProperties && child(runProperties, NS.a, 'hlinkClick');
          const rId = hyperlink?.getAttributeNS(NS.r, 'id');
          if (rId) onHyperlink(rId, value.href);
        }
      } else {
        paragraph.removeChild(run);
      }
    });
  });
};

// Каркас листа — рубрики, разделители, подвал. Размечен при разборе шаблона
// (scripts/extract_layout.py), здесь только читаем флаг.
const STRUCTURAL = new Set(
  layout.sheets
    .flatMap((sheet) => sheet.elements)
    .filter((element) => element.structural)
    .map((element) => element.id)
);

// Оформление чужих данных: выноски, стрелки, маркеры легенды у карты.
// Текста в них нет, поэтому очищать нечего — их убирают со слайда целиком.
// Определяем по макету: в XML у таких фигур есть пустой txBody, и по нему
// их не отличить от текстового блока, который нужно оставить пустым.
const DECORATION = new Set(
  layout.sheets
    .flatMap((sheet) => sheet.elements)
    .filter((element) => !element.structural && !element.text?.paragraphs?.length
      && element.kind !== 'chart' && element.kind !== 'image')
    .map((element) => element.id)
);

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

const setChartFormulas = (seriesNodes, data, sheetName = 'data') => {
  const categories = data.categories || [];
  const lastRow = Math.max(categories.length + 1, 2);
  const sheet = `'${sheetName.replace(/'/g, "''")}'`;

  seriesNodes.forEach((ser, index) => {
    const column = columnName(index + 2);
    const tx = child(ser, NS.c, 'tx');
    const txRef = tx && child(tx, NS.c, 'strRef');
    setFormula(txRef, `${sheet}!$${column}$1`);

    const cat = child(ser, NS.c, 'cat');
    const catRef = cat && (
      child(cat, NS.c, 'strRef')
      || child(cat, NS.c, 'numRef')
    );
    setFormula(catRef, `${sheet}!$A$2:$A$${lastRow}`);

    const val = child(ser, NS.c, 'val');
    const valRef = val && child(val, NS.c, 'numRef');
    setFormula(valRef, `${sheet}!$${column}$2:$${column}$${lastRow}`);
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

const setValueAxisScale = (doc, data) => {
  const values = chartScaleValues(doc, data);
  Array.from(doc.getElementsByTagNameNS(NS.c, 'valAx')).forEach((axis) => {
    const scaling = child(axis, NS.c, 'scaling');
    if (!scaling) return;

    const scale = niceScale(values, {
      valMin: numericAttribute(scaling, 'min'),
      valMax: numericAttribute(scaling, 'max'),
      valUnit: numericAttribute(axis, 'majorUnit'),
    });
    if (!scale) return;

    setNumericAttribute(scaling, 'min', scale.min);
    setNumericAttribute(scaling, 'max', scale.max);
    if (scale.ticks.length > 1) {
      setNumericAttribute(axis, 'majorUnit', scale.ticks[1] - scale.ticks[0]);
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

const upsertLabelDelete = (labels, index) => {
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

  // PowerPoint записывает скрытую подпись как минимальный dLbl: idx + delete.
  // Сочетание delete с оставшимся manualLayout из шаблона считается повреждением.
  Array.from(label.childNodes).forEach((node) => {
    if (!(node.nodeType === 1 && node.namespaceURI === NS.c && node.localName === 'idx')) {
      label.removeChild(node);
    }
  });
  const deleted = labels.ownerDocument.createElementNS(NS.c, 'c:delete');
  deleted.setAttribute('val', '1');
  label.appendChild(deleted);
};

const setLabelFormat = (labels, formatCode) => {
  if (!formatCode) return;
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

const syncDataLabels = (doc, seriesNodes, data) => {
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

    const seriesFormat = ser
      .getElementsByTagNameNS(NS.c, 'numCache')[0]
      ?.getElementsByTagNameNS(NS.c, 'formatCode')[0]
      ?.textContent;
    setLabelFormat(
      labels,
      seriesFormat && seriesFormat !== 'General' ? seriesFormat : axisFormat
    );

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
  if (node) node.textContent = formula;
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

const setTreemapColors = (series, nodes) => {
  children(series, NS.cx, 'dataPt').forEach((point) => series.removeChild(point));
  const before = Array.from(series.childNodes).find(
    (node) => node.nodeType === 1
      && node.namespaceURI === NS.cx
      && ['dataLabels', 'dataId', 'layoutPr', 'axisId', 'extLst'].includes(node.localName)
  ) || null;

  nodes.forEach((node, index) => {
    const color = String(node.color || '').replace('#', '').toUpperCase();
    if (!/^[0-9A-F]{6}$/.test(color)) return;

    const point = series.ownerDocument.createElementNS(NS.cx, 'cx:dataPt');
    point.setAttribute('idx', String(index));
    const shape = series.ownerDocument.createElementNS(NS.cx, 'cx:spPr');
    const fill = series.ownerDocument.createElementNS(NS.a, 'a:solidFill');
    const rgb = series.ownerDocument.createElementNS(NS.a, 'a:srgbClr');
    rgb.setAttribute('val', color);
    fill.appendChild(rgb);
    shape.appendChild(fill);
    point.appendChild(shape);
    series.insertBefore(point, before);
  });
};

const setTreemap = (doc, data) => {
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

  const leaves = nodes.map((node) => node.path[node.path.length - 1]);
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

  setTreemapColors(series, nodes);
  upsertCxLabels(series);

  const layout = child(series, NS.cx, 'layoutPr');
  const parentLayout = layout && child(layout, NS.cx, 'parentLabelLayout');
  // «overlapping» оставляем как есть: так помечена диаграмма долга, у которой
  // группу подписывает отдельная надпись на слайде. Остальным ставим полосу —
  // старые подписи Мадагаскара из шаблона удаляются, и без неё группы
  // остались бы без названий.
  if (parentLayout && parentLayout.getAttribute('val') !== 'overlapping') {
    parentLayout.setAttribute('val', 'banner');
  }
};

// Данные ряда: кэши пересоздаются, формулы указывают на новую встроенную книгу,
// шкала повторяет niceScale из веб-версии. Цвета и валидные ручные подписи
// остаются шаблонными.
const setChart = (doc, data) => {
  if (data.nodes) {
    setTreemap(doc, data);
    return;
  }

  const categories = data.categories;
  const seriesData = data.series || [];
  const seriesNodes = Array.from(doc.getElementsByTagNameNS(NS.c, 'ser'));

  if (seriesData.length > seriesNodes.length) {
    throw new Error(
      `в шаблоне ${seriesNodes.length} рядов, а в данных ${seriesData.length}; `
      + 'добавьте ряд в шаблон, чтобы экспорт не терял данные'
    );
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
        cat.getElementsByTagNameNS(NS.c, 'strCache')[0]
        || cat.getElementsByTagNameNS(NS.c, 'numCache')[0]
      );
      if (cache) fillCache(cache, categories);
    }
    if (next.name) {
      const tx = child(ser, NS.c, 'tx');
      const cache = tx && tx.getElementsByTagNameNS(NS.c, 'strCache')[0];
      if (cache) fillCache(cache, [next.name]);
      const direct = tx && child(tx, NS.c, 'v');
      if (direct) direct.textContent = next.name;
    }
  });

  const activeSeries = seriesNodes.slice(0, seriesData.length);
  setChartFormulas(activeSeries, data);
  setValueAxisScale(doc, data);
  syncDataLabels(doc, activeSeries, data);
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

const fillWorkbookSheet = (doc, data) => {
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

  const categories = data.categories || [];
  const series = data.series || [];
  const header = doc.createElementNS(NS.x, 'row');
  header.setAttribute('r', '1');
  header.appendChild(makeStringCell(doc, 'A1', 'Категория'));
  series.forEach((item, index) => {
    header.appendChild(makeStringCell(doc, `${columnName(index + 2)}1`, item.name || `Ряд ${index + 1}`));
  });
  sheetData.appendChild(header);

  categories.forEach((category, index) => {
    const rowNumber = index + 2;
    const row = doc.createElementNS(NS.x, 'row');
    row.setAttribute('r', String(rowNumber));
    row.appendChild(makeStringCell(doc, `A${rowNumber}`, category));
    series.forEach((item, seriesIndex) => {
      const value = item.values?.[index];
      if (value === null || value === undefined || Number.isNaN(value)) return;
      row.appendChild(makeNumberCell(
        doc,
        `${columnName(seriesIndex + 2)}${rowNumber}`,
        value
      ));
    });
    sheetData.appendChild(row);
  });

  const dimension = doc.getElementsByTagNameNS(NS.x, 'dimension')[0];
  if (dimension) {
    const lastColumn = columnName(Math.max(series.length + 1, 1));
    dimension.setAttribute('ref', `A1:${lastColumn}${Math.max(categories.length + 1, 1)}`);
  }
};

const makeChartWorkbook = async (zip, data) => {
  const base = zip.file(BASE_WORKBOOK);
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
  const sheetRel = Array.from(workbookRels.getElementsByTagName('Relationship'))
    .find((node) => node.getAttribute('Id') === sheetRid);
  if (!sheetRel) throw new Error('не найдена связь рабочего листа встроенной книги');
  const target = sheetRel.getAttribute('Target').replace(/^\/+/, '');
  const sheetPath = target.startsWith('xl/') ? target : `xl/${target}`;
  const sheetDoc = parse(await workbook.file(sheetPath).async('string'));
  fillWorkbookSheet(sheetDoc, data);

  workbook.file(workbookPath, serialize(workbookDoc));
  workbook.file(sheetPath, serialize(sheetDoc));
  return workbook.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
};

const attachChartWorkbook = async (zip, chartPath, chartDoc, data) => {
  const bytes = await makeChartWorkbook(zip, data);
  if (!bytes) return;

  const chartFile = chartPath.slice(chartPath.lastIndexOf('/') + 1);
  const chartStem = chartFile.replace(/\.xml$/i, '');
  const embeddingFile = `${chartStem}_data.xlsx`;
  const embeddingPath = `ppt/embeddings/${embeddingFile}`;
  zip.file(embeddingPath, bytes);

  const relsPath = `ppt/charts/_rels/${chartFile}.rels`;
  const relsFile = zip.file(relsPath);
  const externalData = chartDoc.getElementsByTagNameNS(NS.c, 'externalData')[0]
    || chartDoc.getElementsByTagNameNS(NS.cx, 'externalData')[0];
  if (!relsFile || !externalData) return;

  const relsDoc = parse(await relsFile.async('string'));
  const rId = externalData.getAttributeNS(NS.r, 'id');
  const relationship = Array.from(relsDoc.getElementsByTagName('Relationship'))
    .find((node) => node.getAttribute('Id') === rId);
  if (!relationship) return;

  relationship.setAttribute('Type', PACKAGE_REL);
  relationship.setAttribute('Target', `../embeddings/${embeddingFile}`);
  relationship.removeAttribute('TargetMode');
  zip.file(relsPath, serialize(relsDoc));
};

// Обход дерева фигур: тот же порядок и те же правила, что в fill_template.py.
const walk = (nodes, prefix, seen, content, onChart, onImage, onHyperlink) => {
  nodes.forEach((node, index) => {
    const tag = node.localName;

    if (tag === 'AlternateContent') {
      const choice = child(node, NS.mc, 'Choice');
      if (choice) {
        walk(Array.from(choice.childNodes).filter((n) => n.nodeType === 1),
          prefix, seen, content, onChart, onImage, onHyperlink);
      }
      return;
    }

    if (tag === 'grpSp') {
      if (!hasXfrm(node)) return;
      const kids = Array.from(node.childNodes).filter(
        (n) => n.nodeType === 1 && n.localName !== 'nvGrpSpPr' && n.localName !== 'grpSpPr'
      );
      walk(kids, prefix, seen, content, onChart, onImage, onHyperlink);
      return;
    }

    if (!['sp', 'pic', 'cxnSp', 'graphicFrame'].includes(tag)) return;
    if (!hasXfrm(node)) return;

    const id = makeId(node, seen, prefix, index);
    const hasFreshTreemap = Boolean(content.charts?.[TREEMAP_ID]?.nodes);
    if (hasFreshTreemap && TREEMAP_LEGACY_OVERLAYS.has(id)) {
      node.parentNode.removeChild(node);
      return;
    }

    const paragraphs = content.text?.[id];
    const chartData = content.charts?.[id];
    const imageData = content.images?.[id];

    // ничего своего для этого блока нет — оставляем его пустым
    if (content.blankEmpty && !STRUCTURAL.has(id)
      && !paragraphs && !chartData && !imageData) {
      if (blankNode(node, tag, DECORATION.has(id)) === 'chart') {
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

    if (paragraphs) {
      const txBody = child(node, NS.p, 'txBody');
      if (txBody) {
        setParagraphs(txBody, paragraphs, onHyperlink);
        if (NO_WRAP_HEADER_IDS.has(id)) {
          const bodyPr = child(txBody, NS.a, 'bodyPr');
          if (bodyPr) bodyPr.setAttribute('wrap', 'none');
        }
        const rankIndex = RESOURCE_RANK_IDS.indexOf(id);
        if (rankIndex !== -1) {
          const rows = content.charts?.[RESOURCE_CHART_ID]?.categories?.length || 0;
          alignResourceRank(node, rankIndex, rows);
        }
      }
    }

    if (imageData && tag === 'pic') {
      const blip = node.getElementsByTagNameNS(NS.a, 'blip')[0];
      const rId = blip?.getAttributeNS(NS.r, 'embed');
      if (rId) onImage(rId, imageData);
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
      if (rId) onChart(rId, chartData);
      if (id === TREEMAP_ID && chartData.nodes) {
        replaceTreemapWithShapes(node, chartData);
      }
    }
  });
};

// Рамка графика ресурсов из макета — по ней позиционируются надписи мест.
const RESOURCE_CHART_BOX = layout.sheets
  .flatMap((sheet) => sheet.elements)
  .find((element) => element.id === RESOURCE_CHART_ID)?.box || null;

// Ставит надпись места напротив своей полосы: строки делят область
// построения на равные полосы. Формула общая с веб-версией и fill_template.
const alignResourceRank = (node, index, rows) => {
  if (!RESOURCE_CHART_BOX || !rows || index >= rows) return;
  const spPr = child(node, NS.p, 'spPr');
  const xfrm = spPr && child(spPr, NS.a, 'xfrm');
  const off = xfrm && child(xfrm, NS.a, 'off');
  const ext = xfrm && child(xfrm, NS.a, 'ext');
  if (!off || !ext) return;
  const [, chartY, , chartH] = RESOURCE_CHART_BOX;
  const band = (chartH - RESOURCE_PLOT.top - RESOURCE_PLOT.bottom) / rows;
  const centerPx = chartY + RESOURCE_PLOT.top + band * (index + 0.5);
  const height = Number(ext.getAttribute('cy'));
  off.setAttribute('y', String(Math.round(centerPx * EMU_PER_PX - height / 2)));
};

const parse = (xml) => new DOMParser().parseFromString(xml, 'application/xml');
const serialize = (doc) => new XMLSerializer().serializeToString(doc);

// В выгрузке остаются только листы страны. Третий слайд шаблона —
// спецификация форматов блоков, а не контент, поэтому его удаляем из пакета.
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
    Array.from(types.getElementsByTagName('Override')).forEach((node) => {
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

  zip.file(presPath, serialize(presDoc));
  zip.file(presRelsPath, serialize(presRels));
  zip.file('[Content_Types].xml', serialize(types));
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

export const exportSheet = async (country, templateUrl) => {
  const response = await fetch(templateUrl);
  if (!response.ok) {
    throw new Error(`шаблон не найден (${response.status})`);
  }

  const zip = await JSZip.loadAsync(await response.arrayBuffer());
  const content = {
    text: country.text || {},
    charts: country.charts || {},
    images: country.images || {},
    // содержимое шаблона принадлежит только своей стране
    blankEmpty: country.code !== TEMPLATE_COUNTRY,
  };

  for (const page of PAGES) {
    const slidePath = `ppt/slides/slide${page}.xml`;
    const slideFile = zip.file(slidePath);
    if (!slideFile) continue;

    const doc = parse(await slideFile.async('string'));
    const relsPath = `ppt/slides/_rels/slide${page}.xml.rels`;
    const relsDoc = parse(await zip.file(relsPath).async('string'));
    const rels = relsMap(relsDoc);
    const spTree = doc.getElementsByTagNameNS(NS.p, 'spTree')[0];
    const nodes = Array.from(spTree.childNodes).filter(
      (n) => n.nodeType === 1 && n.localName !== 'nvGrpSpPr' && n.localName !== 'grpSpPr'
    );

    // диаграммы лежат отдельными частями — правим их после обхода слайда
    const chartEdits = [];
    const imageEdits = [];
    walk(nodes, `p${page}-`, {}, content, (rId, data) => {
      const target = rels[rId];
      if (target) chartEdits.push({ target, data });
    }, (rId, data) => {
      const target = rels[rId];
      if (target) imageEdits.push({ target, data });
    }, (rId, href) => {
      const relationship = Array.from(relsDoc.getElementsByTagName('Relationship'))
        .find((node) => node.getAttribute('Id') === rId);
      if (relationship) {
        relationship.setAttribute('Target', href);
        relationship.setAttribute('TargetMode', 'External');
      }
    });

    for (const edit of chartEdits) {
      const chartFile = zip.file(edit.target);
      if (!chartFile) continue;
      const chartDoc = parse(await chartFile.async('string'));
      if (edit.data) {
        setChart(chartDoc, edit.data);
        await attachChartWorkbook(zip, edit.target, chartDoc, edit.data);
      } else {
        blankChart(chartDoc);
      }
      zip.file(edit.target, serialize(chartDoc));
    }

    for (const edit of imageEdits) {
      const imageResponse = await fetch(edit.data.url);
      if (!imageResponse.ok) {
        throw new Error(`карта не найдена (${imageResponse.status})`);
      }
      zip.file(edit.target, new Uint8Array(await imageResponse.arrayBuffer()));
    }

    zip.file(slidePath, serialize(doc));
    zip.file(relsPath, serialize(relsDoc));
  }

  await keepOnlyPages(zip, PAGES);

  return zip.generateAsync({ type: 'blob', mimeType: MIME, compression: 'DEFLATE' });
};

export const downloadSheet = async (country, templateUrl) => {
  const blob = await exportSheet(country, templateUrl);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${country.name}_лист.pptx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
