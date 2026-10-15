// «Скачать всё»: все страны на языке экрана в формате вкладки — листы
// дашборда или слайды — одним zip. Файл каждой страны тот же, что дала бы
// её кнопка «Скачать PPTX»: контент собирается так же, как для экрана
// (countryContent.js), с правками из браузера, имена файлов те же.
// Страны идут по очереди: так выгрузка не забирает всю память и показывает,
// сколько готово. Сбой одной страны не останавливает остальные — список
// таких стран ложится в архив файлом errors.txt.

import JSZip from 'jszip';
import { screenContent } from './countryContent';
import { loadEdits } from './edits';
import { exportSheet } from './exportPptx';
import { exportSlide, slideFileName } from './exportSlide';
import {
  loadCountryLanguage, loadLanguage, sheetFileName, templateUrl, ui,
} from './lang';
import { slideLanguage } from './slideLang';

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
