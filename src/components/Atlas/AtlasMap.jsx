import React, { useMemo, useState } from 'react';
import { GEOGRAPHY, countryMetric, formatValue, metricFor } from '../../utils/atlasData';
import { atlasHref } from '../../utils/route';
import Icon from './AtlasIcon';

const COLORS = ['#dbe5ec', '#adc6d7', '#7ca2bd', '#497b9e', '#1b4f72'];
const ISLANDS = new Set(['CPV', 'STP', 'COM', 'SYC', 'MUS']);
const project = ([lon, lat]) => [(lon + 27) * 5.8, (39 - lat) * 5.8];
const pathOf = (geometry) => {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.map((polygon) => polygon.map((ring) => ring.map((point, index) => {
    const [x, y] = project(point);
    return `${index ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join('') + 'Z').join('')).join('');
};
const MAP_PATHS = GEOGRAPHY.map((item) => ({ ...item, path: pathOf(item.geometry), point: project(item.center) }));

const AtlasMap = ({ countries, metric }) => {
  const [hovered, setHovered] = useState(null);
  const byCode = useMemo(() => new Map(countries.map((country) => [country.code, country])), [countries]);
  const values = countries.map((country) => countryMetric(country, metric).value)
    .filter((value) => value !== null).sort((a, b) => a - b);
  const thresholds = [1, 2, 3, 4].map((index) => values[Math.floor((values.length - 1) * index / 5)]);
  const definition = metricFor(metric);
  const focused = byCode.get(hovered);
  const value = focused ? countryMetric(focused, metric) : null;

  return (
    <div className="atlas-map">
      <div className="atlas-map__heading">
        <span>АФРИКА / 54 СТРАНЫ</span>
        <span className="atlas-map__caption">Карта показателей <Icon name="globe" size={14} /></span>
      </div>
      <svg viewBox="0 0 550 455" className="atlas-map__svg" role="group" aria-label={`Карта: ${definition.label}. Выберите страну`}>
        <defs>
          <pattern id="atlas-grid" width="58" height="58" patternUnits="userSpaceOnUse">
            <path d="M58 0H0V58" fill="none" stroke="#cbd5df" strokeWidth="0.5" />
          </pattern>
        </defs>
        <rect width="550" height="455" fill="url(#atlas-grid)" />
        <text x="18" y="284" className="atlas-map__ocean">АТЛАНТИЧЕСКИЙ</text>
        <text x="18" y="297" className="atlas-map__ocean">ОКЕАН</text>
        <text x="397" y="358" className="atlas-map__ocean">ИНДИЙСКИЙ</text>
        <text x="397" y="371" className="atlas-map__ocean">ОКЕАН</text>
        {MAP_PATHS.map((item) => {
          const country = byCode.get(item.code);
          const data = country && countryMetric(country, metric);
          const color = !data || data.value === null ? '#e3e5e7' : COLORS[thresholds.filter((limit) => data.value > limit).length];
          const active = hovered === item.code;
          const label = `${country?.name || item.code}: ${data?.display || 'Нет данных'}${data?.value == null ? '' : ` ${definition.unit}`}`;
          return (
            <a key={item.code} href={atlasHref(item.code)} aria-label={`Открыть страну: ${label}`}
              className={`atlas-map__country${active ? ' atlas-map__country_active' : ''}`}
              onMouseEnter={() => setHovered(item.code)} onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(item.code)} onBlur={() => setHovered(null)}>
              <title>{label}</title>
              <path d={item.path} fill={active ? '#c8102e' : color} stroke={active ? '#941227' : '#fff'}
                strokeWidth={active ? 1.5 : 0.8} strokeLinejoin="round" />
              {ISLANDS.has(item.code) && <circle cx={item.point[0]} cy={item.point[1]} r="6"
                fill={active ? '#c8102e' : color} stroke="#fff" strokeWidth="1.5" />}
            </a>
          );
        })}
      </svg>
      <div className="atlas-map__readout" aria-live="polite">{focused ? <>
        <div className="atlas-map__identity">
          <span className="atlas-map__unit">{definition.short} · {value.year}</span>
          <strong className="atlas-map__name">{focused.name}</strong>
        </div>
        <div className="atlas-map__measurement">
          <b className={`atlas-map__value${value.value === null ? ' atlas-map__value_missing' : ''}`}>{value.display}</b>
          <span className="atlas-map__unit">{value.value === null ? '' : definition.unit}</span>
        </div>
      </> : <div className="atlas-map__identity"><strong className="atlas-map__name">Выберите страну на карте</strong><span className="atlas-map__unit">Наведение — показатель, нажатие — страница страны</span></div>}</div>
      <div className="atlas-map__legend">
        <div className="atlas-map__scale">
          <span>{formatValue(values[0])}</span>
          <div className="atlas-map__swatches">{COLORS.map((color) => <i className="atlas-map__swatch" key={color} style={{ background: color }} />)}</div>
          <span>{formatValue(values[values.length - 1])}</span>
        </div>
        <span className="atlas-map__scale-note">5 групп по значениям</span>
        <span className="atlas-map__unavailable"><i className="atlas-map__swatch atlas-map__swatch_missing" /> Нет данных</span>
      </div>
    </div>
  );
};

export default AtlasMap;
