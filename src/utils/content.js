// Подстановка контента страны в макет листа.
//
// Порядок разрешения значения — от частного к общему:
//   1. ручное переопределение в файле страны (text/charts);
//   2. значение из данных (bindings — формула по датасету страны);
//   3. то, что лежит в самом шаблоне (контент Мадагаскара из PPTX).
//
// Стили при подстановке не трогаются: заменяется только текст прогонов
// и данные рядов, поэтому лист остаётся точной копией оригинала.

// Текст прогонов абзаца заменяется по позициям. Строка вместо массива —
// весь абзац одним прогоном (стиль берётся у первого).
const applyRun = (run, replacement) => {
  const value = replacement && typeof replacement === 'object'
    ? replacement
    : { t: replacement };
  return {
    ...run,
    ...value,
    t: value.t ?? '',
  };
};

const applyParagraph = (paragraph, replacement) => {
  if (replacement === undefined || replacement === null) return paragraph;

  const runs = Array.isArray(replacement) ? replacement : [replacement];
  return {
    ...paragraph,
    runs: paragraph.runs
      .map((run, index) => (index < runs.length ? applyRun(run, runs[index]) : null))
      .filter(Boolean)
      // текста больше, чем прогонов в шаблоне — добавляем стилем первого
      .concat(
        runs.slice(paragraph.runs.length).map((value) => applyRun(paragraph.runs[0], value))
      ),
  };
};

const applyText = (text, replacement) => {
  if (!text || replacement === undefined) return text;

  // строка — заменяем весь блок одним абзацем
  const paragraphs = Array.isArray(replacement) ? replacement : [replacement];

  // Абзацы, для которых замены нет, остаются как в шаблоне — так же
  // ведёт себя выгрузка в PPTX. Иначе достаточно подставить число в первый
  // абзац, чтобы из блока пропала подпись единиц измерения во втором.
  return {
    ...text,
    paragraphs: text.paragraphs.map((paragraph, index) => (
      index < paragraphs.length && paragraphs[index] !== null
        ? applyParagraph(paragraph, paragraphs[index])
        : paragraph
    )),
  };
};

const applyChart = (chart, replacement) => {
  if (!chart || !replacement) return chart;

  if (chart.kind === 'treemap') {
    return { ...chart, nodes: replacement.nodes || chart.nodes };
  }

  return {
    ...chart,
    categories: replacement.categories || chart.categories,
    series: chart.series.map((series, index) => {
      const next = replacement.series?.[index];
      if (!next) return series;
      return {
        ...series,
        name: next.name ?? series.name,
        values: next.values ?? series.values,
      };
    }),
  };
};

const applyImage = (image, replacement) => (
  replacement ? { ...(image || {}), ...replacement } : image
);

// Один объект макета + контент страны → объект, готовый к отрисовке.
export const applyContent = (element, content) => {
  if (!content) return element;

  const text = content.text?.[element.id];
  const chart = content.charts?.[element.id];
  const image = content.images?.[element.id];
  if (text === undefined && chart === undefined && image === undefined) return element;

  return {
    ...element,
    text: applyText(element.text, text),
    chart: applyChart(element.chart, chart),
    image: applyImage(element.image, image),
  };
};

// Есть ли у страны своё содержимое для этого блока.
export const hasContentFor = (element, content) =>
  content?.text?.[element.id] !== undefined
  || content?.charts?.[element.id] !== undefined
  || content?.images?.[element.id] !== undefined;

// Лист страны без контента: каркас остаётся, содержимое — пустые блоки.
// Тексты, цифры, диаграммы и карты Мадагаскара не показываются: чужие данные
// на чужом листе читались бы как настоящие.
export const blankElement = (element) => {
  if (element.structural) return element;

  if (element.kind === 'chart' || element.kind === 'image') {
    return { ...element, blank: true, chart: undefined, image: undefined };
  }

  if (element.text) {
    // от текстового блока остаётся только место под него
    return { ...element, blank: true, text: undefined };
  }

  // выноски диаграмм, стрелки, маркеры легенды — оформление чужих данных
  return null;
};

// Собирает контент страны: ручные значения перекрывают вычисленные из данных.
export const buildContent = (country, bindings) => {
  if (!country) return null;

  const computed = bindings ? bindings(country.data || {}) : {};
  return {
    text: { ...computed.text, ...country.text },
    charts: { ...computed.charts, ...country.charts },
    images: { ...computed.images, ...country.images },
  };
};
