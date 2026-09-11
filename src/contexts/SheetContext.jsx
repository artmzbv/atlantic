import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { COUNTRIES, getCountry } from '../data/countries';
import bindings from '../data/bindings';
import { buildContent } from '../utils/content';
import { loadEdits, saveEdits, clearEdits } from '../utils/edits';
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

  const value = useMemo(() => {
    const country = getCountry(code);
    const base = buildContent(country, bindings);

    return {
      countries: COUNTRIES,
      country,
      edits,
      // правки — последний слой: их видит и лист, и выгрузка PPTX
      content: {
        text: { ...base.text, ...edits },
        charts: base.charts,
        images: base.images,
        boxes: base.boxes,
        hidden: base.hidden,
        tables: base.tables,
      },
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
    };
  }, [code, page, isEditing, selectedId, edits, updateText, resetElement, resetAll]);

  return <SheetContext.Provider value={value}>{children}</SheetContext.Provider>;
};

export const useSheet = () => useContext(SheetContext);
