import React, { useMemo, useState } from 'react';
import { COUNTRIES } from '../../data/countries';
import { REGIONS, countryMetric, countryRegion, downloadAtlasCsv, filterCountries, sortedCountries } from '../../utils/atlasData';
import Icon from './AtlasIcon';

const AtlasDirectory = ({ countriesRef, onCountry, selectedCode }) => {
  const [query, setQuery] = useState('');
  const [region, setRegion] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [order, setOrder] = useState({ key: 'growth', descending: true });
  const filtered = useMemo(() => filterCountries(COUNTRIES, query, region), [query, region]);
  const ordered = useMemo(() => sortedCountries(filtered, order.key, order.descending), [filtered, order]);
  const shown = showAll ? ordered : ordered.slice(0, 10);
  const sortBy = key => setOrder(current => ({ key, descending: current.key === key ? !current.descending : key !== 'name' }));
  return <section className="atlas-directory atlas-section" ref={countriesRef} aria-labelledby="atlas-directory-heading"><div className="atlas-section__top"><div><h2 id="atlas-directory-heading" className="atlas-section__title">Исследуйте страны<span className="atlas-section__subtitle">{filtered.length} из 54</span></h2></div><button className="atlas-button atlas-button_light" type="button" disabled={!filtered.length} onClick={() => downloadAtlasCsv(filtered)}><Icon name="download" size={16} /> Скачать выборку</button></div><div className="atlas-filters"><label className="atlas-search atlas-search_compact"><Icon name="search" size={17} /><input aria-label="Поиск в таблице стран" value={query} placeholder="Название страны" onChange={event => {
              setQuery(event.target.value);
              setShowAll(false);
            }} className="atlas-search__input" /></label><div className="atlas-regions" role="group" aria-label="Регион"><button type="button" aria-pressed={!region} onClick={() => {
              setRegion('');
              setShowAll(false);
            }} className="atlas-regions__button">Вся Африка</button>{Object.values(REGIONS).map(name => <button type="button" aria-pressed={region === name} key={name} onClick={() => {
              setRegion(name);
              setShowAll(false);
            }} className="atlas-regions__button">{name.replace(' Африка', '')}</button>)}</div></div><div className="atlas-table-wrap"><table className="atlas-table"><thead><tr>{[['name', 'Страна'], ['population', 'Население, млн'], ['gdp', 'ВВП, млрд долл.'], ['growth', 'Рост ВВП, %']].map(([key, label]) => <th key={key} aria-sort={order.key === key ? order.descending ? 'descending' : 'ascending' : 'none'} className={`atlas-table__heading${key === 'name' ? ' atlas-table__heading_name' : ''}`}><button type="button" onClick={() => sortBy(key)} className="atlas-table__sort">{label} <span className="atlas-table__sort-arrow">{order.key === key ? order.descending ? '↓' : '↑' : '↕'}</span></button></th>)}<th className="atlas-table__heading"><span className="atlas-sr-only">Профиль</span></th></tr></thead><tbody>{shown.map(item => <tr key={item.code} className={`atlas-table__row${item.code === selectedCode ? ' atlas-table__row_selected' : ''}`}><td className="atlas-table__cell atlas-table__cell_name"><button className="atlas-country-link" type="button" onClick={() => onCountry(item.code)}><span className="atlas-country-code">{item.code}</span><span className="atlas-country-link__label"><strong className="atlas-country-link__name">{item.name}</strong><small className="atlas-table__detail">{countryRegion(item.code)}</small></span></button></td>{['population', 'gdp', 'growth'].map(key => {
                  const data = countryMetric(item, key);
                  return <td key={key} className="atlas-table__cell"><span className={key === 'growth' && data.value !== null ? `atlas-growth ${data.value < 0 ? 'atlas-growth_negative' : ''}` : ''}>{data.display}{key === 'growth' && data.value !== null ? '%' : ''}</span><small className="atlas-table__detail">{data.year}</small></td>;
                })}<td className="atlas-table__cell"><button type="button" className="atlas-table__open" aria-label={`Открыть профиль: ${item.name}`} onClick={() => onCountry(item.code)}><Icon size={17} /></button></td></tr>)}</tbody></table>{!filtered.length && <div className="atlas-empty">Нет стран по выбранным условиям. <button type="button" onClick={() => {
              setQuery('');
              setRegion('');
            }} className="atlas-text-button">Сбросить фильтры</button></div>}</div><div className="atlas-directory__bottom"><span>Значения и точность — как в текущих брифах.</span>{ordered.length > 10 && <button type="button" onClick={() => setShowAll(!showAll)} className="atlas-text-button">{showAll ? 'Свернуть список' : `Все страны (${ordered.length})`} <span>{showAll ? '−' : '+'}</span></button>}</div></section>;
};
export default AtlasDirectory;
