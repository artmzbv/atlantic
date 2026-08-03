// Форматирование чисел — одинаковое на графиках, в плитках и в PPTX.

export const formatNumber = (value, digits = 1) => {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : digits,
    maximumFractionDigits: digits,
  }).format(value);
};

// Компактная подпись для осей: 12 400 → 12,4 тыс.
export const formatCompact = (value) => {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  const abs = Math.abs(value);
  if (abs >= 1000) return `${formatNumber(value / 1000, 1)} тыс.`;
  return formatNumber(value, abs < 10 ? 1 : 0);
};

export const formatDate = (date = new Date()) =>
  date.toISOString().slice(0, 10);
