import React, { useMemo } from 'react';
import { countryMetric, formatValue } from '../../utils/atlasData';
import { MAP_COLORS } from '../../utils/atlasMapLayers';

const AtlasMapLegend = ({ countries, metric, layers = [] }) => {
  const values = useMemo(() => countries.map(country => countryMetric(country, metric).value)
    .filter(value => value !== null).sort((a, b) => a - b), [countries, metric]);
  return <div className="atlas-map__legend">
    <div className="atlas-map__scale">
      <div className="atlas-map__swatches">{[...MAP_COLORS].reverse().map(color => <i className="atlas-map__swatch" key={color} style={{ background: color }} />)}</div>
      <div className="atlas-map__scale-labels">
        <span>{formatValue(values[values.length - 1])}</span>
        <span>{formatValue(values[0])}</span>
      </div>
    </div>
    <span className="atlas-map__unavailable"><i className="atlas-map__swatch atlas-map__swatch_missing" /> Нет данных</span>
    {layers.filter(layer => layer.visible && layer.source).map(layer => <span className={`atlas-map__overlay-key${layer.kind === 'points' ? ' atlas-map__overlay-key_points' : ''}`} key={layer.id} title={layer.name}>
      <i style={{ borderColor: layer.color, ...(layer.kind === 'points' ? { background: layer.color } : {}) }} />{layer.short || layer.name}
    </span>)}
  </div>;
};

export default AtlasMapLegend;
