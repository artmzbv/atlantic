import { readRoute, showRoute } from './route';

afterEach(() => window.history.replaceState(null, '', '/'));

test('opens the dashboard without a hash', () => {
  expect(readRoute()).toEqual({ view: 'sheet', country: null });
});

test.each([
  ['#/slide/ken', 'KEN'],
  ['#/slide/MDG/', 'MDG'],
  ['#/slide', null],
  ['#/slide/', null],
])('opens slide links: %s', (hash, country) => {
  window.history.replaceState(null, '', `/${hash}`);
  expect(readRoute()).toEqual({ view: 'slide', country });
});

test.each(['#/atlas', '#/atlas/ken', '#/atlas/'])('opens the dashboard for removed links: %s', (hash) => {
  window.history.replaceState(null, '', `/${hash}`);
  expect(readRoute()).toEqual({ view: 'sheet', country: null });
});

test('switches between dashboard and slide without adding history entries', () => {
  const before = window.history.length;
  showRoute('slide', 'MDG');
  expect(window.location.hash).toBe('#/slide/MDG');
  expect(readRoute()).toEqual({ view: 'slide', country: 'MDG' });
  showRoute('sheet', 'MDG');
  expect(window.location.hash).toBe('');
  expect(readRoute()).toEqual({ view: 'sheet', country: null });
  expect(window.history.length).toBe(before);
});

test('preserves choices in legacy slide links until they are adopted', () => {
  window.history.replaceState(null, '', '/?view=slide&country=ken&dirs=energy&charts=%7B%7D');
  const route = readRoute();
  expect(route.view).toBe('slide');
  expect(route.country).toBe('KEN');
  expect(route.legacy.get('dirs')).toBe('energy');
  expect(route.legacy.get('charts')).toBe('{}');
  showRoute('slide', route.country);
  expect(window.location.search).toBe('');
  expect(window.location.hash).toBe('#/slide/KEN');
});
