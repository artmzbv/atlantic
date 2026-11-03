import { MAP_CAMERA_OPTIONS, createMapCamera, mapPointAt, mapViewport, wheelZoomInput } from './atlasMapCamera';
import { INITIAL_MAP_VIEW } from './atlasMapView';

const SVG_NS = 'http://www.w3.org/2000/svg';
const active = [];

const pointer = (target, type, values = {}) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1,
    clientX: 560, clientY: 247.5, ...values });
  Object.defineProperties(event, {
    pointerId: { value: values.pointerId ?? 1 },
    pointerType: { value: values.pointerType || 'mouse' },
    isPrimary: { value: values.isPrimary ?? true },
  });
  target.dispatchEvent(event);
  return event;
};

const harness = (settings = {}) => {
  let time = 1000;
  let nextFrame = 0;
  let maximumQueue = 0;
  let rect = { left: 10, top: 20, width: 1100, height: 455 };
  const pending = new Map();
  const captures = new Set();
  const svg = document.createElementNS(SVG_NS, 'svg');
  const link = document.createElementNS(SVG_NS, 'a');
  link.setAttribute('href', '#/atlas/KEN');
  svg.appendChild(link);
  document.body.appendChild(svg);
  svg.getBoundingClientRect = jest.fn(() => rect);
  svg.setPointerCapture = jest.fn(id => captures.add(id));
  svg.hasPointerCapture = jest.fn(id => captures.has(id));
  svg.releasePointerCapture = jest.fn(id => captures.delete(id));
  const callbacks = { onFrame: jest.fn(), onIdle: jest.fn(), onInteraction: jest.fn(), onSelect: jest.fn(), onViewport: jest.fn() };
  const camera = createMapCamera(svg, callbacks, { now: () => time,
    requestFrame: callback => {
      const id = ++nextFrame;
      pending.set(id, callback);
      maximumQueue = Math.max(maximumQueue, pending.size);
      return id;
    },
    cancelFrame: id => pending.delete(id), ...settings });
  const frame = (dt = 16) => {
    time += dt;
    const queued = [...pending.values()];
    pending.clear();
    queued.forEach(callback => callback(time));
  };
  const run = (step = 16) => {
    let count = 0;
    while (pending.size && count++ < 100) frame(step);
    expect(count).toBeLessThan(100);
  };
  const result = { svg, link, camera, callbacks, frame, run,
    elapse: dt => { time += dt; },
    get time() { return time; },
    get rect() { return rect; },
    get pending() { return pending.size; },
    get maximumQueue() { return maximumQueue; },
    resize: values => { rect = { ...rect, ...values }; window.dispatchEvent(new Event('resize')); },
    zoom: scale => { camera.zoomBy(scale / camera.getView().scale); run(); },
    wheel: values => {
      const event = new WheelEvent('wheel', { bubbles: true, cancelable: true,
        clientX: 600, clientY: 280, deltaY: -100, ...values });
      svg.dispatchEvent(event);
      return event;
    },
    destroy: () => { camera.destroy(); svg.remove(); },
  };
  active.push(result);
  return result;
};

afterEach(() => {
  active.splice(0).forEach(item => item.destroy());
  jest.useRealTimers();
});

test('pan follows the grabbed map point exactly in a letterboxed SVG, without easing while held', () => {
  const h = harness();
  h.zoom(4);
  const viewport = mapViewport(h.rect);
  const grabbed = mapPointAt(h.camera.getView(), viewport, 560, 247.5);
  pointer(h.link, 'pointerdown');
  h.elapse(16);
  pointer(window, 'pointermove', { clientX: 620, clientY: 277.5 });
  const beneathCursor = mapPointAt(h.camera.getView(), viewport, 620, 277.5);
  expect(beneathCursor.x).toBeCloseTo(grabbed.x, 10);
  expect(beneathCursor.y).toBeCloseTo(grabbed.y, 10);
  expect(h.svg.classList.contains('atlas-map__svg_panning')).toBe(true);
  expect(h.svg.setPointerCapture).toHaveBeenCalledWith(1);
  expect(h.pending).toBe(1);
  h.frame();
  expect(h.callbacks.onFrame.mock.calls.at(-1)[0]).toEqual(h.camera.getView());
});

test('micro movement preserves a click, while a full drag suppresses only its terminating pointer click', () => {
  jest.useFakeTimers();
  const h = harness();
  h.zoom(3);
  const original = h.camera.getView();
  pointer(h.link, 'pointerdown');
  pointer(window, 'pointermove', { clientX: 562, clientY: 248.5 });
  pointer(window, 'pointerup', { clientX: 562, clientY: 248.5, buttons: 0 });
  expect(h.camera.getView()).toEqual(original);
  pointer(h.link, 'click', { detail: 1, buttons: 0 });
  jest.advanceTimersByTime(MAP_CAMERA_OPTIONS.clickDelayMs + 1);
  expect(h.callbacks.onSelect).toHaveBeenCalledWith('#/atlas/KEN');
  h.callbacks.onSelect.mockClear();
  pointer(h.link, 'pointerdown');
  h.elapse(100);
  pointer(window, 'pointermove', { clientX: 590 });
  pointer(window, 'pointerup', { clientX: 590, buttons: 0 });
  const terminating = pointer(h.link, 'click', { detail: 1, buttons: 0 });
  expect(terminating.defaultPrevented).toBe(true);
  jest.advanceTimersByTime(MAP_CAMERA_OPTIONS.clickDelayMs + 1);
  expect(h.callbacks.onSelect).not.toHaveBeenCalled();
  const keyboardClick = pointer(h.link, 'click', { detail: 0, buttons: 0 });
  expect(keyboardClick.defaultPrevented).toBe(false);
  pointer(h.link, 'pointerdown', { clientX: 590 });
  pointer(window, 'pointerup', { clientX: 590, buttons: 0 });
  pointer(h.link, 'click', { detail: 1, buttons: 0 });
  jest.advanceTimersByTime(MAP_CAMERA_OPTIONS.clickDelayMs + 1);
  expect(h.callbacks.onSelect).toHaveBeenCalledTimes(1);
});

test('fast release coasts briefly, a new grab stops it immediately, and slow or paused release does not coast', () => {
  const fast = harness();
  fast.zoom(4);
  pointer(fast.svg, 'pointerdown');
  fast.elapse(20);
  pointer(window, 'pointermove', { clientX: 600 });
  pointer(window, 'pointerup', { clientX: 600, buttons: 0 });
  expect(fast.svg.dataset.motion).toBe('inertia');
  const released = fast.camera.getView();
  fast.frame(0);
  expect(fast.camera.getView()).toEqual(released);
  expect(fast.svg.dataset.motion).toBe('inertia');
  expect(fast.pending).toBe(1);
  fast.frame(16);
  expect(fast.camera.getView().x).toBeLessThan(released.x);
  pointer(fast.svg, 'pointerdown', { clientX: 600 });
  const grabbedAgain = fast.camera.getView();
  expect(fast.pending).toBe(0);
  fast.frame(100);
  expect(fast.camera.getView()).toEqual(grabbedAgain);
  pointer(window, 'pointerup', { clientX: 600, buttons: 0 });
  expect(fast.camera.isInteracting()).toBe(false);
  fast.destroy();

  const slow = harness();
  slow.zoom(4);
  pointer(slow.svg, 'pointerdown');
  slow.elapse(100);
  pointer(window, 'pointermove', { clientX: 565 });
  pointer(window, 'pointerup', { clientX: 565, buttons: 0 });
  expect(slow.camera.isInteracting()).toBe(false);
  expect(slow.pending).toBe(0);
  slow.destroy();

  const paused = harness();
  paused.zoom(4);
  pointer(paused.svg, 'pointerdown');
  paused.elapse(20);
  pointer(window, 'pointermove', { clientX: 600 });
  paused.elapse(100);
  pointer(window, 'pointerup', { clientX: 600, buttons: 0 });
  expect(paused.camera.isInteracting()).toBe(false);
  expect(paused.pending).toBe(0);
});

test('inertia completes quickly and has a consistent path across frame intervals', () => {
  const results = [8, 16, 33].map(step => {
    const h = harness();
    h.zoom(4);
    pointer(h.svg, 'pointerdown');
    h.elapse(20);
    pointer(window, 'pointermove', { clientX: 580 });
    pointer(window, 'pointerup', { clientX: 580, buttons: 0 });
    const releasedAt = h.time;
    const before = h.camera.getView();
    while (h.time - releasedAt < 132) h.frame(Math.min(step, 132 - (h.time - releasedAt)));
    const at132 = h.camera.getView().x;
    h.run(step);
    expect(h.time - releasedAt).toBeLessThanOrEqual(320);
    expect(h.camera.getView().x).toBeLessThan(before.x);
    expect(h.camera.isInteracting()).toBe(false);
    expect(h.pending).toBe(0);
    const final = h.camera.getView().x;
    h.destroy();
    return { at132, final };
  });
  expect(results[1].at132).toBeCloseTo(results[0].at132, 10);
  expect(results[2].at132).toBeCloseTo(results[0].at132, 10);
  expect(results[1].final).toBeCloseTo(results[0].final, 10);
  expect(results[2].final).toBeCloseTo(results[0].final, 10);
});

test('wheel is animated around the cursor and bursts share one frame loop with a short tail', () => {
  const h = harness();
  h.zoom(2);
  const viewport = mapViewport(h.rect);
  const anchor = mapPointAt(h.camera.getView(), viewport, 600, 280);
  const before = h.camera.getView();
  expect(h.wheel({ deltaY: -100 }).defaultPrevented).toBe(true);
  expect(h.camera.getView()).toEqual(before);
  for (let i = 0; i < 5; i++) {
    h.frame(16);
    const beneathCursor = mapPointAt(h.camera.getView(), viewport, 600, 280);
    expect(beneathCursor.x).toBeCloseTo(anchor.x, 10);
    expect(beneathCursor.y).toBeCloseTo(anchor.y, 10);
    if (i < 3) h.wheel({ deltaY: -30 });
  }
  expect(h.camera.getView().scale).toBeGreaterThan(before.scale);
  expect(h.maximumQueue).toBe(1);
  const lastInput = h.time - 16;
  h.run();
  expect(h.time - lastInput).toBeLessThanOrEqual(200);
  expect(h.camera.isInteracting()).toBe(false);
  expect(h.pending).toBe(0);
});

test('reversing wheel direction cancels accumulated zoom immediately', () => {
  const h = harness();
  h.zoom(2);
  h.wheel({ deltaY: -100 });
  h.wheel({ deltaY: -100 });
  h.frame(16);
  const peak = h.camera.getView().scale;
  h.wheel({ deltaY: 100 });
  h.frame(16);
  expect(h.camera.getView().scale).toBeLessThan(peak);
  h.run();
  expect(h.camera.getView().scale).toBeLessThan(peak);
});

test('wheel honors deltaMode, fine touchpad input and ctrl-wheel pinch sensitivity', () => {
  const line = wheelZoomInput({ deltaY: -3, deltaMode: 1, ctrlKey: false }, 455);
  const pixels = wheelZoomInput({ deltaY: -48, deltaMode: 0, ctrlKey: false }, 455);
  expect(line.delta).toBeCloseTo(pixels.delta, 10);
  const page = wheelZoomInput({ deltaY: -0.1, deltaMode: 2, ctrlKey: false }, 480);
  expect(page.delta).toBeCloseTo(pixels.delta, 10);
  const precise = wheelZoomInput({ deltaY: -0.25, deltaMode: 0, ctrlKey: false }, 455);
  const pinch = wheelZoomInput({ deltaY: -0.25, deltaMode: 0, ctrlKey: true }, 455);
  expect(precise.delta).toBeGreaterThan(0);
  expect(precise.delta).toBeLessThan(0.001);
  expect(pinch.delta).toBeGreaterThan(precise.delta);
  expect(precise.tail).toBeLessThan(pixels.tail);
  expect(wheelZoomInput({ deltaY: 0, deltaMode: 0 }, 455)).toBeNull();
  expect(wheelZoomInput({ deltaY: NaN, deltaMode: 0 }, 455)).toBeNull();
});

test('zoom limits are exact and repeated input at either limit leaves no jitter or active frame', () => {
  const h = harness();
  h.camera.zoomBy(1000);
  h.run();
  expect(h.camera.getView().scale).toBe(6);
  const atMaximum = h.camera.getView();
  h.wheel({ deltaY: -1000, clientX: 30, clientY: 30 });
  h.run();
  expect(h.camera.getView()).toEqual(atMaximum);
  h.camera.zoomBy(0.0001);
  h.run();
  expect(h.camera.getView()).toEqual(INITIAL_MAP_VIEW);
  h.wheel({ deltaY: 1000, clientX: 1100, clientY: 460 });
  h.run();
  expect(h.camera.getView()).toEqual(INITIAL_MAP_VIEW);
  expect(h.pending).toBe(0);
  expect(h.camera.isInteracting()).toBe(false);
});

test('edge zoom is clamped without moving the view outside the allowed map extent', () => {
  const h = harness();
  h.wheel({ deltaY: -120, clientX: 20, clientY: 25 });
  while (h.pending) {
    h.frame();
    const view = h.camera.getView();
    expect(view.x).toBeGreaterThanOrEqual(275 / view.scale - 1e-10);
    expect(view.x).toBeLessThanOrEqual(550 - 275 / view.scale + 1e-10);
    expect(view.y).toBeGreaterThanOrEqual(227.5 / view.scale - 1e-10);
    expect(view.y).toBeLessThanOrEqual(455 - 227.5 / view.scale + 1e-10);
  }
  expect(h.camera.isInteracting()).toBe(false);
});

test.each(['pointercancel', 'lostpointercapture', 'blur', 'resize'])(
  '%s always ends a drag, clears capture and prevents lingering animation', type => {
    const h = harness();
    h.zoom(4);
    pointer(h.svg, 'pointerdown');
    h.elapse(20);
    pointer(window, 'pointermove', { clientX: 600 });
    expect(h.camera.isInteracting()).toBe(true);
    if (type === 'pointercancel') pointer(window, type);
    else if (type === 'lostpointercapture') pointer(h.svg, type);
    else window.dispatchEvent(new Event(type));
    expect(h.camera.isInteracting()).toBe(false);
    expect(h.svg.classList.contains('atlas-map__svg_panning')).toBe(false);
    expect(h.svg.hasPointerCapture(1)).toBe(false);
    expect(h.pending).toBe(0);
    const ended = h.camera.getView();
    h.elapse(16);
    pointer(window, 'pointermove', { clientX: 650 });
    h.frame();
    expect(h.camera.getView()).toEqual(ended);
  },
);

test('release outside the map clears even a gesture below the drag threshold and respects pointer identity', () => {
  const h = harness();
  h.zoom(3);
  pointer(h.link, 'pointerdown');
  pointer(window, 'pointerup', { pointerId: 9, buttons: 0 });
  expect(h.camera.isInteracting()).toBe(true);
  pointer(window, 'pointerup', { buttons: 0, clientX: 1200 });
  expect(h.camera.isInteracting()).toBe(false);
  const ended = h.camera.getView();
  pointer(window, 'pointermove', { clientX: 650 });
  expect(h.camera.getView()).toEqual(ended);
  pointer(h.svg, 'pointerdown');
  h.elapse(100);
  pointer(window, 'pointermove', { clientX: 600, pointerId: 9 });
  expect(h.camera.getView()).toEqual(ended);
  pointer(window, 'pointermove', { clientX: 600 });
  h.elapse(100);
  pointer(window, 'pointerup', { clientX: 1200, buttons: 0 });
  expect(h.camera.isInteracting()).toBe(false);
  expect(h.svg.hasPointerCapture(1)).toBe(false);
});

test('resizing recomputes SVG letterboxing before the next exact drag', () => {
  const h = harness();
  h.zoom(4);
  h.resize({ width: 550, height: 910 });
  const viewport = mapViewport(h.rect);
  const before = mapPointAt(h.camera.getView(), viewport, 285, 475);
  pointer(h.svg, 'pointerdown', { clientX: 285, clientY: 475 });
  h.elapse(16);
  pointer(window, 'pointermove', { clientX: 325, clientY: 495 });
  const after = mapPointAt(h.camera.getView(), viewport, 325, 495);
  expect(after.x).toBeCloseTo(before.x, 10);
  expect(after.y).toBeCloseTo(before.y, 10);
});

test('double click cancels pending object navigation, while modified and keyboard clicks retain native behavior', () => {
  jest.useFakeTimers();
  const h = harness();
  pointer(h.link, 'click', { detail: 1, buttons: 0 });
  jest.advanceTimersByTime(420);
  expect(h.callbacks.onSelect).not.toHaveBeenCalled();
  pointer(h.link, 'click', { detail: 2, buttons: 0 });
  pointer(h.link, 'dblclick', { detail: 2, buttons: 0 });
  jest.advanceTimersByTime(MAP_CAMERA_OPTIONS.clickDelayMs + 1);
  expect(h.callbacks.onSelect).not.toHaveBeenCalled();
  h.run();
  expect(h.camera.getView().scale).toBeGreaterThan(1);
  expect(pointer(h.link, 'click', { detail: 0, buttons: 0 }).defaultPrevented).toBe(false);
  expect(pointer(h.link, 'click', { detail: 1, buttons: 0, ctrlKey: true }).defaultPrevented).toBe(false);
});

test('side panel wheels do not affect the camera and destroy removes callbacks, timers and frame work', () => {
  jest.useFakeTimers();
  const h = harness();
  const panel = document.createElement('aside');
  document.body.appendChild(panel);
  panel.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100 }));
  expect(h.camera.getView()).toEqual(INITIAL_MAP_VIEW);
  expect(h.pending).toBe(0);
  pointer(h.link, 'click', { detail: 1, buttons: 0 });
  h.camera.zoomIn();
  expect(h.pending).toBe(1);
  h.camera.destroy();
  expect(h.pending).toBe(0);
  const calls = h.callbacks.onFrame.mock.calls.length;
  h.wheel({ deltaY: -100 });
  pointer(h.svg, 'pointerdown');
  pointer(window, 'pointermove', { clientX: 650 });
  h.frame(100);
  jest.advanceTimersByTime(1000);
  expect(h.callbacks.onFrame).toHaveBeenCalledTimes(calls);
  expect(h.callbacks.onSelect).not.toHaveBeenCalled();
  expect(h.pending).toBe(0);
  panel.remove();
});

test('new pointer capture interrupts wheel animation without restarting it after release', () => {
  const h = harness();
  h.zoom(2);
  h.wheel({ deltaY: -100 });
  h.frame();
  pointer(h.svg, 'pointerdown');
  const interrupted = h.camera.getView();
  expect(h.pending).toBe(0);
  h.frame(100);
  expect(h.camera.getView()).toEqual(interrupted);
  pointer(window, 'pointerup', { buttons: 0 });
  h.frame(100);
  expect(h.camera.getView()).toEqual(interrupted);
  expect(h.camera.isInteracting()).toBe(false);
});

test('a burst of pointer moves produces one draw per frame and no idle snapshots until release', () => {
  const h = harness();
  h.zoom(4);
  h.callbacks.onFrame.mockClear();
  h.callbacks.onIdle.mockClear();
  pointer(h.svg, 'pointerdown');
  for (let x = 565; x <= 625; x++) pointer(window, 'pointermove', { clientX: x });
  expect(h.callbacks.onFrame).not.toHaveBeenCalled();
  expect(h.callbacks.onIdle).not.toHaveBeenCalled();
  expect(h.pending).toBe(1);
  h.frame();
  expect(h.callbacks.onFrame).toHaveBeenCalledTimes(1);
  expect(h.callbacks.onFrame.mock.calls[0][0]).toEqual(h.camera.getView());
  h.elapse(100);
  pointer(window, 'pointerup', { clientX: 625, buttons: 0 });
  expect(h.callbacks.onIdle).toHaveBeenCalledTimes(1);
  expect(h.maximumQueue).toBe(1);
  expect(h.pending).toBe(0);
});

test('losing document visibility ends an active drag', () => {
  const h = harness();
  h.zoom(4);
  pointer(h.svg, 'pointerdown');
  h.elapse(16);
  pointer(window, 'pointermove', { clientX: 600 });
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  try { document.dispatchEvent(new Event('visibilitychange')); }
  finally { delete document.hidden; }
  expect(h.camera.isInteracting()).toBe(false);
  expect(h.svg.hasPointerCapture(1)).toBe(false);
  expect(h.pending).toBe(0);
});

test('existing single-touch pan remains precise and a second non-primary touch cancels the drag', () => {
  const h = harness();
  pointer(h.svg, 'pointerdown', { pointerType: 'touch', buttons: 0 });
  expect(h.camera.isInteracting()).toBe(false);
  h.zoom(4);
  const viewport = mapViewport(h.rect);
  const anchor = mapPointAt(h.camera.getView(), viewport, 560, 247.5);
  pointer(h.svg, 'pointerdown', { pointerType: 'touch', buttons: 0 });
  h.elapse(16);
  pointer(window, 'pointermove', { pointerType: 'touch', buttons: 0, clientX: 600 });
  const beneathFinger = mapPointAt(h.camera.getView(), viewport, 600, 247.5);
  expect(beneathFinger.x).toBeCloseTo(anchor.x, 10);
  pointer(h.svg, 'pointerdown', { pointerType: 'touch', isPrimary: false, pointerId: 2 });
  expect(h.camera.isInteracting()).toBe(false);
  expect(h.pending).toBe(0);
  expect(h.svg.hasPointerCapture(1)).toBe(false);
});

test('zoom buttons animate about the center and reset uses the same finite frame loop', () => {
  const h = harness();
  h.camera.zoomIn();
  expect(h.camera.getView()).toEqual(INITIAL_MAP_VIEW);
  h.frame();
  expect(h.camera.getView().scale).toBeGreaterThan(1);
  expect(h.camera.getView().scale).toBeLessThan(1.3);
  h.run();
  expect(h.camera.getView().scale).toBeCloseTo(1.3, 10);
  expect(h.camera.getView().x).toBe(275);
  expect(h.camera.getView().y).toBe(227.5);
  h.camera.reset();
  h.run();
  expect(h.camera.getView()).toEqual(INITIAL_MAP_VIEW);
  expect(h.maximumQueue).toBe(1);
  expect(h.pending).toBe(0);
});

test('reduced motion makes zoom immediate, disables inertia and can stop an ongoing animation', () => {
  const original = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  const media = { matches: true, addEventListener: jest.fn(), removeEventListener: jest.fn() };
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: jest.fn(() => media) });
  try {
    const h = harness();
    h.camera.zoomIn();
    expect(h.camera.getView().scale).toBeCloseTo(1.3, 10);
    expect(h.pending).toBe(0);
    pointer(h.svg, 'pointerdown');
    h.elapse(20);
    pointer(window, 'pointermove', { clientX: 580 });
    pointer(window, 'pointerup', { clientX: 580, buttons: 0 });
    expect(h.camera.isInteracting()).toBe(false);
    expect(h.pending).toBe(0);
    media.matches = false;
    h.wheel({ deltaY: -100 });
    h.frame();
    expect(h.camera.isInteracting()).toBe(true);
    media.matches = true;
    const changePreference = media.addEventListener.mock.calls.find(call => call[0] === 'change')[1];
    changePreference();
    expect(h.camera.isInteracting()).toBe(false);
    expect(h.pending).toBe(0);
    h.destroy();
    expect(media.removeEventListener).toHaveBeenCalledWith('change', changePreference);
  } finally {
    if (original) Object.defineProperty(window, 'matchMedia', original);
    else delete window.matchMedia;
  }
});

test('destroy discards a dirty pending drag without drawing into unmounted elements', () => {
  const h = harness();
  h.zoom(4);
  h.callbacks.onFrame.mockClear();
  h.callbacks.onIdle.mockClear();
  pointer(h.svg, 'pointerdown');
  h.elapse(16);
  pointer(window, 'pointermove', { clientX: 600 });
  expect(h.camera.getView().x).toBeLessThan(INITIAL_MAP_VIEW.x);
  expect(h.pending).toBe(1);
  expect(h.callbacks.onFrame).not.toHaveBeenCalled();
  h.camera.destroy();
  expect(h.callbacks.onFrame).not.toHaveBeenCalled();
  expect(h.callbacks.onIdle).not.toHaveBeenCalled();
  expect(h.pending).toBe(0);
  expect(h.svg.hasPointerCapture(1)).toBe(false);
  expect(h.svg.classList.contains('atlas-map__svg_panning')).toBe(false);
  h.frame(100);
  expect(h.callbacks.onFrame).not.toHaveBeenCalled();
});

test('viewport callbacks report the drawn map insets initially and after container resize', () => {
  const h = harness();
  expect(h.callbacks.onViewport).toHaveBeenCalledTimes(1);
  expect(h.callbacks.onViewport.mock.calls[0][0]).toMatchObject({
    cx: 560, cy: 247.5, pixelsPerUnit: 1, height: 455, insetX: 275, insetY: 0,
  });
  h.resize({ width: 550, height: 910 });
  expect(h.callbacks.onViewport).toHaveBeenCalledTimes(2);
  const resized = h.callbacks.onViewport.mock.calls[1][0];
  expect(resized).toMatchObject({ cx: 285, cy: 475, pixelsPerUnit: 1, height: 910, insetX: 0, insetY: 227.5 });
  expect(mapPointAt(h.camera.getView(), resized, 285, 475)).toEqual({ x: 275, y: 227.5 });
  h.camera.destroy();
  h.resize({ width: 800 });
  expect(h.callbacks.onViewport).toHaveBeenCalledTimes(2);
});
