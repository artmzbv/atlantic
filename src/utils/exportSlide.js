// Выгрузка слайда в PPTX прямо из браузера.
//
// Берётся шаблон слайда (public/slide/slide_1.pptx) и заполняется той же
// механикой, что листы дашборда (exportPptx.js, на время — со слайдовым
// макетом): заголовок, карта, направления, рубрики рядов, блоки шаблона
// слайда с данными страны. Что где стоит — ровно как в вебе: состав рядов,
// рамки и масштаб считает тот же код (slideRows.js, slideContent.js).
//
// Блоки дашборда в рядах (sheet:…) переносятся из выгрузки листа страны:
// там их тексты и графики уже заполнены данными страны и альтернативами.
// Их фигуры копируются в слайд вместе с частями (диаграммы с таблицами
// данных, картинки, ссылки), собираются в группу и вписываются в место
// ряда. Масштаб группы PowerPoint применяет только к рамкам фигур, поэтому
// кегль, поля надписей, отступы, линии, таблицы и легенды диаграмм
// ужимаются здесь же, а ссылки на тему оформления листа раскрываются в
// явные цвета и шрифт — у слайда тема своя. Сверено рендером PowerPoint.

import JSZip from 'jszip';
import {
  exportSheet, fillSlidePart, withLayout, slidePartsInOrder,
  NS, MIME, EMU_PER_PX, parse, serialize,
} from './exportPptx';
import {
  layoutTreemap, slidePieLegend, slidePieNeedsGrid, textWidth, treemapWordLabel,
} from './sheetChart';
import {
  DIRECTION_IDS, STR_ECON_TREEMAP, legendFloor, sideLegendWidth, slideChart, slideContent, slideSheet,
  missingBlocks,
} from './slideContent';
import { applyContent } from './content';
import {
  ROWS, RUBRIC_IDS, allSlideMembers, leftPlaces, leftRow, missingCharts, placeLayout, resolveSlide,
  rowHeader, rowPlaces, titleId, titleStyle, isSourceElement, SOURCE_MIN, LINK_COLOR,
} from './slideRows';
import { readCharts, readDirections, readMap } from './slideChoice';
import {
  directionLabel, langSuffix, slideLanguage, slideTemplates,
} from './slideLang';

// Графики, у которых легенда в выгрузке занимает всю высоту диаграммы и
// доходит до правого края. В шаблоне слайда рамка легенды населения ниже
// и уже: подписи из данных («Люди в возрасте 15-59 лет») переносятся в
// 2–3 строки, и четвёртый пункт — «Медианный возраст, лет (пр. ось)» —
// PowerPoint выбрасывал. В вебе легенда и так помещается вся.
const FULL_LEGEND_CHARTS = new Set(['p1-pop_chart']);

const XMLNS = 'http://www.w3.org/2000/xmlns/';
const PACKAGE_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';

// раскладка слайда — та же, что у веба (одинаковые блоки направлений)
const SLIDE_ELEMENTS = slideSheet().elements;
const elementById = new Map(SLIDE_ELEMENTS.map((element) => [element.id, element]));

const fetchZip = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`шаблон не найден (${response.status})`);
  return JSZip.loadAsync(await response.arrayBuffer());
};

// Кегль текста и подписей: sz у прогонов и стилей абзацев (в слайде и в
// частях диаграмм — там те же a:rPr / a:defRPr). Ужатый кегль берётся
// ещё на 2% меньше: рамки надписей PowerPoint подогнал под текст впритык
// («Энергетика» шире своего места на 0,0002 pt), а ширину строки мелким
// кеглем он считает не строго пропорционально — без запаса последняя
// буква или цифра уходила на вторую строку («Энергетик/а», «33/5/4»).
// На глаз 2% не видно.
const SIZED = new Set(['rPr', 'defRPr', 'endParaRPr']);
const TEXT_SLACK = 0.98;
const scaleSizes = (root, scale) => {
  if (scale >= 0.999) return;
  Array.from(root.getElementsByTagName('*')).forEach((node) => {
    if (node.namespaceURI !== NS.a || !SIZED.has(node.localName)) return;
    const size = Number(node.getAttribute('sz'));
    if (size) node.setAttribute('sz', String(Math.max(100, Math.floor(size * scale * TEXT_SLACK))));
  });
};

// Прочие длины, которые PowerPoint при масштабе группы тоже не трогает:
// поля надписей, отступы и интервалы абзацев, разрядка, толщина линий,
// маркеры. Без них ужатый текст переносится раньше, чем в вебе, где блок
// уменьшается целиком: поле 0,1″ съедает узкую рамку («Туриз/м»).
const INSETS = {
  lIns: 91440, rIns: 91440, tIns: 45720, bIns: 45720,
};
const CELL_MARGINS = {
  marL: 91440, marR: 91440, marT: 45720, marB: 45720,
};
const PARAGRAPH = /^(pPr|defPPr|lvl\dpPr)$/;
const scaleAttr = (node, name, scale, fallback, min = -Infinity) => {
  const raw = node.getAttribute(name);
  const value = raw === null || raw === '' ? fallback : Number(raw);
  if (value === undefined || Number.isNaN(value)) return;
  node.setAttribute(name, String(Math.max(min, Math.floor(value * scale))));
};
const scaleLengths = (root, scale) => {
  if (scale >= 0.999) return;
  Array.from(root.getElementsByTagName('*')).forEach((node) => {
    const name = node.localName;
    if (node.namespaceURI === NS.c) {
      if (name === 'size' && node.parentNode && node.parentNode.localName === 'marker') {
        scaleAttr(node, 'val', scale, undefined, 2);
      }
      return;
    }
    if (node.namespaceURI !== NS.a) return;
    if (name === 'bodyPr' && node.parentNode && node.parentNode.localName === 'txBody') {
      Object.entries(INSETS).forEach(([attr, def]) => scaleAttr(node, attr, scale, def));
    } else if (name === 'tcPr') {
      Object.entries(CELL_MARGINS).forEach(([attr, def]) => scaleAttr(node, attr, scale, def));
    } else if (PARAGRAPH.test(name)) {
      scaleAttr(node, 'marL', scale);
      scaleAttr(node, 'indent', scale);
    } else if (SIZED.has(name)) {
      scaleAttr(node, 'spc', scale);
    } else if (name === 'spcPts' || name === 'buSzPts') {
      scaleAttr(node, 'val', scale);
    } else if (name === 'tab') {
      scaleAttr(node, 'pos', scale);
    } else if (name === 'tr') {
      // Таблицу масштаб группы не трогает вовсе: PowerPoint ставит её
      // в пересчитанный угол, но ширины столбцов и высоты строк берёт
      // как есть — таблица островов вылезала на текст под ней.
      scaleAttr(node, 'h', scale);
    } else if (name === 'gridCol') {
      scaleAttr(node, 'w', scale);
    } else if (name === 'ln') {
      scaleAttr(node, 'w', scale);
    }
  });
};

const scaleAll = (root, scale) => {
  scaleSizes(root, scale);
  scaleLengths(root, scale);
};

// Легенда ужатой диаграммы. Значок и поля у пункта легенды PowerPoint не
// ужимает, и текст в той же доле ширины переносится чаще: пункты перестают
// влезать и пропадают. Особенно у линий — их значок, образец линии, около
// 22 pt при любом кегле: у населения пропадал «Медианный возраст», у темпов
// роста ВВП — «Африка».
//  - Боковой легенде отдаётся свободное поле до края диаграммы, легенде
//    линий над или под графиком — вся ширина.
//  - Если среди рядов есть линия, кегль легенды уменьшается так, чтобы её
//    текст занял ту же долю места рядом со значком, что на листе: в ряду
//    место делят все пункты, в столбик у каждого вся ширина легенды.
const LINE_KEY = 22;
const fitLegend = (doc, frameWidth, scale) => {
  const plot = doc.getElementsByTagNameNS(NS.c, 'plotArea')[0];
  const legend = doc.getElementsByTagNameNS(NS.c, 'legend')[0];
  const layout = legend && legend.getElementsByTagNameNS(NS.c, 'manualLayout')[0];
  if (!plot || !layout) return;
  const mode = layout.getElementsByTagNameNS(NS.c, 'xMode')[0];
  const x = layout.getElementsByTagNameNS(NS.c, 'x')[0];
  const w = layout.getElementsByTagNameNS(NS.c, 'w')[0];
  if (!mode || mode.getAttribute('val') !== 'edge' || !x || !w) return;
  const position = legend.getElementsByTagNameNS(NS.c, 'legendPos')[0];
  const side = position ? position.getAttribute('val') : 'r';
  const lines = Boolean(plot.getElementsByTagNameNS(NS.c, 'lineChart')[0]);
  const left = Number(x.getAttribute('val'));
  const width = Number(w.getAttribute('val'));
  let wider = width;
  if (side === 'r') {
    wider = Math.max(width, 1 - left);
  } else if (side === 'l') {
    wider = left + width;
    x.setAttribute('val', '0');
  } else if (lines) {
    wider = 1;
    x.setAttribute('val', '0');
  }
  w.setAttribute('val', String(wider));

  const font = legend.getElementsByTagNameNS(NS.a, 'defRPr')[0];
  const size = font ? Number(font.getAttribute('sz')) : 0;
  if (!lines || !size) return;
  const deleted = Array.from(legend.getElementsByTagNameNS(NS.c, 'legendEntry'))
    .filter((entry) => {
      const flag = entry.getElementsByTagNameNS(NS.c, 'delete')[0];
      return flag && flag.getAttribute('val') === '1';
    }).length;
  const count = plot.getElementsByTagNameNS(NS.c, 'ser').length - deleted;
  const keys = side === 't' || side === 'b' ? count * LINE_KEY : LINE_KEY;
  const before = width * (frameWidth / scale) - keys;
  const after = wider * frameWidth - keys;
  if (count < 2 || before <= 0 || after <= 0) return;
  const fitted = Math.floor((size / (scale * TEXT_SLACK)) * (after / before));
  if (fitted < size) font.setAttribute('sz', String(Math.max(100, fitted)));
};

// ---------------------------------------------------------- тема листа

// Тема оформления у слайда своя: шрифт Aptos вместо Arial, другие «второй
// тёмный» (tx2) и цвет ссылок, толще линии стилей. Фигуры и диаграммы
// листа, которые ссылаются на тему, взяли бы всё это у слайда: ссылки
// стали чёрными, рамка карты цифровой экономики — толстой. Поэтому в
// копиях ссылки на тему листа раскрываются в явные значения.
const CLR_MAP = {
  tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2',
};
const THEME_FONTS = { '+mn-lt': 'minor', '+mj-lt': 'major' };
const HLINK_COLOR_EXT = '{A12FA001-AC4F-418D-AE19-62706E023703}';
const HLINK_COLOR_NS = 'http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor';
const RUN_PROPS = new Set(['rPr', 'defRPr', 'endParaRPr']);
const FILLS = new Set(['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill']);
const AFTER_LATIN = new Set(['ea', 'cs', 'sym', 'hlinkClick', 'hlinkMouseOver', 'rtl', 'extLst']);
const AFTER_LINE = new Set(['effectLst', 'effectDag', 'scene3d', 'sp3d', 'extLst']);
const AFTER_TEXT = {
  c: new Set(['externalData', 'printSettings', 'userShapes', 'extLst']),
  cx: new Set(['clrMapOvr', 'fmtOvrs', 'printSettings', 'extLst']),
};

const elements = (node) => Array.from(node.childNodes).filter((item) => item.nodeType === 1);
const firstOf = (node, names) => elements(node).find((item) => names.has(item.localName)) || null;
const own = (node, ns, name) => elements(node)
  .find((item) => item.namespaceURI === ns && item.localName === name) || null;

const readTheme = async (zip) => {
  const path = zip.file('ppt/theme/theme1.xml')
    ? 'ppt/theme/theme1.xml'
    : Object.keys(zip.files).find((name) => /^ppt\/theme\/theme\d+\.xml$/.test(name));
  const doc = parse(await zip.file(path).async('string'));
  const colors = {};
  const scheme = doc.getElementsByTagNameNS(NS.a, 'clrScheme')[0];
  (scheme ? elements(scheme) : []).forEach((node) => {
    const [value] = elements(node);
    if (value) {
      colors[node.localName] = value.localName === 'sysClr'
        ? value.getAttribute('lastClr')
        : value.getAttribute('val');
    }
  });
  const lineList = doc.getElementsByTagNameNS(NS.a, 'lnStyleLst')[0];
  const fontOf = (name) => {
    const font = doc.getElementsByTagNameNS(NS.a, name)[0];
    const latin = font && font.getElementsByTagNameNS(NS.a, 'latin')[0];
    return (latin && latin.getAttribute('typeface')) || 'Arial';
  };
  return {
    colors,
    lines: lineList ? elements(lineList) : [],
    minor: fontOf('minorFont'),
    major: fontOf('majorFont'),
  };
};

// шрифт по умолчанию у свойств прогона, если свой не задан
const ensureLatin = (props, typeface) => {
  if (own(props, NS.a, 'latin')) return;
  const latin = props.ownerDocument.createElementNS(NS.a, 'a:latin');
  latin.setAttribute('typeface', typeface);
  props.insertBefore(latin, firstOf(props, AFTER_LATIN));
};

// Шрифт текста без своего шрифта — из списка стилей самой надписи.
const LEVELS = ['defPPr', ...Array.from({ length: 9 }, (_, index) => `lvl${index + 1}pPr`)];
const levelOf = (paragraph) => {
  const props = own(paragraph, NS.a, 'pPr');
  return Number((props && props.getAttribute('lvl')) || 0);
};
const defaultFont = (body, typeface) => {
  const doc = body.ownerDocument;
  const bodyPr = own(body, NS.a, 'bodyPr');
  let list = own(body, NS.a, 'lstStyle');
  if (!list) {
    list = doc.createElementNS(NS.a, 'a:lstStyle');
    body.insertBefore(list, bodyPr ? bodyPr.nextSibling : body.firstChild);
  }
  const used = new Set(elements(body).filter((item) => item.localName === 'p').map(levelOf));
  used.forEach((level) => {
    const name = LEVELS[level + 1];
    if (!name) return;
    let style = own(list, NS.a, name);
    if (!style) {
      style = doc.createElementNS(NS.a, `a:${name}`);
      const later = elements(list).find((item) => item.localName === 'extLst'
        || LEVELS.indexOf(item.localName) > LEVELS.indexOf(name)) || null;
      list.insertBefore(style, later);
    }
    let props = own(style, NS.a, 'defRPr');
    if (!props) {
      props = doc.createElementNS(NS.a, 'a:defRPr');
      style.insertBefore(props, own(style, NS.a, 'extLst'));
    }
    ensureLatin(props, typeface);
  });
};

// Ссылка красится своим цветом прогона (hlinkClr = tx), а не цветом ссылок
// темы слайда; прогону без цвета — цвет ссылок темы листа.
const keepLinkColor = (link, color) => {
  const doc = link.ownerDocument;
  const props = link.parentNode;
  if (!firstOf(props, FILLS) && color) {
    const fill = doc.createElementNS(NS.a, 'a:solidFill');
    const value = doc.createElementNS(NS.a, 'a:srgbClr');
    value.setAttribute('val', color);
    fill.appendChild(value);
    const line = own(props, NS.a, 'ln');
    props.insertBefore(fill, line ? line.nextSibling : props.firstChild);
  }
  let list = own(link, NS.a, 'extLst');
  if (!list) {
    list = doc.createElementNS(NS.a, 'a:extLst');
    link.appendChild(list);
  }
  if (elements(list).some((ext) => ext.getAttribute('uri') === HLINK_COLOR_EXT)) return;
  const ext = doc.createElementNS(NS.a, 'a:ext');
  ext.setAttribute('uri', HLINK_COLOR_EXT);
  const mode = doc.createElementNS(HLINK_COLOR_NS, 'ahyp:hlinkClr');
  mode.setAttribute('val', 'tx');
  ext.appendChild(mode);
  list.appendChild(ext);
};

// Линия из стиля фигуры (lnRef): толщина и вид — из темы листа.
const keepStyleLine = (shape, theme) => {
  const style = own(shape, NS.p, 'style');
  const ref = style && own(style, NS.a, 'lnRef');
  const index = ref ? Number(ref.getAttribute('idx')) : 0;
  const props = own(shape, NS.p, 'spPr');
  const themed = theme.lines[index - 1];
  if (!index || !props || !themed) return;
  const line = own(props, NS.a, 'ln');
  if (line) {
    if (!line.hasAttribute('w') && themed.hasAttribute('w')) line.setAttribute('w', themed.getAttribute('w'));
    return;
  }
  const doc = shape.ownerDocument;
  const copy = doc.importNode(themed, true);
  const [color] = elements(ref);
  Array.from(copy.getElementsByTagNameNS(NS.a, 'schemeClr'))
    .filter((node) => node.getAttribute('val') === 'phClr')
    .forEach((node) => {
      if (color) node.parentNode.replaceChild(color.cloneNode(true), node);
      else node.setAttribute('val', 'tx1');
    });
  props.insertBefore(copy, firstOf(props, AFTER_LINE));
};

// диаграмма: шрифт по умолчанию — в свойствах текста всей диаграммы
const chartFont = (doc, typeface) => {
  const space = doc.documentElement;
  if (!space || space.localName !== 'chartSpace') return;
  const ns = space.namespaceURI;
  const prefix = ns === NS.cx ? 'cx' : 'c';
  let text = own(space, ns, 'txPr');
  if (!text) {
    text = doc.createElementNS(ns, `${prefix}:txPr`);
    text.appendChild(doc.createElementNS(NS.a, 'a:bodyPr'));
    text.appendChild(doc.createElementNS(NS.a, 'a:lstStyle'));
    const paragraph = doc.createElementNS(NS.a, 'a:p');
    const props = doc.createElementNS(NS.a, 'a:pPr');
    props.appendChild(doc.createElementNS(NS.a, 'a:defRPr'));
    paragraph.appendChild(props);
    const end = doc.createElementNS(NS.a, 'a:endParaRPr');
    end.setAttribute('lang', 'ru-RU');
    paragraph.appendChild(end);
    text.appendChild(paragraph);
    space.insertBefore(text, firstOf(space, AFTER_TEXT[prefix]));
  }
  Array.from(text.getElementsByTagNameNS(NS.a, 'defRPr'))
    .forEach((props) => ensureLatin(props, typeface));
};

const retheme = (root, theme) => {
  const doc = root.ownerDocument || root;
  const all = () => Array.from(root.getElementsByTagName('*'));
  all().filter((node) => node.namespaceURI === NS.p && ['sp', 'cxnSp', 'pic'].includes(node.localName))
    .forEach((shape) => keepStyleLine(shape, theme));
  all().filter((node) => node.namespaceURI === NS.a && node.localName === 'hlinkClick'
    && RUN_PROPS.has(node.parentNode.localName))
    .forEach((link) => keepLinkColor(link, theme.colors.hlink));
  all().filter((node) => node.namespaceURI === NS.a && node.localName === 'schemeClr')
    .forEach((node) => {
      const name = node.getAttribute('val');
      const color = theme.colors[CLR_MAP[name] || name];
      if (!color) return;
      const value = doc.createElementNS(NS.a, 'a:srgbClr');
      value.setAttribute('val', color);
      while (node.firstChild) value.appendChild(node.firstChild);
      node.parentNode.replaceChild(value, node);
    });
  all().filter((node) => node.namespaceURI === NS.a && node.localName === 'latin')
    .forEach((node) => {
      const slot = THEME_FONTS[node.getAttribute('typeface')];
      if (slot) node.setAttribute('typeface', theme[slot]);
    });
  all().filter((node) => node.localName === 'txBody')
    .forEach((body) => defaultFont(body, theme.minor));
  if (!root.ownerDocument) chartFont(root, theme.minor);
};

// путь части относительно папки другой части («../charts/chart3.xml»)
const resolvePart = (fromDir, target) => {
  const parts = `${fromDir}/${target}`.split('/');
  const out = [];
  parts.forEach((part) => {
    if (!part || part === '.') return;
    if (part === '..') out.pop();
    else out.push(part);
  });
  return out.join('/');
};

const relativePart = (fromDir, path) => {
  const from = fromDir.split('/');
  const to = path.split('/');
  while (from.length && to.length && from[0] === to[0]) {
    from.shift();
    to.shift();
  }
  return [...from.map(() => '..'), ...to].join('/');
};

const dirOf = (path) => path.slice(0, path.lastIndexOf('/'));
const fileOf = (path) => path.slice(path.lastIndexOf('/') + 1);
const relsPathOf = (path) => `${dirOf(path)}/_rels/${fileOf(path)}.rels`;

// Перенос частей пакета листа в пакет слайда: часть копируется под новым
// именем вместе со своими связями (у диаграммы — таблица данных, стили,
// подписи-фигуры), типы содержимого — следом.
const makeCopier = async (src, dst) => {
  const theme = await readTheme(src);
  const srcTypes = parse(await src.file('[Content_Types].xml').async('string'));
  const dstTypes = parse(await dst.file('[Content_Types].xml').async('string'));
  const copied = new Map();
  let counter = 0;

  const ensureType = (srcPath, dstPath) => {
    const override = Array.from(srcTypes.getElementsByTagName('Override'))
      .find((node) => node.getAttribute('PartName') === `/${srcPath}`);
    if (override) {
      const node = dstTypes.createElementNS(dstTypes.documentElement.namespaceURI, 'Override');
      node.setAttribute('PartName', `/${dstPath}`);
      node.setAttribute('ContentType', override.getAttribute('ContentType'));
      dstTypes.documentElement.appendChild(node);
      return override.getAttribute('ContentType');
    }
    const extension = srcPath.slice(srcPath.lastIndexOf('.') + 1).toLowerCase();
    const has = Array.from(dstTypes.getElementsByTagName('Default'))
      .some((node) => (node.getAttribute('Extension') || '').toLowerCase() === extension);
    const def = Array.from(srcTypes.getElementsByTagName('Default'))
      .find((node) => (node.getAttribute('Extension') || '').toLowerCase() === extension);
    if (!has && def) {
      const node = dstTypes.createElementNS(dstTypes.documentElement.namespaceURI, 'Default');
      node.setAttribute('Extension', def.getAttribute('Extension'));
      node.setAttribute('ContentType', def.getAttribute('ContentType'));
      dstTypes.documentElement.appendChild(node);
    }
    return def ? def.getAttribute('ContentType') : '';
  };

  // fresh — своя копия части, даже если она уже скопирована: одна и та же
  // диаграмма дашборда бывает в двух блоках слайда («Туризм» и «Турпоток»),
  // а две рамки на одну часть диаграммы PowerPoint считает повреждением
  // файла; к тому же масштаб у блоков разный. Картинки делятся как раньше.
  const copyPart = async (srcPath, scale, fresh = false) => {
    if (!fresh && copied.has(srcPath)) return copied.get(srcPath);
    const file = src.file(srcPath);
    if (!file) return null;
    const dot = srcPath.lastIndexOf('.');
    let dstPath;
    do {
      counter += 1;
      dstPath = `${srcPath.slice(0, dot)}_s${counter}${srcPath.slice(dot)}`;
    } while (dst.file(dstPath));
    if (!copied.has(srcPath)) copied.set(srcPath, dstPath);

    const type = ensureType(srcPath, dstPath);
    if (/chart|drawingml/i.test(type) && /\.xml$/i.test(srcPath)) {
      const doc = parse(await file.async('string'));
      retheme(doc, theme);
      scaleAll(doc, scale);
      dst.file(dstPath, serialize(doc));
    } else {
      dst.file(dstPath, await file.async('uint8array'));
    }

    const relsFile = src.file(relsPathOf(srcPath));
    if (relsFile) {
      const rels = parse(await relsFile.async('string'));
      for (const rel of Array.from(rels.getElementsByTagName('Relationship'))) {
        if (rel.getAttribute('TargetMode') === 'External') continue;
        const target = resolvePart(dirOf(srcPath), rel.getAttribute('Target'));
        const moved = await copyPart(target, scale, fresh);
        if (moved) rel.setAttribute('Target', relativePart(dirOf(dstPath), moved));
      }
      dst.file(relsPathOf(dstPath), serialize(rels));
    }
    return dstPath;
  };

  // правка уже перенесённой части
  const edit = async (path, change) => {
    const file = dst.file(path);
    if (!file) return;
    const doc = parse(await file.async('string'));
    change(doc);
    dst.file(path, serialize(doc));
  };

  return {
    theme,
    copyPart,
    edit,
    save: () => dst.file('[Content_Types].xml', serialize(dstTypes)),
  };
};

const SHAPES = new Set(['sp', 'pic', 'cxnSp', 'graphicFrame', 'grpSp', 'AlternateContent']);

// Выгрузка листа метит фигуры тем id, под которым их заполняла. Заново
// считать id по готовому листу нельзя: снятые с листа фигуры (альтернативы
// других стран) из него уже удалены, и повторы имён нумеруются иначе —
// вместо графика «Добывающего сектора» бралась подпись из альтернативы
// Джибути.
const ID_MARK = 'data-slide-id';
const markIds = (node, id) => node.setAttribute(ID_MARK, id);

const ownChild = (node, ns, name) => Array.from(node.childNodes)
  .find((item) => item.nodeType === 1 && item.namespaceURI === ns && item.localName === name);

// Рамка фигуры или группы: a:off и a:ext её собственного a:xfrm.
const ownXfrm = (node) => {
  const props = ownChild(node, NS.p, 'spPr') || ownChild(node, NS.p, 'grpSpPr');
  const xfrm = props ? ownChild(props, NS.a, 'xfrm') : ownChild(node, NS.p, 'xfrm');
  return xfrm || null;
};

// Перекладка блока (slideRows.js, STACKS): группа или фигура сдвигается на
// [dx, dy] px листа. Внутри групп координаты свои — сдвиг пересчитывается
// масштабом групп-предков.
const applyMoves = (root, moves) => {
  if (!moves || !moves.size) return;
  const targets = [];
  [root, ...Array.from(root.getElementsByTagName('*'))].forEach((node) => {
    let name = null;
    if (node.localName === 'grpSp') {
      const nv = ownChild(node, NS.p, 'nvGrpSpPr');
      const cNvPr = nv && ownChild(nv, NS.p, 'cNvPr');
      name = cNvPr && cNvPr.getAttribute('name');
    } else if (node.getAttribute && node.getAttribute(ID_MARK)) {
      const id = node.getAttribute(ID_MARK);
      name = id.slice(id.indexOf('-') + 1);
    }
    if (name && moves.has(name)) targets.push([node, moves.get(name)]);
  });
  targets.forEach(([node, [dx, dy, dw, dh]]) => {
    let sx = 1;
    let sy = 1;
    for (let parent = node.parentNode; parent && parent.localName === 'grpSp'; parent = parent.parentNode) {
      const xfrm = ownXfrm(parent);
      const ext = xfrm && ownChild(xfrm, NS.a, 'ext');
      const chExt = xfrm && ownChild(xfrm, NS.a, 'chExt');
      if (ext && chExt && Number(chExt.getAttribute('cx')) && Number(chExt.getAttribute('cy'))) {
        sx *= Number(ext.getAttribute('cx')) / Number(chExt.getAttribute('cx'));
        sy *= Number(ext.getAttribute('cy')) / Number(chExt.getAttribute('cy'));
      }
    }
    const xfrm = ownXfrm(node);
    const off = xfrm && ownChild(xfrm, NS.a, 'off');
    if (!off) return;
    off.setAttribute('x', String(Math.round(Number(off.getAttribute('x')) + (dx * EMU_PER_PX) / sx)));
    off.setAttribute('y', String(Math.round(Number(off.getAttribute('y')) + (dy * EMU_PER_PX) / sy)));
    // сдвиг с размером ([dx, dy, dw, dh]): рамка тоже (alignSheet в slideRows.js)
    const ext = ownChild(xfrm, NS.a, 'ext');
    if (ext && (dw || dh)) {
      ext.setAttribute('cx', String(Math.max(1, Math.round(Number(ext.getAttribute('cx')) + ((dw || 0) * EMU_PER_PX) / sx))));
      ext.setAttribute('cy', String(Math.max(1, Math.round(Number(ext.getAttribute('cy')) + ((dh || 0) * EMU_PER_PX) / sy))));
    }
  });
};

// Рубрика дашборда — заголовком блока шаблона (как в вебе, slideRows.js):
// жирный чёрный, кегль до масштаба блока (scaleAll ужмёт его до шаблонного).
const restyleRubrics = (root, scale, titleIdOfBlock) => {
  const style = titleStyle();
  [root, ...Array.from(root.getElementsByTagName('*'))]
    .filter((node) => node.localName === 'sp' && (RUBRIC_IDS.has(node.getAttribute(ID_MARK))
      || (titleIdOfBlock && node.getAttribute(ID_MARK) === titleIdOfBlock)))
    .forEach((shape) => {
      // в одну строку: рамка плашки рассчитана на нежирный текст
      Array.from(shape.getElementsByTagNameNS(NS.a, 'bodyPr'))
        .forEach((body) => body.setAttribute('wrap', 'none'));
      Array.from(shape.getElementsByTagNameNS(NS.a, 'rPr')).forEach((props) => {
        props.setAttribute('sz', String(Math.round((style.sz / scale) * 75)));
        props.setAttribute('b', style.b ? '1' : '0');
        // бывшая ссылка в заголовке («Страна импортирует…») — без черты
        props.setAttribute('u', 'none');
        Array.from(props.childNodes)
          .filter((item) => item.nodeType === 1 && item.localName === 'solidFill')
          .forEach((item) => props.removeChild(item));
        const fill = props.ownerDocument.createElementNS(NS.a, 'a:solidFill');
        const color = props.ownerDocument.createElementNS(NS.a, 'a:srgbClr');
        color.setAttribute('val', String(style.color).replace('#', '').toUpperCase());
        fill.appendChild(color);
        props.insertBefore(fill, props.firstChild);
      });
    });
};

// Источник в блоке дашборда — не мельче 5 pt, как источники шаблона слайда
// (так же в вебе: placeView, SOURCE_MIN).
const SOURCE_TEXT = /^\s*(Источники?|Sources?)\s*:/;
// Итоговый кегль прогона (1/100 pt): свой, абзаца или стиля рамки по
// уровню абзаца (lstStyle) — у источников и подписей годов блоков дашборда
// кегль часто только в стиле рамки, и порог их не видел (4,0–4,2 pt).
const ownNode = (node, name) => node && Array.from(node.childNodes).find((item) => item.localName === name);
const runSize = (run) => {
  const own = Number(ownNode(run, 'rPr') && ownNode(run, 'rPr').getAttribute('sz')) || 0;
  if (own) return own;
  const paragraph = run.parentNode;
  const pPr = ownNode(paragraph, 'pPr');
  const def = Number(ownNode(pPr, 'defRPr') && ownNode(pPr, 'defRPr').getAttribute('sz')) || 0;
  if (def) return def;
  const body = paragraph && paragraph.parentNode;
  const level = Number(pPr && pPr.getAttribute('lvl')) || 0;
  const style = ownNode(ownNode(body, 'lstStyle'), `lvl${level + 1}pPr`);
  return Number(ownNode(style, 'defRPr') && ownNode(style, 'defRPr').getAttribute('sz')) || 0;
};
const setRunSize = (run, size) => {
  let props = ownNode(run, 'rPr');
  if (!props) {
    props = run.ownerDocument.createElementNS(NS.a, 'a:rPr');
    run.insertBefore(props, run.firstChild);
  }
  props.setAttribute('sz', String(size));
};

const floorSources = (root) => {
  [root, ...Array.from(root.getElementsByTagName('*'))]
    .filter((node) => node.localName === 'sp')
    .forEach((shape) => {
      const first = Array.from(shape.getElementsByTagNameNS(NS.a, 'p'))
        .map((paragraph) => Array.from(paragraph.getElementsByTagNameNS(NS.a, 't')).map((t) => t.textContent).join(''))
        .find((text) => text.trim());
      if (!first || !SOURCE_TEXT.test(first)) return;
      const min = Math.round(SOURCE_MIN * 75);
      Array.from(shape.getElementsByTagNameNS(NS.a, 'r')).forEach((run) => {
        const t = run.getElementsByTagNameNS(NS.a, 't')[0];
        if (!t || !t.textContent.trim()) return;
        const size = runSize(run);
        if (size && size < min) setRunSize(run, min);
      });
    });
};

// Блок дашборда: фигуры листа страны с нужными id — копиями, группой.
const copySheetBlock = async ({
  layout, dashDoc, dashRels, slideDoc, slideRels, copier, nextId,
}) => {
  const spTree = dashDoc.getElementsByTagNameNS(NS.p, 'spTree')[0];
  const idOf = new Map(Array.from(spTree.getElementsByTagName('*'))
    .filter((node) => node.hasAttribute(ID_MARK))
    .map((node) => [node, node.getAttribute(ID_MARK)]));
  const tops = Array.from(spTree.childNodes)
    .filter((node) => node.nodeType === 1 && SHAPES.has(node.localName));

  const picked = [];
  tops.forEach((top) => {
    const inside = [...idOf.entries()].filter(([node]) => node === top || top.contains(node));
    if (!inside.some(([, id]) => layout.ids.has(id))) return;
    // чужие фигуры внутри общей группы помечаются и вырезаются из копии
    inside.forEach(([node, id]) => {
      if (!layout.ids.has(id)) node.setAttribute('data-drop', '1');
    });
    const copy = top.cloneNode(true);
    inside.forEach(([node]) => node.removeAttribute('data-drop'));
    Array.from(copy.getElementsByTagName('*'))
      .filter((node) => node.getAttribute && node.getAttribute('data-drop'))
      .forEach((node) => node.parentNode.removeChild(node));
    applyMoves(copy, layout.moves);
    restyleRubrics(copy, layout.scale, layout.titleId);
    picked.push(copy);
  });
  if (!picked.length) return;

  // связи: диаграммы, картинки, ссылки — в пакет и связи слайда
  const relById = new Map(Array.from(dashRels.getElementsByTagName('Relationship'))
    .map((rel) => [rel.getAttribute('Id'), rel]));
  const used = new Set(Array.from(slideRels.getElementsByTagName('Relationship'))
    .map((rel) => rel.getAttribute('Id')));
  const remapped = new Map();
  const newRel = (type, target, external) => {
    let n = used.size + 1;
    while (used.has(`rId${n}`)) n += 1;
    const id = `rId${n}`;
    used.add(id);
    const rel = slideRels.createElementNS(PACKAGE_REL_NS, 'Relationship');
    rel.setAttribute('Id', id);
    rel.setAttribute('Type', type);
    rel.setAttribute('Target', target);
    if (external) rel.setAttribute('TargetMode', 'External');
    slideRels.documentElement.appendChild(rel);
    return id;
  };
  const remap = async (oldId) => {
    if (remapped.has(oldId)) return remapped.get(oldId);
    const rel = relById.get(oldId);
    if (!rel) return null;
    let id;
    if (rel.getAttribute('TargetMode') === 'External') {
      id = newRel(rel.getAttribute('Type'), rel.getAttribute('Target'), true);
    } else {
      // диаграмма — всегда своя копия (copyPart, fresh)
      const chart = /chart(ex)?$/i.test(rel.getAttribute('Type') || '');
      const moved = await copier.copyPart(
        resolvePart('ppt/slides', rel.getAttribute('Target')), layout.scale, chart,
      );
      if (!moved) return null;
      id = newRel(rel.getAttribute('Type'), relativePart('ppt/slides', moved), false);
    }
    remapped.set(oldId, id);
    return id;
  };

  const group = slideDoc.createElementNS(NS.p, 'p:grpSp');
  const nv = slideDoc.createElementNS(NS.p, 'p:nvGrpSpPr');
  const cNvPr = slideDoc.createElementNS(NS.p, 'p:cNvPr');
  cNvPr.setAttribute('id', String(nextId()));
  cNvPr.setAttribute('name', layout.item.key.replace(':', '_'));
  nv.appendChild(cNvPr);
  nv.appendChild(slideDoc.createElementNS(NS.p, 'p:cNvGrpSpPr'));
  nv.appendChild(slideDoc.createElementNS(NS.p, 'p:nvPr'));
  group.appendChild(nv);
  const grpPr = slideDoc.createElementNS(NS.p, 'p:grpSpPr');
  const xfrm = slideDoc.createElementNS(NS.a, 'a:xfrm');
  const put = (name, attrs) => {
    const node = slideDoc.createElementNS(NS.a, `a:${name}`);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(Math.round(value))));
    xfrm.appendChild(node);
  };
  const [bx, by, bw, bh] = layout.bbox;
  put('off', { x: layout.x * EMU_PER_PX, y: layout.y * EMU_PER_PX });
  put('ext', { cx: bw * layout.scale * EMU_PER_PX, cy: bh * layout.scale * EMU_PER_PX });
  put('chOff', { x: bx * EMU_PER_PX, y: by * EMU_PER_PX });
  put('chExt', { cx: bw * EMU_PER_PX, cy: bh * EMU_PER_PX });
  grpPr.appendChild(xfrm);
  group.appendChild(grpPr);

  for (const copy of picked) {
    const node = slideDoc.importNode(copy, true);
    for (const element of [node, ...Array.from(node.getElementsByTagName('*'))]) {
      if (element.removeAttribute) element.removeAttribute(ID_MARK);
      for (const attribute of Array.from(element.attributes || [])) {
        if (attribute.namespaceURI === NS.r) {
          const id = await remap(attribute.value);
          if (id) element.setAttributeNS(NS.r, attribute.name, id);
        }
      }
      if (element.localName === 'cNvPr' && element.namespaceURI === NS.p) {
        element.setAttribute('id', String(nextId()));
      }
    }
    retheme(node, copier.theme);
    scaleAll(node, layout.scale);
    floorSources(node);
    group.appendChild(node);
  }
  slideDoc.getElementsByTagNameNS(NS.p, 'spTree')[0].appendChild(group);

  // легенды — по ширине диаграммы на слайде
  if (layout.scale >= 0.999) return;
  const targetOf = new Map(Array.from(slideRels.getElementsByTagName('Relationship'))
    .map((rel) => [rel.getAttribute('Id'), rel.getAttribute('Target')]));
  const charts = Array.from(group.getElementsByTagNameNS(NS.c, 'chart'))
    .filter((chart) => chart.getAttributeNS(NS.r, 'id'));
  for (const chart of charts) {
    let frame = chart;
    while (frame && frame.localName !== 'graphicFrame') frame = frame.parentNode;
    const xfrm = frame && frame.getElementsByTagNameNS(NS.p, 'xfrm')[0];
    const ext = xfrm && xfrm.getElementsByTagNameNS(NS.a, 'ext')[0];
    const target = targetOf.get(chart.getAttributeNS(NS.r, 'id'));
    if (ext && target) {
      const frameWidth = (Number(ext.getAttribute('cx')) / 12700) * layout.scale;
      // eslint-disable-next-line no-await-in-loop
      await copier.edit(resolvePart('ppt/slides', target),
        (doc) => fitLegend(doc, frameWidth, layout.scale));
    }
  }
};

// Рамки групп и образцы за краем слайда. Блок шаблона слайда, поставленный
// в ряд, переезжает фигурами внутри своей группы, а рамка группы остаётся
// там, где в шаблоне стоял образец, — справа за краем слайда (энергетика у
// Алжира): в PowerPoint блок выделялся вместе с пустым местом за слайдом.
// Поэтому рамка каждой группы пересчитывается по её фигурам — рисунок не
// меняется, рамка обнимает блок. После этого из файла уходит только то,
// что целиком вне слайда (неиспользованные образцы цифровой экономики,
// энергетики, сельского хозяйства, добычи), и пустые группы.
const SHAPE_TAGS = new Set(['sp', 'pic', 'graphicFrame', 'grpSp', 'cxnSp']);
const elementsOf = (node) => Array.from(node.childNodes).filter((child) => child.nodeType === 1);
const isShape = (node) => SHAPE_TAGS.has(node.localName) || node.localName === 'AlternateContent';
const isEmptyGroup = (node) => node.localName === 'grpSp'
  && !elementsOf(node).some((child) => isShape(child) && !isEmptyGroup(child));
const frameOf = (node) => {
  let shape = node;
  if (node.localName === 'AlternateContent') {
    const choice = elementsOf(node).find((child) => child.localName === 'Choice');
    shape = choice && elementsOf(choice).find((child) => SHAPE_TAGS.has(child.localName));
    if (!shape) return null;
  }
  const props = elementsOf(shape).find((child) => ['spPr', 'grpSpPr', 'xfrm'].includes(child.localName));
  const xfrm = props && (props.localName === 'xfrm'
    ? props : elementsOf(props).find((child) => child.localName === 'xfrm'));
  const part = (name) => xfrm && elementsOf(xfrm).find((child) => child.localName === name);
  const off = part('off');
  const ext = part('ext');
  if (!off || !ext) return null;
  return {
    part,
    x: Number(off.getAttribute('x')),
    y: Number(off.getAttribute('y')),
    w: Number(ext.getAttribute('cx')),
    h: Number(ext.getAttribute('cy')),
  };
};
const tighten = (group) => {
  const kids = elementsOf(group).filter(isShape);
  kids.filter((child) => child.localName === 'grpSp').forEach(tighten);
  const own = frameOf(group);
  const frames = kids.map(frameOf).filter(Boolean);
  const chOff = own && own.part('chOff');
  const chExt = own && own.part('chExt');
  if (!frames.length || !chOff || !chExt) return;
  const childW = Number(chExt.getAttribute('cx'));
  const childH = Number(chExt.getAttribute('cy'));
  const minX = Math.min(...frames.map((frame) => frame.x));
  const minY = Math.min(...frames.map((frame) => frame.y));
  const width = Math.max(...frames.map((frame) => frame.x + frame.w)) - minX;
  const height = Math.max(...frames.map((frame) => frame.y + frame.h)) - minY;
  if (!childW || !childH || width <= 0 || height <= 0) return;
  const sx = own.w / childW;
  const sy = own.h / childH;
  const set = (node, name, value) => node.setAttribute(name, String(Math.round(value)));
  set(own.part('off'), 'x', own.x + (minX - Number(chOff.getAttribute('x'))) * sx);
  set(own.part('off'), 'y', own.y + (minY - Number(chOff.getAttribute('y'))) * sy);
  set(own.part('ext'), 'cx', width * sx);
  set(own.part('ext'), 'cy', height * sy);
  set(chOff, 'x', minX);
  set(chOff, 'y', minY);
  set(chExt, 'cx', width);
  set(chExt, 'cy', height);
};
// Перевод рамки из системы координат группы в систему её родителя
// (parent — такой же перевод выше, у верхних групп — сам слайд).
const childMapper = (frame, parent) => {
  const chOff = frame && frame.part('chOff');
  const chExt = frame && frame.part('chExt');
  const childW = chExt && Number(chExt.getAttribute('cx'));
  const childH = chExt && Number(chExt.getAttribute('cy'));
  if (!chOff || !childW || !childH) return null;
  const sx = frame.w / childW;
  const sy = frame.h / childH;
  const cx = Number(chOff.getAttribute('x'));
  const cy = Number(chOff.getAttribute('y'));
  return (rect) => parent({
    x: frame.x + (rect.x - cx) * sx, y: frame.y + (rect.y - cy) * sy, w: rect.w * sx, h: rect.h * sy,
  });
};
// Фигуры внутри групп, которые рисуются целиком за слайдом: часть образца,
// не поставленная в ряд. О группе судят по её фигурам, а не по рамке: рамка
// вложенной группы тоже могла остаться за краем, хотя фигуры на слайде
// (плитки энергетики Алжира). Группа уходит, только если опустела.
const prune = (group, toSlide, isOutside) => {
  const map = childMapper(frameOf(group), toSlide);
  if (!map) return;
  elementsOf(group).filter(isShape).forEach((child) => {
    if (child.localName === 'grpSp') {
      prune(child, map, isOutside);
      if (isEmptyGroup(child)) group.removeChild(child);
      return;
    }
    const frame = frameOf(child);
    if (frame && isOutside(map(frame))) group.removeChild(child);
  });
};
// Запасные плитки (госуслуги вместо 0 ЦОДов, соцсети вместо устаревшей
// плитки, «Готовят на загрязняющем топливе») встают на место чужой плитки
// поверх плашки блока. В шаблоне их группы лежат раньше плашки, и PowerPoint
// рисовал их под ней — у Бурунди на месте ЦОДов было пусто (в вебе они
// поверх). Группа запасной переносится в конец дерева фигур.
const ALT_GROUPS = new Set(['metrics_dpi', 'metrics_23', 'metrics_el_alt']);
const altsToFront = async (zip, slidePath) => {
  const doc = parse(await zip.file(slidePath).async('string'));
  const tree = doc.getElementsByTagNameNS(NS.p, 'spTree')[0];
  if (!tree) return;
  const groups = Array.from(tree.childNodes).filter((node) => node.localName === 'grpSp' && (() => {
    const props = node.getElementsByTagNameNS(NS.p, 'cNvPr')[0];
    return props && ALT_GROUPS.has(props.getAttribute('name'));
  })());
  if (!groups.length) return;
  groups.forEach((group) => tree.appendChild(group));
  zip.file(slidePath, serialize(doc));
};

const dropOffSlide = async (zip, slidePath) => {
  const presentation = parse(await zip.file('ppt/presentation.xml').async('string'));
  const size = presentation.getElementsByTagNameNS(NS.p, 'sldSz')[0];
  const slideW = Number(size?.getAttribute('cx')) || 0;
  const slideH = Number(size?.getAttribute('cy')) || 0;
  if (!slideW || !slideH) return;
  const doc = parse(await zip.file(slidePath).async('string'));
  const tree = doc.getElementsByTagNameNS(NS.p, 'spTree')[0];
  const isOutside = (rect) => rect.x >= slideW || rect.y >= slideH
    || rect.x + rect.w <= 0 || rect.y + rect.h <= 0;
  const groups = elementsOf(tree).filter((node) => node.localName === 'grpSp');
  groups.forEach((group) => prune(group, (rect) => rect, isOutside));
  groups.forEach(tighten);
  elementsOf(tree)
    .filter((node) => isShape(node)
      && (isEmptyGroup(node) || (frameOf(node) && isOutside(frameOf(node)))))
    .forEach((node) => tree.removeChild(node));
  zip.file(slidePath, serialize(doc));
};

export const exportSlide = async (country, content) => {
  const source = { ...country, ...content };
  const directions = readDirections(country.code);
  const missing = new Set([...missingBlocks(source), ...missingCharts(source)]);
  // ряды и левая колонка (графики вместо карты) — тем же правилом, что в вебе
  const { rows, left } = resolveSlide(directions, readCharts(country.code), readMap(country.code), missing);
  const base = slideContent(source, directions, { mapOff: Boolean(left) });

  // содержимое фигур слайда — как в вебе; плюс раскладка рядов
  const fill = {
    text: { ...base.text },
    charts: { ...base.charts },
    // картинки самого шаблона слайда (якоря, иконки) уже в пакете — заново
    // подставляется только карта страны
    images: Object.fromEntries(Object.entries(base.images)
      .filter(([, image]) => !String((image && image.url) || '').includes('/slide/'))),
    boxes: { ...base.boxes },
    hidden: new Set(base.hidden),
    tables: base.tables || {},
    blankEmpty: false,
    // id фигур метятся при заполнении: после него снятые фигуры удалены из
    // дерева, и пересчёт id по именам путал тёзок (food_info блока еды
    // становился food_info «Добывающего сектора»)
    onNode: markIds,
  };
  const placed = new Set();
  const fontScale = new Map();
  // источник ужатого блока: поля — с блоком, кегль — шаблона (isSourceElement)
  const sourceScale = new Map();
  const sheetBlocks = [];
  const cache = new Map();
  // блок на место: шаблонный — его фигуры переезжают, дашбордный — копией
  // из выгрузки листа (общий путь для рядов и мест слева)
  const placeBlock = (place, row) => {
    if (!place.key) return;
    const layout = placeLayout({
      place, row, country: source, sheetCache: cache, missing, context: { rows, left },
    });
    if (!layout) return;
    if (layout.source === 'sheet') {
      sheetBlocks.push(layout);
      return;
    }
    const title = titleId(layout);
    layout.ids.forEach((id) => {
      placed.add(id);
      if (layout.home) return;
      // рамка фигуры — с поправкой контента (среднее по Африке шире места,
      // место отодвинуто от «100%»), как в вебе: иначе вне своего ряда
      // поправка терялась
      // блок на три колонки — рамка после раскладки (spanLayout)
      const own = base.boxes[id] || elementById.get(id).box;
      const [x, y, w, h] = layout.remap ? layout.remap(id, own) : own;
      // заголовок ужатого блока — в размере и кегле шаблона (titleId)
      const keep = id === title;
      fill.boxes[id] = [
        layout.x + (x - layout.bbox[0]) * layout.scale,
        layout.y + (y - layout.bbox[1]) * layout.scale,
        keep ? w : w * layout.scale,
        keep ? h : h * layout.scale,
      ];
      if (layout.scale < 0.999 && !keep) {
        (layout.source === 'slide' && isSourceElement(elementById.get(id)) ? sourceScale : fontScale)
          .set(id, layout.scale);
      }
    });
  };
  rows.forEach((row) => {
    const header = rowHeader(row);
    if (header) {
      fill.text[header.id] = [[directionLabel(row.category)]];
      fill.boxes[header.id] = header.box;
    }
    rowPlaces(row, left).forEach((place) => placeBlock(place, row));
  });
  // места слева — вместо карты (её фигуры сняты в slideContent, mapOff)
  if (left) leftPlaces(left, rows).forEach((place) => placeBlock(place, leftRow(place.left, place.key)));
  allSlideMembers().forEach((id) => { if (!placed.has(id)) fill.hidden.add(id); });
  ROWS.forEach((row, index) => { if (row.header && index >= rows.length) fill.hidden.add(row.header); });

  // блоки дашборда — из выгрузки листа страны (до подмены макета)
  let dash = null;
  if (sheetBlocks.length) {
    const sheet = {
      ...country,
      text: content.text,
      charts: content.charts,
      images: content.images,
      boxes: content.boxes,
      hidden: content.hidden,
      tables: content.tables,
      onNode: markIds,
    };
    dash = await JSZip.loadAsync(await exportSheet(sheet, slideTemplates().sheet));
  }

  const zip = await fetchZip(slideTemplates().slide);
  const [slidePath] = await slidePartsInOrder(zip);
  await withLayout(SLIDE_ELEMENTS, async () => {
    await fillSlidePart(zip, slidePath, 'p1-', fill);

    // Ужатые блоки шаблона: кегль — вместе с рамкой. Карточки портов:
    // в шаблоне у первой «Доля…» и «Основные товары» — один абзац с
    // переносом строки внутри; данные раскладываются по образцу второй
    // (абзацами, как в вебе), и старый перенос рвал строку посередине.
    // У диаграммы кегль и линии лежат в её части — их тоже.
    const doc = parse(await zip.file(slidePath).async('string'));
    const spTree = doc.getElementsByTagNameNS(NS.p, 'spTree')[0];
    const slideRels = parse(await zip.file(relsPathOf(slidePath)).async('string'));
    const targetOf = new Map(Array.from(slideRels.getElementsByTagName('Relationship'))
      .map((rel) => [rel.getAttribute('Id'), rel.getAttribute('Target')]));
    const chartScales = new Map();
    const fullLegends = new Set();
    const chartPartsOf = (node) => Array.from(node.getElementsByTagName('*'))
      .filter((child) => child.localName === 'chart' && child.getAttributeNS(NS.r, 'id'))
      .map((chart) => targetOf.get(chart.getAttributeNS(NS.r, 'id')))
      .filter(Boolean)
      .map((target) => resolvePart(dirOf(slidePath), target));
    const marked = new Map(Array.from(spTree.getElementsByTagName('*'))
      .filter((node) => node.getAttribute && node.getAttribute(ID_MARK))
      .map((node) => [node.getAttribute(ID_MARK), node]));
    marked.forEach((node, id) => {
      if (FULL_LEGEND_CHARTS.has(id)) chartPartsOf(node).forEach((path) => fullLegends.add(path));
      if (sourceScale.has(id)) scaleLengths(node, sourceScale.get(id));
      if (fontScale.has(id)) {
        const scale = fontScale.get(id);
        scaleAll(node, scale);
        Array.from(node.getElementsByTagName('*'))
          .filter((child) => child.localName === 'chart' && child.getAttributeNS(NS.r, 'id'))
          .forEach((chart) => {
            const target = targetOf.get(chart.getAttributeNS(NS.r, 'id'));
            if (target) chartScales.set(resolvePart(dirOf(slidePath), target), scale);
          });
      }
      // перенос строки шаблона остался бы пустой строкой: текст страны
      // идёт своими прогонами
      if (/^p1-port_\d_card$/.test(id) || id === 'p1-country') {
        Array.from(node.getElementsByTagNameNS(NS.a, 'br'))
          .forEach((br) => br.parentNode.removeChild(br));
      }
      // значение длиннее образца — в одну строку (pushValues в slideContent.js)
      if ((base.noWrap || []).includes(id)) {
        Array.from(node.getElementsByTagNameNS(NS.a, 'bodyPr'))
          .forEach((body) => body.setAttribute('wrap', 'none'));
      }
      // Перенос строки шаблона (Shift+Enter) между прогонами образца: текст
      // страны встаёт в первые прогоны, лишние уходят, а перенос оставался
      // в конце абзаца пустой строкой (подпись калорийности на слайде).
      if (fill.text[id] !== undefined) {
        Array.from(node.getElementsByTagNameNS(NS.a, 'p')).forEach((paragraph) => {
          const parts = Array.from(paragraph.childNodes)
            .filter((item) => item.nodeType === 1 && ['r', 'br', 'fld'].includes(item.localName));
          while (parts.length && parts[parts.length - 1].localName === 'br') {
            paragraph.removeChild(parts.pop());
          }
          // «\n» в конце прогона — перенос шаблона, взятый в текст для веба
          // («Примечание: \n» у туризма); в PowerPoint перенос уже стоит
          // своим a:br за прогоном, и строка вышла бы пустой
          parts.forEach((part, index) => {
            const next = parts[index + 1];
            const t = part.localName === 'r' && part.getElementsByTagNameNS(NS.a, 't')[0];
            if (t && next && next.localName === 'br' && /\n$/.test(t.textContent)) {
              t.textContent = t.textContent.replace(/\s*\n$/, ' ');
            }
          });
        });
      }
      // Блок направления стоит напротив своего ряда по верху рамки
      // (directionLayout); якорь шаблона «снизу» при строке, перенесённой
      // PowerPoint иначе, чем замер, уводил бы заголовок с уровня ряда.
      if (DIRECTION_IDS.includes(id)) {
        Array.from(node.getElementsByTagNameNS(NS.a, 'bodyPr'))
          .forEach((body) => body.setAttribute('anchor', 't'));
      }
    });
    // метки id — служебные, в файл не идут
    marked.forEach((node) => node.removeAttribute(ID_MARK));
    zip.file(slidePath, serialize(doc));
    for (const [path, scale] of chartScales) {
      const chart = parse(await zip.file(path).async('string'));
      scaleAll(chart, scale);
      zip.file(path, serialize(chart));
    }
    for (const path of fullLegends) {
      const chart = parse(await zip.file(path).async('string'));
      const legend = chart.getElementsByTagNameNS(NS.c, 'legend')[0];
      const layout = legend && legend.getElementsByTagNameNS(NS.c, 'manualLayout')[0];
      const value = (name) => layout && layout.getElementsByTagNameNS(NS.c, name)[0];
      if (value('x') && value('y') && value('w') && value('h')) {
        const x = Number(value('x').getAttribute('val')) || 0;
        value('y').setAttribute('val', '0');
        value('h').setAttribute('val', '1');
        value('w').setAttribute('val', String(Math.max(0, 1 - x)));
        zip.file(path, serialize(chart));
      }
    }
  });

  if (dash) {
    const slideDoc = parse(await zip.file(slidePath).async('string'));
    const slideRelsPath = relsPathOf(slidePath);
    const slideRels = parse(await zip.file(slideRelsPath).async('string'));
    const dashSlides = await slidePartsInOrder(dash);
    const copier = await makeCopier(dash, zip);
    let maxId = Math.max(0, ...Array.from(slideDoc.getElementsByTagNameNS(NS.p, 'cNvPr'))
      .map((node) => Number(node.getAttribute('id')) || 0));
    const nextId = () => {
      maxId += 1;
      return maxId;
    };
    const pages = new Map();
    for (const layout of sheetBlocks) {
      if (!pages.has(layout.page)) {
        const path = dashSlides[layout.page - 1];
        const dashDoc = parse(await dash.file(path).async('string'));
        const dashRels = parse(await dash.file(relsPathOf(path)).async('string'));
        // префиксы пространств имён, которые встречаются только в значениях
        // атрибутов (mc:Ignorable, Requires), — объявить и в слайде
        Array.from(dashDoc.documentElement.attributes).forEach((attribute) => {
          if (attribute.name.startsWith('xmlns:')
            && !slideDoc.documentElement.hasAttribute(attribute.name)) {
            slideDoc.documentElement.setAttributeNS(XMLNS, attribute.name, attribute.value);
          }
        });
        pages.set(layout.page, { dashDoc, dashRels });
      }
      const { dashDoc, dashRels } = pages.get(layout.page);
      // eslint-disable-next-line no-await-in-loop
      await copySheetBlock({
        layout, dashDoc, dashRels, slideDoc, slideRels, copier, nextId,
      });
    }
    copier.save();
    zip.file(slidePath, serialize(slideDoc));
    zip.file(slideRelsPath, serialize(slideRels));
  }

  await dropOffSlide(zip, slidePath);
  await altsToFront(zip, slidePath);
  const strEcon = slideSheet().elements.find((element) => element.id === `p1-${STR_ECON_TREEMAP}`);
  if (strEcon && strEcon.chart && fill.charts[strEcon.id]) {
    const merged = applyContent(strEcon, { charts: { [strEcon.id]: fill.charts[strEcon.id] } }).chart;
    await treemapShapes(zip, slidePath, slideChart({ ...strEcon, chart: merged }).chart,
      fill.boxes[strEcon.id] || strEcon.box);
  }
  await boldCategories(zip, slidePath, Object.entries(fill.charts || {})
    .filter(([, value]) => value && Array.isArray(value.boldCats) && value.boldCats.length)
    .map(([id, value]) => ({ name: id.slice(id.indexOf('-') + 1), indices: value.boldCats })));
  await floorLegends(zip, slidePath, country && country.code);
  await floorText(zip, slidePath);
  await plainLinks(zip, slidePath);
  return zip.generateAsync({ type: 'blob', mimeType: MIME, compression: 'DEFLATE' });
};

// «Структура экономики» на слайде — фигурами (решение автора, 2026-10-21):
// нативный treemap PowerPoint раскладывает ячейки по-своему и рвёт
// подписи посреди слов («Про|мыш|ленн|ость»). Ячейки и подписи — по
// раскладке веба (layoutTreemap, treemapWordLabel), в абсолютных
// координатах слайда; фигуры встают в дерево на место блока — под
// подписью «Услуги» и заголовком.
const treemapShapes = async (zip, slidePath, chart, templateBox) => {
  if (!chart || !chart.cellLabels || !templateBox) return;
  const doc = parse(await zip.file(slidePath).async('string'));
  const props = Array.from(doc.getElementsByTagNameNS(NS.p, 'cNvPr'))
    .find((node) => node.getAttribute('name') === STR_ECON_TREEMAP);
  let frame = props;
  while (frame && frame.localName !== 'graphicFrame') frame = frame.parentNode;
  if (!frame) return;
  const kid = (node, name) => node && Array.from(node.childNodes).find((item) => item.localName === name);
  const num = (node, name) => Number(node && node.getAttribute(name)) || 0;
  const xfrm = kid(frame, 'xfrm');
  let [x, y, w, h] = [num(kid(xfrm, 'off'), 'x'), num(kid(xfrm, 'off'), 'y'),
    num(kid(xfrm, 'ext'), 'cx'), num(kid(xfrm, 'ext'), 'cy')];
  for (let node = frame.parentNode; node && node.localName !== 'spTree'; node = node.parentNode) {
    if (node.localName !== 'grpSp') continue;
    const gx = kid(kid(node, 'grpSpPr'), 'xfrm');
    const [off, ext, chOff, chExt] = ['off', 'ext', 'chOff', 'chExt'].map((name) => kid(gx, name));
    if (!off || !ext || !chOff || !chExt || !num(chExt, 'cx') || !num(chExt, 'cy')) continue;
    const sx = num(ext, 'cx') / num(chExt, 'cx');
    const sy = num(ext, 'cy') / num(chExt, 'cy');
    x = num(off, 'x') + (x - num(chOff, 'x')) * sx;
    y = num(off, 'y') + (y - num(chOff, 'y')) * sy;
    w *= sx;
    h *= sy;
  }
  let target = frame;
  while (target.parentNode && !['spTree', 'grpSp'].includes(target.parentNode.localName)) target = target.parentNode;
  let top = target;
  while (top.parentNode && top.parentNode.localName !== 'spTree') top = top.parentNode;
  const tree = top.parentNode;
  if (!tree) return;

  const scale = w / EMU_PER_PX / templateBox[2];
  const scaleY = h / EMU_PER_PX / templateBox[3];
  const labels = chart.cellLabels;
  const { inset } = labels;
  const { cells } = layoutTreemap(chart.nodes || [], templateBox[2] - inset * 2,
    templateBox[3] - inset * 2, chart.parentLabel);
  const make = (tag, attrs = {}, parent = null) => {
    const node = doc.createElementNS(NS[tag.split(':')[0]], tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
    if (parent) parent.appendChild(node);
    return node;
  };
  let nextId = Math.max(0, ...Array.from(doc.getElementsByTagNameNS(NS.p, 'cNvPr'))
    .map((node) => Number(node.getAttribute('id')) || 0)) + 1;
  const shape = (name, rect) => {
    const sp = make('p:sp');
    const nv = make('p:nvSpPr', {}, sp);
    make('p:cNvPr', { id: nextId, name }, nv);
    nextId += 1;
    make('p:cNvSpPr', {}, nv);
    make('p:nvPr', {}, nv);
    const spPr = make('p:spPr', {}, sp);
    const box = make('a:xfrm', {}, spPr);
    make('a:off', { x: Math.round(rect.x), y: Math.round(rect.y) }, box);
    make('a:ext', { cx: Math.max(1, Math.round(rect.w)), cy: Math.max(1, Math.round(rect.h)) }, box);
    make('a:avLst', {}, make('a:prstGeom', { prst: 'rect' }, spPr));
    return { sp, spPr };
  };
  const shapes = [];
  cells.forEach((cell, index) => {
    if (!(cell.rect.w > 0 && cell.rect.h > 0)) return;
    const rect = {
      x: x + (inset + cell.rect.x) * scale * EMU_PER_PX,
      y: y + (inset + cell.rect.y) * scaleY * EMU_PER_PX,
      w: cell.rect.w * scale * EMU_PER_PX,
      h: cell.rect.h * scaleY * EMU_PER_PX,
    };
    const color = /^#[0-9A-F]{6}$/i.test(cell.color || '') ? cell.color.slice(1).toUpperCase() : '80B5DC';
    const fillShape = shape(`${STR_ECON_TREEMAP} cell ${index + 1}`, rect);
    make('a:srgbClr', { val: color }, make('a:solidFill', {}, fillShape.spPr));
    // белая линия между ячейками — как в вебе (0,75 px)
    const line = make('a:ln', { w: Math.round(0.75 * scale * EMU_PER_PX) }, fillShape.spPr);
    make('a:srgbClr', { val: 'FFFFFF' }, make('a:solidFill', {}, line));
    shapes.push(fillShape.sp);
    const label = treemapWordLabel(cell, labels);
    if (!label) return;
    const text = shape(`${STR_ECON_TREEMAP} label ${index + 1}`, rect);
    make('a:noFill', {}, text.spPr);
    const body = make('p:txBody', {}, text.sp);
    // вертикальная подпись (узкая высокая ячейка) — снизу вверх, по центру
    make('a:noAutofit', {}, make('a:bodyPr', label.vertical ? {
      wrap: 'none', lIns: 0, tIns: 0, rIns: 0, bIns: 0, anchor: 'ctr', anchorCtr: 0, rtlCol: 0, vert: 'vert270',
    } : {
      wrap: 'none', lIns: 0, tIns: 0, rIns: 0,
      bIns: Math.round(labels.padY * scaleY * EMU_PER_PX), anchor: 'b', anchorCtr: 0, rtlCol: 0,
    }, body));
    make('a:lstStyle', {}, body);
    label.lines.forEach((line) => {
      const paragraph = make('a:p', {}, body);
      const pPr = make('a:pPr', { algn: 'ctr' }, paragraph);
      make('a:spcPts', { val: Math.round(label.step * scale * 75) }, make('a:lnSpc', {}, pPr));
      const run = make('a:r', {}, paragraph);
      const rPr = make('a:rPr', { lang: 'ru-RU', sz: Math.round(label.fontSize * scale * 75), dirty: 0 }, run);
      make('a:srgbClr', { val: 'FFFFFF' }, make('a:solidFill', {}, rPr));
      make('a:latin', { typeface: 'Arial' }, rPr);
      make('a:t', {}, run).textContent = line;
    });
    shapes.push(text.sp);
  });
  shapes.forEach((node) => tree.insertBefore(node, top));
  target.parentNode.removeChild(target);
  zip.file(slidePath, serialize(doc));
};

// Подписи категорий жирным (boldCats, slideContent.js; импорт Сан-Томе).
// У оси диаграммы оформление одно на все подписи, поэтому подпись в кэше
// категорий снимается, а на её место встаёт надпись тем же шрифтом,
// жирная: по правому краю — в BOLD_LABEL_GAP кегля левее области
// построения (замерено по рендеру PowerPoint: 5,8 px при 4,69 pt), по
// центру своей полосы. Надпись — в той же группе, что диаграмма, в её
// координатах. Только горизонтальные полосы с заданной областью.
const BOLD_LABEL_GAP = 0.93;
const boldCategories = async (zip, slidePath, rules) => {
  if (!rules.length) return;
  const doc = parse(await zip.file(slidePath).async('string'));
  const relsFile = zip.file(relsPathOf(slidePath));
  if (!relsFile) return;
  const rels = parse(await relsFile.async('string'));
  const targetOf = new Map(Array.from(rels.getElementsByTagName('Relationship'))
    .map((rel) => [rel.getAttribute('Id'), rel.getAttribute('Target')]));
  const kid = (node, name) => node && Array.from(node.childNodes).find((item) => item.localName === name);
  const val = (node, name) => {
    const found = node && node.getElementsByTagNameNS(NS.c, name)[0];
    return found ? found.getAttribute('val') : null;
  };
  const make = (tag, attrs = {}, parent = null) => {
    const node = doc.createElementNS(NS[tag.split(':')[0]], tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
    if (parent) parent.appendChild(node);
    return node;
  };
  let nextId = Math.max(0, ...Array.from(doc.getElementsByTagNameNS(NS.p, 'cNvPr'))
    .map((node) => Number(node.getAttribute('id')) || 0)) + 1;
  let changed = false;
  for (const { name, indices } of rules) {
    const frame = Array.from(doc.getElementsByTagNameNS(NS.p, 'graphicFrame')).find((node) => {
      const props = node.getElementsByTagNameNS(NS.p, 'cNvPr')[0];
      return props && props.getAttribute('name') === name;
    });
    const ref = frame && frame.getElementsByTagNameNS(NS.c, 'chart')[0];
    const target = ref && targetOf.get(ref.getAttributeNS(NS.r, 'id'));
    const path = target && resolvePart(dirOf(slidePath), target);
    if (!path || !zip.file(path)) continue;
    // eslint-disable-next-line no-await-in-loop
    const chart = parse(await zip.file(path).async('string'));
    const plotArea = chart.getElementsByTagNameNS(NS.c, 'plotArea')[0];
    const manual = plotArea && kid(kid(plotArea, 'layout'), 'manualLayout');
    const catAx = chart.getElementsByTagNameNS(NS.c, 'catAx')[0];
    if (!manual || !catAx || val(chart, 'barDir') !== 'bar') continue;
    const [px, py, pw, ph] = ['x', 'y', 'w', 'h'].map((key) => Number(val(manual, key)) || 0);
    const xfrm = kid(frame, 'xfrm');
    const off = kid(xfrm, 'off');
    const ext = kid(xfrm, 'ext');
    const [fx, fy] = [Number(off.getAttribute('x')), Number(off.getAttribute('y'))];
    const [fw, fh] = [Number(ext.getAttribute('cx')), Number(ext.getAttribute('cy'))];
    // масштаб групп по горизонтали: зазор задан в px слайда
    let sx = 1;
    for (let group = frame.parentNode; group && group.localName === 'grpSp'; group = group.parentNode) {
      const gx = kid(kid(group, 'grpSpPr'), 'xfrm');
      const [own, child] = [kid(gx, 'ext'), kid(gx, 'chExt')];
      if (own && child && Number(child.getAttribute('cx'))) {
        sx *= Number(own.getAttribute('cx')) / Number(child.getAttribute('cx'));
      }
    }
    const font = catAx.getElementsByTagNameNS(NS.a, 'defRPr')[0];
    const size = Number(font && font.getAttribute('sz')) || 800;
    const srgb = font && font.getElementsByTagNameNS(NS.a, 'srgbClr')[0];
    const color = srgb ? srgb.getAttribute('val') : '000000';
    const latin = font && font.getElementsByTagNameNS(NS.a, 'latin')[0];
    const typeface = latin ? latin.getAttribute('typeface') : 'Arial';
    const caches = Array.from(chart.getElementsByTagNameNS(NS.c, 'cat'));
    const count = Number(val(caches[0], 'ptCount')) || 0;
    if (!count) continue;
    // первая категория у PowerPoint внизу (minMax)
    const reversed = val(catAx, 'orientation') !== 'maxMin';
    const gap = (BOLD_LABEL_GAP * (size / 100) * (4 / 3) * EMU_PER_PX) / sx;
    const band = (ph * fh) / count;
    const right = fx + px * fw - gap;
    indices.forEach((index) => {
      const points = (cache) => Array.from(cache.getElementsByTagNameNS(NS.c, 'pt'))
        .filter((pt) => Number(pt.getAttribute('idx')) === index);
      const point = points(caches[0])[0];
      const value = point && point.getElementsByTagNameNS(NS.c, 'v')[0];
      const label = value ? value.textContent : '';
      if (!label || pw <= 0) return;
      caches.forEach((cache) => points(cache).forEach((pt) => {
        const v = pt.getElementsByTagNameNS(NS.c, 'v')[0];
        if (v) v.textContent = '';
      }));
      const row = reversed ? count - 1 - index : index;
      const top = fy + py * fh + row * band;
      const shape = make('p:sp');
      const nv = make('p:nvSpPr', {}, shape);
      make('p:cNvPr', { id: nextId, name: name + '_bold_' + index }, nv);
      nextId += 1;
      make('p:cNvSpPr', { txBox: '1' }, nv);
      make('p:nvPr', {}, nv);
      const props = make('p:spPr', {}, shape);
      const box = make('a:xfrm', {}, props);
      make('a:off', { x: Math.round(fx), y: Math.round(top) }, box);
      make('a:ext', { cx: Math.max(1, Math.round(right - fx)), cy: Math.max(1, Math.round(band)) }, box);
      make('a:avLst', {}, make('a:prstGeom', { prst: 'rect' }, props));
      make('a:noFill', {}, props);
      const body = make('p:txBody', {}, shape);
      const bodyPr = make('a:bodyPr', {
        wrap: 'square', lIns: 0, tIns: 0, rIns: 0, bIns: 0, anchor: 'ctr', rtlCol: 0,
      }, body);
      make('a:noAutofit', {}, bodyPr);
      make('a:lstStyle', {}, body);
      const paragraph = make('a:p', {}, body);
      make('a:pPr', { algn: 'r' }, paragraph);
      const run = make('a:r', {}, paragraph);
      const rPr = make('a:rPr', {
        lang: 'ru-RU', sz: size, b: 1, dirty: 0,
      }, run);
      make('a:srgbClr', { val: color }, make('a:solidFill', {}, rPr));
      make('a:latin', { typeface }, rPr);
      make('a:t', {}, run).textContent = label;
      frame.parentNode.insertBefore(shape, frame.nextSibling);
      changed = true;
    });
    if (changed) zip.file(path, serialize(chart));
  }
  if (changed) zip.file(slidePath, serialize(doc));
};

// Ссылки на слайде — обычным текстом (правило веба: withPlainLinks,
// slideRows.js): у прогона со ссылкой или розовым подчёркнутым текстом
// снимаются ссылка и подчёркивание, цвет — как у соседнего прогона абзаца.
const plainLinks = async (zip, slidePath) => {
  const doc = parse(await zip.file(slidePath).async('string'));
  const own = (node, name) => Array.from(node.childNodes).find((item) => item.localName === name);
  const colorOf = (props) => {
    const fill = props && own(props, 'solidFill');
    const srgb = fill && own(fill, 'srgbClr');
    return srgb ? String(srgb.getAttribute('val') || '').toUpperCase() : null;
  };
  const pink = LINK_COLOR.replace('#', '');
  const isLink = (props) => Boolean(props && (own(props, 'hlinkClick')
    || (props.getAttribute('u') && props.getAttribute('u') !== 'none' && colorOf(props) === pink)));
  let changed = false;
  Array.from(doc.getElementsByTagNameNS(NS.a, 'p')).forEach((paragraph) => {
    const runs = Array.from(paragraph.childNodes).filter((node) => node.localName === 'r');
    const links = runs.filter((run) => isLink(own(run, 'rPr')));
    if (!links.length) return;
    const plain = runs.map((run) => own(run, 'rPr')).find((props) => props && !isLink(props) && own(props, 'solidFill'));
    links.forEach((run) => {
      const props = own(run, 'rPr');
      Array.from(props.childNodes)
        .filter((node) => node.localName === 'hlinkClick' || node.localName === 'hlinkMouseOver' || node.localName === 'solidFill')
        .forEach((node) => props.removeChild(node));
      props.setAttribute('u', 'none');
      const fill = plain ? own(plain, 'solidFill').cloneNode(true) : doc.createElementNS(NS.a, 'a:solidFill');
      if (!plain) {
        const srgb = doc.createElementNS(NS.a, 'a:srgbClr');
        srgb.setAttribute('val', '000000');
        fill.appendChild(srgb);
      }
      props.insertBefore(fill, props.firstChild);
      changed = true;
    });
  });
  // ссылки на фигурах (щелчок по надписи открывал адрес) — тоже
  Array.from(doc.getElementsByTagNameNS(NS.a, 'hlinkClick'))
    .concat(Array.from(doc.getElementsByTagNameNS(NS.a, 'hlinkMouseOver')))
    .forEach((node) => {
      node.parentNode.removeChild(node);
      changed = true;
    });
  if (changed) zip.file(slidePath, serialize(doc));
};

// Текст слайда — не мельче 4 pt (правило веба: withTextFloor, slideRows.js).
// Кегли уже итоговые (ужатие блока — scaleSizes), поэтому порог ставится
// последним: прогоны с текстом в фигурах и подписи в диаграммах слайда.
const TEXT_MIN_UNITS = 400;
const floorText = async (zip, slidePath) => {
  const slideDoc = parse(await zip.file(slidePath).async('string'));
  let changed = false;
  Array.from(slideDoc.getElementsByTagNameNS(NS.a, 'p')).forEach((paragraph) => {
    Array.from(paragraph.childNodes)
      .filter((node) => node.localName === 'r' || node.localName === 'fld')
      .forEach((run) => {
        const t = Array.from(run.childNodes).find((node) => node.localName === 't');
        if (!t || !t.textContent.trim()) return;
        const size = runSize(run);
        if (!size || size >= TEXT_MIN_UNITS) return;
        setRunSize(run, TEXT_MIN_UNITS);
        changed = true;
      });
  });
  if (changed) zip.file(slidePath, serialize(slideDoc));
  const relsFile = zip.file(relsPathOf(slidePath));
  if (!relsFile) return;
  const rels = parse(await relsFile.async('string'));
  const targetOf = new Map(Array.from(rels.getElementsByTagName('Relationship'))
    .map((rel) => [rel.getAttribute('Id'), rel.getAttribute('Target')]));
  const paths = [...new Set(Array.from(slideDoc.getElementsByTagNameNS(NS.c, 'chart'))
    .map((chart) => targetOf.get(chart.getAttributeNS(NS.r, 'id')))
    .filter(Boolean)
    .map((target) => resolvePart(dirOf(slidePath), target)))]
    .filter((path) => zip.file(path));
  for (const path of paths) {
    // eslint-disable-next-line no-await-in-loop
    const doc = parse(await zip.file(path).async('string'));
    let touched = false;
    Array.from(doc.getElementsByTagNameNS(NS.a, '*'))
      .filter((node) => node.localName === 'defRPr' || node.localName === 'rPr')
      .forEach((node) => {
        const size = Number(node.getAttribute('sz')) || 0;
        if (size && size < TEXT_MIN_UNITS) {
          node.setAttribute('sz', String(TEXT_MIN_UNITS));
          touched = true;
        }
      });
    if (touched) zip.file(path, serialize(doc));
  }
};

// Легенды на слайде — не мельче 5 pt (у Буркина-Фасо и Экв. Гвинеи с
// названием страны в легенде — все ровно 4 pt): правило веба (legendFloor,
// slideContent.js). Кегль в диаграмме абсолютный, ужатие блока уже в нём
// (scaleAll), поэтому порог ставится последним, по готовым диаграммам.
const LEGEND_UNITS_PER_PX = 75;
const floorLegends = async (zip, slidePath, code) => {
  const slideDoc = parse(await zip.file(slidePath).async('string'));
  const relsFile = zip.file(relsPathOf(slidePath));
  if (!relsFile) return;
  const rels = parse(await relsFile.async('string'));
  const targetOf = new Map(Array.from(rels.getElementsByTagName('Relationship'))
    .map((rel) => [rel.getAttribute('Id'), rel.getAttribute('Target')]));
  const paths = [...new Set(Array.from(slideDoc.getElementsByTagNameNS(NS.c, 'chart'))
    .map((chart) => targetOf.get(chart.getAttributeNS(NS.r, 'id')))
    .filter(Boolean)
    .map((target) => resolvePart(dirOf(slidePath), target)))]
    .filter((path) => zip.file(path));
  // ширина рамки каждой диаграммы на слайде, px (для боковой легенды)
  const frameWidth = new Map();
  const frameHeight = new Map();
  // ширина рамки на слайде — с масштабом групп (у круговой легенды-сетки)
  const frameSlideWidth = new Map();
  Array.from(slideDoc.getElementsByTagNameNS(NS.c, 'chart')).forEach((chart) => {
    const target = targetOf.get(chart.getAttributeNS(NS.r, 'id'));
    let frame = chart;
    while (frame && frame.localName !== 'graphicFrame') frame = frame.parentNode;
    // a:ext рамки — в p:xfrm (первый a:ext в фигуре — из extLst, без cx)
    const xfrm = frame && Array.from(frame.childNodes).find((node) => node.localName === 'xfrm');
    const ext = xfrm && Array.from(xfrm.childNodes).find((node) => node.localName === 'ext');
    if (target && ext && Number(ext.getAttribute('cx'))) {
      // рамка в группе — в координатах группы: на слайде её высота с
      // масштабом групп (ext / chExt каждой)
      let sy = 1;
      let sx = 1;
      for (let group = frame.parentNode; group && group.localName === 'grpSp'; group = group.parentNode) {
        const props = Array.from(group.childNodes).find((node) => node.localName === 'grpSpPr');
        const gx = props && Array.from(props.childNodes).find((node) => node.localName === 'xfrm');
        const part = (name) => gx && Array.from(gx.childNodes).find((node) => node.localName === name);
        const [own, child] = [part('ext'), part('chExt')];
        if (own && child && Number(child.getAttribute('cy'))) {
          sy *= Number(own.getAttribute('cy')) / Number(child.getAttribute('cy'));
        }
        if (own && child && Number(child.getAttribute('cx'))) {
          sx *= Number(own.getAttribute('cx')) / Number(child.getAttribute('cx'));
        }
      }
      frameSlideWidth.set(resolvePart(dirOf(slidePath), target), (Number(ext.getAttribute('cx')) * sx) / EMU_PER_PX);
      frameWidth.set(resolvePart(dirOf(slidePath), target), Number(ext.getAttribute('cx')) / EMU_PER_PX);
      frameHeight.set(resolvePart(dirOf(slidePath), target), (Number(ext.getAttribute('cy')) * sy) / EMU_PER_PX);
    }
  });
  const charts = [];
  for (const path of paths) {
    // eslint-disable-next-line no-await-in-loop
    charts.push({ path, doc: parse(await zip.file(path).async('string')) });
  }
  const texts = (node) => Array.from(node.getElementsByTagNameNS(NS.c, 'v')).map((v) => v.textContent);
  // имена рядов и категории всех диаграмм слайда (как legendNames в вебе)
  const names = charts.flatMap(({ doc }) => Array.from(doc.getElementsByTagNameNS(NS.c, 'ser'))
    .flatMap((ser) => ['tx', 'cat'].flatMap((tag) => {
      const node = ser.getElementsByTagNameNS(NS.c, tag)[0];
      return node ? texts(node) : [];
    })));
  const floor = legendFloor(code, names);
  const units = Math.round(floor.size * LEGEND_UNITS_PER_PX);
  charts.forEach(({ path, doc }) => {
    const legend = doc.getElementsByTagNameNS(NS.c, 'legend')[0];
    if (!legend) return;
    let changed = false;
    // боковая легенда — по ширине самого длинного пункта, но не дальше края
    // диаграммы (так же в вебе, withLegendFloor): пункты столбиком, как в
    // шаблоне, и без разрыва слов в 5 pt
    const position = legend.getElementsByTagNameNS(NS.c, 'legendPos')[0];
    const manual = legend.getElementsByTagNameNS(NS.c, 'manualLayout')[0];
    const value = (name) => manual && manual.getElementsByTagNameNS(NS.c, name)[0];
    const frame = frameWidth.get(path);
    if (frame && position && position.getAttribute('val') === 'r' && value('x') && value('w')
      && (!value('xMode') || value('xMode').getAttribute('val') === 'edge')) {
      const x = Number(value('x').getAttribute('val')) || 0;
      const w = Number(value('w').getAttribute('val')) || 0;
      const pie = doc.getElementsByTagNameNS(NS.c, 'pieChart')[0]
        || doc.getElementsByTagNameNS(NS.c, 'doughnutChart')[0];
      const series = Array.from(doc.getElementsByTagNameNS(NS.c, 'ser'));
      const own = pie
        ? texts((series[0] && series[0].getElementsByTagNameNS(NS.c, 'cat')[0]) || doc.createElement('x'))
        : series.flatMap((ser) => {
          const tx = ser.getElementsByTagNameNS(NS.c, 'tx')[0];
          return tx ? texts(tx) : [];
        });
      const line = Boolean(doc.getElementsByTagNameNS(NS.c, 'lineChart')[0]);
      // кегль — итоговый кегль легенды (порог ставится ниже)
      const sizes = Array.from(legend.getElementsByTagNameNS(NS.a, '*'))
        .filter((node) => node.localName === 'defRPr' || node.localName === 'rPr')
        .map((node) => Number(node.getAttribute('sz')) || 0).filter(Boolean);
      const own_ = sizes.length ? Math.max(...sizes) / LEGEND_UNITS_PER_PX : floor.size;
      const size = floor.exact ? floor.size : Math.max(own_, floor.size);
      const fitted = Math.min(1 - x - 0.003, sideLegendWidth(own, size, line) / frame);
      // круговая колонками по три — по ширине шаблона (так же в вебе)
      const height = (Number(value('h') && value('h').getAttribute('val')) || 0) * (frameHeight.get(path) || 0);
      const grid = pie && slidePieNeedsGrid(own.length, height, size);
      if (!grid && Math.abs(fitted - w) > 1e-4) {
        value('w').setAttribute('val', fitted.toFixed(6));
        changed = true;
      }
      // Сетка круговой: колонки должны влезть в рамку на слайде итоговым
      // кеглем (пункт PowerPoint — 1,049 текста + 4,6 px). Блок бывает ужат
      // по ширине (туризм у Комор — 0,90), а кегль поднят до порога: рамка
      // выходила на 0,6 px уже двух колонок, и PowerPoint ставил одну, а два
      // пункта из шести выбрасывал. Рамка расширяется вправо, не за край.
      const slideWidth = frameSlideWidth.get(path);
      if (grid && slideWidth) {
        const { columns } = slidePieLegend(own, w * slideWidth, size);
        const longest = Math.max(0, ...own.map((name) => textWidth(String(name), size)));
        // поля рамки легенды PowerPoint — ещё около 12 px (замерено: у Комор
        // две колонки встали при 128 px, при 123 — нет)
        const need = (columns * (1.049 * longest + 4.6) + 2) / slideWidth;
        const room = Math.min(1 - x - 0.003, need + 12 / slideWidth);
        if (need > w && room > w) {
          value('w').setAttribute('val', room.toFixed(6));
          changed = true;
        }
      }
    }
    const props = Array.from(legend.getElementsByTagNameNS(NS.a, '*'))
      .filter((node) => node.localName === 'defRPr' || node.localName === 'rPr');
    props.forEach((node) => {
      const own = Number(node.getAttribute('sz')) || 0;
      if (floor.exact ? own !== units : (own && own < units)) {
        node.setAttribute('sz', String(units));
        changed = true;
      }
    });
    if (changed) zip.file(path, serialize(doc));
  });
};

// Имя файла слайда на текущем языке: «Кения_слайд.pptx», «Кения_slide_EN.pptx».
export const slideFileName = (country) => (slideLanguage().lang === 'ru'
  ? `${country.name}_слайд.pptx`
  : `${country.name}_slide${langSuffix()}.pptx`);

export const downloadSlide = async (country, content) => {
  const blob = await exportSlide(country, content);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = slideFileName(country);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
