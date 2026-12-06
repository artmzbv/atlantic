"""Извлечение макета листа из PPTX.

Разбирает исходный бриф и раскладывает его в JSON, по которому React рисует
точную копию листа: абсолютная геометрия, стили текста, данные диаграмм.
Картинки выгружаются в public/sheet.

Запуск:
    python scripts/extract_layout.py "путь/к/template_ru.pptx"
    python scripts/extract_layout.py sheet_en      # английский лист: template_eng.pptx
    python scripts/extract_layout.py slide         # формат слайда: slide_1.pptx
    python scripts/extract_layout.py slide_en      # английский слайд: slide_1_eng.pptx
    python scripts/extract_layout.py sheet_fr      # французский лист: template_fra.pptx
    python scripts/extract_layout.py slide_fr      # французский слайд: slide_1_fra.pptx

Пересобирать после каждого изменения шаблона в PowerPoint.
"""
import json
import os
import re
import shutil

import strip_slides
import sys
import template_fixes

from lxml import etree
from pptx import Presentation

EMU_IN = 914400.0
DPI = 96.0  # лист раскладывается в пикселях при 96 dpi, дальше масштабируется CSS
PT_PX = DPI / 72.0

A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
C = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
CX = 'http://schemas.microsoft.com/office/drawing/2014/chartex'
CDR = 'http://schemas.openxmlformats.org/drawingml/2006/chartDrawing'
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
SVG_URI = '{96DAC541-7B7A-43D3-8B79-37D633B846F1}'

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DATA = os.path.join(ROOT, 'src', 'data', 'sheet')
OUT_IMG = os.path.join(ROOT, 'public', 'sheet')

DEFAULT_SIZE_PT = 24.05  # из p:defaultTextStyle исходного файла

# Значения новой шапки должны оставаться в одну строку даже для крупных стран:
# например, территория Алжира — 2382, номинальный ВВП Кении — 136.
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

# Объекты каркаса, которые не проходят по общим правилам классификации:
# надписи длиннее 35 знаков (порог правила длины) и выноски, похожие на
# оформление данных. Они одинаковы у всех стран, поэтому на листе без
# контента обязаны остаться — иначе в блоке повиснет пустое место.
FRAME_IDS = {
    # квадрат-маркер легенды «Двусторонние кредиты» в блоке «Финансы»:
    # 7,5x7,5 px, текста нет, поэтому по общему правилу он считался бы
    # контентом страны и пропадал бы и с листа, и из выгрузки — а сама
    # подпись легенды рядом каркасная и остаётся
    'p1-debt_rect',
    # подпись над картой блока «Цифровая экономика», 52 знака
    'p2-TextBox 61',
    # источник под картой блока «Логистика и инфраструктура», 165 знаков
    'p2-map_source',
    # источник генерации «Источник: Ember, 2024 г.» в блоке «Энергетика»:
    # с годом в подписи есть цифры, и по общему правилу она считалась бы
    # данными страны и пустела у всех, кроме Мадагаскара
    'p1-TextBox 3647',
    # (с 2026-10-22 после переделки блока — TextBox 3448; старый id остался
    # на своём листе 1 Гамбии)
    'p1-TextBox 3448',
    # подпись оси бублика в блоке «Туризм», 42 знака
    'p2-tourism_info',
    # примечание под стеком «Автодороги», 122 знака
    'p2-roads_note',
    # сноски в блоке «Аэропорты»: о международном статусе (57 знаков)
    # и о провозной ёмкости (96 знаков)
    'p2-TextBox 46',
    'p2-TextBox 3616',
    # полупрозрачная плашка прогнозных лет (2026–2031) поверх графика
    # «Темпы роста ВВП» — одинакова у всех стран
    'p1-gdp_rect',
    # источник под графиком «Темпы роста ВВП» («Источники: Африканский банк
    # развития, МВФ», 41 знак) — одинаков у всех стран
    'p1-gdp_source',
    # заголовок листа «Сотрудничество с Россией» — у всех стран один
    'p3-TextBox 3',
    # легенда карты «Логистика и инфраструктура»: образцы линий ж/д
    # и автодорог, точка столицы и кружки значков — одна на все страны
    'p2-Прямая соединительная линия 3632',
    'p2-Прямая соединительная линия 3633',
    'p2-Прямая соединительная линия 3644',
    'p2-Прямая соединительная линия 3646',
    # (с 2026-10-19 элементы легенды названы автором infra_legend_*)
    'p2-infra_legend_auto_icon',
    'p2-infra_legend_capital_icon',
    'p2-infra_legend_avia_rect',
    'p2-Rectangle 3809',
    # заголовки плиток «Цифровой экономики» («Моб. подключения 3G+…»,
    # «Активные пользователи соц. сетей…») — одни на все страны
    'p2-TextBox 97',
    'p2-TextBox 100',
    # (с 2026-10-22 после переделки блока — 4008 и 4003)
    'p2-TextBox 4008',
    'p2-TextBox 4003',
    # заголовки новых плиток: скорость ШПД, цена гигабайта, цифровые
    # платежи, цифровая коммерция
    'p2-TextBox 3707',
    'p2-TextBox 132',
    'p2-TextBox 138',
    'p2-TextBox 141',
    # (с 2026-10-22: скорость ШПД 4016, цена гигабайта 4026, платежи 4021)
    'p2-TextBox 4016',
    'p2-TextBox 4026',
    'p2-TextBox 4021',
    # бенчмарк скорости «128 / среднее по миру» и её год «2026 г.» —
    # статичные, видны у всех стран, даже когда значения скорости нет
    'p2-TextBox 3709',
    'p2-TextBox 3710',
    'p2-TextBox 3705',
    # (с 2026-10-22: «128» — 4018, «среднее по миру» — 4019, год — 4017)
    'p2-TextBox 4018',
    'p2-TextBox 4019',
    'p2-TextBox 4017',
    # подписи бенчмарков платежей и коммерции («среднее по Африке ниже
    # Сахары в 2024 г.», «среднее по миру») — статичный текст шаблона
    'p2-TextBox 165',
    'p2-TextBox 164',
    # (с 2026-10-22 подпись бенчмарка платежей — 4024)
    'p2-TextBox 4024',
    # среднее по Африке в плитке потерь в электросетях («16% / Среднее по
    # Африке в 2023 г.») стоит вместо места в рейтинге — одно на все страны
    'p1-el_losses_africa',
    # с 2026-10-22 подпись «среднее по Африке в 2023 г.» — отдельная фигура
    # того же имени (тёзка #2), значение «16%» осталось в базовой
    'p1-el_losses_africa#2',
    # легенда карты «Цифровой экономики»: образец кабеля и точка города
    'p2-Прямая соединительная линия 3637',
    'p2-Овал 110',
    # первый заголовок колонки показателей «Образования» — разметка,
    # как и остальные три («…средним», «…высшим», «Гос. расходы»)
    'p2-edu_subtitle',
    # источник под графиком «Населения» (ООН, World Population Prospects) —
    # один на все страны
    'p2-pop_source',
    # источник под плитками «Здравоохранения» («Источники: ВОЗ, Всемирный
    # Банк, нац. источники», 45 знаков) — один на все страны; по правилу
    # длины считался данными и пустовал у всех (веб рисовал пустую рамку)
    'p2-health_source',
    # сноска к валовому коэффициенту охвата в «Образовании» (2026-10-23)
    'p2-edu_explanation',
    # подпись под заголовком «Сельского хозяйства» («Топ-4 культуры,
    # 2023 г.») — одна на все страны, год в данных не приходит
    'p1-agro_info',
    # подписи показателей блока «Здравоохранение» — разметка, одна на все
    # страны (значения, годы и ранги придут из данных)
    'p2-TextBox 99',     # «Госрасходы на здравоохранение, % ВВП»
    'p2-TextBox 3673',   # «СКР, детей на женщину»
    'p2-TextBox 3682',   # «Младенческая смертность, на 1 000 рождений»
    'p2-TextBox 3692',   # «Население с доступом к базовым санитарным услугам»
    'p2-TextBox 3698',   # «Расходы на здравоохранение „из кармана“…»
    'p2-TextBox 3700',   # «Число коек на 10 тыс. человек»
    # (с 2026-10-22 после переделки блока — новые номера тех же подписей)
    'p2-TextBox 3828',   # «Госрасходы на здравоохранение, % ВВП»
    'p2-TextBox 3824',   # «СКР, детей на женщину»
    'p2-TextBox 3819',   # «Младенческая смертность, на 1 000 рождений»
    'p2-TextBox 3779',   # «Население с доступом к базовым санитарным услугам»
    'p2-TextBox 81',     # «Расходы на здравоохранение „из кармана“…»
    'p2-TextBox 76',     # «Число коек на 10 тыс. человек»
    # подписи средних по Африке у смертности и коек — и сами средние:
    # колонок под них в data.xlsx нет, числа у всех стран одни и живут
    # в шаблоне (47 на 1 000 рождений, 12 коек на 10 тыс.)
    'p2-TextBox 3687',
    'p2-TextBox 3661',
    'p2-TextBox 3685',
    'p2-TextBox 3660',
    # (с 2026-10-22: подписи средних 3822 и 79, сами средние 3821 и 78)
    'p2-TextBox 3822',
    'p2-TextBox 79',
    'p2-TextBox 3821',
    'p2-TextBox 78',
    # выноски колонки «длина, км» у стека «Автодороги»: их ставит напротив
    # строк формула равных полос (ROADS_TICK_IDS в constants.js)
    'p2-Прямая соединительная линия 112',
    'p2-Прямая соединительная линия 114',
    'p2-Прямая соединительная линия 118',
    'p2-Прямая соединительная линия 115',
    # выноски колонок объёмов у графиков торговли — та же формула
    # (ROW_TICKS в constants.js); левая колонка — id с суффиксами #N
    'p1-Прямая соединительная линия 112',
    'p1-Прямая соединительная линия 113',
    'p1-Прямая соединительная линия 114',
    'p1-Прямая соединительная линия 115',
    'p1-Прямая соединительная линия 116',
    'p1-Прямая соединительная линия 117',
    'p1-Прямая соединительная линия 118',
    'p1-Прямая соединительная линия 119',
    'p1-Прямая соединительная линия 115#2',
    'p1-Прямая соединительная линия 115#3',
    'p1-Прямая соединительная линия 112#2',
    'p1-Прямая соединительная линия 113#2',
    'p1-Прямая соединительная линия 114#2',
    'p1-Прямая соединительная линия 115#4',
    'p1-Прямая соединительная линия 115#5',
    'p1-Прямая соединительная линия 115#6',
    'p1-Прямая соединительная линия 116#2',
    'p1-Прямая соединительная линия 117#2',
    'p1-Прямая соединительная линия 118#2',
    'p1-Прямая соединительная линия 119#2',
}


# ---------------------------------------------------------------- цвета темы

def parse_theme(prs):
    """Палитра темы: schemeClr → HEX."""
    theme = prs.slide_masters[0].part.part_related_by(
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme'
    )
    root = theme._element if hasattr(theme, '_element') else None
    if root is None:
        from lxml import etree
        root = etree.fromstring(theme.blob)

    scheme = root.find(f'.//{{{A}}}clrScheme')
    colors = {}
    for child in scheme:
        key = child.tag.split('}')[1]
        srgb = child.find(f'{{{A}}}srgbClr')
        sys_clr = child.find(f'{{{A}}}sysClr')
        if srgb is not None:
            colors[key] = '#' + srgb.get('val').upper()
        elif sys_clr is not None:
            colors[key] = '#' + (sys_clr.get('lastClr') or '000000').upper()

    # PowerPoint меняет местами dk1/lt1 при обращении по tx1/bg1
    alias = {
        'tx1': colors.get('dk1', '#000000'),
        'bg1': colors.get('lt1', '#FFFFFF'),
        'tx2': colors.get('dk2', '#000000'),
        'bg2': colors.get('lt2', '#FFFFFF'),
    }
    colors.update(alias)

    fonts = {}
    font_scheme = root.find(f'.//{{{A}}}fontScheme')
    if font_scheme is not None:
        for kind in ('major', 'minor'):
            el = font_scheme.find(f'{{{A}}}{kind}Font/{{{A}}}latin')
            if el is not None:
                fonts[kind] = el.get('typeface')
    return colors, fonts


def theme_for_chart(part, theme_colors, theme_fonts=None):
    """Local chart themes override presentation colors and major/minor fonts."""
    overrides = [rel for rel in getattr(part, 'rels', {}).values()
                 if rel.reltype.endswith('/themeOverride') and not getattr(rel, 'is_external', False)]
    if not overrides:
        return theme_colors, theme_fonts
    colors = dict(theme_colors)
    fonts = dict(theme_fonts or {})
    for relation in overrides:
        root = etree.fromstring(relation.target_part.blob)
        scheme = root.find(f'{{{A}}}clrScheme')
        if scheme is not None:
            for entry in scheme:
                key = etree.QName(entry).localname
                srgb = entry.find(f'{{{A}}}srgbClr')
                system = entry.find(f'{{{A}}}sysClr')
                if srgb is not None and srgb.get('val'):
                    colors[key] = '#' + srgb.get('val').upper()
                elif system is not None:
                    colors[key] = '#' + (system.get('lastClr') or '000000').upper()
            colors.update({'tx1': colors.get('dk1', '#000000'), 'bg1': colors.get('lt1', '#FFFFFF'),
                           'tx2': colors.get('dk2', '#000000'), 'bg2': colors.get('lt2', '#FFFFFF')})
        font_scheme = root.find(f'{{{A}}}fontScheme')
        if font_scheme is not None:
            for kind in ('major', 'minor'):
                latin = font_scheme.find(f'{{{A}}}{kind}Font/{{{A}}}latin')
                if latin is not None and latin.get('typeface'):
                    fonts[kind] = latin.get('typeface')
    return colors, fonts


def _apply_lum(hex_color, lum_mod, lum_off):
    """lumMod/lumOff темы — осветление и затемнение базового цвета."""
    import colorsys

    r = int(hex_color[1:3], 16) / 255
    g = int(hex_color[3:5], 16) / 255
    b = int(hex_color[5:7], 16) / 255
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    if lum_mod is not None:
        l *= lum_mod
    if lum_off is not None:
        l += lum_off
    l = max(0.0, min(1.0, l))
    r, g, b = colorsys.hls_to_rgb(h, l, s)
    return '#%02X%02X%02X' % (round(r * 255), round(g * 255), round(b * 255))


# Предустановленные цвета (a:prstClr): так в шаблоне слайда набран белый
# текст правой колонки. Остальные имена встречаются редко — чёрный.
PRESET_COLORS = {'white': '#FFFFFF', 'black': '#000000', 'gray': '#808080',
                 'red': '#FF0000', 'blue': '#0000FF', 'green': '#008000'}


def color_from(el, theme_colors):
    """Цвет из srgbClr/schemeClr/prstClr с учётом lumMod/lumOff/alpha."""
    if el is None:
        return None
    srgb = el.find(f'{{{A}}}srgbClr')
    scheme = el.find(f'{{{A}}}schemeClr')
    preset = el.find(f'{{{A}}}prstClr')
    src = srgb if srgb is not None else scheme if scheme is not None else preset
    if src is None:
        return None

    if src is srgb:
        base = '#' + src.get('val').upper()
    elif src is preset:
        base = PRESET_COLORS.get(src.get('val'), '#000000')
    else:
        base = theme_colors.get(src.get('val'), '#000000')

    lum_mod = src.find(f'{{{A}}}lumMod')
    lum_off = src.find(f'{{{A}}}lumOff')
    base = _apply_lum(
        base,
        int(lum_mod.get('val')) / 100000 if lum_mod is not None else None,
        int(lum_off.get('val')) / 100000 if lum_off is not None else None,
    )

    alpha = src.find(f'{{{A}}}alpha')
    if alpha is not None:
        a = int(alpha.get('val')) / 100000
        return base + '%02X' % round(a * 255)
    return base


def fill_of(sp_pr, theme_colors):
    if sp_pr is None:
        return None
    if sp_pr.find(f'{{{A}}}noFill') is not None:
        return None
    solid = sp_pr.find(f'{{{A}}}solidFill')
    return color_from(solid, theme_colors)


def line_of(sp_pr, theme_colors):
    if sp_pr is None:
        return None
    ln = sp_pr.find(f'{{{A}}}ln')
    if ln is None or ln.find(f'{{{A}}}noFill') is not None:
        return None
    color = color_from(ln.find(f'{{{A}}}solidFill'), theme_colors)
    if color is None:
        return None
    width = int(ln.get('w') or 9525) / 12700.0  # EMU → pt
    dash = ln.find(f'{{{A}}}prstDash')
    return {
        'color': color,
        'w': round(width * PT_PX, 2),
        'dash': dash.get('val') if dash is not None else None,
    }


# ----------------------------------------------------------------- текст

ALIGN = {'l': 'left', 'ctr': 'center', 'r': 'right', 'just': 'justify'}
ANCHOR = {'t': 'flex-start', 'ctr': 'center', 'b': 'flex-end'}

# Маркеры списков из символьных шрифтов — в тот же знак Юникода, чтобы веб
# рисовал то, что видно в PowerPoint (галерея маркеров PowerPoint).
# В выгрузки идёт разметка шаблона, там шрифт маркера остаётся свой.
SYMBOL_BULLETS = {
    'Wingdings': {'§': '▪', 'l': '●', 'n': '■', 'q': '❑', 'v': '❖', 'Ø': '➢', 'ü': '✓'},
    'Symbol': {'·': '•'},
}


def run_style(r, p, tx_body, theme_colors, theme_fonts, font_scale, default_size_pt=DEFAULT_SIZE_PT):
    """Эффективные свойства прогона: rPr → pPr/defRPr → lstStyle → дефолт."""
    chain = []
    rpr = r.find(f'{{{A}}}rPr')
    is_hyperlink = (
        rpr is not None
        and rpr.find(f'{{{A}}}hlinkClick') is not None
    )
    if rpr is not None:
        chain.append(rpr)
    ppr = p.find(f'{{{A}}}pPr')
    if ppr is not None and ppr.find(f'{{{A}}}defRPr') is not None:
        chain.append(ppr.find(f'{{{A}}}defRPr'))
    lst = tx_body.find(f'{{{A}}}lstStyle')
    if lst is not None:
        lvl = lst.find(f'{{{A}}}lvl1pPr')
        if lvl is not None and lvl.find(f'{{{A}}}defRPr') is not None:
            chain.append(lvl.find(f'{{{A}}}defRPr'))

    def first(attr):
        for el in chain:
            val = el.get(attr)
            if val is not None:
                return val
        return None

    size = first('sz')
    size_pt = int(size) / 100.0 if size else default_size_pt
    size_pt *= font_scale

    shape = tx_body.getparent()
    font_ref = shape.find(f'{{{P}}}style/{{{A}}}fontRef') if shape is not None else None
    color = None
    for el in chain:
        color = color_from(el.find(f'{{{A}}}solidFill'), theme_colors)
        if color:
            break

    font = None
    for el in chain:
        latin = el.find(f'{{{A}}}latin')
        if latin is not None:
            font = latin.get('typeface')
            break
    if font is None:
        font = theme_fonts.get(font_ref.get('idx', 'minor') if font_ref is not None else 'minor')
    elif font == '+mn-lt':
        font = theme_fonts.get('minor')
    elif font == '+mj-lt':
        font = theme_fonts.get('major')

    spc = first('spc')
    highlight = next((highlight_color for el in chain
                      if (highlight_color := color_from(el.find(f'{{{A}}}highlight'), theme_colors))), None)

    return {
        't': r.find(f'{{{A}}}t').text or '',
        'sz': round(size_pt * PT_PX, 2),
        'b': first('b') == '1',
        'i': first('i') == '1',
        'u': is_hyperlink or first('u') not in (None, 'none'),
        'color': (
            theme_colors.get('hlink', '#AD1B66')
            if is_hyperlink
            else color or color_from(font_ref, theme_colors) or theme_colors.get('tx1', '#000000')
        ),
        'font': font,
        **({'highlight': highlight} if highlight else {}),
        'spc': round(int(spc) / 100.0 * PT_PX, 2) if spc else None,
    }


# Переносы строки внутри абзаца — только у шаблона слайда (main): у листа
# дашборда их до сих пор не было, и его вёрстка подогнана без них.
KEEP_BREAKS = False


def text_of(tx_body, theme_colors, theme_fonts, default_size_pt=DEFAULT_SIZE_PT):
    if tx_body is None:
        return None
    body_pr = tx_body.find(f'{{{A}}}bodyPr')

    font_scale = 1.0
    line_reduce = 0.0
    if body_pr is not None:
        norm = body_pr.find(f'{{{A}}}normAutofit')
        if norm is not None:
            font_scale = int(norm.get('fontScale') or 100000) / 100000
            line_reduce = int(norm.get('lnSpcReduction') or 0) / 100000

    paragraphs = []
    for p in tx_body.findall(f'{{{A}}}p'):
        # Текст лежит в прогонах a:r и в полях a:fld. Поле — это связка
        # с внешним источником (TxLink на ячейку Excel), но внутри у него
        # те же rPr и a:t: так набраны места «73-е» в блоке ресурсов.
        # Обходим детей по порядку, чтобы прогоны и поля не перемешались.
        runs = []
        for r in p:
            if (r.tag in (f'{{{A}}}r', f'{{{A}}}fld')
                    and r.find(f'{{{A}}}t') is not None):
                runs.append(run_style(r, p, tx_body, theme_colors, theme_fonts, font_scale, default_size_pt))
            elif r.tag == f'{{{A}}}br' and KEEP_BREAKS and runs:
                # Перенос строки внутри абзаца (Shift+Enter): в шаблоне
                # слайда им разбиты заголовки («ПЕРСПЕКТИВНЫЕ НАПРАВЛЕНИЯ /
                # ДЛЯ СОТРУДНИЧЕСТВА»). Веб рисует текст с pre-wrap, поэтому
                # перенос — «\n» в конце прогона перед ним; число прогонов
                # то же, контент страны адресует их по номеру.
                runs[-1] = dict(runs[-1], t=runs[-1]['t'] + '\n')
        ppr = p.find(f'{{{A}}}pPr')
        align = ppr.get('algn') if ppr is not None else None
        line_spacing = None
        space_before = 0
        space_after = 0
        bullet = None
        margin_left = 0
        if ppr is not None:
            ln_spc = ppr.find(f'{{{A}}}lnSpc/{{{A}}}spcPct')
            if ln_spc is not None:
                line_spacing = int(ln_spc.get('val')) / 100000 - line_reduce
            bef = ppr.find(f'{{{A}}}spcBef/{{{A}}}spcPts')
            if bef is not None:
                space_before = int(bef.get('val')) / 100.0 * PT_PX
            aft = ppr.find(f'{{{A}}}spcAft/{{{A}}}spcPts')
            if aft is not None:
                space_after = int(aft.get('val')) / 100.0 * PT_PX
            bullet_node = ppr.find(f'{{{A}}}buChar')
            if bullet_node is not None:
                bullet = bullet_node.get('char')
                # маркер из символьного шрифта: в PowerPoint «§» в Wingdings —
                # квадратик, а браузер без этого шрифта нарисовал бы сам «§»
                bullet_font = ppr.find(f'{{{A}}}buFont')
                typeface = (bullet_font.get('typeface') or '') if bullet_font is not None else ''
                bullet = SYMBOL_BULLETS.get(typeface, {}).get(bullet, bullet)
                margin_left = int(ppr.get('marL') or 0) / EMU_IN * DPI

        # Маркер бывает задан не в абзаце, а в списковом стиле фигуры
        # (lstStyle/lvlNpPr): так набраны буллиты железных дорог Мали.
        # PowerPoint такой маркер рисует, поэтому берём и его — но только
        # для своего уровня списка: у Чада маршруты набраны вторым
        # уровнем (lvl="1"), а стиль задан лишь первому, и маркера там
        # нет. Абзац может и явно отказаться от маркера (buNone).
        depth = int(ppr.get('lvl') or 0) if ppr is not None else 0
        if bullet is None and (ppr is None or ppr.find(f'{{{A}}}buNone') is None):
            level = tx_body.find(f'{{{A}}}lstStyle/{{{A}}}lvl{depth + 1}pPr')
            bullet_node = level.find(f'{{{A}}}buChar') if level is not None else None
            if bullet_node is not None:
                bullet = bullet_node.get('char')
                bullet_font = level.find(f'{{{A}}}buFont')
                typeface = (bullet_font.get('typeface') or '') if bullet_font is not None else ''
                bullet = SYMBOL_BULLETS.get(typeface, {}).get(bullet, bullet)
                margin_left = int(level.get('marL') or 0) / EMU_IN * DPI
        # отступ абзаца важен и без маркера: маршруты Чада сдвинуты вправо
        if ppr is not None and ppr.get('marL'):
            margin_left = int(ppr.get('marL')) / EMU_IN * DPI

        paragraph = {
            'align': ALIGN.get(align, 'left'),
            'runs': runs,
            'lineSpacing': round(line_spacing, 3) if line_spacing else None,
            'spaceBefore': round(space_before, 1),
            'spaceAfter': round(space_after, 1),
            'bullet': bullet,
            'marginLeft': round(margin_left, 1),
        }
        # Высоту пустого абзаца-отбивки в PowerPoint задаёт кегль конца
        # абзаца (endParaRPr): в колонке направлений слайда отбивка между
        # заголовком и буллитом — 5 pt, а не строка соседнего кегля.
        end = p.find(f'{{{A}}}endParaRPr')
        if not runs and end is not None and end.get('sz'):
            paragraph['endSz'] = round(int(end.get('sz')) / 100.0 * PT_PX * font_scale, 2)
        paragraphs.append(paragraph)

    ins = {'l': 91440, 't': 45720, 'r': 91440, 'b': 45720}
    anchor = 't'
    wrap = True
    if body_pr is not None:
        for key, attr in (('l', 'lIns'), ('t', 'tIns'), ('r', 'rIns'), ('b', 'bIns')):
            if body_pr.get(attr) is not None:
                ins[key] = int(body_pr.get(attr))
        anchor = body_pr.get('anchor') or 't'
        wrap = body_pr.get('wrap') != 'none'

    return {
        'paragraphs': paragraphs,
        'anchor': ANCHOR.get(anchor, 'flex-start'),
        'pad': [round(ins[k] / EMU_IN * DPI, 1) for k in ('l', 't', 'r', 'b')],
        'wrap': wrap,
    }


# ---------------------------------------------------------------- таблицы

def _cell_line(tc_pr, tag, theme_colors):
    """Граница ячейки: a:lnL/R/T/B, noFill — границы нет."""
    if tc_pr is None:
        return None
    ln = tc_pr.find(f'{{{A}}}{tag}')
    if ln is None or ln.find(f'{{{A}}}noFill') is not None:
        return None
    color = color_from(ln.find(f'{{{A}}}solidFill'), theme_colors)
    if color is None:
        return None
    width = int(ln.get('w') or 12700) / 12700.0  # EMU → pt
    return {'color': color, 'w': round(width * PT_PX, 2)}


def table_of(table, theme_colors, theme_fonts):
    """Таблица PowerPoint: сетка колонок, строки и ячейки с текстом.

    Горизонтальное объединение переносится как span у первой ячейки
    (строка-название карточки проекта — слитая во всю ширину); стили
    таблиц не используются — заливки и границы сняты с самих ячеек.
    Отступы текста в ячейке — поля tcPr (по умолчанию у PowerPoint
    0,1" по бокам и 0,05" сверху и снизу).
    """
    px = lambda emu: round(int(emu) / EMU_IN * DPI, 2)  # noqa: E731
    cols = [px(col.get('w')) for col in table.findall(f'{{{A}}}tblGrid/{{{A}}}gridCol')]

    rows = []
    for tr in table.findall(f'{{{A}}}tr'):
        cells = []
        for tc in tr.findall(f'{{{A}}}tc'):
            tc_pr = tc.find(f'{{{A}}}tcPr')
            cell_text = text_of(tc.find(f'{{{A}}}txBody'),
                                theme_colors, theme_fonts)
            # поля текста в ячейке задаёт только tcPr (marT/R/B/L):
            # дефолтные отступы bodyPr здесь не действуют, иначе поля
            # удваиваются и таблица выходит из рамки шаблона
            if cell_text:
                cell_text['pad'] = [0, 0, 0, 0]
                # В таблице вертикальное выравнивание задаёт tcPr,
                # а не bodyPr текстового блока.
                cell_text['anchor'] = ANCHOR.get(
                    tc_pr.get('anchor') if tc_pr is not None else None,
                    'flex-start',
                )
            cells.append({
                'text': cell_text,
                # слитая ячейка: span у головной, merged у продолжений
                **({'span': int(tc.get('gridSpan'))}
                   if tc.get('gridSpan') else {}),
                **({'merged': True} if tc.get('hMerge') else {}),
                'fill': fill_of(tc_pr, theme_colors),
                'lines': {
                    side: _cell_line(tc_pr, f'ln{side.upper()}', theme_colors)
                    for side in ('l', 'r', 't', 'b')
                },
                'margins': [
                    px(tc_pr.get(name) or default) if tc_pr is not None
                    else px(default)
                    for name, default in (('marT', 45720), ('marR', 91440),
                                          ('marB', 45720), ('marL', 91440))
                ],
            })
        rows.append({'h': px(tr.get('h') or 0), 'cells': cells})

    return {'cols': cols, 'rows': rows}


# ---------------------------------------------------------------- диаграммы

def _pts(el):
    """Точки ряда: c:pt val, отсортированные по idx."""
    if el is None:
        return []
    out = {}
    for pt in el.findall(f'.//{{{C}}}pt'):
        v = pt.find(f'{{{C}}}v')
        out[int(pt.get('idx'))] = v.text if v is not None else None
    if not out:
        return []
    return [out.get(i) for i in range(max(out) + 1)]


def _cats(ser):
    """Категории ряда. У двухуровневых категорий (пары «Ресурсы/
    Использование» в сельском хозяйстве) берётся внутренний уровень —
    первый c:lvl; внешний уровень с подписями групп в макет не идёт,
    иначе его точки затирали бы внутренние с теми же idx."""
    cat = ser.find(f'{{{C}}}cat')
    if cat is None:
        return []
    lvl = cat.find(f'.//{{{C}}}multiLvlStrRef//{{{C}}}lvl')
    return _pts(lvl if lvl is not None else cat)


def _cats_outer(ser):
    """Внешний уровень двухуровневых категорий: подписи групп по idx их
    первых категорий. По ним веб-версия рисует скобки между парами —
    как PowerPoint у двухуровневой оси. None — уровня нет."""
    cat = ser.find(f'{{{C}}}cat')
    if cat is None:
        return None
    lvls = cat.findall(f'.//{{{C}}}multiLvlStrRef//{{{C}}}lvl')
    if len(lvls) < 2:
        return None
    out = {}
    for pt in lvls[1].findall(f'{{{C}}}pt'):
        v = pt.find(f'{{{C}}}v')
        out[int(pt.get('idx'))] = v.text if v is not None else ''
    return out or None


def _flag(el, name):
    node = el.find(f'{{{C}}}{name}')
    return node is not None and node.get('val') in ('1', 'true')


def _label_font(holder, theme_colors):
    """Шрифт подписи: c:txPr/…/a:defRPr или c:tx/c:rich/…/a:defRPr."""
    if holder is None:
        return None
    def_rpr = holder.find(f'.//{{{A}}}defRPr')
    if def_rpr is None:
        return None
    size = def_rpr.get('sz')
    return {
        'sz': round(int(size) / 100.0 * PT_PX, 2) if size else None,
        'b': def_rpr.get('b') == '1',
        'color': color_from(def_rpr.find(f'{{{A}}}solidFill'), theme_colors),
    }


def labels_of(d_lbls, theme_colors):
    """Подписи данных: общие настройки ряда и правки отдельных точек."""
    if d_lbls is None:
        return None

    pos = d_lbls.find(f'{{{C}}}dLblPos')
    num_fmt = d_lbls.find(f'{{{C}}}numFmt')
    out = {
        'showVal': _flag(d_lbls, 'showVal'),
        'showCat': _flag(d_lbls, 'showCatName'),
        'showPercent': _flag(d_lbls, 'showPercent'),
        'showSer': _flag(d_lbls, 'showSerName'),
        'position': pos.get('val') if pos is not None else None,
        'numFmt': num_fmt.get('formatCode') if num_fmt is not None else None,
        'font': _label_font(d_lbls.find(f'{{{C}}}txPr'), theme_colors),
        'points': {},
    }

    # PowerPoint позволяет двигать подписи мышью — это manualLayout
    for d_lbl in d_lbls.findall(f'{{{C}}}dLbl'):
        idx = d_lbl.find(f'{{{C}}}idx')
        if idx is None:
            continue
        entry = {}
        if _flag(d_lbl, 'delete'):
            entry['delete'] = True
        if _flag(d_lbl, 'showVal') and not out['showVal']:
            entry['showVal'] = True
        layout = d_lbl.find(f'{{{C}}}layout/{{{C}}}manualLayout')
        if layout is not None:
            dx = layout.find(f'{{{C}}}x')
            dy = layout.find(f'{{{C}}}y')
            if dx is not None:
                entry['dx'] = float(dx.get('val'))
            if dy is not None:
                entry['dy'] = float(dy.get('val'))
        rich = d_lbl.find(f'{{{C}}}tx/{{{C}}}rich')
        if rich is not None:
            runs = [r.find(f'{{{A}}}t').text or '' for r in rich.findall(f'.//{{{A}}}r')]
            if runs:
                entry['text'] = ''.join(runs)
        font = _label_font(rich, theme_colors) or _label_font(d_lbl.find(f'{{{C}}}txPr'), theme_colors)
        if font:
            entry['font'] = font
        if entry:
            out['points'][int(idx.get('val'))] = entry

    return out


def user_shapes_of(part, theme_colors, theme_fonts):
    """Фигуры, нарисованные поверх диаграммы (c:userShapes).

    В PowerPoint их кладут прямо на график — так сделан заголовок
    «Темпы роста ВВП и прогнозы, % г./г.». Лежат они отдельной частью
    ppt/drawings, а координаты заданы долями от размера диаграммы.
    """
    for rel in part.rels.values():
        if 'chartUserShapes' not in rel.reltype:
            continue

        root = etree.fromstring(rel.target_part.blob)
        shapes = []
        for anchor in root.iter(f'{{{CDR}}}relSizeAnchor'):
            frm, to = anchor.find(f'{{{CDR}}}from'), anchor.find(f'{{{CDR}}}to')
            if frm is None or to is None:
                continue

            def coord(node, name):
                el = node.find(f'{{{CDR}}}{name}')
                return float(el.text) if el is not None and el.text else 0.0

            x1, y1 = coord(frm, 'x'), coord(frm, 'y')
            x2, y2 = coord(to, 'x'), coord(to, 'y')

            sp = anchor.find(f'{{{CDR}}}sp')
            tx_body = sp.find(f'{{{CDR}}}txBody') if sp is not None else None
            text = text_of(tx_body, theme_colors, theme_fonts) if tx_body is not None else None
            if text and any(p['runs'] for p in text['paragraphs']):
                shapes.append({
                    'box': [round(x1, 4), round(y1, 4), round(x2 - x1, 4), round(y2 - y1, 4)],
                    'text': text,
                })
        return shapes or None
    return None


def _tick_mark(ax):
    """Деления оси: out — наружу, in — внутрь, none — без делений."""
    node = ax.find(f'{{{C}}}majorTickMark')
    return node.get('val') if node is not None else 'none'


def _series_of(ser, theme_colors):
    """Ряд диаграммы: имя, значения, цвета и подписи."""
    name_el = ser.find(f'{{{C}}}tx//{{{C}}}v')
    vals = _pts(ser.find(f'{{{C}}}val'))

    # У столбчатых и круговых цвет серии — заливка, у линейных его нет:
    # там цветом задана сама линия (spPr/ln), а заливка пустая.
    sp_pr = ser.find(f'{{{C}}}spPr')
    color = fill_of(sp_pr, theme_colors)
    if not color and sp_pr is not None:
        ln = sp_pr.find(f'{{{A}}}ln')
        if ln is not None:
            color = color_from(ln.find(f'{{{A}}}solidFill'), theme_colors)
    if not color:
        # запасной вариант — цвет маркера
        marker = ser.find(f'{{{C}}}marker/{{{C}}}spPr')
        color = fill_of(marker, theme_colors)

    points = {}
    for dpt in ser.findall(f'{{{C}}}dPt'):
        idx = dpt.find(f'{{{C}}}idx')
        pt_color = fill_of(dpt.find(f'{{{C}}}spPr'), theme_colors)
        if idx is not None and pt_color:
            points[int(idx.get('val'))] = pt_color

    # формат ячеек источника — им PowerPoint подписывает точки,
    # если у подписи не задан свой numFmt
    fmt_node = ser.find(f'{{{C}}}val//{{{C}}}formatCode')

    return {
        'name': name_el.text if name_el is not None else '',
        'format': fmt_node.text if fmt_node is not None else None,
        'values': [float(v) if v not in (None, '') else None for v in vals],
        'color': color,
        'points': points,
        'labels': labels_of(ser.find(f'{{{C}}}dLbls'), theme_colors),
    }


# Единицы отображения оси: PowerPoint делит подписи на 1000 или 1 000 000,
# оставляя в данных исходные числа. В блоке населения ось подписана
# миллионами, а значения лежат тысячами.
DISPLAY_UNITS = {
    'hundreds': 100, 'thousands': 1000, 'tenThousands': 10_000,
    'hundredThousands': 100_000, 'millions': 1_000_000,
    'tenMillions': 10_000_000, 'hundredMillions': 100_000_000,
    'billions': 1_000_000_000, 'trillions': 1_000_000_000_000,
}


def _value_axis(ax, theme_colors):
    """Настройки оси значений: шкала, формат, линия и единицы отображения."""
    axis = {
        'valVisible': not _flag(ax, 'delete'),
        'valGrid': ax.find(f'{{{C}}}majorGridlines') is not None,
    }
    # ось на месте, деления наружу, подписей нет (tickLblPos="none"): так
    # оформлен компактный блок «Рыболовство» (2026-10-22). PowerPoint рисует
    # линию и деления без цифр — веб так же
    position = ax.find(f'{{{C}}}tickLblPos')
    if position is not None and position.get('val') == 'none':
        axis['valLabels'] = False
    fmt = ax.find(f'{{{C}}}numFmt')
    axis['valFormat'] = fmt.get('formatCode') if fmt is not None else None
    axis['valFont'] = _label_font(ax.find(f'{{{C}}}txPr'), theme_colors)
    # явная шкала, если её задали руками; иначе считается как в PowerPoint
    for key, tag in (('valMin', 'min'), ('valMax', 'max')):
        node = ax.find(f'{{{C}}}scaling/{{{C}}}{tag}')
        if node is not None:
            axis[key] = float(node.get('val'))
    unit = ax.find(f'{{{C}}}majorUnit')
    if unit is not None:
        axis['valUnit'] = float(unit.get('val'))
    axis['valLine'] = line_of(ax.find(f'{{{C}}}spPr'), theme_colors)
    axis['valTick'] = _tick_mark(ax)
    built_in = ax.find(f'{{{C}}}dispUnits/{{{C}}}builtInUnit')
    if built_in is not None:
        axis['valDispUnit'] = DISPLAY_UNITS.get(built_in.get('val'))
    return axis


def chart_of(part, theme_colors, theme_fonts=None):
    """Классическая диаграмма (c:chartSpace)."""
    theme_colors, theme_fonts = theme_for_chart(part, theme_colors, theme_fonts)
    root = part._element
    plot_area = root.find(f'.//{{{C}}}plotArea')

    kinds = {
        'barChart': 'bar', 'bar3DChart': 'bar', 'lineChart': 'line',
        'pieChart': 'pie', 'doughnutChart': 'doughnut',
        'scatterChart': 'scatter', 'areaChart': 'area',
    }
    plot = None
    kind = None
    for child in plot_area:
        tag = child.tag.split('}')[1]
        if tag in kinds:
            plot, kind = child, kinds[tag]
            break
    if plot is None:
        return None

    bar_dir = plot.find(f'{{{C}}}barDir')
    grouping = plot.find(f'{{{C}}}grouping')
    hole = plot.find(f'{{{C}}}holeSize')
    gap = plot.find(f'{{{C}}}gapWidth')
    overlap = plot.find(f'{{{C}}}overlap')

    series = []
    cats = []
    cats_outer = None
    for ser in plot.findall(f'{{{C}}}ser'):
        ser_cats = _cats(ser)
        if ser_cats and not cats:
            cats = ser_cats
            cats_outer = _cats_outer(ser)
        item = _series_of(ser, theme_colors)
        item['kind'] = kind
        series.append(item)

    legend = root.find(f'.//{{{C}}}legend')
    legend_info = None
    if legend is not None:
        pos = legend.find(f'{{{C}}}legendPos')
        legend_info = {
            'pos': pos.get('val') if pos is not None else 'r',
            'font': _label_font(legend.find(f'{{{C}}}txPr'), theme_colors),
        }

        # Легенду можно перетащить мышью: тогда рядом с legendPos лежит
        # manualLayout с долями от размера диаграммы, и она главнее.
        # Без этого легенда «Темпы роста ВВП» уезжает наверх, а в шаблоне
        # она справа от графика.
        manual = legend.find(f'{{{C}}}layout/{{{C}}}manualLayout')
        if manual is not None:
            box = {}
            for key in ('x', 'y', 'w', 'h'):
                node = manual.find(f'{{{C}}}{key}')
                if node is not None:
                    box[key] = float(node.get('val'))
            if len(box) == 4:
                legend_info['box'] = box

        # Отдельные записи легенды можно удалить руками: в блоке «Железные
        # дороги» из десяти статусов путей в легенде оставлены четыре
        # с ненулевой долей. Номера рядов (idx) — веб прячет их так же.
        deleted = [
            int(entry.find(f'{{{C}}}idx').get('val'))
            for entry in legend.findall(f'{{{C}}}legendEntry')
            if _flag(entry, 'delete') and entry.find(f'{{{C}}}idx') is not None
        ]
        if deleted:
            legend_info['deleted'] = deleted

    # подписи всей диаграммы, если заданы не на ряде, а на области построения
    plot_labels = labels_of(plot.find(f'{{{C}}}dLbls'), theme_colors)

    val_ax = plot_area.find(f'{{{C}}}valAx')
    axis = _value_axis(val_ax, theme_colors) if val_ax is not None else {}

    cat_ax = plot_area.find(f'{{{C}}}catAx')
    if cat_ax is not None:
        axis['catVisible'] = not _flag(cat_ax, 'delete')
        axis['catFont'] = _label_font(cat_ax.find(f'{{{C}}}txPr'), theme_colors)
        axis['catLine'] = line_of(cat_ax.find(f'{{{C}}}spPr'), theme_colors)
        axis['catTick'] = _tick_mark(cat_ax)
        # подписи категорий, повёрнутые на 90° (годы темпов роста ВВП на
        # слайде) — веб рисует их так же, выгрузка их не прореживает
        body = cat_ax.find(f'{{{C}}}txPr/{{{A}}}bodyPr')
        rot = body.get('rot', '') if body is not None else ''
        if rot in ('-5400000', '5400000'):
            axis['catRot'] = int(rot) // 60000

    # Комбинированная диаграмма: в блоке населения к столбцам добавлена
    # линия медианного возраста на правой оси. Ряды остальных областей
    # дописываются следом, помеченные своим типом и осью.
    for extra in plot_area:
        tag = extra.tag.split('}')[1]
        if extra is plot or tag not in kinds:
            continue
        for ser in extra.findall(f'{{{C}}}ser'):
            item = _series_of(ser, theme_colors)
            item['kind'] = kinds[tag]
            item['axis'] = 'secondary'
            series.append(item)

    # Вторая ось значений: у неё своя шкала, формат и подписи.
    value_axes = plot_area.findall(f'{{{C}}}valAx')
    axis2 = None
    if len(value_axes) > 1:
        axis2 = _value_axis(value_axes[1], theme_colors)

    # Ручная рамка области построения: по ней веб-версия отводит столько же
    # места под подписи категорий, сколько отвёл PowerPoint.
    plot_layout = root.find(
        f'.//{{{C}}}plotArea/{{{C}}}layout/{{{C}}}manualLayout'
    )
    plot = None
    if plot_layout is not None:
        plot = {}
        for name in ('x', 'y', 'w', 'h'):
            node = plot_layout.find(f'{{{C}}}{name}')
            if node is not None:
                plot[name] = float(node.get('val'))
        plot = plot or None

    return {
        'kind': kind,
        'plot': plot,
        'barDir': bar_dir.get('val') if bar_dir is not None else None,
        'grouping': grouping.get('val') if grouping is not None else None,
        'holeSize': int(hole.get('val')) if hole is not None else None,
        'gapWidth': int(gap.get('val')) if gap is not None else None,
        'overlap': int(overlap.get('val')) if overlap is not None else None,
        'categories': cats,
        'categoriesOuter': cats_outer,
        'series': series,
        'legend': legend_info,
        'shapes': user_shapes_of(part, theme_colors, theme_fonts or {}),
        'labels': plot_labels,
        'axis': axis,
        'axis2': axis2,
        'font': _label_font(root.find(f'{{{C}}}txPr'), theme_colors),
    }


def chartex_of(part, theme_colors, theme_fonts=None):
    """Современная диаграмма (cx:chartSpace) — в этом брифе это treemap."""
    from lxml import etree

    theme_colors, theme_fonts = theme_for_chart(part, theme_colors, theme_fonts)
    root = getattr(part, '_element', None)
    if root is None:  # chartex приходит нетипизированной частью — разбираем сами
        root = etree.fromstring(part.blob)
    layout = root.find(f'.//{{{CX}}}series/{{{CX}}}layoutId')
    kind = layout.get('val') if layout is not None else 'treemap'

    data = root.find(f'.//{{{CX}}}chartData/{{{CX}}}data')
    levels = []   # lvl0 — листья, lvl1 — родительские категории (разрежённый)
    values = {}
    if data is not None:
        str_dim = data.find(f'{{{CX}}}strDim')
        if str_dim is not None:
            for lvl in str_dim.findall(f'{{{CX}}}lvl'):
                levels.append({
                    int(pt.get('idx')): pt.text for pt in lvl.findall(f'{{{CX}}}pt')
                })
        num_dim = data.find(f'{{{CX}}}numDim')
        if num_dim is not None:
            for lvl in num_dim.findall(f'{{{CX}}}lvl'):
                for pt in lvl.findall(f'{{{CX}}}pt'):
                    values[int(pt.get('idx'))] = float(pt.text)

    # цвет задаётся точке данных, а не ряду
    colors = {}
    series = root.find(f'.//{{{CX}}}series')
    if series is not None:
        for dp in series.findall(f'{{{CX}}}dataPt'):
            color = fill_of(dp.find(f'{{{CX}}}spPr'), theme_colors)
            if color:
                colors[int(dp.get('idx'))] = color

    # В многоуровневых категориях PowerPoint записывает родителя только у
    # первого элемента группы. Пустые точки ниже означают «тот же родитель»,
    # а не отсутствие иерархии. Без forward-fill часть листьев ошибочно
    # поднималась в корень, из-за чего treemap в вебе распадался на группы.
    resolved_levels = []
    for level in levels:
        resolved = {}
        current = None
        for idx in sorted(values):
            if idx in level:
                current = level[idx]
            if current:
                resolved[idx] = current
        resolved_levels.append(resolved)

    nodes = []
    for idx in sorted(values):
        path = [lvl.get(idx) for lvl in reversed(resolved_levels)]
        nodes.append({
            'path': [p for p in path if p],
            'value': values[idx],
            'color': colors.get(idx),
        })

    # Как подписывается родительская категория: banner — полосой над группой,
    # overlapping — поверх её ячеек, none — никак. В этом брифе обе treemap
    # обходятся без полосы: у структуры ВВП названия групп вынесены
    # отдельными надписями, у долга — надписью «Двусторонние» над блоком.
    parent_label = root.find(f'.//{{{CX}}}parentLabelLayout')

    return {
        'kind': kind,
        'nodes': nodes,
        'parentLabel': parent_label.get('val') if parent_label is not None else 'banner',
    }


# ---------------------------------------------------------------- картинки

def save_image(el, slide_part, seen, out_img=None):
    blip = el.find(f'.//{{{A}}}blip')
    if blip is None:
        return None

    # srcRect — обрезка исходника рамкой (доли от 100000)
    crop = None
    src_rect = el.find(f'.//{{{A}}}srcRect')
    if src_rect is not None and src_rect.attrib:
        crop = {
            side: int(src_rect.get(side, 0)) / 100000.0
            for side in ('l', 't', 'r', 'b')
        }

    out = {}
    embed = blip.get(f'{{{R}}}embed')
    if embed:
        part = slide_part.related_part(embed)
        name = os.path.basename(part.partname)
        if name not in seen:
            with open(os.path.join(out_img or OUT_IMG, name), 'wb') as f:
                f.write(part.blob)
            seen.add(name)
        out['src'] = name

    svg_ext = blip.find(f'.//{{{A}}}ext[@uri="{SVG_URI}"]')
    if svg_ext is not None:
        svg_blip = svg_ext.find(f'.//*[@{{{R}}}embed]')
        if svg_blip is not None:
            part = slide_part.related_part(svg_blip.get(f'{{{R}}}embed'))
            name = os.path.basename(part.partname)
            if name not in seen:
                with open(os.path.join(out_img or OUT_IMG, name), 'wb') as f:
                    f.write(part.blob)
                seen.add(name)
            out['svg'] = name

    if crop and any(crop.values()):
        out['crop'] = {k: round(v, 5) for k, v in crop.items()}
    return out or None


# ---------------------------------------------------------------- обход

def group_transform(xfrm):
    off = xfrm.find(f'{{{A}}}off')
    ext = xfrm.find(f'{{{A}}}ext')
    ch_off = xfrm.find(f'{{{A}}}chOff')
    ch_ext = xfrm.find(f'{{{A}}}chExt')
    ox, oy = int(off.get('x')), int(off.get('y'))
    cx, cy = int(ext.get('cx')), int(ext.get('cy'))
    cox, coy = int(ch_off.get('x')), int(ch_off.get('y'))
    ccx, ccy = int(ch_ext.get('cx')), int(ch_ext.get('cy'))
    sx = cx / ccx if ccx else 1
    sy = cy / ccy if ccy else 1
    return lambda x, y, w, h: (ox + (x - cox) * sx, oy + (y - coy) * sy, w * sx, h * sy)


P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'


def name_of(node):
    nv = node.find(f'.//{{{P}}}cNvPr')
    return nv.get('name') if nv is not None else ''


def inherit_placeholder(node, slide):
    """Копия заполнителя (p:ph) с тем, что он наследует от макета слайда:
    рамкой (a:xfrm) и стилем текста первого уровня. Стиль заголовка
    дополняется стилем мастера (titleStyle): кегль, начертание, цвет,
    шрифт — то, что PowerPoint берёт, когда у прогона своего нет.
    Узел самого слайда не меняется. Не заполнитель — узел как есть."""
    ph = node.find(f'{{{P}}}nvSpPr/{{{P}}}nvPr/{{{P}}}ph')
    if ph is None:
        return node
    kind, idx = ph.get('type', 'body'), ph.get('idx')
    layout = slide.slide_layout._element

    def match(sp):
        other = sp.find(f'{{{P}}}nvSpPr/{{{P}}}nvPr/{{{P}}}ph')
        if other is None:
            return False
        if idx is not None and other.get('idx') == idx:
            return True
        return other.get('type', 'body') == kind and kind in ('title', 'ctrTitle')

    source = next((sp for sp in layout.iter(f'{{{P}}}sp') if match(sp)), None)
    xfrm = source.find(f'{{{P}}}spPr/{{{A}}}xfrm') if source is not None else None
    if xfrm is None:
        return node
    copy = etree.fromstring(etree.tostring(node))
    sp_pr = copy.find(f'{{{P}}}spPr')
    sp_pr.insert(0, etree.fromstring(etree.tostring(xfrm)))

    # уровень 1 стиля: заполнитель макета, поверх — мастер (для заголовка)
    level = etree.Element(f'{{{A}}}lvl1pPr')
    defaults = etree.SubElement(level, f'{{{A}}}defRPr')
    sources = [source.find(f'{{{P}}}txBody/{{{A}}}lstStyle/{{{A}}}lvl1pPr')]
    if kind in ('title', 'ctrTitle'):
        master = slide.slide_layout.slide_master._element
        sources.append(master.find(f'{{{P}}}txStyles/{{{P}}}titleStyle/{{{A}}}lvl1pPr'))
    for found in filter(lambda item: item is not None, sources):
        for name, value in found.attrib.items():
            if level.get(name) is None:
                level.set(name, value)
        own = found.find(f'{{{A}}}defRPr')
        if own is None:
            continue
        for name, value in own.attrib.items():
            if defaults.get(name) is None:
                defaults.set(name, value)
        for child in own:
            if defaults.find(child.tag) is None:
                defaults.append(etree.fromstring(etree.tostring(child)))
    body = copy.find(f'{{{P}}}txBody')
    if body is not None:
        styles = body.find(f'{{{A}}}lstStyle')
        if styles is None:
            styles = etree.Element(f'{{{A}}}lstStyle')
            body.insert(1, styles)
        if styles.find(f'{{{A}}}lvl1pPr') is None:
            styles.insert(0, level)
    return copy


def xfrm_of(node):
    """Геометрия узла: p:spPr/a:xfrm, для graphicFrame — p:xfrm."""
    xfrm = node.find(f'{{{P}}}spPr/{{{A}}}xfrm')
    if xfrm is None:
        xfrm = node.find(f'{{{P}}}grpSpPr/{{{A}}}xfrm')
    if xfrm is None:
        xfrm = node.find(f'{{{P}}}xfrm')
    if xfrm is None:
        return None
    off = xfrm.find(f'{{{A}}}off')
    ext = xfrm.find(f'{{{A}}}ext')
    if off is None or ext is None:
        return None
    return xfrm, (
        int(off.get('x')), int(off.get('y')),
        int(ext.get('cx')), int(ext.get('cy')),
    )


def make_id(node, ctx, prefix, position):
    """Идентификатор объекта — имя фигуры из PowerPoint.

    Имя переживает копирование листа в файл другой страны, поэтому контент
    привязывается к нему, а не к позиции в дереве (порядок фигур в копиях
    расходится). Если имена всё же совпали, добавляется номер.
    """
    name = name_of(node) or f'shape{position}'
    key = f'{prefix}{name}'
    seen = ctx.setdefault('ids', {})
    seen[key] = seen.get(key, 0) + 1
    # номер фигуры по порядку в файле: по нему выгрузки находят её id
    # в макете, даже если базовый id ушёл тёзке с листа
    ctx['name_index'] = seen[key]
    return key if seen[key] == 1 else f'{key}#{seen[key]}'


def on_sheet(box, size):
    """Стоит ли фигура на листе: у запаркованного блока середина рамки
    остаётся за краем, даже если он задел лист уголком."""
    x, y, w, h = box
    return 0 <= x + w / 2 <= size[0] and 0 <= y + h / 2 <= size[1]


def prefer_on_sheet_ids(elements, size):
    """Тёзкам базовый id достаётся тому, кто стоит на листе.

    Имена в запаркованных альтернативах повторяют родные нарочно —
    у Лесото та же диаграмма добычи, что у всех. Раньше базовый id
    забирала фигура, которая раньше встретилась в файле, и у копии
    за краем листа оказывались данные всех стран, а настоящая пустела.
    """
    по_имени = {}
    for element in elements:
        по_имени.setdefault(element['id'].split('#')[0], []).append(element)
    for base, группа in по_имени.items():
        if len(группа) < 2:
            continue
        родной = next((e for e in группа if e['id'] == base), None)
        if родной is None or on_sheet(родной['box'], size):
            continue
        замена = next(
            (e for e in группа if e is not родной and on_sheet(e['box'], size)),
            None,
        )
        if замена is None:
            continue
        родной['id'], замена['id'] = замена['id'], родной['id']
        print(f'  базовый id {base} отдан фигуре на листе, '
              f'запаркованной досталось {родной["id"]}')
    # базовый id не достался никому: его владелец — остаток прежней вёрстки
    # в контейнере «null», он сдвинул счётчик тёзок, но в макет не попал.
    # Тогда id получает тёзка на листе, иначе данные страны, записанные по
    # имени фигуры (p2-status_dpi), ложатся мимо живой «p2-status_dpi#2».
    # Выгрузки ищут фигуру по имени и номеру тёзки, номер у неё прежний.
    for base, группа in по_имени.items():
        if any(e['id'] == base for e in группа):
            continue
        замена = next((e for e in группа if on_sheet(e['box'], size)), None)
        if замена is None:
            continue
        print(f'  свободный базовый id {base} отдан фигуре на листе '
              f'{замена["id"]}')
        замена['id'] = base
    return elements


# Автогенерированные PowerPoint имена фигур: всё, что автор не называл
# сам в Области выделения. Осмысленно названные фигуры — часть сшивки.
AUTO_NAME = re.compile(
    r'^(TextBox|Rectangle|Прямоугольник|Скругленный прямоугольник|Группа|'
    r'Group|Диаграмма|Chart|Таблица|Рисунок|Овал|Picture|Freeform|'
    r'Полилиния|Прямая соединительная линия)\s*\d'
)


# «null» PowerPoint даёт контейнерам, собранным не руками (вставка из
# другого файла): такие группы у нас лежат за краем листа с остатками
# прежней вёрстки. Осмысленным именем это не считается — иначе остатки
# попадают в макет и забирают себе id живых фигур.
JUNK_NAMES = {'null'}


def _named(name):
    return (bool(name) and name.strip().lower() not in JUNK_NAMES
            and not AUTO_NAME.match(name))


def walk(nodes, slide, ctx, tf=None, prefix='', group=None, path=(), junk=False, outer=None):
    """Обход дерева фигур прямо по XML: сохраняет порядок отрисовки
    и видит mc:AlternateContent, который python-pptx пропускает."""
    out = []
    for i, node in enumerate(nodes):
        tag = node.tag.split('}')[1]

        if tag == 'AlternateContent':
            # современные объекты (treemap) лежат в mc:Choice
            choice = node.find(f'{{{MC}}}Choice')
            if choice is not None:
                out += walk(list(choice), slide, ctx, tf, prefix, group, path, junk, outer)
            continue

        if tag == 'grpSp':
            geom = xfrm_of(node)
            if geom is None:
                continue
            inner = group_transform(geom[0])
            combined = (lambda a, b: (lambda x, y, w, h: b(*a(x, y, w, h))))(inner, tf) if tf else inner
            children = [c for c in node if c.tag.split('}')[1] not in ('nvGrpSpPr', 'grpSpPr')]
            # именованная автором группа помечает свои фигуры: так импорт
            # двигает и прячет альтернативный блок целиком
            group_name = name_of(node)
            # Tourism KPI groups are authored fields even when parked off-slide.
            parked_tourism = any(name_of(child) in {'tour_dir_gdp', 'tour_dir_empl'} for child in children)
            named = _named(group_name) or parked_tourism
            # фигура помнит только ближайшую именованную группу, поэтому
            # вложенность пишется отдельно: блок «Туризм» снимается вместе
            # с группами плиток внутри него
            if named and group and 'group_parents' in ctx:
                ctx['group_parents'][group_name] = group
            out += walk(children, slide, ctx, combined, prefix,
                        group_name if named else group,
                        path + (group_name,) if named else path,
                        junk or (group_name or '').strip().lower() in JUNK_NAMES,
                        outer or group_name or '')
            continue

        if tag not in ('sp', 'pic', 'cxnSp', 'graphicFrame'):
            continue

        geom = xfrm_of(node)
        if geom is None and tag == 'sp':
            # заполнитель макета (заголовок слайда) без своих координат:
            # место и оформление — от макета слайда и мастера
            node = inherit_placeholder(node, slide)
            geom = xfrm_of(node)
        if geom is None:
            continue
        xfrm, (x, y, w, h) = geom
        if tf:
            x, y, w, h = tf(x, y, w, h)
        if x + w < 0 or y + h < 0 or x > ctx['sheet_w'] or y > ctx['sheet_h']:
            # мусор за пределами листа; но осмысленно названные фигуры
            # и содержимое именованных групп — это «запаркованные»
            # альтернативные блоки сшивки, они остаются в макете.
            # Содержимое контейнера «null» — всегда мусор: там лежат
            # остатки прежней вёрстки, и живые id (p2-d_pay_%) забирали
            # себе именно они
            # В шаблоне слайда за краем лежат только образцы блоков, и
            # группа образца бывает без имени («Group 476» у образования),
            # а блок — вовсе без группы («Цифровая экономика», разгруппирована
            # автором): его подписи и подложка — тоже часть блока
            # (keep_grouped). Счётчик тёзок их и так учитывает — id других
            # фигур не сдвигаются.
            if junk or not (_named(name_of(node)) or group or ctx.get('keep_grouped')):
                # счётчик тёзок двигаем даже для выброшенного: выгрузки
                # идут по тому же дереву и считают все фигуры, а находят
                # id в макете по номеру тёзки (nameIndex). Без этого
                # шага «Переместить назад» у контейнера «null» уводил
                # данные живой фигуры в запаркованную копию
                make_id(node, ctx, prefix, i)
                continue

        sp_pr = node.find(f'{{{P}}}spPr')
        el = {
            'id': make_id(node, ctx, prefix, i),
            'name': name_of(node),
            # какой по счёту тёзкой идёт фигура в файле шаблона
            'nameIndex': ctx.get('name_index', 1),
            # цепочка именованных групп снаружи внутрь: имена групп тоже
            # повторяются (копия «top_com_list» в блоке Южного Судана),
            # и по одному имени блок собирался с чужими фигурами
            **({'groupPath': list(path)} if path else {}),
            **({'group': group} if group else {}),
            # внешняя группа фигуры, с именем или без (только у слайда):
            # по ней собирается блок, чья группа осталась безымянной
            **({'outerGroup': outer} if ctx.get('keep_grouped') and outer else {}),
            'box': [
                round(x / EMU_IN * DPI, 2), round(y / EMU_IN * DPI, 2),
                round(w / EMU_IN * DPI, 2), round(h / EMU_IN * DPI, 2),
            ],
        }

        rot = xfrm.get('rot')
        if rot:
            el['rot'] = int(rot) / 60000.0

        fill = fill_of(sp_pr, ctx['colors'])
        line = line_of(sp_pr, ctx['colors'])
        if fill:
            el['fill'] = fill
        if line:
            el['line'] = line

        if tag == 'pic':
            el['kind'] = 'image'
            el['image'] = None if ctx.get('skip_images') \
                else save_image(node, slide.part, ctx['seen'],
                                ctx.get('out_img'))
        elif tag == 'cxnSp':
            el['kind'] = 'line'
            el['flipH'] = xfrm.get('flipH') == '1'
            el['flipV'] = xfrm.get('flipV') == '1'
            if line:
                ln = sp_pr.find(f'{{{A}}}ln')
                for end in ('headEnd', 'tailEnd'):
                    marker = ln.find(f'{{{A}}}{end}')
                    if marker is not None and marker.get('type') == 'triangle':
                        line[end] = {key: marker.get(key, 'med') for key in ('w', 'len')}
        elif tag == 'graphicFrame':
            data = node.find(f'.//{{{A}}}graphicData')
            uri = data.get('uri') if data is not None else ''
            table = data.find(f'{{{A}}}tbl') if data is not None else None
            if table is not None:
                # таблица PowerPoint: карточки проектов на листе
                # «Сотрудничество с Россией»
                el['kind'] = 'table'
                el['table'] = table_of(table, ctx['colors'], ctx['fonts'])
            else:
                el['kind'] = 'chart'
                rid = None
                for sub in data.iter():
                    if sub.get(f'{{{R}}}id'):
                        rid = sub.get(f'{{{R}}}id')
                        break
                if rid is None:
                    continue
                part = slide.part.related_part(rid)
                el['chart'] = chartex_of(part, ctx['colors']) \
                    if 'chartex' in uri \
                    else chart_of(part, ctx['colors'], ctx['fonts'])
        else:
            el['kind'] = 'shape'
            prst = node.find(f'{{{P}}}spPr/{{{A}}}prstGeom')
            if prst is not None:
                el['geom'] = prst.get('prst')
                if el['name'] == 'gdp_background' and el['geom'] == 'roundRect':
                    adjustment = prst.find(f'{{{A}}}avLst/{{{A}}}gd[@name="adj"]')
                    formula = adjustment.get('fmla', '') if adjustment is not None else ''
                    match = re.fullmatch(r'val\s+(\d+)', formula)
                    if match:
                        el['cornerRadius'] = round(min(w, h) / EMU_IN * DPI * min(int(match.group(1)), 50000) / 100000, 6)
                    solid = sp_pr.find(f'{{{A}}}solidFill')
                    alpha = solid.find(f'.//{{{A}}}alpha') if solid is not None else None
                    if alpha is not None and fill and re.fullmatch(r'#[0-9A-Fa-f]{8}', fill):
                        rgb = [int(fill[offset:offset + 2], 16) for offset in (1, 3, 5)]
                        opacity = int(alpha.get('val')) / 100000
                        el['fillCss'] = f'rgba({rgb[0]}, {rgb[1]}, {rgb[2]}, {opacity:g})'

        text = text_of(node.find(f'{{{P}}}txBody'), ctx['colors'], ctx['fonts'],
                       ctx.get('default_size_pt', DEFAULT_SIZE_PT))
        if text and any(p['runs'] for p in text['paragraphs']):
            if el['id'] in NO_WRAP_HEADER_IDS:
                text['wrap'] = False
            el['text'] = text
            if el['kind'] == 'shape' and not fill and not line:
                el['kind'] = 'text'
        elif el['kind'] == 'shape' and not fill and not line:
            continue  # пустой невидимый шейп

        if is_structural(el, ctx):
            el['structural'] = True

        out.append(el)
    return out


def background_of(slide, colors):
    """Цвет фона слайда.

    Фон задаётся на самом слайде, иначе наследуется от макета и мастера.
    Полупрозрачная заливка (у первого листа — F0F0F0 при 60%) в PowerPoint
    ложится на белую подложку, поэтому смешиваем её с белым: браузеру нужен
    итоговый цвет, а не пара «цвет + альфа».
    """
    for source in (slide, slide.slide_layout, slide.slide_layout.slide_master):
        bg = source.element.find(f'{{{P}}}cSld/{{{P}}}bg')
        if bg is None:
            continue

        solid = bg.find(f'.//{{{A}}}solidFill')
        if solid is None:
            # фон-картинка (blipFill) — не цвет, оставляем белую подложку
            return '#FFFFFF'

        color = color_from(solid, colors)
        if not color:
            return '#FFFFFF'
        if len(color) == 7:
            return color

        # color_from вернул цвет с альфой (#RRGGBBAA) — смешиваем с белым
        alpha = int(color[7:9], 16) / 255.0
        rgb = [int(color[i:i + 2], 16) for i in (1, 3, 5)]
        mixed = [round(part * alpha + 255 * (1 - alpha)) for part in rgb]
        return '#{:02X}{:02X}{:02X}'.format(*mixed)

    return '#FFFFFF'


def is_structural(el, ctx):
    """Каркас листа против контента страны.

    Каркас одинаков для всех стран: рубрики («Финансы», «Энергетика»),
    заголовки разделов («Технологическое лидерство»), подвал с логотипом.
    Контент — тексты, цифры, диаграммы и карты конкретной страны: у страны
    без заполненного контента он не показывается, иначе чужие данные
    читались бы как её собственные.
    """
    if el['id'] in FRAME_IDS:
        return True

    x, y, w, h = el['box']

    # подвал листа целиком: логотип центра и год — там нет данных страны
    footer_top = ctx['sheet_h'] / EMU_IN * DPI - 80
    if y > footer_top:
        return True

    if el['kind'] == 'line':
        # Разделители секций длинные, вертикальные — сетка KPI в шапке.
        # Короткие горизонтали и диагонали — выноски диаграмм и стрелки
        # между цифрами: это оформление данных Мадагаскара.
        if w > 1 and h > 1:
            return False
        return w <= 1 or w >= 200

    # Иконки блоков — часть оформления и одинаковы у всех стран.
    # Карты и фотографии заметно крупнее и остаются контентом страны.
    if el['kind'] == 'image':
        return w <= 50 and h <= 50

    text = el.get('text')
    if not text:
        # крупные подложки секций — каркас, мелкие плашки (маркеры легенды
        # у карты) относятся к контенту
        return el['kind'] == 'shape' and (w >= 200 or h >= 200)

    run = next((r for p in text['paragraphs'] for r in p['runs']), None)
    if run is None:
        return True
    size = run.get('sz') or 0

    # заголовок раздела: крупный серый капс
    if run.get('color') == '#BFBFBF' and size >= 15:
        return True

    # рубрика: плашка с заливкой; мелкие подписи внутри диаграмм не в счёт
    if el.get('fill') and size >= 12:
        return True

    # Подпись блока: короткий текст без цифр — «ВВП по ППС», «Территория»,
    # «Источник: ВОЗ», единицы измерения у осей. Такие надписи одинаковы для
    # всех стран, поэтому остаются и на незаполненном листе. У данных страны
    # почти всегда есть цифры; исключение — рейтинг вроде «BBB»: латиница
    # без пробелов, это значение, а не подпись.
    filled = [p for p in text['paragraphs'] if p['runs']]
    plain = ' '.join(r['t'] for p in filled for r in p['runs']).strip()

    # Новая шапка — правый блок до первого горизонтального разделителя.
    # Каркас здесь: подписи показателей и единицы (12 pt), пояснение «X/55»
    # (10,7 pt) и строка «Источник: …» — они одинаковы у всех стран.
    # Данные страны: числа, рейтинг «BBB», год под значением и агентство
    # рейтинга («Fitch», «S&P», «Moody’s») — всё мелким кеглем, до 10 pt.
    # Правило геометрическое, поэтому привязано к первому листу: на третьем
    # в тот же угол попадает текст страны под рубрикой, и без проверки
    # страницы он уезжал бы в лист чужой страны как часть каркаса.
    if el['id'].startswith('p1-') and x >= 520 and y < 410:
        is_numeric_value = re.match(r'^[+-]?\d', plain)
        is_rating_value = re.fullmatch(r'[A-Z]{2,4}', plain)
        is_small_value = size < 10 and not plain.startswith('Источник')
        if not is_numeric_value and not is_rating_value and not is_small_value:
            return True

    if filled and len(filled) <= 2 and len(plain) <= 35 and not re.search(r'\d', plain):
        is_value = ' ' not in plain and not re.search(r'[А-Яа-яЁё]', plain)
        return not is_value

    return False


# Метка своего листа страны: фигура sheet1_<ISO> (например, sheet1_GMB) за
# краем слайда-копии листа 1, sheet2_<ISO> (sheet2_ERI) – копии листа 2.
SHEET1_MARKER = re.compile(r'^sheet1_([A-Z]{3})$')
SHEET_MARKER = re.compile(r'^sheet([12])_([A-Z]{3})$')


def sheet_marker(slide):
    """(номер листа, код страны) из метки своего листа или None."""
    for nv in slide.shapes._spTree.iter(f'{{{P}}}cNvPr'):
        match = SHEET_MARKER.match(nv.get('name') or '')
        if match:
            return int(match.group(1)), match.group(2)
    return None


def sheet1_marker(slide):
    """Код страны из метки своего листа 1 или None."""
    marker = sheet_marker(slide)
    return marker[1] if marker and marker[0] == 1 else None


def report_sheet1_variant(code, number, base, variant, page=1):
    """Расхождения своего листа 1 страны с общим листом 1.

    Правки листа 1 в шаблоне приходится повторять на копии страны: отчёт
    показывает, каких фигур общего листа на копии нет, какие добавлены
    и у каких одноимённых фигур другая группа — признак того, что дубли
    имён легли в другом порядке и контент попадёт не в ту фигуру."""
    base_by_id = {el['id']: el for el in base}
    variant_by_id = {el['id']: el for el in variant}
    missing = [ident for ident in base_by_id if ident not in variant_by_id]
    added = [ident for ident in variant_by_id if ident not in base_by_id]
    regrouped = [
        ident for ident in variant_by_id
        if ident in base_by_id
        and base_by_id[ident].get('group') != variant_by_id[ident].get('group')
    ]

    def names(ids):
        return ', '.join(ident.replace(f'p{page}-', '', 1) for ident in ids)

    print(f'  лист {page} для {code}: слайд {number}, {len(variant)} объектов')
    if missing:
        print(f'    нет фигур общего листа ({len(missing)}): {names(missing)}')
    if added:
        print(f'    свои фигуры ({len(added)}): {names(added)}')
    if regrouped:
        print(f'    ВНИМАНИЕ: другая группа у одноимённых фигур: {names(regrouped)}')


def copy_structural(sheet, like_path):
    """Флаги каркаса из другого макета того же шаблона, по id объектов.

    Английский лист (template_eng.pptx) — копия русского с другим текстом.
    is_structural угадывает каркас в том числе по тексту (короткая русская
    подпись без цифр), и на английском угадал бы иначе: на незаполненном
    листе пропали бы одни рубрики и остались чужие значения. Поэтому каркас
    английского листа — ровно русский.
    """
    with open(like_path, encoding='utf-8') as f:
        like = json.load(f)

    def lists(layout):
        yield 'sheets', [el for page in layout['sheets'] for el in page['elements']]
        for key in ('sheet3Variants', 'sheet1Variants', 'sheet2Variants'):
            for name, variant in (layout.get(key) or {}).items():
                yield f'{key}/{name}', variant['elements']

    flags = {key: {el['id']: bool(el.get('structural')) for el in elements}
             for key, elements in lists(like)}
    changed = missing = 0
    for key, elements in lists(sheet):
        for el in elements:
            want = flags.get(key, {}).get(el['id'])
            if want is None:
                missing += 1
                continue
            changed += want != bool(el.get('structural'))
            if want:
                el['structural'] = True
            else:
                el.pop('structural', None)
    print(f'  каркас из {os.path.relpath(like_path, ROOT)}: поправлено {changed}'
          + (f', нет в нём: {missing}' if missing else ''))


def main(path, out_data=OUT_DATA, out_img=OUT_IMG, template_name='template.pptx', like=None):
    """Разбор презентации в макет.

    Формат слайда (slide_1.pptx) живёт своей парой папок: src/data/slide
    и public/slide.
    """
    OUT = {'data': out_data, 'img': out_img, 'template': template_name}
    os.makedirs(out_data, exist_ok=True)
    if os.path.isdir(out_img):
        shutil.rmtree(out_img)
    os.makedirs(out_img, exist_ok=True)
    # подписи, исправленные без правки шаблона (template_fixes.py): макет
    # снимается с той же исправленной копии, что идёт в выгрузку
    template_copy = os.path.join(out_img, template_name)
    if template_fixes.write_fixed(path, template_copy):
        path = template_copy

    global KEEP_BREAKS
    KEEP_BREAKS = template_name == 'slide_1.pptx'
    prs = Presentation(path)
    colors, fonts = parse_theme(prs)
    default_run = prs._element.find(f'{{{P}}}defaultTextStyle/{{{A}}}lvl1pPr/{{{A}}}defRPr')
    default_size = default_run.get('sz') if default_run is not None else None
    ctx = {
        'default_size_pt': int(default_size) / 100.0 if default_size else DEFAULT_SIZE_PT,
        'colors': colors,
        'fonts': fonts,
        'seen': set(),
        'out_img': out_img,
        'sheet_w': prs.slide_width,
        'sheet_h': prs.slide_height,
        # шаблон слайда: образцы блоков за краем — в безымянных группах тоже
        'keep_grouped': template_name == 'slide_1.pptx',
    }

    sheet = {
        'w': round(prs.slide_width / EMU_IN * DPI, 2),
        'h': round(prs.slide_height / EMU_IN * DPI, 2),
        'theme': {'colors': colors, 'fonts': fonts},
        'sheets': [],
    }

    # Свой лист 1 страны — копия слайда 1 с меткой sheet1_<ISO>. Такие слайды
    # стоят в шаблоне где угодно и в основную последовательность не входят:
    # листы страны и варианты листа 3 — остальные слайды по порядку.
    slides = list(prs.slides)
    markers = {number: sheet_marker(slide) for number, slide in enumerate(slides, 1)}
    main_numbers = [number for number, marker in markers.items() if not marker]

    # Листы страны — первые три основных слайда; с третьего и далее живут
    # варианты листа 3 (по слайду на каждое число карточек проектов).
    for index, number in enumerate(main_numbers[:strip_slides.SHEET_SLIDES]):
        slide = slides[number - 1]
        sp_tree = slide.shapes._spTree
        children = [c for c in sp_tree if c.tag.split('}')[1] not in ('nvGrpSpPr', 'grpSpPr')]
        ctx['group_parents'] = {}
        entry = {
            'index': index + 1,
            # номер слайда в шаблоне: по нему выгрузки берут лист
            'slide': number,
            'bg': background_of(slide, ctx['colors']),
            # префикс страницы: id объектов внутри слайда позиционные и совпадают
            'elements': prefer_on_sheet_ids(
                walk(children, slide, ctx, prefix=f'p{index + 1}-'),
                (sheet['w'], sheet['h']),
            ),
        }
        if ctx['group_parents']:
            # вложенные именованные группы листа: группа → внешняя группа
            entry['groupParents'] = ctx['group_parents']
        sheet['sheets'].append(entry)
    ctx.pop('group_parents', None)

    # Варианты листа 3: основные слайды с третьего, ключ — число пар карточек.
    # Каждый вариант извлекается с префиксом p3- и своим счётчиком имён,
    # чтобы id пар совпадали между вариантами (p3-pr_1_title и т.д.).
    sheet['sheet3Variants'] = {}
    for number in main_numbers[strip_slides.SHEET_SLIDES - 1:]:
        slide = slides[number - 1]
        variant_ctx = dict(ctx, ids={})
        sp_tree = slide.shapes._spTree
        children = [c for c in sp_tree if c.tag.split('}')[1] not in ('nvGrpSpPr', 'grpSpPr')]
        elements = walk(children, slide, variant_ctx, prefix='p3-')
        pairs = len([el for el in elements
                     if re.match(r'^p3-pr_\d+_table$', el['id'])])
        if not pairs:
            continue
        if str(pairs) in sheet['sheet3Variants']:
            print(f'  ВНИМАНИЕ: два варианта листа 3 на {pairs} карточек — '
                  f'слайды {sheet["sheet3Variants"][str(pairs)]["slide"]} и {number}')
        sheet['sheet3Variants'][str(pairs)] = {
            'slide': number,
            'bg': background_of(slide, ctx['colors']),
            'elements': elements,
        }
    print('  вариантов листа 3:', sorted(map(int, sheet['sheet3Variants'])))

    # Свои листы 1 стран: префикс p1- и свой счётчик имён, как у вариантов
    # листа 3 — одноимённые фигуры получают те же id, что на общем листе 1,
    # и контент страны ложится на них без изменений. Метка в макет не идёт.
    # Свои листы 2 стран (sheet2_<ISO>, 2026-10-23: Эритрея) – так же, с
    # префиксом p2-: контент страны ложится на одноимённые фигуры.
    sheet['sheet1Variants'] = {}
    sheet['sheet2Variants'] = {}
    for number, marker in markers.items():
        if not marker:
            continue
        page, code = marker
        key = f'sheet{page}Variants'
        if code in sheet[key]:
            print(f'  ВНИМАНИЕ: два листа {page} для {code} — слайды '
                  f'{sheet[key][code]["slide"]} и {number}')
        slide = slides[number - 1]
        variant_ctx = dict(ctx, ids={}, group_parents={})
        sp_tree = slide.shapes._spTree
        children = [c for c in sp_tree if c.tag.split('}')[1] not in ('nvGrpSpPr', 'grpSpPr')]
        elements = [el for el in prefer_on_sheet_ids(
            walk(children, slide, variant_ctx, prefix=f'p{page}-'),
            (sheet['w'], sheet['h']),
        )
                    if not SHEET_MARKER.match(el['name'] or '')]
        sheet[key][code] = {
            'slide': number,
            'bg': background_of(slide, ctx['colors']),
            'elements': elements,
            **({'groupParents': variant_ctx['group_parents']}
               if variant_ctx['group_parents'] else {}),
        }
        report_sheet1_variant(code, number, sheet['sheets'][page - 1]['elements'], elements, page)

    # шаблон кладём рядом с сайтом: из него браузер собирает выгрузку PPTX,
    # поэтому он обязан быть тем же файлом, из которого снят макет
    if os.path.abspath(path) != os.path.abspath(template_copy):
        shutil.copyfile(path, template_copy)
    # копия для браузерной выгрузки хранит ВСЕ слайды: выгрузка сама
    # выбирает вариант листа 3 и вычёркивает остальные из презентации

    if like:
        copy_structural(sheet, like)

    out_file = os.path.join(OUT['data'], 'layout.json')
    with open(out_file, 'w', encoding='utf-8') as f:
        json.dump(sheet, f, ensure_ascii=False, indent=1)

    total = sum(len(s['elements']) for s in sheet['sheets'])
    print(f'Лист {sheet["w"]:.0f}x{sheet["h"]:.0f} px, {len(sheet["sheets"])} стр., {total} объектов')
    print(f'  {out_file}')
    print(f'  картинок: {len(ctx["seen"])} → {OUT['img']}')
    print(f'  шаблон для выгрузки: {os.path.join(OUT["img"], OUT["template"])}')


# У брифа и слайда свои шаблоны и папки ресурсов.
PROFILES = {
    'sheet': (OUT_DATA, OUT_IMG, 'template.pptx'),
    'slide': (os.path.join(ROOT, 'src', 'data', 'slide'),
              os.path.join(ROOT, 'public', 'slide'), 'slide_1.pptx'),
}
SOURCES = {'template_1': 'template_1.pptx', 'template_3': 'template_3.pptx'}


if __name__ == '__main__':
    import subprocess
    raise SystemExit(subprocess.call([sys.executable, os.path.join(ROOT, 'scripts', 'import_templates.py'), *sys.argv[1:]]))
