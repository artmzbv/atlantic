import React, { useEffect, useRef } from 'react';
import { countryIntro } from '../../utils/atlasIntro';

const AtlasIntro = ({ country }) => {
  const intro = countryIntro(country);
  const titleRef = useRef(null);

  useEffect(() => {
    const title = titleRef.current;
    if (!title) return undefined;
    let active = true;
    let frame = 0;
    let observedWidth = 0;
    const context = document.createElement('canvas').getContext('2d');
    const fit = () => {
      if (!active || !context || !title.clientWidth) return;
      title.style.fontSize = '';
      const style = getComputedStyle(title);
      const size = parseFloat(style.fontSize);
      context.font = `${style.fontWeight} ${size}px ${style.fontFamily}`;
      const spacing = parseFloat(style.letterSpacing) || 0;
      const longest = Math.max(...intro.title.split(/\s+/).map(word =>
        context.measureText(word).width + Math.max(0, word.length - 1) * spacing));
      if (longest > title.clientWidth) {
        title.style.fontSize = `${Math.floor(size * (title.clientWidth - 1) / longest * 10) / 10}px`;
      }
    };
    const scheduleFit = () => {
      if (!active) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    fit();
    // Изменение шрифта меняет высоту заголовка. Реагируем только
    // на ширину и пересчитываем в следующем кадре, вне ResizeObserver.
    const observer = new ResizeObserver(([entry]) => {
      if (Math.abs(entry.contentRect.width - observedWidth) < 0.1) return;
      observedWidth = entry.contentRect.width;
      scheduleFit();
    });
    observer.observe(title);
    document.fonts?.ready.then(scheduleFit);
    return () => { active = false; cancelAnimationFrame(frame); observer.disconnect(); };
  }, [intro.title]);

  return <section className="atlas-intro atlas-section" aria-labelledby="atlas-country-heading">
    <div className="atlas-intro__body">
      <h1 className="atlas-intro__title" id="atlas-country-heading" ref={titleRef}>{intro.title}</h1>
      <div className="atlas-intro__facts">
        <dl className="atlas-intro__indicators">
          {intro.indicators.map(indicator => <div className="atlas-intro__indicator" key={indicator.id}>
            <dt className="atlas-intro__label">
              {indicator.label}
              {indicator.hasComment && <a className="atlas-intro__note-link" href="#atlas-reserve-comment" aria-label="Примечание к резервам" onClick={event => {
                event.preventDefault();
                document.getElementById('atlas-reserve-comment')?.scrollIntoView({ block: 'nearest' });
              }}>*</a>}
            </dt>
            <dd className="atlas-intro__measurement">
              <span className={`atlas-intro__value${indicator.isMissing ? ' atlas-intro__value_missing' : ''}`}>{indicator.value}</span>
              {indicator.rank && <span className="atlas-intro__rank" aria-label={`Место среди стран Африки: ${indicator.rank}`}>{indicator.rank}</span>}
            </dd>
            {indicator.detail && <dd className="atlas-intro__detail">{indicator.detail}</dd>}
          </div>)}
        </dl>
        <div className="atlas-intro__notes">
          {intro.explanation && <p className="atlas-intro__note">{intro.explanation}</p>}
          {intro.source && <p className="atlas-intro__note">{intro.source}</p>}
          {intro.reserveComment && <p className="atlas-intro__note" id="atlas-reserve-comment">
            {!intro.reserveComment.startsWith('*') && '* '}{intro.reserveComment}
          </p>}
        </div>
      </div>
      {intro.showMap && <div className="atlas-intro__map-block">
        <img
          className="atlas-intro__map"
          src={`${process.env.PUBLIC_URL || ''}/africa_map/${country.code}.png`}
          alt={`${country.name} на карте Африки`}
          width="3507" height="2480"
        />
      </div>}
    </div>
    {intro.description.length > 0 && <div className="atlas-intro__description">
      {intro.description.map((paragraph, index) => <p className="atlas-intro__paragraph" key={index}>{paragraph}</p>)}
    </div>}
  </section>;
};

export default AtlasIntro;
