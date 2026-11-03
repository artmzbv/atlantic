import React, { useEffect, useRef } from 'react';
import { COUNTRIES } from '../../data/countries';
import { atlasHref } from '../../utils/route';
import { GEOGRAPHY_SOURCE } from '../../utils/atlasData';
import AtlasCountry from './AtlasCountry';
import AtlasHome from './AtlasHome';
import Icon from './AtlasIcon';
import './Atlas.css';

const Atlas = ({ countryCode, onCountry, onBrief }) => {
  const country = countryCode ? COUNTRIES.find(item => item.code === countryCode) : null;
  const mainRef = useRef(null);
  const firstRender = useRef(true);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = country ? `${country.name} – Атлас Африки` : 'Атлас Африки – карта стран';
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    if (!firstRender.current) mainRef.current?.focus({ preventScroll: true });
    firstRender.current = false;
    return () => { document.title = previousTitle; };
  }, [countryCode, country]);

  return <div className={`atlas${!countryCode ? ' atlas_home' : ''}`}>
    <a className="atlas-skip" href="#atlas-main" onClick={event => {
      event.preventDefault(); mainRef.current?.focus();
    }}>К содержимому</a>
    <header className={`atlas-header${country ? ' atlas-header_compact' : ''}`}>
      <a className="atlas-brand" href={atlasHref()} aria-label="Атлас Африки – главная">
        <span className="atlas-brand__mark"><Icon name="globe" size={28} /></span>
        <span className="atlas-brand__name">АФРИКА<span className="atlas-brand__caption">АТЛАС ДАННЫХ</span></span>
      </a>
      <nav className="atlas-nav" aria-label="Навигация атласа">
        <a className={`atlas-nav__link${!countryCode ? ' atlas-nav__link_active' : ''}`} href={atlasHref()} aria-current={!countryCode ? 'page' : undefined}>Карта Африки</a>
        {country && <span className="atlas-nav__current" aria-current="page">{country.name}</span>}
      </nav>
      <button className="atlas-header__brief" type="button" onClick={() => onBrief(country?.code)}>Брифы и слайды <Icon name="external" size={16} /></button>
    </header>
    <main className="atlas-main" id="atlas-main" ref={mainRef} tabIndex={-1}>
      {!countryCode ? <AtlasHome onCountry={onCountry} /> : country ? (
        <AtlasCountry country={country} onCountry={onCountry} onBrief={onBrief} />
      ) : <section className="atlas-empty">
        <h1 className="atlas-section__title">Страна не найдена</h1>
        <p>В атласе нет страны с кодом {countryCode}.</p>
        <a className="atlas-button atlas-button_light" href={atlasHref()}>Вернуться к карте Африки</a>
      </section>}
    </main>
    <footer className="atlas-footer">
      <span>АФРИКА / АТЛАС ДАННЫХ</span>
      <span>54 страны · Экономика и развитие</span>
      {!countryCode ? <span>Границы: {GEOGRAPHY_SOURCE.replace(/\.gpkg$/i, '')}</span>
        : <a className="atlas-footer__link" href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">География: Natural Earth <Icon name="external" size={14} /></a>}
    </footer>
  </div>;
};

export default Atlas;
