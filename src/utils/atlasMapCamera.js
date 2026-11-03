import { clampMapView, INITIAL_MAP_VIEW, MAP_HEIGHT, MAP_WIDTH, zoomMapView } from './atlasMapView';

// Чувствительность – изменение логарифма масштаба на пиксель прокрутки.
export const MAP_CAMERA_OPTIONS = Object.freeze({
  wheelSensitivity: 0.0022, // Скорость обычного колеса мыши.
  trackpadSensitivity: 0.0025, // Точные небольшие шаги тачпада.
  pinchSensitivity: 0.008, // Жест увеличения тачпада (ctrl+wheel).
  linePixels: 16, // Перевод deltaMode=line в пиксели.
  maxWheelPixels: 160, // Ограничивает слишком большой одиночный шаг, включая deltaMode=page.
  zoomResponseMs: 34, // Меньше – быстрее отклик колеса и кнопок.
  trackpadResponseMs: 18, // Меньше задержка на мелких жестах.
  zoomTailMs: 180, // Максимальная длительность завершения после последнего события.
  trackpadTailMs: 90, // Более короткое завершение точного жеста.
  buttonFactor: 1.3, // Во сколько раз приближает кнопка или двойной клик.
  resetDurationMs: 180, // Длительность возврата ко всему континенту.
  dragThresholdPx: 4, // Защищает обычный клик от небольшого движения руки.
  velocityWindowMs: 60, // Только последние движения влияют на скорость отпускания.
  releasePauseMs: 70, // После паузы инерция не запускается.
  minInertiaSpeed: 0.12, // Пиксели/мс; медленные перемещения останавливаются сразу.
  maxInertiaSpeed: 1.5, // Ограничение скорости, пиксели/мс.
  inertiaDecayMs: 75, // Меньше – короче и резче остановка.
  maxInertiaMs: 280, // Предельная длительность движения после отпускания.
  stopInertiaSpeed: 0.015, // Скорость, ниже которой движение считается законченным.
  clickDelayMs: 500, // Даёт второму клику отменить переход и запустить зум.
});

export const wheelZoomInput = (event, pageHeight, options = MAP_CAMERA_OPTIONS) => {
  const pixels = event.deltaY * (event.deltaMode === 1 ? options.linePixels : event.deltaMode === 2 ? pageHeight : 1);
  if (!Number.isFinite(pixels) || !pixels) return null;
  const precise = event.ctrlKey || (event.deltaMode === 0 && (Math.abs(event.deltaY) < 40 || !Number.isInteger(event.deltaY)));
  const sensitivity = event.ctrlKey ? options.pinchSensitivity : precise ? options.trackpadSensitivity : options.wheelSensitivity;
  return { delta: -Math.max(-options.maxWheelPixels, Math.min(options.maxWheelPixels, pixels)) * sensitivity,
    response: precise ? options.trackpadResponseMs : options.zoomResponseMs,
    tail: precise ? options.trackpadTailMs : options.zoomTailMs };
};

// SVG использует xMidYMid meet: учитываем пустые поля широкого/высокого контейнера.
export const mapViewport = rect => {
  const pixelsPerUnit = Math.max(0.0001, Math.min(rect.width / MAP_WIDTH, rect.height / MAP_HEIGHT));
  return {
    cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2, pixelsPerUnit, height: rect.height,
    insetX: Math.max(0, (rect.width - MAP_WIDTH * pixelsPerUnit) / 2),
    insetY: Math.max(0, (rect.height - MAP_HEIGHT * pixelsPerUnit) / 2),
  };
};
export const mapPointAt = (view, viewport, x, y) => ({
  x: view.x + (x - viewport.cx) / viewport.pixelsPerUnit / view.scale,
  y: view.y + (y - viewport.cy) / viewport.pixelsPerUnit / view.scale,
});

export const releaseVelocity = (samples, time, pixelsPerUnit, options = MAP_CAMERA_OPTIONS) => {
  const last = samples[samples.length - 1];
  if (!last || time - last.time > options.releasePauseMs) return null;
  const recent = samples.filter(sample => sample.time >= last.time - options.velocityWindowMs);
  if (recent.length < 2) return null;
  // Последние отрезки важнее более раннего разгона.
  let vx = 0; let vy = 0; let total = 0;
  recent.slice(1).forEach((sample, index) => {
    const previous = recent[index];
    const dt = sample.time - previous.time;
    if (dt <= 0) return;
    const weight = dt * Math.exp((sample.time - last.time) / 20);
    vx += (sample.x - previous.x) / dt * weight;
    vy += (sample.y - previous.y) / dt * weight;
    total += weight;
  });
  if (!total) return null;
  const freshness = Math.exp(-Math.max(0, time - last.time) / 30);
  vx = vx / total * pixelsPerUnit * freshness;
  vy = vy / total * pixelsPerUnit * freshness;
  const speed = Math.hypot(vx, vy);
  if (speed < options.minInertiaSpeed) return null;
  const limit = Math.min(1, options.maxInertiaSpeed / speed) / pixelsPerUnit;
  return { x: vx * limit, y: vy * limit, speed: Math.min(speed, options.maxInertiaSpeed) };
};

const sameView = (a, b) => a.x === b.x && a.y === b.y && a.scale === b.scale;

// Один владелец камеры и один rAF. React получает снимок только после остановки.
export const createMapCamera = (svg, callbacks = {}, overrides = {}) => {
  const options = { ...MAP_CAMERA_OPTIONS, ...overrides };
  const win = svg.ownerDocument.defaultView;
  const doc = svg.ownerDocument;
  const now = overrides.now || (() => win.performance.now());
  const requestFrame = overrides.requestFrame || (callback => win.requestAnimationFrame(callback));
  const cancelFrame = overrides.cancelFrame || (id => win.cancelAnimationFrame(id));
  const reducedMotion = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  let view = { ...INITIAL_MAP_VIEW };
  let viewport = mapViewport(svg.getBoundingClientRect());
  let animation = null;
  let gesture = null;
  let frame = null;
  let dirty = true;
  let destroyed = false;
  let mode = 'idle';
  let clickTimer = null;
  let suppressUntil = 0;

  const draw = () => {
    if (!dirty || destroyed) return;
    dirty = false;
    callbacks.onFrame?.(view);
  };
  const setView = next => {
    const clamped = clampMapView(next);
    if (!sameView(view, clamped)) { view = clamped; dirty = true; }
  };
  const setMode = next => {
    if (next === mode) return;
    mode = next;
    svg.classList.toggle('atlas-map__svg_panning', next === 'drag');
    svg.dataset.motion = next;
    if (next !== 'idle') callbacks.onInteraction?.();
  };
  const idle = () => {
    draw();
    setMode('idle');
    callbacks.onIdle?.(view);
  };
  const cancelClick = () => { win.clearTimeout(clickTimer); clickTimer = null; };
  const unschedule = () => { if (frame !== null) cancelFrame(frame); frame = null; };
  const stopAnimation = () => { unschedule(); animation = null; draw(); };
  const schedule = () => {
    if (frame === null && !destroyed) frame = requestFrame(tick);
  };
  const tick = time => {
    frame = null;
    if (destroyed) return;
    if (animation?.kind === 'zoom') {
      const motion = animation;
      const dt = Math.max(0, time - motion.lastTime);
      motion.lastTime = time;
      const current = Math.log(view.scale);
      const done = time - motion.inputTime >= motion.tail || Math.abs(motion.target - current) < 0.00005;
      const next = done ? motion.target : current + (motion.target - current) * -Math.expm1(-dt / motion.response);
      setView(zoomMapView(view, Math.exp(next - current), motion.anchor));
      if (done) animation = null;
    } else if (animation?.kind === 'inertia') {
      const motion = animation;
      const elapsed = Math.min(motion.duration, Math.max(0, time - motion.startTime));
      const distance = options.inertiaDecayMs * -Math.expm1(-elapsed / options.inertiaDecayMs);
      const before = view;
      setView({ ...motion.start, x: motion.start.x + motion.velocity.x * distance,
        y: motion.start.y + motion.velocity.y * distance });
      if (elapsed >= motion.duration || (elapsed > 0 && sameView(before, view))) animation = null;
    } else if (animation?.kind === 'reset') {
      const motion = animation;
      const progress = Math.min(1, Math.max(0, (time - motion.startTime) / options.resetDurationMs));
      const ease = 1 - (1 - progress) ** 3;
      setView({ x: motion.start.x + (INITIAL_MAP_VIEW.x - motion.start.x) * ease,
        y: motion.start.y + (INITIAL_MAP_VIEW.y - motion.start.y) * ease,
        scale: Math.exp(Math.log(motion.start.scale) * (1 - ease)) });
      if (progress === 1) animation = null;
    }
    draw();
    if (animation) schedule();
    else if (!gesture) idle();
  };
  const measure = () => {
    viewport = mapViewport(svg.getBoundingClientRect());
    callbacks.onViewport?.(viewport);
  };
  const releaseCapture = pointerId => {
    if (svg.hasPointerCapture?.(pointerId)) svg.releasePointerCapture(pointerId);
  };
  const cancelGesture = () => {
    const previous = gesture;
    gesture = null;
    if (previous?.moved) suppressUntil = now() + 400;
    if (previous) releaseCapture(previous.id);
  };
  const cancel = () => {
    stopAnimation(); cancelGesture(); cancelClick(); idle();
  };
  const zoom = (delta, x, y, response = options.zoomResponseMs, tail = options.zoomTailMs) => {
    cancelClick();
    if (gesture || !delta) return;
    const time = now();
    const old = animation?.kind === 'zoom' ? animation : null;
    const current = Math.log(view.scale);
    const direction = Math.sign(delta);
    const target = Math.max(0, Math.min(Math.log(6),
      (old?.direction === direction ? old.target : current) + delta));
    if (target === current) { stopAnimation(); idle(); return; }
    animation = { kind: 'zoom', target, direction, response, tail, inputTime: time,
      lastTime: old?.lastTime ?? time, anchor: x == null ? { x: view.x, y: view.y } : mapPointAt(view, viewport, x, y) };
    setMode('zoom');
    if (reducedMotion?.matches) { setView(zoomMapView(view, Math.exp(target - current), animation.anchor)); animation = null; idle(); }
    else schedule();
  };
  const wheel = event => {
    event.preventDefault();
    const input = wheelZoomInput(event, viewport.height, options);
    if (!input || gesture) return;
    if (animation?.kind !== 'zoom') measure();
    zoom(input.delta, event.clientX, event.clientY, input.response, input.tail);
  };
  const pointerDown = event => {
    if (event.button !== 0 || event.isPrimary === false) { if (event.pointerType === 'touch') cancel(); return; }
    stopAnimation(); cancelClick(); cancelGesture();
    suppressUntil = 0;
    measure();
    if (event.pointerType === 'touch' && view.scale <= 1) { idle(); return; }
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, start: view, moved: false,
      units: viewport.pixelsPerUnit * view.scale, samples: [{ time: now(), x: view.x, y: view.y }] };
    setMode('hold');
  };
  const movePointer = event => {
    const drag = gesture;
    if (!drag || event.pointerId !== drag.id) return;
    if (event.pointerType !== 'touch' && event.buttons === 0) { cancel(); return; }
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < options.dragThresholdPx) return;
    if (!drag.moved) {
      drag.moved = true;
      try { svg.setPointerCapture?.(event.pointerId); } catch { /* Захват мог завершиться до обработки события. */ }
      setMode('drag');
    }
    event.preventDefault();
    setView({ ...drag.start, x: drag.start.x - dx / drag.units, y: drag.start.y - dy / drag.units });
    const time = now();
    const last = drag.samples[drag.samples.length - 1];
    if (last.time !== time) drag.samples.push({ time, x: view.x, y: view.y });
    else { last.x = view.x; last.y = view.y; }
    drag.samples = drag.samples.filter(sample => sample.time >= time - options.velocityWindowMs - 20);
    schedule();
  };
  const pointerUp = event => {
    const drag = gesture;
    if (!drag || event.pointerId !== drag.id) return;
    // Финальные координаты могут прийти только в pointerup за пределами SVG.
    if (drag.moved) movePointer({ ...event, pointerId: drag.id, pointerType: 'touch', buttons: 1,
      clientX: event.clientX, clientY: event.clientY, preventDefault: () => event.preventDefault() });
    gesture = null;
    if (drag.moved) suppressUntil = now() + 400;
    releaseCapture(drag.id);
    draw();
    const velocity = drag.moved && !reducedMotion?.matches
      ? releaseVelocity(drag.samples, now(), drag.units, options) : null;
    if (velocity) {
      animation = { kind: 'inertia', velocity, start: view, startTime: now(),
        duration: Math.min(options.maxInertiaMs, options.inertiaDecayMs * Math.log(velocity.speed / options.stopInertiaSpeed)) };
      setMode('inertia'); schedule();
    } else { unschedule(); idle(); }
  };
  const pointerCancel = event => { if (gesture?.id === event.pointerId) cancel(); };
  const lostCapture = event => { if (gesture?.id === event.pointerId) cancel(); };
  const click = event => {
    if (!event.detail || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (gesture?.moved || now() < suppressUntil) { event.preventDefault(); event.stopPropagation(); suppressUntil = 0; return; }
    const link = event.target.closest('a[href]');
    if (!link || !svg.contains(link) || !callbacks.onSelect) return;
    event.preventDefault();
    cancelClick();
    if (event.detail > 1) return;
    const href = link.getAttribute('href');
    clickTimer = win.setTimeout(() => { clickTimer = null; if (!destroyed && link.isConnected) callbacks.onSelect(href); }, options.clickDelayMs);
  };
  const doubleClick = event => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault(); event.stopPropagation();
    if (now() < suppressUntil || gesture?.moved) return;
    measure();
    zoom(Math.log(options.buttonFactor) * (event.shiftKey ? -1 : 1), event.clientX, event.clientY);
  };
  const keyDown = event => {
    if (event.key === 'Escape') { cancel(); return; }
    if (event.target !== svg) return;
    if (['+', '=', '-', '_'].includes(event.key)) {
      event.preventDefault(); zoom(Math.log(options.buttonFactor) * (['-', '_'].includes(event.key) ? -1 : 1)); return;
    }
    if (event.key === 'Home') { event.preventDefault(); api.reset(); return; }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault(); cancel(); measure();
    const amount = 40 / viewport.pixelsPerUnit / view.scale;
    setView({ ...view, x: view.x + (event.key === 'ArrowRight' ? amount : event.key === 'ArrowLeft' ? -amount : 0),
      y: view.y + (event.key === 'ArrowDown' ? amount : event.key === 'ArrowUp' ? -amount : 0) });
    draw(); idle();
  };
  const resized = () => { cancel(); measure(); };
  const visibility = () => { if (doc.hidden) cancel(); };
  const dragStart = event => event.preventDefault();
  const listeners = [
    [svg, 'wheel', wheel, { passive: false }], [svg, 'pointerdown', pointerDown],
    [win, 'pointermove', movePointer, { passive: false }], [win, 'pointerup', pointerUp],
    [win, 'pointercancel', pointerCancel], [svg, 'lostpointercapture', lostCapture],
    [svg, 'click', click, true], [svg, 'dblclick', doubleClick], [svg, 'keydown', keyDown],
    [svg, 'dragstart', dragStart], [win, 'blur', cancel], [win, 'resize', resized],
    [doc, 'visibilitychange', visibility],
  ];
  listeners.forEach(([target, type, listener, settings]) => target.addEventListener(type, listener, settings));
  const observer = win.ResizeObserver ? new win.ResizeObserver(resized) : null;
  observer?.observe(svg);
  const motionPreference = () => { if (reducedMotion.matches) cancel(); };
  reducedMotion?.addEventListener?.('change', motionPreference);
  callbacks.onViewport?.(viewport);
  draw();
  const api = {
    getView: () => ({ ...view }),
    isInteracting: () => Boolean(gesture || animation),
    zoomBy: factor => { measure(); zoom(Math.log(factor)); },
    zoomIn: () => { measure(); zoom(Math.log(options.buttonFactor)); },
    zoomOut: () => { measure(); zoom(-Math.log(options.buttonFactor)); },
    reset: () => {
      cancel();
      if (reducedMotion?.matches || sameView(view, INITIAL_MAP_VIEW)) { setView(INITIAL_MAP_VIEW); idle(); return; }
      animation = { kind: 'reset', start: view, startTime: now() };
      setMode('zoom'); schedule();
    },
    cancel,
    destroy: () => {
      destroyed = true;
      stopAnimation(); cancelGesture(); cancelClick();
      listeners.forEach(([target, type, listener, settings]) => target.removeEventListener(type, listener, settings));
      observer?.disconnect(); reducedMotion?.removeEventListener?.('change', motionPreference);
      svg.classList.remove('atlas-map__svg_panning'); delete svg.dataset.motion;
    },
  };
  return api;
};
