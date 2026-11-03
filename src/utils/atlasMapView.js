export const MAP_WIDTH = 550;
export const MAP_HEIGHT = 455;
export const INITIAL_MAP_VIEW = { x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2, scale: 1 };
export const projectMapPoint = ([lon, lat]) => [(lon + 27) * 5.8, (39 - lat) * 5.8];

export const clampMapView = view => {
  const scale = view.scale >= 6 - 1e-9 ? 6 : view.scale <= 1 + 1e-9 ? 1 : view.scale;
  const halfWidth = MAP_WIDTH / scale / 2;
  const halfHeight = MAP_HEIGHT / scale / 2;
  return { scale,
    x: Math.max(halfWidth, Math.min(MAP_WIDTH - halfWidth, view.x)),
    y: Math.max(halfHeight, Math.min(MAP_HEIGHT - halfHeight, view.y)),
  };
};

export const zoomMapView = (view, factor, point = view) => {
  const scale = Math.max(1, Math.min(6, view.scale * factor));
  return clampMapView({ scale,
    x: point.x - (point.x - view.x) * view.scale / scale,
    y: point.y - (point.y - view.y) * view.scale / scale,
  });
};

export const mapViewBox = view => `${view.x - MAP_WIDTH / view.scale / 2} ${view.y - MAP_HEIGHT / view.scale / 2} ${MAP_WIDTH / view.scale} ${MAP_HEIGHT / view.scale}`;

export const prepareLineLayer = data => {
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw new Error('Некорректный GeoJSON');
  const crs = data.crs?.properties?.name;
  if (crs && !/(?:4326|CRS84)$/i.test(crs)) throw new Error('Для слоя нужны координаты WGS84');
  const paths = data.features.flatMap(feature => {
    const geometry = feature.geometry;
    if (!geometry) return [];
    const lines = geometry.type === 'LineString' ? [geometry.coordinates]
      : geometry.type === 'MultiLineString' ? geometry.coordinates : null;
    if (!lines) throw new Error('Ожидается слой линий');
    return lines.map(line => line.map((point, index) => {
      if (!Number.isFinite(point[0]) || !Number.isFinite(point[1]) || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) {
        throw new Error('Некорректные координаты слоя');
      }
      const [x, y] = projectMapPoint(point);
      return `${index ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`;
    }).join(''));
  });
  return { kind: 'lines', path: paths.join(''), featureCount: data.features.length };
};

export const preparePointLayer = data => {
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw new Error('Некорректный GeoJSON');
  const points = data.features.map((feature, index) => {
    const coordinates = feature.geometry?.coordinates;
    if (feature.geometry?.type !== 'Point' || !Number.isFinite(coordinates?.[0]) || !Number.isFinite(coordinates?.[1])
      || Math.abs(coordinates[0]) > 180 || Math.abs(coordinates[1]) > 90) throw new Error('Некорректный точечный слой');
    const properties = feature.properties || {};
    return { id: feature.id ?? index, point: projectMapPoint(coordinates), code: properties.ISO3,
      name: properties.CAP_RU || properties.CAP_EN || properties.name || '', country: properties.CTR_RU || '' };
  });
  return { kind: 'points', points, featureCount: points.length };
};

const lineCache = new Map();
export const loadMapLayer = layer => {
  const source = layer.source;
  if (!lineCache.has(source)) {
    lineCache.set(source, fetch(`${process.env.PUBLIC_URL || ''}${source}`)
      .then(response => { if (!response.ok) throw new Error('Слой не найден'); return response.json(); })
      .then(data => layer.kind === 'points' ? preparePointLayer(data) : prepareLineLayer(data))
      .catch(error => { lineCache.delete(source); throw error; }));
  }
  return lineCache.get(source);
};
