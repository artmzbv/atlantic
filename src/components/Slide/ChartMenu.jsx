import React, { forwardRef, useMemo } from 'react';
import PickerMenu from './PickerMenu';
import {
  chartItem, chartSections, directionCharts, itemAvailable, rowPlaces, sameKey,
} from '../../utils/slideRows';
import { chartLabel, directionLabel, slideText as t } from '../../utils/slideLang';

const width = (value) => (value === 'full'
  ? t('на всю ширину ряда', 'full row width') : t('половина ряда', 'half a row'));
const origin = (value) => (value === 'slide' ? t('шаблон слайда', 'slide template') : t('дашборд', 'dashboard'));

const entryOf = (item) => ({
  key: item.key,
  title: chartLabel(item.key, item.title),
  details: `${width(item.width)} · ${origin(item.source)}${item.page ? `, ${t('лист', 'sheet')} ${item.page}` : ''}`,
});

// Список графиков у места в ряду слайда. Сверху — графики, привязанные
// к направлению ряда, ниже — весь справочник. График, который уже стоит
// в другом ряду, второй раз не ставится; блок шаблона, под который у
// страны нет данных, тоже.
// restore — первоначальный график места ({keys, next}, restorePart) или null.
const ChartMenu = forwardRef(({
  rows, row, part, missing, restore, onChoose, onRemove, onRestore, onReset, onClose,
}, ref) => {
  const current = row.keys[part] || null;
  const groups = useMemo(() => {
    const own = directionCharts(row.category).map(chartItem).filter(Boolean).map(entryOf);
    return [
      { title: `${t('Для', 'For')} «${directionLabel(row.category)}»`, items: own },
      ...chartSections().map((section) => ({ title: section.title, items: section.items.map(entryOf) })),
    ].filter((group) => group.items.length);
  }, [row.category]);

  // ряд, где уже стоит этот график — в любом из вариантов ширины
  const rowOf = (key) => rows.find((other) => other.keys
    .some((own) => own && sameKey(own) === sameKey(key)));

  const footer = [];
  if (current) footer.push({ label: t('Убрать график', 'Remove chart'), onClick: onRemove });
  // свой график места — тот, что стоял до правки; в подсказке — какой
  if (restore) {
    footer.push({
      label: t('Вернуть первоначальный график', 'Restore original chart', 'Rétablir le graphique d\'origine'),
      title: restore.keys.map((key) => chartLabel(key, (chartItem(key) || {}).title || key)).join(' · '),
      onClick: onRestore,
    });
  }
  // весь ряд по умолчанию — если первоначальный график места его уже не вернул
  if (row.custom && !(restore && !restore.next)) {
    footer.push({ label: t('Вернуть по умолчанию', 'Restore default'), onClick: onReset });
  }

  return (
    <PickerMenu
      ref={ref}
      ids={`chart-menu-${row.index}-${part}`}
      // у левой половины ряда список справа, иначе — слева: на свой
      // график он не заходит
      side={part === 0 && !(rowPlaces(row).find((place) => place.part === part) || {}).full ? 'right' : 'left'}
      slotLabel={`${t('Ряд', 'Row')} ${row.index + 1}`}
      currentKey={current}
      groups={groups}
      usedLabel={(key) => {
        const other = rowOf(key);
        if (other && other.index !== row.index) return `${t('в ряду', 'in row')} ${other.index + 1}`;
        // соседняя половина этого ряда: выбор меняет половины местами
        return row.keys.indexOf(key) >= 0 && row.keys.indexOf(key) !== part
          ? t('в соседней половине', 'in the other half') : null;
      }}
      isLocked={(key) => {
        const other = rowOf(key);
        return Boolean(other && other.index !== row.index) || !itemAvailable(chartItem(key), missing);
      }}
      lockedTitle={(key) => {
        const other = rowOf(key);
        return other && other.index !== row.index
          ? `${t('Уже стоит в ряду', 'Already in row')} ${other.index + 1}`
          : t('У страны нет данных под этот блок', 'No data for this block in this country');
      }}
      placeholder={t('Поиск: туризм, долг, порты…', 'Search: tourism, debt, ports…')}
      searchLabel={t('Поиск по графикам', 'Search charts')}
      dialogLabel={t('Выбор графика', 'Choose a chart')}
      groupsLabel={t('Разделы', 'Sections')}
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
