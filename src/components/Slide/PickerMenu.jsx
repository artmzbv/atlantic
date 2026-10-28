import React, {
  forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect,
  useMemo, useRef, useState,
} from 'react';
import { slideText as t } from '../../utils/slideLang';

// Выпадающий список у блока слайда: направления справа, графики дашборда
// слева. Открывается кликом по блоку. Две колонки: слева группы
// справочника, справа пункты той группы, на которой остановился курсор
// (или стрелка), — пункты «выходят» вправо, а карточка при этом прижата
// к своему блоку и не требует места справа от слайда.
//
// Правая колонка меняется, когда курсор остановился на строке, а не
// когда пролетел через неё: путь наискось к пунктам её не дёргает.
// Пока в поиске что-то набрано, вместо колонок — одна выдача по
// релевантности: сначала совпадения в названии, потом в описании.
//
// Фокус всё время в поле поиска (схема combobox): стрелки, Enter и Esc
// работают, куда бы ни кликнули внутри списка. Выбор, действия внизу и
// закрытие сначала доигрывают исчезновение и только потом сообщают
// наверх, иначе список пропадал бы рывком.
//
// Что за справочник и что значит «занято» — решает обёртка
// (DirectionMenu, ChartMenu): сюда приходят группы пунктов с ключами.
const REST_MS = 90;     // курсор стоит на строке — показываем её пункты
const EXIT_MS = 140;    // равна direction-menu-out в Slide.css
const EDGE = 8;         // отступ от края окна
const GAP = 6;          // зазор между блоком и списком
const MIN_HEIGHT = 200;
const SIDE_WIDTH = 560;      // список графиков сбоку от блока: две колонки
const SIDE_MAX_HEIGHT = 480; // выше — прокрутка внутри списка
const SIDE_MIN_WIDTH = 300;  // уже — список слева не ставится

const reducedMotion = () => Boolean(window.matchMedia
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Место в выдаче поиска: чем меньше, тем выше; -1 — не подходит.
// Короткий запрос («ИИ») ищется только с начала слова, иначе он
// находит «инвестиции» и «стратегию».
const rankOf = (group, item, needle) => {
  const start = new RegExp(`(^|[^0-9a-zа-яё])${escapeRe(needle)}`, 'i');
  const title = item.title.toLowerCase();
  const details = item.details || '';
  const long = needle.length >= 3;
  if (title.startsWith(needle)) return 0;
  if (start.test(item.title)) return 1;
  if (long && title.includes(needle)) return 2;
  if (start.test(details)) return 3;
  if (start.test(group.title)) return 4;
  if (long && details.toLowerCase().includes(needle)) return 5;
  return -1;
};

// следующий доступный пункт по кругу; если доступных нет — на месте
const stepFree = (list, from, delta, locked) => {
  const size = list.length;
  for (let n = 1; n <= size; n += 1) {
    const index = (((from + delta * n) % size) + size) % size;
    if (!locked(list[index])) return index;
  }
  return from;
};

// Подсветка совпадения — по тому же правилу, что и поиск: с начала
// слова, а у длинного запроса — и внутри слова, если с начала не нашлось.
const matchAt = (text, needle) => {
  if (!needle) return -1;
  const word = new RegExp(`(^|[^0-9a-zа-яё])${escapeRe(needle)}`, 'i').exec(text);
  if (word) return word.index + word[1].length;
  return needle.length >= 3 ? text.toLowerCase().indexOf(needle) : -1;
};

const Marked = ({ text, needle }) => {
  const at = matchAt(text, needle);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  );
};

const Chevron = () => (
  <svg className="direction-menu__chevron" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const Check = () => (
  <svg className="direction-menu__check" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const Loupe = () => (
  <svg className="direction-menu__loupe" viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <path d="M10.5 10.5 14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

const PickerMenu = forwardRef(({
  ids,            // префикс id для aria
  slotLabel,      // «Блок 2», «Новый блок», «Место: Порты»
  currentKey,     // пункт, который сейчас стоит в блоке
  groups,         // [{ title, items: [{ key, title, details }] }]
  usedLabel,      // (key) → «в блоке 3», если пункт стоит в другом блоке
  isLocked: lockedKey,   // (key) → пункт выбрать нельзя
  lockedTitle,    // (key) → подсказка у недоступного пункта
  placeholder,
  searchLabel,
  dialogLabel,
  groupsLabel,
  footer,         // [{ label, onClick, disabled, note, title }] — действия внизу
  focusOwn,       // вернуть фокус на свой блок (для Tab)
  keepOpenOn = '.slide__slot',   // клик по таким элементам список не закрывает:
                                 // обёртка сама переоткроет его на новом месте
  side,           // 'left' | 'right' — список сбоку от блока, с этой стороны (графики)
  onChoose,
  onClose,
}, ref) => {
  const isLocked = (key) => Boolean(lockedKey && lockedKey(key));
  // одна группа — плоский список без колонки групп
  const flat = groups.length === 1;
  const ownGroup = groups.findIndex((group) => group.items.some((item) => item.key === currentKey));
  const currentItem = ownGroup >= 0
    ? groups[ownGroup].items.find((item) => item.key === currentKey)
    : null;
  const startItem = (index) => {
    const items = groups[index].items;
    const at = items.findIndex((item) => item.key === currentKey);
    if (at >= 0) return at;
    return isLocked(items[0].key) ? stepFree(items, 0, 1, (item) => isLocked(item.key)) : 0;
  };

  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(() => Math.max(ownGroup, 0));
  const [pane, setPane] = useState(flat ? 'items' : 'groups');
  const [item, setItem] = useState(() => startItem(Math.max(ownGroup, 0)));
  const [hit, setHit] = useState(0);
  const [place, setPlace] = useState(null);
  const [leaving, setLeaving] = useState(false);

  const rootRef = useRef(null);
  const searchRef = useRef(null);
  const restTimer = useRef(null);
  const exitTimer = useRef(null);
  const pointer = useRef(null);
  const byKeyboard = useRef(false);

  const needle = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!needle) return [];
    const found = [];
    groups.forEach((group) => group.items.forEach((entry) => {
      const rank = rankOf(group, entry, needle);
      if (rank >= 0) found.push({ group, item: entry, rank, order: found.length });
    }));
    // пункт из нескольких групп (рекомендации и свой раздел) — один раз,
    // с лучшим местом
    const seen = new Set();
    return found
      .sort((a, b) => a.rank - b.rank || a.order - b.order)
      .filter((result) => !seen.has(result.item.key) && seen.add(result.item.key));
  }, [groups, needle]);

  // Закрытие с анимацией: колбэк наверх — когда список уже исчез.
  const finish = useCallback((after) => {
    if (exitTimer.current) return;
    clearTimeout(restTimer.current);
    setLeaving(true);
    exitTimer.current = setTimeout(after, reducedMotion() ? 0 : EXIT_MS);
  }, []);
  // restore — вернуть фокус на блок (закрыли клавиатурой)
  const close = useCallback((restore) => finish(() => onClose(Boolean(restore))), [finish, onClose]);
  useImperativeHandle(ref, () => ({
    close: () => close(false),
    switchTo: (next) => finish(next),
    isLeaving: () => Boolean(exitTimer.current),
  }), [close, finish]);

  useEffect(() => () => {
    clearTimeout(restTimer.current);
    clearTimeout(exitTimer.current);
  }, []);

  // Где встать. Правым краем к правому краю блока; по вертикали — под
  // блоком, если влезает целиком, иначе над ним. Не влезает ни там, ни
  // там — слева от блока, прижавшись к окну, чтобы не закрыть сам блок.
  // Высота дальше не меняется: поиск не двигает поле ввода.
  useLayoutEffect(() => {
    const card = rootRef.current;
    const anchor = card && card.parentElement;
    if (!card || !anchor) return;
    const box = anchor.getBoundingClientRect();
    const screen = anchor.closest('.slide-picker');
    const ceiling = Math.max(EDGE, screen ? screen.getBoundingClientRect().top : EDGE);
    const floor = window.innerHeight - EDGE;
    const width = card.offsetWidth;
    const natural = card.offsetHeight;
    const below = floor - box.bottom - GAP;
    const above = box.top - GAP - ceiling;
    const right = Math.min(box.right, document.documentElement.clientWidth - EDGE);
    let left = Math.max(EDGE, right - width) - box.left;
    let mode;
    let top;
    let height = natural;
    // Список графиков — сбоку от блока, компактный (SIDE_WIDTH × до
    // SIDE_MAX_HEIGHT), на сам блок не заходит: у левой половины ряда —
    // справа, у остальных — слева (side). Места с этой стороны мало —
    // с другой; меньше SIDE_WIDTH — список сужается (не уже
    // SIDE_MIN_WIDTH), остальное прокручивается внутри.
    const room = {
      left: box.left - GAP - EDGE,
      right: document.documentElement.clientWidth - EDGE - box.right - GAP,
    };
    const order = side === 'right' ? ['right', 'left'] : ['left', 'right'];
    const chosen = side ? order.find((name) => Math.min(SIDE_WIDTH, room[name]) >= SIDE_MIN_WIDTH) : null;
    let narrow = null;
    if (chosen) {
      mode = 'side';
      narrow = Math.min(SIDE_WIDTH, room[chosen]);
      height = Math.max(Math.min(SIDE_MAX_HEIGHT, floor - ceiling), Math.min(MIN_HEIGHT, floor - ceiling));
      top = Math.min(Math.max(box.top, ceiling), floor - height) - box.top;
      left = chosen === 'left' ? -GAP - narrow : box.width + GAP;
    } else if (natural <= below) {
      mode = 'below';
      top = box.height + GAP;
    } else if (natural <= above) {
      mode = 'above';
      top = -GAP - natural;
    } else if (box.left - GAP - width >= EDGE) {
      mode = 'side';
      height = Math.max(Math.min(natural, floor - ceiling), MIN_HEIGHT);
      top = Math.min(Math.max(box.top, ceiling), floor - height) - box.top;
      left = -GAP - width;
    } else {
      mode = below >= above ? 'below' : 'above';
      height = Math.max(Math.min(natural, Math.max(below, above)), MIN_HEIGHT);
      top = mode === 'below' ? box.height + GAP : -GAP - height;
    }
    setPlace({
      mode, top, left, height, width: narrow,
    });
    // место считается один раз, при открытии (side у открытого списка не меняется)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (searchRef.current) searchRef.current.focus({ preventScroll: true });
  }, []);

  // Окно поменяло размер — слайд перемасштабировался, и место списка,
  // посчитанное при открытии, уже не то: список закрывается.
  useEffect(() => {
    const onResize = () => close(false);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [close]);

  // клик мимо закрывает; клик по другому блоку переоткроет список сам
  useEffect(() => {
    const onDown = (event) => {
      if (rootRef.current && rootRef.current.contains(event.target)) return;
      if (event.target.closest && event.target.closest(keepOpenOn)) return;
      close(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [close, keepOpenOn]);

  // В выдаче поиска курсор встаёт на первый доступный пункт (если все
  // заняты — никуда), а сама выдача — в начало: иначе после уточнения
  // запроса курсор стоял на пункте, прокрученном за край.
  useLayoutEffect(() => {
    setHit(results.findIndex((result) => !isLocked(result.item.key)));
    const list = rootRef.current && rootRef.current.querySelector('.direction-menu__results');
    if (list) list.scrollTop = 0;
    // isLocked зависит от выбора, который за время жизни списка не меняется
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results]);

  // строка под клавиатурным курсором не уходит из видимой части
  useLayoutEffect(() => {
    if (!byKeyboard.current || !rootRef.current) return;
    byKeyboard.current = false;
    rootRef.current.querySelectorAll('.is-active').forEach((node) => {
      node.scrollIntoView({ block: 'nearest' });
    });
  }, [shown, item, hit, pane]);

  // Настоящее движение мыши. Chrome шлёт mousemove и тогда, когда под
  // неподвижным курсором появился новый элемент, — такое движение не
  // должно перехватывать клавиатурный курсор.
  const realMove = (event) => {
    if (exitTimer.current) return false;   // список уже исчезает
    const last = pointer.current;
    pointer.current = { x: event.clientX, y: event.clientY };
    if (event.movementX || event.movementY) return true;
    return Boolean(last) && (last.x !== event.clientX || last.y !== event.clientY);
  };

  const showGroup = (index) => {
    clearTimeout(restTimer.current);
    setShown(index);
    setItem(startItem(index));
  };
  const cancelRest = () => clearTimeout(restTimer.current);
  const hoverGroup = (event, index) => {
    if (!realMove(event)) return;
    setPane('groups');
    cancelRest();
    if (index !== shown) restTimer.current = setTimeout(() => showGroup(index), REST_MS);
  };

  const choose = (entry) => {
    if (isLocked(entry.key)) return;
    finish(() => onChoose(entry.key));
  };

  const clearSearch = () => {
    setQuery('');
    setPane(flat ? 'items' : 'groups');
  };

  const onKeyDown = (event) => {
    const { key } = event;
    const delta = { ArrowDown: 1, ArrowUp: -1 }[key];
    // клавиатура важнее мыши, которая только что встала на другую строку
    cancelRest();
    if (key === 'Tab') {
      // поле поиска стоит в документе после всех блоков: без этого Tab
      // уводил фокус в никуда, а Shift+Tab — на чужой блок
      if (focusOwn) focusOwn();
      close(false);
      return;
    }
    if (key === 'Escape') {
      event.preventDefault();
      if (needle) clearSearch();
      else if (pane === 'items' && !flat) setPane('groups');
      else close(true);
      return;
    }
    if (needle) {
      if (delta && results.length) {
        event.preventDefault();
        byKeyboard.current = true;
        setHit((index) => stepFree(results, index, delta, (result) => isLocked(result.item.key)));
      } else if (key === 'Enter' && results[hit]) {
        event.preventDefault();
        choose(results[hit].item);
      }
      return;
    }
    const items = groups[shown].items;
    if (pane === 'groups') {
      if (delta) {
        event.preventDefault();
        byKeyboard.current = true;
        showGroup((shown + delta + groups.length) % groups.length);
      } else if (key === 'Enter' || key === 'ArrowRight') {
        event.preventDefault();
        byKeyboard.current = true;
        setPane('items');
        setItem(startItem(shown));
      }
      return;
    }
    if (delta) {
      event.preventDefault();
      byKeyboard.current = true;
      setItem((index) => stepFree(items, index, delta, (entry) => isLocked(entry.key)));
    } else if (key === 'Enter' && items[item]) {
      event.preventDefault();
      choose(items[item]);
    } else if (key === 'ArrowLeft' && !flat) {
      event.preventDefault();
      setPane('groups');
    }
  };

  // клик внутри списка не уводит фокус из поля поиска
  const keepFocus = (event) => {
    if (event.target !== searchRef.current) event.preventDefault();
  };

  const renderItem = (entry, id, active, onMove, groupTitle) => {
    const used = usedLabel ? usedLabel(entry.key) : null;
    const here = entry.key === currentKey;
    const locked = isLocked(entry.key);
    const classes = [
      'direction-menu__item',
      active ? 'is-active' : '',
      here ? 'is-current' : '',
      locked ? 'is-locked' : '',
    ].filter(Boolean).join(' ');
    return (
      <div
        key={id}
        id={id}
        role="option"
        aria-selected={active}
        aria-disabled={locked || undefined}
        className={classes}
        title={locked && lockedTitle ? lockedTitle(entry.key) : undefined}
        onMouseMove={onMove}
        onClick={() => choose(entry)}
      >
        {groupTitle && <span className="direction-menu__item-group">{groupTitle}</span>}
        <span className="direction-menu__item-head">
          <span className="direction-menu__item-title"><Marked text={entry.title} needle={needle} /></span>
          {here && <Check />}
          {used && !here && <span className="direction-menu__badge">{used}</span>}
        </span>
        {entry.details && (
          <span className="direction-menu__item-details"><Marked text={entry.details} needle={needle} /></span>
        )}
      </div>
    );
  };

  const shownGroup = groups[shown];
  let activeId = `${ids}-g${shown}`;
  if (needle) activeId = hit >= 0 && results[hit] ? `${ids}-r${hit}` : undefined;
  else if (pane === 'items') activeId = `${ids}-i${item}`;

  const classes = [
    'direction-menu',
    `direction-menu_${place ? place.mode : 'below'}`,
    // плоский список (темы) — без колонки разделов, окно уже
    flat ? 'direction-menu_flat' : '',
    leaving ? 'direction-menu_leaving' : '',
  ].filter(Boolean).join(' ');
  const style = place
    ? {
      left: place.left, top: place.top, height: place.height, ...(place.width ? { width: place.width } : {}),
    }
    : { left: 0, top: 0 };

  return (
    <div
      className={classes}
      ref={rootRef}
      style={style}
      role="dialog"
      aria-label={dialogLabel}
      onKeyDown={onKeyDown}
      onMouseDown={keepFocus}
    >
      <div className="direction-menu__head">
        <span className="direction-menu__slot">{slotLabel}</span>
        {currentItem && (
          <span className="direction-menu__current" title={currentItem.title}>{currentItem.title}</span>
        )}
      </div>

      <div className="direction-menu__search">
        <Loupe />
        <input
          ref={searchRef}
          type="text"
          value={query}
          placeholder={placeholder}
          role="combobox"
          aria-label={searchLabel}
          aria-expanded="true"
          aria-controls={needle ? `${ids}-results` : `${ids}-groups ${ids}-items`}
          aria-activedescendant={activeId}
          onChange={(event) => setQuery(event.target.value)}
        />
        {query && (
          <button
            type="button"
            className="direction-menu__clear"
            tabIndex={-1}
            aria-label={t('Очистить поиск', 'Clear search')}
            onClick={clearSearch}
          >
            ×
          </button>
        )}
      </div>

      {needle ? (
        <div className="direction-menu__results" id={`${ids}-results`} role="listbox">
          {results.map((result, index) => renderItem(
            result.item,
            `${ids}-r${index}`,
            hit === index,
            (event) => {
              if (realMove(event) && !isLocked(result.item.key)) setHit(index);
            },
            result.group.title,
          ))}
          {!results.length && <p className="direction-menu__empty">{t('Ничего не найдено', 'No matches')}</p>}
        </div>
      ) : (
        <div className="direction-menu__body">
          {!flat && (
          <div className="direction-menu__groups" id={`${ids}-groups`} role="listbox" aria-label={groupsLabel}>
            {groups.map((group, index) => {
              const taken = group.items.some((entry) => entry.key === currentKey
                || Boolean(usedLabel && usedLabel(entry.key)));
              const rowClasses = [
                'direction-menu__row',
                shown === index ? 'is-shown' : '',
                shown === index && pane === 'groups' ? 'is-active' : '',
                index === ownGroup ? 'is-current' : '',
              ].filter(Boolean).join(' ');
              return (
                <div
                  key={group.title}
                  id={`${ids}-g${index}`}
                  role="option"
                  aria-selected={shown === index}
                  className={rowClasses}
                  onMouseMove={(event) => hoverGroup(event, index)}
                  onMouseLeave={cancelRest}
                  onClick={() => {
                    setPane('groups');
                    showGroup(index);
                  }}
                >
                  <span className="direction-menu__row-title">{group.title}</span>
                  <span className="direction-menu__row-meta">
                    {taken && <span className="direction-menu__dot" title={t('Есть на слайде', 'On the slide')} />}
                    {group.items.length}
                  </span>
                  <Chevron />
                </div>
              );
            })}
          </div>
          )}

          <div
            className="direction-menu__items"
            id={`${ids}-items`}
            role="listbox"
            aria-label={shownGroup.title}
            onMouseEnter={cancelRest}
          >
            <div className="direction-menu__items-inner" key={shown}>
              <p className="direction-menu__label">{shownGroup.title}</p>
              {shownGroup.items.map((entry, index) => renderItem(
                entry,
                `${ids}-i${index}`,
                pane === 'items' && item === index,
                (event) => {
                  if (!realMove(event)) return;
                  cancelRest();
                  if (isLocked(entry.key)) return;
                  setPane('items');
                  setItem(index);
                },
              ))}
            </div>
          </div>
        </div>
      )}

      {footer && footer.length > 0 && (
        <div className="direction-menu__foot">
          {footer.map((action) => (
            <React.Fragment key={action.label}>
              <button
                type="button"
                className="direction-menu__remove"
                tabIndex={-1}
                aria-disabled={action.disabled || undefined}
                title={action.title}
                onClick={() => { if (!action.disabled) finish(action.onClick); }}
              >
                {action.label}
              </button>
              {action.note && <span className="direction-menu__note">{action.note}</span>}
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
});

export default PickerMenu;
