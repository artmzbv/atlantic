const pointColor = (color) => {
  const match = String(color || '').match(/^#([a-f\d]{6})/iu);
  if (!match) return '#000000';
  const rgb = [0, 2, 4].map(index => parseInt(match[1].slice(index, index + 2), 16));
  return rgb[0] * .299 + rgb[1] * .587 + rgb[2] * .114 > 128 ? '#000000' : '#FFFFFF';
};

const isOtherCategory = name => /проч|other|^\s*остальн/iu.test(name);

// Сохраняет оформление родной диаграммы и показывает исходные процентные пункты.
export const nativeEthnicity = (element, source) => {
  const target = element.chart;
  if (!source || !target?.legend) return source;
  const reference = target.series?.[0] || {};
  const palette = reference.points || target.points || {};
  const otherIndex = (target.categories || []).findIndex(isOtherCategory);
  const otherColor = palette[otherIndex] || '#D9D9D9';
  const authoredLabels = reference.labels?.points;
  const font = reference.labels?.font || target.labels?.font || { sz: 10.67 };
  const points = (source.categories || []).map((name, index) => {
    const other = isOtherCategory(name);
    const slot = other ? otherIndex : (source.sourceIndices?.[index] || index + 1) - 1;
    const extra = !other && slot === otherIndex;
    const color = other ? otherColor : extra ? target.extraPointColor || '#586C76'
      : palette[slot] || target.extraPointColor || palette[0] || '#1E3B56';
    const authoredColor = !extra && authoredLabels?.[slot]?.font?.color;
    return { color, label: { font: { ...font, color: authoredColor || pointColor(color) } } };
  });
  return {
    ...source,
    pieLabelPosition: 'ctr',
    legendBox: (source.categories || []).some(name => String(name).length > 15)
      ? { ...target.legend.box, x: .59, w: .38, y: .03, h: .90 }
      : { ...target.legend.box, y: .08, h: .82 },
    labelNumFmt: '0',
    showVal: true,
    showPercent: false,
    series: (source.series || []).map(series => ({
      ...series,
      values: (series.values || []).map(value => Number.isFinite(value) ? Number((value * 100).toPrecision(12)) : value),
      format: '0',
      points: points.map(point => point.color),
      labels: { ...reference.labels, showVal: true, showCat: false, showPercent: false, showSer: false,
        numFmt: '0', font,
        points: Object.fromEntries(points.map((point, index) => [index, point.label])),
      },
    })),
  };
};

export const authoredLanguages = (element, data, religions) => {
  const entries = (prefix, count) => Array.from({ length: count }, (_, index) => data[`${prefix}_${index + 1}`])
    .filter(value => typeof value === 'string' && value.trim()).map(value => value.trim());
  const official = entries('off_lang', 4);
  const local = entries('local_lang', 7);
  const rows = [];
  if (official.length) rows.push(`${official.length === 1 ? 'Официальный' : 'Официальные'}: ${official.join(', ')}`);
  if (local.length) {
    const area = data.lang_local_scope ? ` (${data.lang_local_scope})` : '';
    rows.push(`Местные${area}: ${local.join(', ')}`);
  }
  if (religions) rows.push(religions);
  const count = Math.max(rows.length, element.text?.paragraphs?.length || 1);
  return Array.from({ length: count }, (_, index) => ({
    runs: [rows[index] || ''],
    bullet: rows[index] ? element.text?.paragraphs?.[Math.min(index, (element.text?.paragraphs?.length || 1) - 1)]?.bullet || '•' : null,
    marginLeft: element.text?.paragraphs?.[Math.min(index, (element.text?.paragraphs?.length || 1) - 1)]?.marginLeft || 0,
  }));
};

export const authoredEthnicitySource = (value, chart, data) => {
  const total = chart?.ethnicityTotalShare;
  if (!Number.isFinite(total) || Math.abs(total - 100) < .001) return value;
  const attributed = (value || []).filter(paragraph => JSON.stringify(paragraph).includes('href'));
  const unnamed = Array.from({ length: 6 }, (_, index) => index + 1)
    .reduce((sum, index) => sum + (!(typeof data[`eth_name_${index}`] === 'string' && data[`eth_name_${index}`].trim())
      && Number.isFinite(data[`eth_value_${index}`]) ? data[`eth_value_${index}`] : 0), 0);
  const format = number => number.toLocaleString('ru-RU', { maximumFractionDigits: 3 });
  const note = unnamed > 0 ? `Доли – ${format(total)}%; ${format(unnamed)}% без названия.`
    : `Сумма долей – ${format(total)}%.`;
  return [...attributed, [note]];
};
