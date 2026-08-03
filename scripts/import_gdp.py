"""Данные ВВП из data.xlsx → диаграммы листа для каждой страны.

Заполняет:

1. график «Темпы роста ВВП и прогнозы» тремя рядами:

    Темпы роста ВВП (факт)        2021–2025   gdp_2021_imf … gdp_2025_imf
    Прогнозы МВФ (апр. 2026 г.)   2025–2030   gdp_2025_imf, gdp_2026_imf … gdp_2030_imf
    Прогнозы АБР (май 2026 г.)    2025–2027   gdp_2025_imf, gdp_2026_abr, gdp_2027_abr

2. treemap «Структура ВВП» из 13 отраслей. Пять отраслей лежат в корне,
   восемь сервисных отраслей — внутри родительского узла «Услуги».

Ряды выкладываются по общей шкале лет, недостающие годы остаются пустыми —
так в PowerPoint и рисуется разрыв между фактом и прогнозом.

В таблице значения в процентах (3.8), в шаблоне — доли (0.038), формат
подписи «0.0%» их сам превращает в «3,8%». Поэтому делим на 100.

Запуск:
    python scripts/import_gdp.py
    python scripts/import_gdp.py --only MDG,KEN
"""
import argparse
import json
import os
import re
import sys

import openpyxl

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from extract_layout import ROOT  # noqa: E402

SOURCE = os.path.join(ROOT, 'data.xlsx')
COUNTRIES_DIR = os.path.join(ROOT, 'src', 'data', 'countries')
LIST = os.path.join(COUNTRIES_DIR, 'list.json')

LAYOUT = os.path.join(ROOT, 'src', 'data', 'sheet', 'layout.json')

# id диаграмм в макете (src/data/sheet/layout.json)
GDP_CHART_ID = 'p1-Диаграмма 43'
TREEMAP_CHART_ID = 'p1-Диаграмма 36'
TREEMAP_TITLE_ID = 'p1-TextBox 11'
TREEMAP_SOURCE_ID = 'p1-Прямоугольник 39'
GROWTH_BULLETS_ID = 'p1-TextBox 50'
DEBT_TREEMAP_ID = 'p1-Chart 1'
TRADE_CHART_ID = 'p1-Chart 13'
RESOURCE_CHART_ID = 'p1-Chart 49'

# Места в мире по ресурсам: десять отдельных надписей справа от графика,
# сверху вниз — от первого ресурса к десятому. Суффиксы #2 — от совпадения
# имён фигур в шаблоне, id устойчивы, пока макет не перерисован заново.
RESOURCE_RANK_IDS = [
    'p1-TextBox 4#2', 'p1-TextBox 8', 'p1-TextBox 9', 'p1-TextBox 10',
    'p1-TextBox 11#2', 'p1-TextBox 12#2', 'p1-TextBox 13',
    'p1-TextBox 14#2', 'p1-TextBox 15#2', 'p1-TextBox 16#2',
]
RESOURCE_COUNT = 10

# Торговля: девять партнёров плюс «Другие». В шаблоне категории отложены
# снизу вверх, поэтому первым идёт «Другие», а первый партнёр оказывается
# наверху — порядок в данных обратный номерам колонок.
TRADE_PARTNERS = 9

# В data.xlsx колонка четвёртой страны названа с опечаткой — без номера.
# Держим псевдоним здесь, чтобы импорт не падал; в самой таблице заголовок
# стоит поправить на top_4_country.
TRADE_COUNTRY_ALIASES = {4: 'top__country'}
DEBT_CAPTION_ID = 'p1-TextBox 4'

# Структура внешнего долга: кто кредитор и сколько это в долях ВВП.
# Группа в первом уровне пути, конкретный кредитор — во втором; у безымянных
# категорий оба уровня совпадают, так это устроено в шаблоне.
DEBT_BILATERAL_GROUP = 'Двусторонние\nорганизации'
DEBT_MULTILATERAL_COLOR = '#80B5DC'
DEBT_BILATERAL_COLOR = '#112C3F'

# Год, за который посчитан долг: в шаблоне зашит в надписи над диаграммой.
DEBT_YEAR = '2024'

# Общие подписи блока treemap. Двойной массив — абзацы и прогоны:
# он одинаково читается веб-слоем и экспортом PowerPoint.
TREEMAP_TEXT = {
    TREEMAP_TITLE_ID: [['Структура добавленной стоимости, 2022']],
    TREEMAP_SOURCE_ID: [['Источник: Африканский банк развития']],
}

# ------------------------------------------------------- правила шапки листа
#
# Точность задаётся показателем, а не величиной числа: иначе ДР Конго получает
# «91,0» по номинальному ВВП и «113» по населению — в одной шапке разный вид.
#
# Правило — набор пар (порог, знаков после запятой). Берётся первая пара, для
# которой значение по модулю не меньше порога; последняя пара работает как
# значение по умолчанию.

# Крупные величины: сотни печатаются целыми, чтобы не растягивать блок,
# единицы и десятки — с десятой долей, дроби — с двумя знаками.
# 217 · 91,0 · 4,7 · 0,46
BY_SIZE = ((100, 0), (1, 1), (0, 2))

# Показатели, которые всегда читаются с одной десятой: они лежат в узком
# диапазоне, и округление до целого стирает разницу между странами.
# 16,4 · 1,9 · 6,0 · 1,7
ONE_DECIMAL = ((0, 1),)

# Проценты печатаются целыми, десятая появляется только у долей процента:
# иначе сальдо −0,5% ВВП превращается в бессмысленный «−0%», а −6,04%
# получает шумную десятую.
# 13% · −12% · −6% · −0,5%
PERCENT = ((1, 0), (0, 1))

# Показатель шапки: колонка data.xlsx, множитель до единиц шаблона,
# правило точности, суффикс. Множитель нужен там, где единицы расходятся:
# ВВП на душу лежит в долларах, а подписан «тыс. долл./чел.».
HEADER_VALUES = {
    # id блока               колонка         ×        точность     суффикс
    'p1-TextBox 3638': ('gdp_ppp',    1.0,   BY_SIZE,     ''),   # ВВП по ППС, млрд долл.
    'p1-TextBox 3657': ('gdp_n',      1.0,   BY_SIZE,     ''),   # номинальный ВВП, млрд долл.
    'p1-TextBox 3663': ('pop',        1.0,   BY_SIZE,     ''),   # население, млн чел.
    'p1-TextBox 3668': ('sur',        1.0,   BY_SIZE,     ''),   # территория, тыс. км²
    'p1-TextBox 3642': ('gdp_pc_ppp', 0.001, ONE_DECIMAL, ''),   # ВВП на душу, тыс. долл./чел.
    'p1-TextBox 3646': ('fert',       1.0,   ONE_DECIMAL, ''),   # СКР, детей на женщину
    'p1-TextBox 31':   ('res',        1.0,   ONE_DECIMAL, ''),   # резервы, мес. импорта
    'p1-TextBox 24':   ('tr_b',       1.0,   PERCENT,     '%'),  # сальдо, % ВВП
}

HEADER_RANKS = {
    'p1-TextBox 3639': 'gdp_ppp_rank',
    'p1-TextBox 3660': 'gdp_n_rank',
    'p1-TextBox 3665': 'pop_rank',
    'p1-TextBox 3654': 'fert_rank',
    'p1-TextBox 3670': 'sur_rank',
    'p1-TextBox 3643': 'gdp_pc_ppp_rank',
}

# Текстовые поля шапки: значение переносится строкой как есть, без форматирования.
# Суверенный рейтинг устроен как показатель с подписью снизу: сам рейтинг
# крупным кеглем («BBB-», «нет»), под ним агентство мелким («Fitch», «S&P»).
HEADER_TEXTS = {
    'p1-TextBox 3621': 'sov_r',      # суверенный рейтинг
    'p1-TextBox 2': 'sov_sour',      # агентство — источник рейтинга
}

HEADER_YEARS = {
    'p1-TextBox 33': 'res_year',
    'p1-TextBox 35': 'tr_b_year',
}

# ID прежней и новой шапки и динамических тезисов очищаются перед
# перегенерацией. После перестановки
# объектов PowerPoint старый ID может уже принадлежать другому элементу, поэтому
# оставлять исторические ключи в country JSON небезопасно.
HEADER_GENERATED_IDS = {
    'p1-TextBox 6', 'p1-TextBox 13', 'p1-TextBox 53',
    'p1-TextBox 9', 'p1-TextBox 25', 'p1-TextBox 54',
    'p1-TextBox 27', 'p1-TextBox 31', 'p1-TextBox 37',
    'p1-TextBox 41', 'p1-TextBox 46', 'p1-TextBox 51',
    'p1-TextBox 3593', 'p1-TextBox 3594', 'p1-TextBox 3595',
    'p1-TextBox 3596', 'p1-TextBox 3597', 'p1-TextBox 3605',
    'p1-TextBox 3606', 'p1-TextBox 3607', 'p1-TextBox 3609',
    'p1-TextBox 3611',
    GROWTH_BULLETS_ID,
    DEBT_CAPTION_ID,
    *RESOURCE_RANK_IDS,
    *HEADER_VALUES.keys(),
    *HEADER_RANKS.keys(),
    *HEADER_YEARS.keys(),
    *HEADER_TEXTS.keys(),
}

YEARS = list(range(2021, 2031))

# Ряд: подпись, и какая колонка таблицы отвечает за каждый год.
# Порядок рядов совпадает с шаблоном, поэтому цвета остаются прежними:
# факт тёмно-синий, второй ряд серый, третий голубой.
SERIES = [
    ('Темпы роста ВВП (факт)', {
        2021: 'gdp_2021_imf', 2022: 'gdp_2022', 2023: 'gdp_2023_imf',
        2024: 'gdp_2024_imf', 2025: 'gdp_2025_imf',
    }),
    ('Прогнозы АБР (май 2026 г.)', {
        2025: 'gdp_2025_imf', 2026: 'gdp_2026_abr', 2027: 'gdp_2027_abr',
    }),
    ('Прогнозы МВФ (апр. 2026 г.)', {
        # 2025-й берётся из факта: прогноз стыкуется с фактической линией,
        # иначе между ними разрыв
        2025: 'gdp_2025_imf',
        2026: 'gdp_2026_imf', 2027: 'gdp_2027_imf', 2028: 'gdp_2028_imf',
        2029: 'gdp_2029_imf', 2030: 'gdp_2030_imf',
    }),
]

# Названия колонок намеренно совпадают с data.xlsx точь-в-точь.
# Последние восемь отраслей образуют один родительский узел «Услуги».
# Палитра основана на treemap первого слайда Мадагаскар_лист_v3.pptx.
# Для самостоятельных секторов используются отдельные ступени той же
# синей шкалы; светлый #80B5DC зарезервирован только за группой «Услуги».
TREEMAP_SECTORS = [
    ('Сельское хозяйство', None, '#173A54'),
    ('Добыча', None, '#112C3F'),
    ('Промышленность', None, '#4190CB'),
    ('ЖКХ', None, '#26587E'),
    ('Строительство', None, '#326F9F'),
    ('Торговля', 'Услуги', '#80B5DC'),
    ('Транспорт, склады и коммуникации', 'Услуги', '#80B5DC'),
    ('Финансы, страхование, бизнес и недвижимость', 'Услуги', '#80B5DC'),
    ('Гос. услуги и безопасность', 'Услуги', '#80B5DC'),
    ('Образование', 'Услуги', '#80B5DC'),
    ('Здравоохранение', 'Услуги', '#80B5DC'),
    ('Искусство, развлечения и отдых', 'Услуги', '#80B5DC'),
    ('Фин. посредничество', 'Услуги', '#80B5DC'),
]


def first_paragraph_runs():
    """Сколько прогонов в первом абзаце каждого блока шапки.

    В шаблоне число «16,4» набрано тремя прогонами — «16», «,» и «4», —
    и подставлять его надо так же, иначе лишние прогоны исчезнут вместе
    со своим оформлением.
    """
    with open(LAYOUT, encoding='utf-8') as f:
        layout = json.load(f)

    runs = {}
    for sheet in layout['sheets']:
        for el in sheet['elements']:
            paragraphs = (el.get('text') or {}).get('paragraphs') or []
            if paragraphs:
                runs[el['id']] = len(paragraphs[0]['runs'])
    return runs


def format_number(value):
    """Число под вёрстку шапки: разряд точности по величине, запятая как в РФ."""
    size = abs(value)
    if size >= 100:
        digits = 0
    elif size >= 1:
        digits = 1
    elif size >= 0.1:
        digits = 2
    else:
        digits = 3
    return f'{value:.{digits}f}'.replace('.', ',')


def is_missing(value):
    """Пустая ячейка или Excel-ошибка не должны оставлять данные шаблона."""
    if value is None or value == '':
        return True
    return isinstance(value, str) and value.strip().startswith('#')


def format_header_value(value, rule, suffix=''):
    """Показатель шапки по правилу точности из HEADER_VALUES."""
    size = abs(value)
    digits = next(d for threshold, d in rule if size >= threshold)
    return f'{value:.{digits}f}'.replace('.', ',') + suffix


def split_runs(text, count):
    """Разложить число по прогонам шаблона: «16,4» → ['16', ',', '4'].""" 
    if count >= 3 and ',' in text:
        whole, _, fraction = text.partition(',')
        return [whole, ',', fraction]
    return [text]


def split_rank_runs(value, count):
    """Заменить только место страны, сохранив постоянный знаменатель /55."""
    rank = str(int(float(value)))
    if count >= 2:
        return [rank, '/55']
    return [f'{rank}/55']


def split_year_runs(value, count):
    """Год с суффиксом «г.», сохраняя число прогонов исходного шаблона."""
    try:
        year = str(int(float(value)))
    except (TypeError, ValueError):
        year = str(value).strip()
    if count >= 4 and len(year) > 1:
        return [year[:-1], year[-1], ' ', 'г.']
    if count >= 2:
        return [f'{year} ', 'г.']
    return [f'{year} г.']


def build_header(record, runs):
    """Значения, рейтинги и годы в шапке листа."""
    text = {}

    for ident, (column, factor, rule, suffix) in HEADER_VALUES.items():
        raw = record.get(column)
        if is_missing(raw):
            text[ident] = [['—']]
            continue
        try:
            value = float(raw) * factor
        except (TypeError, ValueError):
            text[ident] = [['—']]
            continue
        # второй абзац — подпись единиц, его не трогаем
        formatted = format_header_value(value, rule, suffix)
        text[ident] = [split_runs(formatted, runs.get(ident, 1))]

    for ident, column in HEADER_RANKS.items():
        raw = record.get(column)
        if is_missing(raw):
            text[ident] = [['—']]
            continue
        text[ident] = [split_rank_runs(raw, runs.get(ident, 1))]

    for ident, column in HEADER_TEXTS.items():
        raw = record.get(column)
        # у страны без рейтинга агентства тоже нет — строка остаётся пустой,
        # иначе под «нет» повисло бы чужое «Fitch» из шаблона
        text[ident] = [['']] if is_missing(raw) else [[str(raw).strip()]]

    for ident, column in HEADER_YEARS.items():
        raw = record.get(column)
        if is_missing(raw):
            text[ident] = [['']]
            continue
        text[ident] = [split_year_runs(raw, runs.get(ident, 1))]

    return text


FIRST_VERB = re.compile(
    r'\b(?:замедлился|ускорился|сократилась|составил|выросла|нет|'
    r'[А-Яа-яЁё-]+(?:лся|лась|лось|лись|ла|ло|ли|л))\b',
    re.IGNORECASE,
)


def format_cagr(value):
    """Формат CAGR совпадает с Excel: 0.0, но с русской запятой и знаком %."""
    if is_missing(value):
        return None
    try:
        return f'{float(value):.1f}'.replace('.', ',') + '%'
    except (TypeError, ValueError):
        return None


def linked_first_verb(text, href):
    """Разделить тезис на прогоны и навесить ссылку только на первый глагол."""
    text = str(text or '').strip()
    match = FIRST_VERB.search(text)
    if match is None:
        return [text]

    linked = {'t': match.group(0)}
    href = str(href or '').strip()
    if href.lower().startswith(('http://', 'https://')):
        linked['href'] = href
    return [text[:match.start()], linked, text[match.end():]]


def growth_font_size(*parts):
    """Уместить длинные тезисы в фиксированный блок, не меняя его геометрию."""
    length = sum(len(str(part or '')) for part in parts)
    if length <= 380:
        return 12.0  # 9 pt — размер шаблона Мадагаскара
    return round(max(9.33, 12.0 * 380 / length), 2)  # минимум 7 pt


def style_runs(runs, size):
    """Добавить размер шрифта к строковым и ссылочным прогонам."""
    styled = []
    for run in runs:
        if isinstance(run, dict):
            styled.append({**run, 'sz': size})
        else:
            styled.append({'t': str(run), 'sz': size})
    return styled


def build_growth_bullets(record):
    """Три тезиса под графиком темпов роста, как в шаблоне Мадагаскара."""
    cagr = format_cagr(record.get('CAGR'))
    if cagr is None:
        first = 'Среднегодовой темп роста в 2021 -2025 гг. — нет данных.'
    else:
        first = (
            'Среднегодовой темп роста в 2021 -2025 гг. '
            f'составил {cagr}.'
        )

    thesis = record.get('text_abr')
    forecast = record.get('forecast_abr')
    second = (
        ['—'] if is_missing(thesis)
        else linked_first_verb(thesis, record.get('link'))
    )
    third = ['—'] if is_missing(forecast) else [str(forecast).strip()]
    size = growth_font_size(first, thesis, forecast)

    return {
        GROWTH_BULLETS_ID: [
            style_runs([first], size),
            style_runs(second, size),
            style_runs(third, size),
        ]
    }


def read_table():
    """Строки таблицы по названию страны в варианте МВФ."""
    wb = openpyxl.load_workbook(SOURCE, read_only=True, data_only=True)
    ws = wb.worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    wb.close()

    header = [str(c).strip() if c is not None else '' for c in rows[0]]
    table = {}
    for row in rows[1:]:
        record = dict(zip(header, row))
        name = record.get('name_IMF')
        if name:
            table[str(name).strip()] = record
    return table


def to_share(value):
    """Процент из таблицы → доля для диаграммы. Пустая клетка — разрыв ряда."""
    if value is None or value == '':
        return None
    try:
        return round(float(value) / 100.0, 6)
    except (TypeError, ValueError):
        return None


def build_gdp_chart(record):
    series = []
    for name, columns in SERIES:
        values = [to_share(record.get(columns[year])) if year in columns else None
                  for year in YEARS]
        if all(value is None for value in values):
            return None  # без данных ряд не строим
        series.append({'name': name, 'values': values})

    return {'categories': [str(year) for year in YEARS], 'series': series}


def debt_share(record):
    """Доля многосторонних кредиторов в ВВП.

    Колонка `multilateral_gdp` заполнена неоднородно: у большинства стран это
    проценты (21,37), у семи — уже доля (0,0027). Разбираем по сходимости:
    части долга обязаны складываться в `ppg_debt_to_gdp_pct`, и это
    однозначно показывает, какая из двух трактовок верна.
    """
    def num(key):
        value = record.get(key)
        if is_missing(value):
            return 0.0
        try:
            return float(value)
        except (TypeError, ValueError):
            return 0.0

    multilateral = num('multilateral_gdp')
    rest = num('bonds_gdp') + num('top1_debt_value') + num('top2_debt_value')         + num('debt_others')
    total = num('ppg_debt_to_gdp_pct')

    if abs(multilateral + rest - total) <= 0.002:
        return multilateral
    if abs(multilateral / 100 + rest - total) <= 0.002:
        return multilateral / 100
    # сумма не сошлась ни так, ни так — доверяем виду числа
    return multilateral / 100 if multilateral > 1 else multilateral


def build_debt_treemap(record):
    """Структура внешнего долга по кредиторам, в долях ВВП."""
    def num(key):
        value = record.get(key)
        if is_missing(value):
            return None
        try:
            return float(value)
        except (TypeError, ValueError):
            return None

    def узел(group, name, value, color):
        return {
            'path': [group, name],
            'value': max(value, 0.0) if value is not None else 0.0,
            'color': color,
        }

    multilateral = debt_share(record)
    top1 = record.get('top1_debt_country')
    top2 = record.get('top2_debt_country')

    nodes = [
        узел('Международные организации', 'Международные организации',
             multilateral, DEBT_MULTILATERAL_COLOR),
        узел('Облигации', 'Облигации', num('bonds_gdp'), DEBT_MULTILATERAL_COLOR),
    ]
    for country, column in ((top1, 'top1_debt_value'), (top2, 'top2_debt_value')):
        if is_missing(country):
            continue
        nodes.append(узел(DEBT_BILATERAL_GROUP, str(country).strip(),
                          num(column), DEBT_BILATERAL_COLOR))
    nodes.append(узел(DEBT_BILATERAL_GROUP, 'Другие',
                      num('debt_others'), DEBT_BILATERAL_COLOR))

    empty = all(node['value'] == 0 for node in nodes)
    return {'nodes': nodes, 'empty': empty}


def build_debt_caption(record):
    """Надпись над диаграммой долга: уровень долга и риск невыплаты.

    Абзацы и прогоны повторяют шаблон: во втором абзаце риск лежит отдельным
    прогоном, у него своё начертание.
    """
    total = record.get('ppg_debt_to_gdp_pct')
    if is_missing(total):
        уровень = f'Уровень внешнего долга в {DEBT_YEAR} г. – нет данных'
    else:
        try:
            уровень = (f'Уровень внешнего долга в {DEBT_YEAR} г. – '
                       f'{float(total) * 100:.0f}% ВВП')
        except (TypeError, ValueError):
            уровень = f'Уровень внешнего долга в {DEBT_YEAR} г. – нет данных'

    risk = record.get('debt_level')
    риск = '—' if is_missing(risk) else str(risk).strip()
    return {DEBT_CAPTION_ID: [[уровень], ['Риск невыплаты - ', риск]]}


def build_trade_chart(record):
    """Экспорт и импорт по крупнейшим торговым партнёрам, млн долл. США."""
    def имя(number):
        value = record.get(f'top_{number}_country')
        if is_missing(value):
            value = record.get(TRADE_COUNTRY_ALIASES.get(number, ''))
        return None if is_missing(value) else str(value).strip()

    def число(column):
        value = record.get(column)
        if is_missing(value):
            return None
        try:
            return round(float(value), 3)
        except (TypeError, ValueError):
            return None

    categories, exports, imports = [], [], []
    for number in range(TRADE_PARTNERS, 0, -1):
        name = имя(number)
        if not name:
            continue
        categories.append(name)
        exports.append(число(f'top_{number}_export'))
        imports.append(число(f'top_{number}_import'))

    if not categories:
        return None

    # «Другие» отложены первыми: у горизонтальной диаграммы это нижняя полоса
    categories.insert(0, 'Другие')
    exports.insert(0, число('others_export'))
    imports.insert(0, число('others_import'))

    return {
        'categories': categories,
        'series': [
            {'name': 'Экспорт', 'values': exports},
            {'name': 'Импорт', 'values': imports},
        ],
    }


def build_resources(record):
    """График «Доля мировой добычи» и места в мире по десяти ресурсам.

    Категории в диаграмме отложены снизу вверх, поэтому список идёт от
    десятого ресурса к первому — первый оказывается верхней полосой.
    Доли уже лежат долями (0.049 → «4,9%» форматом 0.0%), не делим.
    """
    def значение(column):
        value = record.get(column)
        if is_missing(value):
            return None
        try:
            return round(float(value), 6)
        except (TypeError, ValueError):
            return None

    названия, доли, места = [], [], []
    for number in range(1, RESOURCE_COUNT + 1):
        name = record.get(f'com_{number}')
        if is_missing(name):
            места.append('')
            continue
        названия.append(str(name).strip())
        доли.append(значение(f'top_com_{number}_share'))
        rank = record.get(f'top_com_{number}_rank')
        try:
            места.append(f'{int(float(rank))}-е' if not is_missing(rank) else '')
        except (TypeError, ValueError):
            места.append('')

    chart = None
    if названия:
        chart = {
            'categories': list(reversed(названия)),
            'series': [{'name': 'Share in %', 'values': list(reversed(доли))}],
        }

    text = {}
    for ident, метка in zip(RESOURCE_RANK_IDS, места):
        text[ident] = [[метка]]
    # ресурсов меньше десяти — лишние надписи очищаются
    for ident in RESOURCE_RANK_IDS[len(места):]:
        text[ident] = [['']]

    return chart, text


def build_treemap(record):
    """Одинаковая иерархия отраслей для каждой страны.

    Пустые значения сохраняются как ноль: узел остаётся в схеме данных,
    но не занимает площадь и не выдаётся за реальное значение.
    """
    nodes = []
    has_value = False
    for column, parent, color in TREEMAP_SECTORS:
        raw_value = to_share(record.get(column))
        has_value = has_value or raw_value is not None
        node = {
            'path': [parent, column] if parent else [column],
            # Площадь treemap не может быть отрицательной. FISIM в источнике
            # иногда является отрицательной корректировкой — сохраняем её
            # отдельно, а площадь такого узла делаем нулевой.
            'value': max(raw_value, 0) if raw_value is not None else 0,
            'color': color,
        }
        if raw_value is not None and raw_value < 0:
            node['rawValue'] = raw_value
        nodes.append(node)
    return {'nodes': nodes, 'empty': not has_value}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--only', help='коды стран через запятую')
    args = parser.parse_args()

    table = read_table()
    runs = first_paragraph_runs()
    with open(LIST, encoding='utf-8') as f:
        countries = json.load(f)

    wanted = set(args.only.split(',')) if args.only else None
    written, skipped = [], []
    gdp_written = treemap_written = treemap_with_data = 0

    for country in countries:
        if wanted and country['code'] not in wanted:
            continue

        record = table.get(country['nameImf'])
        gdp_chart = build_gdp_chart(record) if record else None
        # Иерархия одинакова у всех стран, даже если источнику пока нечего
        # положить в отдельные ячейки. Нули не занимают площадь на treemap.
        treemap = build_treemap(record or {})
        if not gdp_chart and not treemap:
            skipped.append(country['name'])
            continue

        path = os.path.join(COUNTRIES_DIR, f'{country["code"]}.json')
        if os.path.exists(path):
            with open(path, encoding='utf-8') as f:
                content = json.load(f)
        else:
            content = {
                '_comment': 'Контент страны — только отличия от макета листа. '
                            'Ключ: id объекта в src/data/sheet/layout.json.',
                'code': country['code'],
                'name': country['name'],
                'text': {},
                'charts': {},
            }

        charts = content.setdefault('charts', {})
        text = content.setdefault('text', {})
        for ident in HEADER_GENERATED_IDS:
            text.pop(ident, None)

        # Заголовок и источник ставятся только при заполненном treemap:
        # подпись «Структура добавленной стоимости» над пустой диаграммой
        # обещала бы данные, которых нет. Старые ключи вычищаются, иначе
        # они переживут перегенерацию после исчезновения данных.
        for ident in TREEMAP_TEXT:
            text.pop(ident, None)
        if treemap and not treemap['empty']:
            text.update(TREEMAP_TEXT)
        text.update(build_header(record or {}, runs))
        text.update(build_growth_bullets(record or {}))
        text.update(build_debt_caption(record or {}))
        charts[DEBT_TREEMAP_ID] = build_debt_treemap(record or {})
        trade = build_trade_chart(record or {})
        if trade:
            charts[TRADE_CHART_ID] = trade
        resources_chart, resources_text = build_resources(record or {})
        text.update(resources_text)
        if resources_chart:
            charts[RESOURCE_CHART_ID] = resources_chart
        if gdp_chart:
            charts[GDP_CHART_ID] = gdp_chart
            gdp_written += 1
        if treemap:
            charts[TREEMAP_CHART_ID] = treemap
            treemap_written += 1
            if not treemap['empty']:
                treemap_with_data += 1
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(content, f, ensure_ascii=False, indent=1)
        written.append(country['name'])

    print(f'Записано стран: {len(written)}')
    print(f'  график роста ВВП: {gdp_written}')
    print(f'  структура ВВП: {treemap_written} '
          f'(с данными: {treemap_with_data})')
    if skipped:
        print(f'  без данных ({len(skipped)}): {", ".join(skipped)}')


if __name__ == '__main__':
    main()
