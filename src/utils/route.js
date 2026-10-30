// Адрес приложения: «#/slide/KEN» — слайд страны, без хэша — дашборд.
//
// Через «#», а не путём /slide/KEN: сборка лежит с относительными путями
// (homepage "."), и на вложенном пути браузер искал бы скрипты и картинки
// в /slide/…, где их нет. Выбор на слайде (направления, правки рядов) в
// адрес не пишется — он живёт в браузере и в файле выбора, — поэтому
// адрес остаётся коротким.
//
// Старые ссылки вида ?view=slide&country=KEN&dirs=…&charts=… понимаются:
// выбор из них переносится в браузер, адрес сразу заменяется коротким.

const SLIDE = /^#\/slide(?:\/([A-Za-z]{3}))?\/?$/;
const ATLAS = /^#\/atlas(?:\/([A-Za-z]{3}))?\/?$/;

export const atlasHref = (country) => `#/atlas${country ? `/${country.toUpperCase()}` : ''}`;

// Переходы по атласу добавляются в историю: «Назад» возвращает к карте.
export const navigateAtlas = (country) => {
  window.location.hash = atlasHref(country);
};

export const readRoute = () => {
  const atlas = window.location.hash.match(ATLAS);
  if (atlas) return { view: 'atlas', country: atlas[1] ? atlas[1].toUpperCase() : null };
  const match = window.location.hash.match(SLIDE);
  if (match) return { view: 'slide', country: match[1] ? match[1].toUpperCase() : null };
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'slide') {
    return {
      view: 'slide',
      country: (params.get('country') || '').toUpperCase() || null,
      legacy: params,
    };
  }
  return { view: 'sheet', country: null };
};

// Записать текущий экран в адрес (без новой записи в истории).
export const showRoute = (view, country) => {
  const hash = view === 'atlas' ? atlasHref(country) : view === 'slide' ? `#/slide/${country || ''}` : '';
  window.history.replaceState(null, '', `${window.location.pathname}${hash}`);
};
