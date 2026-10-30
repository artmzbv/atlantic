import React, { useRef, useState } from 'react';
import { COUNTRIES } from '../../data/countries';
import { METRICS, TOPICS, countryMetric, countryRows, downloadAtlasCsv, plainText } from '../../utils/atlasData';
import { atlasHref } from '../../utils/route';
import CountryChart from './AtlasCharts';
import AtlasIntro from './AtlasIntro';
import AtlasCountrySelect from './AtlasCountrySelect';
import Icon from './AtlasIcon';

const MetricCard = ({ country, metric }) => {
  const data = countryMetric(country, metric.key);
  return <div className="atlas-stat">
    <span className="atlas-stat__label">{metric.label}</span>
    <div className="atlas-stat__measurement">
      <strong className={`atlas-stat__value${data.value === null ? ' atlas-stat__value_missing' : ''}`}>{data.display}</strong>
      {data.value !== null && <small className="atlas-stat__unit">{metric.unit}</small>}
    </div>
    <p className="atlas-stat__year">{data.year}</p>
  </div>;
};

const AtlasCountry = ({ country, onCountry, onBrief }) => {
  const countries = COUNTRIES;
  const [topic, setTopic] = useState('economy');
  const [comparison, setComparison] = useState(false);
  const [secondCode, setSecondCode] = useState(country.code === 'KEN' ? 'ZAF' : 'KEN');
  const compareRef = useRef(null);
  const topicMetrics = METRICS.filter(item => item.topic === topic);
  const peer = countries.find(item => item.code === secondCode && item.code !== country.code) || countries.find(item => item.code !== country.code);
  const scrollTo = ref => ref.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  const selectCountry = code => onCountry(code);
  const openCompare = () => { setComparison(true); setTimeout(() => scrollTo(compareRef), 0); };
  const energyDescription = (country.hidden || []).includes('p1-el_text') ? '' : plainText(country.text?.['p1-el_text']);
  return <>
    <div className="atlas-country-nav">
      <nav className="atlas-breadcrumbs" aria-label="Путь страницы">
        <a className="atlas-breadcrumbs__link" href={atlasHref()}>Африка</a>
        <span aria-hidden="true">/</span><span aria-current="page">{country.name}</span>
      </nav>
      <div className="atlas-country-nav__controls">
        <AtlasCountrySelect country={country} countries={countries} onCountry={onCountry} />
        <div className="atlas-actions atlas-country-nav__actions">
          <button className="atlas-button atlas-button_light atlas-country-nav__button" type="button" onClick={() => downloadAtlasCsv([country])}>
            <Icon name="download" size={16} /> Данные CSV
          </button>
          <button className="atlas-button atlas-country-nav__button" type="button" onClick={() => onBrief(country.code)}>
            Открыть бриф <Icon size={16} />
          </button>
        </div>
      </div>
    </div>
    <AtlasIntro country={country} />
    <section className="atlas-profile atlas-section" id="atlas-country" aria-labelledby="atlas-topics-heading">
          <div className="atlas-section__top">
            <h2 id="atlas-topics-heading" className="atlas-section__title atlas-profile__title">Показатели по темам</h2>
            <button type="button" onClick={openCompare} className="atlas-button atlas-button_light">Сравнить страны <Icon name="compare" size={18} /></button>
          </div>
          <div className="atlas-tabs" role="tablist" aria-label="Тема показателей">{TOPICS.map(item => <button type="button" role="tab" aria-selected={topic === item.key} id={`atlas-tab-${item.key}`} aria-controls="atlas-topic-panel" className={`atlas-tab${topic === item.key ? ' atlas-tab_active' : ''}`} key={item.key} onClick={() => setTopic(item.key)}><span className="atlas-tab__number">{item.number}</span>{item.label}</button>)}</div>
          <div id="atlas-topic-panel" role="tabpanel" aria-labelledby={`atlas-tab-${topic}`}>
            {topic !== 'energy' && topicMetrics.length > 0 && <div className="atlas-stats">{topicMetrics.map(item => <MetricCard metric={item} country={country} key={item.key} />)}</div>}
            <div className={`atlas-profile__body ${topic === 'energy' ? 'atlas-profile__body_energy' : 'atlas-profile__body_wide'}`}>
              <div className="atlas-profile__content">
                {topic === 'energy' && energyDescription && <aside className="atlas-context atlas-context_energy">
                  <h3 className="atlas-context__title">Энергетический профиль</h3>
                  <p className="atlas-context__text">{energyDescription}</p>
                </aside>}
                <CountryChart country={country} topic={topic} />
              </div>
              {topic === 'energy' && <aside className="atlas-stats atlas-stats_energy" aria-label="Показатели энергетики">
                {topicMetrics.map(item => <MetricCard metric={item} country={country} key={item.key} />)}
              </aside>}
            </div>
          </div>
        </section>
{comparison && <section className="atlas-compare atlas-section" ref={compareRef} aria-labelledby="atlas-compare-heading"><div className="atlas-section__top"><div><h2 id="atlas-compare-heading" className="atlas-section__title">Сравнение показателей</h2></div><button type="button" className="atlas-icon-button" aria-label="Закрыть сравнение" onClick={() => setComparison(false)}><Icon name="close" /></button></div><div className="atlas-compare__selectors"><label className="atlas-compare__field">Первая страна<select value={country.code} onChange={event => selectCountry(event.target.value)} className="atlas-select">{countries.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}</select></label><Icon name="compare" /><label className="atlas-compare__field">Вторая страна<select value={peer.code} onChange={event => setSecondCode(event.target.value)} className="atlas-select">{countries.filter(item => item.code !== country.code).map(item => <option key={item.code} value={item.code}>{item.name}</option>)}</select></label></div><p className="atlas-chart__note">Годы наблюдений могут различаться: период указан рядом с каждым значением.</p><div className="atlas-table-wrap"><table className="atlas-table atlas-table_compare"><thead><tr><th className="atlas-table__heading atlas-table__heading_name">Показатель</th><th className="atlas-table__heading">{country.name}</th><th className="atlas-table__heading">{peer.name}</th></tr></thead><tbody>{countryRows(country).map(row => {
                const other = countryMetric(peer, row.key);
                return <tr key={row.key}><td className="atlas-table__cell atlas-table__cell_name"><strong>{row.label}</strong><small className="atlas-table__detail">{row.unit}</small></td><td className="atlas-table__cell">{row.display}<small className="atlas-table__detail">{row.year}</small></td><td className="atlas-table__cell">{other.display}<small className="atlas-table__detail">{other.year}</small></td></tr>;
              })}</tbody></table></div></section>}
<section className="atlas-method atlas-section"><div><h2 className="atlas-section__title">Источники данных</h2></div><div><p className="atlas-method__text">Атлас использует текущие данные стран из брифов. После импорта обновляются оба представления. Здесь сохранены исходные значения и округление; отсутствие наблюдения обозначено как «Нет данных».</p><details className="atlas-method__details"><summary className="atlas-method__summary">Показатели и источники: {country.name}</summary><dl className="atlas-method__sources">{countryRows(country).map(row => <React.Fragment key={row.key}><dt className="atlas-method__indicator">{row.label} · {row.year}</dt><dd className="atlas-method__source">{row.source}</dd></React.Fragment>)}</dl><p className="atlas-method__text">Для сортировки и карты используются округлённые значения из брифов. Группы цветов отражают распределение значений, а не оценку качества страны. Периоды наблюдений могут различаться.</p></details><a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer" className="atlas-method__link">География: Natural Earth, 1:50m <Icon name="external" size={14} /></a></div></section>
</>;
};
export default AtlasCountry;
