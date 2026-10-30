import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import AtlasCountrySelect from './AtlasCountrySelect';

const countries = [{ code: 'KEN', name: 'Кения' }, { code: 'NGA', name: 'Нигерия' }, { code: 'ZAF', name: 'ЮАР' }];
let node;
let root;
let onCountry;
const event = (target, type, options = {}) => act(() => target.dispatchEvent(
  type.startsWith('key') ? new KeyboardEvent(type, { bubbles: true, ...options }) : new MouseEvent(type, { bubbles: true, ...options })
));

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  node = document.createElement('div');
  document.body.appendChild(node);
  root = createRoot(node);
  onCountry = jest.fn();
  act(() => root.render(<AtlasCountrySelect country={countries[0]} countries={countries} onCountry={onCountry} />));
});
afterEach(() => { act(() => root.unmount()); node.remove(); jest.useRealTimers(); });

test('hover opens the list, clicking the trigger keeps it open, and an option selects its country', () => {
  const trigger = node.querySelector('[role="combobox"]');
  event(trigger, 'mouseover');
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  expect(node.querySelectorAll('[role="option"]')).toHaveLength(3);
  event(trigger, 'click');
  expect(node.querySelector('[role="listbox"]')).not.toBeNull();
  event(node.querySelectorAll('[role="option"]')[1], 'click');
  expect(onCountry).toHaveBeenCalledWith('NGA');
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
});

test('leaving closes the hover list and returning cancels the pending close', () => {
  const trigger = node.querySelector('[role="combobox"]');
  event(trigger, 'mouseover');
  event(trigger, 'mouseout', { relatedTarget: document.body });
  act(() => jest.advanceTimersByTime(100));
  event(trigger, 'mouseover', { relatedTarget: document.body });
  act(() => jest.advanceTimersByTime(300));
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  event(trigger, 'mouseout', { relatedTarget: document.body });
  act(() => jest.advanceTimersByTime(200));
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
});

test('keyboard selection, Escape and outside clicks work without hovering', () => {
  const trigger = node.querySelector('[role="combobox"]');
  event(trigger, 'keydown', { key: 'ArrowDown' });
  event(trigger, 'keydown', { key: 'ArrowDown' });
  event(trigger, 'keydown', { key: 'Enter' });
  expect(onCountry).toHaveBeenCalledWith('NGA');
  event(trigger, 'click');
  event(trigger, 'keydown', { key: 'Escape' });
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  event(trigger, 'click');
  event(document.body, 'pointerdown');
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
});
