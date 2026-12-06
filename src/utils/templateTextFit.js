import metrics from './arialMetrics.json';

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const kid = (node, name) => Array.from(node?.childNodes || []).find((child) => child.namespaceURI === A && child.localName === name);
const runOf = (value) => (value && typeof value === 'object' ? value : { t: String(value ?? '') });
const paragraphOf = (value) => (value?.runs ? value : { runs: Array.isArray(value) ? value : [value] });
export const arialTextWidth = (text, size, bold) => Array.from(String(text || ''))
  .reduce((total, character) => total + ((bold ? metrics.bold : metrics.regular)[character] ?? metrics.fallback), 0) * size;

const model = (element, paragraphs) => (paragraphs || []).filter((value) => value !== false).map((value, index) => {
  const source = paragraphOf(value);
  const template = element.text?.paragraphs?.[Math.min(index, element.text.paragraphs.length - 1)] || {};
  const defaultRun = template.runs?.[0] || { sz: 12 };
  return {
    source,
    template,
    runs: (source.runs || []).map((raw, runIndex) => {
      const run = runOf(raw);
      const style = template.runs?.[Math.min(runIndex, (template.runs?.length || 1) - 1)] || defaultRun;
      return { ...run, t: String(run.t ?? ''), sz: style.sz || defaultRun.sz || 12, b: run.b ?? style.b ?? false };
    }),
  };
});

const dimensionsAt = (items, width, scale, wrap) => {
  let height = 0;
  let widest = 0;
  for (const item of items) {
    if (!item.runs.some((run) => run.t)) continue;
    const size = Math.max(...item.runs.map((run) => run.sz)) * scale;
    const margin = Math.max(Number(item.template.marginLeft) || 0, 0);
    const room = Math.max(width - margin, 1);
    let lines = 1;
    let used = 0;
    let word = 0;
    let space = 0;
    const place = () => {
      if (!word) return;
      if (wrap && used && used + space + word > room) {
        widest = Math.max(widest, used);
        lines += 1;
        used = word;
      } else used += (used ? space : 0) + word;
      if (wrap && used > room) {
        const extra = Math.max(0, Math.ceil(used / room) - 1);
        lines += extra;
        used -= room * extra;
      }
      word = 0;
    };
    for (const run of item.runs) {
      for (const piece of run.t.split(/([^\S\u00a0]+)/u)) {
        if (!piece) continue;
        if (/^[^\S\u00a0]+$/u.test(piece)) {
          place();
          const breaks = (piece.match(/\n/g) || []).length;
          if (breaks) { widest = Math.max(widest, used); lines += breaks; used = 0; }
          space = arialTextWidth(' ', run.sz * scale, run.b);
        } else word += arialTextWidth(piece, run.sz * scale, run.b);
      }
    }
    place();
    widest = Math.max(widest, used);
    const spacing = Number(item.template.lineSpacing);
    const line = spacing > 0 && spacing < 5 ? spacing : 1.2;
    height += lines * size * line
      + ((Number(item.template.spaceBefore) || 0) + (Number(item.template.spaceAfter) || 0)) * scale;
  }
  return { height, width: widest };
};

export const measureTemplateTextWidth = (element, paragraphs) =>
  dimensionsAt(model(element, paragraphs), Infinity, 1, false).width;

// Метрики Arial совпадают с импортом: подгонка не зависит от canvas или браузера.
export const fitTemplateText = (element, paragraphs) => {
  if (!element?.text || !element.box || !Array.isArray(paragraphs)) return { paragraphs, scale: 1 };
  const items = model(element, paragraphs);
  const [left = 0, top = 0, right = 0, bottom = 0] = element.text.pad || [];
  const width = Math.max(element.box[2] - left - right, 1) * 0.98;
  const height = Math.max(element.box[3] - top - bottom, 1) * 0.96;
  const fits = (scale) => {
    const measured = dimensionsAt(items, width, scale, element.text.wrap !== false);
    return measured.height <= height && (element.text.wrap !== false || measured.width <= width);
  };
  let scale = 1;
  if (!fits(1)) {
    let low = 0.1;
    let high = 1;
    for (let iteration = 0; iteration < 18; iteration += 1) {
      const middle = (low + high) / 2;
      if (fits(middle)) low = middle;
      else high = middle;
    }
    scale = Math.floor(low * 1000) / 1000;
  }
  return {
    scale,
    paragraphs: items.map((item) => ({
      ...item.source,
      marginLeft: item.template.marginLeft || 0,
      spaceBefore: (item.template.spaceBefore || 0) * scale,
      spaceAfter: (item.template.spaceAfter || 0) * scale,
      runs: item.runs.map((run) => ({ ...run, sz: Math.max(1.34, Math.round(run.sz * scale * 100) / 100) })),
    })),
  };
};

export const fitFilledTemplateNode = (node, element) => {
  if (!element?.text || !element.box) return;
  const body = Array.from(node.childNodes || []).find((child) => child.localName === 'txBody');
  if (!body) return;
  const paragraphs = Array.from(body.childNodes).filter((child) => child.namespaceURI === A && child.localName === 'p');
  const values = paragraphs.map((paragraph) => ({
    runs: Array.from(paragraph.childNodes).filter((child) => child.namespaceURI === A && ['r', 'fld'].includes(child.localName))
      .map((run) => {
        const properties = kid(run, 'rPr');
        return { t: kid(run, 't')?.textContent || '',
          b: properties?.hasAttribute('b') ? properties.getAttribute('b') === '1' : undefined };
      }),
  }));
  const fitted = fitTemplateText(element, values);
  paragraphs.forEach((paragraph, index) => {
    const runs = Array.from(paragraph.childNodes).filter((child) => child.namespaceURI === A && ['r', 'fld'].includes(child.localName));
    runs.forEach((run, runIndex) => {
      const size = fitted.paragraphs?.[index]?.runs?.[runIndex]?.sz;
      if (!size) return;
      let properties = kid(run, 'rPr');
      if (!properties) {
        properties = node.ownerDocument.createElementNS(A, 'a:rPr');
        run.insertBefore(properties, run.firstChild);
      }
      properties.setAttribute('sz', String(Math.max(100, Math.round(size * 75))));
    });
    const pPr = kid(paragraph, 'pPr');
    if (pPr) {
      pPr.setAttribute('marL', String(Math.round((fitted.paragraphs?.[index]?.marginLeft || 0) * 9525)));
      const line = kid(pPr, 'lnSpc');
      if (line) pPr.removeChild(line);
      const before = kid(pPr, 'spcBef');
      const after = kid(pPr, 'spcAft');
      if (before) pPr.removeChild(before);
      if (after) pPr.removeChild(after);
    }
  });
  let properties = kid(body, 'bodyPr');
  if (!properties) {
    properties = node.ownerDocument.createElementNS(A, 'a:bodyPr');
    body.insertBefore(properties, body.firstChild);
  }
  for (const name of ['spAutoFit', 'normAutofit', 'noAutofit']) {
    const previous = kid(properties, name);
    if (previous) properties.removeChild(previous);
  }
  properties.appendChild(node.ownerDocument.createElementNS(A, 'a:noAutofit'));
  properties.setAttribute('wrap', element.text.wrap === false ? 'none' : 'square');
};
