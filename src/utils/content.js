import { hasLabels, labelColorOn } from './sheetChart';
import { LABEL_TABLES } from './constants/constants';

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

  // Абзац приходит массивом прогонов, а если контенту нужно поменять и его
  // оформление — объектом {runs, bullet, marginLeft}. Так описание
  // энергосектора получает маркеры, которых в шаблоне нет. spaceAfter —
  // отбивка после абзаца (ж/д у стран без своих данных, slideContent.js).
  const properties = !Array.isArray(replacement) && replacement.runs
    ? {
      bullet: replacement.bullet,
      marginLeft: replacement.marginLeft ?? paragraph.marginLeft,
      ...(replacement.align ? { align: replacement.align } : {}),
      ...(replacement.spaceAfter !== undefined ? { spaceAfter: replacement.spaceAfter } : {}),
    }
    : null;
  const source = properties ? replacement.runs : replacement;

  const runs = Array.isArray(source) ? source : [source];
  return {
    ...paragraph,
    ...(properties || {}),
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
  // Абзацев больше, чем в шаблоне, — дописываются стилем последнего:
  // так описание энергосектора ложится в правую колонку любым числом
  // абзацев. Правило то же в обеих выгрузках.
  // false — абзац шаблона снимается: у комментария на слайде образец из
  // нескольких абзацев, а текст страны — один (slideContent.js).
  const last = text.paragraphs[text.paragraphs.length - 1];
  return {
    ...text,
    paragraphs: [
      ...text.paragraphs.map((paragraph, index) => {
        if (paragraphs[index] === false) return null;
        return index < paragraphs.length && paragraphs[index] !== null
          ? applyParagraph(paragraph, paragraphs[index])
          : paragraph;
      }).filter(Boolean),
      ...paragraphs.slice(text.paragraphs.length).filter((extra) => extra !== false)
        .map((extra) => (extra !== null ? applyParagraph(last, extra) : last)),
    ],
  };
};

// Кегль подписей категорий из данных: у Экваториальной Гвинеи на слайде
// «Экваториальная» в 5 pt не влезает в столбец воды (slideContent.js).
// Правило то же в выгрузке (exportPptx.js, setCategoryFont).
const categoryFont = (axis, size) => (axis && size
  ? { ...axis, catFont: { ...(axis.catFont || {}), sz: size } }
  : axis);

const applyChart = (chart, replacement) => {
  if (!chart || !replacement) return chart;

  if (chart.kind === 'treemap') {
    // emptyLabel – подпись диаграммы без данных.
    return {
      ...chart,
      nodes: replacement.nodes || chart.nodes,
      econSharePrecision: replacement.econSharePrecision ?? chart.econSharePrecision,
      ...(replacement.emptyLabel ? { emptyLabel: replacement.emptyLabel } : {}),
    };
  }

  if (!replacement.series) {
    return {
      ...chart,
      valNumFmt: replacement.valNumFmt ?? chart.valNumFmt,
      valUnit: replacement.valUnit ?? chart.valUnit,
      // максимум шкалы страна тоже может задать сама: у сельского
      // хозяйства шаблонная ось зафиксирована под цифры Мадагаскара
      valMax: replacement.valMax ?? chart.valMax,
      valMin: replacement.valMin ?? chart.valMin,
      valCeiling: replacement.valCeiling ?? chart.valCeiling,
      valHeadroom: replacement.valHeadroom ?? chart.valHeadroom,
      labelNumFmt: replacement.labelNumFmt ?? chart.labelNumFmt,
      keepLabelOffsets: replacement.keepLabelOffsets ?? chart.keepLabelOffsets,
      pieLabelPosition: replacement.pieLabelPosition ?? chart.pieLabelPosition,
      rankChars: replacement.rankChars ?? chart.rankChars,
      fullCategoryLabels: replacement.fullCategoryLabels ?? chart.fullCategoryLabels,
      categories: replacement.categories || chart.categories,
    };
  }

  // Ряды страны заменяют шаблонные целиком: если их меньше, лишние
  // шаблонные не рисуются (в структуре генерации остаются только
  // ненулевые источники). Цвет при этом идёт из данных — он закреплён
  // за источником, а не за местом ряда в шаблоне.
  const shifted = replacement.series.length !== chart.series.length;
  // Показ подписей в шаблоне расставлен по рядам вручную (у нулевых их нет).
  // Когда состав рядов меняется, эта разметка относится уже к другим
  // источникам, поэтому берётся у первого ряда с подписями, а цвет текста
  // считается от заливки — иначе часть значений пропадает с полосы.
  const labelSource = shifted
    ? chart.series.find((series) => hasLabels(series.labels))?.labels
    : null;

  return {
    ...chart,
    // valAuto — ось без границы шаблона (график слайда из дашборда, где
    // ось автоматическая: slideContent.js)
    axis: categoryFont(
      chart.axis ? { ...chart.axis,
        ...(replacement.valAuto ? { valMax: undefined } : {}),
        ...(replacement.lockValMin ? { lockValMin: true } : {}),
        ...(replacement.valDispUnit !== undefined ? { valDispUnit: replacement.valDispUnit } : {}),
      } : chart.axis,
      replacement.catSize
    ),
    ...(replacement.secondaryValNumFmt && chart.axis2
      ? { axis2: { ...chart.axis2, valFormat: replacement.secondaryValNumFmt } } : {}),
    valAuto: replacement.valAuto ?? chart.valAuto,
    ...(replacement.keepAuthoredGrowthLabels ? { keepAuthoredGrowthLabels: true } : {}),
    // записи легенды, удалённые в шаблоне, привязаны к номерам его рядов;
    // у страны на этих местах стоят свои ряды — легенда показывает все
    // рамка и кегль легенды тоже могут прийти из данных (половинное
    // сельское хозяйство на слайде: агро-легенда в одну строку, 5 pt)
    legend: chart.legend ? {
      ...chart.legend,
      deleted: [],
      ...(replacement.legendBox ? { box: replacement.legendBox } : {}),
      ...(replacement.legendPpt ? { ppt: replacement.legendPpt } : {}),
      ...(replacement.legendColumnWidths ? { columnWidths: replacement.legendColumnWidths } : {}),
      ...(replacement.legendSize ? { font: { ...chart.legend.font, sz: replacement.legendSize } } : {}),
    } : chart.legend,
    valNumFmt: replacement.valNumFmt ?? chart.valNumFmt,
    // шаг оси страна задаёт вместе с данными: суммы у стран разного порядка
    valUnit: replacement.valUnit ?? chart.valUnit,
    // максимум шкалы — тоже: у сельского хозяйства шаблонная ось
    // зафиксирована под цифры Мадагаскара
    valMax: replacement.valMax ?? chart.valMax,
    valMin: replacement.valMin ?? chart.valMin,
    // потолок шкалы и длина меток мест — по ним считается запас справа
    valCeiling: replacement.valCeiling ?? chart.valCeiling,
    valHeadroom: replacement.valHeadroom ?? chart.valHeadroom,
    // у авторской круговой из запаркованного блока подписи расставлены
    // руками: веб ставит их туда же, а не на окружность
    keepLabelOffsets: replacement.keepLabelOffsets ?? chart.keepLabelOffsets,
    pieLabelPosition: replacement.pieLabelPosition ?? chart.pieLabelPosition,
    labelNumFmt: replacement.labelNumFmt ?? chart.labelNumFmt,
    segmentLabelPadding: replacement.segmentLabelPadding ?? chart.segmentLabelPadding,
    rankChars: replacement.rankChars ?? chart.rankChars,
    fullCategoryLabels: replacement.fullCategoryLabels ?? chart.fullCategoryLabels,
    categoryTitles: replacement.categoryTitles ?? chart.categoryTitles,
    categoryLabelInset: replacement.categoryLabelInset ?? chart.categoryLabelInset,
    categories: replacement.categories || chart.categories,
    // одноуровневые категории вместо пар шаблона (сельское хозяйство
    // в половинном блоке слайда): внешних групп и их разделителей нет
    ...(replacement.flatCategories ? { categoriesOuter: null } : {}),
    // Рамка области построения из данных — только у графиков альтернатив,
    // у которых в шаблоне её нет (PowerPoint раскладывает их сам, а вебу
    // нужна рамка). У остальных графиков в данных её нет — берётся шаблон.
    plot: replacement.plot ?? chart.plot,
    // подписи категорий жирным (номера; импорт Сан-Томе, slideContent.js)
    ...(replacement.boldCats ? { boldCats: replacement.boldCats } : {}),
    series: replacement.series.map((next, index) => {
      const sourceIndex = Number.isInteger(next.sourceSeriesIndex) ? next.sourceSeriesIndex
        : Number.isInteger(next.cloneSourceSeriesIndex) ? next.cloneSourceSeriesIndex : index;
      const base = chart.series[sourceIndex] || chart.series[index] || chart.series[0] || {};
      const color = next.color ?? base.color;
      const source = labelSource
        ? { ...labelSource, font: { ...labelSource.font, color: labelColorOn(color) }, points: {} }
        : base.labels;
      // формат подписей страна может задать сама: у мелких долей шаблонные
      // десятые давали бы «0,0%» на каждой полосе
      let labels = source && replacement.labelNumFmt
        ? { ...source, numFmt: replacement.labelNumFmt }
        : source;
      const rowLabelSize = replacement.rowLabelSize ?? replacement.resourceRowsFont;
      if (labels && rowLabelSize) labels = { ...labels, font: { ...labels.font, sz: rowLabelSize } };
      // Точечные правки подписей тоже приходят из данных: у стека дорог
      // сегмент мельче порога остаётся без подписи. Точечные правки шаблона
      // при этом замещаются целиком — они расставлены под цифры Мадагаскара.
      if (labels && next.labels?.points !== undefined) {
        labels = { ...labels, points: next.labels.points };
      }
      return {
        ...base,
        name: next.name ?? base.name,
        values: next.values ?? base.values,
        color,
        // Заливка отдельных точек тоже может прийти из данных: у графика
        // доступа к воде столбец страны выделен цветом, а его место
        // зависит от значения, тогда как в шаблоне цвет прибит к позиции.
        // При сдвинутом составе рядов шаблонные точки не наследуются:
        // они относятся к другим рядам (у Южного Судана пять продуктов,
        // и «Ямс» красился перекрашенной точкой шаблонного «Маниока»).
        // Правило то же в обеих выгрузках.
        points: next.points ?? (shifted ? undefined : base.points),
        labels,
      };
    }),
  };
};

const applyImage = (image, replacement) => (
  replacement ? { ...(image || {}), ...replacement } : image
);

// Карточка проекта: name — название в первой (слитой) строке таблицы,
// values — значения второй ячейки следующих строк; колонка подписей
// остаётся шаблонной. Стиль — от первого прогона ячейки. cols
// переопределяет ширины колонок — так таблица единственного проекта
// растягивается во всю страницу. Правило то же в обеих выгрузках.
const cellBaseSize = (cell) => {
  // базовый кегль ячейки: первый прогон с размером — то же правило
  // в модели усадки импорта и в обеих выгрузках
  for (const paragraph of (cell.text?.paragraphs || [])) {
    for (const run of (paragraph.runs || [])) {
      if (run.sz) return run.sz;
    }
  }
  return 16;
};

const replaceCellText = (cell, value, scale) => {
  if (!cell.text) return cell;
  const paragraphs = cell.text.paragraphs || [];
  const first = paragraphs[0] || { runs: [] };
  const run = first.runs?.[0] || {};
  const sized = scale
    ? { sz: Math.round(cellBaseSize(cell) * scale * 10) / 10 } : {};
  return {
    ...cell,
    text: {
      ...cell.text,
      paragraphs: [{ ...first, runs: [{ ...run, t: value, ...sized }] }],
    },
  };
};

// Усадка кегля всей карточки: высота слота — приоритет, и когда текст
// страны не влезает, масштаб (из импорта) ужимает и значения, и колонку
// подписей. Правило то же в обеих выгрузках.
const scaleCellText = (cell, scale) => {
  if (!cell.text || !scale) return cell;
  return {
    ...cell,
    text: {
      ...cell.text,
      paragraphs: (cell.text.paragraphs || []).map((paragraph) => ({
        ...paragraph,
        runs: (paragraph.runs || []).map((run) => ({
          ...run,
          sz: Math.round((run.sz || cellBaseSize(cell)) * scale * 10) / 10,
        })),
      })),
    },
  };
};

const applyTable = (table, replacement) => {
  if (!table || !replacement) return table;
  // cells: таблица, где страна меняет обе колонки (острова и доля
  // населения у островных государств). Ячейка без значения остаётся
  // шаблонной. Правило то же в fill_template.py и exportPptx.js.
  if (replacement.cells) {
    // dropRows: строки шаблона, которых у страны нет (у Маврикия два
    // острова из четырёх) — они снимаются целиком, иначе под данными
    // висят пустые линейки. Правило то же в обеих выгрузках.
    const drop = new Set(replacement.dropRows || []);
    return {
      ...table,
      rowHeights: replacement.rowHeights || table.rowHeights,
      rows: table.rows.filter((row, rowIndex) => !drop.has(rowIndex))
        .map((row, rowIndex) => {
        const cells = replacement.cells[rowIndex];
        if (!cells) return row;
        return {
          ...row,
          cells: row.cells.map((cell, cellIndex) => (
            cells[cellIndex] === undefined || cells[cellIndex] === null
              ? cell
              : replaceCellText(cell, cells[cellIndex], replacement.cellScales?.[rowIndex]?.[cellIndex] ?? replacement.scale)
          )),
        };
      }),
    };
  }
  const values = replacement.values || [];
  const scale = replacement.scale;
  // строка-название есть только у карточек нового образца
  const offset = replacement.name === undefined ? 0 : 1;
  return {
    ...table,
    cols: replacement.cols || table.cols,
    // высоты строк из импорта: один источник для веба и обеих выгрузок
    rowHeights: replacement.rowHeights || table.rowHeights,
    rows: table.rows.map((row, index) => {
      if (offset && index === 0) {
        return {
          ...row,
          cells: row.cells.map((cell, cellIndex) => (
            cellIndex === 0
              ? replaceCellText(cell, replacement.name, scale)
              : cell
          )),
        };
      }
      const value = values[index - offset];
      if (value === undefined || row.cells.length < 2) return row;
      return {
        ...row,
        cells: row.cells.map((cell, cellIndex) => (
          cellIndex === 0
            ? scaleCellText(cell, scale)
            : replaceCellText(cell, value, scale)
        )),
      };
    }),
  };
};

// Один объект макета + контент страны → объект, готовый к отрисовке.
export const applyContent = (element, content) => {
  if (!content) return element;

  const text = content.text?.[element.id];
  const chart = content.charts?.[element.id];
  const image = content.images?.[element.id];
  const table = content.tables?.[element.id];
  const textStyle = content.templateTextStyles?.[element.id];
  // Рамка блока из данных страны: примечание о железных дорогах у страны
  // без своих ж/д встаёт на место длины. Правило то же в обеих выгрузках.
  const box = content.templateBoxes?.[element.id] || content.boxes?.[element.id];
  if (text === undefined && chart === undefined && image === undefined
    && table === undefined && !box && !textStyle) return element;

  // Явная пустота (null): данных для диаграммы у страны нет, и шаблонные
  // цифры показывать нельзя — даже у страны шаблона (железные дороги
  // Мадагаскара). Правило то же в обеих выгрузках.
  if (chart === null && element.kind === 'chart') return blankElement(element);

  return {
    ...element,
    box: box || element.box,
    text: applyText(textStyle ? { ...element.text, ...textStyle } : element.text, text),
    chart: applyChart(element.chart, chart),
    image: applyImage(element.image, image),
    table: applyTable(element.table, table),
  };
};

// Есть ли у страны своё содержимое для этого блока.
export const hasContentFor = (element, content) =>
  content?.text?.[element.id] !== undefined
  || content?.charts?.[element.id] !== undefined
  || content?.images?.[element.id] !== undefined
  || content?.tables?.[element.id] !== undefined
  // рамка из данных — тоже контент: запаркованная альтернатива
  // (ports_alt) переезжает на место блока именно рамкой
  || content?.boxes?.[element.id] !== undefined;

// Лист страны без контента: каркас остаётся, содержимое — пустые блоки.
// Тексты, цифры, диаграммы и карты Мадагаскара не показываются: чужие данные
// на чужом листе читались бы как настоящие.
export const blankElement = (element) => {
  if (element.structural) return element;

  // карточка проекта: колонка с названиями строк остаётся, значения пустеют
  if (element.kind === 'table' && LABEL_TABLES.has(element.id) && element.table) {
    return {
      ...element,
      table: {
        ...element.table,
        rows: element.table.rows.map((row) => ({
          ...row,
          cells: row.cells.map((cell, index) => (index === 0 || !cell.text ? cell : {
            ...cell,
            text: {
              ...cell.text,
              paragraphs: (cell.text.paragraphs || []).map((paragraph) => ({
                ...paragraph,
                runs: (paragraph.runs || []).map((run) => ({ ...run, t: '' })),
              })),
            },
          })),
        })),
      },
    };
  }

  if (element.kind === 'chart' || element.kind === 'image' || element.kind === 'table') {
    return {
      ...element, blank: true, chart: undefined, image: undefined, table: undefined,
    };
  }

  if (element.text) {
    // от текстового блока остаётся только место под него
    return { ...element, blank: true, text: undefined };
  }

  // выноски диаграмм, стрелки, маркеры легенды — оформление чужих данных
  return null;
};

// Лист страницы для страны: лист 1 и лист 2 — свой слайд страны, если он
// есть в шаблоне (метки sheet1_<ISO> – Гамбия, sheet2_<ISO> – Эритрея, см.
// extract_layout.py); лист 3 — вариант по числу карточек проектов
// (выбирает импорт; лист 3 пока выключен, 2026-10-23).
export const sheetOf = (layout, page, country) => {
  const own = country?.code && (page === 1 || page === 2)
    && layout[`sheet${page}Variants`]?.[country.code];
  if (own) return own;
  // if (page === 3 && layout.sheet3Variants) {
  //   return layout.sheet3Variants[String(country?.sheet3)]
  //     || layout.sheets.find((item) => item.index === 3);
  // }
  return layout.sheets.find((item) => item.index === page);
};

// Собирает контент страны: ручные значения перекрывают вычисленные из данных.
export const buildContent = (country, bindings) => {
  if (!country) return null;

  const computed = bindings ? bindings(country.data || {}) : {};
  return {
    text: { ...computed.text, ...country.text },
    charts: { ...computed.charts, ...country.charts },
    images: { ...computed.images, ...country.images },
    boxes: { ...computed.boxes, ...country.boxes },
    // значения строк таблиц карточек проектов
    tables: { ...computed.tables, ...country.tables },
    // блоки, снятые с листа целиком (пустые места диаграмм под примечанием
    // о железных дорогах) — и в вебе, и в выгрузках
    hidden: [...(computed.hidden || []), ...(country.hidden || [])],
  };
};
