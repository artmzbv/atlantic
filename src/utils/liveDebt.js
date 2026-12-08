import { hasExternalDebtRecord } from './externalDebt';

const chartId = 'p1-debt_treemap';
const textIds = ['p1-debt_title', 'p1-debt_caption', 'p1-debt_source', 'p1-debt_note'];
const rawKeys = new Set(['ppg_debt_to_gdp_pct', 'multilateral_gdp', 'bonds_gdp',
  'top1_debt_country', 'top1_debt_value', 'top2_debt_country', 'top2_debt_value']);
const fiscalKeys = new Set(['debt_av', 'debt_$_mln', 'debt_$_bln']);
const isDebtKey = key => rawKeys.has(key) || (key.startsWith('debt_') && !fiscalKeys.has(key));

export function applyDebtBrief(country, brief) {
  if (!hasExternalDebtRecord(brief?.data)) return country;
  const data = { ...country.data };
  for (const [key, value] of Object.entries(brief.data)) {
    if (isDebtKey(key)) data[key] = value;
  }
  const text = { ...country.text };
  for (const key of textIds) {
    if (brief.text && Object.hasOwn(brief.text, key)) text[key] = brief.text[key];
  }
  const charts = { ...country.charts };
  if (brief.charts && Object.hasOwn(brief.charts, chartId)) {
    if (brief.charts[chartId] === null) delete charts[chartId];
    else charts[chartId] = brief.charts[chartId];
  }
  return { ...country, data, text, charts, hasContent: true };
}
