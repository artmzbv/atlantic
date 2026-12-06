// Treemap «Структуры экономики» в выгрузке — фигурами (решение автора,
// 2026-10-21; слайд — exportSlide.js, дашборд — exportPptx.js): нативный
// treemap PowerPoint раскладывает ячейки по-своему и рвёт подписи посреди
// слов («Про|мыш|ленн|ость»). Ячейки и подписи — по раскладке веба
// (layoutTreemap, treemapWordLabel), в абсолютных координатах слайда;
// фигуры встают в дерево на место блока — под его подписями и заголовком.
import { layoutTreemap, treemapWordLabel } from './sheetChart';

const NS = {
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
};
const EMU_PER_PX = 9525;
const parse = (xml) => new DOMParser().parseFromString(xml, 'application/xml');
const serialize = (doc) => new XMLSerializer().serializeToString(doc);

export const treemapShapes = async (zip, slidePath, chart, templateBox, frameName) => {
  if (!chart || !chart.cellLabels || !templateBox) return;
  const doc = parse(await zip.file(slidePath).async('string'));
  const props = Array.from(doc.getElementsByTagNameNS(NS.p, 'cNvPr'))
    .find((node) => node.getAttribute('name') === frameName);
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
    templateBox[3] - inset * 2, chart.parentLabel, chart.econSharePrecision);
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
    const fillShape = shape(`${frameName} cell ${index + 1}`, rect);
    make('a:srgbClr', { val: color }, make('a:solidFill', {}, fillShape.spPr));
    // белая линия между ячейками — как в вебе (0,75 px)
    const line = make('a:ln', { w: Math.round(0.75 * scale * EMU_PER_PX) }, fillShape.spPr);
    make('a:srgbClr', { val: 'FFFFFF' }, make('a:solidFill', {}, line));
    shapes.push(fillShape.sp);
    const label = treemapWordLabel(cell, labels);
    if (!label) return;
    const text = shape(`${frameName} label ${index + 1}`, rect);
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
