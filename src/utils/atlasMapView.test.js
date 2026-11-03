import { INITIAL_MAP_VIEW, clampMapView, mapViewBox, prepareLineLayer, preparePointLayer, zoomMapView } from './atlasMapView';

test('zoom preserves the map point under the cursor and stays inside the continent extent', () => {
  const point = { x: 320, y: 220 };
  const next = zoomMapView(INITIAL_MAP_VIEW, 2, point);
  expect(next.scale).toBe(2);
  expect((point.x - next.x) * next.scale).toBe(point.x - INITIAL_MAP_VIEW.x);
  expect((point.y - next.y) * next.scale).toBe(point.y - INITIAL_MAP_VIEW.y);
  expect(zoomMapView(next, 0.01)).toEqual(INITIAL_MAP_VIEW);
  expect(clampMapView({ x: -1000, y: 9000, scale: 2 })).toEqual({ x: 137.5, y: 341.25, scale: 2 });
  expect(mapViewBox(INITIAL_MAP_VIEW)).toBe('0 0 550 455');
});

test('capital markers keep the supplied city names and country links', () => {
  const layer = preparePointLayer({ type: 'FeatureCollection', features: [
    { id: 1, properties: { ISO3: 'KEN', CAP_RU: 'Найроби', CTR_RU: 'Кения' }, geometry: { type: 'Point', coordinates: [36.8, -1.3] } },
  ] });
  expect(layer.kind).toBe('points');
  expect(layer.points[0]).toMatchObject({ code: 'KEN', name: 'Найроби', country: 'Кения' });
  expect(layer.points[0].point.every(Number.isFinite)).toBe(true);
});

test('prepared vector layers retain separate line segments and reject unsupported coordinates', () => {
  const data = { type: 'FeatureCollection', features: [{ geometry: { type: 'MultiLineString', coordinates: [
    [[0, 0], [1, 1]], [[2, 2], [3, 3]],
  ] } }] };
  const layer = prepareLineLayer(data);
  expect(layer.featureCount).toBe(1);
  expect(layer.path.match(/M/g)).toHaveLength(2);
  expect(layer.path.match(/L/g)).toHaveLength(2);
  expect(() => prepareLineLayer({ ...data, crs: { properties: { name: 'EPSG:3857' } } })).toThrow('WGS84');
});
