import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { COUNTRIES, getCountry } from '../data/countries';
import { TEMPLATES, resolveTemplate } from '../utils/templates';
import { prepareTemplateContent } from '../utils/templateContent';
import { baseContent } from '../utils/countryContent';
import { loadEdits, saveEdits, clearEdits } from '../utils/edits';
import { DEFAULT_COUNTRY } from '../utils/constants/constants';

const SheetContext = createContext(null);

// Состояние листа: страна, страница, режим правки и сами правки.
// Контент собирается из данных страны, расчётных привязок и правок,
// сделанных в дашборде – в таком порядке, от общего к частному.
export const SheetProvider = ({ children }) => {
  const [code, setCode] = useState(DEFAULT_COUNTRY);
  const [page, setPage] = useState(1);
  const [templateId, setTemplateId] = useState(TEMPLATES[0].id);
  const [isEditing, setIsEditing] = useState(false);
  // выгрузка PDF: на это время App рисует все листы в натуральную величину
  const [printing, setPrinting] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [edits, setEdits] = useState(() => loadEdits(DEFAULT_COUNTRY));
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

  const content = useMemo(() => baseContent(country, edits), [country, edits]);
  const countries = COUNTRIES;
  const countryName = country.name;
  const activeTemplate = resolveTemplate(templateId);
  const sheetLayout = activeTemplate.layout;
  const sheetContent = useMemo(() => prepareTemplateContent(country, content, sheetLayout),
    [country, content, sheetLayout]);
  const slideSource = content;

  const value = useMemo(() => ({
    countries,
    country,
    countryName,
    edits,
    content,
    sheetContent,
    sheetLayout,
    slideSource,
    templateId: activeTemplate.id,
    setTemplateId,
    templates: TEMPLATES,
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
  }), [countries, country, countryName, content, sheetContent, sheetLayout, slideSource, activeTemplate.id,
    page, printing, isEditing, selectedId, edits, updateText, resetElement, resetAll]);

  return <SheetContext.Provider value={value}>{children}</SheetContext.Provider>;
};

export const useSheet = () => useContext(SheetContext);
