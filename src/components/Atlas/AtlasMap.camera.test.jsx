import React, { act, Profiler } from 'react';
import { createRoot } from 'react-dom/client';
import AtlasMap from './AtlasMap';
import { MAP_LAYERS } from '../../utils/atlasMapLayers';

jest.mock('../../utils/atlasData', () => ({
  GEOGRAPHY: [{ code: 'KEN', center: [20, 0], geometry: { type: 'Polygon', coordinates: [
    [[15, -5], [25, -5], [25, 5], [15, 5], [15, -5]],
  ] } }],
  GEOGRAPHY_CONTEXT: [],
  countryMetric: (country, metric) => ({ value: metric === 'growth' ? 3 : 7,
    display: metric === 'growth' ? '3' : '7', year: 2025, source: 'Источник: Тестовые данные' }),
  metricFor: metric => ({ label: metric === 'growth' ? 'Рост ВВП' : 'Население', short: metric, unit: '%' }),
  formatValue: value => String(value),
}));

let root;
let node;

afterEach(() => {
  if (root) act(() => root.unmount());
  node?.remove();
  jest.restoreAllMocks();
});

test('camera frames do not commit React renders and camera position survives idle, hover and metric updates', () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  let time = 1000;
  let frameId = 0;
  const frames = new Map();
  jest.spyOn(window.performance, 'now').mockImplementation(() => time);
  jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
    const id = ++frameId;
    frames.set(id, callback);
    return id;
  });
  jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => frames.delete(id));
  jest.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, right: 550, bottom: 455, width: 550, height: 455, x: 0, y: 0,
  });
  const frame = () => act(() => {
    time += 16;
    const queued = [...frames.values()];
    frames.clear();
    queued.forEach(callback => callback(time));
  });
  const committedModes = [];
  const commits = jest.fn(() => committedModes.push(node.querySelector('.atlas-map__svg')?.dataset.motion));
  const countries = [{ code: 'KEN', name: 'Кения' }];
  const layers = MAP_LAYERS.filter(layer => !layer.source);
  node = document.createElement('div');
  document.body.appendChild(node);
  root = createRoot(node);
  const render = metric => act(() => root.render(
    <Profiler id="map" onRender={commits}>
      <AtlasMap countries={countries} metric={metric} layers={layers} />
    </Profiler>,
  ));
  render('growth');
  const svg = node.querySelector('.atlas-map__svg');
  const initialBox = svg.getAttribute('viewBox');
  const baseline = commits.mock.calls.length;
  act(() => svg.dispatchEvent(new WheelEvent('wheel', {
    bubbles: true, cancelable: true, deltaY: -100, clientX: 300, clientY: 240,
  })));
  for (let i = 0; i < 4; i++) frame();
  expect(svg.getAttribute('viewBox')).not.toBe(initialBox);
  expect(commits).toHaveBeenCalledTimes(baseline);

  let remaining = 0;
  while (frames.size && remaining++ < 30) frame();
  expect(frames.size).toBe(0);
  expect(commits.mock.calls.length).toBeGreaterThan(baseline);
  expect(committedModes.slice(baseline).every(mode => mode === 'idle')).toBe(true);
  const settledBox = svg.getAttribute('viewBox');
  expect(settledBox).not.toBe(initialBox);
  expect(Number(settledBox.split(' ')[2])).toBeLessThan(550);

  act(() => node.querySelector('.atlas-map__country').dispatchEvent(new MouseEvent('mouseover', {
    bubbles: true, clientX: 300, clientY: 240,
  })));
  expect(node.querySelector('[role="tooltip"]').textContent).toContain('Кения');
  expect(svg.getAttribute('viewBox')).toBe(settledBox);
  render('population');
  expect(svg.getAttribute('aria-label')).toContain('Население');
  expect(svg.getAttribute('viewBox')).toBe(settledBox);
  expect(frames.size).toBe(0);
});
