import layout from '../data/sheet/layout.json';
import { plainText } from './atlasData';

const INDICATORS = [
  { id: 'gdp_ppp', labelId: 'TextBox 3640', rankId: 'gdp_ppp_rank' },
  { id: 'gdp_n', labelId: 'TextBox 3659', rankId: 'gdp_n_rank' },
  { id: 'pop', labelId: 'TextBox 3664', rankId: 'pop_rank' },
  { id: 'fert', labelId: 'TextBox 3650', rankId: 'fert_rank' },
  { id: 'sur', labelId: 'TextBox 3667', rankId: 'sur_rank' },
  { id: 'gdp_pc_ppp', labelId: 'TextBox 3644', rankId: 'gdp_pc_ppp_rank' },
  { id: 'sov_r', labelId: 'TextBox 3622', detailId: 'sov_sour' },
  { id: 'res', labelId: 'TextBox 29', detailId: 'res_year' },
  { id: 'tr_b', labelId: 'TextBox 25', detailId: 'tr_b_year' },
];

// Intro читает те же поля, что и шапка первого листа брифа.
// Из шаблона берём только общие подписи: ни числа, ни текст Мадагаскара
// не должны подставляться вместо отсутствующих данных другой страны.
export const countryIntro = (country) => {
  const hidden = new Set(country.hidden || []);
  const sheet = layout.sheet1Variants?.[country.code] || layout.sheets.find(item => item.index === 1);
  const paragraphs = id => hidden.has(`p1-${id}`) ? [] : country.text?.[`p1-${id}`] || [];
  const content = id => id ? plainText(paragraphs(id)) : '';
  const caption = id => {
    const key = `p1-${id}`;
    if (hidden.has(key)) return '';
    if (country.text?.[key] !== undefined) return content(id);
    return plainText(sheet?.elements.find(item => item.id === key)?.text?.paragraphs);
  };
  const missing = value => !value || /^(?:—|–|-|н\/д)$/i.test(value);
  const reserveComment = missing(content('res')) ? '' : content('res_comment');

  return {
    title: content('title') || country.name,
    description: paragraphs('description').map(paragraph => plainText([paragraph])).filter(Boolean),
    // У островных стран основной рисунок скрыт и заменён вариантом #N.
    showMap: (sheet?.elements || []).some(element => /^p1-header_map(?:#\d+)?$/.test(element.id) && !hidden.has(element.id)),
    indicators: INDICATORS.map(({ id, labelId, rankId, detailId }) => {
      const value = content(id);
      const isMissing = missing(value);
      return {
        id,
        // Звёздочка у резервов нужна только при заполненном примечании.
        label: caption(labelId).replace(/\s*\*\s*$/, ''),
        value: isMissing ? 'Нет данных' : value,
        isMissing,
        rank: isMissing ? '' : content(rankId),
        detail: isMissing ? '' : content(detailId),
        hasComment: id === 'res' && Boolean(reserveComment),
      };
    }),
    explanation: caption('sources_explanation'),
    source: caption(country.code === 'SSD' ? 'sources_metrics_alt_south_sudan' : 'sources_metrics'),
    reserveComment,
  };
};
