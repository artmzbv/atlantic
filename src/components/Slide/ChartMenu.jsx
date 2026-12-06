import React, { forwardRef, useMemo } from 'react';
import PickerMenu from './PickerMenu';
import {
  chartItem, chartSections, directionCharts, itemAvailable, rowPlaces, sameKey,
} from '../../utils/slideRows';


const width = (value) => (value === 'full'
  ? ('на всю ширину ряда') : ('половина ряда'));
const origin = (value) => (value === 'slide' ? ('шаблон слайда') : ('дашборд'));

const entryOf = (item) => ({
  key: item.key,
  title: (item.title),
  details: `${width(item.width)} · ${origin(item.source)}${item.page ? `, ${('лист')} ${item.page}` : ''}`,
});

// Список графиков у места в ряду слайда. Сверху — графики, привязанные
// к направлению ряда, ниже — весь справочник. График, который уже стоит
// в другом ряду, второй раз не ставится; блок шаблона, под который у
// страны нет данных, тоже.
// restore — первоначальный график места ({keys, next}, restorePart) или null.
// Место слева (графики вместо карты, row.left — его номер) берёт только
// половинные графики; у него нет направления, первоначального графика и
// «по умолчанию». В rows — и ряды, и места слева: что стоит в одном,
// в другое не ставится.
const ChartMenu = forwardRef(({
  rows, row, part, missing, restore, onChoose, onRemove, onRestore, onReset, onClose,
}, ref) => {
  const current = row.keys[part] || null;
  const isLeft = row.left !== undefined;
  const groups = useMemo(() => {
    const fits = (item) => !isLeft || item.width === 'half';
    const own = row.category
      ? directionCharts(row.category).map(chartItem).filter(Boolean).filter(fits).map(entryOf)
      : [];
    return [
      { title: `${('Для')} «${(row.category)}»`, items: own },
      ...chartSections().map((section) => ({
        title: section.title, items: section.items.filter(fits).map(entryOf),
      })),
    ].filter((group) => group.items.length);
  }, [row.category, isLeft]);
  // где стоит: «в ряду N» или «на месте карты»
  const placeOf = (other) => (other.left !== undefined
    ? ('на месте карты')
    : `${('в ряду')} ${other.index + 1}`);

  // ряд, где уже стоит этот график — в любом из вариантов ширины
  const rowOf = (key) => rows.find((other) => other.keys
    .some((own) => own && sameKey(own) === sameKey(key)));

  const footer = [];
  if (current) footer.push({ label: ('Убрать график'), onClick: onRemove });
  // свой график места — тот, что стоял до правки; в подсказке — какой
  if (restore) {
    footer.push({
      label: ('Вернуть первоначальный график'),
      title: restore.keys.map((key) => ((chartItem(key) || {}).title || key)).join(' · '),
      onClick: onRestore,
    });
  }
  // весь ряд по умолчанию — если первоначальный график места его уже не вернул
  if (row.custom && !(restore && !restore.next)) {
    footer.push({ label: ('Вернуть по умолчанию'), onClick: onReset });
  }

  return (
    <PickerMenu
      ref={ref}
      ids={`chart-menu-${row.index}-${part}`}
      // у левой половины ряда список справа, иначе — слева: на свой
      // график он не заходит
      side={isLeft || (part === 0 && !(rowPlaces(row).find((place) => place.part === part) || {}).full)
        ? 'right' : 'left'}
      slotLabel={isLeft
        ? `${('Вместо карты')}, ${row.left + 1}`
        : `${('Ряд')} ${row.index + 1}`}
      currentKey={current}
      groups={groups}
      usedLabel={(key) => {
        const other = rowOf(key);
        if (other && other.index !== row.index) return placeOf(other);
        // соседняя половина этого ряда: выбор меняет половины местами
        return row.keys.indexOf(key) >= 0 && row.keys.indexOf(key) !== part
          ? ('в соседней половине') : null;
      }}
      isLocked={(key) => {
        const other = rowOf(key);
        return Boolean(other && other.index !== row.index) || !itemAvailable(chartItem(key), missing);
      }}
      lockedTitle={(key) => {
        const other = rowOf(key);
        if (other && other.index !== row.index) {
          return other.left !== undefined
            ? ('Уже стоит на месте карты')
            : `${('Уже стоит в ряду')} ${other.index + 1}`;
        }
        return ('У страны нет данных под этот блок');
      }}
      placeholder={('Поиск: туризм, долг, порты…')}
      searchLabel={('Поиск по графикам')}
      dialogLabel={('Выбор графика')}
      groupsLabel={('Разделы')}
      footer={footer}
      focusOwn={() => {
        const own = document.querySelector(isLeft
          ? `[data-slot="left-${row.left}"]`
          : `[data-slot="chart-${row.index}-${part}"]`);
        if (own) own.focus({ preventScroll: true });
      }}
      onChoose={onChoose}
      onClose={onClose}
    />
  );
});

export default ChartMenu;
