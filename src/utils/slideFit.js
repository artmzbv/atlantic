// Подгонка текста под рамку слайда.
//
// Блоки слайда нарисованы под страну-образец, а у других текст длиннее:
// названия портов, заголовок страны. Кегль ужимается ровно настолько,
// чтобы текст влез в рамку — как это делает импорт для карточек проектов
// и строки об островах. Ширину меряем настоящими метриками шрифта через
// canvas, а не средней шириной знака: у кириллицы она сильно плавает.

const LINE = 1.2;          // межстрочный, как в вёрстке листа
const MIN_SCALE = 0.62;    // мельче текст уже не читается
const STEP = 0.02;

let canvas = null;

export const measure = (text, font) => {
  if (!canvas) canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  context.font = font;
  return context.measureText(text).width;
};

const runsOf = (paragraphs) => (paragraphs || []).map((paragraph) => (
  Array.isArray(paragraph) ? paragraph : (paragraph.runs || [])
));

const runText = (run) => (typeof run === 'string' ? run : (run.t || ''));

const runFont = (run, size, base) => {
  const weight = (run && run.b) ? 'bold ' : '';
  const italic = (run && run.i) ? 'italic ' : '';
  const family = (run && run.font) || base.font || 'Arial';
  return `${italic}${weight}${size}px ${family}`;
};

const paragraphOf = (paragraph) => (Array.isArray(paragraph)
  ? { runs: paragraph }
  : (paragraph || { runs: [] }));

const runOf = (run) => (typeof run === 'string' ? { t: run } : (run || {}));

// Высота текста при заданном масштабе кегля — так, как его нарисует
// SheetText: строка абзаца — 1,2 его самого крупного кегля (заголовок
// 16 pt и подпись 8 pt — разные строки), слово меряется шрифтом своего
// прогона («202» + «3» — одно слово), отступ маркера сужает строку.
// Абзац без прогонов — отбивка в строку соседнего кегля; абзац из пустых
// прогонов строки не даёт.
const heightAt = (paragraphs, width, base, scale) => {
  const list = (paragraphs || []).map(paragraphOf);
  let lines = 0;
  let height = 0;
  list.forEach((paragraph, index) => {
    const runs = (paragraph.runs || []).map(runOf);
    if (!runs.length) {
      const around = [...list.slice(0, index).reverse(), ...list.slice(index + 1)];
      const donor = around.find((item) => (item.runs || []).length);
      const size = ((donor && runOf(donor.runs[0]).sz) || base.sz) * scale;
      lines += 1;
      height += size * LINE;
      return;
    }
    if (!runs.map(runText).join('').length) return;
    const size = Math.max(...runs.map((run) => run.sz || base.sz)) * scale;
    const room = Math.max(width - (paragraph.marginLeft || 0), 10);
    let count = 1;
    let used = 0;
    let word = 0;
    let space = 0;
    const place = () => {
      if (!word) return;
      if (used && used + space + word > room) {
        count += 1;
        used = word;
      } else {
        used += (used ? space : 0) + word;
      }
      word = 0;
    };
    runs.forEach((run) => {
      const font = runFont(run, (run.sz || base.sz) * scale, base);
      // неразрывный пробел строку не рвёт (так же и браузер, и PowerPoint):
      // им склеены короткие слова с соседними; «\n» — перенос из шаблона
      runText(run).split(/([^\S\u00a0]+)/).forEach((piece) => {
        if (!piece) return;
        if (/^[^\S\u00a0]+$/.test(piece)) {
          place();
          const breaks = piece.split('\n').length - 1;
          if (breaks) {
            count += breaks;
            used = 0;
          }
          space = measure(' ', font);
        } else {
          word += measure(piece, font);
        }
      });
    });
    place();
    lines += count;
    height += count * size * LINE;
  });
  return { lines, height };
};

// Высота текста по ширине рамки (без полей), px.
export const textHeight = (paragraphs, width) => heightAt(paragraphs, width, { sz: 12, font: 'Arial' }, 1).height;

// Масштаб кегля, при котором текст влезает в рамку. 1 — ужимать не надо.
export const fitScale = (paragraphs, box, pad) => {
  if (!paragraphs || !paragraphs.length || !box) return 1;
  const [, , boxWidth, boxHeight] = box;
  const [left = 0, top = 0, right = 0, bottom = 0] = pad || [];
  const width = Math.max(boxWidth - left - right, 10);
  const height = Math.max(boxHeight - top - bottom, 10);
  const base = { sz: 12, font: 'Arial' };

  const полная = heightAt(paragraphs, width, base, 1);
  if (полная.height <= height + 0.5) return 1;
  // рамка ниже одной строки — так нарисовано в шаблоне (подписи годов
  // в плитках): ужимать нечего, текст и должен выступать за неё
  if (полная.lines === 1) return 1;
  for (let scale = 1 - STEP; scale >= MIN_SCALE; scale -= STEP) {
    if (heightAt(paragraphs, width, base, scale).height <= height + 0.5) {
      return Number(scale.toFixed(2));
    }
  }
  return MIN_SCALE;
};

// Раскладка легенды графика так, как её делает PowerPoint (замерено по
// рендеру шаблона слайда): пункты влезают в строку — одна строка с
// равными просветами; не влезают — сетка колонок одной ширины, пункт
// шириной по самому длинному стоит по центру своей колонки. Кегль не
// ужимается. Ширина пункта PowerPoint — 1,049 текста + 4,6 px, маркер
// стоит в 3,5 px от его левого края (сверено по ж/д и генерации).
const LEGEND_KEY = 0.5;       // маркер, em
const LEGEND_KEY_GAP = 2;     // от маркера до текста, px

export const legendPlan = (names, size, width, {
  measureLine = (line, px) => measure(line, `${px}px Arial`),
  gridPadding = 0,
} = {}) => {
  if (!names.length || !size || !width) return null;
  // имя ряда с переносом («с твердым» / «покрытием») — ширина по длинной строке
  const widths = names.map((name) => Math.max(
    ...String(name).split('\n').map((line) => measureLine(line, size))
  ));
  // в строку — по ширине пункта PowerPoint (1,049 текста + 4,6 px): по
  // более узкой мерке у Кабо-Верде (импорт, 208,7 px при 208,3) веб ставил
  // строку, а PowerPoint переносил и три пункта из шести выбрасывал
  const inRow = widths.reduce((sum, w) => sum + Math.max(
    w + size * LEGEND_KEY + LEGEND_KEY_GAP, 1.049 * w + 4.6
  ), 0);
  if (inRow <= width) return { mode: 'row' };
  const widest = Math.max(...widths);
  const entry = 1.049 * widest + 4.6;
  const columnWidth = gridPadding
    ? Math.max(entry, widest + size * LEGEND_KEY + LEGEND_KEY_GAP + gridPadding)
    : entry;
  // строки PowerPoint выравнивает: шесть пунктов при месте на четыре
  // колонки — 3 + 3, пять — 3 + 2 (сверено по рендеру импорта Кабо-Верде)
  const fit = Math.max(1, Math.min(names.length, Math.floor(width / columnWidth)));
  const columns = Math.ceil(names.length / Math.ceil(names.length / fit));
  return {
    mode: 'grid',
    columns,
    indent: Number((Math.max(0, (width / columns - entry) / 2) + 3.5).toFixed(2)),
  };
};

// Высота абзацев так, как её считает PowerPoint: строка — 1,2 кегля
// своего абзаца (заголовок 16 pt и буллит 14 pt — разные строки), перенос
// по словам. indents — отступ абзаца слева (маркер списка): на него
// строка короче.
export const paragraphsHeight = (paragraphs, width, indents = [], scale = 1) => {
  const base = { sz: 12, font: 'Arial' };
  return runsOf(paragraphs).reduce((sum, runs, index) => {
    const size = ((runs[0] && runs[0].sz) || base.sz) * scale;
    const font = runFont(runs[0], size, base);
    const room = Math.max(width - (indents[index] || 0), 10);
    let lines = 1;
    let used = 0;
    // неразрывный пробел строку не рвёт — как в heightAt
    runs.map(runText).join('').split(/[^\S\u00a0]+/).filter(Boolean).forEach((word) => {
      const w = measure(word, font);
      const space = used ? measure(' ', font) : 0;
      if (used + space + w > room && used) {
        lines += 1;
        used = w;
      } else {
        used += space + w;
      }
    });
    return sum + lines * size * LINE;
  }, 0);
};

// Те же абзацы, но с ужатым кеглем.
export const scaleParagraphs = (paragraphs, scale) => {
  if (scale >= 1) return paragraphs;
  return (paragraphs || []).map((paragraph) => {
    const runs = Array.isArray(paragraph) ? paragraph : (paragraph.runs || []);
    const scaled = runs.map((run) => (typeof run === 'string'
      ? { t: run, sz: Number((12 * scale).toFixed(2)) }
      : { ...run, sz: Number(((run.sz || 12) * scale).toFixed(2)) }));
    return Array.isArray(paragraph) ? scaled : { ...paragraph, runs: scaled };
  });
};
