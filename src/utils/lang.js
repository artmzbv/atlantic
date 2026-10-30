// Язык дашборда: русский шаблон (template_ru.pptx) или его копия на другом
// языке — английская (template_eng.pptx) или французская (template_fra.pptx),
// их собирает scripts/translate_template.py.
//
// Копия — тот же лист с переведённым текстом шаблона: рубрики, подписи,
// единицы, источники. Данные страны на языке переводит scripts/import_gdp.py
// (src/data/countries_<язык>, loadCountryLanguage); абзацы и подписи,
// которые просто повторяют шаблон, переводит словарь шаблона (localizeContent).
// Карты инфраструктуры и «Цифровой экономики» — свои у языка, если они
// есть (localizeMaps).
//
// Макет и словарь языка грузятся отдельным куском по первому переключению:
// русскому листу они не нужны.

import digitMaps from '../data/digit_maps.json';
import infraMaps from '../data/infra_maps.json';
import { DIGITAL_MAP_ID, INFRA_MAP_ID } from './constants/constants';
import { sheetOf } from './content';

export const LANGS = ['ru', 'en', 'fr'];
// подписи кнопок языка в шапке
export const LANG_LABELS = { ru: 'RU', en: 'ENG', fr: 'FR' };
const KEY = 'sheet-lang';

export const readLang = () => {
  try {
    const value = window.localStorage.getItem(KEY);
    return LANGS.includes(value) ? value : 'ru';
  } catch (error) {
    return 'ru';    // хранилище недоступно — по умолчанию русский
  }
};

export const saveLang = (lang) => {
  try {
    window.localStorage.setItem(KEY, lang);
  } catch (error) {
    // не сохранилось — язык живёт до перезагрузки
  }
};

// Шаблон выгрузки PPTX: у каждого языка своя копия рядом с сайтом
// (extract_layout.py sheet_en / sheet_fr кладёт её в public/sheet_<язык>).
export const templateUrl = (lang) => `${process.env.PUBLIC_URL}/${lang === 'ru' ? 'sheet' : `sheet_${lang}`}/template.pptx`;

// Имя файла листа страны: «Кения_лист.pptx», «Кения_sheet_EN.pptx».
export const sheetFileName = (country, lang) => `${country.name}_${ui(lang, 'fileSuffix')}${
  lang === 'ru' ? '' : `_${lang.toUpperCase()}`}.pptx`;

// Макет листа и словарь перевода на языке. Пути — явные: сборщик кладёт
// в отдельный кусок только то, что здесь названо.
// names — названия стран на языке (import_gdp.py --translate).
const LOADERS = {
  en: () => Promise.all([
    import('../data/sheet_en/layout.json'),
    import('../data/sheet_en/translation.json'),
    import('../data/countries_en/names.json'),
  ]),
  fr: () => Promise.all([
    import('../data/sheet_fr/layout.json'),
    import('../data/sheet_fr/translation.json'),
    import('../data/countries_fr/names.json'),
  ]),
};
const loaded = new Map();
export const loadLanguage = (lang) => {
  if (!LOADERS[lang]) return Promise.reject(new Error(`нет языка ${lang}`));
  if (!loaded.has(lang)) {
    const bundle = LOADERS[lang]().then(([layout, translation, names]) => ({
      layout: layout.default || layout,
      translation: translation.default || translation,
      names: names.default || names,
    }));
    // сбой загрузки не запоминается: следующее переключение попробует снова
    bundle.catch(() => loaded.delete(lang));
    loaded.set(lang, bundle);
  }
  return loaded.get(lang);
};

// Контент страны на языке — перевод её данных (scripts/import_gdp.py,
// раздел «перевод»): src/data/countries_<язык>/<КОД>.json, по куску на
// страну. Нет файла — null: лист остаётся с русскими данными.
const COUNTRY_LOADERS = {
  en: (code) => import(`../data/countries_en/${code}.json`),
  fr: (code) => import(`../data/countries_fr/${code}.json`),
};
const loadedCountries = new Map();
export const loadCountryLanguage = (lang, code) => {
  const key = `${lang}/${code}`;
  if (!COUNTRY_LOADERS[lang]) return Promise.resolve(null);
  if (!loadedCountries.has(key)) {
    loadedCountries.set(key, COUNTRY_LOADERS[lang](code)
      .then((data) => data.default || data)
      .catch(() => null));
  }
  return loadedCountries.get(key);
};

// Страна с названием на языке листа (список в шапке, имена файлов);
// names — из loadLanguage, нет перевода — русское.
export const localizeName = (country, names) => (names && names[country.code]
  ? { ...country, name: names[country.code] }
  : country);

// Карта инфраструктуры с подписями на языке листа: public/africa_infra_<язык>
// (scripts/import_infra.py, список стран — src/data/infra_maps.json). Нет
// карты на языке — остаётся русская.
// Пропорции — у каждой карты свои (infra_maps.json, aspect): английский
// атлас нарисован под рамку слайда, его холст уже и выше русского.
// Так же карта «Цифровой экономики»: public/africa_digit_<язык>
// (scripts/import_digit.py, список — src/data/digit_maps.json).
const MAP_SETS = [
  { id: INFRA_MAP_ID, folder: 'africa_infra', list: infraMaps },
  { id: DIGITAL_MAP_ID, folder: 'africa_digit', list: digitMaps },
];
export const localizeMaps = (content, lang, code) => MAP_SETS.reduce((current, { id, folder, list }) => {
  const image = current?.images?.[id];
  if (!image || !(list[lang] || []).includes(code)) return current;
  const url = `${process.env.PUBLIC_URL || ''}/${folder}_${lang}/${code}.png`;
  const aspect = (list.aspect?.[lang] || {})[code];
  return {
    ...current,
    images: { ...current.images, [id]: { ...image, url, ...(aspect ? { aspect } : {}) } },
  };
}, content);

// Карта инфраструктуры на слайде — свой атлас (africa_infra/slide, с
// 2026-10-22): рамка карты на слайде своих пропорций, не как на дашборде.
// Нет карты слайда на языке листа — русская карта слайда, но если у
// дашборда карта на этом языке есть, лучше она (подписи важнее рамки:
// обрезку под рамку всё равно делает coverCrop). Нет и русской — как было.
export const slideMapImage = (image, lang, code) => {
  const slide = infraMaps.slide || {};
  if (!image) return image;
  const localized = lang !== 'ru' && (image.url || '').includes(`/africa_infra_${lang}/`);
  let own = null;
  if ((slide[lang] || []).includes(code)) own = lang;
  else if (!localized && (slide.ru || []).includes(code)) own = 'ru';
  if (!own) return image;
  const folder = own === 'ru' ? 'africa_infra_slide' : `africa_infra_slide_${own}`;
  const aspect = (slide.aspect?.[own] || {})[code];
  return {
    ...image,
    url: `${process.env.PUBLIC_URL || ''}/${folder}/${code}.png`,
    ...(aspect ? { aspect } : {}),
  };
};

// Надписи интерфейса вокруг листа.
const UI = {
  title: { ru: 'Мини-бриф по стране', en: 'Country mini-brief', fr: 'Mini-fiche pays' },
  sheet: { ru: 'Дашборд', en: 'Dashboard', fr: 'Tableau de bord' },
  slide: { ru: 'Слайд', en: 'Slide', fr: 'Diapositive' },
  atlas: { ru: 'Атлас', en: 'Atlas', fr: 'Atlas' },
  page: { ru: 'Лист', en: 'Sheet', fr: 'Feuille' },
  country: { ru: 'Страна', en: 'Country', fr: 'Pays' },
  search: { ru: 'Поиск страны…', en: 'Search country…', fr: 'Rechercher un pays…' },
  nothing: { ru: 'Ничего не найдено', en: 'No matches', fr: 'Aucun résultat' },
  note: { ru: 'Заметка', en: 'Notes', fr: 'Notes' },
  download: { ru: 'Скачать PPTX', en: 'Download PPTX', fr: 'Télécharger le PPTX' },
  busy: { ru: 'Собираю…', en: 'Building…', fr: 'Génération…' },
  failed: { ru: 'Не удалось собрать файл', en: 'Could not build the file', fr: 'Échec de la génération du fichier' },
  fileSuffix: { ru: 'лист', en: 'sheet', fr: 'feuille' },
  // меню «Скачать ▾» (ExportButton)
  downloadPdf: { ru: 'Скачать PDF', en: 'Download PDF', fr: 'Télécharger le PDF' },
  menuOne: { ru: 'Эта страна', en: 'This country', fr: 'Ce pays' },
  menuPdfHint: {
    ru: 'векторный PDF без окна печати',
    en: 'vector PDF without a print dialog',
    fr: 'PDF vectoriel sans boîte de dialogue d’impression',
  },
  menuCountry: { ru: 'Страна на 3 языках – zip', en: 'Country in 3 languages – zip', fr: 'Pays en 3 langues – zip' },
  menuAll: { ru: 'Всё – zip', en: 'Everything – zip', fr: 'Tout – zip' },
  menuAllHint: {
    ru: 'папка на страну · RU · ENG · FR · слайд · ~15 мин',
    en: 'a folder per country · RU · ENG · FR · slide · ~15 min',
    fr: 'un dossier par pays · RU · ENG · FR · diapositive · ~15 min',
  },
  // «Все страны – один PPTX»: все страны на языке экрана в формате вкладки,
  // одной презентацией, раздел на страну (exportAll.js, exportAllOne)
  menuAllOne: { ru: 'Все страны – один PPTX', en: 'All countries – one PPTX', fr: 'Tous les pays – un PPTX' },
  menuAllOneHint: { ru: 'раздел на страну', en: 'a section per country', fr: 'une section par pays' },
  menuAllOne3: {
    ru: 'Все страны – один PPTX с листом 3',
    en: 'All countries – one PPTX with sheet 3',
    fr: 'Tous les pays – un PPTX avec la feuille 3',
  },
  allOneSheet3Suffix: { ru: 'с_листом_3', en: 'with_sheet_3', fr: 'avec_feuille_3' },
  allOneBusy: { ru: 'Страны: {done} из {total}', en: 'Countries: {done} of {total}', fr: 'Pays : {done} sur {total}' },
  allOneEmpty: { ru: 'Ни одна страна не собралась', en: 'No country could be built', fr: 'Aucun pays n’a pu être généré' },
  tocTitle: { ru: 'Содержание', en: 'Contents', fr: 'Sommaire' },
  tocBack: { ru: 'К содержанию ↑', en: 'Back to contents ↑', fr: 'Retour au sommaire ↑' },
  allOneFailed: { ru: 'Не вошли: {names}', en: 'Left out: {names}', fr: 'Non inclus : {names}' },
  // «Скачать страну»: эта страна в формате вкладки на RU, ENG и FR, одним zip
  downloadCountry: { ru: 'Скачать страну', en: 'Download country', fr: 'Télécharger le pays' },
  countryTitle: {
    ru: '{name} на трёх языках – RU, ENG, FR – {format}, один zip',
    en: '{name} in three languages – RU, ENG, FR – {format}, one zip',
    fr: '{name} en trois langues – RU, ENG, FR – {format}, un zip',
  },
  countryBusy: { ru: 'Языки: {done} из {total}', en: 'Languages: {done} of {total}', fr: 'Langues : {done} sur {total}' },
  // «Скачать всё»: все страны на языке экрана в формате вкладки, одним zip
  downloadAll: { ru: 'Скачать всё', en: 'Download all', fr: 'Tout télécharger' },
  allTitle: {
    ru: 'Все страны на этом языке – {format}, один zip',
    en: 'All countries in this language – {format}, one zip',
    fr: 'Tous les pays dans cette langue – {format}, un zip',
  },
  allBusy: { ru: 'Архив: {done} из {total}', en: 'Archive: {done} of {total}', fr: 'Archive : {done} sur {total}' },
  allStop: { ru: 'Нажмите, чтобы остановить', en: 'Click to stop', fr: 'Cliquez pour arrêter' },
  allName: { ru: 'Все_страны', en: 'All_countries', fr: 'Tous_les_pays' },
  allFailed: {
    ru: 'Не выгрузились {count} – список в errors.txt в архиве',
    en: '{count} failed – see errors.txt in the archive',
    fr: '{count} en échec – voir errors.txt dans l’archive',
  },
  // страна без контента: на месте имени — название страны
  empty: {
    ru: 'У страны «{name}» контент ещё не заполнен – показан каркас листа.',
    en: 'No content for «{name}» yet – showing the sheet frame.',
    fr: 'Pas encore de contenu pour « {name} » – affichage du gabarit de la feuille.',
  },
};

export const ui = (lang, key, values = {}) => {
  const entry = UI[key];
  const text = entry ? (entry[lang] ?? entry.en ?? entry.ru) : key;
  return text.replace(/\{(\w+)\}/g, (match, name) => (name in values ? values[name] : match));
};

// --- шаблонные тексты в контенте страны -----------------------------------

const CYRILLIC = /[А-Яа-яЁё]/;

const runText = (run) => (run && typeof run === 'object' ? run.t ?? '' : String(run ?? ''));

// Прогоны абзаца контента: строка — один прогон, {runs} — с оформлением.
const runsOf = (paragraph) => {
  if (paragraph === null || paragraph === undefined) return null;
  if (typeof paragraph === 'string') return [paragraph];
  if (!Array.isArray(paragraph) && Array.isArray(paragraph.runs)) return paragraph.runs;
  return Array.isArray(paragraph) ? paragraph : [paragraph];
};

const plainOf = (runs) => runs.map(runText).join('');

// Объекты шаблона по id для страницы страны: свой лист 1 и вариант листа 3 —
// те, что рисует лист (sheetOf).
const templateElements = (layout, country) => {
  const map = new Map();
  // лист 3 пока выключен (2026-10-23)
  [1, 2 /* , 3 */].forEach((page) => {
    (sheetOf(layout, page, country)?.elements || []).forEach((element) => {
      map.set(element.id, element);
    });
  });
  return map;
};

// Оформление прогона без текста (кегль, цвет, ссылка) или null.
const styleOf = (run) => {
  if (!run || typeof run !== 'object') return null;
  const { t, ...style } = run;
  return Object.keys(style).length ? style : null;
};

const isStyled = (runs) => runs.some((run) => styleOf(run));

// Оформление из контента только повторяет шаблон: каждое свойство прогона
// есть с тем же значением у какого-то прогона шаблонного абзаца. Тогда
// английский абзац шаблона годится как есть, со своим оформлением.
const repeatsTemplate = (runs, ruRuns) => runs.every((run) => {
  const style = styleOf(run);
  return !style || Object.entries(style).every(([key, value]) => ruRuns
    .some((templateRun) => templateRun && templateRun[key] === value));
});

// Текст одной строкой в том же виде, что абзац контента: массив прогонов
// (так абзацы хранит импорт и ждёт выгрузка) или {runs}. Оформление первого
// прогона контента сохраняется: импорт ужимает кегль, чтобы текст страны
// влез в блок, и английская строка должна быть того же кегля.
const asParagraph = (paragraph, text) => {
  const style = styleOf((runsOf(paragraph) || []).find(styleOf));
  const run = style ? { ...style, t: text } : text;
  if (Array.isArray(paragraph)) return [run];
  if (paragraph && typeof paragraph === 'object') return { ...paragraph, runs: [run] };
  return run;
};

// Прогоны текста разного оформления (маркер «● » крупнее названий в карточке
// порта): одной строкой такой абзац не собрать — все названия встали бы
// кеглем маркера.
const multiStyled = (runs) => new Set(runs
  .filter((run) => runText(run).trim())
  .map((run) => JSON.stringify(styleOf(run)))).size > 1;

const withRuns = (paragraph, runs) => (Array.isArray(paragraph) ? runs : { ...paragraph, runs });

// Перевод по прогонам: каждый русский прогон — по словарю, пробелы по краям
// остаются. Не переводится хоть один — undefined (абзац остаётся русским).
const runwise = (paragraph, runs, lookup) => {
  const next = runs.map((run) => {
    const text = runText(run);
    const core = text.trim();
    if (!CYRILLIC.test(core)) return run;
    const english = lookup(core);
    if (english === undefined) return undefined;
    const value = text.replace(core, english);
    return run && typeof run === 'object' ? { ...run, t: value } : value;
  });
  return next.includes(undefined) ? undefined : withRuns(paragraph, next);
};

// Английский абзац шаблона на месте абзаца контента: прогоны совпали
// по числу — текст ложится по прогонам (оформление из контента остаётся),
// иначе — одной строкой, а абзац с прогонами разного оформления — по
// прогонам (runwise).
const englishParagraph = (paragraph, runs, ruRuns, enRuns, lookup) => {
  if (runs.length === ruRuns.length) {
    return withRuns(paragraph, runs.map((run, i) => (run && typeof run === 'object'
      ? { ...run, t: enRuns[i]?.t ?? '' }
      : enRuns[i]?.t ?? '')));
  }
  if (multiStyled(runs)) return runwise(paragraph, runs, lookup);
  return asParagraph(paragraph, plainOf(enRuns));
};

// Словарь «русский абзац шаблона → английский» без разметки: так абзац
// выглядит в макете (прогоны подряд, переносы строк не хранятся). Подписи
// с годом («Основные инвесторы в 2024 г.») ищутся и с другим годом: импорт
// ставит в них год данных страны, перевод получает тот же год. labels —
// подписи из контента, которых нет в шаблоне, но они из того же набора
// («Введено» рядом с шаблонным «Введена»).
const YEAR = /\b(19|20)\d{2}\b/g;
const MARK = '';
const withoutYears = (text) => text.replace(YEAR, '#');
const plainDictionaries = new WeakMap();
const plainDictionary = (translation) => {
  if (!plainDictionaries.has(translation)) {
    const exact = new Map();
    const byYear = new Map();
    Object.entries({ ...translation.paragraphs, ...translation.labels }).forEach(([ru, en]) => {
      const key = ru.replace(/<\/?\d+>/g, '').replace(/<br\/>/g, '').trim();
      const value = en.replace(/<\/?\d+>/g, '').replace(/\s*<br\/>\s*/g, ' ').trim();
      exact.set(key, value);
      const years = key.match(YEAR) || [];
      // год переносится, только если в переводе он стоит ровно столько же раз
      if (years.length && years.every((year) => value.split(year).length - 1
        === key.split(year).length - 1)) {
        byYear.set(withoutYears(key), { years, value });
      }
    });
    plainDictionaries.set(translation, {
      get: (plain) => {
        if (exact.has(plain)) return exact.get(plain);
        const entry = byYear.get(withoutYears(plain));
        if (!entry) return undefined;
        const years = plain.match(YEAR);
        let value = entry.value;
        // через метки: год шаблона мог совпасть с годом страны в другом месте
        entry.years.forEach((year, index) => { value = value.split(year).join(`${MARK}${index}${MARK}`); });
        return value.replace(new RegExp(`${MARK}(\\d+)${MARK}`, 'g'), (match, index) => years[Number(index)]);
      },
    });
  }
  return plainDictionaries.get(translation);
};

// Значения (место «52-е», число с единицей) — данные, даже если совпали
// с шаблоном: иначе в колонке мест одно стало бы «52nd» среди «11-е».
// Длинный абзац с цифрой в начале («5 дек. 2026 г. – президентские выборы»)
// — уже не значение. Исключение — подпись года («2024 г.», «2017-18 г.»):
// она переводится у всех стран одинаково.
const VALUE = /^[+\-−]?\d/;
const VALUE_MAX = 15;
const YEAR_LABEL = /^(19|20)\d{2}(\s*[-–/]\s*((19|20)?\d{2}))?\s*(гг?\.)?$/;
const isValue = (plain) => VALUE.test(plain) && plain.length <= VALUE_MAX && !YEAR_LABEL.test(plain);

// Блок: объект листа вместе с соседями того же ряда — карточки портов
// и аэропортов, названия культур, плитки показателей (p2-port_1_card,
// p2-port_2_card → p2-port_N_card). Язык решается для блока целиком.
const blockOf = (id) => id.replace(/_\d+(?=_|#|$)/g, '_N');

// Место абзаца — блок и номер абзаца. Подпись — место, где у всех стран
// стоит переводимый текст («Фактический лидер», «Следующие выборы»,
// «Статус: …»). Остальные места — данные страны («Пришел к власти через
// конкурентные выборы» есть в словаре, но у других стран на том же месте
// «через военный переворот» — его в словаре нет).
const labelSlots = new WeakMap();
const labelSlotsOf = (countries, dictionary) => {
  if (!countries) return null;
  if (!labelSlots.has(countries)) {
    const data = new Set();
    const seen = new Set();
    countries.forEach((country) => {
      Object.entries(country.text || {}).forEach(([id, value]) => {
        (Array.isArray(value) ? value : [value]).forEach((paragraph, index) => {
          const runs = runsOf(paragraph);
          if (!runs) return;
          const plain = plainOf(runs).trim();
          if (!CYRILLIC.test(plain)) return;
          const slot = `${blockOf(id)}|${index}`;
          seen.add(slot);
          if (isValue(plain) || dictionary.get(plain) === undefined) data.add(slot);
        });
      });
    });
    labelSlots.set(countries, new Set([...seen].filter((slot) => !data.has(slot))));
  }
  return labelSlots.get(countries);
};

// Абзац контента, который целиком повторяет русский шаблон, на английском
// листе становится английским:
//   1. тот же абзац того же объекта — простой текст снимается (null:
//      остаётся абзац английского шаблона со своим оформлением), прогоны
//      с оформлением из контента получают английский текст;
//   2. другой абзац того же объекта (у страны абзацев больше или меньше) —
//      его английский текст;
//   3. абзац шаблона в другом месте листа («Источник: МВФ», «млн чел.») —
//      по словарю перевода.
// Абзацы с данными страны (свои цифры, факты) не совпадают с шаблоном
// и остаются русскими: контент пока не переводился. Совпавший абзац на месте
// данных (не подписи) возвращается к русскому, если в блоке остались
// русские данные (localizeContent): иначе в списке один пункт английский
// среди русских. Возвращает переведённые абзацы, номера таких абзацев
// и есть ли в объекте русские данные.
const localizeText = (value, ruParagraphs, enParagraphs, dictionary, lookup, isLabel, explicit) => {
  const paragraphs = Array.isArray(value) ? value : [value];
  // пробелы по краям не в счёт: «Проект 1. » в шаблоне и «Проект 1.» у страны
  const ruPlain = (ruParagraphs || []).map((paragraph) => plainOf(paragraph.runs || []).trim());
  let russian = false;
  const data = [];
  const next = paragraphs.map((paragraph, index) => {
    const runs = runsOf(paragraph);
    if (!runs) return paragraph;
    const plain = plainOf(runs).trim();
    if (!CYRILLIC.test(plain)) return paragraph;
    let english;
    if (!isValue(plain)) {
      const same = ruPlain[index] === plain ? index : ruPlain.indexOf(plain);
      if (same !== -1 && enParagraphs?.[same]) {
        const ruRuns = ruParagraphs[same].runs || [];
        english = !explicit && same === index && (!isStyled(runs) || repeatsTemplate(runs, ruRuns))
          ? null
          : englishParagraph(paragraph, runs, ruRuns, enParagraphs[same].runs || [], lookup);
      } else {
        const text = dictionary.get(plain);
        if (text !== undefined) {
          english = multiStyled(runs) ? runwise(paragraph, runs, lookup) : asParagraph(paragraph, text);
        }
      }
    }
    if (english === undefined) {
      russian = true;
      return paragraph;
    }
    if (!isLabel(index)) data.push(index);
    return english;
  });
  return { paragraphs, next, data, russian };
};

// Подписи диаграммы — по словарю перевода, только если переводятся все
// видимые русские подписи графика: наполовину английская легенда хуже
// русской. Категории скрытой оси (график железных дорог: в категории
// название страны) не видны и не в счёт.
const chartLabel = (translation, value) => {
  if (typeof value !== 'string' || !CYRILLIC.test(value)) return value;
  const charts = { ...translation.labels, ...translation.charts };
  if (charts[value] !== undefined) return charts[value];
  const paragraph = (translation.paragraphs || {})[value.replace(/\n/g, '<br/>')];
  return paragraph !== undefined && !/<\d+>/.test(paragraph) ? paragraph.replace(/<br\/>/g, '\n') : undefined;
};

const ROUND_CHARTS = new Set(['pie', 'doughnut']);
const categoriesHidden = (template) => Boolean(template
  && !ROUND_CHARTS.has(template.kind) && template.axis?.catVisible === false);

// Заглушка treemap без данных (SheetChart, exportPptx) — на языке листа.
export const TREEMAP_EMPTY = 'Нет отраслевых данных';

const localizeChart = (chart, translation, template) => {
  if (!chart || typeof chart !== 'object') return chart;
  if (chart.nodes && !chart.emptyLabel) {
    const empty = chartLabel(translation, TREEMAP_EMPTY);
    if (empty !== undefined && empty !== TREEMAP_EMPTY) chart = { ...chart, emptyLabel: empty };
  }
  const labels = [
    ...(categoriesHidden(template) ? [] : chart.categories || []),
    ...(chart.series || []).map((series) => series.name),
    ...(chart.nodes || []).flatMap((node) => node.path || []),
  ].filter((value) => typeof value === 'string' && CYRILLIC.test(value));
  if (!labels.length || labels.some((value) => chartLabel(translation, value) === undefined)) return chart;
  const label = (value) => chartLabel(translation, value) ?? value;
  return {
    ...chart,
    ...(chart.categories ? { categories: chart.categories.map(label) } : {}),
    ...(chart.series ? { series: chart.series.map((series) => ({ ...series, name: label(series.name) })) } : {}),
    // ячейки treemap: путь «группа → ячейка»
    ...(chart.nodes ? {
      nodes: chart.nodes.map((node) => (node.path ? { ...node, path: node.path.map(label) } : node)),
    } : {}),
  };
};

// countries — все страны (COUNTRIES): по ним видно, какие места абзацев —
// подписи (labelSlotsOf). explicit — без null: английский текст пишется
// в абзац явно. Так нужно слайду: его фигуры берут контент дашборда, а их
// собственный шаблонный текст — образец другой страны (Танзании).
export const localizeContent = (content, country, ruLayout, english, countries,
  { explicit = false } = {}) => {
  if (!content || !english) return content;
  const ru = templateElements(ruLayout, country);
  const en = templateElements(english.layout, country);
  const dictionary = plainDictionary(english.translation);
  // прогон абзаца — по словарю абзацев или подписей диаграмм («Раст. продукты»)
  const lookup = (text) => {
    const found = dictionary.get(text);
    return found !== undefined ? found : chartLabel(english.translation, text);
  };
  const labels = labelSlotsOf(countries, dictionary);

  const local = {};
  const russianBlocks = new Set();
  Object.entries(content.text || {}).forEach(([id, value]) => {
    const block = blockOf(id);
    // без списка стран всё совпавшее считается подписью
    const isLabel = (index) => !labels || labels.has(`${block}|${index}`);
    local[id] = localizeText(value, ru.get(id)?.text?.paragraphs,
      en.get(id)?.text?.paragraphs, dictionary, lookup, isLabel, explicit);
    if (local[id].russian) russianBlocks.add(block);
  });

  const text = {};
  Object.entries(local).forEach(([id, { paragraphs, next, data }]) => {
    const keep = russianBlocks.has(blockOf(id)) ? new Set(data) : new Set();
    const result = next.map((paragraph, index) => (keep.has(index) ? paragraphs[index] : paragraph));
    text[id] = result.some((paragraph, index) => paragraph !== paragraphs[index])
      ? result : content.text[id];
  });

  const charts = {};
  Object.entries(content.charts || {}).forEach(([id, chart]) => {
    charts[id] = localizeChart(chart, english.translation, ru.get(id)?.chart);
  });
  return { ...content, text, charts };
};
