import argparse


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
GDP_CHART_ID = 'p1-Диаграмма 43'


TREEMAP_CHART_ID = 'p1-Диаграмма 36'


TREEMAP_TITLE_ID = 'p1-TextBox 11'


TREEMAP_SOURCE_ID = 'p1-Прямоугольник 39'


GROWTH_BULLETS_ID = 'p1-TextBox 50'


DEBT_TREEMAP_ID = 'p1-Chart 1'


# Торговля: два процентных стека по товарным группам. Прежний график
# топ-10 партнёров (Chart 13) из шаблона убран — его ключ вычищается.
TRADE_LEGACY_CHART_ID = 'p1-Chart 13'


TRADE_CHARTS = {
    'import': ('p1-Диаграмма 47', 'p1-TextBox 3625'),
    'export': ('p1-Диаграмма 48', 'p1-TextBox 3627'),
}


TRADE_OTHERS = 'Прочие'


# Подписи над графиками: год свой у каждой страны — колонка date.
TRADE_YEAR = '2024'


TRADE_TITLES = {
    'p1-TextBox 3609': 'Импорт, {year} г.',
    'p1-TextBox 3611': 'Экспорт, {year} г.',
}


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


RESOURCE_CHART_ID = 'p1-Chart 49'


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


# Годы графика роста ВВП и ряды: подпись плюс колонка таблицы за каждый год.
# Порядок рядов совпадает с шаблоном, поэтому цвета остаются прежними:
# факт тёмно-синий, второй ряд серый, третий голубой.
YEARS = list(range(2021, 2031))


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


# Шаг оси «Темпы роста ВВП и прогнозы». Размах у стран разный: у Эритреи
# 3 п.п., у Южного Судана 72 (спад −26% в 2022-м и рост +46% в 2027-м),
# а шаблонный шаг в один пункт один на всех — там он давал 72 деления.
# Шаг подбирается из ряда 1/2/5×10ⁿ так, чтобы делений было не больше
# GDP_TICKS; мельче процентного пункта деления не нужны — темпы роста
# читаются целыми процентами.
GDP_TICKS = 8
GDP_STEPS = (1, 2, 5)
GDP_MIN_STEP = 0.01


# Блок «Территория»: сноска стоит отдельным блоком под цифрой.
TERRITORY_NOTE_ID = 'p1-TextBox 47'


# Прим. под структурой долга: текст общий для всех стран.
DEBT_NOTE = {
    'p1-TextBox 56': [[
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
TERRITORY_NOTE = {
    TERRITORY_NOTE_ID: [[
        '*',
        'Территория, где государство сохраняет верховную власть '
        'и способно подавить конкурирующие центры контроля',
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
TERRITORY_ID = 'p1-TextBox 3691'


FOOD_AFRICA_CATEGORY = 'Африка'


FOOD_AFRICA_COLUMN = 'africa_total'


FOOD_AFRICA_TOTAL_ID = 'p2-TextBox 1#2'


# населения». Текст общий, но в макете он страна-специфичный, поэтому
# берётся из шаблона и проставляется вместе с графиком.
FOOD_CAPTION_ID = 'p2-TextBox 25'


# Блок «Продовольствие и вода»: калорийность рациона. Левый столбец —
# среднее по Африке одним значением, правый — стек шести продуктов страны.
# Порядок рядов шаблонный, снизу вверх: от шестого продукта к первому,
# последним идёт ряд африканского столбца. Цвета закреплены за позициями,
# поэтому в данные они не пишутся.
FOOD_CHART_ID = 'p2-Диаграмма 4'


FOOD_COUNT = 6


FOOD_COUNTRY_COLUMN = 'country_total'


FOOD_COUNTRY_TOTAL_ID = 'p2-TextBox 1#3'


FOOD_NAME = 'top_{number}_food_name_ru'


FOOD_TITLE = 'Главные источники пищи - {names}'


FOOD_TITLE_COUNT = 2


FOOD_TITLE_GLYPH = 0.64   # жирный Arial шире обычного примерно на пятую часть


FOOD_TITLE_ID = 'p2-TextBox 63'


FOOD_TITLE_MIN = 9.33     # 7 pt — мельче заголовок теряется


FOOD_TITLE_SIZE = 13.33   # кегль шаблона


FOOD_TOTAL_UNIT = ' ккал '


# в таблице у третьей позиции колонка названа с большой буквы
FOOD_VALUE = ('top_1_food_value', 'top_2_food_value', 'top_3_food_Value',
              'top_4_food_value', 'top_5_food_value', 'top_6_food_value')


GENERATION_CHART_ID = 'p1-Chart 3'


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


INTRO_TEXT_ID = 'p1-TextBox 3617'


# Блок «Интро»: заголовок листа и абзац-описание. В таблице заполнены
# не у всех стран — у остальных остаётся «СТРАНА: » и пустое описание.
INTRO_TITLE_ID = 'p1-TextBox 3616'


INVESTORS_CAPTION = {

    'p1-TextBox 3674': [['Основные инвесторы в 2024 г., доля в %']],

}


# Бублик «Основные инвесторы»: пять стран-инвесторов и «Другие страны».
# Цвета точек закреплены в шаблоне за позициями, поэтому порядок долей
# сохраняется табличным (inv_1 — крупнейший инвестор).
INVESTORS_CHART_ID = 'p1-Диаграмма 45'


INVESTORS_COUNT = 5


INVESTORS_OTHERS = 'Другие страны'


INVESTORS_TITLE = 'Ключевые инвесторы - {countries}'


INVESTORS_TITLE_COUNT = 2


# Заголовок блока: два крупнейших инвестора. В шаблоне на его месте стоит
# авторский текст про Мадагаскар, поэтому у остальных стран он пустел.
INVESTORS_TITLE_ID = 'p1-TextBox 3673'


# линией на правой оси. Годы и границы групп берутся из таблицы, поэтому
# подписи рядов собираются здесь, а не наследуются от шаблона.
POPULATION_CHART_ID = 'p2-Диаграмма 2'


POPULATION_GROUPS = (
    ('Люди до 15 лет', 'pop_0-15_{year}'),
    ('Люди в возрасте 15-59 лет', 'pop_15-59_{year}'),
    ('Люди старше 60 лет', 'pop_60+_{year}'),
)


POPULATION_MEDIAN = ('Медианный возраст, лет (пр. ось)', 'median_{year}')


POPULATION_YEARS = ('2000', '2025', '2050')


# Подпись над графиком ресурсов: текст общий для всех стран, но в макете
# помечен как страна-специфичный, поэтому пустел у всех, кроме Мадагаскара.
RESOURCE_CAPTION_ID = 'p1-TextBox 3585'


RESOURCE_COUNT = 10


# Места в мире по ресурсам: десять отдельных надписей справа от графика,
# сверху вниз — от первого ресурса к десятому. Суффиксы #2 — от совпадения
# имён фигур в шаблоне, id устойчивы, пока макет не перерисован заново.
RESOURCE_RANK_IDS = [
    'p1-TextBox 4#2', 'p1-TextBox 8', 'p1-TextBox 9', 'p1-TextBox 10',
    'p1-TextBox 11#2', 'p1-TextBox 12#2', 'p1-TextBox 13',
    'p1-TextBox 14#2', 'p1-TextBox 15#2', 'p1-TextBox 16#2',
]


# миллиона, поэтому единица выбирается по величине — как в шаблоне,
# где экспорт России в Мадагаскар подписан тысячами.
RU_TRADE = {
    'p2-Chart 17': {
        'name': 'imp_ru_name_{number}',
        'value': 'imp_ru_value_{number}',
        'caption': 'p2-TextBox 3502',
        'title': 'Экспорт России, {unit} долл. США, {year} г. ',
    },
    'p2-Chart 28': {
        'name': 'exp_ru_name_{number}',
        'value': 'exp_ru_value_{number}',
        'caption': 'p2-TextBox 24',
        'title': 'Импорт России, {unit} долл. США, {year} г. ',
    },
}


RU_TRADE_COUNT = 10


RU_TRADE_TICKS = 5  # делений на оси: чаще подписи сливаются в сплошную строку


RU_TRADE_YEAR = '2024'


# Бублик «Главные туристы» на втором листе: пять стран и «Прочие».
# Названия в таблице уже русские, доли лежат долями (0.18 → «18%»).
TOURISM_CHART_ID = 'p2-Диаграмма 45'


TOURISM_COUNT = 5


TOURISM_GENITIVE = {
    'Алжир': 'Алжира',
    'Ангола': 'Анголы',
    'Бельгия': 'Бельгии',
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
    'tour_dir_gdp': {'value': 'p2-TextBox 12', 'average': 'p2-TextBox 15',
                     'year': 'p2-TextBox 10', 'caption': 'p2-TextBox 16'},
    'tour_dir_empl': {'value': 'p2-TextBox 37', 'average': 'p2-TextBox 18',
                      'year': 'p2-TextBox 34', 'caption': 'p2-TextBox 20',
                      'title': 'p2-TextBox 38'},
}


TOURISM_KPI_MISSING = 'н/д'


TOURISM_NAME = 'inbound_arrivals_country_{number}'


# Примечание и источник под бубликом: в шаблоне это авторский текст
# Мадагаскара, поэтому у остальных стран блок пустел и белым пятном
# перекрывал подпись нижнего сектора.
TOURISM_NOTE = {
    'p2-TextBox 35': [
        ['Прим: Въездные туристические прибытия, включая отдых, посещение '
         'родственников, шопинг и деловые поездки, но исключая трудовую '
         'миграцию.'],
        ['Источник:', ' World Travel & Tourism Council '],
    ],
}


TOURISM_SHARE = 'inbound_arrivals_country_{number}_percent'


TOURISM_TITLE = 'Больше всего поездок из {countries}'


# Заголовок блока: «Больше всего поездок из Франции и Италии» — два первых
# направления в родительном падеже. Несклоняемые названия («ЮАР», «Малави»)
# стоят в словаре как есть, чтобы новое имя было видно в отчёте импорта.
TOURISM_TITLE_ID = 'p2-TextBox 4'


TOURISM_TOTAL_COLUMN = 'total_visitors_mln'


# Всего прибытий — плашка в середине бублика. В таблице значение в млн.
TOURISM_TOTAL_ID = 'p2-TextBox 1'


TOURISM_UNKNOWN_NAMES = set()


# перенос строки в названии — как в шаблоне
WATER_AFRICA = ('water_sub_africa', 'Африка\nюжнее Сахары')


WATER_CAPTION = ('Доступ к улучшенным источникам воды (менее 30 мин. '
                 'на поход туда-обратно), доля населения, {year} г.')


WATER_CAPTION_ID = 'p2-TextBox 105'


# Столбец страны стоит рядом с Африкой южнее Сахары: слева, если у страны
# доступ ниже, и справа, если выше. Мир всегда замыкает.
WATER_CHART_ID = 'p2-Диаграмма 7'


WATER_COLOR = '#4190CB'          # столбец страны


WATER_COLOR_MUTED = '#4190CB99'  # столбцы для сравнения


WATER_COUNTRY_COLUMN = 'water_country'


WATER_LEVELS = ('низкий', 'средний', 'высокий')


WATER_TITLE = 'Доступ к воде – {level}'


# низкий, между Африкой и миром — средний, на мировом уровне и выше —
# высокий.
WATER_TITLE_ID = 'p2-TextBox 104'


WATER_WORLD = ('water_world', 'Мир')


WATER_YEAR_COLUMN = 'year'


BULLET_CHAR = '•'


BULLET_MARGIN = 18.0  # отступ маркера, как у тезисов под графиком роста


DEBT_BILATERAL_COLOR = '#112C3F'


# Структура внешнего долга: кто кредитор и сколько это в долях ВВП.
# Группа в первом уровне пути, конкретный кредитор — во втором; у безымянных
# категорий оба уровня совпадают, так это устроено в шаблоне.
DEBT_BILATERAL_GROUP = 'Двусторонние\nорганизации'


DEBT_CAPTION_ID = 'p1-TextBox 4'


DEBT_MULTILATERAL_COLOR = '#80B5DC'


# Год доступа к электроэнергии в таблице не хранится — он один для всех стран.
ENERGY_ACCESS_YEAR = 2024


ENERGY_RANKS = {
    'p1-TextBox 3586': 'el_rank',
    'p1-TextBox 3598': 'el_firms_rank',
    'p1-TextBox 3604': 'el_losses_rank',
}


# Блок «Энергетика»: три плитки с показателем, местом в рейтинге и годом.
# Знаменатель места здесь 54, а не 55, как в шапке: так набрано в шаблоне.
# Знаменатель мест: столько стран в брифе (Западная Сахара из рассмотрения
# исключена). В шаблоне местами остался прежний «/55», поэтому подпись под
# шапкой пересобирается вместе с самими местами.
RANK_TOTAL = 54
RANK_LEGEND_ID = 'p1-Прямоугольник 39#3'
RANK_LEGEND = {
    RANK_LEGEND_ID: [[f'X/{RANK_TOTAL} – ', 'рейтинг среди стран Африки']],
}


ENERGY_RANK_TOTAL = 54


# Описание сектора справа от плиток: абзацы из el_text идут буллитами,
# ссылка el_text_link навешивается на первый глагол — как в тезисах роста.
ENERGY_TEXT_ID = 'p1-TextBox 3651'
# Правая колонка описания: первый абзац остаётся в средней колонке,
# второй и дальше идут сюда.
ENERGY_TEXT2_ID = 'p1-TextBox 3696'
# Заголовок блока: два главных источника генерации из данных страны.
GENERATION_TITLE_ID = 'p1-TextBox 126'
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
    'p1-TextBox 3595': 'el_firms_year',
    'p1-TextBox 3601': 'el_losses_year',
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


POLITICS_BOX_LINES = 10   # строк, помещающихся в блок шаблона


POLITICS_CHARS_PER_LINE = 32  # ширина блока в знаках при кегле шаблона


POLITICS_FONT = 12.0      # кегль шаблона, px


# Блок «Политика»: колонка politics хранит три строки вида «Метка: значение».
# Метки уже набраны в шаблоне жирным, подставляются только значения; глава
# правительства разложен на имя и роль в скобках — так свёрстан шаблон.
POLITICS_ID = 'p1-TextBox 3692'


POLITICS_MIN_FONT = 9.33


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
    'p1-TextBox 46':   ('el_access', PERCENT),  # доступ к э/э, % населения
    'p1-TextBox 3596': ('el_firms',  PERCENT),  # компании с перебоями, %
    'p1-TextBox 3602': ('el_losses', PERCENT),  # потери в сетях, % выработки
}


# Блок «Цифровая экономика»: показатель с местом в рейтинге и годом —
# устроен как плитка «Энергетики». Значение в таблице уже в процентах
# (77,4 — доля пользователей), год свой у каждой страны: у трёх стран
# данные старее 2024-го.
DIGITAL_VALUES = {
    'p2-TextBox 3586': ('ind_internet', PERCENT),  # пользователи Интернета, %
}
DIGITAL_RANKS = {
    'p2-TextBox 3588': 'rank_ind_internet',
}
DIGITAL_YEARS = {
    'p2-TextBox 3585': 'rank_year_internet',
}


# Блок «Аэропорты»: интро с числом аэропортов и до трёх карточек — город,
# статус (международный / национальный) и провозная ёмкость в тыс. чел.
# Карточка без данных пустеет целиком, а её иконку снимают отрисовки
# (AIRPORT_CARDS в src/utils/constants/constants.js).
AIRPORTS_INTRO_ID = 'p2-Прямоугольник 3603'
AIRPORTS_TOP_ID = 'p2-TextBox 44'   # заголовок «Топ-3 аэропорта» над карточками
AIRPORT_CARD_IDS = ['p2-TextBox 56', 'p2-TextBox 59', 'p2-TextBox 3611']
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
PORTS_INTRO_ID = 'p2-Прямоугольник 3607'
PORTS_TOP_ID = 'p2-TextBox 3617'
PORT_CARD_IDS = ['p2-TextBox 3615', 'p2-TextBox 3619', 'p2-TextBox 3620']
PORT_BULLET_SIZE = 10.67   # кегль маркера «●» в шаблоне
PORT_TEXT_SIZE = 9.33      # кегль текста карточки в шаблоне


# Подраздел «Автодороги»: стек «с твёрдым покрытием / без» по типам дорог.
# Колонки data.xlsx названы по-русски, доли пары в сумме дают единицу.
# Категории идут снизу вверх, как в шаблоне. Тип дороги без данных
# (у островных стран нет магистралей) не упоминается вовсе: его строка
# выпадает из стека, оставшиеся растягиваются на область построения,
# а колонка «длина, км» с выносками встаёт напротив своих строк — их
# ставят по одной формуле все три отрисовки (ROADS_KM_IDS/ROADS_TICK_IDS
# в src/utils/constants/constants.js).
ROADS_CHART_ID = 'p2-Диаграмма 3590'
ROADS_TYPES = ['Прочие дороги', 'Региональные дороги',
               'Национальные дороги', 'Магистрали']
ROADS_UNPAVED_SUFFIX = '_без твердого покрытия'
# Подпись сегмента остаётся, только когда доля больше порога: у Мадагаскара
# «2%» на «Прочих дорогах» в шаблоне снята той же точечной правкой.
ROADS_LABEL_MIN = 0.07
# Колонка «длина, км»: боксы шаблона сверху вниз, значения ложатся в первые
# N из них — по строкам стека, от верхней к нижней.
ROADS_KM_SUFFIX = '_км'
ROADS_KM_IDS = ['p2-TextBox 47', 'p2-TextBox 51',
                'p2-TextBox 53', 'p2-TextBox 60']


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
    RANK_LEGEND_ID,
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
    colors = chart_point_colors(FOOD_CHART_ID, 1)
    series = [
        {
            'name': name,
            'values': [None, value],
            **({'color': colors[index]} if index < len(colors) and colors[index] else {}),
        }
        for index, (name, value) in enumerate(reversed(products))
    ]
    africa_color = chart_point_colors(FOOD_CHART_ID, 0)
    series.append({
        'name': '',
        'values': [round(africa, 2)],
        **({'color': africa_color[len(series)]}
           if len(series) < len(africa_color) and africa_color[len(series)] else {}),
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


def element_box(ident):
    """Рамка блока из макета, в px листа."""
    with open(LAYOUT, encoding='utf-8') as f:
        layout = json.load(f)
    for sheet in layout['sheets']:
        for el in sheet['elements']:
            if el['id'] == ident:
                return el['box']
    return None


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


def build_gdp_chart(record):
    series = []
    for name, columns in SERIES:
        values = [to_share(record.get(columns[year])) if year in columns else None
                  for year in YEARS]
        if all(value is None for value in values):
            return None  # без данных ряд не строим
        series.append({'name': name, 'values': values})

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
    total = record.get('ppg_debt_to_gdp_pct')
    if is_missing(total):
        уровень = f'Уровень внешнего долга в {DEBT_YEAR} г. – нет данных'
    else:
        try:
            уровень = (f'Уровень внешнего долга в {DEBT_YEAR} г. – '
                       f'{float(total) * 100:.0f}% ВВП')
        except (TypeError, ValueError):
            уровень = f'Уровень внешнего долга в {DEBT_YEAR} г. – нет данных'

    # Без оценки риска вся строка снимается: «Риск невыплаты — n.a.»
    # читался бы как оценка, а пустая ячейка или «n.a.» МВФ — это её
    # отсутствие (у стран без программ МВФ рейтинга долга нет).
    risk = record.get('debt_level')
    риск = '' if is_missing(risk) else str(risk).strip()
    if риск.rstrip('.').lower() in ('', 'n.a', 'na', 'n/a'):
        return {DEBT_CAPTION_ID: [[уровень], ['', '']]}
    return {DEBT_CAPTION_ID: [[уровень], ['Риск невыплаты - ', риск]]}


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


def build_energy_text(record, box_first, box_rest):
    """Описание энергосектора двумя колонками: первый абзац — в средней,
    второй и дальше — в правой.

    Кегль общий на обе колонки — подбирается по той, где текст сидит
    плотнее, иначе колонки набраны по-разному. Ссылка на страновую страницу
    Africa Energy Portal стоит на первом глаголе первого абзаца, как
    в тезисах под графиком роста.
    """
    raw = record.get('el_text')
    if is_missing(raw):
        return {ENERGY_TEXT_ID: [['']], ENERGY_TEXT2_ID: [['']]}

    parts = [part.strip() for part in str(raw).split(chr(10)) if part.strip()]
    first, rest = parts[0], parts[1:]

    size = energy_font_size([first], box_first)
    if rest:
        size = min(size, energy_font_size(rest, box_rest))

    text = {
        ENERGY_TEXT_ID: [style_runs(
            linked_first_verb(first, record.get('el_text_link')), size
        )],
        ENERGY_TEXT2_ID: (
            [style_runs([part], size) for part in rest] if rest else [['']]
        ),
    }
    return text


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

    # длинные строки переносятся — кегль уменьшается, чтобы блок не разъехался
    lines = 8
    for value in (who, tenure, came, *votes):
        lines += max(0, -(-len(value) // POLITICS_CHARS_PER_LINE) - 1)
    size = POLITICS_FONT if lines <= POLITICS_BOX_LINES else max(
        POLITICS_MIN_FONT, round(POLITICS_FONT * POLITICS_BOX_LINES / lines, 2)
    )

    def run(text):
        return [{'t': text, 'sz': size}]

    return {
        POLITICS_ID: [
            run('Фактический лидер'), run(who), run(tenure), run(came), [],
            run('Следующие выборы'), run(votes[0]), run(votes[1]),
        ],
    }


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
    with open(LAYOUT, encoding='utf-8') as f:
        layout = json.load(f)
    for sheet in layout['sheets']:
        for el in sheet['elements']:
            if el['id'] != ident:
                continue
            paragraphs = ((el.get('text') or {}).get('paragraphs') or [])
            return [
                [run.get('t', '') for run in paragraph.get('runs') or []]
                for paragraph in paragraphs
            ] or None
    return None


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
    energy_box = element_box(ENERGY_TEXT_ID) or [0, 0, 334.9, 166.4]
    energy_box2 = element_box(ENERGY_TEXT2_ID) or [0, 0, 275.1, 190.6]
    generation_colors = chart_series_colors(GENERATION_CHART_ID)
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
        text.update(build_energy(record or {}, runs))
        text.update(build_digital(record or {}, runs))
        text.update(build_airports(record or {}, country['code']))
        text.update(build_ports(record or {}))
        text.update(build_energy_text(record or {}, energy_box, energy_box2))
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
        if any(charts.get(chart_id) for chart_id, _ in TRADE_CHARTS.values()):
            year = trade_year(record or {})
            text.update({
                ident: [[title.format(year=year)]]
                for ident, title in TRADE_TITLES.items()
            })
            text.update(TRADE_NOTE)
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
        for ident in TOURISM_NOTE:
            text.pop(ident, None)
        text.pop(TOURISM_TOTAL_ID, None)
        text.pop(TOURISM_TITLE_ID, None)
        if tourism:
            charts[TOURISM_CHART_ID] = tourism
            text.update(TOURISM_NOTE)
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
            caption = template_text(FOOD_CAPTION_ID)
            if caption:
                text[FOOD_CAPTION_ID] = caption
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
        if treemap:
            charts[TREEMAP_CHART_ID] = treemap
            treemap_written += 1
            if not treemap['empty']:
                treemap_with_data += 1
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(content, f, ensure_ascii=False, indent=1)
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
    print(f'  график роста ВВП: {gdp_written}')
    print(f'  структура ВВП: {treemap_written} '
          f'(с данными: {treemap_with_data})')
    if skipped:
        print(f'  без данных ({len(skipped)}): {", ".join(skipped)}')


if __name__ == '__main__':
    main()
