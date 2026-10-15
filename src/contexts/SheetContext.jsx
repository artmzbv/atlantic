import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { COUNTRIES, getCountry } from '../data/countries';
import bindings from '../data/bindings';
import ruLayout from '../data/sheet/layout.json';
import { buildContent } from '../utils/content';
import { loadEdits, saveEdits, clearEdits } from '../utils/edits';
import {
  loadLanguage, localizeContent, readLang, saveLang,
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

  // правки — последний слой: их видит и лист, и выгрузка PPTX
  const content = useMemo(() => {
    const base = buildContent(country, bindings);
    return {
      text: { ...base.text, ...edits },
      charts: base.charts,
      images: base.images,
      boxes: base.boxes,
      hidden: base.hidden,
      tables: base.tables,
    };
  }, [country, edits]);

  // Лист дашборда на выбранном языке: макет и контент, где шаблонные
  // абзацы английские. Слайд берёт русский content — он пока не переведён.
  // макет и словарь языка листа; у русского — null (свой макет, без перевода)
  const localSheet = lang === 'ru' ? null : bundles[lang] || null;
  const sheetLayout = localSheet ? localSheet.layout : ruLayout;
  const sheetContent = useMemo(
    () => (localSheet
      ? localizeContent(content, country, ruLayout, localSheet, COUNTRIES)
      : content),
    [content, country, localSheet]
  );
  // Слайду английский текст нужен явно, без null («оставить шаблон»):
  // шаблонный текст его фигур — образец другой страны (lang.js, explicit).
  const slideSource = useMemo(
    () => (localSheet
      ? localizeContent(content, country, ruLayout, localSheet, COUNTRIES, { explicit: true })
      : content),
    [content, country, localSheet]
  );
  // модули слайда считают раскладку на уровне модуля — язык им ставится
  // до отрисовки слайда и до выгрузки (slideLang.js)
  setSlideLanguage(localSheet ? lang : 'ru', localSheet, localSheet && localSheet.slide);

  const value = useMemo(() => ({
    countries: COUNTRIES,
    country,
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
    isEditing,
    selectedId,
    setCountry: setCode,
    setPage,
    setIsEditing,
    setSelectedId,
    updateText,
    resetElement,
    resetAll,
  }), [country, content, sheetContent, sheetLayout, slideSource, lang, localSheet, setLang,
    page, isEditing, selectedId, edits, updateText, resetElement, resetAll]);

  return <SheetContext.Provider value={value}>{children}</SheetContext.Provider>;
};

export const useSheet = () => useContext(SheetContext);
