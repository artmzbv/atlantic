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
import { exportSheet } from './exportPptx';
import { exportSlide, slideFileName } from './exportSlide';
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
      if (view === 'slide') {
        zip.file(slideFileName(country), await exportSlide(country, content));
      } else {
        zip.file(sheetFileName(country, lang), await exportSheet({ ...country, ...content }, templateUrl(lang)));
      }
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
