import React, { forwardRef, useMemo } from 'react';
import PickerMenu from './PickerMenu';
import { directionGroups, DIRECTION_MIN } from '../../utils/slideContent';
import { directionLabel, itemLabel, slideText as t } from '../../utils/slideLang';

// Список направлений у блока dir_N правой колонки: справочник —
// направления и суб-направления, «занято» — стоит в другом блоке.
// Пункт из другого блока при выборе меняется с этим блоком местами;
// в новый блок занятое не ставится.
const DirectionMenu = forwardRef(({
  slot, directions, onChoose, onRemove, onClose,
}, ref) => {
  // ключ — русское название (так хранится выбор), подписи — на языке слайда
  const groups = useMemo(() => directionGroups().map((group) => ({
    title: directionLabel(group.title),
    items: group.items.map((item) => {
      const label = itemLabel(item);
      return { key: item.title, title: label.title, details: label.details };
    }),
  })), []);
  const isNew = slot >= directions.length;
  const canRemove = !isNew && directions.length > DIRECTION_MIN;
  const at = (key) => directions.indexOf(key);

  return (
    <PickerMenu
      ref={ref}
      ids={`direction-menu-${slot}`}
      slotLabel={isNew ? t('Новый блок', 'New block') : `${t('Блок', 'Block')} ${slot + 1}`}
      currentKey={isNew ? null : directions[slot]}
      groups={groups}
      usedLabel={(key) => (at(key) >= 0 && at(key) !== slot ? `${t('в блоке', 'in block')} ${at(key) + 1}` : null)}
      isLocked={(key) => isNew && at(key) >= 0}
      lockedTitle={(key) => `${t('Уже стоит в блоке', 'Already in block')} ${at(key) + 1}`}
      placeholder={t('Поиск: порты, ИИ, вакцины…', 'Search: ports, AI, vaccines…')}
      searchLabel={t('Поиск по направлениям', 'Search directions')}
      dialogLabel={t('Выбор направления', 'Choose a direction')}
      groupsLabel={t('Направления', 'Directions')}
      footer={isNew ? null : [{
        label: t('Убрать со слайда', 'Remove from slide'),
        onClick: onRemove,
        disabled: !canRemove,
        note: canRemove ? null : `${t('на слайде минимум', 'at least')} ${DIRECTION_MIN}${t('', ' on the slide')}`,
      }]}
      focusOwn={() => {
        const own = document.querySelector(`[data-slot="dir-${slot}"]`);
        if (own) own.focus({ preventScroll: true });
      }}
      onChoose={onChoose}
      onClose={onClose}
    />
  );
});

export default DirectionMenu;
