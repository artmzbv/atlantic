import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { COUNTRIES } from '../../data/countries';
import { METRICS, filterCountries } from '../../utils/atlasData';
import { atlasHref } from '../../utils/route';
import AtlasMap from './AtlasMap';
import AtlasSelect from './AtlasSelect';
import AtlasRanking from './AtlasRanking';
import AtlasMapLayers from './AtlasMapLayers';
import { MAP_LAYERS_KEY, normalizeMapLayers, readMapLayers } from '../../utils/atlasMapLayers';
import Icon from './AtlasIcon';

const METRIC_OPTIONS = METRICS.map(item => ({ value: item.key, label: item.label }));

const AtlasHome = ({ onCountry }) => {
  const [metric, setMetric] = useState('growth');
  const [query, setQuery] = useState('');
  const [layers, setLayers] = useState(readMapLayers);
  const activeLayers = useMemo(() => normalizeMapLayers(layers), [layers]);
  const [layersOpen, setLayersOpen] = useState(false);
  const layersId = useId();
  const layersButton = useRef(null);
  const layersCloseTimer = useRef(null);
  const results = useMemo(() => filterCountries(COUNTRIES, query), [query]);
  useEffect(() => {
    try { localStorage.setItem(MAP_LAYERS_KEY, JSON.stringify(layers)); } catch { /* Preferences are optional. */ }
  }, [layers]);
  useEffect(() => () => clearTimeout(layersCloseTimer.current), []);
  const showLayers = () => { clearTimeout(layersCloseTimer.current); setLayersOpen(true); };

  return <>
    <section className="atlas-explore" aria-labelledby="atlas-home-heading">
      <div className="atlas-explore__heading">
        <h1 className="atlas-explore__title" id="atlas-home-heading">Пора в Африку</h1>
        <h2 className="atlas-explore__ranking-title" id="atlas-ranking-heading">Страны</h2>
      </div>
      <aside className="atlas-explore__sidebar">
        <p className="atlas-explore__intro">Выберите страну на карте</p>
        <div className="atlas-explore__search">
        <div className="atlas-search">
          <Icon name="search" size={18} />
          <input className="atlas-search__input" aria-label="Найти страну" placeholder="Страна"
            value={query} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && query.trim() && results[0]) onCountry(results[0].code); }} />
          {query && <button type="button" className="atlas-icon-button" aria-label="Очистить поиск" onClick={() => setQuery('')}><Icon name="close" size={16} /></button>}
        </div>
        {query && <div className="atlas-search-results" aria-live="polite">
          {results.length ? results.slice(0, 6).map(country => (
            <a className="atlas-search-results__item" href={atlasHref(country.code)} key={country.code}>
              {country.name}<span className="atlas-search-results__code">{country.code}<Icon size={14} /></span>
            </a>
          )) : <p className="atlas-search-results__empty">Страна не найдена. Попробуйте другое название.</p>}
        </div>}
        </div>
        <div className="atlas-explore__metric">Показатель на карте
          <AtlasSelect options={METRIC_OPTIONS} value={metric} onChange={setMetric} label="Показатель на карте" />
        </div>
        <div className="atlas-explore__metric atlas-explore__layers"
          onMouseEnter={() => clearTimeout(layersCloseTimer.current)}
          onMouseLeave={() => { layersCloseTimer.current = setTimeout(() => setLayersOpen(false), 180); }}
          onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setLayersOpen(false); }}>Добавить на карту
          <button type="button" ref={layersButton} className="atlas-select atlas-dropdown__trigger atlas-explore__layers-toggle"
            aria-expanded={layersOpen} aria-controls={layersOpen ? layersId : undefined}
            onMouseEnter={showLayers} onClick={showLayers}>Слои<Icon name="chevron" size={14} /></button>
          {layersOpen && <AtlasMapLayers id={layersId} layers={activeLayers} onLayers={setLayers}
            onClose={() => { setLayersOpen(false); layersButton.current?.focus(); }} />}
        </div>
      </aside>
      <div className="atlas-explore__map">
        <AtlasMap countries={COUNTRIES} metric={metric} layers={activeLayers} />
      </div>
      <AtlasRanking countries={COUNTRIES} metric={metric} />
    </section>
  </>;
};

export default AtlasHome;
