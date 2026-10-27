// «Скачать всё»: все страны на языке экрана в формате вкладки — листы
// дашборда или слайды — одним zip. Файл каждой страны тот же, что дала бы
// её кнопка «Скачать PPTX»: контент собирается так же, как для экрана
// (countryContent.js), с правками из браузера, имена файлов те же.
// Страны идут по очереди: так выгрузка не забирает всю память и показывает,
// сколько готово. Сбой одной страны не останавливает остальные — список
// таких стран ложится в архив файлом errors.txt.

import JSZip from 'jszip';
import { COUNTRIES } from '../data/countries';
import { screenContent } from './countryContent';
import { loadEdits } from './edits';
import { SHEET3_PAGES, exportSheet } from './exportPptx';
import { exportSlide, slideFileName } from './exportSlide';
import { createMerger } from './mergePptx';
import {
  LANGS, loadCountryLanguage, loadLanguage, localizeName, sheetFileName, templateUrl, ui,
} from './lang';
import { loadSlideLanguage, slideLanguage, withSlideLanguage } from './slideLang';

// Имя архива: «Все_страны_лист.zip», «All_countries_slide_EN.zip».
export const allFileName = (view, lang) => {
  const format = view === 'slide' ? (lang === 'ru' ? 'слайд' : 'slide') : ui(lang, 'fileSuffix');
  return `${ui(lang, 'allName')}_${format}${lang === 'ru' ? '' : `_${lang.toUpperCase()}`}.zip`;
};

// Страны, которые попадут в архив: у страны без контента был бы только каркас.
export const exportableCountries = (countries) => countries.filter((country) => country.hasContent);

// Есть ли у страны карточки проектов листа 3: без них импорт ставит две
// пустые карточки «Проект N.», и такой лист в выгрузку не идёт.
const hasProjectCards = (content) => Object.entries(content.tables || {})
  .some(([id, table]) => /^p3-pr_\d+_table$/.test(id)
    && ((table?.name || '').trim() || (table?.values || []).some((value) => String(value ?? '').trim())));

// Файл одной страны на языке экрана — тот же, что дала бы её кнопка
// «Скачать PPTX». bundle — словарь языка (loadLanguage) или null для RU.
// pages — листы дашборда, если нужны не обычные (с листом 3; страна без
// карточек проектов выходит без него).
const countryFile = async ({
  view, lang, bundle, country, countries, pages,
}) => {
  // язык слайда — модульный: переключили язык посреди выгрузки —
  // дальше файлы были бы на другом языке
  if (view === 'slide' && slideLanguage().lang !== lang) throw new Error(`язык сменился на ${slideLanguage().lang}`);
  const translated = lang === 'ru' ? null : await loadCountryLanguage(lang, country.code);
  const content = screenContent({
    country,
    edits: loadEdits(country.code),
    lang,
    bundle,
    translated,
    countries,
    explicit: view === 'slide',
  });
  if (view !== 'slide') {
    return exportSheet({ ...country, ...content }, templateUrl(lang),
      pages && hasProjectCards(content) ? { pages } : {});
  }
  const file = await exportSlide(country, content);
  // exportSlide берёт шаблоны языка между await: сменили язык посреди
  // страны — слайд вышел бы наполовину на другом языке
  if (slideLanguage().lang !== lang) throw new Error(`язык сменился на ${slideLanguage().lang}`);
  return file;
};

// view — 'sheet' или 'slide'; lang — язык, которым нарисован экран (на нём
// же стоят шаблоны слайда, slideLang.js); onProgress(done, total);
// isStopped() — нажали «остановить»: тогда null.
export const exportAll = async ({
  view, lang, countries, onProgress, isStopped,
}) => {
  const bundle = lang === 'ru' ? null : await loadLanguage(lang);
  const list = exportableCountries(countries);
  const zip = new JSZip();
  const failed = [];
  for (let index = 0; index < list.length; index += 1) {
    if (isStopped()) return null;
    onProgress(index, list.length);
    const country = list[index];
    try {
      const name = view === 'slide' ? slideFileName(country) : sheetFileName(country, lang);
      zip.file(name, await countryFile({
        view, lang, bundle, country, countries,
      }));
    } catch (error) {
      failed.push(`${country.name}: ${error.message}`);
    }
  }
  onProgress(list.length, list.length);
  if (failed.length) zip.file('errors.txt', failed.join('\r\n'));
  // PPTX уже сжат: архив только складывает файлы
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  return { blob, failed };
};

// Имя общего файла: «Все_страны_лист.pptx», «All_countries_slide_EN.pptx»;
// с листом 3 – «Все_страны_лист_с_листом_3.pptx».
export const allOneFileName = (view, lang, withSheet3 = false) => allFileName(view, lang)
  .replace(/\.zip$/, `${withSheet3 ? `_${ui(lang, 'allOneSheet3Suffix')}` : ''}.pptx`);

// «Все страны – один PPTX»: тот же обход, что у exportAll, но файл страны
// не кладётся в zip, а сразу дописывается в общую презентацию
// (mergePptx.js) — раздел PowerPoint на страну, название на языке экрана.
// Фигур за краем листа (запаркованных альтернатив шаблона) в общем файле
// нет; первый слайд — оглавление со ссылками на страны (решения автора,
// 2026-10-23).
// Лист и слайд в одном файле не сходятся (размер слайда у презентации
// один), поэтому формат — как на открытой вкладке. Страна, которая не
// собралась, пропускается: её название уходит в failed.
// withSheet3 — дашборд с листом 3 (карточки проектов): на экране лист 3
// выключен, а в общий файл его можно взять (просьба автора, 2026-10-26).
export const exportAllOne = async ({
  view, lang, countries, onProgress, isStopped, withSheet3 = false,
}) => {
  const pages = withSheet3 && view !== 'slide' ? SHEET3_PAGES : null;
  const bundle = lang === 'ru' ? null : await loadLanguage(lang);
  // по алфавиту языка файла: оглавление французского файла не должно идти
  // в русском порядке («Afrique du Sud» в конце)
  const list = [...exportableCountries(countries)]
    .sort((a, b) => a.name.localeCompare(b.name, lang));
  const failed = [];
  let reason = '';
  let merger = null;
  for (let index = 0; index < list.length; index += 1) {
    if (isStopped()) return null;
    onProgress(index, list.length);
    const country = list[index];
    try {
      const file = await countryFile({
        view, lang, bundle, country, countries, pages,
      });
      if (merger) await merger.append(file, { sectionName: country.name });
      else merger = await createMerger(file, { sectionName: country.name, offSlide: true });
    } catch (error) {
      console.error(country.name, error);
      failed.push(country.name);
      reason = reason || error.message;
    }
  }
  onProgress(list.length, list.length);
  if (!merger) throw new Error(`${ui(lang, 'allOneEmpty')} (${reason})`);
  if (isStopped()) return null;
  const tag = { ru: 'ru-RU', en: 'en-US', fr: 'fr-FR' }[lang] || 'ru-RU';
  // «К содержанию ↑» в шапке страницы (решение автора, 2026-10-23): у листа
  // — на верхнем поле над картой, у слайда — в тёмной панели
  const back = view === 'slide'
    ? { color: 'FFFFFF', right: 0.9625, top: 0.035 }
    : { color: '595959', right: 0.9525, top: 0.016 };
  const { file } = await merger.finish({
    sections: true,
    toc: { title: ui(lang, 'tocTitle'), lang: tag },
    back: { ...back, text: ui(lang, 'tocBack'), size: 10, lang: tag },
  });
  // сборку zip тоже можно остановить: файл тогда не скачивается
  if (isStopped()) return null;
  return { blob: file, failed };
};

// Имя архива страны: «Мадагаскар_лист_RU_EN_FR.zip» — на языке экрана.
export const countryFileName = (view, lang, name) => {
  const format = view === 'slide' ? (lang === 'ru' ? 'слайд' : 'slide') : ui(lang, 'fileSuffix');
  return `${name}_${format}_${LANGS.map((item) => item.toUpperCase()).join('_')}.zip`;
};

// «Скачать страну»: одна страна в формате вкладки на всех языках (RU, EN,
// FR) одним zip. Контент каждого языка — как на экране этого языка
// (countryContent.js), название страны и имя файла — на нём же; слайд
// выгружается с языком слайда, поставленным на время выгрузки.
export const exportCountry = async ({
  view, country, countries, onProgress,
}) => {
  const zip = new JSZip();
  const failed = [];
  for (let index = 0; index < LANGS.length; index += 1) {
    const lang = LANGS[index];
    onProgress(index, LANGS.length);
    try {
      const bundle = lang === 'ru' ? null : await loadLanguage(lang);
      const translated = lang === 'ru' ? null : await loadCountryLanguage(lang, country.code);
      const named = localizeName(country, bundle && bundle.names);
      const content = screenContent({
        country,
        edits: loadEdits(country.code),
        lang,
        bundle,
        translated,
        countries,
        explicit: view === 'slide',
      });
      if (view === 'slide') {
        const slide = lang === 'ru' ? null : await loadSlideLanguage(lang);
        await withSlideLanguage(lang, bundle, slide, async () => {
          zip.file(slideFileName(named), await exportSlide(named, content));
        });
      } else {
        zip.file(sheetFileName(named, lang), await exportSheet({ ...country, ...content }, templateUrl(lang)));
      }
    } catch (error) {
      failed.push(`${lang.toUpperCase()}: ${error.message}`);
    }
  }
  onProgress(LANGS.length, LANGS.length);
  if (failed.length) zip.file('errors.txt', failed.join('\r\n'));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  return { blob, failed };
};

// «Всё»: все страны × все языки × дашборд и слайд одним zip, папка на
// страну («Лесото/Лесото_слайд.pptx», «Лесото/Lesotho_slide_EN.pptx»…). Страны и их названия — русские из справочника,
// на каждом языке — свои (на экране список может быть уже на другом языке).
export const everythingFileName = (lang) => `${ui(lang, 'allName')}_${LANGS.map((item) => item.toUpperCase()).join('_')}.zip`;

export const exportEverything = async ({ onProgress, isStopped }) => {
  const list = exportableCountries(COUNTRIES);
  // только слайды: дашборды в «Всё» не входят (решение автора, 2026-10-19)
  const views = ['slide'];
  const total = list.length * LANGS.length * views.length;
  const zip = new JSZip();
  const failed = [];
  let done = 0;
  for (const lang of LANGS) {
    const bundle = lang === 'ru' ? null : await loadLanguage(lang);
    const slide = lang === 'ru' ? null : await loadSlideLanguage(lang);
    for (const view of views) {
      for (const country of list) {
        // папка на страну (русское название): в ней слайд на всех языках
        const folder = country.name;
        if (isStopped()) return null;
        onProgress(done, total);
        try {
          const translated = lang === 'ru' ? null : await loadCountryLanguage(lang, country.code);
          const named = localizeName(country, bundle && bundle.names);
          const content = screenContent({
            country,
            edits: loadEdits(country.code),
            lang,
            bundle,
            translated,
            countries: COUNTRIES,
            explicit: view === 'slide',
          });
          if (view === 'slide') {
            await withSlideLanguage(lang, bundle, slide, async () => {
              zip.file(`${folder}/${slideFileName(named)}`, await exportSlide(named, content));
            });
          } else {
            zip.file(`${folder}/${sheetFileName(named, lang)}`,
              await exportSheet({ ...country, ...content }, templateUrl(lang)));
          }
        } catch (error) {
          failed.push(`${country.name} · ${lang.toUpperCase()} · ${ui(lang, view)}: ${error.message}`);
        }
        done += 1;
      }
    }
  }
  onProgress(total, total);
  if (failed.length) zip.file('errors.txt', failed.join('\r\n'));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  return { blob, failed };
};

export const saveBlob = (blob, fileName) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
