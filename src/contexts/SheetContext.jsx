import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { COUNTRIES, getCountry } from '../data/countries';
import ruLayout from '../data/sheet/layout.json';
import { baseContent, translatedCountry } from '../utils/countryContent';
import { loadEdits, saveEdits, clearEdits } from '../utils/edits';
import {
  loadCountryLanguage, loadLanguage, localizeContent, localizeMaps, localizeName, readLang,
  saveLang,
} from '../utils/lang';
import { loadSlideLanguage, setSlideLanguage } from '../utils/slideLang';
import { DEFAULT_COUNTRY } from '../utils/constants/constants';

const SheetContext = createContext(null);

// Состояние листа: страна, страница, режим правки и сами правки.
// Контент собирается из данных страны, расчётных привязок и правок,
// сделанных в дашборде — в таком порядке, от общего к частному.
export const SheetProvider = ({ children }) => {
  const [code, setCode] = useState(DEFAULT_COUNTRY);
  const [page, setPage] = useState(1);
  const [isEditing, setIsEditing] = useState(false);
  // печать в PDF: на время печати App рисует все листы в натуральную величину
  const [printing, setPrinting] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [edits, setEdits] = useState(() => loadEdits(DEFAULT_COUNTRY));
  // Язык листа (utils/lang.js). Макеты дашборда и слайда на другом языке
  // приходят отдельным куском: пока он грузится, всё остаётся русским.
  const [lang, setLangState] = useState(readLang);
  const [bundles, setBundles] = useState({});

  useEffect(() => {
    if (lang === 'ru' || bundles[lang]) return undefined;
    let alive = true;
    Promise.all([loadLanguage(lang), loadSlideLanguage(lang)])
      .then(([bundle, slide]) => {
        if (alive) setBundles((current) => ({ ...current, [lang]: { ...bundle, slide } }));
      })
      .catch(() => { if (alive) setLangState('ru'); });
    return () => { alive = false; };
  }, [lang, bundles]);

  const setLang = useCallback((next) => {
    saveLang(next);
    setLangState(next);
  }, []);

  // У каждой страны свой набор правок.
  useEffect(() => {
    setEdits(loadEdits(code));
    setSelectedId(null);
  }, [code]);

  const updateText = useCallback((id, paragraphs) => {
    setEdits((current) => {
      const next = { ...current, [id]: paragraphs };
      saveEdits(code, next);
      return next;
    });
  }, [code]);

  // Сброс блока: правка удаляется, возвращается исходное значение.
  const resetElement = useCallback((id) => {
    setEdits((current) => {
      const next = { ...current };
      delete next[id];
      saveEdits(code, next);
      return next;
    });
  }, [code]);

  const resetAll = useCallback(() => {
    clearEdits(code);
    setEdits({});
  }, [code]);

  const country = useMemo(() => getCountry(code), [code]);

  // Данные страны на языке листа (countries_<язык>, перевод import_gdp.py):
  // пока грузятся или их нет — русские.
  const [translated, setTranslated] = useState({});
  const translatedKey = `${lang}/${code}`;
  useEffect(() => {
    if (lang === 'ru' || translatedKey in translated) return undefined;
    let alive = true;
    loadCountryLanguage(lang, code).then((data) => {
      if (alive) setTranslated((current) => ({ ...current, [translatedKey]: data }));
    });
    return () => { alive = false; };
  }, [lang, code, translatedKey, translated]);

  // правки — последний слой: их видит и лист, и выгрузка PPTX
  // (countryContent.js — то же собирает «Скачать всё» для всех стран)
  // русский контент — его правит редактор
  const content = useMemo(() => baseContent(country, edits), [country, edits]);

  // Лист дашборда на выбранном языке: макет и контент, где данные страны
  // переведены, а шаблонные абзацы перевёл словарь шаблона.
  // макет и словарь языка листа; у русского — null (свой макет, без перевода)
  const localSheet = lang === 'ru' ? null : bundles[lang] || null;
  const sheetLayout = localSheet ? localSheet.layout : ruLayout;
  const localData = localSheet ? translated[translatedKey] : null;
  const localContent = useMemo(() => localizeMaps(localData
    ? baseContent(translatedCountry(country, localData), edits)
    : content, lang, code), [localData, edits, country, content, lang, code]);
  const sheetContent = useMemo(
    () => (localSheet
      ? localizeContent(localContent, country, ruLayout, localSheet, COUNTRIES)
      : content),
    [content, localContent, country, localSheet]
  );
  // Слайду английский текст нужен явно, без null («оставить шаблон»):
  // шаблонный текст его фигур — образец другой страны (lang.js, explicit).
  const slideSource = useMemo(
    () => (localSheet
      ? localizeContent(localContent, country, ruLayout, localSheet, COUNTRIES, { explicit: true })
      : content),
    [content, localContent, country, localSheet]
  );
  // Названия стран на языке листа — для списка стран, имён файлов и
  // надписей. Сама страна (country) остаётся русской: из неё правки
  // сохраняются в русский файл страны (edits.js, toCountryFile).
  const names = localSheet ? localSheet.names : null;
  const countries = useMemo(
    () => (names ? COUNTRIES.map((item) => localizeName(item, names)) : COUNTRIES),
    [names]
  );
  const countryName = localizeName(country, names).name;

  // модули слайда считают раскладку на уровне модуля — язык им ставится
  // до отрисовки слайда и до выгрузки (slideLang.js)
  setSlideLanguage(localSheet ? lang : 'ru', localSheet, localSheet && localSheet.slide);

  const value = useMemo(() => ({
    countries,
    country,
    countryName,
    edits,
    content,
    sheetContent,
    sheetLayout,
    slideSource,
    // язык, выбранный кнопкой, и язык, которым лист уже нарисован
    lang,
    sheetLang: localSheet ? lang : 'ru',
    setLang,
    page,
    printing,
    setPrinting,
    isEditing,
    selectedId,
    setCountry: setCode,
    setPage,
    setIsEditing,
    setSelectedId,
    updateText,
    resetElement,
    resetAll,
  }), [countries, country, countryName, content, sheetContent, sheetLayout, slideSource, lang,
    localSheet, setLang,
    page, printing, isEditing, selectedId, edits, updateText, resetElement, resetAll]);

  return <SheetContext.Provider value={value}>{children}</SheetContext.Provider>;
};

export const useSheet = () => useContext(SheetContext);
