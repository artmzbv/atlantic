export const MAP_COLORS = ['#dbe5ec', '#adc6d7', '#7ca2bd', '#497b9e', '#1b4f72'];

export const MAP_LAYERS = [
  { id: 'islands', name: 'Островные маркеры', visible: true, opacity: 100 },
  { id: 'boundaries', name: 'Границы стран', visible: true, opacity: 100 },
  { id: 'indicator', name: 'Показатель по странам', visible: true, opacity: 100 },
  { id: 'oceans', name: 'Подписи океанов', visible: true, opacity: 100 },
  { id: 'grid', name: 'Сетка', visible: true, opacity: 100 },
  { id: 'fiber', name: 'Международные оптоволоконные сети', visible: false, opacity: 100,
    kind: 'lines', short: 'Оптоволокно', source: '/atlas/layers/abwm_all_lines.geojson', color: '#E7B43C' },
  { id: 'capitals', name: 'Столицы', visible: false, opacity: 100, kind: 'points',
    short: 'Столицы', source: '/atlas/layers/africa_capitals.geojson', sourceLabel: 'africa_capitals.gpkg', color: '#102039' },
];
export const MAP_LAYERS_KEY = 'atlas.map.layers.v1';

export const normalizeMapLayers = stored => {
  const known = new Map(MAP_LAYERS.map(layer => [layer.id, layer]));
  const result = [];
  (Array.isArray(stored) ? stored : []).forEach(item => {
    const original = known.get(item?.id);
    if (!original) return;
    known.delete(item.id);
    result.push({ ...original,
      visible: typeof item.visible === 'boolean' ? item.visible : original.visible,
      opacity: typeof item.opacity === 'number' && Number.isFinite(item.opacity)
        ? Math.min(100, Math.max(0, item.opacity)) : original.opacity,
    });
  });
  return result.concat([...known.values()].map(layer => ({ ...layer })));
};

export const readMapLayers = () => {
  try { return normalizeMapLayers(JSON.parse(localStorage.getItem(MAP_LAYERS_KEY))); }
  catch { return normalizeMapLayers(null); }
};

export const moveMapLayer = (layers, id, offset) => {
  const index = layers.findIndex(layer => layer.id === id);
  const target = index + offset;
  if (index < 0 || target < 0 || target >= layers.length) return layers;
  const result = [...layers];
  [result[index], result[target]] = [result[target], result[index]];
  return result;
};
