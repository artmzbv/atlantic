import { MAP_LAYERS, moveMapLayer, normalizeMapLayers } from './atlasMapLayers';

test('layer preferences retain order and visibility while recovering unknown or duplicate entries', () => {
  const layers = normalizeMapLayers([
    { id: 'grid', visible: false, opacity: 35 },
    { id: 'grid', opacity: 100 }, { id: 'unknown' }, { id: 'indicator', opacity: 140 },
  ]);
  expect(layers.map(layer => layer.id)).toEqual(['grid', 'indicator', 'islands', 'boundaries', 'oceans', 'fiber', 'capitals']);
  expect(layers[0]).toMatchObject({ visible: false, opacity: 35 });
  expect(layers[1].opacity).toBe(100);
  expect(layers).toHaveLength(MAP_LAYERS.length);
});

test('a layer can be moved without changing its settings or losing another layer', () => {
  const layers = normalizeMapLayers(null);
  const reordered = moveMapLayer(layers, 'indicator', -1);
  expect(reordered.map(layer => layer.id)).toEqual(['islands', 'indicator', 'boundaries', 'oceans', 'grid', 'fiber', 'capitals']);
  expect(reordered.find(layer => layer.id === 'indicator')).toEqual(layers[2]);
  expect(layers.map(layer => layer.id)).toEqual(MAP_LAYERS.map(layer => layer.id));
  expect(moveMapLayer(layers, 'islands', -1)).toBe(layers);
});

test('invalid saved settings recover the complete default map', () => {
  expect(normalizeMapLayers(null)).toEqual(MAP_LAYERS);
  expect(normalizeMapLayers([{ id: 'grid', opacity: NaN, visible: 'false' }])[0]).toEqual(MAP_LAYERS[4]);
});
