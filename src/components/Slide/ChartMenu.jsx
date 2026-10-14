import React, { forwardRef, useMemo } from 'react';
import PickerMenu from './PickerMenu';
import {
  chartItem, chartSections, directionCharts, itemAvailable, sameKey,
} from '../../utils/slideRows';

const WIDTH = { full: 'на всю ширину ряда', half: 'половина ряда' };
const SOURCE = { slide: 'шаблон слайда', sheet: 'дашборд' };

const entryOf = (item) => ({
  key: item.key,
  title: item.title,
  details: `${WIDTH[item.width]} · ${SOURCE[item.source]}${item.page ? `, лист ${item.page}` : ''}`,
});

// Список графиков у места в ряду слайда. Сверху — графики, привязанные
// к направлению ряда, ниже — весь справочник. График, который уже стоит
// в другом ряду, второй раз не ставится; блок шаблона, под который у
// страны нет данных, тоже.
const ChartMenu = forwardRef(({
  rows, row, part, missing, onChoose, onRemove, onReset, onClose,
}, ref) => {
  const current = row.keys[part] || null;
  const groups = useMemo(() => {
    const own = directionCharts(row.category).map(chartItem).filter(Boolean).map(entryOf);
    return [
      { title: `Для «${row.category}»`, items: own },
      ...chartSections().map((section) => ({ title: section.title, items: section.items.map(entryOf) })),
    ].filter((group) => group.items.length);
  }, [row.category]);

  // ряд, где уже стоит этот график — в любом из вариантов ширины
  const rowOf = (key) => rows.find((other) => other.keys
    .some((own) => own && sameKey(own) === sameKey(key)));

  const footer = [];
  if (current) footer.push({ label: 'Убрать график', onClick: onRemove });
  if (row.custom) footer.push({ label: 'Вернуть по умолчанию', onClick: onReset });

  return (
    <PickerMenu
      ref={ref}
      ids={`chart-menu-${row.index}-${part}`}
      slotLabel={`Ряд ${row.index + 1}`}
      currentKey={current}
      groups={groups}
      usedLabel={(key) => {
        const other = rowOf(key);
        if (other && other.index !== row.index) return `в ряду ${other.index + 1}`;
        // соседняя половина этого ряда: выбор меняет половины местами
        return row.keys.indexOf(key) >= 0 && row.keys.indexOf(key) !== part ? 'в соседней половине' : null;
      }}
      isLocked={(key) => {
        const other = rowOf(key);
        return Boolean(other && other.index !== row.index) || !itemAvailable(chartItem(key), missing);
      }}
      lockedTitle={(key) => {
        const other = rowOf(key);
        return other && other.index !== row.index
          ? `Уже стоит в ряду ${other.index + 1}`
          : 'У страны нет данных под этот блок';
      }}
      placeholder="Поиск: туризм, долг, порты…"
      searchLabel="Поиск по графикам"
      dialogLabel="Выбор графика"
      groupsLabel="Разделы"
      footer={footer}
      focusOwn={() => {
        const own = document.querySelector(`[data-slot="chart-${row.index}-${part}"]`);
        if (own) own.focus({ preventScroll: true });
      }}
      onChoose={onChoose}
      onClose={onClose}
    />
  );
});

export default ChartMenu;
