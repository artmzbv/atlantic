const flat = value => Array.isArray(value) ? value.map(flat).join('')
  : value && typeof value === 'object' ? flat(value.runs ?? value.t) : String(value ?? '');

export const hasExternalDebtRecord = data => data?.debt_source_sheet === 'debt'
  && ['reported', 'zero', 'unavailable'].includes(data.debt_status);

// PPG и общий внешний долг имеют разные границы охвата.
export const externalDebtText = (element, value, data, templateId, chart) => {
  if (!hasExternalDebtRecord(data) || !element?.text || !element.box) return null;
  const name = element.semanticName || element.name;
  const style = { pad: element.text.pad || [0, 0, 0, 0], wrap: true,
    anchor: element.text.anchor || 'flex-start', preserveSize: true };
  if (name === 'debt_caption') {
    const rows = Array.isArray(value) ? value : [[value || '']];
    const text = templateId === 'template_1' ? rows.map(row => [flat(row)
      .replace('Внешний публичный и гарантированный долг', 'Внешний PPG-долг')]) : rows;
    return { value: text, style,
      ...(templateId === 'template_3' ? { box: [element.box[0], element.box[1], element.box[2], Math.max(26, element.box[3])] } : {}) };
  }
  if (name === 'debt_source') {
    return { value, style, box: [element.box[0], element.box[1],
      Math.max(templateId === 'template_3' ? 430 : 359.2, element.box[2]), element.box[3]] };
  }
  if (name !== 'debt_note') return null;
  const supplied = flat(value).trim()
    ? (Array.isArray(value) ? value : value?.runs ? [value] : [[value]]) : null;
  if (data.debt_status === 'reported') return {
    value: supplied || [['PPG – публичный и гарантированный государством внешний долг.']], style,
  };
  const text = data.debt_status === 'zero'
    ? 'Нулевое значение относится к PPG, а не к совокупному внешнему долгу.'
    : 'Сопоставимые данные по внешнему PPG-долгу отсутствуют.';
  const box = chart?.box;
  return { value: supplied || [[text]], style,
    ...(box ? { box: [box[0] + 9.5, box[1] + 9.5, Math.max(box[2] - 19, 1), Math.max(box[3] - 19, 1)] } : {}) };
};
