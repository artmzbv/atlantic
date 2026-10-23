"""Выгрузка листа страны в PPTX: исходный файл заполняется как шаблон.

Оформление, мастер-слайды, картинки и стили остаются нетронутыми — меняются
только тексты прогонов и данные диаграмм. Ровно та же модель контента,
по которой рисуется веб-версия, поэтому лист и выгрузка не расходятся.

Запуск:
    python scripts/fill_template.py SYC
    python scripts/fill_template.py SYC --out "Сейшелы_лист.pptx"
"""
import argparse
import copy
import io
import functools
import json
import math
import os
import posixpath
import re
import shutil

import strip_slides
import sys
import tempfile
import zipfile

from lxml import etree
from pptx import Presentation
from pptx.opc.constants import RELATIONSHIP_TYPE as RT

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from extract_layout import A, C, CX, MC, P, R, ROOT, make_id, xfrm_of  # noqa: E402
import template_fixes  # noqa: E402

TEMPLATE = os.path.join(ROOT, 'template_ru.pptx')

# Карточки проектов на листе «Сотрудничество с Россией»: первая колонка
# таблицы — разметка, остаётся у всех стран (LABEL_TABLES в constants.js).
LABEL_TABLES_RE = re.compile(r'^p3-pr_\d+_table$')


class _LabelTables:
    """Слоты обнаруживаются по конвенции: pr_<N>_table."""

    def __contains__(self, ident):
        return bool(LABEL_TABLES_RE.match(ident or ''))


LABEL_TABLES = _LabelTables()
COUNTRIES_DIR = os.path.join(ROOT, 'src', 'data', 'countries')
MAPS_DIR = os.path.join(ROOT, 'public', 'africa_map')
INFRA_DIR = os.path.join(ROOT, 'public', 'africa_infra')
DIGIT_DIR = os.path.join(ROOT, 'public', 'africa_digit')
# Пропорции холстов карт: под них вписывается объект картинки на листе.
# Те же значения — infraAspect и digitAspect в src/data/bindings.js.
# Инфраструктура: атлас QGIS, холст 2468×2952 — выше слота блока,
# поэтому карта вписывается по высоте.
INFRA_CANVAS_RATIO = 2468 / 2952
# Цифровая экономика: альбомный холст 3507×2480.
DIGIT_CANVAS_RATIO = 3507 / 2480
# у своей карты страны — её пропорции (src/data/digit_maps.json,
# scripts/import_digit.py: у Сейшел 711×514)
try:
    with open(os.path.join(ROOT, 'src', 'data', 'digit_maps.json'), encoding='utf-8') as _stream:
        DIGIT_ASPECTS = json.load(_stream).get('aspect', {}).get('ru', {})
except FileNotFoundError:
    DIGIT_ASPECTS = {}

# Листы страны. Совпадает с PAGES в src/utils/constants/constants.js:
# третий лист — «Сотрудничество с Россией» — пока выключен (2026-10-23).
# PAGES = (1, 2, 3)
PAGES = (1, 2)
# Подписи, которым нельзя переноситься, хотя их бокс в шаблоне узкий:
# «Источник: МВФ» под бубликом инвесторов рвался на две строки. Правило
# работает и без подстановки текста — блок структурный.
NO_WRAP_IDS = {'p1-investors_source'}

# Подписи, выравниваемые по верху другого блока: «Источник: МВФ» под
# бубликом должен стоять на одной линии с «Источник: World Mining data»
# (теперь TextBox 3700; имя TextBox 7 занял подзаголовок сельского
# хозяйства). Совпадает с ALIGN_TOP_TO в constants.js.
# с 22.10.2026 правило снято (см. constants.js): место задаёт шаблон
ALIGN_TOP_TO = {}

NO_WRAP_HEADER_IDS = {
    'p1-gdp_ppp',
    'p1-gdp_n',
    'p1-pop',
    'p1-fert',
    'p1-sur',
    'p1-gdp_pc_ppp',
    'p1-res',
    'p1-tr_b',
    'p1-res_year',
    'p1-tr_b_year',
    # места шапки: «37/54» (36,7 px) шире поля рамки ВВП по ППС
    # (29,7 px) – PowerPoint рвал его на «37/5» + «4»
    'p1-gdp_ppp_rank',
    'p1-gdp_n_rank',
    'p1-pop_rank',
    'p1-fert_rank',
    'p1-sur_rank',
    'p1-gdp_pc_ppp_rank',
}

# Страна, с листа которой снят шаблон: только для неё содержимое шаблона —
# её собственные данные. Совпадает с TEMPLATE_COUNTRY в constants.js.
TEMPLATE_COUNTRY = 'MDG'

LAYOUT = os.path.join(ROOT, 'src', 'data', 'sheet', 'layout.json')
X = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
PACKAGE_REL = (
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/package'
)
BASE_WORKBOOK = 'ppt/embeddings/Microsoft_Excel_Worksheet.xlsx'
EMU_PER_PX = 9525
TREEMAP_SHAPE_PREFIX = 'DashboardTreemap'

# Заголовок листа. Повторяет TITLE_ID из src/utils/constants/constants.js:
# название страны с двоеточием подставляется само, как в шаблоне.
TITLE_ID = 'p1-title'

# Блок «Ресурсы»: надписи мест позиционируются по строкам графика.
# Значения повторяют RESOURCE_* из src/utils/constants/constants.js.
RESOURCE_CHART_ID = 'p1-top_com_chart'
RESOURCE_RANK_IDS = [
    'p1-top_com_1_rank', 'p1-top_com_2_rank', 'p1-top_com_3_rank', 'p1-top_com_4_rank',
    'p1-top_com_5_rank', 'p1-top_com_6_rank', 'p1-top_com_7_rank',
    'p1-top_com_8_rank', 'p1-top_com_9_rank', 'p1-top_com_10_rank',
]
# Ручной рамки области построения у графика ресурсов нет, поэтому отступы
# сняты с выгрузки: по ним полосы идут с шагом 17,7 px.
RESOURCE_PLOT_TOP = 15.4   # px листа до первой полосы
RESOURCE_PLOT_BOTTOM = 26.9  # px под подписи оси
RESOURCE_PLOT_RIGHT = 52  # px до колонки мест справа
# Колонка мест стоит над осью X, а не справа от графика: её правый край
# прижат к концу оси; если над осью не помещается (у ЮАР 83% при шкале
# до 100%), отходит вправо ровно настолько, чтобы не наехать на подпись.
RESOURCE_RANK_GAP = 4     # px от конца оси до правого края текста
RESOURCE_RANK_PAD = 9.6   # внутренний отступ текстовой рамки шаблона
RESOURCE_RANK_TEXT = 21   # ширина надписи «73-е», если данных нет
RESOURCE_RANK_FONT = 9.33  # кегль надписей мест в шаблоне
RESOURCE_RANK_MIN_GAP = 8  # зазор между подписью полосы и колонкой мест
RESOURCE_RANK_TITLE_ID = 'p1-top_com_text'   # шапка «место в мире»


# Свой лист 1 выгружаемой страны (layout.sheet1Variants): объекты листа 1
# берутся с её слайда — подгонка (места, выноски, итоги) считает от её
# раскладки, а не от общего листа 1. Заполняет main().
VARIANT_ELEMENTS = {}
# префиксы листов, у которых у страны свой слайд: «p1-» (Гамбия), «p2-» (Эритрея)
VARIANT_PREFIXES = set()


def load_layout():
    with open(LAYOUT, encoding='utf-8') as f:
        return json.load(f)


_NAME_IDS = None


def name_ids():
    """Соответствие «страница, имя, номер по порядку» → id из макета.

    Тёзки в шаблоне есть нарочно (у блока Лесото та же диаграмма доли
    мировой добычи), и базовый id отдан фигуре на листе, а не первой
    в файле. Выгрузка обязана попадать в те же объекты, поэтому берёт
    готовое соответствие из макета, а не нумерует сама.
    """
    global _NAME_IDS
    if _NAME_IDS is None:
        with open(LAYOUT, encoding='utf-8') as f:
            layout = json.load(f)
        sheets = list(layout['sheets'])
        for group in ('sheet1Variants', 'sheet2Variants', 'sheet3Variants'):
            sheets += list((layout.get(group) or {}).values())
        _NAME_IDS = {}
        for sheet in sheets:
            for element in sheet.get('elements') or []:
                prefix = element['id'].split('-')[0] + '-'
                key = (prefix, element.get('name'), element.get('nameIndex'))
                _NAME_IDS.setdefault(key, element['id'])
    return _NAME_IDS


def layout_id(ident, node, ctx, prefix):
    """id объекта из макета — по имени фигуры и её номеру по порядку."""
    name = ident.split('#')[0][len(prefix):]
    return name_ids().get(
        (prefix, name, ctx.get('name_index', 1)), ident
    )


def layout_element(ident):
    """Объект макета по id.

    Пока выгружается страна со своим листом 1, объекты листа 1 берутся
    только с её слайда: фигуры общего листа, которых у неё нет, не годятся
    в ориентиры (иначе подпись уехала бы к чужому блоку)."""
    if VARIANT_ELEMENTS and ident[:3] in VARIANT_PREFIXES:
        return VARIANT_ELEMENTS.get(ident)
    for sheet in load_layout()['sheets']:
        for el in sheet['elements']:
            if el['id'] == ident:
                return el
    return None


def element_box(ident):
    """Рамка объекта из макета, в px листа."""
    el = layout_element(ident)
    return el['box'] if el else None


def resource_chart_box():
    """Рамка графика ресурсов из макета, в px листа."""
    return element_box(RESOURCE_CHART_ID)


# Колонки объёмов справа от графиков торговли: строки должны стоять
# напротив своих полос. Совпадает с TRADE_TOTALS в constants.js.
TRADE_TOTALS = (
    ('p1-import_chart', 'p1-import_total'),
    ('p1-export_chart', 'p1-export_total'),
)


# Подписи-итоги над столбцами калорийности. Совпадает с COLUMN_TOTALS
# в constants.js: в шаблоне блоки стоят на высоте столбцов Мадагаскара,
# и у страны с другим рационом цифра оказывается внутри столбца.
# Подпись под заголовком блока опускается, если заголовок занял больше
# одной строки. Совпадает с TEXT_BELOW в constants.js.
TEXT_BELOW = (
    # третий элемент — график, на область построения которого подпись
    # заезжать не должна
    ('p2-food_info', 'p2-food_title', 'p2-food_chart'),
)
GLYPH_WIDTH = 0.53       # средняя ширина знака Arial в долях кегля
GLYPH_WIDTH_BOLD = 0.64  # жирный Arial шире примерно на пятую часть


def push_below(node, anchor_id, content, limit_id=None):
    """Опускает блок под заголовок, если тот перенёсся на вторую строку."""
    box = element_box(anchor_id)
    if not box:
        return

    paragraphs = content['text'].get(anchor_id) or template_paragraphs(anchor_id)
    text = ''.join(
        run['t'] if isinstance(run, dict) else str(run)
        for paragraph in (paragraphs or []) for run in paragraph
    )
    size, bold = template_run_style(anchor_id)
    if not text or not size:
        return

    room = box[2] - 19.2  # внутренние поля блока в PowerPoint
    glyph = GLYPH_WIDTH_BOLD if bold else GLYPH_WIDTH
    lines = max(math.ceil(glyph * size * len(text) / room), 1) if room > 0 else 1
    if lines < 2:
        return

    xfrm = node.find(f'{{{P}}}spPr/{{{A}}}xfrm')
    offset = xfrm.find(f'{{{A}}}off') if xfrm is not None else None
    extent = xfrm.find(f'{{{A}}}ext') if xfrm is not None else None
    if offset is None:
        return
    shift = (lines - 1) * size * 1.2

    # ниже верхней границы области построения подпись не опускается:
    # иначе она ложится на столбцы соседнего графика
    limit_box = element_box(limit_id) if limit_id else None
    limit_plot = chart_plot(limit_id) if limit_id else None
    if limit_box and limit_plot and extent is not None:
        top = limit_box[1] + limit_plot.get('y', 0) * limit_box[3]
        bottom = int(offset.get('y')) / EMU_PER_PX             + int(extent.get('cy')) / EMU_PER_PX
        shift = max(min(shift, top - bottom), 0)
    offset.set('y', str(round(int(offset.get('y')) + shift * EMU_PER_PX)))


def template_paragraphs(ident):
    """Абзацы блока из макета — строками прогонов."""
    el = layout_element(ident)
    if el is None:
        return None
    return [
        [run.get('t', '') for run in paragraph.get('runs') or []]
        for paragraph in ((el.get('text') or {}).get('paragraphs') or [])
    ]


def template_run_style(ident):
    """Кегль и жирность первого прогона блока в макете."""
    el = layout_element(ident)
    for paragraph in (((el or {}).get('text') or {}).get('paragraphs') or []):
        for run in paragraph.get('runs') or []:
            return float(run.get('sz') or 0), bool(run.get('b'))
    return None, False


COLUMN_TOTALS = (
    ('p2-food_africa_total', 'p2-food_chart', 0),
    ('p2-food_country_total', 'p2-food_chart', 1),
)
COLUMN_TOTAL_GAP = 3.0  # px листа между вершиной столбца и подписью
FOOD_COLUMN_GAPS = {'p1-food_chart': 70, 'p2-food_chart': 110}


def align_column_total(node, chart_id, index, chart_data):
    """Ставит подпись-итог над вершиной своего столбца."""
    box = element_box(chart_id)
    plot = chart_plot(chart_id)
    categories = (chart_data or {}).get('categories') or []
    if not box or not plot or index >= len(categories):
        return

    def total_at(position):
        # у столбца Африки ряд короче: значения второй категории у него нет
        result = 0.0
        for series in (chart_data.get('series') or []):
            values = series.get('values') or []
            value = values[position] if position < len(values) else None
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                result += value
        return result

    totals = [total_at(position) for position in range(len(categories))]
    # шкалу считаем той же формулой и от тех же границ шаблона, что и график
    axis = chart_axis(chart_id) or {}
    scale = _nice_scale(totals, {
        'val_min': axis.get('valMin'),
        'val_max': axis.get('valMax'),
        'val_unit': axis.get('valUnit'),
    })
    if not scale or not scale[1]:
        return
    maximum = scale[1]

    chart_x, chart_y, chart_w, chart_h = box
    center = chart_x + (plot.get('x', 0)
                        + plot.get('w', 1) * (index + 0.5) / len(categories)) * chart_w
    top = chart_y + (plot.get('y', 0)
                     + plot.get('h', 1) * (1 - totals[index] / maximum)) * chart_h

    xfrm = node.find(f'{{{P}}}spPr/{{{A}}}xfrm')
    off = xfrm.find(f'{{{A}}}off') if xfrm is not None else None
    ext = xfrm.find(f'{{{A}}}ext') if xfrm is not None else None
    if off is None or ext is None:
        return
    width = int(ext.get('cx')) / EMU_PER_PX
    height = int(ext.get('cy')) / EMU_PER_PX
    off.set('x', str(round((center - width / 2) * EMU_PER_PX)))
    off.set('y', str(round((top - height - COLUMN_TOTAL_GAP) * EMU_PER_PX)))

    # текст в шаблоне прижат влево, и подпись вставала не по центру столбца
    body = node.find(f'{{{P}}}txBody')
    if body is None:
        return
    for paragraph in body.findall(f'{{{A}}}p'):
        props = paragraph.find(f'{{{A}}}pPr')
        if props is None:
            props = etree.Element(f'{{{A}}}pPr')
            paragraph.insert(0, props)
        props.set('algn', 'ctr')


def align_row_element(node, ident, chart_id, row, rows):
    """Ставит бокс колонки или выноску напротив своей строки графика.

    Строки делят область построения поровну — формула та же, что
    в Sheet.jsx и exportPptx.js. Выноски торговли лежат внутри групп,
    и их off — в системе группы, поэтому пишется сдвиг от позиции
    шаблона, а не абсолютная координата.
    """
    box = element_box(chart_id)
    plot = chart_plot(chart_id)
    own = element_box(ident)
    if not box or not plot or not own:
        return
    _, chart_y, _, chart_h = box
    top = chart_y + plot.get('y', 0) * chart_h
    band = plot.get('h', 1) * chart_h / rows
    xfrm = node.find(f'.//{{{A}}}xfrm')
    off = xfrm.find(f'{{{A}}}off') if xfrm is not None else None
    if off is None:
        return
    center = top + band * (row + 0.5)
    delta = center - own[3] / 2 - own[1]
    off.set('y', str(round(int(off.get('y')) + delta * EMU_PER_PX)))


ALIGN_ATTR = {'left': 'l', 'right': 'r', 'center': 'ctr', 'justify': 'just'}


def _trade_spacing(paragraph):
    """Нулевые отбивки абзаца – по схеме a:pPr первыми (до bu*, tabLst,
    defRPr): в конце развёрнутого pPr PowerPoint их молча отбрасывает."""
    props = paragraph.find(f'{{{A}}}pPr')
    if props is None:
        props = etree.Element(f'{{{A}}}pPr')
        paragraph.insert(0, props)
    for tag in ('lnSpc', 'spcBef', 'spcAft'):
        for node_to_drop in props.findall(f'{{{A}}}{tag}'):
            props.remove(node_to_drop)
    for index, tag in enumerate(('spcBef', 'spcAft')):
        spacing = etree.Element(f'{{{A}}}{tag}')
        etree.SubElement(spacing, f'{{{A}}}spcPts', val='0')
        props.insert(index, spacing)
    return props


def align_trade_totals(node, totals_id, chart_id, rows, group_shift=(0, 0, 1, 1)):
    """Раскладывает строки колонки объёмов по полосам графика.

    Строка – своя надпись высотой в полосу, число по центру полосы и
    выровнено по абзацам макета, как в вебе (SheetText rowPitch). Одна
    надпись с точным lnSpc в полосы не попадала: PowerPoint округляет
    интервал до целого pt и ставит базовую линию на ~3/4 строки. Правило
    то же в exportPptx.js (splitTradeTotals).
    """
    box = element_box(chart_id)
    plot = chart_plot(chart_id)
    xfrm = node.find(f'{{{P}}}spPr/{{{A}}}xfrm')
    body = node.find(f'{{{P}}}txBody')
    if (not box or not plot or not rows or xfrm is None or body is None
            or xfrm.find(f'{{{A}}}off') is None):
        return

    # полосы – в координатах фигуры (группа блока может быть сдвинута)
    _, chart_y, _, chart_h = box
    top = ((chart_y + plot.get('y', 0) * chart_h) * EMU_PER_PX
           - group_shift[1]) / group_shift[3]
    band = plot.get('h', 1) * chart_h * EMU_PER_PX / group_shift[3] / rows

    body_pr = body.find(f'{{{A}}}bodyPr')
    if body_pr is not None:
        body_pr.set('anchor', 'ctr')
        body_pr.set('tIns', '0')
        body_pr.set('bIns', '0')
        # у Египта объёмы пятизначные: «9 980» не рвётся
        body_pr.set('wrap', 'none')
        # spAutoFit ужал бы рамку под строку – число ушло бы к верху полосы
        for tag in ('spAutoFit', 'normAutofit'):
            for fit in body_pr.findall(f'{{{A}}}{tag}'):
                body_pr.replace(fit, etree.Element(f'{{{A}}}noAutofit'))
    paragraphs = (((layout_element(totals_id) or {}).get('text') or {})
                  .get('paragraphs') or [{}])
    align = ALIGN_ATTR.get(paragraphs[0].get('align'))
    own = body.findall(f'{{{A}}}p')
    for paragraph in own:
        props = _trade_spacing(paragraph)
        if align:
            props.set('algn', align)

    def place(shape, row):
        shape_xfrm = shape.find(f'{{{P}}}spPr/{{{A}}}xfrm')
        shape_xfrm.find(f'{{{A}}}off').set('y', str(round(top + band * row)))
        ext = shape_xfrm.find(f'{{{A}}}ext')
        if ext is not None:
            ext.set('cy', str(round(band)))
        shape_body = shape.find(f'{{{P}}}txBody')
        for index, paragraph in enumerate(shape_body.findall(f'{{{A}}}p')):
            if index != row:
                shape_body.remove(paragraph)

    root = node.getroottree().getroot()
    shape_id = max((int(item.get('id')) for item in root.iter(f'{{{P}}}cNvPr')
                    if (item.get('id') or '').isdigit()), default=0)
    props = node.find(f'{{{P}}}nvSpPr/{{{P}}}cNvPr')
    name = props.get('name') if props is not None else 'total'
    previous = node
    for row in range(1, min(rows, len(own))):
        clone = copy.deepcopy(node)
        clone_props = clone.find(f'{{{P}}}nvSpPr/{{{P}}}cNvPr')
        if clone_props is not None:
            shape_id += 1
            clone_props.set('id', str(shape_id))
            clone_props.set('name', f'{name}_row{row + 1}')
            for old in clone_props.findall(f'{{{A}}}extLst'):
                clone_props.remove(old)
        place(clone, row)
        previous.addnext(clone)
        previous = clone
    place(node, 0)


def chart_axis(ident):
    """Настройки осей диаграммы из макета — границы и шаг шкалы."""
    el = layout_element(ident)
    return el['chart'].get('axis') if el and el.get('chart') else None


def chart_plot(ident):
    """Ручная рамка области построения из макета (доли рамки графика)."""
    el = layout_element(ident)
    return el['chart'].get('plot') if el and el.get('chart') else None


def align_resource_rank(node, index, rows, chart_box, data=None):
    """Ставит надпись места напротив своей полосы.

    Число ресурсов у стран разное, а надписи в шаблоне расставлены руками
    под десять строк — без пересчёта они уезжают от полос. Формула общая
    с веб-версией: строки делят область построения на равные полосы.
    """
    if not chart_box or index >= rows:
        return
    xfrm = node.find(f'{{{P}}}spPr/{{{A}}}xfrm')
    off = xfrm.find(f'{{{A}}}off') if xfrm is not None else None
    ext = xfrm.find(f'{{{A}}}ext') if xfrm is not None else None
    if off is None or ext is None:
        return
    _, chart_y, _, chart_h = chart_box
    band = (chart_h - RESOURCE_PLOT_TOP - RESOURCE_PLOT_BOTTOM) / rows
    center_px = chart_y + RESOURCE_PLOT_TOP + band * (index + 0.5)
    height = int(ext.get('cy'))
    off.set('y', str(round(center_px * EMU_PER_PX - height / 2)))
    pin_to_axis(node, chart_box, data)


def pin_to_axis(node, chart_box, data=None):
    """Прижимает надпись к концу оси X: колонка мест стоит над осью.

    Текст в шаблоне выровнен по левому краю рамки — прижимаем вправо,
    иначе у страны с однозначными местами колонка уезжает от оси.
    """
    if not chart_box:
        return
    xfrm = node.find(f'{{{P}}}spPr/{{{A}}}xfrm')
    off = xfrm.find(f'{{{A}}}off') if xfrm is not None else None
    ext = xfrm.find(f'{{{A}}}ext') if xfrm is not None else None
    if off is None or ext is None:
        return
    chart_x, _, chart_w, _ = chart_box
    axis_right = chart_x + chart_w - RESOURCE_PLOT_RIGHT
    text_right = rank_column_right(data, chart_box)
    right_px = (axis_right - RESOURCE_RANK_GAP if text_right is None
                else text_right) + RESOURCE_RANK_PAD
    width = int(ext.get('cx'))
    off.set('x', str(round(right_px * EMU_PER_PX - width)))

    for paragraph in node.iter(f'{{{A}}}p'):
        props = paragraph.find(f'{{{A}}}pPr')
        if props is None:
            props = etree.SubElement(paragraph, f'{{{A}}}pPr')
            paragraph.insert(0, props)
        props.set('algn', 'r')


@functools.lru_cache(maxsize=1)
def resource_label_style():
    """Формат и кегль подписей полос в блоке «Ресурсы» — из макета шаблона.

    Формат делений оси страна подменяет на целые проценты, а подпись над
    полосой остаётся шаблонной («4,9%») — по ней и считается ширина.
    """
    with open(LAYOUT, encoding='utf-8') as stream:
        layout = json.load(stream)
    for sheet in layout['sheets']:
        for element in sheet['elements']:
            if element['id'] != RESOURCE_CHART_ID:
                continue
            chart = element.get('chart') or {}
            fmt = None
            size = None
            for series in chart.get('series') or []:
                labels = series.get('labels') or {}
                fmt = fmt or labels.get('numFmt')
                size = size or (labels.get('font') or {}).get('sz')
            return fmt or (chart.get('axis') or {}).get('valFormat'), size or 8.0
    return None, 8.0


def rank_column_right(data, box):
    """Правый край надписей мест в px листа.

    Копия rankColumnRight из src/utils/sheetChart.js: колонка стоит над
    осью X, а там, где шкала упёрлась в потолок (у ЮАР 83% при оси до
    100%), отходит вправо, чтобы не наехать на подпись полосы.
    """
    if not data or not box:
        return None
    width = box[2]
    # левый край области построения задан долей ширины графика — той же,
    # по которой ставится ручная рамка области построения
    plot_start = box[0] + RESOURCE_PLOT_LEFT * width
    plot_width = width * (1 - RESOURCE_PLOT_LEFT) - RESOURCE_PLOT_RIGHT
    axis_right = box[0] + width - RESOURCE_PLOT_RIGHT
    if plot_width <= 0:
        return axis_right - RESOURCE_RANK_GAP

    values = [
        value for series in (data.get('series') or [])
        for value in (series.get('values') or [])
        if not _is_missing(value)
    ]
    if not values:
        return axis_right - RESOURCE_RANK_GAP

    format_code, label_size = resource_label_style()
    format_code = data.get('labelNumFmt') or format_code         or data.get('valNumFmt') or ''
    label_width = max(
        _label_width(value, format_code, label_size) for value in values
    )
    rank_width = GLYPH_WIDTH * RESOURCE_RANK_FONT * (data.get('rankChars') or 4)
    # шкала берётся ровно та, по которой рисуются полосы
    scale = _nice_scale(values, {
        'val_unit': data.get('valUnit'),
        'val_ceiling': data.get('valCeiling'),
        'val_headroom': data.get('valHeadroom'),
    })
    if not scale or not scale[1]:
        return axis_right - RESOURCE_RANK_GAP

    data_max = max(values + [0])
    bar_end = plot_start + (data_max / scale[1]) * plot_width
    return max(axis_right - RESOURCE_RANK_GAP,
               bar_end + 6 + label_width + RESOURCE_RANK_MIN_GAP + rank_width)
HEADER_MAP_ID = 'p1-header_map'
# Карта блока «Логистика и инфраструктура»: её готовит scripts/import_infra.py
INFRA_MAP_ID = 'p2-infra_map'
# Карта блока «Цифровая экономика»: её готовит scripts/import_digit.py
DIGITAL_MAP_ID = 'p2-digit_map'
# Блоки «Аэропорты» и «Порты»: иконка снимается вместе с пустой карточкой.
# Совпадает с AIRPORT_CARDS в src/utils/constants/constants.js.
AIRPORT_CARDS = {
    'p2-Рисунок 50': 'p2-airport_1_card',
    'p2-Рисунок 3606': 'p2-airport_2_card',
    'p2-Рисунок 3613': 'p2-airport_3_card',
    # «Порты»: иконки судна у карточек портов
    'p2-Рисунок 55': 'p2-port_1_card',
    'p2-Рисунок 3618': 'p2-port_2_card',
    'p2-Рисунок 3621': 'p2-port_3_card',
}

# Колонки, стоящие напротив строк графиков: боксы километров «Автодорог»
# и выноски — у дорог и у двух колонок объёмов торговли. id → (график,
# номер строки сверху). Совпадает с ROADS_*/ROW_TICKS
# в src/utils/constants/constants.js.
ROADS_CHART_ID = 'p2-roads_chart'
ROADS_KM_IDS = ['p2-roads_km_1', 'p2-roads_km_2',
                'p2-roads_km_3', 'p2-roads_km_4']
ROW_TICKS = [
    (ROADS_CHART_ID, ['p2-Прямая соединительная линия 112',
                      'p2-Прямая соединительная линия 114',
                      'p2-Прямая соединительная линия 118',
                      'p2-Прямая соединительная линия 115']),
    ('p1-import_chart', ['p1-Прямая соединительная линия 112#2',
                         'p1-Прямая соединительная линия 113#2',
                         'p1-Прямая соединительная линия 114#2',
                         'p1-Прямая соединительная линия 118#2',
                         'p1-Прямая соединительная линия 117#2',
                         'p1-Прямая соединительная линия 116#2',
                         'p1-Прямая соединительная линия 115#4',
                         'p1-Прямая соединительная линия 115#5',
                         'p1-Прямая соединительная линия 115#6',
                         'p1-Прямая соединительная линия 119#2']),
    ('p1-export_chart', ['p1-Прямая соединительная линия 112',
                         'p1-Прямая соединительная линия 113',
                         'p1-Прямая соединительная линия 114',
                         'p1-Прямая соединительная линия 118',
                         'p1-Прямая соединительная линия 117',
                         'p1-Прямая соединительная линия 116',
                         'p1-Прямая соединительная линия 115',
                         'p1-Прямая соединительная линия 115#2',
                         'p1-Прямая соединительная линия 115#3',
                         'p1-Прямая соединительная линия 119']),
]
ROW_ELEMENT_INDEX = {}
for _row_chart, _row_ids in [(ROADS_CHART_ID, ROADS_KM_IDS)] + ROW_TICKS:
    for _row_index, _row_id in enumerate(_row_ids):
        ROW_ELEMENT_INDEX[_row_id] = (_row_chart, _row_index)

# Название, чей бокс пересекает объект под ним, поднимается: двухстрочное
# «Проект 2…» в шаблоне заезжало на карточку. Совпадает с TEXT_ABOVE
# в src/utils/constants/constants.js.
def _text_above_limit(ident):
    if re.match(r'^p3-pr_\d+_title$', ident or ''):
        return ident.replace('_title', '_table')
    return None
TEXT_ABOVE_GAP = 4  # px листа между низом текста и объектом
TREEMAP_ID = 'p1-gdp_structure_treemap'
# Поле нативного treemap PowerPoint внутри рамки диаграммы — те же 9,5 px,
# что подобраны для графика долга. Фигуры рисуются в эффективной рамке
# из макета (она учитывает сжатие группой), с этим полем со всех сторон.
TREEMAP_SHAPE_INSET = 9.5
TREEMAP_LEGACY_OVERLAYS = {
    'p1-TextBox 14',
    'p1-TextBox 15',
    'p1-TextBox 16',
    'p1-Прямоугольник 45',
    'p1-TextBox 20',
    'p1-TextBox 21',
    'p1-TextBox 22',
    'p1-TextBox 28',
    'p1-TextBox 30',
    'p1-TextBox 32',
    'p1-TextBox 34',
    'p1-TextBox 36',
    'p1-TextBox 38',
    'p1-TextBox 39',
    'p1-TextBox 40',
    'p1-TextBox 42',
    'p1-TextBox 43',
}


def _treemap_squarify(items, x, y, width, height):
    queue = [
        {**item, 'order': item.get('order', index)}
        for index, item in enumerate(items)
        if math.isfinite(item['value']) and item['value'] > 0
    ]
    queue.sort(key=lambda item: (-item['value'], item['order']))
    total = sum(item['value'] for item in queue)
    if not total or width <= 0 or height <= 0:
        return []

    area = width * height
    scale = area / total
    box = {'x': x, 'y': y, 'w': width, 'h': height}
    horizontal = width >= height
    side = height if horizontal else width
    output = []

    def worst(row, row_scale):
        values = [item['value'] * row_scale for item in row]
        row_sum = sum(values)
        return max(
            (side * side * max(values)) / (row_sum * row_sum),
            (row_sum * row_sum) / (side * side * min(values)),
        )

    while queue:
        row = [queue.pop(0)]
        row_scale = scale
        while queue and worst(row, row_scale) >= worst(
                [*row, queue[0]], row_scale):
            row.append(queue.pop(0))

        row_sum = sum(item['value'] * row_scale for item in row)
        thickness = row_sum / side
        offset = box['y'] if horizontal else box['x']
        placed_box = dict(box)

        for item in row:
            length = (item['value'] * row_scale) / thickness
            rect = (
                {
                    'x': placed_box['x'], 'y': offset,
                    'w': thickness, 'h': length,
                }
                if horizontal else
                {
                    'x': offset, 'y': placed_box['y'],
                    'w': length, 'h': thickness,
                }
            )
            output.append({**item, 'rect': rect})
            offset += length

        if horizontal:
            box = {
                'x': box['x'] + thickness,
                'y': box['y'],
                'w': box['w'] - thickness,
                'h': box['h'],
            }
        else:
            box = {
                'x': box['x'],
                'y': box['y'] + thickness,
                'w': box['w'],
                'h': box['h'] - thickness,
            }
        area = box['w'] * box['h']
        remaining = sum(item['value'] for item in queue)
        scale = area / remaining if remaining else scale

    return output


def _inset_rect(rect, inset):
    return {
        'x': rect['x'] + inset,
        'y': rect['y'] + inset,
        'w': max(rect['w'] - inset * 2, 0),
        'h': max(rect['h'] - inset * 2, 0),
    }


def _layout_treemap(nodes, width, height, parent_label='banner'):
    roots = []
    groups_by_name = {}
    for order, node in enumerate(nodes or []):
        path = [part for part in (node.get('path') or []) if part]
        try:
            value = float(node.get('value'))
        except (TypeError, ValueError):
            continue
        if not path or not math.isfinite(value):
            continue
        leaf = {
            'name': path[-1],
            'value': value,
            'color': node.get('color'),
            'order': order,
        }
        if len(path) == 1:
            roots.append({**leaf, 'type': 'leaf'})
            continue
        group_name = path[0]
        if group_name not in groups_by_name:
            group = {
                'name': group_name,
                'type': 'group',
                'value': 0,
                'children': [],
                'order': order,
            }
            groups_by_name[group_name] = group
            roots.append(group)
        group = groups_by_name[group_name]
        group['value'] += value
        group['children'].append(leaf)

    groups, cells = [], []
    for root in _treemap_squarify(roots, 0, 0, width, height):
        if root['type'] == 'leaf':
            cells.append({**root, 'group': None})
            continue
        outer = _inset_rect(root['rect'], 0.75)
        # Полосу с названием группы не рисуем там, где шаблон просит
        # parentLabelLayout="overlapping": у диаграммы долга группу подписывает
        # отдельная надпись «Двусторонние». То же правило в веб-отрисовке.
        header_height = (
            min(15, max(11, outer['h'] * 0.14))
            if parent_label != 'overlapping'
            and outer['h'] >= 34 and outer['w'] >= 62 else 0
        )
        groups.append({
            'name': root['name'],
            'rect': outer,
            'headerHeight': header_height,
            'value': root['value'],
        })
        content = {
            'x': outer['x'],
            'y': outer['y'] + header_height,
            'w': outer['w'],
            'h': max(outer['h'] - header_height, 0),
        }
        for leaf in _treemap_squarify(
                root['children'], content['x'], content['y'],
                content['w'], content['h']):
            cells.append({**leaf, 'group': root['name']})
    return groups, cells


def _treemap_font_size(width, height):
    return max(5.4, min(
        11,
        math.sqrt(max(width * height, 0)) / 10,
        width / 9,
        height / 5,
    ))


def _wrap_treemap_label(name, width, height, font_size):
    max_chars = max(math.floor((width - 8) / (font_size * 0.54)), 4)
    max_lines = max(
        min(math.floor((height - 15) / (font_size * 1.12)), 3),
        0,
    )
    if not max_lines:
        return []
    lines, current = [], ''
    for word in str(name).split():
        candidate = f'{current} {word}' if current else word
        if len(candidate) <= max_chars:
            current = candidate
            continue
        if current:
            lines.append(current)
        current = (
            word if len(word) <= max_chars
            else f'{word[:max(max_chars - 1, 1)]}…'
        )
    if current:
        lines.append(current)
    if len(lines) > max_lines:
        visible = lines[:max_lines]
        visible[-1] = f'{visible[-1][:max(max_chars - 1, 1)]}…'
        return visible
    return lines


def _treemap_cell_presentation(cell):
    width = max(cell['rect']['w'], 0)
    height = max(cell['rect']['h'], 0)
    # Math.round из браузера для неотрицательных долей.
    percent = f'{math.floor(cell["value"] * 100 + 0.5)}%'
    font_size = _treemap_font_size(width, height)
    lines = _wrap_treemap_label(
        f'{cell["name"]}, {percent}', width, height, font_size
    )
    if not lines and width >= 25 and height >= 16:
        lines = [percent]
    return {
        'width': width,
        'height': height,
        'fontSize': font_size,
        'lines': lines,
    }


def _append_geometry(shape_properties, box):
    transform = etree.SubElement(shape_properties, f'{{{A}}}xfrm')
    etree.SubElement(
        transform, f'{{{A}}}off',
        x=str(round(box['x'])), y=str(round(box['y']))
    )
    etree.SubElement(
        transform, f'{{{A}}}ext',
        cx=str(max(round(box['w']), 1)),
        cy=str(max(round(box['h']), 1)),
    )
    geometry = etree.SubElement(
        shape_properties, f'{{{A}}}prstGeom', prst='rect'
    )
    etree.SubElement(geometry, f'{{{A}}}avLst')


def _append_no_line(shape_properties):
    line = etree.SubElement(shape_properties, f'{{{A}}}ln')
    etree.SubElement(line, f'{{{A}}}noFill')


def _rect_shape(shape_id, name, box, color):
    shape = etree.Element(f'{{{P}}}sp')
    non_visual = etree.SubElement(shape, f'{{{P}}}nvSpPr')
    etree.SubElement(
        non_visual, f'{{{P}}}cNvPr', id=str(shape_id), name=name
    )
    etree.SubElement(non_visual, f'{{{P}}}cNvSpPr')
    etree.SubElement(non_visual, f'{{{P}}}nvPr')
    properties = etree.SubElement(shape, f'{{{P}}}spPr')
    _append_geometry(properties, box)
    fill = etree.SubElement(properties, f'{{{A}}}solidFill')
    etree.SubElement(fill, f'{{{A}}}srgbClr', val=color.lstrip('#'))
    _append_no_line(properties)
    return shape


def _append_run_properties(parent, font_size, color):
    properties = etree.SubElement(
        parent, f'{{{A}}}rPr',
        lang='ru-RU',
        sz=str(max(round(font_size * 75), 100)),
        b='0',
        dirty='0',
    )
    fill = etree.SubElement(properties, f'{{{A}}}solidFill')
    etree.SubElement(fill, f'{{{A}}}srgbClr', val=color.lstrip('#'))
    etree.SubElement(properties, f'{{{A}}}latin', typeface='Arial')
    etree.SubElement(properties, f'{{{A}}}ea', typeface='Arial')
    etree.SubElement(properties, f'{{{A}}}cs', typeface='Arial')


def _text_shape(shape_id, name, box, lines, color='#FFFFFF',
                font_size=8, align='l', anchor='t', line_height=1.12):
    shape = etree.Element(f'{{{P}}}sp')
    non_visual = etree.SubElement(shape, f'{{{P}}}nvSpPr')
    etree.SubElement(
        non_visual, f'{{{P}}}cNvPr', id=str(shape_id), name=name
    )
    etree.SubElement(non_visual, f'{{{P}}}cNvSpPr', txBox='1')
    etree.SubElement(non_visual, f'{{{P}}}nvPr')
    properties = etree.SubElement(shape, f'{{{P}}}spPr')
    _append_geometry(properties, box)
    etree.SubElement(properties, f'{{{A}}}noFill')
    _append_no_line(properties)

    body = etree.SubElement(shape, f'{{{P}}}txBody')
    etree.SubElement(
        body, f'{{{A}}}bodyPr',
        wrap='none', rtlCol='0', anchor=anchor,
        lIns='0', tIns='0', rIns='0', bIns='0',
        horzOverflow='clip', vertOverflow='clip',
    )
    etree.SubElement(body, f'{{{A}}}lstStyle')
    paragraph = etree.SubElement(body, f'{{{A}}}p')
    paragraph_properties = etree.SubElement(
        paragraph, f'{{{A}}}pPr',
        algn=align, marL='0', marR='0', indent='0',
    )
    spacing = etree.SubElement(paragraph_properties, f'{{{A}}}lnSpc')
    etree.SubElement(
        spacing, f'{{{A}}}spcPct',
        val=str(round(line_height * 100000))
    )
    before = etree.SubElement(paragraph_properties, f'{{{A}}}spcBef')
    etree.SubElement(before, f'{{{A}}}spcPts', val='0')
    after = etree.SubElement(paragraph_properties, f'{{{A}}}spcAft')
    etree.SubElement(after, f'{{{A}}}spcPts', val='0')

    for index, line in enumerate(lines):
        if index:
            br = etree.SubElement(paragraph, f'{{{A}}}br')
            _append_run_properties(br, font_size, color)
        run = etree.SubElement(paragraph, f'{{{A}}}r')
        _append_run_properties(run, font_size, color)
        etree.SubElement(run, f'{{{A}}}t').text = line
    end = etree.SubElement(
        paragraph, f'{{{A}}}endParaRPr',
        lang='ru-RU',
        sz=str(max(round(font_size * 75), 100)),
        b='0',
        dirty='0',
    )
    fill = etree.SubElement(end, f'{{{A}}}solidFill')
    etree.SubElement(fill, f'{{{A}}}srgbClr', val=color.lstrip('#'))
    etree.SubElement(end, f'{{{A}}}latin', typeface='Arial')
    etree.SubElement(end, f'{{{A}}}ea', typeface='Arial')
    etree.SubElement(end, f'{{{A}}}cs', typeface='Arial')
    return shape


def _replace_treemap_with_shapes(graphic_frame, data):
    transform = graphic_frame.find(f'{{{P}}}xfrm')
    offset = None if transform is None else transform.find(f'{{{A}}}off')
    extent = None if transform is None else transform.find(f'{{{A}}}ext')
    if offset is None or extent is None:
        return

    replace_target = graphic_frame
    while replace_target.getparent() is not None \
            and replace_target.getparent().tag.split('}')[-1] \
            not in ('spTree', 'grpSp'):
        replace_target = replace_target.getparent()
    container = replace_target.getparent()
    if container is None or container.tag.split('}')[-1] not in ('spTree', 'grpSp'):
        return

    # Рамка берётся из макета: она эффективная — с учётом сжатия группой,
    # в которую автор завернул диаграмму. Фигуры кладутся в корень слайда
    # в абсолютных координатах: группа масштабировала бы их геометрию,
    # но не кегль текста, и плитки выходили бы вытянутыми.
    eff = element_box(TREEMAP_ID)
    if eff:
        origin = {
            'x': (eff[0] + TREEMAP_SHAPE_INSET) * EMU_PER_PX,
            'y': (eff[1] + TREEMAP_SHAPE_INSET) * EMU_PER_PX,
        }
        size = {
            'w': max(eff[2] - 2 * TREEMAP_SHAPE_INSET, 1) * EMU_PER_PX,
            'h': max(eff[3] - 2 * TREEMAP_SHAPE_INSET, 1) * EMU_PER_PX,
        }
    else:
        origin = {'x': float(offset.get('x')), 'y': float(offset.get('y'))}
        size = {'w': float(extent.get('cx')), 'h': float(extent.get('cy'))}

    root = graphic_frame.getroottree().getroot()
    # прежние фигуры могли лежать и внутри группы — ищем по всему слайду
    for item in list(root.iter(f'{{{P}}}sp')):
        props = item.find(f'{{{P}}}nvSpPr/{{{P}}}cNvPr')
        if props is not None and props.get('name', '').startswith(
                TREEMAP_SHAPE_PREFIX):
            item.getparent().remove(item)
    ids = [
        int(item.get('id'))
        for item in root.iter(f'{{{P}}}cNvPr')
        if (item.get('id') or '').isdigit()
    ]
    shape_id = max(ids, default=0) + 1

    def next_id():
        nonlocal shape_id
        value = shape_id
        shape_id += 1
        return value

    def to_emu(box):
        return {
            'x': origin['x'] + box['x'] * EMU_PER_PX,
            'y': origin['y'] + box['y'] * EMU_PER_PX,
            'w': box['w'] * EMU_PER_PX,
            'h': box['h'] * EMU_PER_PX,
        }

    groups, cells = _layout_treemap(
        data.get('nodes') or [],
        size['w'] / EMU_PER_PX,
        size['h'] / EMU_PER_PX,
        data.get('parentLabel', 'banner'),
    )
    shapes = []
    if not cells:
        shapes.append(_text_shape(
            next_id(), f'{TREEMAP_SHAPE_PREFIX} Empty',
            {'x': origin['x'], 'y': origin['y'], **size},
            ['Нет отраслевых данных'],
            color='#6D7D88', font_size=9,
            align='ctr', anchor='ctr', line_height=1,
        ))
    else:
        for index, group in enumerate(groups):
            if group['headerHeight'] <= 0:
                continue
            font_size = max(5.4, min(
                9.3,
                group['headerHeight'] * 0.62,
                group['rect']['w'] / 18,
            ))
            shapes.append(_text_shape(
                next_id(),
                f'{TREEMAP_SHAPE_PREFIX} Group {index + 1}',
                to_emu({
                    'x': group['rect']['x'] + 4,
                    'y': group['rect']['y'],
                    'w': max(group['rect']['w'] - 8, 1),
                    'h': max(group['headerHeight'], 1),
                }),
                [group['name']],
                color='#4190CB', font_size=font_size, line_height=1,
            ))

        for index, cell in enumerate(cells):
            color = str(cell.get('color') or '').upper()
            if len(color) != 7 or not color.startswith('#') \
                    or any(char not in '0123456789ABCDEF' for char in color[1:]):
                color = '#80B5DC'
            presentation = _treemap_cell_presentation(cell)
            shapes.append(_rect_shape(
                next_id(),
                f'{TREEMAP_SHAPE_PREFIX} Cell {index + 1}',
                to_emu(cell['rect']),
                color,
            ))
            if not presentation['lines']:
                continue
            shapes.append(_text_shape(
                next_id(),
                f'{TREEMAP_SHAPE_PREFIX} Label {index + 1}',
                to_emu({
                    'x': cell['rect']['x'] + 4.5,
                    'y': cell['rect']['y'] + 4,
                    'w': max(presentation['width'] - 9, 1),
                    'h': max(presentation['height'] - 8, 1),
                }),
                presentation['lines'],
                color='#FFFFFF',
                font_size=presentation['fontSize'],
            ))

    # фигуры — в корневой spTree слайда, в абсолютных координатах листа
    sp_tree = root.find(f'{{{P}}}cSld/{{{P}}}spTree')
    for shape in shapes:
        sp_tree.append(shape)
    container.remove(replace_target)


def layout_ids():
    """Каркас листа и его оформление — по разметке из extract_layout.

    Каркас (рубрики, разделители, подвал) остаётся всегда. Оформление —
    выноски, стрелки, маркеры легенды: текста в них нет, очищать нечего,
    поэтому у страны без контента их убирают со слайда целиком. В XML у таких
    фигур есть пустой txBody, и отличить их там от текстового блока нельзя.
    """
    layout = load_layout()
    # общие листы и свои листы 1 стран: у своего листа бывают свои фигуры
    sheets = layout['sheets'] + list((layout.get('sheet1Variants') or {}).values()) \
        + list((layout.get('sheet2Variants') or {}).values())

    structural, decoration = set(), set()
    for sheet in sheets:
        for el in sheet['elements']:
            if el.get('structural'):
                structural.add(el['id'])
            elif el['kind'] not in ('chart', 'image') \
                    and not (el.get('text') or {}).get('paragraphs'):
                decoration.add(el['id'])
    return structural, decoration


def blank_node(node, tag, slide, is_decoration=False):
    """Блок без содержимого страны: текст пустеет, диаграмма теряет значения,
    картинка убирается со слайда. Рамки и стили остаются."""
    # картинки, выноски диаграмм, стрелки и маркеры — оформление чужих данных
    if tag in ('pic', 'cxnSp') or is_decoration:
        node.getparent().remove(node)
        return

    tx_body = node.find(f'{{{P}}}txBody')
    if tx_body is not None:
        for paragraph in tx_body.findall(f'{{{A}}}p'):
            for run in paragraph:
                if run.tag not in (f'{{{A}}}r', f'{{{A}}}fld'):
                    continue
                text = run.find(f'{{{A}}}t')
                if text is not None:
                    text.text = ''

    # Диаграмма без данных страны убирается со слайда целиком: очищенные
    # значения PowerPoint всё равно рисует осями и подписями, а веб-версия
    # показывает на этом месте пустой блок. У Гвинеи-Бисау так оставалась
    # пустая шкала ресурсов «0,0% … 120,0%».
    if tag == 'graphicFrame':
        node.getparent().remove(node)
        return

    if tag != 'graphicFrame':
        return

    data = node.find(f'.//{{{A}}}graphicData')
    rid = None
    for sub in data.iter():
        if sub.get(f'{{{R}}}id'):
            rid = sub.get(f'{{{R}}}id')
            break
    if not rid:
        return

    # обычные диаграммы и treemap лежат в разных пространствах имён,
    # поэтому ищем по имени узла; чистим только листья
    part = slide.part.related_part(rid)
    root = getattr(part, '_element', None)

    # у treemap (chartEx) python-pptx не разбирает XML — работаем с блобом
    is_blob = root is None
    if is_blob:
        root = etree.fromstring(part.blob)

    for el in root.iter():
        name = el.tag.split('}')[-1]
        if name in ('v', 'pt') and len(el) == 0:
            el.text = ''

    if is_blob:
        part._blob = etree.tostring(root, xml_declaration=True,
                                    encoding='UTF-8', standalone=True)


CARD_GLYPH = 0.53      # средняя ширина знака Arial в долях кегля
CARD_LINE_HEIGHT = 1.2


def _card_cell_height(cell, width_px):
    """Оценка высоты текста ячейки карточки: переносы той же моделью,
    что и остальные текстовые оценки (GLYPH_WIDTH), плюс поля tcPr."""
    text = ''.join(t.text or '' for t in cell.iter(f'{{{A}}}t'))
    tc_pr = cell.find(f'{{{A}}}tcPr')
    mar_t = int(tc_pr.get('marT') or 45720) / EMU_PER_PX if tc_pr is not None else 4.8
    mar_b = int(tc_pr.get('marB') or 45720) / EMU_PER_PX if tc_pr is not None else 4.8
    mar_l = int(tc_pr.get('marL') or 91440) / EMU_PER_PX if tc_pr is not None else 9.6
    mar_r = int(tc_pr.get('marR') or 91440) / EMU_PER_PX if tc_pr is not None else 9.6
    size_node = cell.find(f'.//{{{A}}}rPr')
    size = (int(size_node.get('sz')) / 100 * 4 / 3
            if size_node is not None and size_node.get('sz') else 16.0)
    usable = max(width_px - mar_l - mar_r, 10)
    per_line = max(int(usable / (size * CARD_GLYPH)), 1)
    lines = 0
    for chunk in text.split('\n'):
        words = chunk.split()
        if not words:
            lines += 1
            continue
        line_len = 0
        lines += 1
        for word in words:
            add = len(word) + (1 if line_len else 0)
            if line_len + add > per_line and line_len:
                lines += 1
                line_len = len(word)
            else:
                line_len += add
    lines = max(lines, 1)
    return lines * size * CARD_LINE_HEIGHT + mar_t + mar_b


def _fix_card_rows(node):
    """Строки карточки заполняют рамку из раскладки: оценка по тексту
    плюс равная доля излишка. Правило то же в SheetElement.jsx (flexGrow)
    и exportPptx.js."""
    ext = node.find(f'{{{P}}}xfrm/{{{A}}}ext')
    grid = node.find(f'.//{{{A}}}tblGrid')
    if ext is None or grid is None:
        return
    slot = int(ext.get('cy')) / EMU_PER_PX
    widths = [int(col.get('w')) / EMU_PER_PX
              for col in grid.findall(f'{{{A}}}gridCol')]
    rows = node.findall(f'.//{{{A}}}tr')
    estimates = []
    for row in rows:
        cells = row.findall(f'{{{A}}}tc')
        est = 0.0
        column = 0
        for cell in cells:
            if cell.get('hMerge'):
                column += 1
                continue
            span = int(cell.get('gridSpan') or 1)
            width = sum(widths[column:column + span])
            column += span
            est = max(est, _card_cell_height(cell, width))
        estimates.append(est)
    extra = max(slot - sum(estimates), 0) / max(len(rows), 1)
    for row, est in zip(rows, estimates):
        row.set('h', str(round((est + extra) * EMU_PER_PX)))


def _sheet_slide(index):
    """Номер слайда общего листа index в шаблоне (в порядке показа)."""
    sheets = load_layout()['sheets']
    return sheets[index - 1].get('slide', index) if len(sheets) >= index else index


def _sheet3_slide(variant):
    """Физический номер слайда с вариантом листа 3 на variant карточек."""
    variants = load_layout().get('sheet3Variants') or {}
    entry = variants.get(str(variant or 2))
    return entry['slide'] if entry else _sheet_slide(3)


def _sheet1_variant(code):
    """Свой лист 1 страны (слайд с меткой sheet1_<ISO>) или None."""
    return (load_layout().get('sheet1Variants') or {}).get(code)


def _sheet2_variant(code):
    """Свой лист 2 страны (слайд с меткой sheet2_<ISO>, Эритрея) или None."""
    return (load_layout().get('sheet2Variants') or {}).get(code)


def load_country(code):
    """Контент страны — тот же JSON, что читает веб-версия."""
    path = os.path.join(COUNTRIES_DIR, f'{code}.json')
    with open(path, encoding='utf-8') as f:
        content = json.load(f)
    content.setdefault('text', {})
    content.setdefault('charts', {})
    content.setdefault('images', {})
    content.setdefault('name', code)

    # Название берём из справочника data.xlsx — он же источник для дропдауна,
    # иначе лист и выгрузка назовут страну по-разному.
    listing = os.path.join(COUNTRIES_DIR, 'list.json')
    if os.path.exists(listing):
        with open(listing, encoding='utf-8') as f:
            for item in json.load(f):
                if item['code'] == code:
                    content['name'] = item['name']
                    break

    map_path = os.path.join(MAPS_DIR, f'{code}.png')
    if not os.path.isfile(map_path):
        raise FileNotFoundError(f'не найдена карта страны: {map_path}')
    content['images'].setdefault(HEADER_MAP_ID, {'path': map_path})

    # Карты блоков — холст исходника как есть; объект на листе вписывается
    # в слот под пропорции карты (aspect) и стоит в верхнем левом углу.
    # Обрезку шаблона у карты инфраструктуры снимаем: она была подогнана
    # под картинку Мадагаскара.
    infra_path = os.path.join(INFRA_DIR, f'{code}.png')
    if os.path.isfile(infra_path):
        content['images'].setdefault(
            INFRA_MAP_ID,
            {'path': infra_path, 'crop': None, 'aspect': INFRA_CANVAS_RATIO},
        )

    digit_path = os.path.join(DIGIT_DIR, f'{code}.png')
    if os.path.isfile(digit_path):
        content['images'].setdefault(
            DIGITAL_MAP_ID,
            {'path': digit_path, 'aspect': DIGIT_ASPECTS.get(code, DIGIT_CANVAS_RATIO)},
        )

    return content


# Векторный слой картинки: PowerPoint хранит SVG расширением к a:blip и
# рисует именно его, а растровая часть остаётся запасной. Правило то же
# в src/utils/exportPptx.js — меняешь одно, правь второе.
SVG_BLIP_URI = '{96DAC541-7B7A-43D3-8B79-37D633B846F1}'


def drop_svg_layer(blip):
    """Снимает векторный слой картинки, оставляя растровый."""
    ext_lst = blip.find(f'{{{A}}}extLst')
    if ext_lst is None:
        return
    for ext in list(ext_lst.findall(f'{{{A}}}ext')):
        if (ext.get('uri') or '').upper() == SVG_BLIP_URI:
            ext_lst.remove(ext)
    if not len(ext_lst):
        blip.remove(ext_lst)


def _set_bullet(paragraph, bullet, margin_left):
    """Маркер абзаца из контента: в шаблоне его может не быть.

    Так размечается описание энергосектора — текст приходит из таблицы
    абзацами, а буллиты к ним добавляет импорт.
    """
    props = paragraph.find(f'{{{A}}}pPr')
    if props is None:
        props = etree.Element(f'{{{A}}}pPr')
        paragraph.insert(0, props)
    for tag in ('buNone', 'buChar', 'buFont'):
        node = props.find(f'{{{A}}}{tag}')
        if node is not None:
            props.remove(node)

    if not bullet:
        etree.SubElement(props, f'{{{A}}}buNone')
        return

    margin = int(round(float(margin_left or 0) * EMU_PER_PX))
    props.set('marL', str(margin))
    props.set('indent', str(-margin))
    etree.SubElement(props, f'{{{A}}}buFont', typeface='Arial', pitchFamily='34',
                     charset='0')
    etree.SubElement(props, f'{{{A}}}buChar', char=str(bullet))


def _clone_run(run):
    """Копия прогона под лишний кусок текста: стиль берётся у соседа."""
    clone = copy.deepcopy(run)
    # ссылка живёт в своём прогоне, копировать её на соседний нельзя
    props = clone.find(f'{{{A}}}rPr')
    if props is not None:
        for link in props.findall(f'{{{A}}}hlinkClick'):
            props.remove(link)
    return clone


def _set_run_style(run, replacement):
    """Подчёркивание и цвет прогона из контента: у ссылки на глаголе их
    в шаблоне нет, а на листе ссылки подчёркнуты и выделены цветом."""
    underline = replacement.get('u')
    color = replacement.get('color')
    if underline is None and color is None:
        return
    props = run.find(f'{{{A}}}rPr')
    if props is None:
        props = etree.Element(f'{{{A}}}rPr', lang='ru-RU', dirty='0')
        run.insert(0, props)
    if underline is not None:
        props.set('u', 'sng' if underline else 'none')
        if not underline:
            # явный «без подчёркивания» снимает и шаблонную гиперссылку:
            # PowerPoint иначе рисует прогон ссылочным цветом с чертой
            for link in props.findall(f'{{{A}}}hlinkClick'):
                props.remove(link)
    if color:
        for fill in props.findall(f'{{{A}}}solidFill'):
            props.remove(fill)
        fill = etree.Element(f'{{{A}}}solidFill')
        etree.SubElement(fill, f'{{{A}}}srgbClr',
                         val=str(color).replace('#', '').upper())
        # заливка идёт перед шрифтами и ссылкой
        props.insert(0, fill)


def _set_hyperlink(run, href, slide):
    """Ссылка на прогоне: в шаблоне её может не быть, тогда создаём."""
    props = run.find(f'{{{A}}}rPr')
    if props is None:
        props = etree.Element(f'{{{A}}}rPr', lang='ru-RU', dirty='0')
        run.insert(0, props)
    hyperlink = props.find(f'{{{A}}}hlinkClick')
    if hyperlink is None:
        # hlinkClick идёт последним среди свойств прогона
        hyperlink = etree.SubElement(props, f'{{{A}}}hlinkClick')
    rid = slide.part.relate_to(str(href), RT.HYPERLINK, is_external=True)
    hyperlink.set(f'{{{R}}}id', rid)


def set_paragraphs(tx_body, paragraphs, slide):
    """Замена текста по абзацам и прогонам. Стили прогонов сохраняются.

    Наравне с прогонами a:r обрабатываются поля a:fld (TxLink): так набраны
    места «73-е» в блоке ресурсов — внутри поля те же rPr и a:t.
    """
    own = tx_body.findall(f'{{{A}}}p')
    # Абзацев больше, чем в шаблоне: дописываем клоны последнего — так
    # описание энергосектора ложится в правую колонку любым числом абзацев.
    # Правило то же, что в content.js и exportPptx.js.
    while own and len(own) < len(paragraphs):
        clone = copy.deepcopy(own[-1])
        own[-1].addnext(clone)
        own.append(clone)
    for index, paragraph in enumerate(own):
        if index >= len(paragraphs):
            break
        runs = [el for el in paragraph
                if el.tag in (f'{{{A}}}r', f'{{{A}}}fld')
                and el.find(f'{{{A}}}t') is not None]
        texts = paragraphs[index]
        # None — замены нет, абзац остаётся как в шаблоне (так же в content.js
        # и exportPptx.js)
        if texts is None:
            continue
        if isinstance(texts, dict):
            _set_bullet(paragraph, texts.get('bullet'), texts.get('marginLeft'))
            texts = texts.get('runs') or []

        # абзац без текста маркер не рисует: списки проектов добиваются
        # пустыми абзацами до числа абзацев шаблона, и PowerPoint оставлял
        # под последним пунктом «сироту»-буллит
        if not any(str((t.get('t') if isinstance(t, dict) else t) or '').strip()
                   for t in texts):
            _set_bullet(paragraph, None, None)

        # текста больше, чем прогонов в шаблоне: дописываем копии последнего,
        # иначе хвост абзаца молча потерялся бы в выгрузке
        while runs and len(runs) < len(texts):
            clone = _clone_run(runs[-1])
            runs[-1].addnext(clone)
            runs.append(clone)
        for run_index, run in enumerate(runs):
            node = run.find(f'{{{A}}}t')
            if run_index < len(texts):
                replacement = texts[run_index]
                if isinstance(replacement, dict):
                    node.text = str(replacement.get('t') or '')
                    size = replacement.get('sz')
                    if size:
                        run_props = run.find(f'{{{A}}}rPr')
                        if run_props is not None:
                            # content/layout хранит px при 96 dpi; OOXML — 1/100 pt
                            run_props.set('sz', str(round(float(size) * 75)))
                    _set_run_style(run, replacement)
                    href = replacement.get('href')
                    if href:
                        _set_hyperlink(run, href, slide)
                else:
                    node.text = str(replacement)
            else:
                paragraph.remove(run)
        # перенос строки в конце абзаца – остаток образца шаблона: с текстом
        # страны он давал пустую строку под пунктом (правило то же
        # в exportPptx.js)
        tail = [node for node in paragraph if etree.QName(node).localname != 'endParaRPr']
        while tail and etree.QName(tail[-1]).localname == 'br':
            paragraph.remove(tail.pop())


def _column_name(number):
    name = ''
    while number > 0:
        number, remainder = divmod(number - 1, 26)
        name = chr(65 + remainder) + name
    return name


def _set_formula(reference, formula):
    if reference is None:
        return
    node = reference.find(f'{{{C}}}f')
    if node is not None:
        node.text = formula


def _set_chart_formulas(series_nodes, data, sheet_name='data'):
    categories = data.get('categories') or []
    last_row = max(len(categories) + 1, 2)
    escaped = sheet_name.replace("'", "''")
    sheet = f"'{escaped}'"

    for index, ser in enumerate(series_nodes):
        column = _column_name(index + 2)
        tx_ref = ser.find(f'{{{C}}}tx/{{{C}}}strRef')
        _set_formula(tx_ref, f'{sheet}!${column}$1')

        cat = ser.find(f'{{{C}}}cat')
        cat_ref = None if cat is None else cat.find(f'{{{C}}}strRef')
        if cat is not None and cat_ref is None:
            cat_ref = cat.find(f'{{{C}}}numRef')
        _set_formula(cat_ref, f'{sheet}!$A$2:$A${last_row}')

        val_ref = ser.find(f'{{{C}}}val/{{{C}}}numRef')
        _set_formula(val_ref, f'{sheet}!${column}$2:${column}${last_row}')


def _pick_step(value_range):
    if not value_range:
        return 1
    rough = value_range / 8
    magnitude = 10 ** math.floor(math.log10(rough))
    normalized = rough / magnitude
    nice = next((candidate for candidate in (1, 2, 2.5, 5, 10)
                 if normalized <= candidate), 10)
    return nice * magnitude


def _nice_scale(values, axis):
    numbers = [
        value for value in values
        if isinstance(value, (int, float))
        and not isinstance(value, bool)
        and not math.isnan(value)
    ]
    if not numbers:
        return None

    data_max = max(numbers + [0])
    data_min = min(numbers + [0])
    if data_max == 0 and data_min == 0:
        return None

    step = axis.get('val_unit') or _pick_step(data_max - data_min)
    # Границу шаблона держим с допуском: доли структуры генерации сходятся
    # в 100% лишь до пятого знака, и лишняя стотысячная поднимала ось до 120%.
    slack = abs(axis.get('val_max') or axis.get('val_min') or data_max or 1) * 1e-4
    pinned_max = axis.get('val_max')
    if pinned_max is None or pinned_max < data_max - slack:
        pinned_max = None
    pinned_min = axis.get('val_min')
    if pinned_min is None or pinned_min > data_min + slack:
        pinned_min = None

    # Автоматическая граница — как её ставит PowerPoint: к крайнему
    # значению прибавляется 5% размаха, и уже это округляется до деления
    # (4,8 → ось до 6; 150 → до 200). Правило то же в niceScale.
    span = data_max - data_min
    maximum = pinned_max if pinned_max is not None \
        else math.ceil((data_max + 0.05 * span) / step) * step
    minimum = pinned_min if pinned_min is not None \
        else math.floor((data_min - 0.05 * span if data_min < 0 else data_min) / step) * step
    ceiling_cap = axis.get('val_ceiling')
    if pinned_max is None and ceiling_cap is not None and maximum > ceiling_cap:
        maximum = ceiling_cap

    # Запас между самым большим значением и концом оси — доля деления,
    # заданная данными (у ресурсов половина: иначе полоса упирается в край
    # шкалы, и колонке мест в мире не остаётся места — Ангола, 19,2% при оси
    # до 20%). Правило то же, что в niceScale (src/utils/sheetChart.js).
    ceiling = axis.get('val_ceiling')
    headroom = axis.get('val_headroom') or 0
    # деление здесь не крупнее четверти оси: у оси в одно-два деления
    # половина деления — это половина графика (Бурунди: 0,057% при оси
    # до 0,2% вместо 0,1%), правило то же, что в niceScale
    if (pinned_max is None and headroom
            and maximum - data_max < min(step, (maximum - minimum) / 4) * headroom
            and (ceiling is None or maximum + step <= ceiling)):
        maximum += step

    return minimum, maximum, step


PLOT_TAGS = ('barChart', 'lineChart', 'areaChart', 'scatterChart',
             'pieChart', 'doughnutChart')


def _axis_series(root, data):
    """Ряды каждой оси значений: комбинированная диаграмма делит их.

    В блоке населения столбцы стоят на левой оси, а медианный возраст —
    на правой; общая шкала на обе оси растягивала линию до столбцов.
    """
    series = data.get('series') or []
    groups = {}
    chart = root.find(f'.//{{{C}}}plotArea')
    if chart is None:
        return groups

    # ряды в файле идут подряд по типам диаграмм, поэтому нумеруем их
    # сквозным счётчиком — тот же порядок, в котором приходят данные
    position = 0
    for plot in chart:
        tag = etree.QName(plot).localname
        if tag not in PLOT_TAGS:
            continue
        stacked = False
        grouping = plot.find(f'{{{C}}}grouping')
        if grouping is not None:
            stacked = grouping.get('val') in ('stacked', 'percentStacked')
        count = len(plot.findall(f'{{{C}}}ser'))
        items = series[position:position + count]
        position += count
        if not items:
            continue
        for axis in plot.findall(f'{{{C}}}axId'):
            groups.setdefault(axis.get('val'), []).extend(
                _stack_values(items) if stacked else _flat_values(items)
            )
    return groups


def _flat_values(series):
    return [value for item in series for value in (item.get('values') or [])]


def _stack_values(series):
    count = max((len(item.get('values') or []) for item in series), default=0)
    return [
        sum((item.get('values') or [])[index]
            for item in series
            if index < len(item.get('values') or [])
            and (item.get('values') or [])[index] is not None)
        for index in range(count)
    ]


def _chart_scale_values(root, data):
    grouping = root.find(f'.//{{{C}}}grouping')
    stacked = grouping is not None \
        and grouping.get('val') in ('stacked', 'percentStacked')
    series = data.get('series') or []
    if not stacked:
        return [
            value
            for item in series
            for value in (item.get('values') or [])
        ]

    count = max(
        [len(data.get('categories') or [])]
        + [len(item.get('values') or []) for item in series]
    )
    return [
        sum((item.get('values') or [])[index]
            if index < len(item.get('values') or [])
            and (item.get('values') or [])[index] is not None
            else 0
            for item in series)
        for index in range(count)
    ]


def _numeric_attr(parent, name):
    node = parent.find(f'{{{C}}}{name}')
    if node is None or node.get('val') in (None, ''):
        return None
    try:
        return float(node.get('val'))
    except ValueError:
        return None


def _set_numeric_attr(parent, name, value):
    node = parent.find(f'{{{C}}}{name}')
    if node is None:
        node = etree.SubElement(parent, f'{{{C}}}{name}')
    node.set('val', f'{value:.12g}')


# Область построения графика ресурсов: слева подписи ресурсов, справа —
# колонка мест. Без явной рамки PowerPoint растягивает полосы почти на всю
# ширину блока, и подпись доли наезжает на место.
RESOURCE_PLOT_LEFT = 0.24  # доля рамки под подписи ресурсов


def _set_resource_plot_area(root, box):
    """Фиксирует рамку области построения у графика ресурсов."""
    plot = root.find(f'.//{{{C}}}plotArea')
    if plot is None or not box:
        return
    _, _, width, height = box
    layout = plot.find(f'{{{C}}}layout')
    if layout is None:
        layout = etree.Element(f'{{{C}}}layout')
        plot.insert(0, layout)
    for node in list(layout):
        layout.remove(node)

    manual = etree.SubElement(layout, f'{{{C}}}manualLayout')
    etree.SubElement(manual, f'{{{C}}}layoutTarget', val='inner')
    etree.SubElement(manual, f'{{{C}}}xMode', val='edge')
    etree.SubElement(manual, f'{{{C}}}yMode', val='edge')
    values = {
        'x': RESOURCE_PLOT_LEFT,
        'y': RESOURCE_PLOT_TOP / height,
        'w': (width * (1 - RESOURCE_PLOT_LEFT) - RESOURCE_PLOT_RIGHT) / width,
        'h': (height - RESOURCE_PLOT_TOP - RESOURCE_PLOT_BOTTOM) / height,
    }
    for name, value in values.items():
        etree.SubElement(manual, f'{{{C}}}{name}', val=f'{value:.6f}')


def _category_width(data, width):
    """Сколько занимают подписи категорий — как в веб-версии."""
    longest = max(
        (len(str(name)) for name in (data.get('categories') or [])), default=0
    )
    return min(width * 0.45, LEGEND_GLYPH * 9.33 * longest + 10)


def _primary_axes(root):
    """Оси первой диаграммы области построения.

    У комбинированной диаграммы населения столбцы стоят на левой оси,
    а медианный возраст — на правой, своим порядком величин. Шаг,
    максимум и потолок из данных относятся только к главной оси:
    шаг 10 тыс. человек на оси возраста давал деление «10000» при
    шкале 0–45. Правило то же в exportPptx.js.
    """
    plot = root.find(f'.//{{{C}}}plotArea')
    if plot is None:
        return None
    for node in plot:
        if etree.QName(node).localname in PLOT_TAGS:
            return {axis.get('val') for axis in node.findall(f'{{{C}}}axId')}
    return None


def _set_value_axis_scale(root, data, box=None):
    grouping = root.find(f'.//{{{C}}}grouping')
    axis_groups = _axis_series(root, data)
    primary = _primary_axes(root)
    for axis in root.iter(f'{{{C}}}valAx'):
        scaling = axis.find(f'{{{C}}}scaling')
        if scaling is None:
            continue
        # у комбинированной диаграммы каждая ось живёт своими рядами
        own = axis.find(f'{{{C}}}axId')
        axis_values = axis_groups.get(own.get('val')) if own is not None else None
        values = axis_values if axis_values else _chart_scale_values(root, data)
        # вторая ось комбинированной диаграммы держит шкалу шаблона
        главная = (primary is None or own is None
                   or own.get('val') in primary)
        # У стопроцентного стека шкала по определению 0–100%: в шаблоне
        # граница не задана, и лишняя миллионная от округления долей
        # уводила ось на 120%.
        percent = grouping is not None and grouping.get('val') == 'percentStacked'
        scale = _nice_scale(values, {
            'val_min': 0 if percent else _numeric_attr(scaling, 'min'),
            # максимум страна может задать сама: у сельского хозяйства
            # шаблонная ось зафиксирована под цифры Мадагаскара
            'val_max': data.get('valMax') if главная and data.get('valMax') is not None
            else (1 if percent else _numeric_attr(scaling, 'max')),
            # шаг оси страна может задать сама: у торговли с Россией суммы
            # разного порядка, и шаблонный шаг давал то десяток делений,
            # то одно
            'val_unit': (data.get('valUnit') if главная else None)
            or _numeric_attr(axis, 'majorUnit'),
            # потолок шкалы: доля мировой добычи не бывает больше 100%
            'val_ceiling': data.get('valCeiling') if главная else None,
            # запас до конца оси в долях деления (у ресурсов — половина)
            'val_headroom': data.get('valHeadroom') if главная else None,
        })
        if scale is None:
            continue
        minimum, maximum, step = scale
        _set_numeric_attr(scaling, 'min', minimum)
        _set_numeric_attr(scaling, 'max', maximum)
        _set_numeric_attr(axis, 'majorUnit', step)
        # Шкала уходит ниже нуля (спад ВВП у Южного Судана): подписи
        # категорий «рядом с осью» PowerPoint рисует на нулевой линии,
        # поверх графика. Опускаем их под область построения — как в вебе.
        # Правило то же в exportPptx.js.
        if minimum < 0:
            for cat_axis in root.iter(f'{{{C}}}catAx'):
                label_pos = cat_axis.find(f'{{{C}}}tickLblPos')
                if label_pos is not None:
                    label_pos.set('val', 'low')

        # страна может переопределить формат делений оси (ресурсы: «0%»);
        # как шаг и максимум, он относится только к главной оси — иначе
        # ось медианного возраста получала «0,0 10,0 20,0»
        val_fmt = data.get('valNumFmt') if главная else None
        if val_fmt:
            number_format = axis.find(f'{{{C}}}numFmt')
            if number_format is None:
                number_format = etree.Element(f'{{{C}}}numFmt')
                tick = axis.find(f'{{{C}}}majorTickMark')
                index = list(axis).index(tick) if tick is not None else len(axis)
                axis.insert(index, number_format)
            number_format.set('formatCode', val_fmt)
            number_format.set('sourceLinked', '0')


def _hide_thin_value_labels(root, box, ident):
    """Прячет подписи оси значений, когда полоса под областью построения
    тоньше строки.

    У запаркованных блоков ресурсов (Лесото, Эсватини, Южный Судан) график
    высотой 39 px, а под осью ручной рамкой оставлено 5 px: PowerPoint
    писал подписи поверх подписи под графиком. Правило то же в веб-версии
    (SheetChart.jsx, valueTickRoom) и в exportPptx.js.
    """
    if not box or not ident or ident == RESOURCE_CHART_ID:
        return
    horizontal = root.find(f'.//{{{C}}}barChart/{{{C}}}barDir[@val="bar"]')
    plot = chart_plot(ident)
    if horizontal is None or not plot:
        return
    bottom = box[3] * (1 - (plot.get('y') or 0) - (plot.get('h') or 1))
    font = (chart_axis(ident) or {}).get('valFont') or {}
    if bottom >= (font.get('sz') or 9.33) * 1.2:
        return
    for axis in root.iter(f'{{{C}}}valAx'):
        position = axis.find(f'{{{C}}}tickLblPos')
        if position is not None:
            position.set('val', 'none')


def _tick_label(value, code):
    """Подпись деления оси — копия makeFormatter из src/utils/sheetChart.js."""
    decimals = 0
    if '.' in code:
        decimals = len(code.split('.', 1)[1].split('%')[0].rstrip('_-" '))
    number = value * 100 if '%' in code else value
    text = f'{number:,.{decimals}f}'
    # разряды разделяются, только если так задано в формате («#,##0»);
    # формата нет — значит разделяются, как в formatNumber веб-версии
    if code and ',' not in code and '\\ ' not in code:
        text = text.replace(',', '')
    else:
        text = text.replace(',', '\u00a0')
    return text + ('%' if '%' in code else '')


def _value_tick_labels(root):
    """Подписи делений оси значений по шкале, уже записанной в файл."""
    axis = next(iter(root.iter(f'{{{C}}}valAx')), None)
    if axis is None:
        return []
    scaling = axis.find(f'{{{C}}}scaling')
    minimum = _numeric_attr(scaling, 'min') if scaling is not None else None
    maximum = _numeric_attr(scaling, 'max') if scaling is not None else None
    step = _numeric_attr(axis, 'majorUnit')
    if minimum is None or maximum is None or not step:
        return []
    number_format = axis.find(f'{{{C}}}numFmt')
    code = (number_format.get('formatCode') or '') if number_format is not None else ''
    labels, value = [], minimum
    while value <= maximum + step / 1000 and len(labels) < 100:
        labels.append(_tick_label(value, code))
        value += step
    return labels


def _line_category_step(root, data, box, ident):
    """Шаг подписей категорий линейного графика.

    Копия lineCategoryStep из SheetChart.jsx: девять лет в рамке 185 px
    (добыча Лесото, Эсватини, Южного Судана) слились бы в «201620172018»,
    и веб показывает каждый второй год. PowerPoint прореживает подписи
    по-своему, поэтому шаг пишется в файл явно. Правило то же
    в exportPptx.js.
    """
    categories = data.get('categories') or []
    if not box or not ident or len(categories) < 2:
        return 1
    if root.find(f'.//{{{C}}}lineChart') is None:
        return 1
    axis = chart_axis(ident) or {}
    width = box[2]
    plot = chart_plot(ident)
    if plot:
        axis_width = round((plot.get('x') or 0) * width)
    else:
        size = (axis.get('valFont') or {}).get('sz') or 9.33
        longest = max((len(text) for text in _value_tick_labels(root)), default=0)
        axis_width = max(26, round(longest * size * 0.58) + 8)
    cat_size = (axis.get('catFont') or {}).get('sz') or 9.33
    room = max((len(str(name)) for name in categories), default=1) * cat_size * 0.6 + 6
    fits = max(math.floor((width - axis_width) / room), 1)
    return max(1, math.ceil(len(categories) / fits))


def _set_category_label_skip(root, step):
    """Пишет шаг подписей категорий (c:tickLblSkip) в оси категорий."""
    for axis in root.iter(f'{{{C}}}catAx'):
        node = axis.find(f'{{{C}}}tickLblSkip')
        if step <= 1:
            if node is not None:
                axis.remove(node)
            continue
        if node is None:
            node = etree.Element(f'{{{C}}}tickLblSkip')
            # порядок детей оси задан схемой: tickLblSkip идёт после
            # lblOffset и перед tickMarkSkip/noMultiLvlLbl
            anchor = axis.find(f'{{{C}}}tickMarkSkip')
            if anchor is None:
                anchor = axis.find(f'{{{C}}}noMultiLvlLbl')
            if anchor is None:
                anchor = axis.find(f'{{{C}}}extLst')
            if anchor is not None:
                anchor.addprevious(node)
            else:
                axis.append(node)
        node.set('val', str(step))


def _is_missing(value):
    return value is None or (
        isinstance(value, float) and math.isnan(value)
    )


def _prune_stale_labels(ser, values):
    labels = ser.find(f'{{{C}}}dLbls')
    if labels is None:
        return
    for label in list(labels.findall(f'{{{C}}}dLbl')):
        idx = label.find(f'{{{C}}}idx')
        try:
            index = int(idx.get('val')) if idx is not None else -1
        except (TypeError, ValueError):
            index = -1
        if index < 0 or index >= len(values) or _is_missing(values[index]):
            labels.remove(label)


LABEL_FLAGS = ('showVal', 'showCatName', 'showSerName', 'showPercent')


def _labels_enabled(labels):
    return any(
        (labels.find(f'{{{C}}}{name}') is not None)
        and labels.find(f'{{{C}}}{name}').get('val') == '1'
        for name in LABEL_FLAGS
    )


def _set_label_format(labels, format_code, from_country=False):
    if not format_code:
        return
    # Явный формат подписей из шаблона не перебивается форматом ряда или
    # оси: у бублика инвесторов ряд хранит доли с форматом 0.00%, а
    # подписи нарочно округлены до целых (0%). Формат, заданный страной
    # (labelNumFmt), главнее шаблона, как и в вебе.
    existing = labels.find(f'{{{C}}}numFmt')
    if (not from_country and existing is not None
            and existing.get('sourceLinked') == '0'):
        return
    number_format = labels.find(f'{{{C}}}numFmt')
    if number_format is None:
        number_format = etree.Element(f'{{{C}}}numFmt')
        index = next((
            position for position, node in enumerate(labels)
            if node.tag not in (f'{{{C}}}dLbl', f'{{{C}}}delete')
        ), len(labels))
        labels.insert(index, number_format)
    number_format.set('formatCode', format_code)
    number_format.set('sourceLinked', '0')


def _upsert_label(labels, index):
    """Подпись одной точки: dLbl с её номером. Разметка шаблона расставлена
    под цифры Мадагаскара, поэтому от найденной подписи остаётся только
    номер — остальное собирается заново."""
    label = next((
        item for item in labels.findall(f'{{{C}}}dLbl')
        if item.find(f'{{{C}}}idx') is not None
        and item.find(f'{{{C}}}idx').get('val') == str(index)
    ), None)
    if label is None:
        label = etree.Element(f'{{{C}}}dLbl')
        etree.SubElement(label, f'{{{C}}}idx', val=str(index))
        position = next((
            offset for offset, node in enumerate(labels)
            if node.tag != f'{{{C}}}dLbl'
        ), len(labels))
        labels.insert(position, label)

    for node in list(label):
        if node.tag != f'{{{C}}}idx':
            label.remove(node)
    return label


# Порядок узлов внутри dLbl задан схемой OOXML, флаги показа обязательны:
# без них PowerPoint считает подпись пустой. Копия POINT_LABEL_FLAGS
# из src/utils/exportPptx.js.
POINT_LABEL_FLAGS = (
    ('showLegendKey', '0'), ('showVal', '1'), ('showCatName', '0'),
    ('showSerName', '0'), ('showPercent', '0'), ('showBubbleSize', '0'),
)


def _upsert_label_delete(labels, index):
    # PowerPoint хранит скрытую подпись как минимальный dLbl: idx + delete.
    # delete вместе со старым manualLayout повреждает диаграмму.
    label = _upsert_label(labels, index)
    deleted = etree.SubElement(label, f'{{{C}}}delete')
    deleted.set('val', '1')


def _upsert_label_format(labels, index, format_code):
    """Свой формат числа у одной подписи: в торговле с Россией крупные
    позиции пишутся целыми, а мелкие — десятыми и сотыми, иначе они
    читаются как «0». Оформление (spPr, txPr) — у общих подписей ряда:
    без своего PowerPoint рисует такую подпись кеглем 10 pt. Правило то
    же, что в sheetChart.js и exportPptx.js."""
    label = _upsert_label(labels, index)
    number_format = etree.SubElement(label, f'{{{C}}}numFmt')
    number_format.set('formatCode', format_code)
    number_format.set('sourceLinked', '0')
    for name in ('spPr', 'txPr'):
        style = labels.find(f'{{{C}}}{name}')
        if style is not None:
            label.append(copy.deepcopy(style))
    position = labels.find(f'{{{C}}}dLblPos')
    if position is not None:
        etree.SubElement(label, f'{{{C}}}dLblPos', val=position.get('val'))
    for name, value in POINT_LABEL_FLAGS:
        etree.SubElement(label, f'{{{C}}}{name}', val=value)


def _label_color_on(fill):
    """Цвет подписи внутри сегмента: на тёмной заливке белый, на светлой
    чёрный. Копия labelColorOn из src/utils/sheetChart.js."""
    hex_color = str(fill or '').replace('#', '')
    if len(hex_color) != 6:
        return None

    def channel(offset):
        value = int(hex_color[offset:offset + 2], 16) / 255
        return value / 12.92 if value <= 0.03928 \
            else ((value + 0.055) / 1.055) ** 2.4

    luminance = (
        0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4)
    )
    return '000000' if luminance > 0.4 else 'FFFFFF'


def _drop_auto_title(root):
    """Диаграмме с одним рядом PowerPoint сам ставит заголовок — имя ряда,
    если заголовок не запрещён. У Лесото так над полосой железных дорог
    вырастало «грузовые», а сама полоса ужималась в линию. В шаблоне
    заголовков у диаграмм нет. Правило то же в exportPptx.js."""
    chart = root.find(f'{{{C}}}chart')
    if chart is None or chart.find(f'{{{C}}}title') is not None:
        return
    auto = chart.find(f'{{{C}}}autoTitleDeleted')
    if auto is None:
        auto = etree.Element(f'{{{C}}}autoTitleDeleted')
        chart.insert(0, auto)
    auto.set('val', '1')


def _rebuild_series_labels(series_nodes, data, shifted):
    """Подписи для рядов, подставленных из данных страны.

    В шаблоне показ подписей расставлен по рядам руками: у нулевых
    источников их нет, у остальных цвет текста подобран под заливку.
    Стоит составу рядов измениться (нулевые источники выпадают), как эта
    разметка начинает относиться к чужим рядам — часть значений пропадает
    с полосы. Поэтому подписи берутся у первого ряда шаблона, где они
    включены, а цвет считается от заливки, как в веб-версии.
    """
    if not shifted:
        return

    series_data = data.get('series') or []
    source = next((
        ser.find(f'{{{C}}}dLbls') for ser in series_nodes
        if ser.find(f'{{{C}}}dLbls') is not None
        and _labels_enabled(ser.find(f'{{{C}}}dLbls'))
    ), None)
    if source is None:
        return

    for ser, next_series in zip(series_nodes, series_data):
        color = _label_color_on(next_series.get('color'))
        if color is None:
            continue
        labels = ser.find(f'{{{C}}}dLbls')
        if labels is not None:
            ser.remove(labels)
        labels = copy.deepcopy(source)
        for point in labels.findall(f'{{{C}}}dLbl'):
            labels.remove(point)
        # цвет текста в шаблоне схемный (bg1 — белый, tx1 — чёрный),
        # поэтому заливка заменяется целиком
        for fill in labels.findall(f'{{{C}}}txPr//{{{A}}}solidFill'):
            for node in list(fill):
                fill.remove(node)
            etree.SubElement(fill, f'{{{A}}}srgbClr', val=color)
        anchor = ser.find(f'{{{C}}}cat')
        if anchor is None:
            anchor = ser.find(f'{{{C}}}val')
        ser.insert(
            ser.index(anchor) if anchor is not None else len(ser), labels
        )


# Единицы отображения оси («тысячи» у населения): PowerPoint делит на них
# и подписи значений рядов этой оси, а формат подписи из данных делит сам
# (хвостовая запятая, так его читает веб). Без поправки подпись делилась
# дважды: 12 014 тыс. человек давали «0». Правило то же в exportPptx.js.
UNIT_POWERS = {
    'hundreds': 2, 'thousands': 3, 'tenThousands': 4,
    'hundredThousands': 5, 'millions': 6, 'tenMillions': 7,
    'hundredMillions': 8, 'billions': 9, 'trillions': 12,
}


def _unit_commas(root, ser):
    group = ser.getparent()
    ids = {node.get('val') for node in group.findall(f'{{{C}}}axId')}
    axis = next((
        node for node in root.iter(f'{{{C}}}valAx')
        if node.find(f'{{{C}}}axId') is not None
        and node.find(f'{{{C}}}axId').get('val') in ids
    ), None)
    units = None if axis is None else axis.find(f'{{{C}}}dispUnits')
    if units is None:
        return 0
    built_in = units.find(f'{{{C}}}builtInUnit')
    custom = units.find(f'{{{C}}}custUnit')
    power = 0
    if built_in is not None:
        power = UNIT_POWERS.get(built_in.get('val'), 0)
    elif custom is not None:
        try:
            power = math.log10(float(custom.get('val')))
        except (TypeError, ValueError):
            power = 0
    if abs(power - round(power)) > 1e-9 or round(power) % 3:
        return 0
    return round(power) // 3


def _without_unit(format_code, commas):
    if not commas or not format_code:
        return format_code
    # запятые-деление стоят сразу за последним знаком цифры (0, #, ?),
    # дальше может идти подпись: '#,##0," тыс."', в кавычках — с любыми
    # знаками
    sections = []
    for section in format_code.split(';'):
        match = re.match(r'^(.*[0#?])(,+)((?:"[^"]*"|[^0#?"])*)$', section)
        if match is None:
            sections.append(section)
            continue
        head, tail, rest = match.groups()
        sections.append(head + tail[:max(0, len(tail) - commas)] + rest)
    return ';'.join(sections)


def _sync_data_labels(root, series_nodes, data):
    axis_format = root.find(f'.//{{{C}}}valAx/{{{C}}}numFmt')
    axis_format = None if axis_format is None \
        else axis_format.get('formatCode')
    labeled_series = []
    data_series = data.get('series') or []

    for series_index, ser in enumerate(series_nodes):
        labels = ser.find(f'{{{C}}}dLbls')
        if labels is None:
            labeled_series.append(False)
            continue

        enabled = _labels_enabled(labels)
        labeled_series.append(enabled)
        if not enabled:
            for label in labels.findall(f'{{{C}}}dLbl'):
                labels.remove(label)
            continue

        # Точечные правки подписей из данных страны: у стека дорог сегмент
        # мельче порога остаётся без подписи. Правки шаблона снимаются
        # целиком — они были расставлены под цифры Мадагаскара. Правило то
        # же, что в content.js и exportPptx.js.
        commas = _unit_commas(root, ser)
        manual_points = (data_series[series_index].get('labels') or {}) \
            .get('points') if series_index < len(data_series) else None
        if manual_points is not None:
            for label in labels.findall(f'{{{C}}}dLbl'):
                labels.remove(label)
            for index, point in manual_points.items():
                if (point or {}).get('delete'):
                    _upsert_label_delete(labels, int(index))
                elif (point or {}).get('numFmt'):
                    _upsert_label_format(
                        labels, int(index),
                        _without_unit(point['numFmt'], commas)
                    )

        series_format = ser.findtext(
            f'.//{{{C}}}val/{{{C}}}numRef/'
            f'{{{C}}}numCache/{{{C}}}formatCode'
        )
        _set_label_format(
            labels,
            # формат подписей страна может задать сама: у мелких долей
            # шаблонные десятые давали бы «0,0%» на каждой полосе
            _without_unit(
                data.get('labelNumFmt')
                or (series_format if series_format and series_format != 'General'
                    else axis_format),
                commas,
            ),
            bool(data.get('labelNumFmt')),
        )

        # Одинаковые значения гасятся только у линий: там подписи стоят в
        # одной точке (стык факта и прогноза). В стеке равные доли лежат
        # на разных сегментах, и убирать вторую нельзя.
        if root.find(f'.//{{{C}}}lineChart') is None:
            continue

        values = data_series[series_index].get('values') or []
        for index, value in enumerate(values):
            if _is_missing(value):
                continue
            duplicate = any(
                labeled_series[other_index]
                and index < len(data_series[other_index].get('values') or [])
                and (data_series[other_index].get('values') or [])[index]
                == value
                for other_index in range(series_index)
            )
            if duplicate:
                _upsert_label_delete(labels, index)


# Маркер с отступами занимает у PowerPoint около 2,2 кегля — снято с
# выгрузки: при меньшей оценке шестой партнёр не влезал в легенду.
LEGEND_MARKER = 2.2
LEGEND_GLYPH = 0.53  # средняя ширина знака Arial в долях кегля
LEGEND_LINE_HEIGHT = 1.5  # строка легенды в PowerPoint выше кегля
LEGEND_MIN_SIZE = 4.0  # мельче легенда нечитаема даже на A3
PX_PER_FONT_UNIT = 75  # sz="700" в XML — это 9.33 px листа


# Высота строки вертикальной легенды-колонки: строки переносов внутри
# пункта у PowerPoint плотнее, чем зазор между пунктами, поэтому множитель
# меньше общего LEGEND_LINE_HEIGHT. Калибровка по шаблону: шесть пунктов
# калорийности Мадагаскара стоят шаблонным кеглем 9,33 в боксе 74 px —
# модель обязана их не ужимать. Копия LEGEND_VERTICAL_LINE в sheetChart.js.
LEGEND_VERTICAL_LINE = 1.28


def _legend_item_lines(name, column_width, size):
    """Строк займёт пункт вертикальной легенды: жадный перенос по словам,
    как его делает PowerPoint; первая строка короче на маркер.
    Копия legendItemLines из sheetChart.js."""
    words = [word for word in str(name).split() if word]
    if not words:
        return 1
    lines = 1
    room = column_width - LEGEND_MARKER * size
    empty = True  # строка пока пуста — пробел перед словом не нужен
    for word in words:
        width = len(word) * LEGEND_GLYPH * size
        needed = width if empty else width + LEGEND_GLYPH * size
        if needed <= room:
            room -= needed
            empty = False
            continue
        lines += 1
        room = column_width - width
        empty = False
    return lines


def _legend_font_size(names, box_w, box_h, font_px, strict_width=False):
    """Кегль легенды, при котором в бокс влезают все пункты.

    Копия legendLayout из src/utils/sheetChart.js: PowerPoint кладёт пункты
    подряд и переносит строку по факту, поэтому считается суммарная ширина,
    а не колонка по самому длинному названию. Иначе шесть коротких названий
    партнёров зря разъезжались бы на две строки.
    """
    if not names or not box_w or not box_h:
        return font_px

    widths = [
        (LEGEND_MARKER + LEGEND_GLYPH * len(str(name))) * font_px for name in names
    ]
    total, longest = sum(widths), max(widths)
    size = font_px
    while size >= LEGEND_MIN_SIZE:
        scale = size / font_px
        # сперва одна строка подряд, иначе колонки по самому длинному пункту
        inline = total * scale <= box_w * 0.98
        if inline:
            columns = len(names)
        else:
            columns = max(1, int(box_w * 0.98 / (longest * scale)))
        if not inline and columns == 1 and not strict_width:
            # вертикальная колонка: переносы длинных имён по словам тоже
            # занимают высоту («Прочие растительные масла» у Гамбии
            # растягивал легенду калорийности, и нижние пункты резались)
            lines = sum(
                _legend_item_lines(name, box_w * 0.98, size)
                for name in names
            )
            if lines * LEGEND_VERTICAL_LINE * size <= box_h * 0.98:
                return size
            size -= 0.05
            continue
        rows = math.ceil(len(names) / columns)
        # пункт шире своей колонки PowerPoint переносит на вторую строку,
        # и нижние пункты уходят за край бокса — у вертикальной легенды
        # круговых это критично, поэтому там ширина обязательна
        too_wide = strict_width and not inline \
            and longest * scale > box_w * 0.98 / columns
        # запас по высоте: PowerPoint режет строку, которая упирается в край
        if not too_wide and rows * LEGEND_LINE_HEIGHT * size <= box_h * 0.95:
            return size
        size -= 0.05
    return LEGEND_MIN_SIZE


def _label_width(value, format_code, font_px):
    """Ширина подписи значения в px — по формату из шаблона."""
    code = format_code or ''
    decimals = 0
    if '.' in code:
        decimals = len(code.split('.', 1)[1].split('%')[0].rstrip('_-" '))
    number = value * 100 if '%' in code else value
    text = f'{number:.{decimals}f}' + ('%' if '%' in code else '')
    return LEGEND_GLYPH * font_px * len(text)


def _hide_tight_labels(root, series_nodes, data, box):
    """Гасит подписи долей, которые уже своего сегмента.

    Копия правила fitsInsideSegment из веб-версии: в шаблоне такие подписи
    убраны руками, но состав рядов у стран разный, поэтому решает ширина
    самого сегмента — иначе проценты соседних долей налезают друг на друга.
    """
    series_data = data.get('series') or []
    horizontal = root.find(f'.//{{{C}}}barChart/{{{C}}}barDir[@val="bar"]')
    stacked = root.find(f'.//{{{C}}}barChart/{{{C}}}grouping[@val="stacked"]')
    if horizontal is None or stacked is None or not box or not series_data:
        return

    plot = root.find(f'.//{{{C}}}plotArea/{{{C}}}layout/{{{C}}}manualLayout')
    plot_w = box[2] * (_manual_value(plot, 'w') if plot is not None else 1)
    totals = [
        sum(
            value for series in series_data
            for value in [(series.get('values') or [0] * 99)[index]]
            if isinstance(value, (int, float))
        )
        for index in range(len(series_data[0].get('values') or []))
    ]

    for ser, next_series in zip(series_nodes, series_data):
        labels = ser.find(f'{{{C}}}dLbls')
        if labels is None or not _labels_enabled(labels):
            continue
        font_px = 8.0
        font = labels.find(f'{{{C}}}txPr//{{{A}}}defRPr')
        if font is not None and font.get('sz'):
            font_px = float(font.get('sz')) / PX_PER_FONT_UNIT
        number_format = labels.find(f'{{{C}}}numFmt')
        format_code = number_format.get('formatCode') \
            if number_format is not None else ''

        for index, value in enumerate(next_series.get('values') or []):
            if _is_missing(value) or not totals[index]:
                continue
            segment = plot_w * value / totals[index]
            width = _label_width(value, format_code, font_px)
            if segment < 0.8 * width:
                _upsert_label_delete(labels, index)


def _show_legend_entries(root, count, data=None):
    """Возвращает в легенду записи, скрытые в шаблоне.

    Скрытие привязано к позиции ряда: в шаблоне так убраны партнёры с
    нулевыми долями. У страны на этих местах стоят свои данные, и запись
    легенды должна вернуться — иначе полоса на графике есть, а в легенде
    её нет. Ряд без имени в легенде не показывается: в графике калорийности
    столбец Африки — служебный ряд, и запись выглядела бы пустым квадратом.
    """
    legend = root.find(f'.//{{{C}}}legend')
    if legend is None:
        return
    names = [series.get('name') for series in ((data or {}).get('series') or [])]
    # PowerPoint нумерует записи легенды в порядке показа, а у накопительных
    # столбцов он обратный порядку рядов: idx 0 — это последний ряд.
    bar_dir = root.find(f'.//{{{C}}}barDir')
    grouping = root.find(f'.//{{{C}}}grouping')
    reversed_order = (
        bar_dir is not None and bar_dir.get('val') == 'col'
        and grouping is not None and grouping.get('val') in ('stacked', 'percentStacked')
    )
    shown = list(reversed(names)) if reversed_order else names
    for entry in legend.findall(f'{{{C}}}legendEntry'):
        index = entry.find(f'{{{C}}}idx')
        deleted = entry.find(f'{{{C}}}delete')
        if deleted is None or index is None:
            continue
        position = int(index.get('val'))
        # ряд без имени остаётся скрытым: в графике калорийности столбец
        # Африки — служебный, его запись была бы пустым квадратом
        if position < len(shown) and not str(shown[position] or '').strip():
            continue
        if position < count:
            legend.remove(entry)


def _legend_box_width(names, box_x, box_w, chart_w, font_px):
    """Ширина бокса легенды, при которой имя встаёт в одну строку.

    Копия fitLegendBox из src/utils/sheetChart.js: в шаблоне бокс подогнан
    под названия Мадагаскара, а у других стран они длиннее. PowerPoint бокс
    не расширяет — он переносит название на вторую строку и режет пункты,
    не влезшие по высоте (так пропадали «Другие страны»).
    """
    longest = max(
        (LEGEND_MARKER + LEGEND_GLYPH * len(str(name))) * font_px for name in names
    )
    room = max(1 - box_x - 0.015, box_w)   # до правого края рамки
    return min(max(box_w, longest / chart_w), room)


def _fit_legend(root, data, box):
    """Подгоняет бокс и кегль легенды с ручной раскладкой под имена пунктов."""
    legend = root.find(f'.//{{{C}}}legend')
    manual = None if legend is None \
        else legend.find(f'{{{C}}}layout/{{{C}}}manualLayout')
    # у круговых в легенде стоят категории, а не ряды
    is_pie = root.find(f'.//{{{C}}}doughnutChart') is not None \
        or root.find(f'.//{{{C}}}pieChart') is not None
    names = list(data.get('categories') or []) if is_pie \
        else [series.get('name') for series in (data.get('series') or [])]
    # ряды без имени в легенде не показываются (служебный столбец Африки
    # у калорийности) — они не отключают подгонку и не занимают место.
    # Правило то же в вебе (legendPayload) и exportPptx.js.
    names = [name for name in names if str(name or '').strip()]
    if manual is None or not box or not names:
        return

    sizes = legend.findall(f'{{{C}}}txPr//{{{A}}}defRPr')
    font_px = float(sizes[0].get('sz') or 700) / PX_PER_FONT_UNIT if sizes else 9.33
    width = _manual_value(manual, 'w')
    # бокс расширяется только у круговых: у полосовых легенда стоит над
    # графиком, и веб рисует её строго по шаблонной рамке
    if is_pie:
        width = _legend_box_width(
            names, _manual_value(manual, 'x'), width, box[2], font_px
        )
        width_node = manual.find(f'{{{C}}}w')
        if width_node is not None:
            width_node.set('val', f'{width:.6f}')

    box_w = width * box[2]
    box_h = _manual_value(manual, 'h') * box[3]
    for size in sizes:
        size_px = float(size.get('sz') or 700) / PX_PER_FONT_UNIT
        fitted = _legend_font_size(names, box_w, box_h, size_px, is_pie)
        size.set('sz', str(max(int(round(fitted * PX_PER_FONT_UNIT)), 100)))


def _manual_value(manual, name):
    node = manual.find(f'{{{C}}}{name}')
    return float(node.get('val')) if node is not None else 0.0


# Доля сектора, начиная с которой у бублика подписывается значение.
PIE_LABEL_MIN_SHARE = 0.03


def _hide_small_pie_labels(root, data):
    """Гасит подписи долей бублика не больше 3%.

    Правило то же, что в веб-версии: у мелких соседних секторов подписи
    неизбежно наезжают друг на друга, а само значение читается из легенды.
    """
    if root.find(f'.//{{{C}}}doughnutChart') is None             and root.find(f'.//{{{C}}}pieChart') is None:
        return
    for ser, series_data in zip(
            root.iter(f'{{{C}}}ser'), data.get('series') or []):
        labels = ser.find(f'{{{C}}}dLbls')
        if labels is None or not _labels_enabled(labels):
            continue
        for index, value in enumerate(series_data.get('values') or []):
            if _is_missing(value):
                continue
            if float(value) <= PIE_LABEL_MIN_SHARE + 1e-9:
                _upsert_label_delete(labels, index)


PIE_LABEL_MARGIN = 11.0  # px листа от края кольца до подписи


def _pie_label_offsets(values, box, plot, hole):
    """Сдвиги подписей круговой: доли страны → позиция за краем кольца.

    В шаблоне подписи растащены мышью под доли Мадагаскара, и у другой
    страны те же сдвиги уносят процент в чужой сектор. PowerPoint сам умеет
    ставить подпись бублика только внутри кольца, где на тёмной заливке
    чёрный текст не читается, поэтому сдвиги считаются заново — от середины
    кольца наружу по углу своего сектора, как их рисует веб-версия.
    """
    total = sum(float(v) for v in values if not _is_missing(v))
    if not total or not box:
        return []

    width, height = box[2], box[3]
    if plot:
        size = min(plot.get('w', 1) * width, plot.get('h', 1) * height)
    else:
        size = min(width, height)
    outer = size / 2
    middle = (outer + outer * (hole or 50) / 100) / 2
    shift = outer + PIE_LABEL_MARGIN - middle

    offsets = []
    passed = 0.0
    for value in values:
        share = 0.0 if _is_missing(value) else float(value) / total
        # сектора идут от 12 часов по часовой стрелке
        angle = math.radians(90 - (passed + share / 2) * 360)
        passed += share
        offsets.append({
            'x': math.cos(angle) * shift / width,
            'y': -math.sin(angle) * shift / height,
        })
    return offsets


def _set_pie_label_offsets(root, data, box, plot):
    """Проставляет подписям круговой сдвиги, посчитанные по её долям.

    У диаграмм запаркованных блоков доли шаблонные, а подписи автор
    расставил руками (keepLabelOffsets) — там сдвиги не трогаем.
    """
    if data.get('keepLabelOffsets'):
        return
    if root.find(f'.//{{{C}}}doughnutChart') is None \
            and root.find(f'.//{{{C}}}pieChart') is None:
        return
    hole_node = root.find(f'.//{{{C}}}holeSize')
    hole = float(hole_node.get('val')) if hole_node is not None else 50.0
    for ser, series_data in zip(
            root.iter(f'{{{C}}}ser'), data.get('series') or []):
        labels = ser.find(f'{{{C}}}dLbls')
        if labels is None or not _labels_enabled(labels):
            continue
        offsets = _pie_label_offsets(
            series_data.get('values') or [], box, plot, hole
        )
        for label in labels.findall(f'{{{C}}}dLbl'):
            index_node = label.find(f'{{{C}}}idx')
            if index_node is None:
                continue
            index = int(index_node.get('val'))
            if index >= len(offsets):
                continue
            layout = label.find(f'{{{C}}}layout')
            if layout is None:
                continue
            manual = layout.find(f'{{{C}}}manualLayout')
            if manual is None:
                continue
            for name, value in (('x', offsets[index]['x']), ('y', offsets[index]['y'])):
                node = manual.find(f'{{{C}}}{name}')
                if node is not None:
                    node.set('val', f'{value:.6f}')


def _sync_chart_layout(root):
    # Ручное положение легенды сохраняем: веб рисует её по тому же
    # manualLayout из шаблона (так легенда генерации стоит над полосой,
    # а не справа от неё), поэтому обе выгрузки обязаны его оставлять.

    if root.find(f'.//{{{C}}}lineChart') is None:
        return
    chart = root.find(f'{{{C}}}chart')
    if chart is None:
        return
    blanks = chart.find(f'{{{C}}}dispBlanksAs')
    if blanks is None:
        blanks = etree.Element(f'{{{C}}}dispBlanksAs')
        show_labels = chart.find(f'{{{C}}}showDLblsOverMax')
        chart.insert(
            chart.index(show_labels) if show_labels is not None else len(chart),
            blanks
        )
    blanks.set('val', 'span')


def _fill_cx_level(level, values, compress_repeats=False):
    level.set('ptCount', str(len(values)))
    for point in level.findall(f'{{{CX}}}pt'):
        level.remove(point)

    ext = level.find(f'{{{CX}}}extLst')
    insert_at = level.index(ext) if ext is not None else len(level)
    previous = None
    for index, value in enumerate(values):
        missing = value is None or value == ''
        repeated = compress_repeats and value == previous
        if not missing and not repeated:
            point = etree.Element(f'{{{CX}}}pt', idx=str(index))
            point.text = str(value)
            level.insert(insert_at, point)
            insert_at += 1
        previous = None if missing else value


def _set_cx_formula(dimension, formula):
    if dimension is None:
        return
    node = dimension.find(f'{{{CX}}}f')
    if node is not None:
        node.text = formula


# Кегль подписей нативного treemap: «в меру маленький» — считается от
# медианной плитки страны, чтобы подписи помещались и в мелкую мозаику.
# Слово, которое всё равно не влезло, PowerPoint сам обрезает троеточием
# (vertOverflow="ellipsis" в txPr подписей). То же в exportPptx.js.
TREEMAP_LABEL_MIN_FONT = 6.5
TREEMAP_LABEL_MAX_FONT = 8


def _treemap_label_font(nodes, box):
    values = sorted(
        node['value'] for node in nodes
        if math.isfinite(node['value']) and node['value'] > 0
    )
    if not values or not box:
        return None
    total = sum(values)
    median = values[len(values) // 2]
    side = math.sqrt((median / total) * box[2] * box[3])
    return max(TREEMAP_LABEL_MIN_FONT,
               min(TREEMAP_LABEL_MAX_FONT, 0.14 * side))


def _set_cx_label_font(series, size):
    if not size:
        return
    labels = series.find(f'{{{CX}}}dataLabels')
    if labels is None:
        return
    tx_pr = labels.find(f'{{{CX}}}txPr')
    if tx_pr is None:
        # блок оформления по образцу диаграммы долга: перенос по словам
        # и троеточие, когда слово не помещается в плитку
        tx_pr = etree.Element(f'{{{CX}}}txPr')
        body = etree.SubElement(tx_pr, f'{{{A}}}bodyPr')
        body.set('vertOverflow', 'ellipsis')
        body.set('horzOverflow', 'overflow')
        body.set('wrap', 'square')
        body.set('anchor', 'ctr')
        body.set('anchorCtr', '1')
        etree.SubElement(tx_pr, f'{{{A}}}lstStyle')
        paragraph = etree.SubElement(tx_pr, f'{{{A}}}p')
        paragraph_properties = etree.SubElement(paragraph, f'{{{A}}}pPr')
        paragraph_properties.set('algn', 'ctr')
        etree.SubElement(paragraph_properties, f'{{{A}}}defRPr')
        # кегль автоподписей PowerPoint берёт из endParaRPr, а не из
        # defRPr — проверено рендером: defRPr он игнорирует
        end_run = etree.SubElement(paragraph, f'{{{A}}}endParaRPr')
        end_run.set('lang', 'en-US')
        number_format = labels.find(f'{{{CX}}}numFmt')
        position = list(labels).index(number_format) + 1 \
            if number_format is not None else 0
        labels.insert(position, tx_pr)
    hundredths = str(round(size * 100))
    for tag in ('defRPr', 'endParaRPr', 'rPr'):
        for node in tx_pr.iter(f'{{{A}}}{tag}'):
            node.set('sz', hundredths)


def _set_treemap(root, data, box=None):
    nodes = []
    for node in data.get('nodes') or []:
        path = [part for part in (node.get('path') or []) if part]
        try:
            value = float(node.get('value'))
        except (TypeError, ValueError):
            continue
        if path and math.isfinite(value) and value >= 0:
            nodes.append({**node, 'path': path, 'value': value})

    data_node = root.find(f'.//{{{CX}}}chartData/{{{CX}}}data')
    string_dimension = None if data_node is None \
        else data_node.find(f'{{{CX}}}strDim')
    number_dimension = None if data_node is None \
        else data_node.find(f'{{{CX}}}numDim')
    number_level = None if number_dimension is None \
        else number_dimension.find(f'{{{CX}}}lvl')
    series = root.find(f'.//{{{CX}}}series')
    if string_dimension is None or number_dimension is None \
            or number_level is None or series is None:
        raise ValueError('в шаблоне treemap отсутствуют chartEx data/series')

    levels = string_dimension.findall(f'{{{CX}}}lvl')
    while len(levels) < 2:
        string_dimension.append(etree.Element(f'{{{CX}}}lvl'))
        levels = string_dimension.findall(f'{{{CX}}}lvl')
    for level in levels[2:]:
        string_dimension.remove(level)

    leaves = [node['path'][-1] for node in nodes]
    parents = [
        ' / '.join(node['path'][:-1]) if len(node['path']) > 1 else None
        for node in nodes
    ]
    _fill_cx_level(levels[0], leaves)
    _fill_cx_level(levels[1], parents, compress_repeats=True)
    _fill_cx_level(number_level, [node['value'] for node in nodes])
    number_level.set('formatCode', '0%')

    last_row = max(len(nodes) + 1, 2)
    _set_cx_formula(string_dimension, f"'data'!$A$2:$B${last_row}")
    _set_cx_formula(number_dimension, f"'data'!$C$2:$C${last_row}")

    tx_data = series.find(f'{{{CX}}}tx/{{{CX}}}txData')
    _set_cx_formula(tx_data, "'data'!$C$1")
    tx_value = None if tx_data is None else tx_data.find(f'{{{CX}}}v')
    if tx_value is not None:
        tx_value.text = 'Доля ВВП'

    for point in series.findall(f'{{{CX}}}dataPt'):
        series.remove(point)
    before = next((
        index for index, item in enumerate(series)
        if item.tag in {
            f'{{{CX}}}dataLabels', f'{{{CX}}}dataId',
            f'{{{CX}}}layoutPr', f'{{{CX}}}axisId', f'{{{CX}}}extLst'
        }
    ), len(series))
    # PowerPoint нумерует точки treemap обходом дерева: именованная ветка
    # занимает свой индекс перед листьями, лист без родителя — один индекс
    # (проверено рендером: dataPt по номерам листьев красил «Облигации»
    # цветом соседней ветки). Ветка получает цвет своего первого листа,
    # иначе листья без точки унаследовали бы чужой цвет.
    def add_point(index, color):
        color = str(color or '').replace('#', '').upper()
        if len(color) != 6 or any(c not in '0123456789ABCDEF' for c in color):
            return
        point = etree.Element(f'{{{CX}}}dataPt', idx=str(index))
        shape = etree.SubElement(point, f'{{{CX}}}spPr')
        fill = etree.SubElement(shape, f'{{{A}}}solidFill')
        etree.SubElement(fill, f'{{{A}}}srgbClr', val=color)
        nonlocal before
        series.insert(before, point)
        before += 1

    cx_index = 0
    previous_parent = None
    for node, parent in zip(nodes, parents):
        if parent is not None and parent != previous_parent:
            add_point(cx_index, node.get('color'))
            cx_index += 1
        previous_parent = parent
        add_point(cx_index, node.get('color'))
        cx_index += 1

    labels = series.find(f'{{{CX}}}dataLabels')
    if labels is None:
        labels = etree.Element(f'{{{CX}}}dataLabels', pos='bestFit')
        before = next((
            index for index, item in enumerate(series)
            if item.tag in {
                f'{{{CX}}}dataId', f'{{{CX}}}layoutPr',
                f'{{{CX}}}axisId', f'{{{CX}}}extLst'
            }
        ), len(series))
        series.insert(before, labels)
    else:
        # Положение подписи берётся из шаблона (у диаграммы долга — inEnd).
        # Содержимое блока не пересобираем: рядом лежат оформление текста,
        # разделитель и cx:dataLabelHidden, который прячет названия групп.
        labels.set('pos', labels.get('pos') or 'bestFit')

    number_format = labels.find(f'{{{CX}}}numFmt')
    if number_format is None:
        number_format = etree.Element(f'{{{CX}}}numFmt')
        labels.insert(0, number_format)
    number_format.set('formatCode', '0%')
    number_format.set('sourceLinked', '0')

    visibility = labels.find(f'{{{CX}}}visibility')
    if visibility is None:
        visibility = etree.Element(f'{{{CX}}}visibility')
        separator = labels.find(f'{{{CX}}}separator')
        index = list(labels).index(separator) if separator is not None else len(labels)
        labels.insert(index, visibility)
    visibility.set('seriesName', '0')
    visibility.set('categoryName', '1')
    visibility.set('value', '1')

    _set_cx_label_font(series, _treemap_label_font(nodes, box))

    # Расположение подписи родителя («Баннер»/«Нет»/«Перекрытие») —
    # настройка автора в шаблоне, выгрузка её не переписывает: у структуры
    # ВВП стоит «Нет», у долга — «Перекрытие» с отдельной надписью на слайде.
    # То же правило в src/utils/exportPptx.js.


def _set_series_fill(ser, color):
    """Цвет ряда из данных: при пропуске нулевых рядов цвет закреплён
    за источником, а не за позицией — иначе уголь получит цвет газа.

    Восемь знаков — цвет с прозрачностью (последняя пара как в CSS),
    так задан пятый партнёр в графиках торговли.
    """
    hex_color = str(color).replace('#', '').upper()
    if len(hex_color) not in (6, 8):
        return
    sp_pr = ser.find(f'{{{C}}}spPr')
    fill = sp_pr.find(f'{{{A}}}solidFill') if sp_pr is not None else None
    if fill is None:
        return
    for node in list(fill):
        fill.remove(node)
    srgb = etree.SubElement(fill, f'{{{A}}}srgbClr', val=hex_color[:6])
    if len(hex_color) == 8:
        alpha = round(int(hex_color[6:], 16) / 255 * 100000)
        etree.SubElement(srgb, f'{{{A}}}alpha', val=str(alpha))


def _set_point_fills(ser, points):
    """Цвета отдельных точек ряда из данных.

    В шаблоне заливка точки закреплена за позицией (у графика воды так
    выделен столбец страны), а у страны порядок столбцов свой — поэтому
    цвета приходят вместе с данными.
    """
    if not points:
        return
    existing = {}
    for node in ser.findall(f'{{{C}}}dPt'):
        index = node.find(f'{{{C}}}idx')
        if index is not None:
            existing[index.get('val')] = node

    for position, color in points.items():
        point = existing.get(str(position))
        if point is None:
            continue
        _set_series_fill(point, color)


def set_chart(part, data, box=None, ident=None):
    """Обновляет кэши, формулы, шкалу и валидные ручные подписи диаграммы."""
    root = getattr(part, '_element', None)
    is_blob = root is None
    if is_blob:
        root = etree.fromstring(part.blob)

    if data.get('nodes') is not None:
        _set_treemap(root, data, box)
        if is_blob:
            part._blob = etree.tostring(
                root, xml_declaration=True, encoding='UTF-8', standalone=True
            )
        return

    categories = data.get('categories')
    series_data = data.get('series') or []
    series_nodes = list(root.iter(f'{{{C}}}ser'))
    template_count = len(series_nodes)
    # Диаграмма без единого ряда в шаблоне (пустая копия в запаркованном
    # блоке): копировать нечего, поэтому оставляем её как есть — иначе
    # выгрузка падала на первой же такой стране
    if not series_nodes:
        return

    if ident in FOOD_COLUMN_GAPS:
        for bar in root.iter(f'{{{C}}}barChart'):
            gap = bar.find(f'{{{C}}}gapWidth')
            if gap is None:
                gap = etree.Element(f'{{{C}}}gapWidth')
                before = next((node for node in bar if etree.QName(node).localname
                               in ('overlap', 'serLines', 'axId', 'extLst')), None)
                bar.insert(list(bar).index(before) if before is not None else len(bar), gap)
            gap.set('val', str(FOOD_COLUMN_GAPS[ident]))

    # Рядов в данных больше, чем в шаблоне (третий вид перевозок у железных
    # дорог): недостающие дописываются копиями последнего со своими
    # idx/order; цвет и подписи им, как и остальным, задают данные.
    # Правило то же в exportPptx.js.
    while len(series_nodes) < len(series_data):
        last = series_nodes[-1]
        clone = copy.deepcopy(last)
        for tag in ('idx', 'order'):
            marker = clone.find(f'{{{C}}}{tag}')
            if marker is not None:
                marker.set('val', str(len(series_nodes)))
        last.addnext(clone)
        series_nodes.append(clone)

    for series_index, ser in enumerate(series_nodes):
        if series_index >= len(series_data):
            ser.getparent().remove(ser)
            continue

        next_series = series_data[series_index]
        values = next_series.get('values')
        if values is not None:
            pts = ser.find(f'{{{C}}}val//{{{C}}}numCache')
            if pts is not None:
                _fill_cache(pts, values)
            _prune_stale_labels(ser, values)
        if categories is not None:
            # категории бывают числовыми (годы в блоке населения) — тогда
            # они лежат в numCache, а не в strCache
            cat = ser.find(f'{{{C}}}cat')
            cache = None if cat is None \
                else _text_category_cache(cat, categories)
            if cache is None:
                cache = ser.find(f'{{{C}}}cat//{{{C}}}strCache')
            if cache is None:
                cache = ser.find(f'{{{C}}}cat//{{{C}}}numCache')
            if cache is not None:
                _fill_cache(cache, categories)
        name = next_series.get('name')
        if name:
            cache = ser.find(f'{{{C}}}tx//{{{C}}}strCache')
            if cache is not None:
                _fill_cache(cache, [name])
            direct = ser.find(f'{{{C}}}tx/{{{C}}}v')
            if direct is not None:
                direct.text = name
        color = next_series.get('color')
        if color:
            _set_series_fill(ser, color)
        # При сдвинутом составе рядов точечные заливки шаблона снимаются:
        # они относятся к другим рядам (у Южного Судана пять продуктов,
        # и «Ямс» красился перекрашенной точкой шаблонного «Маниока»).
        # Правило то же в content.js (applyChart) и exportPptx.js.
        if len(series_data) != template_count and not next_series.get('points'):
            for point in ser.findall(f'{{{C}}}dPt'):
                ser.remove(point)
        _set_point_fills(ser, next_series.get('points'))

    active_series = series_nodes[:len(series_data)]
    _drop_auto_title(root)
    _rebuild_series_labels(
        active_series, data, len(series_data) != template_count
    )
    _set_chart_formulas(active_series, data)
    _set_value_axis_scale(root, data, box)
    _sync_data_labels(root, active_series, data)
    _hide_tight_labels(root, active_series, data, box)
    _hide_thin_value_labels(root, box, ident)
    _set_category_label_skip(root, _line_category_step(root, data, box, ident))
    _set_pie_label_offsets(root, data, box, chart_plot(ident) if ident else None)
    _hide_small_pie_labels(root, data)
    _show_legend_entries(root, len(series_data), data)
    _fit_legend(root, data, box)
    if ident == RESOURCE_CHART_ID:
        _set_resource_plot_area(root, box)
    _sync_chart_layout(root)


def _is_numeric_category(value):
    if _is_missing(value) or isinstance(value, (int, float)):
        return True
    try:
        return str(value).strip() != '' and math.isfinite(float(value))
    except (TypeError, ValueError):
        return False


def _text_category_cache(cat, categories):
    """Категории-текст при числовом кэше шаблона: у улова рыбы в шаблоне
    категории — нули (numRef), а у страны — виды рыбы. Текст в numCache
    PowerPoint считает повреждением и файл не открывает. Ссылка
    переписывается в текстовую: strRef со strCache, без формата числа.
    Правило то же в exportPptx.js."""
    reference = cat.find(f'{{{C}}}numRef')
    if reference is None or all(_is_numeric_category(v) for v in categories):
        return None
    text = etree.Element(f'{{{C}}}strRef')
    formula = reference.find(f'{{{C}}}f')
    if formula is not None:
        text.append(copy.deepcopy(formula))
    cache = etree.SubElement(text, f'{{{C}}}strCache')
    cat.replace(reference, text)
    return cache


def _fill_cache(cache, values):
    count = cache.find(f'{{{C}}}ptCount')
    if count is None:
        count = etree.Element(f'{{{C}}}ptCount')
        first_point = cache.find(f'{{{C}}}pt')
        cache.insert(
            cache.index(first_point) if first_point is not None else len(cache),
            count
        )
    count.set('val', str(len(values)))

    for point in cache.findall(f'{{{C}}}pt'):
        cache.remove(point)

    ext = cache.find(f'{{{C}}}extLst')
    insert_at = cache.index(ext) if ext is not None else len(cache)
    for index, value in enumerate(values):
        if _is_missing(value):
            continue
        point = etree.Element(f'{{{C}}}pt', idx=str(index))
        node = etree.SubElement(point, f'{{{C}}}v')
        node.text = str(value)
        cache.insert(insert_at, point)
        insert_at += 1


def walk(nodes, slide, content, ctx, prefix='', chart_workbooks=None,
         image_replacements=None, group_shift=(0, 0, 1, 1)):
    """Тот же обход, что в extract_layout: id объектов обязаны совпадать.

    group_shift — накопленные перенос и масштаб родительских групп:
    группа, запаркованная за краем листа перетаскиванием (rails_alt),
    хранит детей в старой системе координат, и абсолютную рамку из данных
    страны надо переводить в неё, иначе PowerPoint уносит фигуру за край.
    """
    if chart_workbooks is None:
        chart_workbooks = []
    if image_replacements is None:
        image_replacements = []
    for i, node in enumerate(nodes):
        tag = node.tag.split('}')[1]

        if tag == 'AlternateContent':
            choice = node.find(f'{{{MC}}}Choice')
            if choice is not None:
                walk(
                    list(choice), slide, content, ctx, prefix,
                    chart_workbooks, image_replacements, group_shift
                )
            continue

        if tag == 'grpSp':
            if xfrm_of(node) is None:
                continue
            children = [c for c in node if c.tag.split('}')[1] not in ('nvGrpSpPr', 'grpSpPr')]
            grp_xfrm = node.find(f'{{{P}}}grpSpPr/{{{A}}}xfrm')
            grp_off = grp_xfrm.find(f'{{{A}}}off') if grp_xfrm is not None else None
            grp_ch_off = grp_xfrm.find(f'{{{A}}}chOff') if grp_xfrm is not None else None
            grp_ext = grp_xfrm.find(f'{{{A}}}ext') if grp_xfrm is not None else None
            grp_ch_ext = grp_xfrm.find(f'{{{A}}}chExt') if grp_xfrm is not None else None
            sx = (int(grp_ext.get('cx')) / int(grp_ch_ext.get('cx'))
                  if grp_ext is not None and grp_ch_ext is not None
                  and int(grp_ch_ext.get('cx')) else 1)
            sy = (int(grp_ext.get('cy')) / int(grp_ch_ext.get('cy'))
                  if grp_ext is not None and grp_ch_ext is not None
                  and int(grp_ch_ext.get('cy')) else 1)
            shift = group_shift
            if grp_off is not None and grp_ch_off is not None:
                shift = (
                    group_shift[0] + group_shift[2] * (int(grp_off.get('x')) - sx * int(grp_ch_off.get('x'))),
                    group_shift[1] + group_shift[3] * (int(grp_off.get('y')) - sy * int(grp_ch_off.get('y'))),
                    group_shift[2] * sx, group_shift[3] * sy,
                )
            walk(
                children, slide, content, ctx, prefix,
                chart_workbooks, image_replacements, shift
            )
            continue

        if tag not in ('sp', 'pic', 'cxnSp', 'graphicFrame'):
            continue
        if xfrm_of(node) is None:
            continue

        ident = layout_id(make_id(node, ctx, prefix, i), node, ctx, prefix)

        # Блок снят с листа целиком (hidden): пустые места диаграмм под
        # примечанием о железных дорогах. Правило то же в Sheet.jsx
        # и exportPptx.js.
        if ident in (content.get('hidden') or []):
            node.getparent().remove(node)
            continue

        # Рамка блока из данных страны (boxes): примечание о железных
        # дорогах у страны без своих ж/д встаёт на место длины. Правило
        # то же в content.js и exportPptx.js.
        box_override = (content.get('boxes') or {}).get(ident)
        if box_override:
            xfrm_box = node.find(f'{{{P}}}spPr/{{{A}}}xfrm')
            if xfrm_box is None:
                # у таблиц (graphicFrame) рамка — прямой p:xfrm
                xfrm_box = node.find(f'{{{P}}}xfrm')
            off_box = xfrm_box.find(f'{{{A}}}off') if xfrm_box is not None else None
            ext_box = xfrm_box.find(f'{{{A}}}ext') if xfrm_box is not None else None
            if off_box is not None and ext_box is not None:
                # рамка задана в координатах листа, фигура в группе живёт
                # в системе chOff — перенос группы вычитается
                off_box.set('x', str(round(
                    (box_override[0] * EMU_PER_PX - group_shift[0]) / group_shift[2])))
                off_box.set('y', str(round(
                    (box_override[1] * EMU_PER_PX - group_shift[1]) / group_shift[3])))
                ext_box.set('cx', str(round(box_override[2] * EMU_PER_PX / group_shift[2])))
                ext_box.set('cy', str(round(box_override[3] * EMU_PER_PX / group_shift[3])))

        treemap_chart = (content.get('charts') or {}).get(TREEMAP_ID)
        has_fresh_treemap = (
            treemap_chart is not None
            and treemap_chart.get('nodes') is not None
        )
        if has_fresh_treemap and ident in TREEMAP_LEGACY_OVERLAYS:
            node.getparent().remove(node)
            continue

        # Названия над карточками: позиция из шаблона, но бокс не подходит
        # к карточке ближе зазора, а текст прижат к низу бокса — перенос
        # на вторую строку растёт вверх, а не ложится на таблицу. Правило
        # то же, что liftTextAbove в Sheet.jsx и exportPptx.js.
        above_limit = _text_above_limit(ident)
        if above_limit:
            own_box = element_box(ident)
            limit_box = element_box(above_limit)
            if own_box and limit_box:
                target = min(own_box[1],
                             limit_box[1] - TEXT_ABOVE_GAP - own_box[3])
                xfrm = node.find(f'.//{{{A}}}xfrm')
                off = xfrm.find(f'{{{A}}}off') if xfrm is not None else None
                if off is not None:
                    off.set('y', str(round(
                        int(off.get('y'))
                        + (target - own_box[1]) * EMU_PER_PX)))
                body_pr = node.find(f'.//{{{A}}}bodyPr')
                if body_pr is not None:
                    body_pr.set('anchor', 'b')

        # Иконка самолёта снимается вместе с пустой карточкой аэропорта:
        # у страны с одним-двумя аэропортами она висела бы рядом с пустотой.
        # Правило то же, что в Sheet.jsx и exportPptx.js.
        card_id = AIRPORT_CARDS.get(ident)
        if card_id:
            paragraphs = content['text'].get(card_id)
            filled = any(
                (run.get('t') if isinstance(run, dict) else str(run)).strip()
                for paragraph in (paragraphs or [])
                for run in (paragraph.get('runs') if isinstance(paragraph, dict)
                            else paragraph)
            ) if paragraphs else False
            if not filled and (paragraphs is not None
                               or content.get('blank_empty')):
                node.getparent().remove(node)
                continue

        # Колонки, стоящие напротив строк графиков: боксы километров
        # «Автодорог» и выноски (дороги и обе колонки объёмов торговли).
        # Строки делят область построения поровну, лишние снимаются
        # со слайда. Формула та же, что в Sheet.jsx и exportPptx.js.
        row_slot = ROW_ELEMENT_INDEX.get(ident)
        if row_slot is not None:
            row_chart, row_index = row_slot
            row_count = len(((content.get('charts') or {})
                             .get(row_chart) or {}).get('categories') or [])
            if row_count:
                if row_index >= row_count:
                    node.getparent().remove(node)
                    continue
                align_row_element(node, ident, row_chart, row_index, row_count)

        # значения строк таблицы карточки проекта из данных страны:
        # текст второй ячейки каждой строки, колонка названий остаётся
        # шаблонной; cols переопределяет ширины колонок — так таблица
        # единственного проекта растягивается во всю страницу.
        # Правило то же в content.js и exportPptx.js.
        table_values = (content.get('tables') or {}).get(ident)
        if tag == 'graphicFrame' and table_values:
            values = table_values.get('values') or []
            # cells: страна меняет обе колонки (острова и доля населения)
            table_cells = table_values.get('cells')
            # dropRows: строки, которых у страны нет, снимаются целиком —
            # иначе под данными висят пустые линейки
            for индекс in sorted(table_values.get('dropRows') or [], reverse=True):
                строки_таблицы = list(node.iter(f'{{{A}}}tr'))
                if индекс < len(строки_таблицы):
                    строки_таблицы[индекс].getparent().remove(строки_таблицы[индекс])
            # строка-название есть только у карточек нового образца
            table_name = table_values.get('name')
            row_offset = 0 if table_name is None else 1

            def _set_cell(cell, value):
                # в заглушках автора за текстом идёт пустой абзац — он
                # раздувал строку в PowerPoint; веб заменяет содержимое
                # одним абзацем, выгрузка делает так же
                body = cell.find(f'{{{A}}}txBody')
                if body is not None:
                    for extra in body.findall(f'{{{A}}}p')[1:]:
                        body.remove(extra)
                for text_index, text in enumerate(cell.iter(f'{{{A}}}t')):
                    text.text = value if text_index == 0 else ''

            for row_index, row in enumerate(node.iter(f'{{{A}}}tr')):
                if table_cells is not None:
                    строка = (table_cells[row_index]
                              if row_index < len(table_cells) else None)
                    if строка:
                        for номер, cell in enumerate(row.iter(f'{{{A}}}tc')):
                            if номер < len(строка) and строка[номер] is not None:
                                _set_cell(cell, строка[номер])
                    continue
                if row_offset and row_index == 0:
                    for cell in list(row.iter(f'{{{A}}}tc'))[:1]:
                        _set_cell(cell, table_name)
                    continue
                if row_index - row_offset >= len(values):
                    break
                for cell in list(row.iter(f'{{{A}}}tc'))[1:]:
                    _set_cell(cell, values[row_index - row_offset])
            cols = table_values.get('cols')
            if cols:
                grid = node.find(f'.//{{{A}}}tblGrid')
                if grid is not None:
                    for column_index, column in enumerate(
                            grid.findall(f'{{{A}}}gridCol')):
                        if column_index < len(cols) and cols[column_index]:
                            column.set('w', str(round(
                                cols[column_index] * EMU_PER_PX)))
            # высота слота — приоритет: масштаб из импорта ужимает кегль
            # всей карточки (значения, название и колонку подписей)
            card_scale = table_values.get('scale')
            if card_scale:
                for tag_name in ('rPr', 'endParaRPr', 'defRPr'):
                    for pr in node.iter(f'{{{A}}}{tag_name}'):
                        if pr.get('sz'):
                            pr.set('sz', str(round(
                                int(pr.get('sz')) * card_scale)))
                # прогонам без явного кегля размер задаётся от базовых
                # 12 pt — как правило 16px в модели усадки и в вебе
                for run in node.iter(f'{{{A}}}r'):
                    run_pr = run.find(f'{{{A}}}rPr')
                    if run_pr is None:
                        run_pr = etree.SubElement(run, f'{{{A}}}rPr')
                        run.insert(0, run_pr)
                    if not run_pr.get('sz'):
                        run_pr.set('sz', str(round(1200 * card_scale)))
            # высоты строк из импорта — один источник для веба и обеих
            # выгрузок; собственная оценка остаётся запасным путём
            row_heights = table_values.get('rowHeights')
            if row_heights:
                for row, height in zip(node.findall(f'.//{{{A}}}tr'),
                                       row_heights):
                    row.set('h', str(round(height * EMU_PER_PX)))
            else:
                _fix_card_rows(node)
            continue

        # ничего своего для этого блока нет — оставляем его пустым
        if content.get('blank_empty') \
                and ident not in content['structural'] \
                and ident not in content['text'] \
                and ident not in content['charts'] \
                and ident not in content['images'] \
                and ident not in (content.get('boxes') or {}):
            # карточка проекта: колонка с названиями строк остаётся,
            # значения пустеют. Правило то же в content.js и exportPptx.js.
            if tag == 'graphicFrame' and ident in LABEL_TABLES:
                for row in node.iter(f'{{{A}}}tr'):
                    for cell in list(row.iter(f'{{{A}}}tc'))[1:]:
                        for text in cell.iter(f'{{{A}}}t'):
                            text.text = ''
                continue
            blank_node(node, tag, slide, ident in content['decoration'])
            continue

        if ident in NO_WRAP_IDS:
            no_wrap_body = node.find(f'{{{P}}}txBody/{{{A}}}bodyPr')
            if no_wrap_body is not None:
                no_wrap_body.set('wrap', 'none')

        # шапка колонки мест прижимается к оси вместе с числами
        if ident == RESOURCE_RANK_TITLE_ID \
                and content['charts'].get(RESOURCE_CHART_ID):
            pin_to_axis(node, content.get('resource_chart_box'),
                        content['charts'].get(RESOURCE_CHART_ID))

        if ident in ALIGN_TOP_TO:
            anchor_box = element_box(ALIGN_TOP_TO[ident])
            offset = node.find(f'{{{P}}}spPr/{{{A}}}xfrm/{{{A}}}off')
            if anchor_box and offset is not None:
                offset.set('y', str(round(anchor_box[1] * EMU_PER_PX)))

        paragraphs = content['text'].get(ident)
        if paragraphs:
            tx_body = node.find(f'{{{P}}}txBody')
            if tx_body is not None:
                set_paragraphs(tx_body, paragraphs, slide)
                if ident in RESOURCE_RANK_IDS:
                    align_resource_rank(
                        node,
                        RESOURCE_RANK_IDS.index(ident),
                        content.get('resource_rows', 0),
                        content.get('resource_chart_box'),
                        content['charts'].get(RESOURCE_CHART_ID),
                    )
                for below_id, anchor_id, limit_id in TEXT_BELOW:
                    if ident == below_id:
                        push_below(node, anchor_id, content, limit_id)
                for totals_id, chart_id, index in COLUMN_TOTALS:
                    if ident != totals_id:
                        continue
                    align_column_total(
                        node, chart_id, index,
                        content['charts'].get(chart_id),
                    )
                for chart_id, totals_id in TRADE_TOTALS:
                    if ident != totals_id:
                        continue
                    align_trade_totals(
                        node, totals_id, chart_id,
                        len((content['charts'].get(chart_id) or {})
                            .get('categories') or []),
                        group_shift,
                    )
                if ident in NO_WRAP_HEADER_IDS:
                    body_pr = tx_body.find(f'{{{A}}}bodyPr')
                    if body_pr is not None:
                        body_pr.set('wrap', 'none')

        image_data = content['images'].get(ident)
        if image_data and tag == 'pic':
            blip = node.find(f'.//{{{A}}}blip')
            rid = blip.get(f'{{{R}}}embed') if blip is not None else None
            if rid:
                part = slide.part.related_part(rid)
                image_replacements.append((
                    str(part.partname).lstrip('/'),
                    image_data['path'],
                ))

            # У картинки может быть векторный слой: PowerPoint рисует его,
            # а не растровый, и подменённая карта страны осталась бы невидимой
            # под мадагаскарским SVG. Слой снимается — остаётся растр
            # (карта цифрового блока, p2-Рисунок 58).
            if blip is not None:
                drop_svg_layer(blip)

            # картинка страны приходит кадрированной — обрезка шаблона снимается
            if image_data.get('crop', False) is None:
                src_rect = node.find(f'.//{{{A}}}srcRect')
                if src_rect is not None:
                    src_rect.getparent().remove(src_rect)

            # Пропорции пришедшей картинки: объект вписывается в слот
            # шаблона — по ширине, а если холст выше слота, то по высоте, —
            # оставаясь в верхнем левом углу; рамка обнимает карту без
            # пустоты и не выходит за слот. Правило то же в вебе
            # и exportPptx.js.
            aspect = image_data.get('aspect')
            if aspect:
                ext = node.find(f'.//{{{A}}}xfrm/{{{A}}}ext')
                if ext is not None and ext.get('cx'):
                    slot_w = int(ext.get('cx'))
                    slot_h = int(ext.get('cy') or 0)
                    width, height = slot_w, round(slot_w / aspect)
                    if slot_h and height > slot_h:
                        width, height = round(slot_h * aspect), slot_h
                    ext.set('cx', str(width))
                    ext.set('cy', str(height))

        # Явная пустота (None): данных для диаграммы нет и у страны шаблона —
        # рамка снимается со слайда, как у блока без содержимого.
        # Правило то же в content.js и exportPptx.js.
        if tag == 'graphicFrame' and ident in content['charts'] \
                and content['charts'][ident] is None:
            node.getparent().remove(node)
            continue

        chart_data = content['charts'].get(ident)
        if chart_data and tag == 'graphicFrame':
            data = node.find(f'.//{{{A}}}graphicData')
            rid = None
            for sub in data.iter():
                if sub.get(f'{{{R}}}id'):
                    rid = sub.get(f'{{{R}}}id')
                    break
            if rid:
                part = slide.part.related_part(rid)
                # рамка страны: по ней же выгрузка двигает саму фигуру,
                # и по ней веб считает правила диаграммы
                set_chart(part, chart_data,
                          (content.get('boxes') or {}).get(ident)
                          or element_box(ident), ident)
                chart_workbooks.append((
                    str(part.partname).lstrip('/'),
                    chart_data
                ))
                # структура ВВП остаётся нативным treemap PowerPoint:
                # set_chart уже заменил его chartEx-данные данными страны,
                # раскладку рисует сам PowerPoint — как у графика долга


def _string_cell(address, value):
    cell = etree.Element(f'{{{X}}}c', r=address, t='inlineStr')
    inline = etree.SubElement(cell, f'{{{X}}}is')
    text = etree.SubElement(inline, f'{{{X}}}t')
    text.text = str(value)
    return cell


def _number_cell(address, value):
    cell = etree.Element(f'{{{X}}}c', r=address)
    node = etree.SubElement(cell, f'{{{X}}}v')
    node.text = str(value)
    return cell


def _fill_workbook_sheet(root, data):
    sheet_data = root.find(f'.//{{{X}}}sheetData')
    if sheet_data is None:
        raise ValueError('во встроенной книге отсутствует sheetData')
    for row in list(sheet_data):
        sheet_data.remove(row)

    if data.get('nodes') is not None:
        nodes = data.get('nodes') or []
        header = etree.SubElement(sheet_data, f'{{{X}}}row', r='1')
        header.append(_string_cell('A1', 'Раздел'))
        header.append(_string_cell('B1', 'Отрасль'))
        header.append(_string_cell('C1', 'Доля ВВП'))

        for index, node in enumerate(nodes):
            row_number = index + 2
            path = [part for part in (node.get('path') or []) if part]
            row = etree.SubElement(
                sheet_data, f'{{{X}}}row', r=str(row_number)
            )
            if len(path) > 1:
                row.append(_string_cell(
                    f'A{row_number}', ' / '.join(path[:-1])
                ))
            row.append(_string_cell(
                f'B{row_number}', path[-1] if path else ''
            ))
            value = node.get('value')
            if not _is_missing(value):
                row.append(_number_cell(f'C{row_number}', value))

        dimension = root.find(f'{{{X}}}dimension')
        if dimension is not None:
            dimension.set('ref', f'A1:C{max(len(nodes) + 1, 1)}')
        return

    categories = data.get('categories') or []
    series = data.get('series') or []
    header = etree.SubElement(sheet_data, f'{{{X}}}row', r='1')
    header.append(_string_cell('A1', 'Категория'))
    for index, item in enumerate(series):
        header.append(_string_cell(
            f'{_column_name(index + 2)}1',
            item.get('name') or f'Ряд {index + 1}'
        ))

    for index, category in enumerate(categories):
        row_number = index + 2
        row = etree.SubElement(sheet_data, f'{{{X}}}row', r=str(row_number))
        row.append(_string_cell(f'A{row_number}', category))
        for series_index, item in enumerate(series):
            values = item.get('values') or []
            value = values[index] if index < len(values) else None
            if _is_missing(value):
                continue
            row.append(_number_cell(
                f'{_column_name(series_index + 2)}{row_number}',
                value
            ))

    dimension = root.find(f'{{{X}}}dimension')
    if dimension is not None:
        last_column = _column_name(max(len(series) + 1, 1))
        dimension.set(
            'ref',
            f'A1:{last_column}{max(len(categories) + 1, 1)}'
        )


def _replace_zip_entries(source, replacements, additions=None):
    output = io.BytesIO()
    additions = additions or {}
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as target:
        for info in source.infolist():
            if info.filename in additions:
                continue
            payload = replacements.get(info.filename, source.read(info.filename))
            target.writestr(info, payload)
        for name, payload in additions.items():
            target.writestr(name, payload)
    return output.getvalue()


def replace_pptx_images(pptx_path, image_replacements):
    """Подменяет изображения, сохраняя рамку и настройки объекта шаблона."""
    if not image_replacements:
        return

    with zipfile.ZipFile(pptx_path, 'r') as source:
        names = set(source.namelist())
        replacements = {}
        for target, image_path in image_replacements:
            if target not in names:
                raise FileNotFoundError(
                    f'в PPTX не найдено изображение шаблона: {target}'
                )
            with open(image_path, 'rb') as stream:
                replacements[target] = stream.read()
        rebuilt = _replace_zip_entries(source, replacements)

    output_dir = os.path.dirname(os.path.abspath(pptx_path))
    fd, temporary = tempfile.mkstemp(
        prefix='pptx-map-', suffix='.pptx', dir=output_dir
    )
    os.close(fd)
    try:
        with open(temporary, 'wb') as stream:
            stream.write(rebuilt)
        os.replace(temporary, pptx_path)
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)


def _build_workbook(base_bytes, data):
    with zipfile.ZipFile(io.BytesIO(base_bytes), 'r') as source:
        workbook_path = 'xl/workbook.xml'
        rels_path = 'xl/_rels/workbook.xml.rels'
        workbook = etree.fromstring(source.read(workbook_path))
        rels = etree.fromstring(source.read(rels_path))

        sheet = workbook.find(f'.//{{{X}}}sheet')
        if sheet is None:
            raise ValueError('во встроенной книге отсутствует лист')
        sheet.set('name', 'data')
        sheet_rid = sheet.get(f'{{{R}}}id')
        relationship = next((
            rel for rel in rels
            if rel.get('Id') == sheet_rid
        ), None)
        if relationship is None:
            raise ValueError('не найдена связь рабочего листа встроенной книги')

        target = relationship.get('Target').lstrip('/')
        sheet_path = target if target.startswith('xl/') \
            else posixpath.normpath(posixpath.join('xl', target))
        sheet_root = etree.fromstring(source.read(sheet_path))
        _fill_workbook_sheet(sheet_root, data)

        replacements = {
            workbook_path: etree.tostring(
                workbook, xml_declaration=True, encoding='UTF-8',
                standalone=True
            ),
            sheet_path: etree.tostring(
                sheet_root, xml_declaration=True, encoding='UTF-8',
                standalone=True
            ),
        }
        return _replace_zip_entries(source, replacements)


def _ensure_xlsx_content_type(content_types):
    namespace = 'http://schemas.openxmlformats.org/package/2006/content-types'
    exists = any(
        node.get('Extension', '').lower() == 'xlsx'
        for node in content_types.findall(f'{{{namespace}}}Default')
    )
    if not exists:
        etree.SubElement(
            content_types,
            f'{{{namespace}}}Default',
            Extension='xlsx',
            ContentType=(
                'application/vnd.openxmlformats-officedocument.'
                'spreadsheetml.sheet'
            )
        )


def attach_chart_workbooks(pptx_path, chart_workbooks):
    """Заменяет внешние ссылки графиков собственными книгами внутри PPTX."""
    if not chart_workbooks:
        return

    with zipfile.ZipFile(pptx_path, 'r') as source:
        if BASE_WORKBOOK not in source.namelist():
            return
        base_bytes = source.read(BASE_WORKBOOK)
        replacements = {}
        additions = {}

        for chart_path, data in chart_workbooks:
            chart_file = posixpath.basename(chart_path)
            chart_stem = os.path.splitext(chart_file)[0]
            embedding_file = f'{chart_stem}_data.xlsx'
            embedding_path = f'ppt/embeddings/{embedding_file}'
            additions[embedding_path] = _build_workbook(base_bytes, data)

            chart = etree.fromstring(source.read(chart_path))
            external_data = chart.find(f'.//{{{C}}}externalData')
            if external_data is None:
                external_data = chart.find(f'.//{{{CX}}}externalData')
            if external_data is None:
                continue
            rid = external_data.get(f'{{{R}}}id')
            rels_path = (
                f'{posixpath.dirname(chart_path)}/_rels/{chart_file}.rels'
            )
            rels = etree.fromstring(source.read(rels_path))
            relationship = next((
                rel for rel in rels
                if rel.get('Id') == rid
            ), None)
            if relationship is None:
                continue
            relationship.set('Type', PACKAGE_REL)
            relationship.set('Target', f'../embeddings/{embedding_file}')
            relationship.attrib.pop('TargetMode', None)
            replacements[rels_path] = etree.tostring(
                rels, xml_declaration=True, encoding='UTF-8',
                standalone=True
            )

        types_path = '[Content_Types].xml'
        content_types = etree.fromstring(source.read(types_path))
        _ensure_xlsx_content_type(content_types)
        replacements[types_path] = etree.tostring(
            content_types, xml_declaration=True, encoding='UTF-8',
            standalone=True
        )
        rebuilt = _replace_zip_entries(source, replacements, additions)

    output_dir = os.path.dirname(os.path.abspath(pptx_path))
    fd, temporary = tempfile.mkstemp(
        prefix='pptx-export-', suffix='.pptx', dir=output_dir
    )
    os.close(fd)
    try:
        with open(temporary, 'wb') as stream:
            stream.write(rebuilt)
        os.replace(temporary, pptx_path)
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)


def drop_extra_slides(prs, keep):
    """В выгрузке остаются только листы страны.

    Слайд шаблона вне PAGES — не контент, поэтому в файл для страны
    он не идёт. Часть слайда становится несвязанной и в сохранённый
    пакет не попадает.
    """
    slide_ids = prs.slides._sldIdLst
    for index, slide_id in reversed(list(enumerate(slide_ids))):
        if index + 1 in keep:
            continue
        prs.part.drop_rel(slide_id.rId)
        slide_ids.remove(slide_id)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('code', help='код страны, как в src/data/countries')
    parser.add_argument('--template', default=TEMPLATE)
    parser.add_argument('--out', default=None)
    parser.add_argument('--all-slides', action='store_true',
                        help='оставить в файле все слайды шаблона, а не только листы PAGES')
    args = parser.parse_args()

    content = load_country(args.code)
    # свой лист 1 страны: подгонка считает от его раскладки
    sheet1_variant = _sheet1_variant(args.code)
    sheet2_variant = _sheet2_variant(args.code)
    VARIANT_ELEMENTS.clear()
    VARIANT_PREFIXES.clear()
    if sheet1_variant:
        VARIANT_ELEMENTS.update({el['id']: el for el in sheet1_variant['elements']})
        VARIANT_PREFIXES.add('p1-')
    if sheet2_variant:
        VARIANT_ELEMENTS.update({el['id']: el for el in sheet2_variant['elements']})
        VARIANT_PREFIXES.add('p2-')
    # содержимое шаблона принадлежит только своей стране
    content['blank_empty'] = args.code != TEMPLATE_COUNTRY
    content['structural'], content['decoration'] = layout_ids()
    content['resource_chart_box'] = (
        (content.get('boxes') or {}).get(RESOURCE_CHART_ID)
        or resource_chart_box()
    )
    content['resource_rows'] = len(
        (content['charts'].get(RESOURCE_CHART_ID) or {}).get('categories') or []
    )

    # то же правило, что в src/data/bindings.js: название страны в заголовке
    # появляется само. Свой заголовок в файле страны его перекрывает.
    if args.code != TEMPLATE_COUNTRY:
        content['text'].setdefault(
            TITLE_ID,
            [[f'{content["name"].upper()}: ', '']],
        )
    out_path = args.out or os.path.join(ROOT, f'{content["name"]}_лист.pptx')

    # подписи, исправленные без правки шаблона (template_fixes.py)
    if not template_fixes.write_fixed(args.template, out_path):
        shutil.copyfile(args.template, out_path)
    # слайды страниц в этом порядке: свой лист 1 страны (если он есть),
    # лист 2 и вариант листа 3 с числом карточек страны (лист 3 пока
    # выключен); остальные слайды шаблона вычёркиваются
    page_slides = [
        sheet1_variant['slide'] if sheet1_variant else _sheet_slide(1),
        sheet2_variant['slide'] if sheet2_variant else _sheet_slide(2),
        # _sheet3_slide(content.get('sheet3')),
    ]
    strip_slides.strip_extra_slides(out_path, keep_slides=page_slides)
    prs = Presentation(out_path)
    chart_workbooks = []
    image_replacements = []

    for index, slide in enumerate(prs.slides):
        if index + 1 not in PAGES:
            continue
        sp_tree = slide.shapes._spTree
        children = [c for c in sp_tree if c.tag.split('}')[1] not in ('nvGrpSpPr', 'grpSpPr')]
        walk(
            children, slide, content, {}, f'p{index + 1}-',
            chart_workbooks, image_replacements
        )

    if not args.all_slides:
        drop_extra_slides(prs, PAGES)

    prs.save(out_path)
    replace_pptx_images(out_path, image_replacements)
    attach_chart_workbooks(out_path, chart_workbooks)
    print(f'{content["name"]}: подставлено текстов {len(content["text"])}, '
          f'диаграмм {len(content["charts"])}, слайдов {len(prs.slides)}')
    print(f'  {out_path}')


if __name__ == '__main__':
    main()
