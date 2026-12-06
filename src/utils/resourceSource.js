const linkName = (value, name, href) => {
  if (Array.isArray(value)) return value.flatMap((part) => {
    const linked = linkName(part, name, href);
    return Array.isArray(part) ? [linked] : linked;
  });
  if (value?.runs) return { ...value, runs: linkName(value.runs, name, href) };
  const text = typeof value === 'object' ? value?.t : value;
  if (typeof text !== 'string' || value?.href) return [value];
  const index = text.indexOf(name);
  if (index < 0) return [value];
  const run = typeof value === 'object' ? value : {};
  const parts = [];
  if (index) parts.push({ ...run, t: text.slice(0, index) });
  parts.push({ ...run, t: name, href });
  if (index + name.length < text.length) parts.push({ ...run, t: text.slice(index + name.length) });
  return parts;
};

export const resourceSource = (element, value, data, chart) => {
  if (element?.name !== 'top_com_source' || data?.resources_rank_scope !== 'world') return null;
  const name = String(data.resources_source || '').trim();
  const href = String(data.resources_source_url || '').trim();
  const available = chart?.box ? chart.box[0] + chart.box[2] - element.box[0] : element.box[2];
  return {
    value: name && /^https?:\/\//i.test(href) ? linkName(value, name, href) : value,
    box: [element.box[0], element.box[1], Math.max(element.box[2], Math.min(320, available)), element.box[3]],
    style: { pad: element.text?.pad || [0, 0, 0, 0], wrap: true,
      anchor: element.text?.anchor || 'flex-start', preserveSize: true },
  };
};
