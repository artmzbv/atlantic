import argparse
import errno
import time


import datetime


import decimal


import functools


import json


import math


import os


import re


import sys


import openpyxl


from extract_layout import ROOT  # noqa: E402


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


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


SOURCE = os.path.join(ROOT, 'data.xlsx')


COUNTRIES_DIR = os.path.join(ROOT, 'src', 'data', 'countries')


LIST = os.path.join(COUNTRIES_DIR, 'list.json')


LAYOUT = os.path.join(ROOT, 'src', 'data', 'sheet', 'layout.json')


# Заметки агентств — справочник для дашборда, на лист они не попадают,
# поэтому лежат отдельным файлом, а не в контенте страны.
NOTES = os.path.join(ROOT, 'src', 'data', 'notes.json')


NOTES_COLUMNS = {
    'coface': ('cof_strength', 'cof_weak'),
    'allianz': ('all_strength', 'all_weak'),
}


# id диаграмм в макете (src/data/sheet/layout.json)
GDP_CHART_ID = 'p1-gdp_chart'
# Страна, с листа которой снят шаблон: только у неё содержимое шаблона —
# её собственные данные (TEMPLATE_COUNTRY в src/utils/constants/constants.js).
TEMPLATE_COUNTRY = 'MDG'


TREEMAP_CHART_ID = 'p1-gdp_structure_treemap'


TREEMAP_TITLE_ID = 'p1-TextBox 11'


TREEMAP_SOURCE_ID = 'p1-Прямоугольник 39'


GROWTH_BULLETS_ID = 'p1-gdp_note'


DEBT_TREEMAP_ID = 'p1-debt_treemap'


# Торговля: два процентных стека по товарным группам. Прежний график
# топ-10 партнёров (Chart 13) из шаблона убран — его ключ вычищается.
TRADE_LEGACY_CHART_ID = 'p1-Chart 13'


TRADE_CHARTS = {
    'import': ('p1-import_chart', 'p1-import_total'),
    'export': ('p1-export_chart', 'p1-export_total'),
}


TRADE_OTHERS = 'Прочие'


# Подписи над графиками: год свой у каждой страны — колонка date.
TRADE_YEAR = '2024'


TRADE_TITLES = {
    'p1-import_info': 'Импорт, {year} г.',
    'p1-export_title': 'Экспорт, {year} г.',
}


# Строка над каждым графиком торговли: крупнейшая товарная группа стороны.
# Фигура над импортом переименована по конвенции, над экспортом — ещё нет,
# поэтому берётся её шаблонное имя (а если переименуют в export_subtitle,
# подхватится оно). Кегль шаблонный: 13.33 px листа = 10 pt.
# Полные названия товарных групп для подписей: в самих графиках группы
# подписаны коротко («Растит. продукты»), а в строке над графиком нужна
# развёрнутая форма со строчной буквы. Ключи совпадают с данными точь-в-точь;
# группы, которых здесь нет (Медь, Руды, Табак и другие самодостаточные),
# ставятся короткими — импорт сообщает о них в конце прогона.
TRADE_GROUP_NAMES = {
    'Растит. продукты': 'Продукты растительного происхождения',
    'Химпром': 'Продукция химической промышленности',
    'Машины и оборуд.': 'Машины и оборудование',
    'Мех.оборудование': 'Механическое оборудование',
    'Металлы': 'Металлы и изделия',
    'Древесина': 'Древесина и изделия',
    'Текстиль': 'Текстиль и изделия',
    'Минпродукты*': 'Минеральные продукты '
                    '(без топливно-энергетических товаров)',
    'Топливо и энергия': 'Топливо и энергетические товары',
    'Нефтепродукты, газ': 'Нефтепродукты и природный газ',
    'Стройматериалы': 'Строительные материалы',
    'Злаки': 'Зерновые культуры',
    'Драгоценности': 'Драгоценные металлы',
    'Эл.оборудование': 'Электрическое оборудование',
    'Обувь, шляпы и галантерея': 'Обувь, головные уборы и галантерея',
    'Суда': 'Суда и плавучие средства',
    'Жиры и масла': 'Жиры и масла животного происхождения',
    'Транспортные средства': 'Транспортные средства',
    'Чёрные металлы': 'Черные металлы и изделия',
    'Сахар': 'Сахар и кондитерские изделия',
}
TRADE_UNKNOWN_GROUPS = set()


TRADE_SUBTITLES = {
    'import': ('p1-import_subtitle', 'Главная группа импорта – {name}'),
    'export': ('p1-export_subtitle', 'Главная группа экспорта – {name}'),
}
TRADE_SUBTITLE_FALLBACK = {'p1-export_subtitle': 'p1-TextBox 3613'}
TRADE_SUBTITLE_FONT = 13.33


def build_trade_subtitles(record):
    """«Главная экспортная/импортная группа – …» по товарным итогам стороны."""
    text = {}
    for side, (ident, template) in TRADE_SUBTITLES.items():
        if not template_text(ident):
            ident = TRADE_SUBTITLE_FALLBACK.get(ident, ident)
        best, best_value = '', 0.0
        for number in range(1, TRADE_GROUPS + 1):
            name = record.get(f'{side}_c{number}')
            if is_missing(name):
                continue
            # в данных попадается неразрывный ноль-ширины (Живые животные)
            name = str(name).replace('​', '').strip()
            try:
                value = float(record.get(f'{side}_c{number}_total'))
            except (TypeError, ValueError):
                continue
            if name and value > best_value:
                best, best_value = name, value
        if not best:
            text[ident] = [['']]
            continue
        full = TRADE_GROUP_NAMES.get(best)
        if full is None:
            TRADE_UNKNOWN_GROUPS.add(best)
            full = best.rstrip('*').strip()
        full = full[:1].lower() + full[1:]
        text[ident] = [style_runs([template.format(name=full)],
                                  TRADE_SUBTITLE_FONT)]
    return text


# Примечание к товарной группе «Минпродукты» под графиками торговли:
# в шаблоне это авторский текст, поэтому у стран, кроме Мадагаскара,
# блок пустел.
TRADE_NOTE = {
    'p1-TextBox 3671': [[
        '* Минпродукты - без топливно-энергетических товаров'
    ]],
}


# Пятый партнёр: в шаблоне этот ряд малиновый, а на полосе он должен быть
# светлым — тот же голубой, что у четвёртого, с прозрачностью 20%.
TRADE_FIFTH_COLOR = '#C0DAEECC'


TRADE_GROUPS = 10   # товарных групп по каждой стороне


TRADE_FLOW_PARTNERS = 5  # партнёров в колонках import_p1..p5


RESOURCE_CHART_ID = 'p1-top_com_chart'


# Шкала «Доля мировой добычи» — только целые проценты.
# Шаг берётся из ряда 1 / 2 / 5 процентных пунктов (и тех же цифр на порядок
# выше — 10, 20, 50): выбирается самый мелкий, при котором делений выходит
# не больше пяти. Автоматический шаг PowerPoint давал 0,25% и 0,5%, и
# при формате «0%» подписи оси повторялись («0% 0% 1% 1% 2%»).
# Максимум считается с запасом RESOURCE_HEADROOM: между концом самой длинной
# полосы и колонкой мест в мире всегда остаётся пространство.
RESOURCE_TICKS = 5


RESOURCE_STEPS = (1, 2, 5)


RESOURCE_HEADROOM = 1.15


RESOURCE_AXIS_GAP = 0.5    # запас до конца оси, в долях деления


# Точность шкалы подбирается по максимальной доле: у страны, где всё меньше
# процента, целые деления дали бы ось «0% … 1%» с невидимыми полосами.
# Правило одно на все порядки: пока максимум подписывается нулём, добавляем
# знак после запятой. Целые проценты — шаблонный вид, всё меньше процента —
# десятые, «0,0%» — сотые, и так далее до RESOURCE_MAX_DECIMALS.
RESOURCE_MAX_DECIMALS = 4


# Ступени шкалы генерации: из палитры листа берём синие оттенки (у серых
# синий канал почти равен красному) и отбрасываем те, что по яркости
# сливаются с предыдущей ступенью.
RAMP_MIN_BLUE = 30      # насколько синий канал должен превышать красный


RAMP_MIN_STEP = 0.008   # минимальная разница яркости между ступенями


INVESTOR_NAMES = {
    'Algeria': 'Алжир',
    'Australia': 'Австралия',
    'Azerbaijan, Republic of': 'Азербайджан',
    'Belgium': 'Бельгия',
    'Bermuda': 'Бермуды',
    'Botswana': 'Ботсвана',
    'Brazil': 'Бразилия',
    'British Virgin Islands': 'Брит. Виргинские о-ва',
    'Burkina Faso': 'Буркина-Фасо',
    'Canada': 'Канада',
    'Cayman Islands': 'Каймановы о-ва',
    "China, People's Republic of": 'Китай',
    "Côte d'Ivoire": 'Кот-д’Ивуар',
'Denmark': 'Дания',
    'France': 'Франция',
    'Germany': 'Германия',
    'Greece': 'Греция',
    "Hong Kong Special Administrative Region, People's Republic of China":
'Гонконг',
    'India': 'Индия',
    'Indonesia': 'Индонезия',
    'Ireland': 'Ирландия',
    'Italy': 'Италия',
    'Kenya': 'Кения',
    'Korea, Republic of': 'Южная Корея',
    'Kuwait': 'Кувейт',
    'Luxembourg': 'Люксембург',
    'Mali': 'Мали',
    'Mauritius': 'Маврикий',
    'Morocco': 'Марокко',
    'Netherlands, The': 'Нидерланды',
    'Nigeria': 'Нигерия',
    'Norway': 'Норвегия',
    'Not Specified (including Confidential)': 'Не указано',
    'Portugal': 'Португалия',
    'Senegal': 'Сенегал',
    'Singapore': 'Сингапур',
    'South Africa': 'ЮАР',
    'Spain': 'Испания',
    'Switzerland': 'Швейцария',
    'Thailand': 'Таиланд',
    'Togo': 'Того',
    'Türkiye, Republic of': 'Турция',
    'United Arab Emirates': 'ОАЭ',
    'United Kingdom': 'Великобритания',
    'United States': 'США',
}


# Годы графика роста ВВП и ряды: колонка таблицы за каждый год. Значения
# лежат процентами (4,7 — это 4,7%), как и в диаграмме шаблона. Порядок
# рядов совпадает с шаблоном, поэтому цвета остаются прежними: прогноз АБР
# по стране светлый, МВФ по стране голубой, МВФ по Африке тёмно-синий.
# Имена рядов берутся из шаблона: в них зашиты даты выпуска прогнозов,
# а название страны шаблона заменяется на своё.
YEARS = list(range(2021, 2032))
GDP_TEMPLATE_COUNTRY_NAME = 'Мадагаскар'


SERIES = [
    {
        # 2025-й берётся у МВФ: прогноз стыкуется с общей линией,
        # иначе между ними разрыв (так и в шаблоне)
        2025: 'gdp_2025_imf', 2026: 'gdp_2026_abr', 2027: 'gdp_2027_abr',
    },
    {
        2021: 'gdp_2021_imf', 2022: 'gdp_2022', 2023: 'gdp_2023_imf',
        2024: 'gdp_2024_imf', 2025: 'gdp_2025_imf', 2026: 'gdp_2026_imf',
        2027: 'gdp_2027_imf', 2028: 'gdp_2028_imf', 2029: 'gdp_2029_imf',
        2030: 'gdp_2030_imf', 2031: 'gdp_2031_imf',
    },
    {year: f'gdp_{year}_imf_africa' for year in range(2021, 2032)},
]


# Шаг оси «Темпы роста ВВП и прогнозы». Размах у стран разный: у Эритреи
# 3 п.п., у Южного Судана 72 (спад −26% в 2022-м и рост +46% в 2027-м),
# а шаблонный шаг в один пункт один на всех — там он давал 72 деления.
# Шаг подбирается из ряда 1/2/5×10ⁿ так, чтобы делений было не больше
# GDP_TICKS; мельче процентного пункта деления не нужны — темпы роста
# читаются целыми процентами.
GDP_TICKS = 8
GDP_STEPS = (1, 2, 5)
GDP_MIN_STEP = 1   # процентный пункт: значения лежат процентами


# Блок «Территория»: сноска стоит отдельным блоком под цифрой.
TERRITORY_NOTE_ID = 'p1-pol_note'


# Прим. под структурой долга: текст общий для всех стран.
DEBT_NOTE = {
    'p1-debt_note': [[
        'Прим: Кредиты от международных организаций, как правило, '
        'низкорисковые и предоставляются по льготным ставкам'
    ]],
}


# Год, за который посчитан долг: в шаблоне зашит в надписи над диаграммой.
DEBT_YEAR = '2024'


# Возрастные группы населения приходят тысячами человек.
POPULATION_SCALE = 1000


# Блок «Интро»: колонки таблицы и границы кегля. Формулировки у стран
# разной длины, а рамки в шаблоне фиксированные, поэтому кегль ужимается.
INTRO_TITLE_COLUMN = 'title'


INTRO_TEXT_COLUMN = 'description'


INTRO_TITLE_SIZE = 32.0


INTRO_TITLE_MIN = 18.0


INTRO_TITLE_GLYPH = 0.70   # прописные в Arial шире строчных примерно на треть


INTRO_TEXT_SIZE = 16.0


INTRO_TEXT_MIN = 11.0


INTRO_TEXT_GLYPH = 0.55


TEXT_DENSITY = 0.86   # площадь на знак в долях кегля², снято с вёрстки
TEXT_TAIL = 40        # неполная строка в конце каждого абзаца, знаков


# Цвет подчёркнутой ссылки в тезисах — из шаблона.
LINK_COLOR = '#AD1B66'


BULLET_MARGIN = 12.0     # отступ под маркер абзаца, px


# Способы прихода к власти, которых нет в словаре склонений: копятся при
# импорте и печатаются в конце, чтобы список можно было пополнить.
# Способ прихода к власти ставится в винительный падеж: «Пришел к власти
# через конкурентные выборы». Неизвестные формулировки печатаются в конце
# импорта, чтобы словарь можно было пополнить.
ENTRY_ACCUSATIVE = {
    'военный захват': 'военный захват',
    'военный переворот': 'военный переворот',
    'конкурентные выборы': 'конкурентные выборы',
    'неконкурентные выборы': 'неконкурентные выборы',
    'победа в вооруженном конфликте': 'победу в вооруженном конфликте',
    'наследование престола': 'наследование престола',
    'назначение президентом': 'назначение Президентом',
    'назначение через процесс оон': 'назначение в рамках процесса ООН',
    'политический преемник': 'политическую преемственность',
}


POLITICS_UNKNOWN_ENTRIES = set()


# Сноска под блоком «Территория»: текст общий для всех стран.
# Разбивка прогонов повторяет шаблон: на слове «сохраняет» в шаблоне
# висит ссылка на кодбук V-Dem, и подстановка по позициям сохраняет
# её стиль (розовое подчёркнутое слово, остальной текст — как в шаблоне).
TERRITORY_NOTE = {
    TERRITORY_NOTE_ID: [[
        '*Территория, где государство ',
        'сохраняет',
        ' верховную власть и способно подавить '
        'конкурирующие центры контроля',
    ]],
}


# Подписи treemap «Структура ВВП»: общие для всех стран.
TREEMAP_TEXT = {
    TREEMAP_TITLE_ID: [['Структура добавленной стоимости, 2022']],
    TREEMAP_SOURCE_ID: [['Источник: Африканский банк развития']],
}


# Названия колонок намеренно совпадают с data.xlsx точь-в-точь.
# Последние восемь отраслей образуют один родительский узел «Услуги».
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


# Плитка «N% территорий под эффективным контролем государства».
TERRITORY_ID = 'p1-pol_territory'


FOOD_AFRICA_CATEGORY = 'Африка'


FOOD_AFRICA_COLUMN = 'food_africa_total'


FOOD_AFRICA_TOTAL_ID = 'p2-food_africa_total'


# населения». Текст общий, но в макете он страна-специфичный, поэтому
# берётся из шаблона и проставляется вместе с графиком.
FOOD_CAPTION_ID = 'p2-food_info'


# Блок «Продовольствие и вода»: калорийность рациона. Левый столбец —
# среднее по Африке одним значением, правый — стек шести продуктов страны.
# Порядок рядов шаблонный, снизу вверх: от шестого продукта к первому,
# последним идёт ряд африканского столбца. Цвета закреплены за позициями,
# поэтому в данные они не пишутся.
FOOD_CHART_ID = 'p2-food_chart'


FOOD_COUNT = 6


FOOD_COUNTRY_COLUMN = 'food_country_total'


FOOD_COUNTRY_TOTAL_ID = 'p2-food_country_total'


FOOD_NAME = 'top_{number}_food_name_ru'


FOOD_TITLE = 'Основная культура – {names}'


FOOD_TITLE_COUNT = 1


FOOD_TITLE_GLYPH = 0.64   # жирный Arial шире обычного примерно на пятую часть


FOOD_TITLE_ID = 'p2-food_title'


FOOD_TITLE_MIN = 9.33     # 7 pt — мельче заголовок теряется


FOOD_TITLE_SIZE = 13.33   # кегль шаблона


FOOD_TOTAL_UNIT = ' ккал '


# в таблице у третьей позиции колонка названа с большой буквы
FOOD_VALUE = ('top_1_food_value', 'top_2_food_value', 'top_3_food_Value',
              'top_4_food_value', 'top_5_food_value', 'top_6_food_value')


FOOD_YEAR_COLUMN = 'food_year'


GENERATION_CHART_ID = 'p1-generation_chart'


GENERATION_SOURCES = [
    'Газ',
    'Уголь',
    'Нефтепродукты и прочее ископаемое топливо',
    'Ветроэнергетика',
    'Биоэнергетика',
    'Солнечная энергетика',
    'Гидроэнергетика',
    'Атомная энергетика',
    'Прочие возобновляемые источники',
]


INTRO_TEXT_ID = 'p1-description'


# Блок «Интро»: заголовок листа и абзац-описание. В таблице заполнены
# не у всех стран — у остальных остаётся «СТРАНА: » и пустое описание.
INTRO_TITLE_ID = 'p1-title'


INVESTORS_CAPTION = {

    'p1-investors_info': [['Основные инвесторы в 2024 г., доля в %']],

}


# Бублик «Основные инвесторы»: пять стран-инвесторов и «Другие страны».
# Цвета точек закреплены в шаблоне за позициями, поэтому порядок долей
# сохраняется табличным (inv_1 — крупнейший инвестор).
INVESTORS_CHART_ID = 'p1-investors_chart'


INVESTORS_COUNT = 5


INVESTORS_OTHERS = 'Другие страны'


INVESTORS_TITLE = 'Ключевые инвесторы - {countries}'


INVESTORS_TITLE_COUNT = 2


# Заголовок блока: два крупнейших инвестора. В шаблоне на его месте стоит
# авторский текст про Мадагаскар, поэтому у остальных стран он пустел.
INVESTORS_TITLE_ID = 'p1-investors_title'


# линией на правой оси. Годы и границы групп берутся из таблицы, поэтому
# подписи рядов собираются здесь, а не наследуются от шаблона.
POPULATION_CHART_ID = 'p2-pop_chart'


POPULATION_GROUPS = (
    ('Люди до 15 лет', 'pop_0-15_{year}'),
    ('Люди в возрасте 15-59 лет', 'pop_15-59_{year}'),
    ('Люди старше 60 лет', 'pop_60+_{year}'),
)


POPULATION_MEDIAN = ('Медианный возраст, лет (пр. ось)', 'median_{year}')


POPULATION_YEARS = ('2000', '2025', '2050')


# Подпись над графиком ресурсов: текст общий для всех стран, но в макете
# помечен как страна-специфичный, поэтому пустел у всех, кроме Мадагаскара.
RESOURCE_CAPTION_ID = 'p1-top_com_info'


RESOURCE_COUNT = 10


# Места в мире по ресурсам: десять отдельных надписей справа от графика,
# сверху вниз — от первого ресурса к десятому. Суффиксы #2 — от совпадения
# имён фигур в шаблоне; после перестановки блоков Финансы и Структура
# экономики (сентябрь 2026) порядок одноимённых фигур сменился: первым
# «TextBox 4» в документе стал ранг ресурса, вторым — подпись долга.
RESOURCE_RANK_IDS = [
    'p1-top_com_1_rank', 'p1-top_com_2_rank', 'p1-top_com_3_rank', 'p1-top_com_4_rank',
    'p1-top_com_5_rank', 'p1-top_com_6_rank', 'p1-top_com_7_rank',
    'p1-top_com_8_rank', 'p1-top_com_9_rank', 'p1-top_com_10_rank',
]


# миллиона, поэтому единица выбирается по величине — как в шаблоне,
# где экспорт России в Мадагаскар подписан тысячами.
RU_TRADE = {
    'p2-imp_ru_chart': {
        'name': 'imp_ru_name_{number}',
        'value': 'imp_ru_value_{number}',
        'caption': 'p2-imp_ru_title',
        'title': 'Экспорт России, {unit} долл. США, {year} г. ',
    },
    'p2-exp_ru_chart': {
        'name': 'exp_ru_name_{number}',
        'value': 'exp_ru_value_{number}',
        'caption': 'p2-exp_ru_title',
        'title': 'Импорт России, {unit} долл. США, {year} г. ',
    },
}


RU_TRADE_COUNT = 10


RU_TRADE_TICKS = 5  # делений на оси: чаще подписи сливаются в сплошную строку


RU_TRADE_YEAR = '2024'


# Бублик «Главные туристы» на втором листе: пять стран и «Прочие».
# Названия в таблице уже русские, доли лежат долями (0.18 → «18%»).
TOURISM_CHART_ID = 'p2-inbound_arrivals_chart'


TOURISM_COUNT = 5


TOURISM_GENITIVE = {
    'Алжир': 'Алжира',
    'Ангола': 'Анголы',
    'Африка': 'Африки',
    'Бельгия': 'Бельгии',
    'Ближний Восток': 'Ближнего Востока',
    'Бразилия': 'Бразилии',
    'Великобритания': 'Великобритании',
    'Германия': 'Германии',
    'ДР Конго': 'ДР Конго',
    'Египет': 'Египта',
    'Замбия': 'Замбии',
    'Зимбабве': 'Зимбабве',
    'Испания': 'Испании',
    'Италия': 'Италии',
    'Камерун': 'Камеруна',
    'Кения': 'Кении',
    "Кот д'Ивуар": "Кот д'Ивуара",
    'Ливия': 'Ливии',
    # в таблице название Мадагаскара набрано с опечаткой
    'Мадагарска': 'Мадагаскара',
    'Мадагаскар': 'Мадагаскара',
    'Малави': 'Малави',
    'Мозамбик': 'Мозамбика',
    'Нигер': 'Нигера',
    'Нигерия': 'Нигерии',
    'Нидерланды': 'Нидерландов',
    'Португалия': 'Португалии',
    'Реюньон': 'Реюньона',
    'Россия': 'России',
    'Руанда': 'Руанды',
    'США': 'США',
    'Саудовская Аравия': 'Саудовской Аравии',
    'Сенегал': 'Сенегала',
    'Сербия': 'Сербии',
    'Тайвань': 'Тайваня',
    'Танзания': 'Танзании',
    'Тунис': 'Туниса',
    'Уганда': 'Уганды',
    'Франция': 'Франции',
    'Эфиопия': 'Эфиопии',
    'ЮАР': 'ЮАР',
    'Япония': 'Японии',
}


# Две плитки справа от бублика: вклад туризма в ВВП и в занятость.
# В таблице значения долями (0,0212 → «2,1%»). Рядом стоит среднее
# по Африке — считается по тем странам, где значение заполнено.
TOURISM_KPI = {
    'tour_dir_gdp': {'value': 'p2-tour_dir_gdp', 'average': 'p2-TextBox 15',
                     'year': 'p2-TextBox 10', 'caption': 'p2-TextBox 16'},
    'tour_dir_empl': {'value': 'p2-tour_dir_empl', 'average': 'p2-TextBox 18',
                      'year': 'p2-TextBox 34', 'caption': 'p2-TextBox 20',
                      'title': 'p2-TextBox 38'},
}


TOURISM_KPI_MISSING = 'н/д'


TOURISM_NAME = 'inbound_arrivals_country_{number}'


# Примечание и источник под бубликом: в шаблоне это авторский текст
# Мадагаскара, поэтому у остальных стран блок пустел и белым пятном
# перекрывал подпись нижнего сектора. Текст берётся из шаблона: правка
# формулировки у автора доходит до всех стран с ближайшим импортом.
TOURISM_NOTE_ID = 'p2-tourism_note'


# Альтернативы общему примечанию: у Габона и Бурунди свои годы разбивки
# по странам прибытия и свои источники. Автор рисует такое примечание
# в шаблоне отдельной фигурой и паркует за правым краем листа, как ports_alt.
# У своей страны альтернатива встаёт на место общего примечания, общее
# снимается; у остальных стран альтернатива снимается целиком.
TOURISM_NOTE_ALTERNATIVES = {
    'GAB': 'p2-tourism_note_gabon',
    'BDI': 'p2-tourism_note_burundi',
}


TOURISM_SHARE = 'inbound_arrivals_country_{number}_percent'


TOURISM_TITLE = 'Больше всего поездок из {countries}'


# Заголовок блока: «Больше всего поездок из Франции и Италии» — два первых
# направления в родительном падеже. Несклоняемые названия («ЮАР», «Малави»)
# стоят в словаре как есть, чтобы новое имя было видно в отчёте импорта.
TOURISM_TITLE_ID = 'p2-inbound_arrivals_title'


TOURISM_TOTAL_COLUMN = 'total_visitors_mln'


# Всего прибытий — плашка в середине бублика. В таблице значение в млн.
TOURISM_TOTAL_ID = 'p2-total_visitors_mln'


TOURISM_UNKNOWN_NAMES = set()


# перенос строки в названии — как в шаблоне
WATER_AFRICA = ('water_sub_africa', 'Африка\nюжнее Сахары')


WATER_CAPTION = ('Доступ к улучшенным источникам воды (менее 30 мин. '
                 'на поход туда-обратно), доля населения, {year} г.')


WATER_CAPTION_ID = 'p2-water_caption'


# Столбец страны стоит рядом с Африкой южнее Сахары: слева, если у страны
# доступ ниже, и справа, если выше. Мир всегда замыкает.
WATER_CHART_ID = 'p2-water_chart'


WATER_COLOR = '#4190CB'          # столбец страны


WATER_COLOR_MUTED = '#4190CB99'  # столбцы для сравнения


WATER_COUNTRY_COLUMN = 'water_country'


WATER_LEVELS = ('низкий', 'средний', 'высокий')


WATER_TITLE = 'Доступ к воде – {level}'


# низкий, между Африкой и миром — средний, на мировом уровне и выше —
# высокий.
WATER_TITLE_ID = 'p2-water_title'


WATER_WORLD = ('water_world', 'Мир')


WATER_YEAR_COLUMN = 'water_world year'


BULLET_CHAR = '•'


BULLET_MARGIN = 18.0  # отступ маркера, как у тезисов под графиком роста


DEBT_BILATERAL_COLOR = '#112C3F'


# Структура внешнего долга: кто кредитор и сколько это в долях ВВП.
# Группа в первом уровне пути, конкретный кредитор — во втором; у безымянных
# категорий оба уровня совпадают, так это устроено в шаблоне.
DEBT_BILATERAL_GROUP = 'Двусторонние\nорганизации'


DEBT_CAPTION_ID = 'p1-debt_caption'


# источник данных долга — из колонки debt_source (у большинства «МВФ»,
# у Намибии и Сейшел — национальные ведомства)
DEBT_SOURCE_ID = 'p1-debt_source'
DEBT_SOURCE_COLUMN = 'debt_source'


DEBT_MULTILATERAL_COLOR = '#80B5DC'


# облигации — свой оттенок, светлее международных организаций
DEBT_BONDS_COLOR = '#C0DAEE'


# Год доступа к электроэнергии в таблице не хранится — он один для всех стран.
ENERGY_ACCESS_YEAR = 2024


ENERGY_RANKS = {
    'p1-el_rank': 'el_rank',
    'p1-el_firms_rank': 'el_firms_rank',
    'p1-el_losses_rank': 'el_losses_rank',
}


# Блок «Энергетика»: три плитки с показателем, местом в рейтинге и годом.
# Знаменатель места здесь 54, а не 55, как в шапке: так набрано в шаблоне.
# Знаменатель мест: столько стран в брифе (Западная Сахара из рассмотрения
# исключена). В шаблоне местами остался прежний «/55», поэтому подпись под
# шапкой пересобирается вместе с самими местами.
RANK_TOTAL = 54
RANK_LEGEND_ID = 'p1-sources_explanation'
RANK_LEGEND = {
    RANK_LEGEND_ID: [[f'X/{RANK_TOTAL} – ', 'рейтинг среди стран Африки (без Западной Сахары)']],
}

RES_COMMENT_ID = 'p1-res_comment'
RES_STAR_ID = 'p1-res_star'


def build_res_comment(record):
    """Примечание к резервам и звёздочка видны только при наличии текста."""
    raw = record.get('res_comment')
    value = '' if is_missing(raw) else str(raw).strip()
    if not value:
        return {RES_COMMENT_ID: [['']], RES_STAR_ID: [['']]}, [RES_COMMENT_ID, RES_STAR_ID]
    return {
        RES_COMMENT_ID: [[line] for line in value.splitlines()],
        RES_STAR_ID: template_text(RES_STAR_ID) or [['*']],
    }, []


ENERGY_RANK_TOTAL = 54


# Описание сектора справа от плиток: с сентября 2026 тексты el_text
# короткие (один абзац до ~600 знаков) и живут в одном блоке — бывшей
# правой колонке. Ссылка el_text_link — на первом глаголе, как в тезисах
# роста.
ENERGY_TEXT_ID = 'p1-el_text'
# Бывшую среднюю колонку (TextBox 3651) автор удалил из шаблона, и её имя
# PowerPoint отдал подписи «Источник: FAO» в сельском хозяйстве. Прежние
# импорты писали в этот id пустоту — след вычищается в основном проходе,
# иначе он затирал бы источник у всех стран.
ENERGY_PARKED_ID = 'p1-agro_source'
# Заголовок блока: два главных источника генерации из данных страны.
GENERATION_TITLE_ID = 'p1-generation_title'
GENERATION_TITLE_NAMES = {
    'Газ': 'газ',
    'Уголь': 'уголь',
    'Нефтепродукты и прочее ископаемое топливо': 'нефтепродукты',
    'Ветроэнергетика': 'ветроэнергетика',
    'Биоэнергетика': 'биоэнергетика',
    'Солнечная энергетика': 'солнечная энергетика',
    'Гидроэнергетика': 'гидроэнергетика',
    'Атомная энергетика': 'атомная энергетика',
    'Прочие возобновляемые источники': 'прочие возобновляемые источники',
}


ENERGY_YEARS = {
    'p1-TextBox 3588': None,
    'p1-el_firms_year': 'el_firms_year',
    'p1-el_losses_year': 'el_losses_year',
}


HEADER_RANKS = {
    'p1-gdp_ppp_rank': 'gdp_ppp_rank',
    'p1-gdp_n_rank': 'gdp_n_rank',
    'p1-pop_rank': 'pop_rank',
    'p1-fert_rank': 'fert_rank',
    'p1-sur_rank': 'sur_rank',
    'p1-gdp_pc_ppp_rank': 'gdp_pc_ppp_rank',
}


# Текстовые поля шапки: значение переносится строкой как есть, без форматирования.
# Суверенный рейтинг устроен как показатель с подписью снизу: сам рейтинг
# крупным кеглем («BBB-», «нет»), под ним агентство мелким («Fitch», «S&P»).
HEADER_TEXTS = {
    'p1-sov_r': 'sov_r',      # суверенный рейтинг
    'p1-sov_sour': 'sov_sour',      # агентство — источник рейтинга
}


HEADER_YEARS = {
    'p1-res_year': 'res_year',
    'p1-tr_b_year': 'tr_b_year',
}


POLITICS_FONT = 10.67     # фиксированные 8 pt в PowerPoint, px при 96 dpi


# Блок «Политика»: колонка politics хранит три строки вида «Метка: значение».
# Метки уже набраны в шаблоне жирным, подставляются только значения; глава
# правительства разложен на имя и роль в скобках — так свёрстан шаблон.
POLITICS_ID = 'p1-pol_text'


TERRITORY_CAPTION = 'территорий под эффективным контролем государства*'


# Крупные величины: сотни печатаются целыми, чтобы не растягивать блок,
# единицы и десятки — с десятой долей, дроби — с двумя знаками.
# 217 · 91,0 · 4,7 · 0,46
BY_SIZE = ((100, 0), (1, 1), (0, 2))


ENERGY_TEXT_MAX_SIZE = 12.0  # 9 pt — кегль блока в шаблоне


ENERGY_TEXT_MIN_SIZE = 5.33  # 4 pt — нижняя граница читаемости на A3


# Первый глагол тезиса — на нём стоит ссылка на источник. Морфологии здесь
# нет, различаем по окончаниям: возвратные и личные формы почти не совпадают
# с существительными. Тезисы роста начинаются с прошедшего времени, описания
# энергосектора — с настоящего («сектор характеризуется…»).
# Глагольные окончания, почти не встречающиеся у существительных: по ним
# ищется первый глагол тезиса, на него вешается ссылка.
VERB = re.compile(
    r'(?<![\w-])'
    r'(?:выросла|'
    r'[а-яё][а-яё-]{2,}'
    r'(?:ется|ится|ются|атся|ятся|лся|лась|лось|лись'
    r'|ает|яет|ует|еет|ают|яют|уют|еют|ила|ило|или|ала|ало|али'
    r'|ел|ела|ело|ели|ял|яла|яло|яли|ил|ал))'
    r'(?![\w-])',
    re.IGNORECASE,
)

# Существительные с глагольными окончаниями, встречающиеся в этих текстах.
NOT_VERB = {
    'потенциал', 'материал', 'капитал', 'канал', 'персонал', 'минерал',
    'портал', 'терминал', 'интервал', 'финал', 'филиал', 'мемориал',
    'начало', 'зеркало', 'село', 'дело', 'тело', 'число', 'масштабе',
    'квартал', 'арсенал', 'журнал', 'сигнал', 'идеал', 'ритуал', 'провал',
    'показатели', 'начала',
}


GLYPH_WIDTH = 0.53    # средняя ширина знака Arial в долях кегля


# Показатели, которые всегда читаются с одной десятой: они лежат в узком
# диапазоне, и округление до целого стирает разницу между странами.
# 16,4 · 1,9 · 6,0 · 1,7
ONE_DECIMAL = ((0, 1),)


# Проценты печатаются целыми, десятая появляется только у долей процента:
# иначе сальдо −0,5% ВВП превращается в бессмысленный «−0%», а −6,04%
# получает шумную десятую.
# 13% · −12% · −6% · −0,5%
PERCENT = ((1, 0), (0, 1))


ENERGY_VALUES = {
    'p1-el_access':   ('el_access', PERCENT),  # доступ к э/э, % населения
    'p1-el_firms': ('el_firms',  PERCENT),  # компании с перебоями, %
    'p1-el_losses': ('el_losses', PERCENT),  # потери в сетях, % выработки
}


# Блок «Цифровая экономика»: показатель с местом в рейтинге и годом —
# устроен как плитка «Энергетики». Значение в таблице уже в процентах
# (77,4 — доля пользователей), год свой у каждой страны: у трёх стран
# данные старее 2024-го.
DIGITAL_VALUES = {
    'p2-ind_internet': ('ind_internet', PERCENT),   # пользователи Интернета, %
    'p2-ind_mob': ('ind_mob', PERCENT),          # моб. подключения, % населения
    'p2-broad_mob_conn': ('broad_mob_conn', PERCENT),   # моб. подключения 3G+, %
    'p2-social_users': ('social_users', PERCENT),    # активные пользователи соцсетей, %
}
DIGITAL_RANKS = {
    'p2-ind_internet_rank': 'ind_internet_rank',
    'p2-ind_mob_rank': 'ind_mob_rank',
    'p2-broad_mob_conn_rank': 'broad_mob_conn_rank',
    'p2-social_users_rank': 'social_users_rank',
}
DIGITAL_YEARS = {
    'p2-ind_internet_year': 'ind_internet_year',
    'p2-ind_mob_year': 'ind_mob_year',
    'p2-broad_mob_conn_year': 'broad_mob_conn_year',
    'p2-social_users_year': 'social_users_year',
}

# Новые плитки «Цифровой экономики»: скорость ШПД, цена гигабайта,
# цифровые платежи, цифровая коммерция (в данных — доли единицы) и
# строка о ЦОДах. У платежей и коммерции вместо места в рейтинге —
# значение бенчмарка из данных («36%», «7%»); подписи к ним («среднее
# по Африке ниже Сахары в 2024 г.», «среднее по миру») — статичный
# текст шаблона, как и бенчмарк скорости и её год «2026 г.» (виден
# у всех стран, даже без значения). Годы цены и коммерции — тоже
# текст шаблона: колонок под них нет; год берётся оттуда и
# показывается только при заполненном значении.
DIGITAL_SPEED_ID = 'p2-speed'
DIGITAL_PRICE_ID = 'p2-price_mob_internet'
DIGITAL_PRICE_RANK_ID = 'p2-price_mob_internet_rank'
DIGITAL_PAYM_ID = 'p2-made_rec_paym'
DIGITAL_PAYM_YEAR_ID = 'p2-made_rec_paym_year'
DIGITAL_PAYM_BENCH_ID = 'p2-benchmark_made_rec_paym_value'
DIGITAL_COMMERCE_ID = 'p2-d_pay_%'
DIGITAL_COMMERCE_BENCH_ID = 'p2-d_pay_%_value'
DATACENTERS_ID = 'p2-data_centers'
DIGITAL_STATIC_YEARS = {
    DIGITAL_PRICE_ID: 'p2-price_mob_internet_year',
    DIGITAL_COMMERCE_ID: 'p2-d_pay_%_year',
}


# Блок «Аэропорты»: интро с числом аэропортов и до трёх карточек — город,
# статус (международный / национальный) и провозная ёмкость в тыс. чел.
# Карточка без данных пустеет целиком, а её иконку снимают отрисовки
# (AIRPORT_CARDS в src/utils/constants/constants.js).
AIRPORTS_INTRO_ID = 'p2-airports_title'
AIRPORTS_TOP_ID = 'p2-airports_caption'   # заголовок «Топ-3 аэропорта» над карточками
AIRPORT_CARD_IDS = ['p2-airport_1_card', 'p2-airport_2_card', 'p2-airport_3_card']
# Сноска «*» под карточками: в шаблоне она поясняет статус «международный».
# У страны из этого словаря сноска своя, а звёздочка встаёт у статуса первой
# карточки: единственный аэропорт Лесото летает только в ЮАР.
AIRPORT_FOOTNOTE_ID = 'p2-TextBox 46'
AIRPORT_FOOTNOTES = {
    'LSO': '* Аэропорт обеспечивает перелеты только в ЮАР',
}


# Блок «Порты» — по схеме «Аэропортов»: интро с числом портов, «Топ-3 порта»
# при числе больше трёх и до трёх карточек — порт, суда в год, доли морского
# импорта и экспорта, до трёх отраслевых групп грузов. У страны без портов
# блок пустой целиком; иконки снимают отрисовки (AIRPORT_CARDS).
# Альтернатива блоку «Порты» для стран без выхода к морю: обе части
# нарисованы в шаблоне именованными группами. «ports» — родной блок,
# «ports_alt» — запаркованная за краем листа альтернатива с коридорами
# до чужих портов (колонки landlocked_*). По isSea одна группа прячется,
# другая встаёт на её место; тексты — по конвенции id = имя колонки.
PORTS_GROUP = 'ports'
PORTS_ALT_GROUP = 'ports_alt'
ISSEA_COLUMN = 'isSea'
LANDLOCKED_COLUMNS = (
    'landlocked_ports_general',
    'landlocked_ports_alternative_1',
    'landlocked_ports_alternative_2',
    'landlocked_ports_comments_ru',
)


def _group_elements(group):
    """Элементы именованной группы листа: (id, box, kind) в порядке макета."""
    with open(LAYOUT, encoding='utf-8') as f:
        layout = json.load(f)
    out = []
    for sheet in layout['sheets']:
        for el in sheet.get('elements', []):
            if el.get('group') == group:
                out.append((el['id'], el['box'], el.get('kind')))
    return out


PORTS_ELEMENTS = _group_elements(PORTS_GROUP)
PORTS_ALT_ELEMENTS = _group_elements(PORTS_ALT_GROUP)


def _is_landlocked(record):
    return str(record.get(ISSEA_COLUMN) or '').strip().lower() in (
        'no', 'n', 'нет')


def _alt_truck(value_id):
    """Иконка-грузовик своей строки: картинка группы с ближайшим
    вертикальным центром."""
    target = next((box for ident, box, _ in PORTS_ALT_ELEMENTS
                   if ident == value_id), None)
    if target is None:
        return None
    center = target[1] + target[3] / 2
    best = None
    for ident, box, kind in PORTS_ALT_ELEMENTS:
        if kind != 'image':
            continue
        distance = abs(box[1] + box[3] / 2 - center)
        if best is None or distance < best[1]:
            best = (ident, distance)
    return best[0] if best and best[1] < 15 else None


def _alt_caption_above(value_id):
    """Подпись над строкой: ближайший ports_alt_caption выше значения."""
    target = next((box for ident, box, _ in PORTS_ALT_ELEMENTS
                   if ident == value_id), None)
    if target is None:
        return None
    best = None
    for ident, box, _ in PORTS_ALT_ELEMENTS:
        if not ident.startswith('p2-ports_alt_caption'):
            continue
        gap = target[1] - (box[1] + box[3])
        if gap < -5:
            continue
        if best is None or gap < best[1]:
            best = (ident, gap)
    return best[0] if best else None


def build_ports_alt(record):
    """Выбор блока портов: родной или альтернатива для landlocked.

    Возвращает (тексты, рамки, скрытые блоки). У страны с морем прячется
    вся группа ports_alt; у страны без моря — группа ports, а альтернатива
    сдвигается на её место (по верхне-левым углам групп). Строки без
    данных снимаются вместе со своей подписью и грузовиком; единственная
    альтернатива занимает первую строку списка."""
    text = {}
    boxes = {}
    hidden = []
    if not PORTS_ALT_ELEMENTS:
        return text, boxes, hidden

    if not _is_landlocked(record):
        return text, boxes, [ident for ident, _, _ in PORTS_ALT_ELEMENTS]

    ports_left = min(box[0] for _, box, _ in PORTS_ELEMENTS)
    ports_top = min(box[1] for _, box, _ in PORTS_ELEMENTS)
    alt_left = min(box[0] for _, box, _ in PORTS_ALT_ELEMENTS)
    alt_top = min(box[1] for _, box, _ in PORTS_ALT_ELEMENTS)
    dx = ports_left - alt_left
    dy = ports_top - alt_top
    for ident, box, _ in PORTS_ALT_ELEMENTS:
        boxes[ident] = [box[0] + dx, box[1] + dy, box[2], box[3]]

    def value_of(column):
        # «0», «-» и «—» в текстовых колонках — отсутствие данных,
        # как у карточек проектов (_project_value)
        return _project_value(record, column)

    def hide_row(ident):
        hidden.append(ident)
        truck = _alt_truck(ident)
        if truck:
            hidden.append(truck)
        boxes.pop(ident, None)

    # главный коридор: без данных строка уходит вместе с подписью
    general_id = 'p2-landlocked_ports_general'
    general = value_of('landlocked_ports_general')
    if general:
        text[general_id] = _pad_paragraphs(general_id, [[general]])
    else:
        hide_row(general_id)
        caption = _alt_caption_above(general_id)
        if caption:
            hidden.append(caption)

    # альтернативные коридоры: заполненные занимают строки списка сверху;
    # пустой список снимает и подпись «Альтернативные коридоры»
    alt_ids = ['p2-landlocked_ports_alternative_1',
               'p2-landlocked_ports_alternative_2']
    alternatives = [value for value in (
        value_of('landlocked_ports_alternative_1'),
        value_of('landlocked_ports_alternative_2'),
    ) if value]
    for slot, ident in enumerate(alt_ids):
        if slot < len(alternatives):
            text[ident] = _pad_paragraphs(ident, [[alternatives[slot]]])
        else:
            hide_row(ident)
    if not alternatives:
        caption = _alt_caption_above(alt_ids[0])
        if caption:
            hidden.append(caption)

    comment_id = 'p2-landlocked_ports_comments_ru'
    text[comment_id] = _pad_paragraphs(
        comment_id, [[value_of('landlocked_ports_comments_ru')]])
    return text, boxes, hidden + [ident for ident, _, _ in PORTS_ELEMENTS]


PORTS_INTRO_ID = 'p2-ports_title'
PORTS_TOP_ID = 'p2-ports_caption'
PORT_CARD_IDS = ['p2-port_1_card', 'p2-port_2_card', 'p2-port_3_card']
PORT_BULLET_SIZE = 10.67   # кегль маркера «●» в шаблоне
PORT_TEXT_SIZE = 9.33      # кегль текста карточки в шаблоне

# Блок «Железные дороги» (лист 2). Длина сети лежит в data.xlsx тысячами
# километров, доли статусов путей и видов перевозок — долями единицы.
# Ошибка хотя бы в одном столбце блока или нулевая длина — блок пустой:
# заголовок остаётся, цифры и обе полосы снимаются (и у страны шаблона).
RAIL_KM_ID = 'p2-rail_km'
RAIL_RANK_ID = 'p2-rail_km_rank'
RAIL_USAGE_CHART_ID = 'p2-rail_usage_chart'
RAIL_STATUS_CHART_ID = 'p2-rail_status_chart'
RAIL_KM_COLUMN = 'тыс_км'            # длина действующих ж/д, тыс. км
RAIL_RANK_COLUMN = 'тыс_км_rank'
RAIL_RANK_TOTAL = 54
# виды перевозок: столбец таблицы → имя ряда, как в легенде шаблона
RAIL_USAGE = [
    ('грузовой', 'грузовые'),
    ('смешанный', 'смешанные'),
    ('пассажирский', 'пассажирские'),
]
# статусы путей в порядке рядов шаблона; имена рядов совпадают со столбцами
RAIL_STATUSES = [
    'активно', 'заброшено', 'строится', 'не используется', 'запланировано',
    'предложено', 'демонтировано', 'на реконструкции', 'приостановлено',
    'неизвестно',
]
# сегмент мельче порога остаётся без подписи — как на стеке «Автодорог»
RAIL_LABEL_MIN = 0.07
# ряда «пассажирские» в шаблоне нет — средний тон палитры листа
RAIL_PASSENGER_COLOR = '#80B5DC'
# Длина сети стоит в узкой рамке рядом с местом в мире: «25,0 тыс. км»
# переносился на вторую строку и съезжал на легенду. Кегль ужимается
# до одной строки, как у заголовка «Продовольствия».
RAIL_KM_SIZE = 16.0       # кегль шаблона
RAIL_KM_GLYPH = 0.5       # средняя ширина знака обычного Arial в кеглях
RAIL_KM_MIN = 12.0
# Примечание о планируемых международных дорогах — поле под полосой статусов
# (в шаблоне «Планируется»). У стран коридора оно заполняется, у остальных
# пустое; у страны без своих ж/д поднимается под заголовок блока на место
# длины, а подписи к полосам снимаются.
RAIL_NOTE_ID = 'p2-TextBox 3630'

# Альтернатива блоку «Железные дороги» для островных государств: обе части
# нарисованы в шаблоне именованными группами. «rails» — родной блок с двумя
# полосами, «rails_alt» — запаркованная за краем листа «Межостровная
# связанность» (колонки islands_*). По areIslands одна группа прячется,
# другая встаёт на её место; тексты — по конвенции id = имя колонки.
RAILS_GROUP = 'rails'
RAILS_ALT_GROUP = 'rails_alt'
AREISLANDS_COLUMN = 'areIslands'
ISLANDS_COLUMNS = ('islands_block_1', 'islands_block_2')
# длина сети и место в мире стоят вне группы rails (в группе метрик),
# но визуально — часть блока: у островной страны снимаются вместе с ним
RAILS_EXTRA_IDS = (RAIL_KM_ID, RAIL_RANK_ID)

RAILS_ELEMENTS = _group_elements(RAILS_GROUP)
RAILS_ALT_ELEMENTS = _group_elements(RAILS_ALT_GROUP)


def _are_islands(record):
    return str(record.get(AREISLANDS_COLUMN) or '').strip().lower() in (
        'yes', 'y', 'да')


def build_rails_alt(record):
    """Выбор блока железных дорог: родной или «Межостровная связанность».

    Возвращает (тексты, рамки, скрытые блоки). У материковой страны
    прячется вся группа rails_alt; у островной — группа rails вместе
    с длиной сети и местом в мире, а альтернатива сдвигается на её место
    (по верхне-левым углам групп). Пустая колонка оставляет строку пустой,
    а не снимает её: в заполненности это дыра, которую видно в дропдауне,
    а не «стране не применимо»."""
    text = {}
    boxes = {}
    if not RAILS_ALT_ELEMENTS:
        return text, boxes, []

    if not _are_islands(record):
        return text, boxes, [ident for ident, _, _ in RAILS_ALT_ELEMENTS]

    rails_left = min(box[0] for _, box, _ in RAILS_ELEMENTS)
    rails_top = min(box[1] for _, box, _ in RAILS_ELEMENTS)
    alt_left = min(box[0] for _, box, _ in RAILS_ALT_ELEMENTS)
    alt_top = min(box[1] for _, box, _ in RAILS_ALT_ELEMENTS)
    dx = rails_left - alt_left
    dy = rails_top - alt_top
    for ident, box, _ in RAILS_ALT_ELEMENTS:
        boxes[ident] = [box[0] + dx, box[1] + dy, box[2], box[3]]

    for column in ISLANDS_COLUMNS:
        ident = f'p2-{column}'
        value = _project_value(record, column)
        text[ident] = _pad_paragraphs(ident, [[value or '']])

    hidden = [ident for ident, _, _ in RAILS_ELEMENTS] + list(RAILS_EXTRA_IDS)
    return text, boxes, hidden


def _block_elements(group):
    """Элементы блока-группы вместе с вложенными именованными группами.

    Фигура помнит только ближайшую именованную группу, а плитки КПЭ
    «Туризма» лежат в своих группах внутри блока; вложенность групп
    extract_layout.py пишет в groupParents листа."""
    with open(LAYOUT, encoding='utf-8') as f:
        layout = json.load(f)
    out = []
    for sheet in layout['sheets']:
        parents = sheet.get('groupParents') or {}

        def inside(name):
            while name:
                if name == group:
                    return True
                name = parents.get(name)
            return False

        out += [(el['id'], el['box'], el.get('kind'))
                for el in sheet.get('elements', []) if inside(el.get('group'))]
    return out


# Свои блоки отдельных стран вместо общих: у Либерии вместо «Туризма» —
# авторский текст о туризме, у Южного Судана, Бурунди и Руанды вместо
# «Железных дорог» — текст о планах ж/д. Обе части нарисованы в шаблоне
# именованными группами: родной блок (с вложенными группами — плитками,
# метриками) и альтернатива страны, запаркованная за краем листа. У своей
# страны родной блок прячется целиком, альтернатива встаёт на его место;
# у остальных стран прячется альтернатива. Блоки совмещаются верхними
# фигурами — рубриками: левый край блока «Железные дороги» задаёт диаграмма,
# и по нему заголовок альтернативы уехал бы левее рубрик соседних блоков.
BLOCK_ALTERNATIVES = {
    'tourism': {
        'LBR': 'tourism_alt_liberia',
    },
    'rails': {
        'SSD': 'rails_alt_south_sudan',
        'BDI': 'rails_alt_burundi',
        'RWA': 'rails_alt_rwanda',
        'NER': 'rails_alt_niger',
    },
}
BLOCK_ELEMENTS = {block: _block_elements(block) for block in BLOCK_ALTERNATIVES}
BLOCK_ALT_ELEMENTS = {
    block: {code: _block_elements(group) for code, group in alternatives.items()}
    for block, alternatives in BLOCK_ALTERNATIVES.items()
}


def _block_anchor(elements):
    """Рамка верхней фигуры блока (рубрики); при равной высоте — левой."""
    return min((box for _, box, _ in elements),
               key=lambda box: (round(box[1], 1), box[0]))


def build_block_alt(block, code):
    """Выбор блока: родной или альтернатива страны.

    Возвращает (тексты, рамки, скрытые блоки). Тексты альтернативы —
    авторские из шаблона, прогонами: ссылки остаются на своих словах."""
    text, boxes = {}, {}
    alternatives = BLOCK_ALT_ELEMENTS[block]
    hidden = [ident for other, elements in alternatives.items()
              if other != code for ident, _, _ in elements]
    own, native = alternatives.get(code), BLOCK_ELEMENTS[block]
    if not own or not native:
        return text, boxes, hidden

    target, source = _block_anchor(native), _block_anchor(own)
    dx, dy = target[0] - source[0], target[1] - source[1]
    for ident, box, _ in own:
        boxes[ident] = [box[0] + dx, box[1] + dy, box[2], box[3]]
        paragraphs = template_text(ident)
        if paragraphs:
            text[ident] = paragraphs
    hidden += [ident for ident, _, _ in native]
    return text, boxes, hidden


# Блоки шаблона, снятые с листа у всех стран. Сейчас список пуст: заголовок
# «В стране нехватка врачей» автор убрал из самого шаблона.
HIDDEN_EVERYWHERE = []

# Колонка показателей блока «Образование»: значение, его год и среднее
# по Африке южнее Сахары. Значения лежат процентами (132,7 → «133 %»);
# формат — как в шаблоне: у значения процент с пробелом, у среднего без.
# Ноль в таблице — пропуск: средних по Африке в 0% не бывает. У высшего
# образования и гос. расходов год среднего по Африке отличается от года
# значения и дописывается в подпись «…в NNNN г.» (caption).
EDU_TILES = [
    {'value': 'p2-school_enrollment_primary', 'year': 'p2-school_enrollment_primary_year',
     'africa': 'p2-primary_sub_saharan_africa',
     'column': 'school_enrollment_primary',
     'year_column': 'school_enrollment_primary_year',
     'africa_column': 'primary_sub_saharan_africa'},
    {'value': 'p2-school_enrollment_secondary', 'year': 'p2-school_enrollment_secondary_year',
     'africa': 'p2-secondary_sub_saharan_africa',
     'column': 'school_enrollment_secondary',
     'year_column': 'school_enrollment_secondary_year',
     'africa_column': 'secondary_sub_saharan_africa'},
    {'value': 'p2-school_enrollment_tertiary', 'year': 'p2-school_enrollment_tertiary_year',
     'africa': 'p2-tertiary_sub_saharan_africa', 'caption': 'p2-tertiary_sub_saharan_africa_caption',
     'column': 'school_enrollment_tertiary',
     'year_column': 'school_enrollment_tertiary_year',
     'africa_column': 'tertiary_sub_saharan_africa',
     'africa_year_column': 'tertiary_sub_saharan_africa_year'},
    {'value': 'p2-gov_exp_on_edu_%_gdp', 'year': 'p2-gov_exp_on_edu_%_gdp_year',
     'africa': 'p2-gov_sub_saharan_africa', 'caption': 'p2-gov_sub_saharan_africa_caption',
     'column': 'gov_exp_on_edu_%_gdp',
     'suffix': ' % ВВП',
     'year_column': 'gov_exp_on_edu_%_gdp_year',
     'africa_column': 'gov_sub_saharan_africa',
     'africa_year_column': 'gov_sub_saharan_africa_year'},
]
EDU_AFRICA_CAPTION = 'среднее по Африке ниже Сахары'
# Защитный предел для расходов; к валовому охвату образованием
# не применяется — исходные значения могут превышать 150%.
EDU_PERCENT_CEILING = 150
# ...а мельче 0,05% — по сути ноль (у Сомали в гос.расходах лежит 8e-06)
EDU_PERCENT_FLOOR = 0.05

# Плитки блока «Здравоохранение»: значение, год и — у четырёх — место
# в рейтинге «N/54». Точность значений как в шаблоне: госрасходы, СКР
# и койки с одним знаком («3,4%», «3,9», «3,6»), остальные целыми.
# Средние по Африке у смертности и коек — статичный текст шаблона:
# колонок под них в data.xlsx нет, а сами числа у всех стран одни.
HEALTH_TILES = [
    {'value': 'p2-h_spend_sh_gdp', 'rank': 'p2-h_spend_sh_gdp_rank',
     'year': 'p2-h_spend_year', 'column': 'h_spend_sh_gdp',
     'rank_column': 'h_spend_sh_gdp_rank', 'year_column': 'h_spend_year',
     'digits': 1, 'suffix': '%'},
    {'value': 'p2-fert_rate', 'rank': 'p2-fert_rate_rank',
     'year': 'p2-fert_rate_year', 'column': 'fert_rate',
     'rank_column': 'fert_rate_rank', 'year_column': 'fert_rate_year',
     'digits': 1, 'suffix': ''},
    {'value': 'p2-inf_mort', 'year': 'p2-inf_mort_year',
     'column': 'inf_mort', 'year_column': 'inf_mort_year',
     'digits': 0, 'suffix': ''},
    {'value': 'p2-basic_sanit', 'rank': 'p2-basic_sanit_rank',
     'year': 'p2-basic_sanit_year', 'column': 'basic_sanit',
     'rank_column': 'basic_sanit_rank', 'year_column': 'basic_sanit_year',
     'digits': 0, 'suffix': '%'},
    {'value': 'p2-out_pocket_exp', 'rank': 'p2-out_pocket_exp_rank',
     'year': 'p2-out_pocket_exp_year', 'column': 'out_pocket_exp',
     'rank_column': 'out_pocket_exp_rank', 'year_column': 'out_pocket_exp_year',
     'digits': 0, 'suffix': '%'},
    {'value': 'p2-beds_per_10000', 'year': 'p2-beds_per_10000_year',
     'column': 'beds_per_10000', 'year_column': 'beds_per_10000_year',
     'digits': 1, 'suffix': ''},
]
# Блок «Сельское хозяйство»: тождество баланса по каждой из топ-4 культур
# и «Остальным». Диаграмма шаблона — линейчатая с накоплением: 10 категорий
# парами «Ресурсы/Использование» (двухуровневые подписи; внешний уровень
# прикрыт текстбоксами названий культур) и 6 рядов. Категории и имена
# рядов статичны, страна подставляет только значения — млн т с одним
# знаком. Ряд «Изменение запасов» ложится на сторону своего знака:
# изъятие — в ресурсы, пополнение — в использование. «Потребление и др.» —
# остаток тождества, считается от округлённых слагаемых, чтобы пары полос
# оставались равной длины и после округления.
AGRO_CHART_ID = 'p1-agro_chart'
AGRO_NAME_IDS = ['p1-top_1_production_name', 'p1-top_2_production_name',
                 'p1-top_3_production_name', 'p1-top_4_production_name']
AGRO_OTHERS_ID = 'p1-agro_others'
AGRO_OTHERS_NAME = 'Остальные'
# подпись «Топ-4 культуры, NNNN г., млн тонн»: текст из шаблона,
# год — из колонки agro_year (build_year_caption)
AGRO_CAPTION_ID = 'p1-agro_info'
AGRO_YEAR_COLUMN = 'agro_year'
# У маленьких стран объёмы — десятки тысяч тонн: в млн т с одним знаком
# все значения округлялись в ноль и диаграмма пустела. Им блок считается
# в тыс. т — значения ×1000, в подписи «млн тонн» → «тыс. тонн».
AGRO_THOUSANDS = {'STP', 'SYC', 'COM', 'CPV'}
AGRO_UNIT = 'млн тонн'
AGRO_UNIT_THOUSANDS = 'тыс. тонн'
AGRO_UNIT_MISSING = set()
AGRO_PAIRS = 5
# подпись на сегменте мельче 7% самой длинной полосы не помещается
# и наезжает на соседнюю — снимается
AGRO_LABEL_MIN = 0.07
# шкала оси — как у ресурсов: шаг из ряда 1/2/5×10ⁿ, чтобы делений было
# не больше семи, и потолок по правилу PowerPoint с запасом в 5%;
# шаблонный фикс оси (25 под цифры Мадагаскара) при этом не участвует
AGRO_TICKS = 7
AGRO_STEPS = (1, 2, 5)
# культуры в данных названы по номенклатуре FAO по-английски
AGRO_CROP_NAMES = {
    'Maize (corn)': 'Кукуруза',
    'Cassava, fresh': 'Маниока',
    'Sugar cane': 'Сахарный тростник',
    'Oil palm fruit': 'Масличная пальма',
    'Bananas': 'Бананы',
    'Rice': 'Рис',
    'Potatoes': 'Картофель',
    'Tomatoes': 'Томаты',
    'Plantains and cooking bananas': 'Плантаны',
    'Other vegetables, fresh n.e.c.': 'Прочие овощи',
    'Sorghum': 'Сорго',
    'Watermelons': 'Арбузы',
    'Wheat': 'Пшеница',
    'Onions and shallots, dry (excluding dehydrated)': 'Лук',
    'Sweet potatoes': 'Батат',
    'Edible roots and tubers with high starch or inulin content, '
    'n.e.c., fresh': 'Крахмалистые корнеплоды',
    'Yams': 'Ямс',
    'Groundnuts, excluding shelled': 'Арахис',
    'Other fruits, n.e.c.': 'Прочие фрукты',
    'Coconuts, in shell': 'Кокосы',
    'Millet': 'Просо',
    'Other pulses n.e.c.': 'Прочие бобовые',
    'Sugar beet': 'Сахарная свёкла',
    'Soya beans': 'Соя',
    'Cocoa beans': 'Какао-бобы',
    'Coffee, green': 'Кофе',
    'Beans, dry': 'Фасоль',
    'Lemons and limes': 'Лимоны и лаймы',
    'Pineapples': 'Ананасы',
    'Cereals n.e.c.': 'Прочие зерновые',
    'Cashew nuts, in shell': 'Кешью',
    'Tea leaves': 'Чайный лист',
    'Dates': 'Финики',
    'Pumpkins, squash and gourds': 'Тыквы и кабачки',
    'Grapes': 'Виноград',
    'Cow peas, dry': 'Вигна',
    'Taro': 'Таро',
    'Olives': 'Оливки',
    'Chillies and peppers, green (Capsicum spp. and Pimenta spp.)': 'Перец',
    'Cabbages': 'Капуста',
}
AGRO_UNKNOWN_CROPS = set()
RAIL_CAPTION_IDS = ['p2-TextBox 3598', 'p2-TextBox 3626']
RAIL_CORRIDORS = [
    (('KEN', 'UGA', 'COD', 'RWA', 'BDI', 'SSD', 'ETH'),
     'Рамка East African Railways Master Plan предусматривает развитие '
     'интегрированной ж/д сети Восточной Африки. 5,2 тыс. км линий свяжут '
     'Кению, Уганду, ДР Конго, Руанду, Бурунди, Южный Судан и Эфиопию.'),
    (('TZA', 'RWA', 'BDI'),
     'Планируется международная железная дорога Танзания – Руанда – Бурунди '
     '(612 км), проект на стадии обсуждения'),
]


# Подраздел «Автодороги»: стек «с твёрдым покрытием / без» по типам дорог.
# Колонки data.xlsx названы по-русски, доли пары в сумме дают единицу.
# Категории идут снизу вверх, как в шаблоне. Тип дороги без данных
# (у островных стран нет магистралей) не упоминается вовсе: его строка
# выпадает из стека, оставшиеся растягиваются на область построения,
# а колонка «длина, км» с выносками встаёт напротив своих строк — их
# ставят по одной формуле все три отрисовки (ROADS_KM_IDS/ROADS_TICK_IDS
# в src/utils/constants/constants.js).
ROADS_CHART_ID = 'p2-roads_chart'
ROADS_TYPES = ['Прочие дороги', 'Региональные дороги',
               'Национальные дороги', 'Магистрали']
ROADS_UNPAVED_SUFFIX = '_без твердого покрытия'
# Подпись сегмента остаётся, только когда доля больше порога: у Мадагаскара
# «2%» на «Прочих дорогах» в шаблоне снята той же точечной правкой.
ROADS_LABEL_MIN = 0.07
# Колонка «длина, км»: боксы шаблона сверху вниз, значения ложатся в первые
# N из них — по строкам стека, от верхней к нижней.
ROADS_KM_SUFFIX = '_км'
ROADS_KM_IDS = ['p2-roads_km_1', 'p2-roads_km_2',
                'p2-roads_km_3', 'p2-roads_km_4']


# Показатель шапки: колонка data.xlsx, множитель до единиц шаблона,
# правило точности, суффикс. Множитель нужен там, где единицы расходятся:
# ВВП на душу лежит в долларах, а подписан «тыс. долл./чел.».
HEADER_VALUES = {
    # id блока               колонка         ×        точность     суффикс
    'p1-gdp_ppp': ('gdp_ppp',    1.0,   BY_SIZE,     ''),   # ВВП по ППС, млрд долл.
    'p1-gdp_n': ('gdp_n',      1.0,   BY_SIZE,     ''),   # номинальный ВВП, млрд долл.
    'p1-pop': ('pop',        1.0,   BY_SIZE,     ''),   # население, млн чел.
    'p1-sur': ('sur',        1.0,   BY_SIZE,     ''),   # территория, тыс. км²
    'p1-gdp_pc_ppp': ('gdp_pc_ppp', 0.001, ONE_DECIMAL, ''),   # ВВП на душу, тыс. долл./чел.
    'p1-fert': ('fert',       1.0,   ONE_DECIMAL, ''),   # СКР, детей на женщину
    'p1-res':   ('res',        1.0,   ONE_DECIMAL, ''),   # резервы, мес. импорта
    'p1-tr_b':   ('tr_b',       1.0,   PERCENT,     '%'),  # сальдо, % ВВП
}


# ID прежней и новой шапки и динамических тезисов очищаются перед
# перегенерацией. После перестановки
# объектов PowerPoint старый ID может уже принадлежать другому элементу, поэтому
# оставлять исторические ключи в country JSON небезопасно.
HEADER_GENERATED_IDS = {
    'p1-debt_legend_rect', 'p1-top_com_7_rank', 'p1-TextBox 53',
    'p1-top_com_3_rank', 'p1-TextBox 25', 'p1-TextBox 54',
    'p1-TextBox 27', 'p1-res', 'p1-TextBox 37',
    'p1-TextBox 41', 'p1-el_access', 'p1-TextBox 51',
    'p1-TextBox 3593', 'p1-TextBox 3594', 'p1-el_firms_year',
    'p1-el_firms', 'p1-TextBox 3597', 'p1-TextBox 3605',
    'p1-TextBox 3606', 'p1-import_subtitle', 'p1-import_info',
    'p1-export_title',
    GROWTH_BULLETS_ID,
    DEBT_CAPTION_ID,
    RANK_LEGEND_ID,
    'p1-Прямоугольник 39#3',  # прежний ошибочный ID пояснения рейтинга
    *RESOURCE_RANK_IDS,
    *HEADER_VALUES.keys(),
    *HEADER_RANKS.keys(),
    *HEADER_YEARS.keys(),
    *HEADER_TEXTS.keys(),
}


def resource_scale(top):
    """Наименьший шаг и форматы оси и подписей для максимальной доли."""
    percent = top * 100
    decimals = 0 if percent >= 1 else 1
    while decimals < RESOURCE_MAX_DECIMALS and percent < 0.5 * 10 ** -decimals:
        decimals += 1
    minimum = 10 ** -decimals / 100
    axis_format = '0%' if decimals == 0 else '0.' + '0' * decimals + '%'
    # подписи полос в шаблоне с десятыми — точнее их делаем только там,
    # где иначе на каждой полосе стояло бы «0,0%»
    label_format = axis_format if decimals > 1 else None
    return minimum, axis_format, label_format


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
            # выше 100% доля мировой добычи не поднимается: запас под колонку
            # мест у ЮАР иначе увёл бы шкалу на 120%
            'valCeiling': 1,
            # между самой длинной полосой и концом оси остаётся не меньше
            # половины деления — там стоит колонка мест в мире
            'valHeadroom': RESOURCE_AXIS_GAP,
            # длина самой длинной метки места («73-е» — 4 знака): по ней
            # шкала оставляет место под колонку, стоящую над осью
            'rankChars': max((len(метка) for метка in места if метка), default=0),
        }
        # Шаг оси считается от максимальной доли с запасом: иначе самая
        # длинная полоса упирается в колонку мест в мире.
        top = max((доля for доля in доли if доля is not None), default=0)
        minimum, axis_format, label_format = resource_scale(top)
        # деления оси читаются как «0% … 7%», а подпись полосы остаётся
        # шаблонной («4,9%») — кроме сотых долей, где обе точнее
        chart['valNumFmt'] = axis_format
        if label_format:
            chart['labelNumFmt'] = label_format
        step = axis_step(
            top * RESOURCE_HEADROOM, RESOURCE_TICKS,
            factors=RESOURCE_STEPS, minimum=minimum,
        )
        if step:
            chart['valUnit'] = step

    text = {}
    for ident, метка in zip(RESOURCE_RANK_IDS, места):
        text[ident] = [[метка]]
    # ресурсов меньше десяти — лишние надписи очищаются
    for ident in RESOURCE_RANK_IDS[len(места):]:
        text[ident] = [['']]

    return chart, text


def color_luminance(color):
    """Относительная яркость цвета (sRGB), 0 — чёрный, 1 — белый."""
    value = str(color or '').lstrip('#')
    if len(value) < 6:
        return 0.0
    channels = []
    for offset in (0, 2, 4):
        part = int(value[offset:offset + 2], 16) / 255
        channels.append(
            part / 12.92 if part <= 0.03928 else ((part + 0.055) / 1.055) ** 2.4
        )
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]


def _rgb(color):
    value = str(color).lstrip('#')
    return tuple(int(value[offset:offset + 2], 16) for offset in (0, 2, 4))


def _mix(first, second, weight):
    """Промежуточный оттенок между двумя цветами шкалы."""
    left, right = _rgb(first), _rgb(second)
    return '#%02X%02X%02X' % tuple(
        round(a + (b - a) * weight) for a, b in zip(left, right)
    )


def generation_scale(palette):
    """Шкала оттенков листа от тёмного к светлому."""
    blues = sorted(
        (color for color in palette
         if color and _rgb(color)[2] - _rgb(color)[0] >= RAMP_MIN_BLUE),
        key=color_luminance,
    )
    scale = []
    for color in blues:
        if not scale or color_luminance(color) - color_luminance(scale[-1]) >= RAMP_MIN_STEP:
            scale.append(color)
    return scale


def generation_ramp(palette, count):
    """Оттенки для полосы генерации — от тёмного к светлому.

    В шаблоне ряды раскрашены по источникам, и у страны с другим их набором
    полоса выходила пёстрой. Берём ту же палитру листа, выстраиваем её по
    яркости и раздаём ненулевым источникам с равным шагом: первый сегмент
    самый тёмный, последний самый светлый — как на листе Мадагаскара,
    с которого снят шаблон (у него пять источников и пять ступеней шкалы).
    Источников бывает больше, чем ступеней, — тогда между соседними
    ступенями берутся промежуточные оттенки, иначе сегменты сливались бы.
    """
    scale = generation_scale(palette)
    if not scale or count <= 0:
        return []
    if count == 1:
        return [scale[0]]

    step = (len(scale) - 1) / (count - 1)
    ramp = []
    for index in range(count):
        position = index * step
        low = min(int(position), len(scale) - 1)
        high = min(low + 1, len(scale) - 1)
        weight = position - low
        ramp.append(scale[low] if weight < 1e-6 else _mix(scale[low], scale[high], weight))
    return ramp


def build_generation_title(record):
    """Заголовок блока: два главных источника генерации из данных.

    Берутся два источника с наибольшими долями (при равенстве — в порядке
    GENERATION_SOURCES, как в стеке генерации). У страны с единственным
    источником глагол в единственном числе.
    """
    shares = []
    for column in GENERATION_SOURCES:
        raw = record.get(column)
        if is_missing(raw):
            continue
        try:
            value = float(raw)
        except (TypeError, ValueError):
            continue
        if value > 0:
            shares.append((column, value))
    if not shares:
        return {}

    top = sorted(shares, key=lambda item: -item[1])[:2]
    names = [GENERATION_TITLE_NAMES.get(name, name.lower()) for name, _ in top]
    if len(names) == 1:
        title = f'Основной источник энергии - {names[0]}'
    else:
        title = f'Основные источники энергии - {" и ".join(names)}'
    return {GENERATION_TITLE_ID: [[title]]}


def build_generation(record, country_name, colors):
    """Структура генерации электроэнергии: доли источников в сумме 100%.

    Значения в таблице уже лежат долями (0.37 → «37%» форматом 0%).
    Нулевые и пустые источники не попадают ни в график, ни в легенду.
    Доли нормируются: в таблице они сходятся с точностью до 1e-5, и лишняя
    стотысячная выносила шкалу за шаблонные 100% — на целые деления оси
    в PowerPoint это давало 120%.
    """
    shares = []
    for index, column in enumerate(GENERATION_SOURCES):
        raw = record.get(column)
        if is_missing(raw):
            continue
        try:
            value = float(raw)
        except (TypeError, ValueError):
            continue
        if value <= 0:
            continue
        shares.append((column, value))

    total = sum(value for _, value in shares)
    if not shares or not total:
        return None

    ramp = generation_ramp(colors, len(shares))
    series = [
        {
            'name': column,
            'values': [round(value / total, 6)],
            'color': ramp[index] if index < len(ramp) else None,
        }
        for index, (column, value) in enumerate(shares)
    ]
    # единственная категория не показывается (ось категорий скрыта)
    return {'categories': [country_name], 'series': series}


def build_investors_title(record, untranslated):
    """Заголовок блока: два крупнейших инвестора страны."""
    names = []
    for number in range(1, INVESTORS_TITLE_COUNT + 1):
        raw = record.get(f'inv_{number}')
        share = record.get(f'sh_inv_{number}')
        if is_missing(raw) or is_missing(share):
            continue
        name = str(raw).strip()
        translated = INVESTOR_NAMES.get(name)
        if translated is None:
            untranslated.add(name)
            translated = name
        names.append(translated)

    if not names:
        return None
    return {
        INVESTORS_TITLE_ID: [[INVESTORS_TITLE.format(countries=' и '.join(names))]]
    }


def build_investors(record, untranslated):
    """Бублик «Основные инвесторы»: пять стран и «Другие страны».

    Доли в таблице лежат процентами (36.021), в шаблоне — долями с форматом
    0%. Сумма нормируется на 100%: хвост «Другие страны» в таблице посчитан
    как остаток и несёт погрешность округления.
    """
    slices = []
    for number in range(1, INVESTORS_COUNT + 1):
        name_raw = record.get(f'inv_{number}')
        share_raw = record.get(f'sh_inv_{number}')
        if is_missing(name_raw) or is_missing(share_raw):
            continue
        try:
            share = float(share_raw)
        except (TypeError, ValueError):
            continue
        if share <= 0:
            continue
        name = str(name_raw).strip()
        translated = INVESTOR_NAMES.get(name)
        if translated is None:
            untranslated.add(name)
            translated = name
        slices.append((translated, share))

    others_raw = record.get('sh_others')
    try:
        others = 0.0 if is_missing(others_raw) else float(others_raw)
    except (TypeError, ValueError):
        others = 0.0
    if others > 0:
        slices.append((INVESTORS_OTHERS, others))

    total = sum(share for _, share in slices)
    if not slices or not total:
        return None

    return {
        'categories': [name for name, _ in slices],
        'series': [{
            'values': [round(share / total, 6) for _, share in slices],
        }],
    }


def build_tourism(record):
    """Бублик «Главные туристы»: пять стран прибытия и «Прочие».

    Доли в таблице лежат долями (0.18 → «18%» форматом 0%) и сходятся
    к единице с погрешностью округления, поэтому нормируются. Порядок
    табличный: цвета точек закреплены в шаблоне за позициями.
    """
    slices = []
    for number in list(range(1, TOURISM_COUNT + 1)) + ['rest']:
        name_raw = record.get(TOURISM_NAME.format(number=number))
        share_raw = record.get(TOURISM_SHARE.format(number=number))
        if is_missing(name_raw) or is_missing(share_raw):
            continue
        try:
            share = float(share_raw)
        except (TypeError, ValueError):
            continue
        if share <= 0:
            continue
        slices.append((str(name_raw).strip(), share))

    total = sum(share for _, share in slices)
    if not slices or not total:
        return None

    return {
        'categories': [name for name, _ in slices],
        'series': [{
            'values': [round(share / total, 6) for _, share in slices],
        }],
    }


def axis_step(top, ticks, factors=(1, 2, 2.5, 5), minimum=None):
    """Шаг оси, при котором делений не больше заданного числа.

    Шаг берётся из привычного ряда 1/2/2,5/5×10ⁿ — как его выбирает
    PowerPoint, иначе подписи оси встают с некруглым интервалом. Ряд можно
    сузить (у долей мировой добычи это 1/2/5) и задать нижнюю границу шага:
    у процентной шкалы мельче процентного пункта деления не нужны.
    """
    if top <= 0 or ticks <= 0:
        return None
    rough = top / ticks
    if minimum:
        rough = max(rough, minimum)
    power = 10 ** math.floor(math.log10(rough)) if rough > 0 else 1
    for factor in (*factors, 10):
        step = factor * power
        if step >= rough:
            return step
    return 10 * power


def build_population(record):
    """Возрастная структура населения по годам и медианный возраст."""
    def row(column, scale=1):
        values = []
        for year in POPULATION_YEARS:
            raw = record.get(column.format(year=year))
            if is_missing(raw):
                values.append(None)
                continue
            try:
                values.append(round(float(raw) * scale, 2))
            except (TypeError, ValueError):
                values.append(None)
        return values

    series = []
    for name, column in POPULATION_GROUPS:
        values = row(column, POPULATION_SCALE)
        if all(value is None for value in values):
            return None
        series.append({'name': name, 'values': values})

    median_name, median_column = POPULATION_MEDIAN
    series.append({'name': median_name, 'values': row(median_column)})
    return {'categories': list(POPULATION_YEARS), 'series': series}


def build_ru_trade(record, columns):
    """Товарная структура торговли с Россией: подписи, суммы и единица."""
    items = []
    for number in range(1, RU_TRADE_COUNT + 1):
        name_raw = record.get(columns['name'].format(number=number))
        value_raw = record.get(columns['value'].format(number=number))
        if is_missing(name_raw) or is_missing(value_raw):
            continue
        try:
            value = float(value_raw)
        except (TypeError, ValueError):
            continue
        if value <= 0:
            continue
        items.append((str(name_raw).strip(), round(value, 2)))

    if not items:
        return None, None

    # снизу вверх по возрастанию: крупнейшая позиция оказывается сверху
    items.sort(key=lambda item: item[1])
    top = max(value for _, value in items)
    thousands = top < 1
    scale = 1000 if thousands else 1
    chart = {
        'categories': [name for name, _ in items],
        # ось — только целыми: десятые доли на делениях зашумляют график,
        # а сами подписи полос берут дробный формат из шаблона
        'valNumFmt': '#,##0',
        'valUnit': axis_step(top * scale, RU_TRADE_TICKS),
        'series': [{
            'name': RU_TRADE_YEAR,
            'values': [round(value * scale, 2) for _, value in items],
        }],
    }
    return chart, ('тыс.' if thousands else 'млн')


def build_food(record, country_name):
    """Калорийность рациона: столбец Африки и стек продуктов страны."""
    products = []
    for number in range(1, FOOD_COUNT + 1):
        name_raw = record.get(FOOD_NAME.format(number=number))
        value_raw = record.get(FOOD_VALUE[number - 1])
        if is_missing(name_raw) or is_missing(value_raw):
            continue
        try:
            value = float(value_raw)
        except (TypeError, ValueError):
            continue
        if value <= 0:
            continue
        products.append((str(name_raw).strip(), round(value, 2)))

    africa_raw = record.get(FOOD_AFRICA_COLUMN)
    try:
        africa = None if is_missing(africa_raw) else float(africa_raw)
    except (TypeError, ValueError):
        africa = None
    if not products or africa is None:
        return None

    # снизу вверх: последний продукт списка лежит в основании столбца.
    # Цвет ряда берём тот, которым шаблон красит его блок в столбце страны:
    # у двух рядов заливка точки перекрыта, и легенда показывала чужой цвет.
    # Продуктовые цвета — все, кроме последнего ряда шаблона (ряда Африки).
    # При неполном списке продукты прижимаются к ВЕРХНИМ цветам стека:
    # главный продукт остаётся тёмным, как в шаблоне, — иначе у страны
    # с пятью продуктами гамма съезжала на позицию, и Южный Судан красил
    # и главный продукт, и столбец Африки ярко-синим.
    colors = chart_point_colors(FOOD_CHART_ID, 1)
    product_colors = colors[:-1]
    shift = max(len(product_colors) - len(products), 0)
    series = [
        {
            'name': name,
            'values': [None, value],
            **({'color': product_colors[index + shift]}
               if index + shift < len(product_colors)
               and product_colors[index + shift] else {}),
        }
        for index, (name, value) in enumerate(reversed(products))
    ]
    # столбец Африки — всегда цвет последнего ряда шаблона (ряда Африки):
    # цвет по позиции зависел бы от числа продуктов страны
    africa_color = chart_point_colors(FOOD_CHART_ID, 0)
    series.append({
        'name': '',
        'values': [round(africa, 2)],
        **({'color': africa_color[-1]}
           if africa_color and africa_color[-1] else {}),
    })
    return {
        'categories': [FOOD_AFRICA_CATEGORY, country_name],
        'series': series,
    }


def build_water(record, country_name):
    """Доступ к воде: страна рядом с Африкой южнее Сахары, мир — последним."""
    def share(column):
        raw = record.get(column)
        if is_missing(raw):
            return None
        try:
            return round(float(raw) / 100, 6)
        except (TypeError, ValueError):
            return None

    country = share(WATER_COUNTRY_COLUMN)
    africa = share(WATER_AFRICA[0])
    world = share(WATER_WORLD[0])
    if country is None or africa is None or world is None:
        return None

    # столбцы идут по возрастанию: страна встаёт слева от Африки южнее
    # Сахары, если доступ ниже, между Африкой и миром — если выше Африки,
    # и справа от мира, если выше мирового уровня
    columns = sorted(
        [(country_name, country), (WATER_AFRICA[1], africa), (WATER_WORLD[1], world)],
        key=lambda item: item[1],
    )

    country_index = next(
        index for index, (name, _) in enumerate(columns) if name == country_name
    )
    points = {
        str(index): WATER_COLOR if index == country_index else WATER_COLOR_MUTED
        for index in range(len(columns))
    }
    return {
        'categories': [name for name, _ in columns],
        'series': [{'values': [value for _, value in columns], 'points': points}],
    }


def build_water_title(record):
    """Заголовок блока воды: уровень доступа относительно Африки и мира."""
    def share(column):
        raw = record.get(column)
        if is_missing(raw):
            return None
        try:
            return float(raw)
        except (TypeError, ValueError):
            return None

    country = share(WATER_COUNTRY_COLUMN)
    africa = share(WATER_AFRICA[0])
    world = share(WATER_WORLD[0])
    if country is None or africa is None or world is None:
        return None

    if country < africa:
        level = WATER_LEVELS[0]
    elif country < world:
        level = WATER_LEVELS[1]
    else:
        level = WATER_LEVELS[2]
    return {WATER_TITLE_ID: [[WATER_TITLE.format(level=level)]]}


def build_water_caption(record):
    """Подпись над графиком воды: год берётся из данных."""
    raw = record.get(WATER_YEAR_COLUMN)
    if is_missing(raw):
        return None
    year = str(raw).strip().split('.')[-1]
    return {WATER_CAPTION_ID: [[WATER_CAPTION.format(year=year)]]}


def build_food_title(record):
    """Заголовок блока: первые два продукта рациона."""
    names = []
    for number in range(1, FOOD_TITLE_COUNT + 1):
        raw = record.get(FOOD_NAME.format(number=number))
        if is_missing(raw):
            continue
        name = str(raw).strip()
        # в заголовке продукты идут со строчной: «…пищи - рис и маниок»
        names.append(name[:1].lower() + name[1:])
    if not names:
        return None

    title = FOOD_TITLE.format(names=' и '.join(names))
    # Кегль ужимается до одной строки: между плашкой рубрики и областью
    # построения 55 px, и двухстрочный заголовок шаблонным кеглем вместе
    # с двухстрочной подписью туда не помещается — наезды неизбежны.
    box = element_box(FOOD_TITLE_ID)
    if box:
        size = fit_font_size(
            title, box, FOOD_TITLE_SIZE, FOOD_TITLE_GLYPH, FOOD_TITLE_MIN
        )
        return {FOOD_TITLE_ID: [style_runs([title], size)]}
    return {FOOD_TITLE_ID: [[title]]}


def build_food_totals(record):
    """Подписи над столбцами: калорийность Африки и страны."""
    text = {}
    for column, ident in (
            (FOOD_AFRICA_COLUMN, FOOD_AFRICA_TOTAL_ID),
            (FOOD_COUNTRY_COLUMN, FOOD_COUNTRY_TOTAL_ID),
    ):
        raw = record.get(column)
        if is_missing(raw):
            continue
        try:
            value = float(raw)
        except (TypeError, ValueError):
            continue
        amount = decimal.Decimal(value).quantize(
            decimal.Decimal('1'), rounding=decimal.ROUND_HALF_UP
        )
        text[ident] = [[f'{amount}{FOOD_TOTAL_UNIT}']]
    return text


def build_year_caption(ident, record, column):
    """Подпись с годом: текст из шаблона, год — из колонки страны
    (у части стран данные не шаблонного года, и он вводил бы
    в заблуждение). При пропуске года хвост «, NNNN г.» снимается:
    чужой год хуже отсутствия. Так собираются «Источники пищевой
    энергии, … NNNN г.» (food_year) и «Топ-4 культуры, NNNN г.,
    млн тонн» (agro_year)."""
    caption = template_text(ident)
    if not caption:
        return {}
    year = _edu_year(record.get(column))
    return {ident: [
        [re.sub(r'\b\d{4}\b', str(year), run) if year
         else re.sub(r',?\s*\b\d{4}\s*г\.?', '', run)
         for run in paragraph]
        for paragraph in caption
    ]}


def build_food_caption(record):
    return build_year_caption(FOOD_CAPTION_ID, record, FOOD_YEAR_COLUMN)


def format_tourism_share(value):
    """Доля из таблицы → «2,1%». Целое значение остаётся без десятых."""
    amount = decimal.Decimal(value * 100).quantize(
        decimal.Decimal('0.1'), rounding=decimal.ROUND_HALF_UP
    )
    text = f'{amount}'.rstrip('0').rstrip('.') or '0'
    return f'{text}%'.replace('.', ',')


def build_tourism_kpi(record):
    """Плитки «Прямой вклад туризма»: значение страны рядом со средним.

    Среднее по Африке и год — авторские значения шаблона, они одинаковы
    у всех стран, но в макете помечены как страна-специфичные, поэтому
    подставляются явно, иначе блок пустеет.
    """
    text = {}
    for column, ids in TOURISM_KPI.items():
        raw = record.get(column)
        try:
            value = None if is_missing(raw) else float(raw)
        except (TypeError, ValueError):
            value = None
        text[ids['value']] = [[
            TOURISM_KPI_MISSING if value is None else format_tourism_share(value)
        ]]
        for key in ('average', 'year', 'title', 'caption'):
            if key not in ids:
                continue
            template = template_text(ids[key])
            if template:
                text[ids[key]] = template
    return text


def build_tourism_title(record):
    """Заголовок блока: два главных направления в родительном падеже."""
    names = []
    for number in (1, 2):
        raw = record.get(TOURISM_NAME.format(number=number))
        if is_missing(raw):
            continue
        name = str(raw).strip()
        genitive = TOURISM_GENITIVE.get(name)
        if genitive is None:
            TOURISM_UNKNOWN_NAMES.add(name)
            genitive = name
        names.append(genitive)

    if not names:
        return None
    return {TOURISM_TITLE_ID: [[TOURISM_TITLE.format(countries=' и '.join(names))]]}


def build_tourism_total(record):
    """Плашка в середине бублика: всего прибытий за год.

    В таблице значение в млн, а на листе у Мадагаскара стоит «522 тыс. чел.»:
    до миллиона считаем тысячами, дальше — миллионами с одним знаком.
    """
    raw = record.get(TOURISM_TOTAL_COLUMN)
    if is_missing(raw):
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    if value <= 0:
        return None

    if value < 1:
        amount = decimal.Decimal(value * 1000).quantize(
            decimal.Decimal('1'), rounding=decimal.ROUND_HALF_UP
        )
        number, unit = f'{amount}', 'тыс. чел.'
    else:
        amount = decimal.Decimal(value).quantize(
            decimal.Decimal('0.1'), rounding=decimal.ROUND_HALF_UP
        )
        number, unit = f'{amount}'.replace('.', ','), 'млн чел.'
    return {TOURISM_TOTAL_ID: [['Всего'], [number], [unit]]}


def build_tourism_note(code, has_tourism):
    """Примечание под бубликом: общее или альтернатива своей страны.

    Возвращает (тексты, рамки, скрытые блоки). Без разбивки по странам
    прибытия примечания нет ни в каком виде. Оба примечания берут авторский
    текст из шаблона; альтернатива встаёт на место общего (по верхне-левому
    углу). Чужие альтернативы снимаются всегда: они запаркованы за краем
    листа, и выгрузка унесла бы их за край слайда."""
    own = TOURISM_NOTE_ALTERNATIVES.get(code) if has_tourism else None
    own_box = element_box(own) if own else None
    note_box = element_box(TOURISM_NOTE_ID)
    if own_box is None or note_box is None:
        # альтернативы нет в шаблоне — у страны общее примечание
        own = None
    hidden = [ident for ident in TOURISM_NOTE_ALTERNATIVES.values()
              if ident != own]
    if not has_tourism:
        return {}, {}, hidden
    if own is None:
        note = template_text(TOURISM_NOTE_ID)
        return ({TOURISM_NOTE_ID: note} if note else {}), {}, hidden
    return (
        {own: template_text(own)},
        {own: [note_box[0], note_box[1], own_box[2], own_box[3]]},
        hidden + [TOURISM_NOTE_ID],
    )


def _sheet1_variants():
    """Свои листы 1 стран: код → объекты слайда по id, и id общего листа 1."""
    with open(LAYOUT, encoding='utf-8') as f:
        layout = json.load(f)
    variants = {
        code: {el['id']: el for el in sheet['elements']}
        for code, sheet in (layout.get('sheet1Variants') or {}).items()
    }
    return variants, {el['id'] for el in layout['sheets'][0]['elements']}


SHEET1_VARIANTS, SHEET1_IDS = _sheet1_variants()


# Блок «Денежные переводы» живёт только на своём листе 1 страны: круговая
# по странам-источникам (rem_coun_N — страна, rem_value_N — доля в %),
# заголовок из rem_value (% ВВП) и rem_year, подпись над диаграммой —
# авторская из шаблона (год разбивки в данных не хранится).
REM_CHART_ID = 'p1-rem_chart'
REM_TITLE_ID = 'p1-rem_title'
REM_INFO_ID = 'p1-rem_info'
REM_OTHERS = 'Прочие'
# Хвост заголовка: у страны с наибольшими переводами в Африке — как у автора.
# Формулировок для уровней rem_level пока нет: хвост не пишется, а импорт
# перечисляет такие уровни в отчёте.
REM_TOP_PHRASE = 'больше всего в Африке'
REM_LEVEL_PHRASES = {}
REM_UNKNOWN_LEVELS = set()


def build_rem_chart(record):
    """Круговая «Денежные переводы по странам-источникам».

    Пары в табличном порядке: цвета точек закреплены в шаблоне за позициями,
    как у туризма. «Прочие» берутся из таблицы, а без них добираются до 100%.
    Доли нормируются к единице (формат подписей в шаблоне — 0%)."""
    slices = []
    number = 1
    while f'rem_coun_{number}' in record:
        name = record.get(f'rem_coun_{number}')
        share = record.get(f'rem_value_{number}')
        number += 1
        # «0», «-» и «—» — пустая пара, как у карточек проектов
        if is_missing(name) or str(name).strip() in ('0', '-', '—'):
            continue
        try:
            share = float(share)
        except (TypeError, ValueError):
            continue
        if share > 0:
            slices.append((str(name).strip(), share))
    if not slices:
        return None

    total = sum(share for _, share in slices)
    if all(name != REM_OTHERS for name, _ in slices) and total < 99.95:
        slices.append((REM_OTHERS, 100 - total))
        total = 100.0
    return {
        'categories': [name for name, _ in slices],
        'series': [{
            'values': [round(share / total, 6) for _, share in slices],
        }],
    }


def build_rem_title(record, top_value):
    """«Денежные переводы в {год} г. составили {X}% ВВП – …».

    Два прогона, как в шаблоне: первый жирный. У страны с наибольшей долей
    переводов в ВВП среди стран Африки хвост «больше всего в Африке»."""
    raw, year = record.get('rem_value'), record.get('rem_year')
    if is_missing(raw) or is_missing(year):
        return {}
    try:
        value = float(raw)
        year = int(float(year))
    except (TypeError, ValueError):
        return {}

    tail = f'{format_header_value(value, PERCENT, "%")} ВВП'
    if top_value is not None and value >= top_value:
        tail += f' – {REM_TOP_PHRASE}'
    else:
        level = str(record.get('rem_level') or '').strip()
        if REM_LEVEL_PHRASES.get(level):
            tail += f' – {REM_LEVEL_PHRASES[level]}'
        elif level:
            REM_UNKNOWN_LEVELS.add(level)
    return {REM_TITLE_ID: [[f'Денежные переводы в {year} г. составили ', tail]]}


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


@functools.lru_cache(maxsize=None)
def template_axis_step(ident):
    """Шаг оси значений, зашитый в шаблоне (доля, 0.01 — процентный пункт)."""
    with open(LAYOUT, encoding='utf-8') as f:
        layout = json.load(f)
    for sheet in layout['sheets']:
        for el in sheet['elements']:
            if el['id'] == ident:
                return ((el.get('chart') or {}).get('axis') or {}).get('valUnit')
    return None


# Свой лист 1 страны, которую сейчас собирает импорт (layout.sheet1Variants):
# рамки и тексты шаблона для объектов листа 1 берутся с её слайда —
# тексты подгоняются под её раскладку. Заполняет main() на время страны.
VARIANT_ELEMENTS = {}


def layout_element(ident):
    """Элемент макета по id.

    У страны со своим листом 1 объекты листа 1 берутся только с её слайда."""
    if VARIANT_ELEMENTS and ident.startswith('p1-'):
        return VARIANT_ELEMENTS.get(ident)
    with open(LAYOUT, encoding='utf-8') as f:
        layout = json.load(f)
    for sheet in layout['sheets']:
        for el in sheet['elements']:
            if el['id'] == ident:
                return el
    return None


def element_box(ident):
    """Рамка блока из макета, в px листа."""
    el = layout_element(ident)
    return el['box'] if el else None


def _wrap_chunks(text):
    """Куски, между которыми PowerPoint может перенести строку.

    Кроме пробелов точкой переноса служит дефис: в шаблоне заголовок
    ломается как «МАДАГАСКАР: АГРАРНО-» / «СЫРЬЕВАЯ ЭКОНОМИКА С».
    """
    chunks = []
    for word in str(text).split():
        parts = word.split('-')
        for index, part in enumerate(parts):
            last = index == len(parts) - 1
            piece = part if last else f'{part}-'
            if not piece:
                continue
            # после дефиса пробела нет, поэтому кусок клеится вплотную
            chunks.append((piece, index > 0))
    return chunks


def _wrapped_lines(text, per_line):
    """Число строк при переносе по словам и дефисам — как в PowerPoint."""
    lines, current = 1, 0
    for piece, glued in _wrap_chunks(text):
        need = len(piece) + (0 if current == 0 or glued else 1)
        if current + need <= per_line:
            current += need
            continue
        lines += 1
        current = len(piece)
        while current > per_line:   # кусок длиннее строки рвётся сам
            lines += 1
            current -= per_line
    return lines


def fit_font_size(text, box, base, glyph, minimum, line_height=1.2):
    """Кегль, при котором текст укладывается в рамку блока.

    Ширина строки оценивается по числу знаков, высота — по числу строк;
    оценка грубая, поэтому шаг подбора мелкий, а нижняя граница задана.
    """
    room_w = box[2] - 19.2   # внутренние поля блока в PowerPoint
    room_h = box[3] - 6
    if room_w <= 0 or room_h <= 0 or not text:
        return base

    size = base
    while size > minimum:
        per_line = max(int(room_w / (glyph * size)), 1)
        lines = _wrapped_lines(text, per_line)
        if lines * size * line_height <= room_h:
            return round(size, 2)
        size -= 0.5
    return minimum


def _years_word(count):
    """«1 год», «3 года», «5 лет» — по правилам русского счёта."""
    tail, hundred = count % 10, count % 100
    if tail == 1 and hundred != 11:
        return 'год'
    if tail in (2, 3, 4) and hundred not in (12, 13, 14):
        return 'года'
    return 'лет'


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
    rest = num('bonds_gdp') + num('top1_debt_value') + num('top2_debt_value') \
        + num('debt_others')
    total = num('ppg_debt_to_gdp_pct')

    if abs(multilateral + rest - total) <= 0.002:
        return multilateral
    if abs(multilateral / 100 + rest - total) <= 0.002:
        return multilateral / 100
    return multilateral / 100 if multilateral > 1 else multilateral


def _percent_value(raw):
    """Темп роста из таблицы: процент как есть, пустая клетка — разрыв ряда."""
    if is_missing(raw):
        return None
    try:
        return round(float(raw), 4)
    except (TypeError, ValueError):
        return None


def build_gdp_chart(record, country_name):
    names = template_series_names(GDP_CHART_ID)
    if len(names) < len(SERIES):
        return None
    series = []
    for index, columns in enumerate(SERIES):
        values = [_percent_value(record.get(columns[year])) if year in columns else None
                  for year in YEARS]
        if all(value is None for value in values):
            return None  # без данных ряд не строим
        series.append({
            'name': names[index].replace(GDP_TEMPLATE_COUNTRY_NAME, country_name),
            'values': values,
        })

    chart = {'categories': [str(year) for year in YEARS], 'series': series}

    # Ось всегда проходит через ноль (спад рисуется вниз от него), поэтому
    # размах считается вместе с нулём — как в niceScale.
    numbers = [value for row in series for value in row['values']
               if isinstance(value, (int, float))]
    if numbers:
        step = axis_step(
            max(numbers + [0]) - min(numbers + [0]), GDP_TICKS,
            factors=GDP_STEPS, minimum=GDP_MIN_STEP,
        )
        # Шаг пишется, только когда он отличается от шаблонного: стране,
        # которой хватает шаблонного деления, ось считается ровно теми же
        # числами, что и до расчёта. Иначе точный 0.01 против шаблонного
        # 0.010000000000000002 (PowerPoint хранит шаг с погрешностью)
        # поднимал бы верх оси Джибути с 7% на 8% на пустом месте.
        template = template_axis_step(GDP_CHART_ID)
        if step and (template is None or abs(step - template) > 1e-12):
            chart['valUnit'] = step

    return chart


def trade_partner_colors(record, palette):
    """Цвет за страной, а не за позицией ряда.

    Списки партнёров у импорта и экспорта расходятся (у Мадагаскара в
    экспорте нет Индии), и при раскраске по позиции Китай на одном графике
    оказывался бы одного цвета, а на другом — другого. Порядок рядов при
    этом остаётся табличным: меняется только заливка.
    """
    colors, free = {}, list(palette)
    for side in ('import', 'export'):
        for number in range(1, TRADE_FLOW_PARTNERS + 1):
            raw = record.get(f'{side}_p{number}')
            if is_missing(raw):
                continue
            name = str(raw).strip()
            if name in colors or not free:
                continue
            colors[name] = free.pop(0)
    return colors


def build_intro(record, country_name):
    """Блок интро: заголовок листа и абзац-описание из таблицы.

    Формулировки у стран разной длины, а рамки в шаблоне фиксированные,
    поэтому кегль ужимается под рамку.
    """
    text = {}
    title = record.get(INTRO_TITLE_COLUMN)
    if not is_missing(title):
        head = f'{country_name.upper()}: '
        tail = str(title).strip()
        size = fit_font_size(
            head + tail, element_box(INTRO_TITLE_ID) or [0, 0, 441.5, 164.8],
            INTRO_TITLE_SIZE, INTRO_TITLE_GLYPH, INTRO_TITLE_MIN
        )
        text[INTRO_TITLE_ID] = [style_runs([head, tail], size)]

    description = record.get(INTRO_TEXT_COLUMN)
    if not is_missing(description):
        body = str(description).strip()
        size = fit_font_size(
            body, element_box(INTRO_TEXT_ID) or [0, 0, 483.3, 126.0],
            INTRO_TEXT_SIZE, INTRO_TEXT_GLYPH, INTRO_TEXT_MIN
        )
        text[INTRO_TEXT_ID] = [style_runs([body], size)]
    return text


def _politics_date(value):
    """Дата прихода к посту: строка из таблицы или дата Excel."""
    if hasattr(value, 'strftime'):
        return value.strftime('%d.%m.%Y')
    return str(value).strip()


def build_debt_caption(record):
    """Надпись над диаграммой долга: уровень долга и риск невыплаты.

    Абзацы и прогоны повторяют шаблон: во втором абзаце риск лежит отдельным
    прогоном, у него своё начертание.
    """
    # Ноль здесь означает незаполненную ячейку — та же конвенция, что у
    # debt_level и top2_debt_country, — а не отсутствие долга: «0% ВВП»
    # у Эритреи и Ливии читалось бы как факт.
    total = record.get('ppg_debt_to_gdp_pct')
    try:
        share = None if is_missing(total) else float(total)
    except (TypeError, ValueError):
        share = None
    if not share:
        уровень = f'Уровень внешнего долга в {DEBT_YEAR} г. – нет данных'
    else:
        уровень = (f'Уровень внешнего долга в {DEBT_YEAR} г. – '
                   f'{share * 100:.0f}% ВВП')

    # Без оценки риска вся строка снимается: «Риск невыплаты — n.a.»
    # читался бы как оценка, а пустая ячейка, ноль, прочерк или «n.a.»
    # МВФ — это её отсутствие (у стран без программ МВФ рейтинга нет).
    risk = record.get('debt_level')
    риск = '' if is_missing(risk) else str(risk).strip()
    if риск.rstrip('.').lower() in ('', '0', '-', '—', 'n.a', 'na', 'n/a'):
        return {DEBT_CAPTION_ID: [[уровень], ['', '']]}
    return {DEBT_CAPTION_ID: [[уровень], ['Риск невыплаты - ', риск]]}


def build_debt_source(record):
    """Подпись «Источник: …» блока долга — из колонки debt_source.

    При пропуске подпись снимается: шаблонный «МВФ, Всемирный банк»
    у страны с другим источником вводил бы в заблуждение."""
    source = record.get(DEBT_SOURCE_COLUMN)
    if is_missing(source):
        return {DEBT_SOURCE_ID: [['']]}
    return {DEBT_SOURCE_ID: [[f'Источник: {str(source).strip()}']]}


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
        узел('Облигации', 'Облигации', num('bonds_gdp'), DEBT_BONDS_COLOR),
    ]
    for country, column in ((top1, 'top1_debt_value'), (top2, 'top2_debt_value')):
        # ноль или прочерк на месте страны — кредитора нет (у Сейшел
        # top2 = 0): узел «0» с нулевой площадью в тримапе не нужен
        name = '' if is_missing(country) else str(country).strip()
        if name.rstrip('.').lower() in ('', '0', '-', '—', 'n.a', 'na', 'n/a'):
            continue
        nodes.append(узел(DEBT_BILATERAL_GROUP, name,
                          num(column), DEBT_BILATERAL_COLOR))
    nodes.append(узел(DEBT_BILATERAL_GROUP, 'Другие',
                      num('debt_others'), DEBT_BILATERAL_COLOR))

    empty = all(node['value'] == 0 for node in nodes)
    return {'nodes': nodes, 'empty': empty}


def build_energy(record, runs):
    """Три плитки блока «Энергетика»: показатель, место в рейтинге, год."""
    text = {}

    for ident, (column, rule) in ENERGY_VALUES.items():
        raw = record.get(column)
        if is_missing(raw):
            text[ident] = [['—']]
            continue
        try:
            value = float(raw)
        except (TypeError, ValueError):
            text[ident] = [['—']]
            continue
        formatted = format_header_value(value, rule, '%')
        text[ident] = [split_runs(formatted, runs.get(ident, 1))]

    for ident, column in ENERGY_RANKS.items():
        raw = record.get(column)
        text[ident] = [['—']] if is_missing(raw) else [
            split_rank_runs(raw, runs.get(ident, 1), ENERGY_RANK_TOTAL)
        ]

    for ident, column in ENERGY_YEARS.items():
        raw = ENERGY_ACCESS_YEAR if column is None else record.get(column)
        text[ident] = [['']] if is_missing(raw) else [
            split_year_runs(raw, runs.get(ident, 1))
        ]

    return text


def build_roads(record):
    """Стек «Автодороги» и колонка «длина, км»: типы дорог с данными.

    Ряды шаблона не переименовываются и не перекрашиваются: подставляются
    только значения, поэтому цвета и подписи легенды остаются исходными.
    Подписи сегментов расставляются по правилу порога: доля не больше
    ROADS_LABEL_MIN с полосы снимается — точечно, как в шаблоне.
    Тип дороги без данных не упоминается вовсе: строк в стеке меньше,
    и километры ложатся в первые N боксов колонки — напротив своих строк
    их ставит формула равных полос (как места в блоке «Ресурсы»).
    """
    present = []
    for name in ROADS_TYPES:
        raw_paved = record.get(name)
        raw_unpaved = record.get(name + ROADS_UNPAVED_SUFFIX)
        raw_km = record.get(name + ROADS_KM_SUFFIX)
        if is_missing(raw_paved) or is_missing(raw_unpaved):
            continue
        try:
            paved = float(raw_paved)
            unpaved = float(raw_unpaved)
        except (TypeError, ValueError):
            continue
        km = ''
        if not is_missing(raw_km):
            try:
                km = f'{round(float(raw_km)):,}'.replace(',', ' ')
            except (TypeError, ValueError):
                km = ''
        present.append((name, paved, unpaved, km))

    # колонка сверху вниз — по строкам стека, от верхней к нижней;
    # лишние боксы пустеют, а с листа их снимает формула равных полос
    text = {}
    for position, ident in enumerate(ROADS_KM_IDS):
        display = len(present) - 1 - position
        text[ident] = [[present[display][3]]] if display >= 0 else [['']]

    if not present:
        return None, text
    hidden = {
        str(index): {'delete': True}
        for index, item in enumerate(present) if item[1] <= ROADS_LABEL_MIN
    }
    chart = {
        'categories': [item[0] for item in present],
        'series': [
            {'values': [item[1] for item in present],
             'labels': {'points': hidden}},
            {'values': [item[2] for item in present]},
        ],
    }
    return chart, text


def _plural(number, one, few, many):
    """Русская форма при числительном: 1 аэропорт, 2 аэропорта, 8 аэропортов."""
    tail, teen = number % 10, number % 100
    if tail == 1 and teen != 11:
        return one
    if 2 <= tail <= 4 and not 12 <= teen <= 14:
        return few
    return many


def build_airports(record, code):
    """Блок «Аэропорты»: интро и карточки из data.xlsx."""
    text = {}

    def whole(raw):
        if is_missing(raw):
            return None
        try:
            return int(round(float(raw)))
        except (TypeError, ValueError):
            return None

    total = whole(record.get('no_of_large_airports'))
    international = whole(record.get('no_of_int_airports'))
    if total is None:
        text[AIRPORTS_INTRO_ID] = [['']]
    else:
        noun = _plural(total, 'крупный коммерческий аэропорт',
                       'крупных коммерческих аэропорта',
                       'крупных коммерческих аэропортов')
        if not international:
            tail = f'{noun}, международных среди них нет.'
        elif international == total == 1:
            tail = f'{noun}, он международный'
        else:
            tail = (f'{noun}, среди которых {international} '
                    f'{_plural(international, "международный", "международных", "международных")}')
        if not tail.endswith('.'):
            tail = f'{tail}:'
        # прогоны как в шаблоне: число отдельным прогоном
        text[AIRPORTS_INTRO_ID] = [['В стране действует ', f'{total} ', f'{tail} ']]

    # заголовок над карточками — только когда аэропортов больше, чем карточек
    text[AIRPORTS_TOP_ID] = [['Топ-3 аэропорта' if (total or 0) > 3 else '']]

    # Сноски под карточками: «*» — к первому «международный» в блоке
    # (у страны со своей сноской — к статусу первой карточки),
    # «**» — к провозной ёмкости первой карточки, как в шаблоне.
    own_footnote = AIRPORT_FOOTNOTES.get(code)
    if own_footnote:
        text[AIRPORT_FOOTNOTE_ID] = [[own_footnote]]
    status_star_used = False
    for number, ident in enumerate(AIRPORT_CARD_IDS, start=1):
        city = record.get(f'airport_{number}_name')
        if is_missing(city):
            text[ident] = [[''], [''], [''], ['']]
            continue
        status = str(record.get(f'airport_status_{number}') or '').strip().lower()
        international = status == 'да'
        status_word = 'международный' if international else 'национальный'
        if not status_star_used and (international or own_footnote):
            status_word += '*'
            status_star_used = True
        capacity = whole(record.get(f'airport_{number}_value'))
        capacity_text = (f'{capacity:,}'.replace(',', ' ')
                         if capacity is not None else '—')
        star = '**' if number == 1 else ''
        text[ident] = [
            [f'г. {str(city).strip()}'],
            [f'Статус: {status_word}'],
            [f'Провозная емкость{star} ', f'- {capacity_text} ', 'тыс. чел.'],
            [''],
        ]
    return text


def format_rail_km(thousands):
    """Длина сети: «19,5 тыс. км», а короче тысячи — в километрах («480 км»)."""
    if thousands >= 1:
        return f'{thousands:.1f}'.replace('.', ',') + ' тыс. км'
    return f'{max(round(thousands * 1000), 1)} км'


def _rail_shares(record, items, country_name):
    """Накопительная полоса долей: ряды с ненулевой долей в порядке шаблона.

    items — (столбец, имя ряда, цвет). Нулевые ряды не попадают ни на полосу,
    ни в легенду; доли нормируются на сумму; у сегмента мельче RAIL_LABEL_MIN
    подпись снимается точечно.
    """
    shares = []
    for column, name, color in items:
        value = float(record.get(column))
        if value > 0:
            shares.append((name, value, color))
    total = sum(value for _, value, _ in shares)
    if not shares or not total:
        return None
    series = []
    for name, value, color in shares:
        share = round(value / total, 6)
        item = {'name': name, 'values': [share], 'color': color}
        if share < RAIL_LABEL_MIN:
            item['labels'] = {'points': {'0': {'delete': True}}}
        series.append(item)
    # единственная категория не показывается (ось категорий скрыта)
    return {'categories': [country_name], 'series': series}


def build_rail(record, code, country_name, usage_palette, status_palette):
    """Блок «Железные дороги»: длина сети, место среди стран, две полосы
    и примечание о планируемых международных дорогах.

    Возвращает (тексты, диаграммы, рамки, скрытые блоки). None у диаграммы
    — явная пустота: она снимается с листа и у страны шаблона, чтобы
    не остались чужие цифры. Рамки (boxes) переопределяют положение блока,
    скрытые блоки (hidden) снимаются с листа целиком — у страны коридора
    без своих ж/д примечание встаёт на место длины, а диаграммы исчезают.
    """
    # под длиной в шаблоне второй абзац — подпись «действующих ж/д»:
    # она общая для всех стран и берётся из макета
    template = template_text(RAIL_KM_ID) or [['']]
    text = {
        RAIL_KM_ID: [[''] for _ in template],
        RAIL_RANK_ID: [['']],
    }
    charts = {RAIL_USAGE_CHART_ID: None, RAIL_STATUS_CHART_ID: None}
    boxes = {}
    hidden = []

    # примечание: по абзацу на каждый коридор, в котором страна участвует;
    # поле в шаблоне — разметка, поэтому у остальных стран оно пустеет явно
    notes = [note for codes, note in RAIL_CORRIDORS if code in codes]
    text[RAIL_NOTE_ID] = [[note] for note in notes] or [['']]

    def empty():
        # у страны без своих ж/д подписи к полосам («Действующие ж/д
        # по типу перевозок», «Все ж/д по текущему статусу») снимаются:
        # они разметка, и без явной пустоты остались бы над пустым местом
        for ident in RAIL_CAPTION_IDS:
            text[ident] = [['']]
        if notes:
            # примечание встаёт на место длины, а пустые места диаграмм
            # снимаются — иначе в вебе примечание ложится на заглушки
            km_box = element_box(RAIL_KM_ID)
            note_box = element_box(RAIL_NOTE_ID)
            if km_box and note_box:
                boxes[RAIL_NOTE_ID] = [note_box[0], km_box[1], note_box[2], note_box[3]]
            hidden.extend([RAIL_USAGE_CHART_ID, RAIL_STATUS_CHART_ID])
        return text, charts, boxes, hidden

    columns = (
        [RAIL_KM_COLUMN, RAIL_RANK_COLUMN]
        + [column for column, _ in RAIL_USAGE] + RAIL_STATUSES
    )
    values = {}
    for column in columns:
        raw = record.get(column)
        if is_missing(raw):
            return empty()
        try:
            values[column] = float(raw)
        except (TypeError, ValueError):
            return empty()
    if values[RAIL_KM_COLUMN] <= 0:
        return empty()

    km_text = format_rail_km(values[RAIL_KM_COLUMN])
    box = element_box(RAIL_KM_ID)
    if box:
        size = fit_font_size(km_text, box, RAIL_KM_SIZE, RAIL_KM_GLYPH, RAIL_KM_MIN)
        text[RAIL_KM_ID] = [style_runs([km_text], size)] + template[1:]
    else:
        text[RAIL_KM_ID] = [[km_text]] + template[1:]
    text[RAIL_RANK_ID] = [[
        f'{int(round(values[RAIL_RANK_COLUMN]))}/{RAIL_RANK_TOTAL}'
    ]]
    charts[RAIL_USAGE_CHART_ID] = _rail_shares(
        record,
        [(column, name, usage_palette.get(name) or RAIL_PASSENGER_COLOR)
         for column, name in RAIL_USAGE],
        country_name,
    )
    charts[RAIL_STATUS_CHART_ID] = _rail_shares(
        record,
        [(name, name, status_palette.get(name)) for name in RAIL_STATUSES],
        country_name,
    )
    return text, charts, boxes, hidden


def _edu_percent(raw, fine=False, ceiling=EDU_PERCENT_CEILING):
    """Процент образования. Значения печатаются целыми («133»), как
    в шаблоне; средние по Африке мельче 10 держат один знак («3,3») —
    иначе пара «3 % — 3%» выглядела бы одинаковой. Проценты мельче
    единицы тоже с одним знаком: у Нигерии 0,32 — «0,3», а не «0».
    Пропуск и ноль — None."""
    if is_missing(raw):
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(value) or value < EDU_PERCENT_FLOOR \
            or (ceiling is not None and value > ceiling):
        return None
    if (fine and value < 10) or value < 1:
        rounded = round(value, 1)
        if abs(rounded - round(rounded)) >= 0.05:
            return f'{rounded:.1f}'.replace('.', ',')
    return str(int(round(value)))


def _edu_year(raw):
    """Год показателя; числа вне разумного диапазона лет — пропуск."""
    try:
        year = int(float(raw)) if not is_missing(raw) else None
    except (TypeError, ValueError):
        return None
    return year if year and 1990 <= year <= 2035 else None


def build_education(record):
    """Колонка показателей «Образования»: значение, год, среднее по Африке;
    у высшего образования и гос. расходов — ещё и год среднего в подписи."""
    text = {}
    for tile in EDU_TILES:
        ceiling = None if tile['column'].startswith('school_enrollment_') else EDU_PERCENT_CEILING
        value = _edu_percent(record.get(tile['column']), ceiling=ceiling)
        text[tile['value']] = [[f"{value}{tile.get('suffix', ' %')}"]] if value else [['—']]
        africa = _edu_percent(record.get(tile['africa_column']), fine=True, ceiling=ceiling)
        text[tile['africa']] = [[f'{africa}%']] if africa else [['—']]
        year = _edu_year(record.get(tile['year_column']))
        text[tile['year']] = [[f'{year} г.']] if value and year else [['']]
        if 'caption' in tile:
            africa_year = _edu_year(record.get(tile['africa_year_column']))
            caption = EDU_AFRICA_CAPTION
            if africa and africa_year:
                caption = f'{EDU_AFRICA_CAPTION} в {africa_year} г.'
            text[tile['caption']] = [[caption]]
    return text


def build_health(record, runs):
    """Плитки блока «Здравоохранение»: значение, место «N/54», год."""
    text = {}
    for tile in HEALTH_TILES:
        raw = record.get(tile['column'])
        try:
            value = None if is_missing(raw) else float(raw)
        except (TypeError, ValueError):
            value = None
        if value is None:
            text[tile['value']] = [['—']]
        else:
            formatted = format_header_value(value, ((0, tile['digits']),))
            # ровное число без дробной части — целым: «12», а не «12,0»
            if formatted.endswith(',0'):
                formatted = formatted[:-2]
            formatted += tile['suffix']
            ident = tile['value']
            text[ident] = [split_runs(formatted, runs.get(ident, 1))]
        if 'rank' in tile:
            rank = record.get(tile['rank_column'])
            text[tile['rank']] = [['—']] if is_missing(rank) else [
                split_rank_runs(rank, runs.get(tile['rank'], 1))
            ]
        year = record.get(tile['year_column'])
        text[tile['year']] = [['']] if is_missing(year) or value is None else [
            split_year_runs(year, runs.get(tile['year'], 1))
        ]
    return text


def build_ports(record):
    """Блок «Порты»: интро, заголовок «Топ-3 порта» и карточки из data.xlsx."""
    empty_card = [[''], [''], [''], ['']]
    text = {}

    def number(raw):
        if is_missing(raw):
            return None
        try:
            return float(raw)
        except (TypeError, ValueError):
            return None

    total = number(record.get('no_of_large_ports'))
    total = int(round(total)) if total is not None else None
    # у страны без портов в блоке ничего не пишется
    if not total:
        text[PORTS_INTRO_ID] = [['']]
        text[PORTS_TOP_ID] = [['']]
        for ident in PORT_CARD_IDS:
            text[ident] = empty_card
        return text

    # прогоны как в шаблоне: «В стране действует », «7 », «портов»
    text[PORTS_INTRO_ID] = [[
        'В стране действует ', f'{total} ',
        _plural(total, 'порт', 'порта', 'портов'),
    ]]
    text[PORTS_TOP_ID] = [['Топ-3 порта' if total > 3 else '']]

    for k, ident in enumerate(PORT_CARD_IDS, start=1):
        name = record.get(f'port_{k}_name')
        if is_missing(name) or not isinstance(name, str) or not name.strip():
            text[ident] = empty_card
            continue
        ships = number(record.get(f'port_{k}_value'))
        ships = int(round(ships)) if ships is not None else None
        # ноль судов в data — это отсутствие данных, а не пустой порт
        if ships is None:
            ships_text = ''
        elif ships == 0:
            ships_text = ' (нет данных)'
        else:
            ships_text = (
                f' ({ships:,} '.replace(',', ' ')
                + _plural(ships, 'судно', 'судна', 'судов') + ' в год)'
            )
        share = lambda raw: (  # noqa: E731
            'нет данных' if ships == 0
            else f'{int(round(value))}%' if (value := number(raw)) is not None else '—'
        )
        industries = [
            str(record.get(f'industry_{k}_{n}')).strip()
            for n in (1, 2, 3)
            if isinstance(record.get(f'industry_{k}_{n}'), str)
            and record.get(f'industry_{k}_{n}').strip()
        ]
        bullets = []
        for industry in industries:
            bullets.append({'t': '● ', 'sz': PORT_BULLET_SIZE})
            bullets.append({'t': f'{industry} ', 'sz': PORT_TEXT_SIZE})
        text[ident] = [
            [name.strip(), ships_text],
            ['Доля морского импорта – ', share(record.get(f'import_maritime_{k}')),
             ', экспорта – ', share(record.get(f'export_maritime_{k}'))],
            ['Основные проходящие отраслевые группы торговли', ':'] if industries else [''],
            bullets or [''],
        ]
    return text


def build_digital(record, runs):
    """Плитка блока «Цифровая экономика»: показатель, место в рейтинге, год."""
    text = {}

    for ident, (column, rule) in DIGITAL_VALUES.items():
        raw = record.get(column)
        if is_missing(raw):
            text[ident] = [['—']]
            continue
        try:
            value = float(raw)
        except (TypeError, ValueError):
            text[ident] = [['—']]
            continue
        formatted = format_header_value(value, rule, '%')
        text[ident] = [split_runs(formatted, runs.get(ident, 1))]

    for ident, column in DIGITAL_RANKS.items():
        raw = record.get(column)
        text[ident] = [['—']] if is_missing(raw) else [
            split_rank_runs(raw, runs.get(ident, 1))
        ]

    for ident, column in DIGITAL_YEARS.items():
        raw = record.get(column)
        text[ident] = [['']] if is_missing(raw) else [
            split_year_runs(raw, runs.get(ident, 1))
        ]

    return text


_DIGITAL_TEMPLATE_YEARS = None


def _digital_template_year(ident):
    """Год плитки без своей колонки — текст соответствующего элемента
    шаблона («2026 г.» у скорости)."""
    global _DIGITAL_TEMPLATE_YEARS
    if _DIGITAL_TEMPLATE_YEARS is None:
        with open(LAYOUT, encoding='utf-8') as f:
            layout = json.load(f)
        wanted = set(DIGITAL_STATIC_YEARS.values())
        _DIGITAL_TEMPLATE_YEARS = {}
        for sheet in layout['sheets']:
            for el in sheet['elements']:
                if el['id'] in wanted:
                    paragraphs = (el.get('text') or {}).get('paragraphs') or []
                    _DIGITAL_TEMPLATE_YEARS[el['id']] = ''.join(
                        run['t'] for p in paragraphs[:1] for run in p['runs']
                    )
    return _DIGITAL_TEMPLATE_YEARS.get(ident, '')


def _share_percent(raw):
    """Доля единицы (0,137) → проценты целым («14%»); пропуск — None."""
    try:
        value = None if is_missing(raw) else float(raw)
    except (TypeError, ValueError):
        return None
    if value is None:
        return None
    percent = decimal.Decimal(str(value * 100)).quantize(
        decimal.Decimal(1), rounding=decimal.ROUND_HALF_UP
    )
    return f'{percent}%'


def _datacenters_word(count):
    tail = count % 100
    if 11 <= tail <= 14:
        return 'ЦОДов'
    tail = count % 10
    if tail == 1:
        return 'ЦОД'
    if 2 <= tail <= 4:
        return 'ЦОДа'
    return 'ЦОДов'


def build_digital_extra(record, runs):
    """Новые плитки «Цифровой экономики» и строка о ЦОДах."""
    rank = record.get('price_mob_internet_rank')
    text = {DIGITAL_PRICE_RANK_ID: [['—']] if is_missing(rank) else [
        split_rank_runs(rank, runs.get(DIGITAL_PRICE_RANK_ID, 1))
    ]}

    def number(column, rule):
        raw = record.get(column)
        try:
            value = None if is_missing(raw) else float(raw)
        except (TypeError, ValueError):
            return None
        return None if value is None else format_header_value(value, rule)

    speed = number('speed_fixed_internet', ((0, 0),))
    text[DIGITAL_SPEED_ID] = [[speed]] if speed else [['—']]

    values = {
        DIGITAL_PRICE_ID: number('price_mob_internet', ((10, 0), (0, 1))),
        DIGITAL_COMMERCE_ID: _share_percent(record.get('d_pay_%')),
    }
    for ident, value in values.items():
        text[ident] = [[value]] if value else [['—']]
        year_ident = DIGITAL_STATIC_YEARS[ident]
        text[year_ident] = [[_digital_template_year(year_ident)]] \
            if value else [['']]

    paym = _share_percent(record.get('made_rec_paym'))
    text[DIGITAL_PAYM_ID] = [[paym]] if paym else [['—']]
    year = record.get('made_rec_paym_year')
    try:
        year_ok = paym and not is_missing(year) and float(year) > 0
    except (TypeError, ValueError):
        year_ok = False
    text[DIGITAL_PAYM_YEAR_ID] = [
        split_year_runs(year, runs.get(DIGITAL_PAYM_YEAR_ID, 1))
    ] if year_ok else [['']]

    for ident, value_column in (
        (DIGITAL_PAYM_BENCH_ID, 'benchmark_made_rec_paym_value'),
        (DIGITAL_COMMERCE_BENCH_ID, 'd_pay_%_value'),
    ):
        bench = _share_percent(record.get(value_column))
        text[ident] = [[bench]] if bench else [['']]

    raw_count = record.get('data_centers')
    try:
        count = None if is_missing(raw_count) else int(float(raw_count))
    except (TypeError, ValueError):
        count = None
    if count is None:
        text[DATACENTERS_ID] = [['']]
    elif count == 0:
        text[DATACENTERS_ID] = [['В стране нет ЦОДов']]
    else:
        text[DATACENTERS_ID] = [
            [f'В стране находится {count} {_datacenters_word(count)}']
        ]
    return text


_AGRO_TEMPLATE_SERIES = None


def _agro_template_series():
    """Имена и цвета рядов агро-диаграммы из шаблона, в его порядке."""
    global _AGRO_TEMPLATE_SERIES
    if _AGRO_TEMPLATE_SERIES is None:
        with open(LAYOUT, encoding='utf-8') as f:
            layout = json.load(f)
        for sheet in layout['sheets']:
            for el in sheet['elements']:
                if el['id'] == AGRO_CHART_ID:
                    _AGRO_TEMPLATE_SERIES = [
                        (item.get('name'), item.get('color'))
                        for item in (el.get('chart') or {}).get('series')
                        or []
                    ]
    return _AGRO_TEMPLATE_SERIES or []


def _agro_num(record, column):
    raw = record.get(column)
    try:
        return None if is_missing(raw) else float(raw)
    except (TypeError, ValueError):
        return None


def build_agro(record, scale=1):
    """Блок «Сельское хозяйство»: пары полос «Ресурсы/Использование».

    Возвращает (тексты, диаграмма): тексты — переведённые названия культур
    в четырёх текстбоксах слева и «Остальные» в пятом, диаграмма — значения
    шести рядов по десяти категориям. None у диаграммы — явная пустота
    (у 11 стран данных ФАО нет), блок остаётся с одним заголовком.
    scale — множитель единиц: данные в млн т, 1000 даёт тыс. т.
    """
    named = []
    for key in ('1', '2', '3', '4'):
        prod = _agro_num(record, f'top_{key}_production_value')
        name = record.get(f'top_{key}_production_name')
        if prod is None or is_missing(name):
            continue
        named.append((str(name).strip(), f'top_{key}'))
    if not named and _agro_num(record, 'others_production_value') is None:
        text = {ident: [['']] for ident in AGRO_NAME_IDS}
        text[AGRO_OTHERS_ID] = [['']]
        return text, None

    def parts(prefix, name):
        take = lambda col: round(
            (_agro_num(record, f'{prefix}_{col}') or 0) * scale, 1
        )
        prod, imp = take('production_value'), take('import_value')
        proc, exp = take('processed_value'), take('export_value')
        stock = take('stock_value')
        stw = -stock if stock < 0 else 0.0
        stb = stock if stock > 0 else 0.0
        rest = max(round(prod + imp + stw - proc - exp - stb, 1), 0.0)
        return {'name': name, 'prod': prod, 'imp': imp, 'stw': stw,
                'stb': stb, 'proc': proc, 'exp': exp, 'rest': rest,
                'thr': round(prod + imp + stw, 1),
                # у части стран данные FAO не сходятся и использование
                # длиннее ресурсов — шкала и порог подписей обязаны
                # покрывать обе стороны пары
                'use': round(proc + exp + stb + rest, 1)}

    rows = []
    for name, prefix in named:
        translated = AGRO_CROP_NAMES.get(name)
        if translated is None:
            AGRO_UNKNOWN_CROPS.add(name)
            translated = name
        rows.append(parts(prefix, translated))
    # культуры по убыванию оборота, «Остальные» — нижней парой
    rows.sort(key=lambda item: -item['thr'])
    rows.append(parts('others', AGRO_OTHERS_NAME))

    text = {}
    for index, ident in enumerate(AGRO_NAME_IDS):
        text[ident] = [[rows[index]['name']]] if index < len(rows) - 1 \
            else [['']]
    text[AGRO_OTHERS_ID] = [[AGRO_OTHERS_NAME]]

    # категории идут снизу вверх: нижняя пара (idx 0–1) — «Остальные»,
    # верхняя (idx 8–9) — первая культура; чётный idx — «Ресурсы»,
    # нечётный — «Использование»
    slots = [None] * (2 * AGRO_PAIRS)
    series = {key: list(slots) for key in
              ('prod', 'stock', 'imp', 'rest', 'proc', 'exp')}
    for pair, info in enumerate(reversed(rows)):
        even, odd = 2 * pair, 2 * pair + 1
        series['prod'][even] = info['prod'] or None
        series['imp'][even] = info['imp'] or None
        series['stock'][even] = info['stw'] or None
        series['stock'][odd] = info['stb'] or None
        series['proc'][odd] = info['proc'] or None
        series['exp'][odd] = info['exp'] or None
        series['rest'][odd] = info['rest'] or None

    floor = max(max(row['thr'], row['use']) for row in rows) * AGRO_LABEL_MIN
    def with_labels(values):
        deletes = {
            str(index): {'delete': True}
            for index, value in enumerate(values)
            if value is not None and value < floor
        }
        item = {'values': values}
        if deletes:
            item['labels'] = {'points': deletes}
        return item

    # Ряды использования идут первыми: верхняя строка легенды соответствует
    # верхней полосе пары («Использование»), нижняя — нижней. В шаблоне
    # порядок обратный, поэтому тройки имён и цветов переставляются:
    # шаблон остаётся источником и того и другого, а стекинг внутри полос
    # не меняется — у чужих категорий ряды пустые.
    template_series = _agro_template_series()
    order = ('rest', 'proc', 'exp', 'prod', 'stock', 'imp')
    swap = [3, 4, 5, 0, 1, 2]
    chart_series = []
    for index, key in enumerate(order):
        item = with_labels(series[key])
        if len(template_series) == len(order):
            name, color = template_series[swap[index]]
            item['name'] = name
            if color:
                item['color'] = color
        chart_series.append(item)

    # Подписи обычно целые: десятые в маленьком блоке только шумят. Но если
    # хоть одна видимая подпись округлилась бы до «0» (у Южного Судана таких
    # пять), весь график переводится на десятые — «0» рядом с полосой
    # читается как отсутствие объёма.
    shown = [value for values in series.values() for value in values
             if value is not None and value >= floor]
    label_format = '0.0' if any(abs(value) < 0.5 for value in shown) else '0'

    chart = {
        'categories': ['Ресурсы', 'Использование'] * AGRO_PAIRS,
        'labelNumFmt': label_format,
        'series': chart_series,
    }
    # шкала по данным страны, как у ресурсов; длиннейшей может оказаться
    # и полоса использования (несведённые данные FAO)
    top = max(max(row['thr'], row['use']) for row in rows)
    step = axis_step(top * 1.05, AGRO_TICKS, factors=AGRO_STEPS)
    if step:
        chart['valUnit'] = step
        chart['valMax'] = math.ceil(top * 1.05 / step) * step
    return text, chart


def build_agro_caption(record, code):
    """Подпись «Топ-4 культуры, NNNN г., млн тонн»: год страны, а у стран
    из AGRO_THOUSANDS — «тыс. тонн». Нет единицы в шаблонной подписи —
    страна попадает в отчёт импорта."""
    caption = build_year_caption(AGRO_CAPTION_ID, record, AGRO_YEAR_COLUMN)
    if code not in AGRO_THOUSANDS or AGRO_CAPTION_ID not in caption:
        return caption
    paragraphs = caption[AGRO_CAPTION_ID]
    if not any(AGRO_UNIT in run for paragraph in paragraphs
               for run in paragraph):
        AGRO_UNIT_MISSING.add(code)
        return caption
    return {AGRO_CAPTION_ID: [
        [run.replace(AGRO_UNIT, AGRO_UNIT_THOUSANDS) for run in paragraph]
        for paragraph in paragraphs
    ]}


def build_energy_text(record, box):
    """Описание энергосектора одной колонкой.

    Тексты el_text теперь короткие (один абзац, до ~600 знаков) и целиком
    живут в средней колонке; бывшая правая всегда пустеет. Ссылка на
    страновую страницу Africa Energy Portal стоит на первом глаголе
    первого абзаца, как в тезисах под графиком роста.
    """
    raw = record.get('el_text')
    if is_missing(raw):
        return {ENERGY_TEXT_ID: [['']]}

    parts = [part.strip() for part in str(raw).split(chr(10)) if part.strip()]
    size = energy_font_size(parts, box)
    paragraphs = [style_runs(
        linked_first_verb(parts[0], record.get('el_text_link')), size
    )] + [style_runs([part], size) for part in parts[1:]]
    return {ENERGY_TEXT_ID: paragraphs}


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

    text.update(RANK_LEGEND)

    return text


def build_notes(record):
    """Сильные и слабые стороны по агентствам: Coface и Allianz."""
    notes = {}
    for agency, (strength, weak) in NOTES_COLUMNS.items():
        block = {
            'strength': note_points(record.get(strength)),
            'weak': note_points(record.get(weak)),
        }
        if block['strength'] or block['weak']:
            notes[agency] = block
    return notes


def build_politics(record):
    """Блок «Политика»: лидер, срок, способ прихода, следующие выборы.

    Абзацы шаблона: метка «Фактический лидер», пост с именем, «На посту
    с … (N лет)», способ прихода, пустой, метка «Следующие выборы» и две
    строки дат. Метки повторяются текстом, чтобы стиль остался шаблонным.
    """
    leader = record.get('pol_leader')
    post = record.get('pol_post')
    date = record.get('pol_post_date')
    years = record.get('pol_post_years')
    entry = record.get('pol_post_entry')
    elections = record.get('pol_post_elections')
    if all(is_missing(value) for value in (leader, post, date, entry, elections)):
        return None

    parts = []
    if not is_missing(post):
        text = str(post).strip()
        parts.append(text[:1].upper() + text[1:])
    if not is_missing(leader):
        parts.append(str(leader).strip())
    who = ' '.join(parts)

    tenure = ''
    if not is_missing(date):
        tenure = f'На посту с {_politics_date(date)} г.'
        if not is_missing(years):
            try:
                count = int(float(years))
                tenure += f' ({count} {_years_word(count)})'
            except (TypeError, ValueError):
                pass

    came = ''
    if not is_missing(entry):
        raw_entry = str(entry).strip()
        form = ENTRY_ACCUSATIVE.get(raw_entry.lower())
        if form is None:
            POLITICS_UNKNOWN_ENTRIES.add(raw_entry)
            form = raw_entry
        came = f'Пришел к власти через {form}'

    votes = [line.strip() for line in str(elections or '').split(chr(10)) if line.strip()]
    if len(votes) > 2:
        votes = [votes[0], '; '.join(votes[1:])]
    while len(votes) < 2:
        votes.append('')

    # Колонка union временно не используется в блоке «Политика».
    def run(text):
        return [{'t': text, 'sz': POLITICS_FONT}]

    paragraphs = [
        run('Фактический лидер'), run(who), run(tenure), run(came), [],
        run('Следующие выборы'), run(votes[0]), run(votes[1]),
    ]
    return {POLITICS_ID: _pad_paragraphs(POLITICS_ID, paragraphs)}


def build_territory(record):
    """Плитка «N% территорий эффективно управляется государством»."""
    raw = record.get('pol_territory')
    if is_missing(raw):
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    percent = decimal.Decimal(str(value)).quantize(
        decimal.Decimal(1), rounding=decimal.ROUND_HALF_UP
    )
    return {TERRITORY_ID: [[f'{percent}%'], [TERRITORY_CAPTION]]}


def format_trade_total(value):
    """Объём товарной группы: млн долл. США целыми, как в шаблоне."""
    if value is None:
        return ''
    return f'{decimal.Decimal(str(value)).quantize(decimal.Decimal(1), rounding=decimal.ROUND_HALF_UP):f}'


def build_trade_flow(record, side, partner_colors, others_color, partners):
    """Импорт или экспорт по товарным группам: доли партнёров в группе.

    Колонки таблицы: `{side}_p1..p5` — партнёры (ряды), `{side}_c1..c10` —
    товарные группы (категории), `{side}_cN_pM` — доля партнёра в группе,
    `{side}_cN_other` — все остальные, `{side}_cN_total` — объём группы
    в млн долл. Доли по группе нормируются: в таблице импорт лежит долями,
    а экспорт процентами, и общий знаменатель убирает это расхождение.
    """
    names = []
    for number in range(1, TRADE_FLOW_PARTNERS + 1):
        raw = record.get(f'{side}_p{number}')
        names.append(None if is_missing(raw) else str(raw).strip())

    # партнёров в шаблоне может быть меньше, чем в таблице: лишние уходят
    # в «Прочие», иначе ряд было бы некуда положить
    shown = [name for name in names[:max(partners - 1, 0)] if name]
    categories, values, totals = [], [[] for _ in shown], []
    others = []

    for group in range(1, TRADE_GROUPS + 1):
        title = record.get(f'{side}_c{group}')
        if is_missing(title):
            continue
        shares = []
        for number in range(1, TRADE_FLOW_PARTNERS + 1):
            raw = record.get(f'{side}_c{group}_p{number}')
            try:
                shares.append(0.0 if is_missing(raw) else float(raw))
            except (TypeError, ValueError):
                shares.append(0.0)
        rest_raw = record.get(f'{side}_c{group}_other')
        try:
            rest = 0.0 if is_missing(rest_raw) else float(rest_raw)
        except (TypeError, ValueError):
            rest = 0.0

        total = sum(shares) + rest
        if not total:
            continue
        categories.append(str(title).strip())
        for position, _ in enumerate(shown):
            values[position].append(round(shares[position] / total, 6))
        # партнёры, для которых в шаблоне нет ряда, считаются прочими
        rest += sum(shares[len(shown):])
        others.append(round(rest / total, 6))

        volume = record.get(f'{side}_c{group}_total')
        totals.append(None if is_missing(volume) else float(volume))

    if not categories:
        return None, None

    # у горизонтального стека PowerPoint откладывает категории снизу вверх
    categories.reverse()
    for row in values:
        row.reverse()
    others.reverse()

    series = [
        {'name': name, 'values': row, 'color': partner_colors.get(name)}
        for name, row in zip(shown, values)
    ]
    series.append({
        'name': TRADE_OTHERS,
        'values': others,
        'color': others_color,
    })

    chart = {'categories': categories, 'series': series}
    # объёмы групп стоят отдельной колонкой справа от графика, сверху вниз;
    # строк всегда десять — пустые добиваются, иначе колонка съезжает
    numbers = [[format_trade_total(value)] for value in totals]
    numbers += [[''] for _ in range(TRADE_GROUPS - len(numbers))]
    return chart, numbers


def chart_point_colors(chart_id, point):
    """Цвет каждого ряда в указанной точке: заливка точки важнее заливки ряда.

    В шаблоне у двух рядов калорийности заливка точки перекрашена (столбец
    страны), поэтому цвет ряда и цвет его блока расходятся — и в легенде
    крупнейший продукт получал чужой цвет.
    """
    with open(LAYOUT, encoding='utf-8') as f:
        layout = json.load(f)
    for sheet in layout['sheets']:
        for el in sheet['elements']:
            if el['id'] == chart_id and el.get('chart'):
                return [
                    (series.get('points') or {}).get(str(point)) or series.get('color')
                    for series in el['chart']['series']
                ]
    return []


def chart_series_colors(chart_id):

    """Цвета рядов диаграммы из макета — палитра листа задана шаблоном."""

    with open(LAYOUT, encoding='utf-8') as f:

        layout = json.load(f)

    for sheet in layout['sheets']:

        for el in sheet['elements']:

            if el['id'] == chart_id and el.get('chart'):

                return [s.get('color') for s in el['chart']['series']]

    return []


def template_series_names(chart_id):
    """Имена рядов диаграммы из макета — в порядке рядов."""
    with open(LAYOUT, encoding='utf-8') as f:
        layout = json.load(f)
    for sheet in layout['sheets']:
        for el in sheet['elements']:
            if el['id'] == chart_id and el.get('chart'):
                return [series.get('name') or '' for series in el['chart']['series']]
    return []


# Карточки листа «Сотрудничество с Россией» обнаруживаются по конвенции
# сшивки: автор называет фигуры pr_<N>_title и pr_<N>_table — сколько
# нарисовано в шаблоне, столько слотов и есть. Таблица деталей — шесть
# строк: потребность, проект, статус, российская сторона, заказчик,
# горизонт.
def _project_variants():
    """Числа карточек, под которые в шаблоне нарисованы варианты листа 3."""
    with open(LAYOUT, encoding='utf-8') as f:
        layout = json.load(f)
    return sorted(int(n) for n in (layout.get('sheet3Variants') or {}))


def _variant_cards():
    """Геометрия карточек по вариантам: слот, колонки и строки таблиц.

    Нужна автоусадке кегля: высота карточки зафиксирована раскладкой,
    и когда текст страны не влезает, кегль всей карточки ужимается."""
    with open(LAYOUT, encoding='utf-8') as f:
        layout = json.load(f)
    cards = {}
    for number, variant in (layout.get('sheet3Variants') or {}).items():
        tables = {}
        for el in variant['elements']:
            if el['id'].endswith('_table') and el.get('table'):
                rows = []
                for row in el['table']['rows']:
                    cells = []
                    for cell in row['cells']:
                        if cell.get('merged'):
                            cells.append(None)
                            continue
                        size = 16.0
                        text = []
                        for p in ((cell.get('text') or {})
                                  .get('paragraphs') or []):
                            text.append(''.join(
                                r.get('t', '') for r in (p.get('runs') or [])))
                            for r in (p.get('runs') or []):
                                if r.get('sz'):
                                    size = r['sz']
                                    break
                        cells.append({
                            'text': '\n'.join(text),
                            'size': size,
                            'span': cell.get('span') or 1,
                            'margins': cell['margins'],
                        })
                    rows.append(cells)
                tables[el['id']] = {
                    'slot': el['box'][3],
                    'cols': el['table']['cols'],
                    'rows': rows,
                }
        cards[int(number)] = tables
    return cards


PROJECT_CARD_GLYPH = 0.60  # калибровано по браузерному переносу
PROJECT_CARD_LINE = 1.2
PROJECT_CARD_MIN_SCALE = 0.6  # мельче 60% кегля карточка нечитаема


def _card_text_lines(text, per_line):
    lines = 0
    for chunk in (text or '').split('\n'):
        words = chunk.split()
        lines += 1
        length = 0
        for word in words:
            add = len(word) + (1 if length else 0)
            if length + add > per_line and length:
                lines += 1
                length = len(word)
            else:
                length += add
    return max(lines, 1)


def _card_height(card, texts, scale):
    """Высота карточки при данном масштабе кегля: текстовая модель
    выгрузок (0.53 кегля на знак, 1.2 строки)."""
    total = 0.0
    for row_index, row in enumerate(card['rows']):
        est = 0.0
        column = 0
        for cell in row:
            if cell is None:
                column += 1
                continue
            width = sum(card['cols'][column:column + cell['span']])
            column += cell['span']
            mar_t, mar_r, mar_b, mar_l = cell['margins']
            size = cell['size'] * scale
            usable = max(width - mar_l - mar_r, 10)
            per_line = max(int(usable / (size * PROJECT_CARD_GLYPH)), 1)
            text = texts.get((row_index, column - cell['span']),
                             cell['text'])
            est = max(est, _card_text_lines(text, per_line) * size
                      * PROJECT_CARD_LINE + mar_t + mar_b)
        total += est
    return total


def _card_scale(card, name, values):
    """Масштаб кегля, вписывающий тексты карточки в её слот.

    Целевая высота — 92% слота: браузерные метрики текста чуть шире
    модели, и без запаса впритык подобранный кегль резал последнюю
    строку."""
    target = card['slot'] * 0.92
    texts = {(0, 0): name}
    for index, value in enumerate(values):
        texts[(index + 1, 1)] = value
    scale = 1.0
    for _ in range(6):
        height = _card_height(card, texts, scale)
        if height <= target + 0.5:
            break
        scale = max(scale * target / height,
                    PROJECT_CARD_MIN_SCALE)
        if scale == PROJECT_CARD_MIN_SCALE:
            break
    return round(scale, 3)


def _card_row_heights(card, name, values, scale):
    """Высоты строк карточки: оценка по тексту плюс равная доля излишка
    слота. Единственный источник — эти числа рисует веб и пишут в tr/@h
    обе выгрузки, поэтому три отрисовки совпадают по строкам."""
    texts = {(0, 0): name}
    for index, value in enumerate(values):
        texts[(index + 1, 1)] = value
    estimates = []
    for row_index, row in enumerate(card['rows']):
        est = 0.0
        column = 0
        for cell in row:
            if cell is None:
                column += 1
                continue
            width = sum(card['cols'][column:column + cell['span']])
            column += cell['span']
            mar_t, mar_r, mar_b, mar_l = cell['margins']
            size = cell['size'] * scale
            usable = max(width - mar_l - mar_r, 10)
            per_line = max(int(usable / (size * PROJECT_CARD_GLYPH)), 1)
            text = texts.get((row_index, column - cell['span']),
                             cell['text'])
            est = max(est, _card_text_lines(text, per_line) * size
                      * PROJECT_CARD_LINE + mar_t + mar_b)
        estimates.append(est)
    extra = max(card['slot'] - sum(estimates), 0) / max(len(estimates), 1)
    return [round(est + extra, 1) for est in estimates]


PROJECT_VARIANTS = _project_variants()
PROJECT_CARDS = _variant_cards()
PROJECT_MAX = PROJECT_VARIANTS[-1] if PROJECT_VARIANTS else 0
PROJECT_TITLE_IDS = [f'p3-pr_{n}_title' for n in range(1, PROJECT_MAX + 1)]
PROJECT_TABLE_IDS = [f'p3-pr_{n}_table' for n in range(1, PROJECT_MAX + 1)]
PROJECT_TABLE_ROWS = 6

# Комментарии блока «Продовольствие и вода»: food_comment — под графиком
# калорийности, water_comment — под графиком доступа к воде. Обе фигуры
# переименованы автором в Области выделения по конвенции сшивки
# «имя фигуры = имя колонки». Кегль фиксирован и под рамку не ужимается —
# бюджет знаков держится на стороне данных (см. КАРТА_СШИВКИ.md).
# 12 px листа = 9 pt в PowerPoint, как и стоит в шаблоне.
FOOD_COMMENT_ID = 'p2-food_comment'
WATER_COMMENT_ID = 'p2-water_comment'
FOOD_COMMENT_FONT = 12.0


def build_food_comments(record, food_box, water_box):
    text = {}
    for ident, column, box in (
        (FOOD_COMMENT_ID, 'food_comment', food_box),
        (WATER_COMMENT_ID, 'water_comment', water_box),
    ):
        value = _project_value(record, column)
        if not value:
            text[ident] = [['']]
            continue
        text[ident] = [style_runs([value], FOOD_COMMENT_FONT)]
    return text


# Список «Проекты России в …» на втором листе: заголовок с названием
# страны в предложном падеже и буллиты из pr_ru_N со ссылкой на первом
# глаголе. Субъект до глагола набирается жирным, как в шаблоне.
RU_PROJECTS_ID = 'p2-pr_ru_list'
# слотов проектов в таблице: pr_ru_1..pr_ru_8 (последние три добавлены
# 2026-09-18, ссылок _link у них нет)
RU_PROJECTS_COUNT = 8
# Кегль обоих списков проектов фиксирован: читаемость важнее вместимости,
# поэтому под длинный текст он больше не ужимается — бюджет знаков держится
# на стороне данных (см. КАРТА_СШИВКИ.md).
# ВНИМАНИЕ: кегль здесь в пикселях листа, а PowerPoint показывает пункты —
# Основной текст: 8 pt = 10,67 px; заголовок: 9 pt = 12 px.
RU_PROJECTS_FONT = 10.67
RU_PROJECTS_TITLE_FONT = 12.0
COUNTRY_IN = {
    'DZA': 'в Алжире', 'AGO': 'в Анголе', 'BEN': 'в Бенине',
    'BWA': 'в Ботсване', 'BFA': 'в Буркина-Фасо', 'BDI': 'в Бурунди',
    'CPV': 'в Кабо-Верде', 'CMR': 'в Камеруне', 'CAF': 'в ЦАР',
    'TCD': 'в Чаде', 'COM': 'на Коморах', 'COD': 'в ДР Конго',
    'COG': 'в Республике Конго', 'CIV': 'в Кот-д’Ивуаре',
    'DJI': 'в Джибути', 'EGY': 'в Египте',
    'GNQ': 'в Экваториальной Гвинее', 'ERI': 'в Эритрее',
    'SWZ': 'в Эсватини', 'ETH': 'в Эфиопии', 'GAB': 'в Габоне',
    'GMB': 'в Гамбии', 'GHA': 'в Гане', 'GIN': 'в Гвинее',
    'GNB': 'в Гвинее-Бисау', 'KEN': 'в Кении', 'LSO': 'в Лесото',
    'LBR': 'в Либерии', 'LBY': 'в Ливии', 'MDG': 'в Мадагаскаре',
    'MWI': 'в Малави', 'MLI': 'в Мали', 'MRT': 'в Мавритании',
    'MUS': 'на Маврикии', 'MAR': 'в Марокко', 'MOZ': 'в Мозамбике',
    'NAM': 'в Намибии', 'NER': 'в Нигере', 'NGA': 'в Нигерии',
    'RWA': 'в Руанде', 'SEN': 'в Сенегале',
    'SYC': 'на Сейшелах', 'SLE': 'в Сьерра-Леоне',
    'SOM': 'в Сомали', 'ZAF': 'в ЮАР', 'SSD': 'в Южном Судане',
    'SDN': 'в Судане', 'STP': 'в Сан-Томе и Принсипи',
    'TZA': 'в Танзании', 'TGO': 'в Того', 'TUN': 'в Тунисе',
    'UGA': 'в Уганде', 'ZMB': 'в Замбии', 'ZWE': 'в Зимбабве',
}


def _project_value(record, column):
    raw = record.get(column)
    value = '' if is_missing(raw) else str(raw).strip()
    # маркер списка рисует шаблон: «•» из ячейки давал бы второй подряд
    value = value.lstrip('•').lstrip('-').strip() if value[:1] in ('•',) else value
    return '' if value in ('0', '0.0', '-', '—') else value


_PROJECT_GEOMETRY = None


def project_geometry():
    """Шаблонные рамки карточек листа 3 и ширины колонок их таблиц —
    по ним считается перестановка карточек, когда проектов меньше шести."""
    global _PROJECT_GEOMETRY
    if _PROJECT_GEOMETRY is None:
        with open(LAYOUT, encoding='utf-8') as f:
            layout = json.load(f)
        titles, tables, cols = {}, {}, {}
        for sheet in layout['sheets']:
            for el in sheet['elements']:
                if el['id'] in PROJECT_TITLE_IDS:
                    titles[el['id']] = el['box']
                if el['id'] in PROJECT_TABLE_IDS:
                    tables[el['id']] = el['box']
                    cols[el['id']] = (el.get('table') or {}).get('cols') or []
        _PROJECT_GEOMETRY = {'titles': titles, 'tables': tables, 'cols': cols}
    return _PROJECT_GEOMETRY


def build_projects(record):
    """Карточки «Сотрудничество с Россией» из колонок pr_N_*.

    Раскладку листа 3 рисует автор: в шаблоне по варианту на каждое
    число карточек (слайды с третьего и далее). Здесь выбирается
    ближайший вариант, вмещающий проекты страны, — его номер уходит
    в content['sheet3'], по нему веб и выгрузки берут нужный слайд.

    Карточка нового образца: снаружи только номер «Проект N.», название
    проекта — первая (слитая) строка таблицы, шесть блоков — следующие
    строки. Лишние карточки выбранного варианта снимаются с листа;
    без единого проекта лист остаётся каркасом-заглушкой."""
    text = {}
    tables = {}
    hidden = []

    cards = []
    for title_id, table_id in zip(PROJECT_TITLE_IDS, PROJECT_TABLE_IDS):
        # номер проекта — из имени фигуры, а не из позиции: так карта
        # колонок не съезжает, даже если в шаблоне пропущен номер
        index = int(re.search(r'pr_(\d+)_title$', title_id).group(1))
        title = _project_value(record, f'pr_{index}_title')
        blocks = [
            _project_value(record, f'pr_{index}_block_{block}')
            for block in range(1, PROJECT_TABLE_ROWS + 1)
        ]
        # в данных pr_N_title хранит номер и название вместе — номерной
        # префикс отрезается, он живёт в отдельном заголовке карточки
        name = re.sub(r'^\s*Проект\s*\d+\s*\.?\s*', '', title or '')
        cards.append((index, title_id, table_id, name if title else '', blocks))

    filled = [card for card in cards if card[3] or any(card[4])]
    count = len(filled)

    # ближайший нарисованный вариант, вмещающий все проекты страны;
    # проектов больше максимума — показываются первые PROJECT_MAX
    chosen = next((n for n in PROJECT_VARIANTS if n >= count),
                  PROJECT_MAX or 0)

    # заполненные проекты занимают слоты варианта подряд — даже если
    # в данных нумерация с дырками, на листе карточки идут без пропусков
    for position in range(1, chosen + 1):
        title_id = f'p3-pr_{position}_title'
        table_id = f'p3-pr_{position}_table'
        text[title_id] = [[f'Проект {position}.']]
        if position <= count:
            name, blocks = filled[position - 1][3], filled[position - 1][4]
            tables[table_id] = {'name': name, 'values': blocks}
            # высота карточки — приоритет: текст, не влезающий в слот,
            # ужимается кеглем (единым для всей карточки), а высоты строк
            # считаются здесь один раз и одними числами уходят в веб
            # и обе выгрузки
            card = PROJECT_CARDS.get(chosen, {}).get(table_id)
            if card:
                scale = _card_scale(card, name, blocks)
                if scale < 1:
                    tables[table_id]['scale'] = scale
                tables[table_id]['rowHeights'] = _card_row_heights(
                    card, name, blocks, scale)
        else:
            tables[table_id] = {'name': '',
                                'values': [''] * PROJECT_TABLE_ROWS}
            # у страны с проектами лишние карточки варианта снимаются
            # с листа; каркас-заглушка (без единого проекта) остаётся
            if count:
                hidden.append(title_id)
                hidden.append(table_id)
    return text, tables, {}, hidden, chosen


# Ключевые инвестпроекты в блоке «Ресурсы» (лист 1): абзацы из inv_pr_N,
# ссылка inv_pr_N_link — на первом глаголе, как в тезисах роста. Стиль
# простой (без жирного субъекта), кегль ужимается под рамку блока при
# длинном списке; заголовок «Ключевые инвестпроекты» — разметка.
INVEST_PROJECTS_ID = 'p1-inv_pr_list'
INVEST_PROJECTS_FONT = 9.0

_TEMPLATE_PARAGRAPH_COUNTS = None


def _template_paragraph_count(ident):
    """Число абзацев элемента в шаблоне: списки проектов добиваются
    пустыми абзацами до него, иначе лишние шаблонные абзацы Мадагаскара
    оставались бы под подставленным текстом."""
    global _TEMPLATE_PARAGRAPH_COUNTS
    if _TEMPLATE_PARAGRAPH_COUNTS is None:
        with open(LAYOUT, encoding='utf-8') as f:
            layout = json.load(f)
        _TEMPLATE_PARAGRAPH_COUNTS = {}
        for sheet in layout['sheets']:
            for el in sheet['elements']:
                _TEMPLATE_PARAGRAPH_COUNTS[el['id']] = len(
                    (el.get('text') or {}).get('paragraphs') or []
                )
    return _TEMPLATE_PARAGRAPH_COUNTS.get(ident, 0)


def _pad_paragraphs(ident, paragraphs):
    while len(paragraphs) < _template_paragraph_count(ident):
        paragraphs.append([''])
    return paragraphs


# Кегль списка инвестпроектов: тексты по странам расходятся вдвое, а рамка
# одна. Пока текст влезает — шаблонный INVEST_PROJECTS_FONT, иначе меньше,
# по площадной модели, как у описания энергосектора. Плотность снята
# с браузерной вёрстки всех 54 стран (21.09.2026: 0,64–0,78 при кегле 9 px,
# до 0,82 на подобранном мельче — там перенос строк съедает больше места)
# и взята с запасом — список не должен вылезать из рамки. С маркерами
# в шаблоне (22.09.2026) ширина берётся за вычетом отступа под маркер;
# проверено на всех 54 странах: запас до низа рамки не меньше 14,9 px.
INVEST_PROJECTS_DENSITY = 0.86
INVEST_PROJECTS_MIN = 6.67   # 5 pt — мельче список нечитаем


def bullet_indent(ident):
    """Отступ текста под маркер списка в шаблоне, px: на него строка
    абзаца уже рамки. Без маркера — 0."""
    el = layout_element(ident)
    paragraphs = ((el or {}).get('text') or {}).get('paragraphs') or []
    if not paragraphs or not paragraphs[0].get('bullet'):
        return 0
    return paragraphs[0].get('marginLeft') or 0


def invest_projects_font_size(lines, box):
    """Кегль списка инвестпроектов под рамку блока.

    Пустые абзацы, которыми список добивается до шаблонного числа, тоже
    занимают строку — считаются вместе с остальными. Строка уже рамки на
    поля надписи и на отступ под маркер."""
    _, _, width, height = box
    width -= 19.2 + bullet_indent(INVEST_PROJECTS_ID)
    paragraphs = max(len(lines), _template_paragraph_count(INVEST_PROJECTS_ID))
    length = sum(len(line) for line in lines) + paragraphs * TEXT_TAIL
    size = math.sqrt(
        width * (height - 2) / (INVEST_PROJECTS_DENSITY * length)
    )
    return round(min(INVEST_PROJECTS_FONT, max(INVEST_PROJECTS_MIN, size)), 2)


def build_invest_projects(record, box):
    """Список инвестпроектов страны в блоке «Ресурсы»."""
    items = []
    for index in range(1, 6):
        value = _project_value(record, f'inv_pr_{index}')
        if not value:
            continue
        href = record.get(f'inv_pr_{index}_link')
        href = '' if is_missing(href) else str(href).strip()
        items.append((value, href))
    if not items:
        return {INVEST_PROJECTS_ID: _pad_paragraphs(INVEST_PROJECTS_ID, [['']])}

    # стиль прогонов задаётся явно: в шаблоне ссылки расставлены руками
    # по разным словам, и их подчёркивание наследовалось бы текстом
    plain = {'u': False, 'color': '#000000'}
    size = invest_projects_font_size(
        [part.strip() for value, _ in items for part in value.split('\n') if part.strip()],
        box,
    )
    paragraphs = []
    for value, href in items:
        # перенос строки внутри ячейки — отдельный абзац; ссылка ставится
        # на первый глагол первой строки
        for line_index, line in enumerate(
                part.strip() for part in value.split('\n') if part.strip()):
            parts = [line]
            if line_index == 0 \
                    and href.lower().startswith(('http://', 'https://')):
                parts = linked_first_verb(line, href)
            if len(parts) == 3:
                before, verb, after = parts
                parts = ([{'t': before, **plain}] if before else []) \
                    + [verb, {'t': after, **plain}]
            else:
                parts = [{'t': parts[0], **plain}]
            paragraphs.append(style_runs(parts, size))
    return {INVEST_PROJECTS_ID: _pad_paragraphs(INVEST_PROJECTS_ID, paragraphs)}


def build_ru_projects(record, code, box):
    """Список «Проекты России в …» на втором листе."""
    items = []
    for index in range(1, RU_PROJECTS_COUNT + 1):
        value = _project_value(record, f'pr_ru_{index}')
        if not value:
            continue
        href = record.get(f'pr_ru_{index}_link')
        href = '' if is_missing(href) else str(href).strip()
        items.append((value, href))
    if not items:
        return {RU_PROJECTS_ID: _pad_paragraphs(RU_PROJECTS_ID, [['']])}

    title = f'Проекты России {COUNTRY_IN.get(code, "в стране")}:'
    # Фиксированный кегль основного текста — 8 pt, как в шаблоне.
    size = RU_PROJECTS_FONT
    # стиль прогонов задаётся явно: в шаблоне ссылка растянута на весь
    # абзац, и унаследованное подчёркивание расползалось за глагол
    # жирность снимается явно: шаблонный прогон жирный, и весь список
    # тяжелел, хотя это перечисление, а не заголовки
    plain = {'u': False, 'b': False, 'color': '#000000'}
    paragraphs = [style_runs([title], RU_PROJECTS_TITLE_FONT)]
    for value, href in items:
        parts = linked_first_verb(value, href) \
            if href.lower().startswith(('http://', 'https://')) else [value]
        if len(parts) == 3:
            before, verb, after = parts
            parts = ([{'t': before, **plain}] if before else []) \
                + [verb, {'t': after, **plain}]
        else:
            parts = [{'t': parts[0], **plain}]
        paragraphs.append(style_runs(parts, size))
    return {RU_PROJECTS_ID: _pad_paragraphs(RU_PROJECTS_ID, paragraphs)}


def chart_series_palette(chart_id):
    """Цвета рядов диаграммы из макета по именам рядов: у статусов путей
    цвет закреплён за статусом, а не за местом ряда."""
    with open(LAYOUT, encoding='utf-8') as f:
        layout = json.load(f)
    for sheet in layout['sheets']:
        for el in sheet['elements']:
            if el['id'] == chart_id and el.get('chart'):
                return {
                    series.get('name'): series.get('color')
                    for series in el['chart']['series']
                }
    return {}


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


def is_missing(value):

    """Пустая ячейка или Excel-ошибка не должны оставлять данные шаблона."""

    if value is None or value == '':

        return True

    return isinstance(value, str) and value.strip().startswith('#')


def read_table():
    """Строки таблицы по названию страны в варианте МВФ."""
    wb = openpyxl.load_workbook(SOURCE, read_only=True, data_only=True)
    ws = wb.worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    wb.close()

    header = [str(c).strip() if c is not None else '' for c in rows[0]]
    # В таблице колонки значений подписаны так же, как колонки названий
    # («exp_ru_name_1» дважды): второе вхождение читаем как «_value_»,
    # иначе значения теряются. Саму таблицу не трогаем.
    seen = set()
    keys = []
    for name in header:
        key = name
        if name in seen and '_name_' in name:
            key = name.replace('_name_', '_value_')
        seen.add(name)
        keys.append(key)
    header = keys

    # Колонок «year» несколько — своя у воды и у каждого показателя
    # образования, и в словаре страны они затирали бы друг друга.
    # Ключ собирается из соседнего слева заголовка:
    # «water_world year», «School enrollment, primary (% gross) year».
    header = [
        f'{header[index - 1]} year' if name == 'year' and index else name
        for index, name in enumerate(header)
    ]

    table = {}
    for row in rows[1:]:
        record = dict(zip(header, row))
        name = record.get('name_IMF')
        if name:
            table[str(name).strip()] = record
    return table


def style_runs(runs, size):

    """Добавить размер шрифта к строковым и ссылочным прогонам."""

    styled = []

    for run in runs:

        if isinstance(run, dict):

            styled.append({**run, 'sz': size})

        else:

            styled.append({'t': str(run), 'sz': size})

    return styled


def template_text(ident):
    """Текст блока из макета — абзацами и прогонами, как в шаблоне.

    Нужен для подписей, одинаковых у всех стран: в шаблоне они авторские,
    поэтому без явной подстановки блок у остальных стран пустеет.
    """
    def runs_of(el):
        paragraphs = ((el.get('text') or {}).get('paragraphs') or [])
        return [
            [run.get('t', '') for run in paragraph.get('runs') or []]
            for paragraph in paragraphs
        ] or None

    el = layout_element(ident)
    return runs_of(el) if el else None


def to_share(value):
    """Процент из таблицы → доля для диаграммы. Пустая клетка — разрыв ряда."""
    if value is None or value == '':
        return None
    try:
        return round(float(value) / 100.0, 6)
    except (TypeError, ValueError):
        return None


def trade_year(record):
    """Год торговли из колонки date; если её нет — год шаблона."""
    raw = record.get('date')
    if is_missing(raw):
        return TRADE_YEAR
    if isinstance(raw, datetime.datetime):
        return str(raw.year)
    return str(raw).strip().split('.')[-1]


def energy_font_size(parts, box):
    """Кегль, при котором описание сектора умещается в свой блок.

    Тексты по странам расходятся втрое (900–2700 знаков), а блок один и тот
    же, поэтому кегль считается от площади. Плотность — знаков на площадь
    кегля в квадрате — снята с готовой вёрстки: перенос по словам и отбивка
    абзацев съедают больше места, чем даёт произведение ширины знака на
    межстрочный интервал. Неполная строка в конце абзаца учитывается
    добавкой в TEXT_TAIL знаков.
    """
    _, _, width, height = box
    length = sum(len(part) for part in parts) + len(parts) * TEXT_TAIL
    if not length:
        return ENERGY_TEXT_MAX_SIZE
    size = math.sqrt((width - BULLET_MARGIN) * height / (TEXT_DENSITY * length))
    return round(min(ENERGY_TEXT_MAX_SIZE, max(ENERGY_TEXT_MIN_SIZE, size)), 2)


def format_cagr(value):
    """Формат CAGR совпадает с Excel: 0.0, но с русской запятой и знаком %."""
    if is_missing(value):
        return None
    try:
        return f'{float(value):.1f}'.replace('.', ',') + '%'
    except (TypeError, ValueError):
        return None


def format_header_value(value, rule, suffix=''):
    """Показатель шапки по правилу точности из HEADER_VALUES.

    Половина округляется вверх, как в Excel: у Python round() правило
    «к чётному», и доступ к э/э 42,5% превращался в «42%» вместо «43%».
    """
    size = abs(value)
    digits = next(d for threshold, d in rule if size >= threshold)
    rounded = decimal.Decimal(str(value)).quantize(
        decimal.Decimal(1).scaleb(-digits), rounding=decimal.ROUND_HALF_UP
    )
    return f'{rounded:.{digits}f}'.replace('.', ',') + suffix


def growth_font_size(*parts):

    """Уместить длинные тезисы в фиксированный блок, не меняя его геометрию."""

    length = sum(len(str(part or '')) for part in parts)

    if length <= 380:

        return 12.0  # 9 pt — размер шаблона Мадагаскара

    return round(max(9.33, 12.0 * 380 / length), 2)  # минимум 7 pt


def first_verb(text):
    """Первый глагол тезиса: существительные с теми же окончаниями пропускаем."""
    for match in VERB.finditer(text):
        if match.group(0).lower() not in NOT_VERB:
            return match
    return None


def linked_first_verb(text, href):
    """Разделить тезис на прогоны и навесить ссылку только на первый глагол."""
    text = str(text or '').strip()
    match = first_verb(text)
    if match is None:
        return [text]

    linked = {'t': match.group(0), 'u': True, 'color': LINK_COLOR}
    href = str(href or '').strip()
    if href.lower().startswith(('http://', 'https://')):
        linked['href'] = href
    return [text[:match.start()], linked, text[match.end():]]


def note_points(value):
    """Ячейка агентства → список пунктов. «0» в таблице значит «нет оценки»."""
    if is_missing(value):
        return []
    text = str(value).strip()
    if text in ('0', '-', '—'):
        return []
    points = []
    for line in text.replace('\r', '\n').split('\n'):
        point = line.strip().lstrip('•').strip(' -–—\t')
        if point:
            points.append(point)
    return points


def split_rank_runs(value, count, total=RANK_TOTAL):
    """Заменить только место страны, знаменатель — число стран в брифе."""
    rank = str(int(float(value)))
    if count >= 2:
        return [rank, f'/{total}']
    return [f'{rank}/{total}']


def split_runs(text, count):
    """Разложить число по прогонам шаблона: «16,4» → ['16', ',', '4'].""" 
    if count >= 3 and ',' in text:
        whole, _, fraction = text.partition(',')
        return [whole, ',', fraction]
    return [text]


def split_year_runs(value, count):
    """Год с суффиксом «г.», сохраняя число прогонов исходного шаблона."""
    year = str(int(float(value)))
    if count >= 4:
        return [year[:-1], year[-1], ' ', 'г.']
    if count >= 2:
        return [f'{year} ', 'г.']
    return [f'{year} г.']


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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--only', help='коды стран через запятую')
    args = parser.parse_args()

    table = read_table()
    runs = first_paragraph_runs()
    energy_box = element_box(ENERGY_TEXT_ID) or [0, 0, 251.4, 213.3]
    ru_projects_box = element_box(RU_PROJECTS_ID) or [0, 0, 294.1, 124.9]
    invest_projects_box = element_box(INVEST_PROJECTS_ID) \
        or [0, 0, 392.5, 223.0]
    food_comment_box = element_box(FOOD_COMMENT_ID) or [0, 0, 278.7, 96.9]
    water_comment_box = element_box(WATER_COMMENT_ID) or [0, 0, 231.4, 82.4]
    generation_colors = chart_series_colors(GENERATION_CHART_ID)
    rail_usage_palette = chart_series_palette(RAIL_USAGE_CHART_ID)
    rail_status_palette = chart_series_palette(RAIL_STATUS_CHART_ID)
    investors_untranslated = set()
    # у графиков торговли своё число рядов: экспорт в шаблоне на один ряд
    # короче импорта, и лишний партнёр уходит в «Прочие»
    # Палитра партнёров берётся у графика импорта — там рядов больше;
    # пятый цвет заменён на светлый по просьбе к вёрстке листа.
    import_colors = chart_series_colors(TRADE_CHARTS['import'][0])
    trade_palette = import_colors[:TRADE_FLOW_PARTNERS]
    if len(trade_palette) > 4:
        trade_palette[4] = TRADE_FIFTH_COLOR
    trade_others_color = import_colors[-1] if import_colors else None
    trade_rows = {
        side: len(chart_series_colors(chart_id))
        for side, (chart_id, _) in TRADE_CHARTS.items()
    }
    with open(LIST, encoding='utf-8') as f:
        countries = json.load(f)
    # наибольшая доля переводов в ВВП среди стран Африки — для заголовка
    rem_values = []
    for record in table.values():
        try:
            rem_values.append(float(record.get('rem_value')))
        except (TypeError, ValueError):
            pass
    rem_top = max(rem_values) if rem_values else None

    wanted = set(args.only.split(',')) if args.only else None
    written, skipped = [], []
    gdp_written = treemap_written = treemap_with_data = 0
    notes = {}

    for country in countries:
        record = table.get(country['nameImf'])
        # заметки собираются по всем странам, даже когда пересобирается одна:
        # иначе справочник обеднеет до выбранной страны
        country_notes = build_notes(record or {})
        if country_notes:
            notes[country['code']] = country_notes

        if wanted and country['code'] not in wanted:
            continue

        # свой лист 1 страны (слайд с меткой sheet1_<ISO>): рамки и тексты
        # шаблона для листа 1 берутся с него, тексты подгоняются под него
        variant = SHEET1_VARIANTS.get(country['code'])
        VARIANT_ELEMENTS.clear()
        VARIANT_ELEMENTS.update(variant or {})
        country_energy_box = element_box(ENERGY_TEXT_ID) or energy_box
        country_invest_box = element_box(INVEST_PROJECTS_ID) \
            or invest_projects_box

        gdp_chart = build_gdp_chart(record, country['name']) if record else None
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
        res_comment_text, res_comment_hidden = build_res_comment(record or {})
        text.update(res_comment_text)
        text.update(build_energy(record or {}, runs))
        text.update(build_digital(record or {}, runs))
        text.update(build_digital_extra(record or {}, runs))
        agro_text, agro_chart = build_agro(
            record or {}, 1000 if country['code'] in AGRO_THOUSANDS else 1
        )
        text.update(agro_text)
        charts[AGRO_CHART_ID] = agro_chart
        # подпись блока — с годом данных страны и её единицами
        text.update(build_agro_caption(record or {}, country['code']))
        # год скорости ШПД снова статичный текст шаблона: прежние импорты
        # записывали его в страну, и след надо вычистить, иначе пустое
        # значение перекрыло бы «2026 г.» из шаблона
        text.pop('p2-TextBox 3705', None)
        text.update(build_airports(record or {}, country['code']))
        text.update(build_ports(record or {}))
        text.update(build_education(record or {}))
        text.update(build_health(record or {}, runs))
        rail_text, rail_charts, rail_boxes, rail_hidden = build_rail(
            record or {}, country['code'], country['name'],
            rail_usage_palette, rail_status_palette,
        )
        # контент страны копится в её файле, поэтому следы прежнего пустого
        # блока (снятые подписи, поднятое примечание, скрытые диаграммы)
        # сначала вычищаются — иначе страна, получившая данные, оставалась
        # бы без подписей к полосам (так было с Египтом)
        for ident in RAIL_CAPTION_IDS:
            text.pop(ident, None)
        content.setdefault('boxes', {}).pop(RAIL_NOTE_ID, None)
        text.update(rail_text)
        charts.update(rail_charts)
        # лист 3: карточки проектов — из базы (pr_N_title и pr_N_block_*),
        # у всех стран, включая страну шаблона; без проекта — «Проект N.»
        # с пустой таблицей. Таблицы и рамки собираются с нуля каждый
        # импорт: следы прежней перестановки карточек вычищаются.
        project_text, project_tables, project_boxes, project_hidden, \
            sheet3_variant = build_projects(record or {})
        text.update(project_text)
        content['tables'] = project_tables
        # номер варианта листа 3 — по нему веб и выгрузки берут слайд
        # с нужным числом карточек
        content['sheet3'] = sheet3_variant
        for ident in PROJECT_TITLE_IDS + PROJECT_TABLE_IDS:
            content.setdefault('boxes', {}).pop(ident, None)
        content['boxes'].update(project_boxes)
        # лист 2: список «Проекты России в …» из pr_ru_N со ссылками
        text.update(build_ru_projects(
            record or {}, country['code'], ru_projects_box
        ))
        # лист 1: «Ключевые инвестпроекты» в блоке «Ресурсы» из inv_pr_N
        text.update(build_invest_projects(record or {}, country_invest_box))
        # лист 2: комментарии под графиками еды и воды
        text.update(build_food_comments(
            record or {}, food_comment_box, water_comment_box
        ))
        # следы старых имён комментариев (до переименования фигур автором)
        text.pop('p2-TextBox 111', None)
        text.pop('p2-TextBox 67', None)
        # лист 2: альтернатива блоку «Порты» для стран без выхода к морю.
        # Контент страны копится в её файле, поэтому следы альтернативных
        # блоков (тексты и сдвинутые рамки) сначала вычищаются: страна,
        # сменившая isSea/areIslands, не должна тащить старую разметку
        for ident, _, _ in PORTS_ALT_ELEMENTS + RAILS_ALT_ELEMENTS:
            text.pop(ident, None)
            content.setdefault('boxes', {}).pop(ident, None)
        ports_alt_text, ports_alt_boxes, ports_alt_hidden = \
            build_ports_alt(record or {})
        text.update(ports_alt_text)
        content.setdefault('boxes', {}).update(ports_alt_boxes)
        # лист 2: «Межостровная связанность» вместо «Железных дорог»
        # у островных государств
        rails_alt_text, rails_alt_boxes, rails_alt_hidden = \
            build_rails_alt(record or {})
        text.update(rails_alt_text)
        content.setdefault('boxes', {}).update(rails_alt_boxes)
        # рамки и скрытые блоки — переопределения разметки из данных страны
        content.setdefault('boxes', {}).update(rail_boxes)
        # список скрытых блоков собирается импортом с нуля: устаревшие
        # записи из прежних прогонов не переживают перегенерацию
        content['hidden'] = sorted(
            set(rail_hidden) | set(HIDDEN_EVERYWHERE) | set(project_hidden)
            | set(ports_alt_hidden) | set(rails_alt_hidden)
            | set(res_comment_hidden)
        )
        text.update(build_energy_text(record or {}, country_energy_box))
        # след бывшей энергетической колонки: её id теперь носит подпись
        # «Источник: FAO» в сельском хозяйстве, пустота из старых импортов
        # затирала бы её
        text.pop(ENERGY_PARKED_ID, None)
        text.pop(GENERATION_TITLE_ID, None)
        text.update(build_generation_title(record or {}))
        text.update(build_growth_bullets(record or {}))
        politics = build_politics(record or {})
        if politics:
            text.update(politics)
        territory = build_territory(record or {})
        if territory:
            text.update(territory)
            text.update(TERRITORY_NOTE)
        text.update(build_debt_caption(record or {}))
        text.update(DEBT_NOTE)
        charts[DEBT_TREEMAP_ID] = build_debt_treemap(record or {})
        text.update(build_debt_source(record or {}))

        # прежний график торговли убран из шаблона — ключ не должен пережить
        # перегенерацию, иначе останется висеть в файле страны
        charts.pop(TRADE_LEGACY_CHART_ID, None)
        for side, (chart_id, totals_id) in TRADE_CHARTS.items():
            flow, numbers = build_trade_flow(
                record or {}, side,
                trade_partner_colors(record or {}, trade_palette),
                trade_others_color, trade_rows[side],
            )
            if flow:
                charts[chart_id] = flow
                text[totals_id] = numbers
            else:
                charts.pop(chart_id, None)
                text.pop(totals_id, None)
        # подписи над графиками появляются только вместе с самими графиками
        for ident, title in TRADE_TITLES.items():
            text.pop(ident, None)
        for ident, _ in TRADE_SUBTITLES.values():
            text.pop(ident, None)
            text.pop(TRADE_SUBTITLE_FALLBACK.get(ident, ident), None)
        if any(charts.get(chart_id) for chart_id, _ in TRADE_CHARTS.values()):
            year = trade_year(record or {})
            text.update({
                ident: [[title.format(year=year)]]
                for ident, title in TRADE_TITLES.items()
            })
            text.update(TRADE_NOTE)
            text.update(build_trade_subtitles(record or {}))
        investors = build_investors(record or {}, investors_untranslated)
        text.pop(INVESTORS_TITLE_ID, None)
        if investors:
            charts[INVESTORS_CHART_ID] = investors
            text.update(INVESTORS_CAPTION)
            text.update(
                build_investors_title(record or {}, investors_untranslated) or {}
            )
        else:
            charts.pop(INVESTORS_CHART_ID, None)

        tourism = build_tourism(record or {})
        # следы прежних прогонов (текст и сдвинутая рамка альтернативы)
        # вычищаются, как у ports_alt: примечание собирается с нуля
        for ident in (TOURISM_NOTE_ID, *TOURISM_NOTE_ALTERNATIVES.values()):
            text.pop(ident, None)
            content.setdefault('boxes', {}).pop(ident, None)
        text.pop(TOURISM_TOTAL_ID, None)
        text.pop(TOURISM_TITLE_ID, None)
        note_text, note_boxes, note_hidden = build_tourism_note(
            country['code'], bool(tourism)
        )
        text.update(note_text)
        content['boxes'].update(note_boxes)
        # список скрытых блоков уже собран выше с нуля — дополняется
        content['hidden'] = sorted(set(content['hidden']) | set(note_hidden))

        # Блоки целиком: родной или свой блок страны (у Либерии — текст вместо
        # «Туризма», у Южного Судана, Бурунди, Руанды — вместо «Железных
        # дорог»). Следы прежних прогонов вычищаются.
        for block in BLOCK_ALTERNATIVES:
            for elements in BLOCK_ALT_ELEMENTS[block].values():
                for ident, _, _ in elements:
                    text.pop(ident, None)
                    content.setdefault('boxes', {}).pop(ident, None)
            alt_text, alt_boxes, alt_hidden = build_block_alt(block, country['code'])
            text.update(alt_text)
            content['boxes'].update(alt_boxes)
            content['hidden'] = sorted(set(content['hidden']) | set(alt_hidden))

        # Денежные переводы — только на своём листе 1 страны с этим блоком.
        # Следы прежних прогонов вычищаются: блок собирается с нуля.
        for ident in (REM_TITLE_ID, REM_INFO_ID):
            text.pop(ident, None)
        charts.pop(REM_CHART_ID, None)
        if REM_CHART_ID in VARIANT_ELEMENTS:
            rem_chart = build_rem_chart(record or {})
            # без данных диаграмма снимается явно: цифры шаблона — чужие
            charts[REM_CHART_ID] = rem_chart
            if rem_chart:
                text.update(build_rem_title(record or {}, rem_top))
                rem_info = template_text(REM_INFO_ID)
                if rem_info:
                    text[REM_INFO_ID] = rem_info
        # фигуры общего листа 1, которых нет на своём листе страны, ей не
        # применимы: снимаются и не считаются дырами в заполненности.
        # Метка sheet1_<ISO> лежит на слайде за краем — в выгрузку не идёт.
        if variant:
            content['hidden'] = sorted(
                set(content['hidden']) | (SHEET1_IDS - set(variant))
                | {f'p1-sheet1_{country["code"]}'}
            )
        if tourism:
            charts[TOURISM_CHART_ID] = tourism
            text.update(build_tourism_title(record or {}) or {})
        else:
            charts.pop(TOURISM_CHART_ID, None)
        # плашка «Всего» живёт своей колонкой: она бывает и без разбивки
        # по странам прибытия
        text.update(build_tourism_total(record or {}) or {})
        text.update(build_tourism_kpi(record or {}))

        water = build_water(record or {}, country['name'])
        text.pop(WATER_CAPTION_ID, None)
        text.pop(WATER_TITLE_ID, None)
        if water:
            charts[WATER_CHART_ID] = water
            text.update(build_water_caption(record or {}) or {})
            text.update(build_water_title(record or {}) or {})
        else:
            charts.pop(WATER_CHART_ID, None)

        population = build_population(record or {})
        if population:
            charts[POPULATION_CHART_ID] = population
        else:
            charts.pop(POPULATION_CHART_ID, None)

        for chart_id, columns in RU_TRADE.items():
            ru_trade, unit = build_ru_trade(record or {}, columns)
            text.pop(columns['caption'], None)
            if ru_trade:
                charts[chart_id] = ru_trade
                text[columns['caption']] = [[columns['title'].format(
                    unit=unit, year=RU_TRADE_YEAR
                )]]
            else:
                charts.pop(chart_id, None)

        food = build_food(record or {}, country['name'])
        for ident in (FOOD_AFRICA_TOTAL_ID, FOOD_COUNTRY_TOTAL_ID):
            text.pop(ident, None)
        text.pop(FOOD_TITLE_ID, None)
        text.pop(FOOD_CAPTION_ID, None)
        if food:
            charts[FOOD_CHART_ID] = food
            text.update(build_food_totals(record or {}))
            text.update(build_food_title(record or {}) or {})
            # подпись из шаблона, год — из food_year страны
            text.update(build_food_caption(record or {}))
        else:
            charts.pop(FOOD_CHART_ID, None)

        generation = build_generation(
            record or {}, country['name'], generation_colors
        )
        if generation:
            charts[GENERATION_CHART_ID] = generation
        else:
            charts.pop(GENERATION_CHART_ID, None)

        roads, roads_km = build_roads(record or {})
        if roads:
            charts[ROADS_CHART_ID] = roads
        else:
            charts.pop(ROADS_CHART_ID, None)
        text.update(roads_km)
        for ident in (INTRO_TITLE_ID, INTRO_TEXT_ID):
            text.pop(ident, None)
        text.update(build_intro(record or {}, country['name']))

        resources_chart, resources_text = build_resources(record or {})
        text.update(resources_text)
        text.pop(RESOURCE_CAPTION_ID, None)
        if resources_chart:
            charts[RESOURCE_CHART_ID] = resources_chart
            resource_caption = template_text(RESOURCE_CAPTION_ID)
            if resource_caption:
                text[RESOURCE_CAPTION_ID] = resource_caption
        if gdp_chart:
            charts[GDP_CHART_ID] = gdp_chart
            gdp_written += 1
        elif country['code'] == TEMPLATE_COUNTRY:
            charts.pop(GDP_CHART_ID, None)
        else:
            # без данных диаграмма снимается явно: чужие цифры шаблона
            # под названием страны недопустимы
            charts[GDP_CHART_ID] = None
        if treemap:
            charts[TREEMAP_CHART_ID] = treemap
            treemap_written += 1
            if not treemap['empty']:
                treemap_with_data += 1
        # На Windows файл иногда кратковременно недоступен для записи.
        # Повторяем только открытие, не прерывая импорт остальных стран.
        for attempt in range(6):
            try:
                output = open(path, 'w', encoding='utf-8')
                break
            except OSError as error:
                if error.errno not in (errno.EINVAL, errno.EACCES) or attempt == 5:
                    raise
                time.sleep(0.2)
        with output:
            json.dump(content, output, ensure_ascii=False, indent=1)
        written.append(country['name'])

    with open(NOTES, 'w', encoding='utf-8') as f:
        json.dump(notes, f, ensure_ascii=False, indent=1)

    print(f'Записано стран: {len(written)}')
    agencies = {
        agency: sum(1 for block in notes.values() if agency in block)
        for agency in NOTES_COLUMNS
    }
    print('  заметки агентств: '
          + ', '.join(f'{agency} — {count}' for agency, count in agencies.items()))
    if investors_untranslated:
        print('  инвесторы без перевода (пополните INVESTOR_NAMES):',
              ', '.join(sorted(investors_untranslated)))
    if TOURISM_UNKNOWN_NAMES:
        print('  направления туризма без склонения '
              '(пополните TOURISM_GENITIVE):',
              ', '.join(sorted(TOURISM_UNKNOWN_NAMES)))
    if POLITICS_UNKNOWN_ENTRIES:
        print('  способы прихода к власти без склонения '
              '(пополните ENTRY_ACCUSATIVE):',
              ', '.join(sorted(POLITICS_UNKNOWN_ENTRIES)))
    if AGRO_UNIT_MISSING:
        print(f'  в подписи {AGRO_CAPTION_ID} нет «{AGRO_UNIT}» — единицы '
              'не переведены в тыс. т:', ', '.join(sorted(AGRO_UNIT_MISSING)))
    if AGRO_UNKNOWN_CROPS:
        print('  культуры без перевода (пополните AGRO_CROP_NAMES):',
              ', '.join(sorted(AGRO_UNKNOWN_CROPS)))
    if REM_UNKNOWN_LEVELS:
        print('  уровни переводов без формулировки заголовка '
              '(пополните REM_LEVEL_PHRASES):',
              ', '.join(sorted(REM_UNKNOWN_LEVELS)))
    if TRADE_UNKNOWN_GROUPS:
        print('  товарные группы без полного названия '
              '(пополните TRADE_GROUP_NAMES):',
              ', '.join(sorted(TRADE_UNKNOWN_GROUPS)))
    print(f'  график роста ВВП: {gdp_written}')
    print(f'  структура ВВП: {treemap_written} '
          f'(с данными: {treemap_with_data})')
    if skipped:
        print(f'  без данных ({len(skipped)}): {", ".join(skipped)}')


if __name__ == '__main__':
    main()
