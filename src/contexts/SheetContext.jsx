import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { COUNTRIES } from '../data/countries';
import { TEMPLATES, resolveTemplate } from '../utils/templates';
import { prepareTemplateContent } from '../utils/templateContent';
import { baseContent } from '../utils/countryContent';
import { worldMapContent } from '../utils/worldMap';
import { applyFdiRow } from '../utils/liveFdi';
import { applyDebtBrief } from '../utils/liveDebt';
import { loadEdits, saveEdits, clearEdits } from '../utils/edits';
import { DEFAULT_COUNTRY } from '../utils/constants/constants';

const SheetContext = createContext(null);
const originalCountries = new Map(COUNTRIES.map(country => [country.code, country]));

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
  const worldMapViews = useRef({});
  const [edits, setEdits] = useState(() => loadEdits(DEFAULT_COUNTRY));
  const [debtSnapshot, storeDebtSnapshot] = useState(null);
  const [tradeRows, storeTradeRows] = useState(new Map());
  const [fdiSnapshot, storeFdiSnapshot] = useState(null);
  const setFdiSnapshot = useCallback(({ rows, version }) => {
    if (!Array.isArray(rows) || !version) return;
    storeFdiSnapshot(previous => previous?.version === version ? previous : {
      version, rows: new Map(rows.map(row => [row.code, row])),
    });
  }, []);
  const setTradeRows = useCallback(rows => {
    storeTradeRows(new Map(rows.map(row => [row.code, row])));
  }, []);
  const setDebtSnapshot = useCallback(({ scope, rows, updatedAt }) => {
    if (!Array.isArray(scope) || !scope.length || !Array.isArray(rows)) return;
    storeDebtSnapshot(current => {
      const signature = JSON.stringify(scope);
      if (current?.signature === signature && current.updatedAt === updatedAt && current.count === rows.length) return current;
      const briefs = new Map(rows.filter(row => row.brief?.data?.debt_source_sheet === 'debt')
        .map(row => [row.code, row.brief]));
      return { scope, signature, updatedAt, count: rows.length, briefs };
    });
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

  const countries = useMemo(() => {
    const current = !debtSnapshot ? COUNTRIES : debtSnapshot.scope.map(identity => {
      const base = originalCountries.get(identity.code) || {
        text: {}, charts: {}, images: {}, tables: {}, boxes: {}, hidden: [], sheet3: 2, hasContent: false,
      };
      const country = { ...base, ...identity, data: { ...base.data, ...identity } };
      return applyDebtBrief(country, debtSnapshot.briefs.get(country.code));
    });
    return current.map(base => {
      const country = applyFdiRow(base, fdiSnapshot?.rows.get(base.code));
      const update = tradeRows.get(country.code);
      if (!update) return country;
      const charts = { ...country.charts, ...update.charts };
      for (const [id, chart] of Object.entries(update.charts)) if (chart === null) delete charts[id];
      return { ...country, hasContent: true, charts, text: { ...country.text, ...update.text },
        data: { ...country.data, ...update.data } };
    });
  }, [debtSnapshot, tradeRows, fdiSnapshot]);
  const country = useMemo(() => countries.find(item => item.code === code) || countries[0], [countries, code]);

  const content = useMemo(() => baseContent(country, edits), [country, edits]);
  const countryName = country.name;
  const activeTemplate = resolveTemplate(templateId);
  const sheetLayout = activeTemplate.layout;
  const sheetContent = useMemo(() => prepareTemplateContent(country, worldMapContent(content, country, sheetLayout), sheetLayout),
    [country, content, sheetLayout]);
  const slideSource = content;

  const value = useMemo(() => ({
    countries,
    country,
    countryName,
    edits,
    content,
    sheetContent,
    worldMapViews,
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
    setDebtSnapshot,
    setTradeRows,
    setFdiSnapshot,
    setPage,
    setIsEditing,
    setSelectedId,
    updateText,
    resetElement,
    resetAll,
  }), [countries, country, countryName, content, sheetContent, sheetLayout, slideSource, activeTemplate.id,
    page, printing, isEditing, selectedId, edits, updateText, resetElement, resetAll, setDebtSnapshot, setTradeRows, setFdiSnapshot]);

  return <SheetContext.Provider value={value}>{children}</SheetContext.Provider>;
};

export const useSheet = () => useContext(SheetContext);
