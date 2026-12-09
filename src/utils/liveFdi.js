const format = (v, digits = 3) => Number.isFinite(v)
  ? v.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '';
const chartId = 'p1-investors_chart';

export function applyFdiRow(country, row) {
  if (!row) return country;
  const { partners, year, total } = row;
  const hasBreakdown = total > 0 && partners.some(p => Number.isFinite(p.share))
    && partners.every(p => !p.name || Number.isFinite(p.share));
  const rest = hasBreakdown ? Math.round((100 - partners.reduce((sum, p) => sum + (p.share ?? 0), 0)) * 1000) / 1000 : null;
  const amounts = partners.map(p => p.amount);
  const restAmount = total - amounts.reduce((sum, amount) => sum + (amount || 0), 0);
  const ru = partners.find(p => p.name === 'Russian Federation' || p.ru === 'Россия');
  const russiaNote = '(по российской юрисдикции, не учитываются вложения через др. страны)';
  const data = { ...country.data, investors_year: year, investors_total_mln: total,
    investors_total_basis: row.basis, investors_reported: row.count,
    investors_amounts_mln: [...amounts, restAmount], investors_source_sheet: 'fdi', investors_source_book: 'data.xlsx',
    investors_share_unit: 'percent', investors_russia_share_pct: ru?.share ?? null,
    investors_others_source: '100 минус сумма долей пяти инвесторов', sh_others: rest };
  const text = { ...country.text, 'p1-investors_info': [[`Основные инвесторы в ${year} г., доля в %`]],
    'p1-investors_title': [['Ключевые инвесторы']], 'p1-investors_caption': [['Доли партнеров, %']],
    'p1-investors_source': [[`Источник: МВФ (IMF DIP), ${year} г.`]],
    'p1-investors_total': [[format(total / 1000)], ['млрд долл. США']],
    'p1-inv_others': [['Другие страны']], 'p1-sh_others': [[rest === null ? '' : format(rest) + '%']],
    'p1-investors_russia_note': [[Number.isFinite(ru?.share)
      ? 'в т.ч. Россия ' + format(ru.share) + '% ' + russiaNote : russiaNote]] };
  const slices = [];
  partners.forEach((p, index) => {
    const n = index + 1;
    data['inv_' + n] = p.name;
    data['sh_inv_' + n] = p.share;
    text['p1-inv_' + n] = [[p.ru || p.name || '']];
    text['p1-sh_inv_' + n] = [[Number.isFinite(p.share) ? format(p.share) + '%' : '']];
    if (p.share > 0) slices.push({ name: p.ru || p.name, value: p.share, amount: p.amount, index: n });
  });
  if (rest > 0) slices.push({ name: 'Другие страны', value: rest, amount: restAmount, index: 6 });
  const charts = { ...country.charts };
  // Отрицательные чистые позиции могут поднять сумму топ-5 выше 100%.
  // Круговая диаграмма тогда исказила бы опубликованные доли.
  if (hasBreakdown && rest >= -0.003 && slices.length) {
    charts[chartId] = { kind: 'doughnut', categories: slices.map(p => p.name),
      series: [{ name: 'Доля накопленных ПИИ', values: slices.map(p => p.value / 100), format: '0%' }],
      sourceIndices: slices.map(p => p.index), sourceYear: year, sourceUnit: 'percent', valueScale: 0.01,
      sourceAmountsMln: slices.map(p => p.amount), totalInwardMillionUSD: total,
      nativeTitle: `Основные инвесторы в ${year} г., доля в %` };
  } else {
    delete charts[chartId];
  }
  return { ...country, data, text, charts, hasContent: true };
}
