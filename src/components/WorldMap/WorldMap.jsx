import React, { useEffect, useMemo, useRef, useState } from 'react';
import { initialMapView, mapSvgUrl, panMap, rotateMap, worldMapSvg, zoomMap } from '../../utils/worldMap';
import './WorldMap.css';

const WorldMap = ({ country, box, views, printing }) => {
  const [left, top, width, height] = box;
  const initial = useMemo(() => initialMapView(country.code, width, height), [country.code, width, height]);
  const [view, setView] = useState(() => views.current[country.code] || initial);
  const surface = useRef(null);
  const drag = useRef(null);

  const update = React.useCallback((change) => {
    const next = change(views.current[country.code] || initial);
    views.current[country.code] = next;
    setView(next);
  }, [country.code, initial, views]);

  const zoom = React.useCallback((factor) => {
    update(current => zoomMap(current, factor, initial.scale));
  }, [initial.scale, update]);

  useEffect(() => {
    const node = surface.current;
    const onWheel = (event) => {
      if (document.activeElement !== node || printing) return;
      event.preventDefault();
      zoom(event.deltaY < 0 ? 1.18 : 1 / 1.18);
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [zoom, printing]);

  const startDrag = (event) => {
    if (printing || event.button !== 0) return;
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };

  const move = (event) => {
    const start = drag.current;
    if (start?.id !== event.pointerId) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const dx = (event.clientX - start.x) * width / bounds.width;
    const dy = (event.clientY - start.y) * height / bounds.height;
    drag.current = { id: start.id, x: event.clientX, y: event.clientY };
    if (dx || dy) update(current => panMap(current, dx, dy));
  };

  const keyDown = (event) => {
    const directions = { ArrowLeft: [28, 0], ArrowRight: [-28, 0], ArrowUp: [0, 28], ArrowDown: [0, -28] };
    const direction = directions[event.key];
    if (direction) update(current => panMap(current, ...direction));
    else if (event.key === '+' || event.key === '=') zoom(1.35);
    else if (event.key === '-') zoom(1 / 1.35);
    else return;
    event.preventDefault();
  };

  const source = useMemo(() => mapSvgUrl(worldMapSvg(country, width, height, view)), [country, width, height, view]);

  return (
    <div className="sheet-el world-map" style={{ left, top, width, height }}>
      <div
        ref={surface}
        className="world-map__surface"
        role="region"
        aria-label={'Карта: ' + country.name}
        tabIndex={printing ? undefined : 0}
        onPointerDown={startDrag}
        onPointerMove={move}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={printing ? undefined : keyDown}
      >
        <img src={source} alt={'Карта: ' + country.name} draggable={false} />
      </div>
      {!printing && (
        <div className="world-map__toolbar" aria-label="Управление картой" role="group">
          <button type="button" aria-label="Приблизить карту" title="Приблизить" onClick={() => zoom(1.35)}>+</button>
          <button type="button" aria-label="Отдалить карту" title="Отдалить" onClick={() => zoom(1 / 1.35)}>−</button>
          <button type="button" aria-label="Повернуть карту влево" title="Повернуть влево" onClick={() => update(current => rotateMap(current, -15))}>↶</button>
          <button type="button" aria-label="Повернуть карту вправо" title="Повернуть вправо" onClick={() => update(current => rotateMap(current, 15))}>↷</button>
          <button type="button" title="Вернуть исходный вид" onClick={() => update(() => initial)}>Сброс</button>
          <button type="button" aria-pressed={view.borders} onClick={() => update(current => ({ ...current, borders: !current.borders }))}>Границы</button>
          <button type="button" aria-pressed={view.labels} onClick={() => update(current => ({ ...current, labels: !current.labels }))}>Названия</button>
        </div>
      )}
    </div>
  );
};

export default WorldMap;