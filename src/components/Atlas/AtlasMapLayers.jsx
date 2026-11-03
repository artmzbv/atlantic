import React, { useState } from 'react';
import { MAP_LAYERS, normalizeMapLayers } from '../../utils/atlasMapLayers';

const AtlasMapLayers = ({ id, layers, onLayers, onClose }) => {
  const available = layers.filter(layer => layer.source);
  const [selected, setSelected] = useState(available[0].id);
  const current = available.find(layer => layer.id === selected) || available[0];
  const change = (id, values) => {
    const changed = layers.map(layer => layer.id === id ? { ...layer, ...values } : layer);
    const added = changed.find(layer => layer.id === id);
    onLayers(values.visible && added.source ? [added, ...changed.filter(layer => layer.id !== id)] : changed);
  };
  return <aside className="atlas-layers" id={id} aria-label="Слои карты" onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); onClose(); }
  }}>
    <ul className="atlas-layers__list">{available.map(layer => <li key={layer.id}
      className={`atlas-layers__row${current.id === layer.id ? ' atlas-layers__row_selected' : ''}`}>
      <input className="atlas-layers__visibility" type="checkbox" checked={layer.visible}
        aria-label={`Показать: ${layer.name}`} onChange={event => {
          setSelected(layer.id); change(layer.id, { visible: event.target.checked });
        }} />
      <button type="button" className="atlas-layers__name" aria-pressed={current.id === layer.id}
        onClick={() => setSelected(layer.id)}>{layer.name}</button>
    </li>)}</ul>
    <label className="atlas-layers__opacity">
      <span className="atlas-layers__opacity-label">Непрозрачность <b>{current.opacity}%</b></span>
      <input type="range" min="0" max="100" value={current.opacity} aria-label={`Непрозрачность: ${current.name}`}
        onChange={event => change(current.id, { opacity: Number(event.target.value) })} />
    </label>
    <button type="button" className="atlas-text-button atlas-layers__reset"
      onClick={() => onLayers(normalizeMapLayers(MAP_LAYERS))}>Сбросить слои</button>
  </aside>;
};

export default AtlasMapLayers;
