import React, { forwardRef, useMemo } from 'react';
import PickerMenu from './PickerMenu';
import { directionGroups, DIRECTION_MIN } from '../../utils/slideContent';


// Список направлений у блока dir_N правой колонки: девять направлений
// справочника (без суб-направлений), «занято» — стоит в другом блоке.
// Пункт из другого блока при выборе меняется с этим блоком местами;
// в новый блок занятое не ставится.
const DirectionMenu = forwardRef(({
  slot, directions, onChoose, onRemove, onClose,
}, ref) => {
  // ключ — русское название (так хранится выбор), подписи — на языке слайда
  const groups = useMemo(() => [{
    title: ('Направления'),
    items: directionGroups().map((group) => ({ key: group.title, title: (group.title) })),
  }], []);
  const isNew = slot >= directions.length;
  const canRemove = !isNew && directions.length > DIRECTION_MIN;
  const at = (key) => directions.indexOf(key);

  return (
    <PickerMenu
      ref={ref}
      ids={`direction-menu-${slot}`}
      slotLabel={isNew ? ('Новый блок') : `${('Блок')} ${slot + 1}`}
      currentKey={isNew ? null : directions[slot]}
      groups={groups}
      usedLabel={(key) => (at(key) >= 0 && at(key) !== slot ? `${('в блоке')} ${at(key) + 1}` : null)}
      isLocked={(key) => isNew && at(key) >= 0}
      lockedTitle={(key) => `${('Уже стоит в блоке')} ${at(key) + 1}`}
      placeholder={('Поиск: энергия, логистика…')}
      searchLabel={('Поиск по направлениям')}
      dialogLabel={('Выбор направления')}
      groupsLabel={('Направления')}
      footer={isNew ? null : [{
        label: ('Убрать со слайда'),
        onClick: onRemove,
        disabled: !canRemove,
        note: canRemove ? null : `${('на слайде минимум')} ${DIRECTION_MIN}${('')}`,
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
