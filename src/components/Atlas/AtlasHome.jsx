import React, { useMemo, useRef, useState } from 'react';
import { COUNTRIES } from '../../data/countries';
import { METRICS, filterCountries } from '../../utils/atlasData';
import { atlasHref } from '../../utils/route';
import AtlasDirectory from './AtlasDirectory';
import AtlasMap from './AtlasMap';
import Icon from './AtlasIcon';

const AtlasHome = ({ onCountry }) => {
  const [metric, setMetric] = useState('growth');
  const [query, setQuery] = useState('');
  const directoryRef = useRef(null);
  const results = useMemo(() => filterCountries(COUNTRIES, query), [query]);

  return <>
    <section className="atlas-explore" aria-labelledby="atlas-home-heading">
      <aside className="atlas-explore__sidebar">
        
        <h1 className="atlas-explore__title" id="atlas-home-heading">Исследуйте <br className="atlas-explore__break" />Африку</h1>
        <p className="atlas-explore__intro">Выберите страну на карте, чтобы открыть её экономику, энергетику, население и цифровую среду.</p>
        <div className="atlas-search">
          <Icon name="search" size={18} />
          <input className="atlas-search__input" aria-label="Найти страну" placeholder="Страна или ISO-код"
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
        <label className="atlas-explore__metric">Показатель на карте
          <select className="atlas-select" value={metric} onChange={event => setMetric(event.target.value)}>
            {METRICS.map(item => <option value={item.key} key={item.key}>{item.label}</option>)}
          </select>
        </label>
        <div className="atlas-explore__suggestions">
          
          {['KEN', 'NGA', 'ZAF'].map(code => <a className="atlas-explore__country" href={atlasHref(code)} key={code}>
            {COUNTRIES.find(item => item.code === code)?.name}<Icon size={16} />
          </a>)}
        </div>
        <button type="button" className="atlas-text-button atlas-explore__directory" onClick={() => directoryRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>
          Все страны и показатели <Icon size={16} />
        </button>
      </aside>
      <div className="atlas-explore__map">
        <AtlasMap countries={COUNTRIES} metric={metric} />
      </div>
    </section>
    <AtlasDirectory countriesRef={directoryRef} onCountry={onCountry} />
  </>;
};

export default AtlasHome;
