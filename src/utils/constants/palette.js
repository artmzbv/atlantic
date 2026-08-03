// Единая палитра серий: те же цвета в вебе и в PPTX.
// Значения продублированы в src/index.css (--series-N) — менять в обоих местах.
export const SERIES_COLORS = [
  '#1B4F72',
  '#E7B43C',
  '#2E8B7A',
  '#C8102E',
  '#7D5BA6',
  '#4C6A81',
];

// pptxgenjs ждёт HEX без решётки
export const toPptxColor = (hex) => hex.replace('#', '').toUpperCase();

// цвет серии по её порядковому номеру
export const seriesColor = (index) => SERIES_COLORS[index % SERIES_COLORS.length];
