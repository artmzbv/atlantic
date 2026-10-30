import { atlasHref, navigateAtlas, readRoute, showRoute } from './route';

afterEach(() => window.history.replaceState(null, '', '/'));

test('Atlas home has no selected country, including a trailing slash', () => {
  showRoute('atlas');
  expect(window.location.hash).toBe('#/atlas');
  expect(readRoute()).toEqual({ view: 'atlas', country: null });
  window.history.replaceState(null, '', '/#/atlas/');
  expect(readRoute()).toEqual({ view: 'atlas', country: null });
});

test('country navigation creates a history entry and canonical links', () => {
  showRoute('atlas');
  const before = window.history.length;
  navigateAtlas('ken');
  expect(window.history.length).toBe(before + 1);
  expect(readRoute()).toEqual({ view: 'atlas', country: 'KEN' });
  expect(atlasHref()).toBe('#/atlas');
  expect(atlasHref('mdg')).toBe('#/atlas/MDG');
});

test('opens Atlas deep links without changing the slide route', () => {
  window.history.replaceState(null, '', '/#/atlas/ken');
  expect(readRoute()).toEqual({ view: 'atlas', country: 'KEN' });
  showRoute('slide', 'MDG');
  expect(readRoute()).toEqual({ view: 'slide', country: 'MDG' });
  showRoute('sheet', 'MDG');
  expect(readRoute()).toEqual({ view: 'sheet', country: null });
});
