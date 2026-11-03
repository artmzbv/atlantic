import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { GEOGRAPHY, GEOGRAPHY_CONTEXT, countryMetric, metricFor } from '../../utils/atlasData';
import { atlasHref } from '../../utils/route';
import { MAP_COLORS } from '../../utils/atlasMapLayers';
import { INITIAL_MAP_VIEW, loadMapLayer, mapViewBox, projectMapPoint } from '../../utils/atlasMapView';
import { createMapCamera } from '../../utils/atlasMapCamera';
import AtlasMapLegend from './AtlasMapLegend';

const ISLANDS = new Set(['CPV', 'STP', 'COM', 'SYC', 'MUS']);
const project = projectMapPoint;
const cleanSource = (source, country) => {
  let text = String(source || '').replace(/\s+/g, ' ').replace(/^Источник:\s*/i, '').trim();
  if (country?.name && text.startsWith(`${country.name},`)) text = text.slice(country.name.length + 1).trim();
  return text;
};
const pathOf = (geometry) => {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.map((polygon) => polygon.map((ring) => ring.map((point, index) => {
    const [x, y] = project(point);
    return `${index ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join('') + 'Z').join('')).join('');
};
const MAP_PATHS = GEOGRAPHY.map((item) => ({ ...item, path: pathOf(item.geometry), point: project(item.center) }));
const CONTEXT_PATHS = GEOGRAPHY_CONTEXT.map(item => ({ ...item, path: pathOf(item.geometry) }));

const AtlasMap = ({ countries, metric, layers }) => {
  const [hovered, setHovered] = useState(null);
  const [capital, setCapital] = useState(null);
  const [position, setPosition] = useState({ left: 0, top: 0, arrow: 114, above: true });
  const [view, setView] = useState(INITIAL_MAP_VIEW);
  const [overlays, setOverlays] = useState({});
  const mapRef = useRef(null);
  const svgRef = useRef(null);
  const cameraRef = useRef(null);
  const zoomInRef = useRef(null);
  const zoomOutRef = useRef(null);
  const zoomLabelRef = useRef(null);
  const interactionRef = useRef(null);
  const tooltipRef = useRef(null);
  const targetRef = useRef(null);
  const pointerRef = useRef(null);
  const frameRef = useRef(0);
  const tooltipId = useId();
  const byCode = useMemo(() => new Map(countries.map((country) => [country.code, country])), [countries]);
  const values = useMemo(() => countries.map(country => countryMetric(country, metric).value)
    .filter(value => value !== null).sort((a, b) => a - b), [countries, metric]);
  const thresholds = [1, 2, 3, 4].map((index) => values[Math.floor((values.length - 1) * index / 5)]);
  const definition = metricFor(metric);
  const focused = byCode.get(hovered);
  const value = focused ? countryMetric(focused, metric) : null;
  const sources = useMemo(() => [...new Set(countries.map(country => {
    const data = countryMetric(country, metric);
    return data.value === null ? '' : cleanSource(data.source, country);
  }).filter(Boolean))].join('; '), [countries, metric]);
  const sourceText = `Источник: ${(focused ? cleanSource(value.source, focused) : sources) || 'не указан'}`;
  useEffect(() => {
    let active = true;
    layers.filter(layer => layer.visible && layer.source).forEach(layer => {
      setOverlays(previous => previous[layer.id]?.kind ? previous : { ...previous, [layer.id]: { loading: true } });
      loadMapLayer(layer).then(data => {
        if (active) setOverlays(previous => ({ ...previous, [layer.id]: data }));
      }).catch(() => {
        if (active) setOverlays(previous => ({ ...previous, [layer.id]: { error: true } }));
      });
    });
    return () => { active = false; };
  }, [layers]);
  const placeTooltip = useCallback(() => {
    if (!mapRef.current || !targetRef.current) return;
    const bounds = mapRef.current.getBoundingClientRect();
    const country = targetRef.current.getBoundingClientRect();
    const width = tooltipRef.current?.offsetWidth || Math.min(208, bounds.width - 32);
    const height = tooltipRef.current?.offsetHeight || 92;
    const x = (pointerRef.current?.x ?? country.left + country.width / 2) - bounds.left;
    const y = (pointerRef.current?.y ?? country.top + country.height / 2) - bounds.top;
    const above = y - height - 10 >= 16;
    const left = Math.max(16, Math.min(x - width / 2, bounds.width - width - 16));
    const next = {
      left,
      top: Math.max(16, Math.min(above ? y - height - 10 : y + 10, bounds.height - height - 44)),
      arrow: Math.max(16, Math.min(x - left, width - 16)),
      above,
    };
    setPosition(current => Object.keys(next).every(key => current[key] === next[key]) ? current : next);
  }, []);
  const showCountry = (code, target, pointer = null) => {
    if (cameraRef.current?.isInteracting()) return;
    targetRef.current = target;
    pointerRef.current = pointer;
    setCapital(null);
    placeTooltip();
    setHovered(code);
  };
  const moveTooltip = event => {
    if (cameraRef.current?.isInteracting()) return;
    pointerRef.current = { x: event.clientX, y: event.clientY };
    cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(placeTooltip);
  };
  const hideCountry = () => {
    cancelAnimationFrame(frameRef.current);
    setHovered(null);
    setCapital(null);
  };
  interactionRef.current = hideCountry;
  useEffect(() => {
    const svg = svgRef.current;
    const camera = createMapCamera(svg, {
      onFrame: current => {
        svg.setAttribute('viewBox', mapViewBox(current));
        svg.style.setProperty('--atlas-map-inverse-scale', 1 / current.scale);
        svg.classList.toggle('atlas-map__svg_zoomed', current.scale > 1);
        svg.classList.toggle('atlas-map__svg_labels', current.scale >= 1.7);
        zoomInRef.current.disabled = current.scale >= 6;
        zoomOutRef.current.disabled = current.scale <= 1;
        zoomLabelRef.current.textContent = `${Math.round(current.scale * 100)}%`;
      },
      onIdle: current => setView(previous => previous.scale === current.scale ? previous : current),
      onViewport: viewport => {
        mapRef.current?.style.setProperty('--atlas-map-inset-x', `${viewport.insetX}px`);
        mapRef.current?.style.setProperty('--atlas-map-inset-y', `${viewport.insetY}px`);
      },
      onInteraction: () => interactionRef.current?.(),
      onSelect: href => { window.location.hash = href; },
    });
    cameraRef.current = camera;
    return () => { cameraRef.current = null; camera.destroy(); };
  }, []);
  useEffect(() => () => cancelAnimationFrame(frameRef.current), []);
  useEffect(() => {
    if (!hovered) return undefined;
    placeTooltip();
    const dismiss = event => { if (event.key === 'Escape') setHovered(null); };
    window.addEventListener('resize', placeTooltip);
    document.addEventListener('keydown', dismiss);
    return () => {
      window.removeEventListener('resize', placeTooltip);
      document.removeEventListener('keydown', dismiss);
    };
  }, [hovered, capital, metric, placeTooltip]);

  const fillFor = item => {
    if (hovered === item.code) return 'var(--atlas-text)';
    const country = byCode.get(item.code);
    const data = country && countryMetric(country, metric);
    return !data || data.value === null ? '#e3e5e7' : MAP_COLORS[thresholds.filter(limit => data.value > limit).length];
  };
  const islands = layers.find(layer => layer.id === 'islands');
  const showIslands = islands.visible && islands.opacity > 0;
  const renderLayer = layer => {
    if (!layer.visible || layer.opacity === 0) return null;
    let content;
    if (layer.id === 'grid') content = <rect width="550" height="455" fill="url(#atlas-grid)" />;
    if (layer.id === 'oceans') content = <>
      <text x="18" y="250" className="atlas-map__ocean">АТЛАНТИЧЕСКИЙ</text>
      <text x="18" y="263" className="atlas-map__ocean">ОКЕАН</text>
      <text x="462" y="392" className="atlas-map__ocean">ИНДИЙСКИЙ</text>
      <text x="462" y="405" className="atlas-map__ocean">ОКЕАН</text>
    </>;
    if (layer.id === 'indicator') content = MAP_PATHS.map(item => <path key={item.code} d={item.path}
      className="atlas-map__fill" fill={fillFor(item)} fillRule="evenodd" />);
    if (layer.id === 'boundaries') content = [...CONTEXT_PATHS, ...MAP_PATHS].map(item => <path
      key={item.code || item.name} d={item.path} fill="none" stroke="#fff" strokeWidth={0.8} strokeLinejoin="round" />);
    if (layer.id === 'islands') content = MAP_PATHS.filter(item => ISLANDS.has(item.code)).map(item => <circle
      key={item.code} className="atlas-map__marker" cx={item.point[0]} cy={item.point[1]} r="6" fill={fillFor(item)} stroke="#fff" strokeWidth="1.5" />);
    if (layer.source && overlays[layer.id]?.path) content = <path d={overlays[layer.id].path} fill="none"
      stroke={layer.color} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />;
    if (layer.source && overlays[layer.id]?.points) {
      const labels = [];
      content = overlays[layer.id].points.map(point => {
        const [x, y] = point.point;
        const box = { x: x + 5 / view.scale, y: y - 13 / view.scale, w: point.name.length * 5.8 / view.scale, h: 12 / view.scale };
        const label = !labels.some(other => box.x < other.x + other.w && box.x + box.w > other.x
          && box.y < other.y + other.h && box.y + box.h > other.y);
        if (label) labels.push(box);
        return <g key={point.id} transform={`translate(${x} ${y})`}><g className="atlas-map__point-size">
          <circle r={2.6} fill={capital?.id === point.id ? layer.color : '#fff'}
            stroke={layer.color} strokeWidth={1.3} vectorEffect="non-scaling-stroke" />
          {label && <text className="atlas-map__capital-label" x={5} y={-4} fontSize={10} fill="#000" fontFamily="Arial">{point.name}</text>}
        </g></g>;
      });
    }
    return <g key={layer.id} data-layer-id={layer.id} opacity={layer.opacity / 100} pointerEvents="none">{content}</g>;
  };

  return (
    <div className="atlas-map" ref={mapRef}>
      <AtlasMapLegend countries={countries} metric={metric} layers={layers} />
      <div className="atlas-map__zoom" role="group" aria-label="Масштаб карты">
        <button type="button" ref={zoomInRef} aria-label="Увеличить карту" onClick={() => cameraRef.current?.zoomIn()}>+</button>
        <button type="button" ref={zoomOutRef} aria-label="Уменьшить карту" disabled onClick={() => cameraRef.current?.zoomOut()}>−</button>
        <button type="button" className="atlas-map__reset" aria-label="Показать всю Африку" title="Показать всю Африку"
          onClick={() => cameraRef.current?.reset()}><span ref={zoomLabelRef}>100%</span></button>
      </div>
      <svg ref={svgRef} viewBox={mapViewBox(INITIAL_MAP_VIEW)} tabIndex={0}
        className="atlas-map__svg"
        role="group" aria-label={`Карта: ${definition.label}. Выберите страну`}
      >
        <defs>
          <pattern id="atlas-grid" width="58" height="58" patternUnits="userSpaceOnUse">
            <path d="M58 0H0V58" fill="none" stroke="#cbd5df" strokeWidth="0.5" />
          </pattern>
        </defs>
        <g pointerEvents="none">
          {CONTEXT_PATHS.map(item => <path key={item.name} d={item.path} fill="#e3e5e7" fillRule="evenodd" />)}
          {MAP_PATHS.map(item => <path key={item.code} d={item.path} className="atlas-map__fill"
            fill={hovered === item.code ? 'var(--atlas-text)' : '#e3e5e7'} fillRule="evenodd" />)}
        </g>
        {[...layers].reverse().map(renderLayer)}
        {MAP_PATHS.map((item) => {
          const country = byCode.get(item.code);
          const data = country && countryMetric(country, metric);
          const active = hovered === item.code;
          const label = `${country?.name || item.code}: ${data?.display || 'Нет данных'}${data?.value == null ? '' : ` ${definition.unit}`}`;
          return (
            <a key={item.code} href={atlasHref(item.code)} aria-label={`Открыть страну: ${label}`}
              className={`atlas-map__country${active ? ' atlas-map__country_active' : ''}`}
              aria-describedby={active ? tooltipId : undefined}
              onMouseEnter={event => showCountry(item.code, event.currentTarget, { x: event.clientX, y: event.clientY })}
              onMouseMove={moveTooltip} onMouseLeave={hideCountry}
              onFocus={event => showCountry(item.code, event.currentTarget)} onBlur={hideCountry}>
              <path d={item.path} fill="transparent" stroke={active ? '#fff' : 'none'}
                strokeWidth={1.5} strokeLinejoin="round" fillRule="evenodd" />
              {showIslands && ISLANDS.has(item.code) && <circle cx={item.point[0]} cy={item.point[1]} r="6" fill="transparent" />}
            </a>
          );
        })}
        {layers.filter(layer => layer.visible && layer.opacity > 0 && overlays[layer.id]?.points).flatMap(layer =>
          overlays[layer.id].points.map(point => <a key={`${layer.id}-${point.id}`} className="atlas-map__capital"
            href={atlasHref(point.code)} aria-label={`${point.name}, столица ${point.country}`}
            aria-describedby={capital?.id === point.id ? tooltipId : undefined}
            onMouseEnter={event => {
              if (cameraRef.current?.isInteracting()) return;
              showCountry(point.code, event.currentTarget, { x: event.clientX, y: event.clientY }); setCapital(point);
            }} onMouseMove={moveTooltip} onMouseLeave={hideCountry}
            onFocus={event => { showCountry(point.code, event.currentTarget); setCapital(point); }} onBlur={hideCountry}>
            <g transform={`translate(${point.point[0]} ${point.point[1]})`}><g className="atlas-map__point-size"><circle r={6} fill="transparent" /></g></g>
          </a>))}
      </svg>
      {focused && <div className="atlas-map__tooltip" role="tooltip" id={tooltipId}
        data-placement={position.above ? 'above' : 'below'}
        style={{ left: position.left, top: position.top, '--atlas-tooltip-arrow-left': `${position.arrow}px` }}
        key={focused.code} ref={tooltipRef}>
        <strong className="atlas-map__name">{capital?.name || focused.name}</strong>
        <span className="atlas-map__unit">{capital ? `Столица · ${focused.name}` : `${definition.short}, ${definition.unit} · ${value.year}`}</span>
        {!capital && <div className="atlas-map__measurement">
          <b className={`atlas-map__value${value.value === null ? ' atlas-map__value_missing' : ''}`}>{value.display}</b>
        </div>}
      </div>}
      <div className="atlas-map__source" aria-label="Источник данных" title={sourceText}><span>{sourceText}</span></div>
    </div>
  );
};

export default AtlasMap;
