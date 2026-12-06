export const agroDisplayLabel = (value, templateId) => templateId === 'template_3'
  && value === 'Прочие тропические фрукты' ? 'Проч. тропич. фрукты' : value;

export const agroTextStyle = (element, chart) => {
  const name = element?.semanticName || element?.name || '';
  if (!element?.text || !element.box) return null;
  if (name === 'agro_source') {
    return { box: [element.box[0], element.box[1], Math.max(260, element.box[2]), element.box[3]],
      style: { pad: element.text.pad || [0, 0, 0, 0], wrap: false,
        anchor: element.text.anchor || 'flex-start', preserveSize: true } };
  }
  if (!/^(?:top_[1-4]_production_name|agro_others)$/.test(name) || !chart?.chart?.plot) return null;
  const count = chart.chart.categories?.length || 10;
  const height = Math.max(element.box[3], chart.box[3] * chart.chart.plot.h * 2 / count - 1);
  return { box: [element.box[0], element.box[1] + (element.box[3] - height) / 2, element.box[2], height],
    style: { pad: [0, 0, 0, 0], wrap: true, anchor: 'center', preserveSize: true, agroCrop: true,
      paragraphs: (element.text.paragraphs || []).map(paragraph => ({ ...paragraph, lineSpacing: 1,
        runs: (paragraph.runs || []).map(run => ({ ...run })) })) } };
};
