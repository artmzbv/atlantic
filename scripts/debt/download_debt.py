# -*- coding: utf-8 -*-
# Создан из ноутбука внешнего долга (World Bank). Для изменений откройте .ipynb.


from pathlib import Path

DEBT_DIRECTORY = Path(__file__).resolve().parent


import csv
import re
import unicodedata
from pathlib import Path


_COLUMNS = {
    "Страна или территория": "ru", "ISO-2": "iso2", "ISO-3": "iso3",
    "Всемирный банк": "wb", "Код WB": "wb_code", "МВФ DataMapper": "imf",
    "Код IMF": "imf_code", "ООН (англ.)": "un", "ООН M49": "m49",
}


def _read_countries(path):
    countries = {}
    wb_codes = set()
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.DictReader(stream, delimiter="\t")
        if rows.fieldnames != list(_COLUMNS):
            raise ValueError("Неизвестная структура словаря стран.")
        for row in rows:
            country = {key: row[column].strip() for column, key in _COLUMNS.items()}
            code, wb_code = country["iso3"], country["wb_code"]
            if code in countries or not re.fullmatch(r"[A-Z]{3}", code) or not country["ru"]:
                raise ValueError(f"Некорректная запись ISO-3 в словаре, строка {rows.line_num}.")
            if wb_code and (wb_code in wb_codes or not re.fullmatch(r"[A-Z]{3}", wb_code)):
                raise ValueError(f"Некорректный код Всемирного банка для {code}.")
            if wb_code:
                wb_codes.add(wb_code)
            countries[code] = country
    if not countries:
        raise ValueError("Словарь стран пуст.")
    return countries


COUNTRY_DICTIONARY = _read_countries(DEBT_DIRECTORY / "debt_countries.tsv")


def country_name(code):
    country = COUNTRY_DICTIONARY[code]
    return country["wb"] or country["un"] or country["ru"]


def country_aliases(code):
    country = COUNTRY_DICTIONARY[code]
    keys = ("iso3", "iso2", "ru", "wb", "wb_code", "imf", "imf_code", "un")
    return list(dict.fromkeys(country[key] for key in keys if country[key]))


def _key(value):
    return "".join(char for char in unicodedata.normalize("NFKD", value).casefold() if char.isalnum())


_ALIASES = {}
for _code in COUNTRY_DICTIONARY:
    for _value in country_aliases(_code):
        if _ALIASES.setdefault(_key(_value), _code) != _code:
            raise ValueError(f"Неоднозначное название или код в словаре стран: {_value}.")


def sheet_country_code(values):
    codes = {_ALIASES[_key(value)] for value in values if isinstance(value, str) and _key(value) in _ALIASES}
    if len(codes) > 1:
        raise ValueError(f"Названия и коды в одной строке относятся к разным странам: {sorted(codes)}.")
    return next(iter(codes), None)


from datetime import date

COUNTRIES = list(COUNTRY_DICTIONARY)
YEAR = date.today().year             # Последний допустимый отчётный год
EXACT_YEAR = False      # True – взять ровно YEAR
FORCE_DOWNLOAD = False  # True – запросить детализацию заново
OFFLINE = False         # True – собрать Excel из кэша без интернета
OUTPUT_DIR = None       # При необходимости укажи папку для Excel


import argparse
import json
import re
import sys
from pathlib import Path


def validate_debt_settings(countries, year, exact_year, force, offline):
    if type(year) is not int or not 1970 <= year <= date.today().year:
        raise ValueError(f"Укажи год от 1970 до {date.today().year}.")
    if any(type(flag) is not bool for flag in (exact_year, force, offline)):
        raise ValueError("Для EXACT_YEAR, FORCE_DOWNLOAD и OFFLINE укажи True или False.")
    if offline and force:
        raise ValueError("Выбери один режим: OFFLINE для чтения кэша или FORCE_DOWNLOAD для новой загрузки.")
    if not isinstance(countries, (list, tuple)) or not countries:
        raise ValueError('Укажи хотя бы один код, например ["DEU", "FRA"].')
    codes = [s.strip().upper() if isinstance(s, str) else "" for s in countries]
    if any(not re.fullmatch("[A-Z]{3}", s) for s in codes):
        raise ValueError("В COUNTRIES укажи трёхбуквенные коды стран или территорий Всемирного банка.")
    if len(set(codes)) != len(codes):
        raise ValueError("В списке COUNTRIES повторяются коды.")
    return codes


# Названия стран в шаблоне и русские подписи.
DEBT_COUNTRY_LABELS = {
    'ABW': ('Aruba', 'Аруба'),
    'AFG': ('Afghanistan', 'Афганистан'),
    'AGO': ('Angola', 'Ангола'),
    'AIA': ('Anguilla', 'Ангилья'),
    'ALA': ('Åland Islands', 'Аландские острова'),
    'ALB': ('Albania', 'Албания'),
    'AND': ('Andorra', 'Андорра'),
    'ANT': ('Netherlands Antilles', 'Нидерландские Антильские острова'),
    'ARE': ('United Arab Emirates', 'ОАЭ'),
    'ARG': ('Argentina', 'Аргентина'),
    'ARM': ('Armenia', 'Армения'),
    'ASM': ('American Samoa', 'Американское Самоа'),
    'ATF': ('French Southern Territories', 'Французские Южные территории'),
    'ATG': ('Antigua and Barbuda', 'Антигуа и Барбуда'),
    'AUS': ('Australia', 'Австралия'),
    'AUT': ('Austria', 'Австрия'),
    'AZE': ('Azerbaijan', 'Азербайджан'),
    'BDI': ('Burundi', 'Бурунди'),
    'BEL': ('Belgium', 'Бельгия'),
    'BEN': ('Benin', 'Бенин'),
    'BES': ('Bonaire', 'Бонэйр, Синт-Эстатиус и Саба'),
    'BFA': ('Burkina Faso', 'Буркина-Фасо'),
    'BGD': ('Bangladesh', 'Бангладеш'),
    'BGR': ('Bulgaria', 'Болгария'),
    'BHR': ('Bahrain', 'Бахрейн'),
    'BHS': ('Bahamas', 'Багамы'),
    'BIH': ('Bosnia Herzegovina', 'Босния и Герцеговина'),
    'BLM': ('Saint Barthélemy', 'Сен-Бартелеми'),
    'BLR': ('Belarus', 'Беларусь'),
    'BLZ': ('Belize', 'Белиз'),
    'BMU': ('Bermuda', 'Бермудские о-ва'),
    'BOL': ('Bolivia (Plurinational State of)', 'Боливия'),
    'BRA': ('Brazil', 'Бразилия'),
    'BRB': ('Barbados', 'Барбадос'),
    'BRN': ('Brunei Darussalam', 'Бруней'),
    'BTN': ('Bhutan', 'Бутан'),
    'BVT': ('Bouvet Island', 'Остров Буве'),
    'BWA': ('Botswana', 'Ботсвана'),
    'CAF': ('Central African Rep.', 'Центрально-Африканская Республика'),
    'CAN': ('Canada', 'Канада'),
    'CCK': ('Cocos Islands', 'Кокосовые острова'),
    'CHE': ('Switzerland', 'Швейцария'),
    'CHL': ('Chile', 'Чили'),
    'CHN': ('China', 'Китай'),
    'CIV': ("Côte d'Ivoire", 'Кот-д’Ивуар'),
    'CMR': ('Cameroon', 'Камерун'),
    'COD': ('Dem. Rep. of the Congo', 'Конго - Киншаса'),
    'COG': ('Congo', 'Конго - Браззавиль'),
    'COK': ('Cook Isds', 'о-ва Кука'),
    'COL': ('Colombia', 'Колумбия'),
    'COM': ('Comoros', 'Коморы'),
    'CPV': ('Cabo Verde', 'Кабо-Верде'),
    'CRI': ('Costa Rica', 'Коста-Рика'),
    'CSK': ('Czechoslovakia', 'Чехословакия'),
    'CUB': ('Cuba', 'Куба'),
    'CUW': ('Curaçao', 'Кюрасао'),
    'CWX': ('Curaçao and Sint Maarten', 'Кюрасао и Синт-Мартен'),
    'CXR': ('Christmas Island', 'Остров Рождества'),
    'CYM': ('Cayman Isds', 'о-ва Кайман'),
    'CYP': ('Cyprus', 'Кипр'),
    'CZE': ('Czechia', 'Чехия'),
    'DDR': ('German Democratic Republic', 'ГДР'),
    'DEU': ('Germany', 'Германия'),
    'DJI': ('Djibouti', 'Джибути'),
    'DMA': ('Dominica', 'Доминика'),
    'DNK': ('Denmark', 'Дания'),
    'DOM': ('Dominican Rep.', 'Доминиканская Республика'),
    'DZA': ('Algeria', 'Алжир'),
    'ECU': ('Ecuador', 'Эквадор'),
    'EGY': ('Egypt', 'Египет'),
    'ERI': ('Eritrea', 'Эритрея'),
    'ESH': ('Western Sahara', 'Западная Сахара'),
    'ESP': ('Spain', 'Испания'),
    'EST': ('Estonia', 'Эстония'),
    'ETH': ('Ethiopia', 'Эфиопия'),
    'FIN': ('Finland', 'Финляндия'),
    'FJI': ('Fiji', 'Фиджи'),
    'FLK': ('Falkland Isds (Malvinas)', 'Фолклендские о-ва'),
    'FRA': ('France', 'Франция'),
    'FRO': ('Faroe Isds', 'Фарерские о-ва'),
    'FSM': ('FS Micronesia', 'Федеративные Штаты Микронезии'),
    'GAB': ('Gabon', 'Габон'),
    'GBR': ('United Kingdom', 'Великобритания'),
    'GEO': ('Georgia', 'Грузия'),
    'GGY': ('Guernsey', 'Гернси'),
    'GHA': ('Ghana', 'Гана'),
    'GIB': ('Gibraltar', 'Гибралтар'),
    'GIN': ('Guinea', 'Гвинея'),
    'GLP': ('Guadeloupe', 'Гваделупа'),
    'GMB': ('Gambia', 'Гамбия'),
    'GNB': ('Guinea-Bissau', 'Гвинея-Бисау'),
    'GNQ': ('Equatorial Guinea', 'Экваториальная Гвинея'),
    'GRC': ('Greece', 'Греция'),
    'GRD': ('Grenada', 'Гренада'),
    'GRL': ('Greenland', 'Гренландия'),
    'GTM': ('Guatemala', 'Гватемала'),
    'GUF': ('French Guiana', 'Французская Гвиана'),
    'GUM': ('Guam', 'Гуам'),
    'GUY': ('Guyana', 'Гайана'),
    'HKG': ('China, Hong Kong SAR', 'Гонконг (САР)'),
    'HMD': ('Heard Island and McDonald Islands', 'Острова Херд и Макдональд'),
    'HND': ('Honduras', 'Гондурас'),
    'HRV': ('Croatia', 'Хорватия'),
    'HTI': ('Haiti', 'Гаити'),
    'HUN': ('Hungary', 'Венгрия'),
    'IDN': ('Indonesia', 'Индонезия'),
    'IMN': ('Isle of Man', 'Остров Мэн'),
    'IND': ('India', 'Индия'),
    'IOT': ('British Indian Ocean Territory', 'Британская территория в Индийском океане'),
    'IRL': ('Ireland', 'Ирландия'),
    'IRN': ('Iran', 'Иран'),
    'IRQ': ('Iraq', 'Ирак'),
    'ISL': ('Iceland', 'Исландия'),
    'ISR': ('Israel', 'Израиль'),
    'ITA': ('Italy', 'Италия'),
    'JAM': ('Jamaica', 'Ямайка'),
    'JEY': ('Jersey', 'Джерси'),
    'JOR': ('Jordan', 'Иордания'),
    'JPN': ('Japan', 'Япония'),
    'KAZ': ('Kazakhstan', 'Казахстан'),
    'KEN': ('Kenya', 'Кения'),
    'KGZ': ('Kyrgyzstan', 'Киргизия'),
    'KHM': ('Cambodia', 'Камбоджа'),
    'KIR': ('Kiribati', 'Кирибати'),
    'KNA': ('Saint Kitts and Nevis', 'Сент-Китс и Невис'),
    'KOR': ('Korea, Rep.', 'Республика Корея'),
    'KOS': ('Kosovo, Republic of', 'Косово'),
    'KWT': ('Kuwait', 'Кувейт'),
    'LAO': ("Lao People's Dem. Rep.", 'Лаос'),
    'LBN': ('Lebanon', 'Ливан'),
    'LBR': ('Liberia', 'Либерия'),
    'LBY': ('Libya', 'Ливия'),
    'LCA': ('Saint Lucia', 'Сент-Люсия'),
    'LIE': ('Liechtenstein, Principality of', 'Лихтенштейн'),
    'LKA': ('Sri Lanka', 'Шри-Ланка'),
    'LSO': ('Lesotho', 'Лесото'),
    'LTU': ('Lithuania', 'Литва'),
    'LUX': ('Luxembourg', 'Люксембург'),
    'LVA': ('Latvia', 'Латвия'),
    'MAC': ('China, Macao SAR', 'Макао (САР)'),
    'MAF': ('Saint Martin', 'Сен-Мартен'),
    'MAR': ('Morocco', 'Марокко'),
    'MCO': ('Monaco', 'Монако'),
    'MDA': ('Rep. of Moldova', 'Молдова'),
    'MDG': ('Madagascar', 'Мадагаскар'),
    'MDV': ('Maldives', 'Мальдивы'),
    'MEX': ('Mexico', 'Мексика'),
    'MHL': ('Marshall Isds', 'Маршалловы о-ва'),
    'MKD': ('North Macedonia', 'Северная Македония'),
    'MLI': ('Mali', 'Мали'),
    'MLT': ('Malta', 'Мальта'),
    'MMR': ('Myanmar', 'Мьянма (Бирма)'),
    'MNE': ('Montenegro', 'Черногория'),
    'MNG': ('Mongolia', 'Монголия'),
    'MNP': ('N. Mariana Isds', 'Северные Марианские о-ва'),
    'MOZ': ('Mozambique', 'Мозамбик'),
    'MRT': ('Mauritania', 'Мавритания'),
    'MSR': ('Montserrat', 'Монтсеррат'),
    'MTQ': ('Martinique (Overseas France)', 'Мартиника'),
    'MUS': ('Mauritius', 'Маврикий'),
    'MWI': ('Malawi', 'Малави'),
    'MYS': ('Malaysia', 'Малайзия'),
    'MYT': ('Mayotte', 'Майотта'),
    'NAM': ('Namibia', 'Намибия'),
    'NCL': ('New Caledonia', 'Новая Каледония'),
    'NER': ('Niger', 'Нигер'),
    'NFK': ('Norfolk Island', 'Остров Норфолк'),
    'NGA': ('Nigeria', 'Нигерия'),
    'NIC': ('Nicaragua', 'Никарагуа'),
    'NIU': ('Niue', 'Ниуэ'),
    'NLD': ('Netherlands', 'Нидерланды'),
    'NOR': ('Norway', 'Норвегия'),
    'NPL': ('Nepal', 'Непал'),
    'NRU': ('Naoero', 'Науру'),
    'NZL': ('New Zealand', 'Новая Зеландия'),
    'OMN': ('Oman', 'Оман'),
    'PAK': ('Pakistan', 'Пакистан'),
    'PAN': ('Panama', 'Панама'),
    'PCN': ('Pitcairn Islands', 'Острова Питкэрн'),
    'PER': ('Peru', 'Перу'),
    'PHL': ('Philippines', 'Филиппины'),
    'PLW': ('Palau', 'Палау'),
    'PNG': ('Papua New Guinea', 'Папуа – Новая Гвинея'),
    'POL': ('Poland', 'Польша'),
    'PRI': ('Puerto Rico', 'Пуэрто-Рико'),
    'PRK': ("Dem. People's Rep. of Korea", 'КНДР'),
    'PRT': ('Portugal', 'Португалия'),
    'PRY': ('Paraguay', 'Парагвай'),
    'PSE': ('State of Palestine', 'Палестинские территории'),
    'PYF': ('French Polynesia', 'Французская Полинезия'),
    'QAT': ('Qatar', 'Катар'),
    'REU': ('Réunion', 'Реюньон'),
    'ROU': ('Romania', 'Румыния'),
    'RUS': ('Russian Federation', 'Россия'),
    'RWA': ('Rwanda', 'Руанда'),
    'SAU': ('Saudi Arabia', 'Саудовская Аравия'),
    'SCG': ('Serbia and Montenegro', 'Сербия и Черногория'),
    'SDN': ('Sudan', 'Судан'),
    'SEN': ('Senegal', 'Сенегал'),
    'SGP': ('Singapore', 'Сингапур'),
    'SGS': ('South Georgia and the South Sandwich Islands', 'Южная Георгия и Южные Сандвичевы Острова'),
    'SHN': ('Saint Helena', 'о-в Св. Елены'),
    'SJM': ('Svalbard and Jan Mayen Islands', 'Шпицберген и Ян-Майен'),
    'SLB': ('Solomon Isds', 'Соломоновы о-ва'),
    'SLE': ('Sierra Leone', 'Сьерра-Леоне'),
    'SLV': ('El Salvador', 'Сальвадор'),
    'SMR': ('San Marino', 'Сан-Марино'),
    'SOM': ('Somalia', 'Сомали'),
    'SPM': ('Saint Pierre and Miquelon', 'Сен-Пьер и Микелон'),
    'SRB': ('Serbia', 'Сербия'),
    'SSD': ('South Sudan', 'Южный Судан'),
    'STP': ('Sao Tome and Principe', 'Сан-Томе и Принсипи'),
    'SUN': ('Union of Soviet Socialist Republics (USSR)', 'СССР'),
    'SUR': ('Suriname', 'Суринам'),
    'SVK': ('Slovakia', 'Словакия'),
    'SVN': ('Slovenia', 'Словения'),
    'SWE': ('Sweden', 'Швеция'),
    'SWZ': ('Eswatini', 'Эсватини'),
    'SXM': ('Saint Maarten', 'Синт-Мартен'),
    'SYC': ('Seychelles', 'Сейшельские о-ва'),
    'SYR': ('Syria', 'Сирия'),
    'TCA': ('Turks and Caicos Isds', 'Тёркс и Кайкос'),
    'TCD': ('Chad', 'Чад'),
    'TGO': ('Togo', 'Того'),
    'THA': ('Thailand', 'Таиланд'),
    'TJK': ('Tajikistan', 'Таджикистан'),
    'TKL': ('Tokelau', 'Токелау'),
    'TKM': ('Turkmenistan', 'Туркменистан'),
    'TLS': ('Timor-Leste', 'Восточный Тимор'),
    'TON': ('Tonga', 'Тонга'),
    'TTO': ('Trinidad and Tobago', 'Тринидад и Тобаго'),
    'TUN': ('Tunisia', 'Тунис'),
    'TUR': ('Turkiye', 'Турция'),
    'TUV': ('Tuvalu', 'Тувалу'),
    'TWN': ('Taiwan Province of China', 'Тайвань'),
    'TX374': ('US Pacific Islands', 'Тихоокеанские острова США'),
    'TX585': ('British Indian Ocean Territory', 'Британская территория в Индийском океане'),
    'TX871': ('Bouvet Island', 'Остров Буве'),
    'TX872': ('Heard Island and McDonald Islands', 'Острова Херд и Макдональд'),
    'TX983': ('Not Specified (including Confidential)', 'Не указано, включая конфиденциальные данные'),
    'TZA': ('United Rep. of Tanzania', 'Танзания'),
    'UGA': ('Uganda', 'Уганда'),
    'UKR': ('Ukraine', 'Украина'),
    'UMI': ('United States Minor Outlying Islands', 'Малые внешние острова США'),
    'URY': ('Uruguay', 'Уругвай'),
    'USA': ('United States', 'США'),
    'UZB': ('Uzbekistan', 'Узбекистан'),
    'VAT': ('Holy See (Vatican City State)', 'Ватикан'),
    'VCT': ('Saint Vincent and the Grenadines', 'Сент-Винсент и Гренадины'),
    'VDR': ('Vietnam, Democratic Republic of', 'Демократическая Республика Вьетнам'),
    'VEN': ('Venezuela', 'Венесуэла'),
    'VGB': ('Br. Virgin Isds', 'Виргинские о-ва (Великобритания)'),
    'VIR': ('United States Virgin Islands', 'Виргинские острова США'),
    'VNM': ('Viet Nam', 'Вьетнам'),
    'VUT': ('Vanuatu', 'Вануату'),
    'WBG': ('West Bank and Gaza', 'Западный берег и сектор Газа'),
    'WLF': ('Wallis and Futuna Isds', 'Уоллис и Футуна'),
    'WSM': ('Samoa', 'Самоа'),
    'YAR': ('Yemen Arab Republic', 'Йеменская Арабская Республика'),
    'YEM': ('Yemen', 'Йемен'),
    'YMD': ("Yemen, People's Democratic Republic of", 'Народная Демократическая Республика Йемен'),
    'YUG': ('Yugoslavia, Socialist Federal Republic of', 'Югославия'),
    'ZAF': ('South Africa', 'ЮАР'),
    'ZMB': ('Zambia', 'Замбия'),
    'ZWE': ('Zimbabwe', 'Зимбабве'),
}

DEBT_COUNTRY_LABELS.update({code: (country_name(code), country["ru"])
                            for code, country in COUNTRY_DICTIONARY.items()})


from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import hashlib
import json
import math
import os
import re
import time


WB_DEBT_BASE = "https://api.worldbank.org/v2"
WB_DEBT_FIRST_YEAR = 1970
WB_GDP = "NY.GDP.MKTP.CD"
WB_GG = "DT.DOD.DECT.CD.GG.AR.US"
WB_PPG = "DT.DOD.DPPG.CD"
WB_MULTILATERAL = "DT.DOD.MLAT.CD"
WB_BONDS = "DT.DOD.PBND.CD"
WB_BILATERAL = "DT.DOD.BLAT.CD"
WB_IDS_SERIES = (WB_PPG, WB_MULTILATERAL, WB_BONDS, WB_BILATERAL)
# Коды стран и территорий в измерении counterpart-area справочника IDS.
# Учреждения, группы и нераспределённые кредиторы сохраняются отдельно.
WB_CREDITOR_COUNTRIES = frozenset("""
001 002 003 004 005 006 007 008 009 010 011 012 018 020 021 022 025 026 030 035
040 044 045 050 055 060 061 062 063 064 065 066 068 069 071 072 073 074 075 076
077 078 082 083 084 085 086 087 091 093 095 130 133 136 139 142 216 225 227 228
229 230 231 232 233 234 235 236 238 239 240 241 243 244 245 247 248 249 251 252
253 255 256 257 259 260 261 264 265 266 268 269 270 271 272 273 274 275 278 280
282 283 285 287 288 301 302 328 329 331 336 338 340 342 345 347 349 351 352 354
358 361 364 366 368 373 375 376 377 378 379 381 382 383 384 386 425 428 431 434
437 440 446 451 454 457 460 463 520 521 522 523 524 525 530 540 543 546 549 552
555 558 561 566 573 576 580 625 630 635 640 646 655 660 665 666 701 725 728 730
734 735 738 740 742 745 748 751 753 755 761 764 765 769 801 820 832 836 840 850
854 858 860 862 866 870 880
""".split())


def _wb_now():
    return datetime.now(timezone.utc).isoformat()


def _wb_hash(value):
    body = json.dumps(value, sort_keys=True, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def _wb_read(path):
    try:
        wrapped = json.loads(path.read_bytes())
        value = wrapped["data"]
        if wrapped["schema"] == 1 and wrapped["sha256"] == _wb_hash(value):
            return value
    except (FileNotFoundError, KeyError, TypeError, ValueError):
        pass
    return None


def _wb_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        with NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as writer:
            temp = Path(writer.name)
            json.dump({"schema": 1, "sha256": _wb_hash(data), "data": data}, writer, ensure_ascii=False,
                      allow_nan=False, separators=(",", ":"))
        os.replace(temp, path)
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)


def _wb_url(path, **params):
    return WB_DEBT_BASE + "/" + path + "?" + urlencode({"format": "json", "per_page": 10000, **params}, safe=":;")


def _wb_get(url, status):
    request = Request(url, headers={"User-Agent": "country-briefs-external-debt/1.0", "Accept": "application/json"})
    for n in range(3):
        try:
            with urlopen(request, timeout=55) as response:
                return json.loads(response.read())
        except HTTPError as exc:
            if n == 2 or exc.code not in (408, 429, 500, 502, 503, 504):
                raise
            retry = exc.headers.get("Retry-After", "")
            try:
                seconds = max(0, int(retry))
            except ValueError:
                try:
                    seconds = max(0, (parsedate_to_datetime(retry) - datetime.now(timezone.utc)).total_seconds())
                except (TypeError, ValueError, OverflowError):
                    seconds = 2 ** (n + 1)
        except (URLError, TimeoutError, ConnectionError, json.JSONDecodeError):
            if n == 2:
                raise
            seconds = 2 ** (n + 1)
        status(f"Всемирный банк · повтор запроса через {seconds:g} с")
        time.sleep(seconds)


def _wb_unwrap(response, form, source, concept):
    if isinstance(response, list) and response and "message" in response[0]:
        raise ValueError(f"Ошибка API Всемирного банка: {response[0]['message']}")
    if form == "list":
        if not isinstance(response, list) or len(response) != 2:
            raise ValueError("Некорректный табличный ответ API Всемирного банка.")
        page, rows = response
        if source and str(page.get("sourceid")) != source:
            raise ValueError("Всемирный банк вернул другой источник.")
        rows = [] if rows is None and int(page["total"]) == 0 else rows
    else:
        page = response
        content = response["source"]
        if form == "catalog":
            item, = content
            section, = item["concept"]
            if str(item["id"]) != source or section["id"].lower() != concept:
                raise ValueError("Ответ не соответствует запрошенному справочнику.")
            rows = section["variable"]
        else:
            if str(content["id"]) != source:
                raise ValueError("Ответ не соответствует запрошенному источнику IDS.")
            rows = content["data"]
    if not isinstance(rows, list):
        raise ValueError("В ответе API отсутствуют строки данных.")
    return page, rows


def _wb_pages(url, form="list", source=None, concept=None, status=print):
    rows = []
    number, pages, expected, updated = 1, None, None, None
    while pages is None or number <= pages:
        query = url if number == 1 else url + f"&page={number}"
        header, part = _wb_unwrap(_wb_get(query, status), form, source, concept)
        count, page_count, page = int(header["total"]), int(header["pages"]), int(header["page"])
        if page != number or count < 0 or page_count < 0 or (page_count == 0 and count):
            raise ValueError(f"Некорректная пагинация Всемирного банка: {query}")
        update = header.get("lastupdated")
        if pages is not None and (page_count, count, update) != (pages, expected, updated):
            raise RuntimeError("Источник Всемирного банка изменился во время чтения страниц. Повтори запуск.")
        pages, expected, updated = page_count, count, update
        rows.extend(part)
        number += 1
    if len(rows) != expected:
        raise ValueError(f"Ответ обработан не полностью: ожидалось {expected}, получено {len(rows)}.")
    return {"rows": rows, "lastupdated": updated, "url": url, "retrieved_utc": _wb_now()}


def _wb_releases(status):
    rows = _wb_pages(_wb_url("sources/2;6;22;23"), status=status)["rows"]
    result = {str(row["id"]): row["lastupdated"] for row in rows}
    if set(result) != {"2","6","22","23"} or not all(re.fullmatch(r"\d{4}-\d{2}-\d{2}", d or "") for d in result.values()):
        raise ValueError("Не удалось определить дату обновления каждого из четырёх наборов Всемирного банка.")
    return result


class _DebtWB:
    def __init__(self, cache, releases, force, status):
        self.releases = releases
        self.directory = cache / "releases" / _wb_hash(releases)[:24]
        self.force, self.status = force, status

    def query(self, url, form="list", source=None, concept=None):
        path = self.directory / "raw" / (_wb_hash(url) + ".json")
        saved = None if self.force else _wb_read(path)
        if saved and saved["url"] == url:
            return saved["rows"]
        data = _wb_pages(url, form, source, concept, self.status)
        if source and data["lastupdated"] and data["lastupdated"] != self.releases[source]:
            raise RuntimeError("Дата публикации в данных и каталоге Всемирного банка различается. Повтори запуск.")
        _wb_write(path, data)
        return data["rows"]

    def catalog(self):
        key = self.directory / "catalog.json"
        stored = None if self.force else _wb_read(key)
        if stored:
            return stored
        self.status("Загружаю каталоги стран, периодов и показателей")
        jobs = [(s, dimension) for s in ("6","22","23") for dimension in ("country","time")]
        jobs += [("23","series"), ("2","time")]
        def get(pair):
            s, dimension = pair
            rows = self.query(_wb_url(f"sources/{s}/{dimension}"), "catalog", s, dimension)
            return [row["id"] for row in rows]
        with ThreadPoolExecutor(max_workers=4) as pool:
            fields = dict(zip(jobs, pool.map(get, jobs)))
        countries = self.query(_wb_url("country"))
        names = {r["id"]: r["name"] for r in countries if r["region"]["value"] != "Aggregates"}
        if "USA" not in names or "WLD" in names:
            raise ValueError("Не удалось проверить справочник стран Всемирного банка.")
        result = {"names": names, "years": {}, "countries": {}, "q23_has_gg": WB_GG in fields["23", "series"]}
        for s in ("2","6","22","23"):
            expression = r"YR(\d{4})Q4" if s in ("22","23") else r"YR(\d{4})"
            years = [int(m.group(1)) for t in fields[s, "time"] if (m := re.fullmatch(expression, t))]
            if not years:
                raise ValueError(f"Не удалось распознать периоды источника {s}.")
            result["years"][s] = years
            if s != "2":
                result["countries"][s] = fields[s, "country"]
        _wb_write(key, result)
        return result


def _debt_indicator(codes, source, indicator, periods):
    dates = periods[0] if len(periods) == 1 else min(periods) + ":" + max(periods)
    return _wb_url(f"country/{';'.join(codes)}/indicator/{indicator}", source=source, date=dates)


def _debt_ids(codes, years, creditors=False):
    series = WB_BILATERAL if creditors else ";".join(WB_IDS_SERIES)
    periods = ";".join(f"YR{year}" for year in years)
    partners = "all" if creditors else "WLD"
    return _wb_url(f"sources/6/country/{';'.join(codes)}/series/{series}/time/{periods}/counterpart-area/{partners}")


def _debt_amount(value):
    if value is not None and (type(value) not in (float, int) or not math.isfinite(value)):
        raise ValueError(f"Некорректное числовое значение Всемирного банка: {value!r}")
    return value


def _debt_indicator_values(client, catalog, codes, years, source):
    included = codes if source == "2" else [c for c in codes if c in catalog["countries"][source]]
    allowed = set(years).intersection(catalog["years"][source])
    if not included or not allowed or (source == "23" and not catalog["q23_has_gg"]):
        return {}
    quarter = source != "2"
    indicator = WB_GG if quarter else WB_GDP
    suffix = "Q4" if quarter else ""
    periods = [str(y) + suffix for y in sorted(allowed)]
    url = _debt_indicator(included, source, indicator, periods)
    records = {}
    for row in client.query(url, source=source):
        code = row["countryiso3code"] or row["country"]["id"]
        period = re.fullmatch(r"(\d{4})Q([1-4])" if quarter else r"(\d{4})", row["date"])
        if code not in included or not period or row["indicator"]["id"] != indicator:
            raise ValueError(f"Ответ API содержит данные другого среза: {url}")
        y = int(period.group(1))
        if not min(allowed) <= y <= max(allowed):
            raise ValueError("API вернул наблюдения вне выбранного периода.")
        if quarter and period.group(2) != "4":
            continue
        if y not in allowed or (code, y) in records:
            raise ValueError("Неожиданный или повторный период в ответе ВБ.")
        records[code, y] = _debt_amount(row["value"])
    return records


def _debt_ids_values(client, catalog, codes, years, creditors=False):
    included = [c for c in codes if c in catalog["countries"]["6"]]
    allowed = [y for y in years if y in catalog["years"]["6"]]
    if not included or not allowed:
        return {}
    result = {}
    url = _debt_ids(included, allowed, creditors)
    for row in client.query(url, "ids", "6"):
        dims = {dim["concept"]: dim for dim in row["variable"]}
        code = dims["Country"]["id"]
        time_key, series = dims["Time"]["id"], dims["Series"]["id"]
        partner = dims["Counterpart-Area"]
        if (code not in included or not re.fullmatch("YR[0-9]{4}", time_key)
                or int(time_key[2:]) not in allowed or series not in WB_IDS_SERIES
                or (creditors and series != WB_BILATERAL) or (not creditors and partner["id"] != "WLD")):
            raise ValueError(f"Ответ IDS содержит данные другого среза: {url}")
        key = partner["id"] if creditors else series
        entries = result.setdefault((code, int(time_key[2:])), {})
        if key in entries:
            raise ValueError("Повтор позиции в данных IDS.")
        amount = _debt_amount(row["value"])
        entries[key] = ({"id":key, "name":partner["value"].strip(), "usd":amount, "is_country":key in WB_CREDITOR_COUNTRIES}
                        if creditors else amount)
    return result


def _debt_select(client, catalog, countries, upper, exact):
    remaining = list(countries)
    selections, best = {}, {}
    last = upper
    while remaining and last >= WB_DEBT_FIRST_YEAR:
        # Самый частый запрос за один год; для пробелов повторно запрашиваем только оставшиеся страны.
        span = 1 if last == upper else 10
        years = list(range(last, max(WB_DEBT_FIRST_YEAR-1, last-span), -1))
        client.status(f"Проверяю долг и ВВП за {years[-1]}–{years[0]} гг. · " + ", ".join(remaining))
        with ThreadPoolExecutor(max_workers=4) as pool:
            gdp_f = pool.submit(_debt_indicator_values, client, catalog, remaining, years, "2")
            sdds_f = pool.submit(_debt_indicator_values, client, catalog, remaining, years, "22")
            gdds_f = pool.submit(_debt_indicator_values, client, catalog, remaining, years, "23")
            ids_f = pool.submit(_debt_ids_values, client, catalog, remaining, years)
            gdp, sdds, gdds, totals = gdp_f.result(), sdds_f.result(), gdds_f.result(), ids_f.result()
        for code in remaining.copy():
            has_coverage = (code in catalog["countries"]["6"] or code in catalog["countries"]["22"]
                            or (catalog["q23_has_gg"] and code in catalog["countries"]["23"]))
            for y in years:
                key = (code, y)
                q_source = "22" if sdds.get(key) is not None else ("23" if gdds.get(key) is not None else None)
                gg = (sdds if q_source == "22" else gdds).get(key)
                series = totals.get(key, {})
                point = {"code":code, "year":y, "name":catalog["names"][code], "gdp":gdp.get(key),
                         "ppg":series.get(WB_PPG), "multilateral":series.get(WB_MULTILATERAL),
                         "bonds":series.get(WB_BONDS), "bilateral":series.get(WB_BILATERAL),
                         "gg":gg, "gg_source_id":int(q_source) if q_source else None}
                debt_available = gg is not None or point["ppg"] is not None
                gdp_available = gdp.get(key) is not None and gdp[key] > 0
                if debt_available or gdp_available:
                    best.setdefault(code, point)
                if exact or (gdp_available and (debt_available or not has_coverage)):
                    selections[code] = point
                    remaining.remove(code)
                    break
        last = years[-1] - 1
        if exact:
            break
    for code in remaining:
        selections[code] = best.get(code) or _empty_observation(
            code, catalog["names"][code], upper, "В выбранном периоде нет наблюдений долга и ВВП в базах Всемирного банка."
        )
    return selections


def _debt_attach_creditors(client, catalog, selected):
    selected = {c: p for c, p in selected.items() if not p.get("unavailable_reason")}
    for year in sorted({p["year"] for p in selected.values()}, reverse=True):
        codes = [c for c, p in selected.items() if p["year"] == year]
        client.status(f"Проверяю детализацию IDS по кредиторам за {year} г.")
        by_area = _debt_ids_values(client, catalog, codes, [year], creditors=True)
        for code in codes:
            p = selected[code]
            positions = dict(by_area.get((code, year), {}))
            world = positions.pop("WLD", {}).get("usd")
            if world is not None and p["bilateral"] is not None and not math.isclose(world, p["bilateral"], rel_tol=1e-10, abs_tol=1):
                raise ValueError(f"{code}: расходятся два ответа IDS о двустороннем долге.")
            p["creditors"] = [r for r in positions.values() if r["usd"] is not None]
            links = {"gdp": _debt_indicator([code],"2",WB_GDP,[str(year)]),
                     "ids": _debt_ids([code],[year]), "creditors":_debt_ids([code],[year],True),
                     "qeds22":_debt_indicator([code],"22",WB_GG,[f"{year}Q4"]),
                     "qeds23":_debt_indicator([code],"23",WB_GG,[f"{year}Q4"])}
            if code not in catalog["countries"]["6"]:
                links["ids"] = links["creditors"] = _wb_url("sources/6/country")
            if not catalog["q23_has_gg"]:
                links["qeds23"] = _wb_url("sources/23/series")
            elif code not in catalog["countries"]["23"]:
                links["qeds23"] = _wb_url("sources/23/country")
            if code not in catalog["countries"]["22"]:
                links["qeds22"] = _wb_url("sources/22/country")
            p.update(source_urls=links, gdp_source=links["gdp"], ppg_source=links["ids"] if p["ppg"] is not None else None,
                     creditors_source=links["creditors"] if p["creditors"] else None,
                     gg_source=links.get(f"qeds{p['gg_source_id']}"), retrieved_utc=_wb_now())


def _debt_offline(cache, code, year, exact):
    choices = []
    for path in (cache / "countries" / code).glob("*/*.json"):
        saved = _wb_read(path)
        if not saved:
            continue
        data, releases = saved["result"], saved["releases"]
        if data["code"] != code or path.parent.name != _wb_hash(releases)[:24]:
            continue
        if data["year"] == year or (not exact and WB_DEBT_FIRST_YEAR <= data["year"] <= year):
            gdp = data["gdp"] is not None and data["gdp"] > 0
            debt = data["ppg"] is not None or data["gg"] is not None
            # При запросе последнего года пустая строка строгой выгрузки не должна
            # замещать более ранний сохранённый год с опубликованными показателями.
            quality = 2 if gdp and debt else int(gdp or debt)
            choices.append((data["year"], data["retrieved_utc"], quality, data))
    if not choices:
        raise FileNotFoundError(f"{code}: в локальном кэше нет данных за запрошенный период. Выполни обычную загрузку.")
    if exact:
        return max(choices, key=lambda choice: choice[1])[3]
    newest = {}
    for candidate in choices:
        if candidate[0] not in newest or candidate[1] > newest[candidate[0]][1]:
            newest[candidate[0]] = candidate
    return max(newest.values(), key=lambda choice: (choice[2], choice[0]))[3]

def _empty_observation(code, name, upper, reason):
    return {"code": code, "name": name, "year": upper, "gdp": None, "ppg": None,
            "multilateral": None, "bonds": None, "bilateral": None, "gg": None,
            "gg_source_id": None, "creditors": [], "retrieved_utc": _wb_now(),
            "unavailable_reason": reason}


def fetch_debt(root, countries, year, exact_year=False, force=False, offline=False, progress=None):
    """Получить опубликованные долговые показатели Всемирного банка, годовой ВВП и двусторонние позиции."""
    if type(year) is not int or not WB_DEBT_FIRST_YEAR <= year <= datetime.now().year:
        raise ValueError(f"Допустим год от {WB_DEBT_FIRST_YEAR} до {datetime.now().year}.")
    if offline and force:
        raise ValueError("Для принудительного обновления требуется интернет.")
    codes = [str(c).strip().upper() for c in countries]
    if not codes or len(set(codes)) != len(codes) or any(not re.fullmatch(r"[A-Z]{3}", c) for c in codes):
        raise ValueError("Укажи непустой список уникальных трёхбуквенных кодов стран.")
    latest_period = year == date.today().year and not exact_year
    callback = progress or (lambda message, done: None)
    cache = Path(root) / ".wb-debt-cache"
    results = {}
    def status(message):
        callback(message, len(results))
    wb_to_iso = {}
    for iso in codes:
        wb_code = COUNTRY_DICTIONARY[iso]["wb_code"] if iso in COUNTRY_DICTIONARY else iso
        if not wb_code:
            results[iso] = _empty_observation(iso, country_name(iso), year, "В словаре страны отсутствует код Всемирного банка.")
            status(f"{iso} · нет кода Всемирного банка в словаре")
        else:
            if wb_code in wb_to_iso:
                raise ValueError(f"Две строки запроса ссылаются на одинаковый код ВБ: {wb_code}.")
            wb_to_iso[wb_code] = iso
    if offline:
        for code, iso in wb_to_iso.items():
            results[iso] = dict(_debt_offline(cache, code, year, exact_year), code=iso)
            status(f"{iso} · {results[iso]['year']} · из локального кэша")
        return {"results":[results[iso] for iso in codes], "offline":True, "latest_period":latest_period}
    status("Сверяю даты выпусков IDS, QEDS и WDI")
    releases = _wb_releases(status)
    client = _DebtWB(cache, releases, force, status)
    catalog = client.catalog()
    release_key = _wb_hash(releases)[:24]
    mode = "exact" if exact_year else "latest"
    missing = []
    for code, iso in wb_to_iso.items():
        if code not in catalog["names"]:
            if iso not in COUNTRY_DICTIONARY:
                raise ValueError(f"В справочнике стран Всемирного банка нет: {code}")
            item = _empty_observation(code, country_name(iso), year, "Экономика отсутствует в текущем каталоге Всемирного банка.")
            _wb_write(cache / "countries" / code / release_key / f"{year}-{mode}.json",
                      {"releases": releases, "result": item})
            results[iso] = dict(item, code=iso)
            status(f"{iso} · нет в каталоге Всемирного банка")
            continue
        path = cache / "countries" / code / release_key / f"{year}-{mode}.json"
        saved = None if force else _wb_read(path)
        if saved and saved["releases"] == releases and saved["result"]["code"] == code:
            results[iso] = dict(saved["result"], code=iso)
            status(f"{code} · {results[iso]['year']} · кэш сверён с выпуском ВБ")
        else:
            missing.append(code)
    def load_group(group):
        selected = _debt_select(client, catalog, group, year, exact_year)
        _debt_attach_creditors(client, catalog, selected)
        if _wb_releases(status) != releases:
            raise RuntimeError("Во время загрузки Всемирный банк обновил один из источников. Повтори запуск.")
        return selected

    groups = [missing[start:start + 12] for start in range(0, len(missing), 12)]
    # Одновременно загружаются две группы: до восьми запросов к ВБ.
    with ThreadPoolExecutor(max_workers=2) as pool:
        for selected in pool.map(load_group, groups):
            for code, item in selected.items():
                path = cache / "countries" / code / release_key / f"{year}-{mode}.json"
                _wb_write(path, {"releases": releases, "result": item})
                results[wb_to_iso[code]] = dict(item, code=wb_to_iso[code])
                status(f"{code} · {item['year']} · данные готовы")
    return {"results": [results[code] for code in codes], "offline":False, "releases":releases, "latest_period":latest_period}


# Реестр вручную проверенных выводов страновых докладов МВФ.
# Дата проверки и год публикации хранятся отдельно от периода денежной статистики.
# Поля записи: общий риск, год и номер доклада, первичный источник, место в тексте, дата проверки.
DEBT_RISK_REPORTS = {
    "KGZ": (
        "умеренный", 2026, "26/163",
        "https://www.elibrary.imf.org/view/journals/002/2026/163/article-A003-en.xml",
        "Debt Sustainability Analysis, сводная таблица: общий и внешний риск долговых затруднений – умеренный.", "2026-12-08",
    ),
    "TJK": (
        "высокий", 2026, "26/001",
        "https://www.imf.org/-/media/files/publications/cr/2026/english/1tjkea2026001-source-pdf.pdf#page=13",
        "Обзор МВФ, стр. 13 PDF. Подтверждён высокий риск долговых затруднений по DSA из доклада 25/169.", "2026-12-08",
    ),
    "AZE": (
        "низкий", 2026, "26/112",
        "https://www.elibrary.imf.org/view/journals/002/2026/112/article-A001-en.xml",
        "Annex III, Table III.1. Общий риск суверенного стресса – низкий.", "2026-12-08",
    ),
    "TKM": (
        None, None, None, "https://www.imf.org/en/countries/tkm",
        "Консультации завершены в сентябре 2026 года. Власти не дали согласия на публикацию доклада.", "2026-12-08",
    ),
    "BLR": (
        None, None, None, "https://www.imf.org/en/countries/blr",
        "Последние консультации по статье IV рассмотрены Советом МВФ в январе 2019 года. Актуальная оценка отсутствует.", "2026-12-08",
    ),
    "CUB": (
        None, None, None, "https://www.imf.org/external/np/sec/memdir/memdate.htm",
        "Куба прекратила членство в МВФ в 1964 году. Сноска 7 справочника МВФ.", "2026-12-08",
    ),
    "BRN": (
        None, 2026, '26/253',
        'https://www.elibrary.imf.org/view/journals/002/2026/253/article-A001-en.xml',
        'Table 1, footnote 2. Формальная категория риска не присвоена в этой выгрузке.', '2026-11-06',
    ),
    "VNM": (
        'низкий', 2025, '25/283',
        'https://www.imf.org/en/-/media/files/publications/cr/2025/english/1vnmea2025001-source-pdf.pdf',
        'Annex VIII, Figure 1, p. 49', '2026-11-06',
    ),
    "IDN": (
        'низкий', 2026, '26/010',
        'https://www.imf.org/-/media/files/publications/cr/2026/english/1idnea2026001-source-pdf.pdf',
        'Annex III, Figure 1, p. 65', '2026-11-06',
    ),
    "CHN": (
        'умеренный', 2026, '26/044',
        'https://www.imf.org/-/media/files/publications/cr/2026/english/1chnea2026001-source-pdf.pdf',
        'Appendix V, Figure 1', '2026-11-06',
    ),
    "MYS": (
        'умеренный', 2026, '26/055',
        'https://www.imf.org/-/media/files/publications/cr/2026/english/1mysea2026001-source-pdf.pdf',
        'Annex VII, Figure 1, p. 53', '2026-11-06',
    ),
    "SGP": (
        'низкий', 2026, '26/185',
        'https://www.imf.org/-/media/files/publications/cr/2026/english/1sgpea2026001.pdf',
        'Annex VII, Table 1, p. 71', '2026-11-06',
    ),
    "THA": (
        'умеренный', 2026, '26/041',
        'https://www.imf.org/-/media/files/publications/cr/2026/english/1thaea2026001-source-pdf.pdf',
        'Annex VII, Figure 1, p. 58', '2026-11-06',
    ),
    "PHL": (
        'низкий', 2025, '25/333',
        'https://www.imf.org/-/media/files/publications/cr/2025/english/1phlea2025001-source-pdf.pdf',
        'Annex IV, Figure 1', '2026-11-06',
    ),
    "USA": (
        'низкий', 2026, '26/076',
        'https://www.imf.org/-/media/files/publications/cr/2026/english/1usaea2026001.pdf',
        'Annex II, Figure 1, p. 55', '2026-11-06',
    ),
    "KOR": (
        'низкий', 2025, '25/308',
        'https://www.imf.org/-/media/files/publications/cr/2025/english/1korea2025003-source-pdf.pdf',
        'Annex II, Figure 1, p. 50', '2026-11-06',
    ),
    "JPN": (
        'умеренный', 2026, '26/075',
        'https://www.imf.org/-/media/files/publications/cr/2026/english/1jpnea2026001.pdf',
        'Figure 1, p. 55', '2026-11-06',
    ),
    "MEX": (
        'умеренный', 2025, '25/286',
        'https://www.imf.org/en/-/media/files/publications/cr/2025/english/1mexea2025001-source-pdf.pdf',
        'Annex IV, Figure 1, p. 53', '2026-11-06',
    ),
    "BRA": (
        'умеренный', 2026, '26/191',
        'https://www.elibrary.imf.org/view/journals/002/2026/191/article-A001-en.xml',
        'Пункт 18. Annex III. Staff оценивает риски долговых затруднений как умеренные.', '2026-11-20',
    ),
    "IND": (
        'умеренный', 2025, '25/314',
        'https://www.imf.org/-/media/files/publications/cr/2025/english/1indea2025003-source-pdf.pdf',
        'Annex V, Figure 1, PDF p. 60. Overall: Moderate.', '2026-11-20',
    ),
    "SAU": (
        'низкий', 2026, '26/210',
        'https://www.elibrary.imf.org/view/journals/002/2026/210/article-A001-en.xml',
        'Пункт 29. Annex IV. Overall risk of sovereign stress: Low.', '2026-11-20',
    ),
    "TUR": (
        'низкий', 2026, '26/043',
        'https://www.imf.org/-/media/files/publications/cr/2026/english/1turea2026001-source-pdf.pdf',
        'Annex VII, Table 1, PDF p. 71. Overall: Low.', '2026-11-20',
    ),
    "ZAF": (
        'умеренный', 2026, '26/034',
        'https://www.imf.org/-/media/files/publications/cr/2026/english/1zafea2026001-source-pdf.pdf',
        'Annex IV, Figure 1, PDF p. 56. Overall: Moderate.', '2026-11-20',
    ),
    "DEU": (
        "низкий", 2026, "26/036",
        "https://www.imf.org/-/media/files/publications/cr/2026/english/1deuea2026001.pdf",
        "Annex II, Figure 1. Итоговая оценка по всем горизонтам – низкий риск.", "2026-11-30",
    ),
    "ITA": (
        "умеренный", 2026, "26/193",
        "https://www.elibrary.imf.org/view/journals/002/2026/193/article-A001-en.xml",
        "Annex IV, Table 1 и пункт 26. Общий риск – умеренный, среднесрочный – высокий.", "2026-11-30",
    ),
    "GBR": (
        "низкий", 2026, "26/172",
        "https://www.elibrary.imf.org/view/journals/002/2026/172/article-A001-en.xml",
        "Annex V, пункт 4. Итоговая оценка сотрудников МВФ – низкий риск.", "2026-11-30",
    ),
    "FRA": (
        "умеренный", 2026, "26/187",
        "https://www.elibrary.imf.org/view/journals/002/2026/187/article-A001-en.xml",
        "Annex VI. МВФ оценивает общий риск как умеренный, краткосрочный – как низкий.", "2026-11-30",
    ),
    "CAN": (
        "низкий", 2026, "26/012",
        "https://www.elibrary.imf.org/view/journals/002/2026/012/article-A001-en.xml",
        "Annex III, вводный абзац. Общая оценка сотрудников МВФ – низкий риск.", "2026-11-30",
    ),
    "AUS": (
        None, 2026, "26/277",
        "https://doi.org/10.5089/9798229065924.002",
        "Доклад от 26.11.2026. Итоговую категорию риска в этом выпуске подтвердить не удалось. "
        "В предыдущем докладе 26/038, Annex III, была оценка «низкий».", "2026-11-30",
    ),
    "ARG": (
        "высокий", 2026, "26/105",
        "https://www.imf.org/-/media/files/publications/cr/2026/english/1argea2026001.pdf",
        "Annex II, Table 1, печатная стр. 66. Итоговый риск – высокий, среднесрочный – умеренный.", "2026-11-30",
    ),
}


def debt_risk(code):
    """Вернуть вывод МВФ и реквизиты последнего вручную проверенного странового доклада."""
    report = DEBT_RISK_REPORTS.get(code)
    if report is None:
        report = (None, None, None, None, "Для этой страны доклад МВФ ещё не проверен.", None)
    rating, year, number, url, locator, checked = report
    framework = None
    if rating is not None:
        framework = "IMF / World Bank LIC DSF" if code in {"KGZ", "TJK"} else "IMF SRDSF"
    return {
        "rating": rating, "rating_year": year, "rating_report": number, "rating_url": url,
        "rating_locator": locator, "rating_framework": framework,
        "rating_checked": checked,
    }


from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree
from zipfile import ZipFile
import math
import os

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter


# Шаблон debt: A:CS, в L и O оставлены свободные разделители.
_DEBT_FIXED_CREDITORS = [
    "China", "France", "United Kingdom", "Germany, Fed. Rep. of", "Saudi Arabia", "Japan",
    "Kuwait", "United States", "United Arab Emirates", "India", "Russian Federation", "Israel",
    "Italy", "South Africa", "Switzerland", "Korea, Republic of", "Spain", "Portugal",
    "Netherlands", "Belgium", "Libya", "Austria", "Algeria", "Hungary", "Ireland",
    "Canada", "Cote D`Ivoire, Republic Of", "Turkiye", "Hong Kong", "Brazil", "Bahrain",
    "Czechia", "Angola", "Iraq", "Denmark", "Egypt", "Poland", "Iran, Islamic Republic Of",
    "Serbia", "Sweden", "Romania", "Mauritius", "Luxembourg", "Qatar", "Oman", "Congo, Rep.",
    "Bulgaria", "Finland", "Norway", "Togo", "Croatia", "Tanzania", "Equatorial Guinea",
    "Cameroon", "Venezuela, Republic Bolivarian", "Pakistan", "Nigeria", "Argentina",
    "Morocco", "Greece", "Thailand", "Namibia", "Liberia", "Bahamas", "Uganda", "Benin",
    "Chad", "Senegal", "Mali", "Australia",
]
DEBT_HEADERS = [
    "country_name, 2024", "rating", "ppg_debt_to_gdp_pct", "multilateral_gdp", "bonds_gdp",
    "top1_debt_country", "top1_debt_value", "top2_debt_country", "top2_debt_value", "others",
    "source", None, "isDebtZero", "debt_alt_comment", None, "top1_bilateral_creditor",
    "top1_pct_of_ppg", "top2_bilateral_creditor", "top2_pct_of_ppg",
    "bilateral_by_creditor_sum_usd", "bilateral_by_creditor_sum_pct_of_ppg",
    *[f"{country}_pct_of_ppg" for country in _DEBT_FIXED_CREDITORS],
    "debt_year", "gg_external_debt_usd", "gg_external_debt_gdp_pct",
    "rating_report_year", "rating_framework", "bilateral_unallocated_usd",
]


def prepare_debt_rows(dataset):
    """Выбрать два крупнейших государства-кредитора и сохранить охват каждой серии."""
    result = []
    for observation in dataset["results"]:
        row = dict(observation)
        code, year = row["code"], row["year"]
        row["name"], row["name_ru"] = DEBT_COUNTRY_LABELS.get(code, (row["name"], row["name"]))
        row.update(debt_risk(code))
        notes = []
        row["source"] = "Всемирный банк IDS"
        row["gg_zero_inferred"] = False
        if (code, year) == ("SGP", 2024) and row["ppg"] is None:
            row.update(ppg=0, source="МВФ, IMF 25/192", ppg_source="https://www.imf.org/-/media/Files/Publications/CR/2025/English/1sgpea2025001-source-pdf.ashx")
            for component in ("multilateral", "bonds", "bilateral"):
                if row[component] is None:
                    row[component] = 0
            notes.append("Внешний публичный долг за 2024 год равен нулю по IMF 25/192, Annex VI, Table 3, p. 61.")
        if (code, year) == ("BRN", 2024) and row["gg"] is None:
            row.update(gg=0, gg_zero_inferred=True, gg_source="https://www.elibrary.imf.org/view/journals/002/2026/253/article-A001-en.xml")
            notes.append("Ноль по сектору госуправления выведен из указания об отсутствии госдолга в IMF 26/253, Table 1, footnote 2. Гарантии отдельно не оценены.")
        row["debt_year"] = year if row["ppg"] is not None or row["gg"] is not None else None
        if row["debt_year"] is None and row["gdp"] is not None:
            notes.append(f"Данные о долге отсутствуют. За {year} год в строке приведён только ВВП.")
        if row["ppg"] is None:
            row["source"] = "PPG недоступен" if row["gg"] is None else "PPG недоступен; см. внешний долг госуправления"
            notes.append(f"За {year} год в IDS нет опубликованного итога PPG.")
            if row["gg"] is not None:
                notes.append("Внешний долг сектора госуправления приведён отдельно в CO:CP и на листе «Обзор».")
        if row["gg"] is None:
            notes.append(f"За IV квартал {year} года нет значения внешнего долга сектора госуправления.")
        if not row["gdp"]:
            notes.append("Доли ВВП не рассчитаны: положительный годовой ВВП отсутствует.")
        countries = [p for p in row["creditors"] if p["is_country"] and p["usd"] > 0]
        row["top"] = sorted(countries, key=lambda p: (-p["usd"], p["id"]))[:2]
        row["creditor_sum"] = None
        row["unallocated"] = None
        if row["creditors"] or row["bilateral"] == 0:
            row["creditor_sum"] = math.fsum(p["usd"] for p in row["creditors"])
            row["unallocated"] = math.fsum(p["usd"] for p in row["creditors"] if not p["is_country"])
        row["complete_split"] = row["creditor_sum"] is not None and row["bilateral"] is not None and math.isclose(
            row["creditor_sum"], row["bilateral"], rel_tol=1e-9, abs_tol=1)
        if not row["complete_split"] and row["ppg"] is not None:
            notes.append("Нет полной сверенной разбивки двустороннего долга. Показаны доступные позиции по кредиторам.")
        row["note"] = " ".join(notes) or None
        if row.get("unavailable_reason"):
            row["note"] = row["unavailable_reason"]
            row["year"] = None
        result.append(row)
    return result


_DEBT_MONEY = '#,##0.00'
_DEBT_PERCENT = '0.000'
_DEBT_CENTER = Alignment(vertical="center")
_DEBT_WRAP = Alignment(vertical="center", wrap_text=True)


def _debt_header(sheet, columns, freeze="B2"):
    sheet.freeze_panes = freeze
    sheet.sheet_view.showGridLines = False
    sheet.row_dimensions[1].height = 43
    font = Font(name="Arial", color="FFFFFF", bold=True, size=10)
    fill = PatternFill("solid", fgColor="264F61")
    alignment = Alignment(vertical="center", horizontal="center", wrap_text=True)
    for index, (text, width) in enumerate(columns, 1):
        cell = sheet.cell(1, index, text)
        cell.font, cell.fill, cell.alignment = font, fill, alignment
        sheet.column_dimensions[get_column_letter(index)].width = width


def _debt_put(sheet, row, column, value, fmt=None, *, wrap=False, link=False):
    if value is None:
        return
    cell = sheet.cell(row, column, value)
    if isinstance(value, str):
        cell.data_type = "s"
    if link and isinstance(value, str) and value.startswith("https://"):
        cell.hyperlink = value
        cell.style = "Hyperlink"
    cell.alignment = _DEBT_WRAP if wrap else _DEBT_CENTER
    if fmt:
        cell.number_format = fmt


def _debt_formula(sheet, cache, row, column, formula, value, fmt=_DEBT_PERCENT):
    if value is None:
        return
    cell = sheet.cell(row, column, "=" + formula)
    cell.alignment = _DEBT_CENTER
    cell.number_format = fmt
    cache[sheet.title][cell.coordinate] = value


def _debt_ratio(sheet, cache, row, column, numerator_ref, denominator_ref, numerator, denominator):
    if numerator is not None and denominator is not None and denominator > 0:
        formula = f'IF(AND(COUNT({numerator_ref},{denominator_ref})=2,{denominator_ref}>0),{numerator_ref}/{denominator_ref}*100,"")'
        _debt_formula(sheet, cache, row, column, formula, numerator / denominator * 100)


def _debt_save(book, cache, folder, rows, *, full_export):
    """Записать формулы и вычисленные значения в одной книге, затем опубликовать готовый файл."""
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    years = sorted({r["year"] for r in rows if r["year"] is not None})
    period = "-".join(map(str, sorted(set(years[:1] + years[-1:])))) if years else "без_наблюдений"
    folder.mkdir(exist_ok=True, parents=True)
    prefix = f"Внешний_долг_{len(rows)}_{period}_{stamp}"
    with TemporaryDirectory(prefix=".долг-", dir=folder) as work:
        filename, final = Path(work) / "raw.xlsx", Path(work) / "cached.xlsx"
        book.save(filename)
        maps = {f"xl/worksheets/sheet{i}.xml": cache[s.title] for i, s in enumerate(book, 1) if cache[s.title]}
        ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
        with ZipFile(filename) as src, ZipFile(final, "w") as dest:
            for info in src.infolist():
                data = src.read(info)
                if info.filename in maps:
                    expected = maps[info.filename]
                    parsed = ElementTree.fromstring(data)
                    found = set()
                    for cell in parsed.iter(ns + "c"):
                        key = cell.attrib["r"]
                        if key in expected:
                            if cell.find(ns + "f") is None:
                                raise ValueError(f"В ячейке {key} ожидалась формула.")
                            cell.find(ns + "v").text = str(expected[key])
                            found.add(key)
                    if found != set(expected):
                        raise ValueError("Не удалось записать результаты формул.")
                    data = ElementTree.tostring(parsed, encoding="utf-8")
                dest.writestr(info, data)
        target = folder / ("Внешний_долг_все_страны.xlsx" if full_export else f"{prefix}.xlsx")
        if not full_export and target.exists():
            target = folder / f"{prefix}_{Path(work).name.split('-')[-1]}.xlsx"
        os.replace(final, target)
    return target


def write_debt_workbook(root, rows, dataset, *, latest_file=False, output_dir=None):
    """Сохранить шаблон debt, обзор, исходные суммы, кредиторов и описание источников."""
    if not rows:
        raise ValueError("Нет строк для книги внешнего долга.")
    book = Workbook()
    debt = book.active
    debt.title = "debt"
    overview, data, cred, guide = [book.create_sheet(title) for title in ("Обзор", "Данные", "Кредиторы", "Методика")]
    cache = {s.title: {} for s in book}
    widths = [24,18,23,23,19,29,24,29,23,21,50,4,15,78,4,29,23,29,23,28,28] + [28]*70 + [14,26,25,17,44,30]
    headers = DEBT_HEADERS.copy()
    latest_debt_year = max((r["debt_year"] for r in rows if r["debt_year"] is not None), default=None)
    if latest_debt_year is None:
        headers[0] = f"country_name, {date.today().year} (год выгрузки, данных о долге нет)"
    else:
        headers[0] = f"country_name, {latest_debt_year}"
    _debt_header(debt, zip(headers, widths, strict=True))
    _debt_header(overview, [("Страна",24),("PPG, млрд долл. США",23),("PPG, % ВВП",19),
        ("Внешний долг госуправления, млрд долл. США",28),("Внешний долг госуправления, % ВВП",28),
        ("Оценка долгового риска МВФ",25),("Год отчёта МВФ",17),("Год данных",16),("Примечание",85)])
    data_columns = [
        ("Страна",26),("Код",11),("Год",12),("ВВП, долл. США",25),("PPG, долл. США",25),
        ("Международные организации, долл. США",26),("Облигации PPG, долл. США",26),("Двусторонний долг, долл. США",26),
        ("Кредитор № 1",32),("Кредитор № 1, долл. США",26),("Кредитор № 2",32),("Кредитор № 2, долл. США",26),
        ("Сумма позиций кредиторов, долл. США",26),("Нераспределено по странам, долл. США",26),
        ("Внешний долг госуправления, долл. США",28),("Риск МВФ",20),("Год отчёта",14),("№ отчёта",17),
        ("Нулевой долг госуправления выведен из отчёта",26),("Примечание",85),(None,4),
        ("Источник PPG",65),("Источник долга госуправления",65),("Источник ВВП",65),("Источник оценки МВФ",65),
        ("Место в отчёте МВФ",78),("Источник кредиторов",65),("Рамка оценки МВФ",46),
        ("Дата проверки отчёта МВФ",22),("Дата получения данных ВБ, UTC",32)]
    _debt_header(data, data_columns)
    _debt_header(cred, [("Страна-заёмщик",26),("Код страны",13),("Год",12),("Кредитор",36),("Код кредитора ВБ",17),
        ("Тип кредитора",24),("Двусторонний долг, долл. США",28),("Доля PPG, %",23),(None,4),("Источник",65)])
    _debt_header(guide, [("Показатель",32),("Определение и источник",108)], "A2")
    guidance = [
        ("Шаблон", "Лист debt повторяет все 97 полей шаблона A:CS. В CN (debt_year) указан год наблюдения по долгу. Если имеется только ВВП, его год указан на листе «Данные», а CN оставлен пустым."),
        ("PPG", "Долгосрочный внешний государственный и гарантированный государством долг перед нерезидентами. Источник – International Debt Statistics Всемирного банка."),
        ("Госуправление", "QEDS, долг сектора General Government перед нерезидентами на конец IV квартала, все сроки. На листе debt это CO (доллары США) и CP (% ВВП)."),
        ("ВВП", "Номинальный ВВП за тот же календарный год в текущих долларах США: WDI, NY.GDP.MKTP.CD."),
        ("Доли", "Число 8,95 означает 8,95%. На debt знаменатель для C:J – ВВП, а для Q, S, U и стран-кредиторов в V:CM – итог PPG."),
        ("Кредиторы", "В топ входят до двух отдельных стран с положительной суммой. Совместные и нераспределённые кредиторы учитываются в сумме позиций и остаются в прочих."),
        ("Прочие", "Из PPG вычтены долг международным организациям, облигации и позиции двух крупнейших стран-кредиторов. Расчёт выполняется при доступной разбивке."),
        ("Пропуски", "Пустая ячейка означает отсутствие опубликованного значения или данных, необходимых для расчёта. Опубликованное нулевое значение сохраняется числом."),
        ("Риск МВФ", "Используется опубликованная оценка долгового риска из странового отчёта. Её год и источник приводятся отдельно от года долговой статистики. Список проверенных документов встроен в загрузчик и обновляется вручную. Методика указана отдельно в rating_framework: SRDSF для риска суверенного стресса, LIC DSF для общего риска долговых затруднений."),
        ("Режим выгрузки", "Использован локальный кэш без проверки новых публикаций." if dataset.get("offline") else "При сборке проверены публикации Всемирного банка."),
    ]
    guidance.append(("Год в A1", "Заголовок A1 листа debt показывает самый свежий год наблюдения по долгу среди выбранных стран. Год для каждой страны указан в CN. Если наблюдений нет по всем странам, в A1 указан год формирования книги с пояснением."))
    for j, (label, text) in enumerate(guidance, 2):
        _debt_put(guide, j, 1, label)
        _debt_put(guide, j, 2, text, wrap=True)
        guide.row_dimensions[j].height = 42
    creditor_row = 1
    for n, row in enumerate(rows, 2):
        ppg, gg, gdp = row["ppg"], row["gg"], row["gdp"]
        tops = row["top"] + [{}] * (2 - len(row["top"]))
        one, two = tops
        raw = [row["name"],row["code"],row["year"],gdp,ppg,row["multilateral"],row["bonds"],row["bilateral"],
            one.get("name"),one.get("usd"),two.get("name"),two.get("usd"),row["creditor_sum"],row["unallocated"],gg,
            row.get("rating"),row.get("rating_year"),row.get("rating_report"),"да" if row["gg_zero_inferred"] else "нет",
            row["note"],None,row.get("ppg_source"),row.get("gg_source"),row.get("gdp_source"),row.get("rating_url"),
            row.get("rating_locator"),row.get("creditors_source"),row.get("rating_framework"),row.get("rating_checked"),row.get("retrieved_utc")]
        for i, value in enumerate(raw, 1):
            _debt_put(data,n,i,value,_DEBT_MONEY if i in (4,5,6,7,8,10,12,13,14,15) else None,
                      wrap=i in (9,11,20,22,23,24,25,26,27,28), link=i in (22,23,24,25,27))
        data.row_dimensions[n].height = 70
        for i, value in ((1,row["name"]),(2,row.get("rating")),(6,one.get("name")),(8,two.get("name")),
                         (11,row["source"]),(13,("yes" if ppg == 0 else "no") if ppg is not None else None),
                         (14,row["note"]),(16,one.get("name")),(18,two.get("name")),(92,row["debt_year"]),
                         (95,row.get("rating_year")),(96,row.get("rating_framework"))):
            _debt_put(debt,n,i,value,wrap=i in (6,8,11,14,16,18,96))
        debt.row_dimensions[n].height = 60
        dref = lambda letter: f"'Данные'!{letter}{n}"
        for col, raw_col, val in ((3,"E",ppg),(4,"F",row["multilateral"]),(5,"G",row["bonds"]),
                                 (7,"J",one.get("usd")),(9,"L",two.get("usd")),(94,"O",gg)):
            _debt_ratio(debt,cache,n,col,dref(raw_col),dref("D"),val,gdp)
        if ppg == 0 and row["bilateral"] == 0 and not row["top"]:
            for col in (7, 9):
                _debt_ratio(debt,cache,n,col,dref("H"),dref("D"),0,gdp)
        for col, raw_col, val in ((17,"J",one.get("usd")),(19,"L",two.get("usd")),(21,"M",row["creditor_sum"])):
            _debt_ratio(debt,cache,n,col,dref(raw_col),dref("E"),val,ppg)
        for col, raw_col, val in ((20,"M",row["creditor_sum"]),(93,"O",gg),(97,"N",row["unallocated"])):
            _debt_formula(debt,cache,n,col,dref(raw_col),val,_DEBT_MONEY)
        terms = [ppg, row["multilateral"], row["bonds"]]
        if all(v is not None for v in terms) and gdp and gdp > 0 and row["complete_split"]:
            residual = ppg - row["multilateral"] - row["bonds"] - math.fsum(p["usd"] for p in row["top"])
            if residual < -max(1, abs(ppg) * 1e-9):
                raise ValueError(f"{row['code']}: сумма частей PPG выше итога.")
            _debt_formula(debt,cache,n,10,f'C{n}-SUM(D{n}:E{n},G{n},I{n})',residual / gdp * 100)
        for i,v in ((1,row["name_ru"]),(6,row.get("rating")),(7,row.get("rating_year")),(8,row["debt_year"]),(9,row["note"])):
            _debt_put(overview,n,i,v,wrap=i==9)
        overview.row_dimensions[n].height = 56
        for col, raw_col, val in ((2,"E",ppg),(4,"O",gg)):
            if val is not None:
                _debt_formula(overview,cache,n,col,dref(raw_col)+"/1000000000",val/1e9,_DEBT_MONEY)
        _debt_ratio(overview,cache,n,3,dref("E"),dref("D"),ppg,gdp)
        _debt_ratio(overview,cache,n,5,dref("O"),dref("D"),gg,gdp)
        for p in sorted(row["creditors"], key=lambda x: (-x["usd"],x["id"])):
            creditor_row += 1
            details = [row["name"],row["code"],row["year"],p["name"],p["id"],
                       "Страна" if p["is_country"] else "Нераспределено",p["usd"],None,None,row.get("creditors_source")]
            for i, value in enumerate(details, 1):
                _debt_put(cred,creditor_row,i,value,_DEBT_MONEY if i==7 else None,wrap=i in (4,10),link=i==10)
            cred.row_dimensions[creditor_row].height = 43
            _debt_ratio(cred,cache,creditor_row,8,f"G{creditor_row}",dref("E"),p["usd"],ppg)
            if p["is_country"] and p["name"] in _DEBT_FIXED_CREDITORS and ppg and ppg > 0:
                column = 22 + _DEBT_FIXED_CREDITORS.index(p["name"])
                _debt_formula(debt,cache,n,column,f"'Кредиторы'!H{creditor_row}",p["usd"] / ppg * 100)
    for s in book:
        s.auto_filter.ref = s.dimensions
    try:
        full_export = (dataset.get("latest_period", latest_file)
                       and len(rows) == len(COUNTRY_DICTIONARY)
                       and {row["code"] for row in rows} == COUNTRY_DICTIONARY.keys())
        if output_dir is None:
            output_dir = Path(root) if full_export else Path.home() / "Downloads"
        return _debt_save(book, cache, Path(output_dir).expanduser().resolve(), rows, full_export=full_export)
    finally:
        book.close()


from decimal import Decimal, ROUND_HALF_UP
from openpyxl import load_workbook

SOURCE_COLUMNS = {'debt_level': 'rating', 'ppg_debt_to_gdp_pct': 'ppg_debt_to_gdp_pct',
                  'multilateral_gdp': 'multilateral_gdp', 'bonds_gdp': 'bonds_gdp',
                  'top1_debt_country': 'top1_debt_country', 'top1_debt_value': 'top1_debt_value',
                  'top2_debt_country': 'top2_debt_country', 'top2_debt_value': 'top2_debt_value',
                  'debt_others': 'others', 'debt_source': 'source',
                  'debt_is_zero': 'isDebtZero', 'debt_alt_comment': 'debt_alt_comment'}

NUMERIC_KEYS = ('ppg_debt_to_gdp_pct', 'multilateral_gdp', 'bonds_gdp',
                'top1_debt_value', 'top2_debt_value', 'debt_others')

CHART_ID = 'p1-debt_treemap'

CREDITORS = {'Japan': 'Япония', 'Russian Federation': 'Россия', 'Germany, Fed. Rep. of': 'Германия',
             'France': 'Франция', 'Kuwait': 'Кувейт', 'China': 'Китай', 'Sweden': 'Швеция',
             'United Arab Emirates': 'ОАЭ'}

def build_debt_chart(record):
    if record['debt_status'] != 'reported':
        return None
    nodes = []
    for path, key, color in [(['Международные организации', 'Международные организации'], 'multilateral_gdp', '#80B5DC'),
                             (['Облигации', 'Облигации'], 'bonds_gdp', '#C0DAEE')]:
        if record[key] > 0:
            nodes.append({'path': path, 'value': record[key] / 100, 'color': color})
    for index in (1, 2):
        value = record[f'top{index}_debt_value']
        if value > 0:
            raw = record[f'top{index}_debt_country']
            nodes.append({'path': ['Двусторонние кредиты', CREDITORS.get(raw, raw)],
                          'value': value / 100, 'color': '#112C3F'})
    if record['debt_others'] > 0:
        nodes.append({'path': ['Двусторонние кредиты', 'Другие'], 'value': record['debt_others'] / 100, 'color': '#112C3F'})
    return {'kind': 'treemap', 'nodes': nodes, 'empty': False,
            'sourceYear': record['debt_year'], 'sourceUnit': 'percent-gdp', 'valueScale': .01,
            'totalShare': record['ppg_debt_to_gdp_pct'] / 100,
            'nativeTitle': f'Внешний публичный и гарантированный долг, {record["debt_year"]} г., % ВВП'}

def build_debt_text(record):
    year = record['debt_year']
    total = record['ppg_debt_to_gdp_pct']
    level = 'нет данных' if total is None else f'{Decimal(str(total)).quantize(Decimal("1"), rounding=ROUND_HALF_UP)}% ВВП'
    caption = [[f'Внешний публичный и гарантированный долг в {year} г. – {level}']]
    if record.get('debt_level'):
        caption.append(['Риск невыплаты – ', record['debt_level']])
    source = record.get('debt_source') or ''
    urls = record.get('debt_source_urls') or []
    source_text = [['Источник: ', {'t': source, 'href': urls[0]}]] if source and urls else [[f'Источник: {source}' if source else '']]
    note = [[record.get('debt_alt_comment') or '']]
    gg_value = record.get('debt_gg_external_debt_gdp_pct')
    gg_year = record.get('debt_gg_year')
    if record['debt_status'] == 'unavailable' and gg_value is not None and gg_year is not None:
        amount = Decimal(str(gg_value)).quantize(Decimal('1'), rounding=ROUND_HALF_UP)
        note = [[f'Внешний долг сектора госуправления – {amount}% ВВП, {gg_year} г.']]
        comment = record.get('debt_alt_comment') or ''
        note.extend([[part] for part in re.split(r'(?<=\.)\s+(?=[А-ЯA-Z])', comment, maxsplit=1) if part])
        if record.get('debt_gg_source'):
            period = record.get('debt_gg_period') or f'{gg_year} г.'
            source_text = [[f'Источник: {record["debt_gg_source"]}, {period}, сектор госуправления. PPG – нет данных.']]
    return {'p1-debt_title': [['Финансы']], 'p1-debt_caption': caption,
            'p1-debt_source': source_text, 'p1-debt_note': note}


SHEET_COLUMNS = {
    source: key for key, source in SOURCE_COLUMNS.items() if key != "debt_is_zero"
}
SHEET_COLUMNS.update({key: key for key in (
    "isDebtZero", "debt_year", "gg_external_debt_usd", "gg_external_debt_gdp_pct",
    "rating_report_year", "rating_framework", "source_ppg_url", "source_gg_url",
)})
PERCENT_COLUMNS = {*NUMERIC_KEYS, "gg_external_debt_gdp_pct"}
NUMBER_COLUMNS = {*PERCENT_COLUMNS, "gg_external_debt_usd", "debt_year", "rating_report_year"}


def country_scope():
    return [{"code": code, "name": country["ru"], "nameWb": country["wb"], "nameImf": country["imf"]}
            for code, country in COUNTRY_DICTIONARY.items()]


def make_brief(debt, code):
    record = {key: debt[column] for key, column in SOURCE_COLUMNS.items()}
    total, year = record["ppg_debt_to_gdp_pct"], debt["debt_year"]
    gg = debt["gg_external_debt_gdp_pct"]
    ppg_url = debt["source_ppg_url"]
    gg_url = debt["source_gg_url"]
    urls = [url for url in (ppg_url, gg_url) if url]
    record.update(
        debt_status="unavailable" if total is None else "zero" if total == 0 else "reported",
        debt_source_sheet="debt", debt_year=year, debt_source_urls=urls,
        debt_gg_external_debt_gdp_pct=gg, debt_gg_external_debt_usd=debt["gg_external_debt_usd"],
        debt_gg_year=year if gg is not None else None, debt_gg_source="QEDS" if gg_url else None,
        debt_source_unit="percent-gdp", debt_is_zero=record["debt_is_zero"] == "yes",
    )
    text = build_debt_text(record)
    if year is None:
        text["p1-debt_caption"] = [["Внешний государственный и гарантированный государством долг – нет данных."]]
        text["p1-debt_note"] = [["В IDS и QEDS нет опубликованных значений по внешнему долгу."]]
    if debt["rating"] and debt["rating_framework"]:
        risk = "Риск суверенного стресса" if "SRDSF" in debt["rating_framework"] else "Риск долговых затруднений"
        text["p1-debt_caption"] = [text["p1-debt_caption"][0], [f"{risk} – {debt['rating']} (МВФ, {debt['rating_report_year']} г.)"]]
    if not ppg_url and not gg_url:
        text["p1-debt_source"] = [["Источник: Всемирный банк, IDS и QEDS."]]
    if not COUNTRY_DICTIONARY[code]["wb_code"] and year is None:
        text["p1-debt_note"] = [["В словаре для этой страны отсутствует код Всемирного банка."]]
        text["p1-debt_source"] = [["Источник: словарь стран и территорий."]]
    chart = None
    if record["debt_status"] == "reported":
        keys = ("multilateral_gdp", "bonds_gdp", "top1_debt_value", "top2_debt_value", "debt_others")
        parts = [record[key] for key in keys]
        if all(value is not None for value in parts):
            if not math.isclose(sum(parts), total, abs_tol=1e-8):
                raise ValueError(f"Сумма компонентов долга расходится с итогом для {code}.")
            chart = build_debt_chart(record)
        else:
            text["p1-debt_note"] = [["Полная разбивка долга по кредиторам отсутствует."]]
    return {"data": record, "text": text, "charts": {CHART_ID: chart}}


def prepare_payload(path):
    workbook = load_workbook(path, data_only=True, read_only=True)
    try:
        raw_rows = iter(workbook["Данные"].values)
        raw_headers = next(raw_rows)
        by_name = {}
        for row in raw_rows:
            raw = dict(zip(raw_headers, row))
            if raw["Страна"] in by_name:
                raise ValueError("Название страны повторяется на листе «Данные».")
            by_name[raw["Страна"]] = raw
        debt_rows = iter(workbook["debt"].rows)
        headers = [cell.value for cell in next(debt_rows)]
        if not str(headers[0]).startswith("country_name"):
            raise ValueError("Не найден заголовок страны в выгрузке.")
        records = {}
        for row in debt_rows:
            raw = by_name.pop(row[0].value)
            code = raw["Код"]
            if code not in COUNTRY_DICTIONARY or code in records:
                raise ValueError(f"Неожиданная или повторяющаяся страна в выгрузке: {code}.")
            values = {}
            for key, cell in zip(headers[1:], row[1:]):
                if key is None:
                    continue
                if cell.data_type == "e" or key in values:
                    raise ValueError(f"Ошибка Excel или повтор заголовка {key} для {code}.")
                values[key] = cell.value
            country = COUNTRY_DICTIONARY[code]
            records[code] = {"code": code, "country": country_name(code), "name_ru": country["ru"],
                             "iso2": country["iso2"], "imf_name": country["imf"], "un_name": country["un"],
                             "wb_code": country["wb_code"], "aliases": country_aliases(code), "debt": values,
                             "source_ppg_url": raw["Источник PPG"],
                             "source_gg_url": raw["Источник долга госуправления"]}
        if set(records) != COUNTRY_DICTIONARY.keys() or by_name:
            missing = ", ".join(sorted(COUNTRY_DICTIONARY.keys() - records))
            raise ValueError(f"Состав долговой выгрузки расходится со словарём. Отсутствуют: {missing}.")
        return {"version": 2, "rows": [records[code] for code in COUNTRY_DICTIONARY]}
    finally:
        workbook.close()


def sheet_value(cell, column):
    if cell.data_type == "e":
        raise ValueError(f"Ошибка в Sheet1!{cell.coordinate}: {cell.value}")
    value = cell.value
    if value in (None, ""):
        return None
    if column not in NUMBER_COLUMNS:
        if not isinstance(value, str):
            raise ValueError(f"Ожидался текст в Sheet1!{cell.coordinate}.")
        return value
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"Ожидалось число в Sheet1!{cell.coordinate}.")
    if column in PERCENT_COLUMNS:
        if "%" not in cell.number_format:
            raise ValueError(f"Ожидался процентный формат в Sheet1!{cell.coordinate}.")
        return value * 100
    return value


def dashboard_rows(path):
    workbook = load_workbook(path, data_only=True, read_only=True)
    try:
        rows = iter(workbook["Sheet1"].rows)
        headers = [cell.value for cell in next(rows)]
        identities = ("debt_iso3", "ISO", "name_IMF", "name_WB", "name_UN", "name_ru")
        wanted = {*identities, *SHEET_COLUMNS.values()}
        if any(headers.count(key) != 1 for key in wanted):
            raise ValueError("На Sheet1 отсутствуют или повторяются поля внешнего долга. Обновите данные кнопкой.")
        indexes = {key: headers.index(key) for key in wanted}
        records = {}
        for row in rows:
            code = sheet_country_code(row[indexes[key]].value for key in identities)
            if code is None:
                continue
            debt = {key: sheet_value(row[indexes[column]], column) for key, column in SHEET_COLUMNS.items()}
            if not debt["source"]:
                raise ValueError(f"В Sheet1 нет рассчитанных данных о долге для {code}. Обновите данные кнопкой.")
            if code in records and records[code] != debt:
                raise ValueError(f"Значения долга в строках {code} на Sheet1 расходятся. Обновите данные кнопкой.")
            records[code] = debt
        if set(records) != COUNTRY_DICTIONARY.keys():
            missing = ", ".join(sorted(COUNTRY_DICTIONARY.keys() - records))
            raise ValueError(f"В Sheet1 отсутствуют страны словаря: {missing}. Обновите данные кнопкой.")
        result = []
        for country in country_scope():
            debt = records[country["code"]]
            result.append({**country, "year": debt["debt_year"], "ppgPct": debt["ppg_debt_to_gdp_pct"],
                           "ggPct": debt["gg_external_debt_gdp_pct"], "brief": make_brief(debt, country["code"])})
        return result
    finally:
        workbook.close()


EXCEL_SYNC_POWERSHELL = r"""param(
    [Parameter(Mandatory)][string]$Workbook,
    [Parameter(Mandatory)][string]$Payload,
    [Parameter(Mandatory)][string]$DictionaryPath
)
# Run with Windows PowerShell 5.1 -STA in the desktop user's session.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$fullPath = (Resolve-Path -LiteralPath $Workbook).ProviderPath
$inputData = Get-Content -LiteralPath $Payload -Raw -Encoding UTF8 | ConvertFrom-Json
$dictionary = @(Import-Csv -LiteralPath $DictionaryPath -Delimiter ([char]9) -Encoding UTF8)
$countryCodes = @($dictionary | ForEach-Object { $_.'ISO-3' })
# Existing Sheet1 names use a different prefix for some of the native debt fields.
$fieldMap = [ordered]@{
    rating='debt_level'; ppg_debt_to_gdp_pct='ppg_debt_to_gdp_pct'
    multilateral_gdp='multilateral_gdp'; bonds_gdp='bonds_gdp'
    top1_debt_country='top1_debt_country'; top1_debt_value='top1_debt_value'
    top2_debt_country='top2_debt_country'; top2_debt_value='top2_debt_value'
    others='debt_others'; source='debt_source'; debt_year='debt_year'
    gg_external_debt_usd='gg_external_debt_usd'; gg_external_debt_gdp_pct='gg_external_debt_gdp_pct'
    rating_report_year='rating_report_year'; rating_framework='rating_framework'
    isDebtZero='isDebtZero'; debt_alt_comment='debt_alt_comment'
    source_ppg_url='source_ppg_url'; source_gg_url='source_gg_url'
}
$percentFields = @('ppg_debt_to_gdp_pct','multilateral_gdp','bonds_gdp','top1_debt_value',
    'top2_debt_value','others','gg_external_debt_gdp_pct')
$urls = @('source_ppg_url','source_gg_url')
$uniqueCodes = @($inputData.rows | ForEach-Object { $_.code } | Sort-Object -Unique)
if ($inputData.version -ne 2 -or !$countryCodes.Count -or $inputData.rows.Count -ne $countryCodes.Count -or
    (Compare-Object $countryCodes $uniqueCodes)) {
    throw 'Набор кодов в выгрузке отличается от словаря стран.'
}
$aliases = @{}
function NameKey([string]$name) {
    return ($name.Normalize([Text.NormalizationForm]::FormKD).ToLowerInvariant() -replace '[^\p{L}\p{Nd}]','')
}
foreach($row in $inputData.rows) {
    foreach ($alias in $row.aliases) {
        $key = NameKey $alias
        if (!$key) { continue }
        if ($aliases.ContainsKey($key) -and $aliases[$key] -ne $row.code) { throw "Неоднозначное название в словаре: $alias." }
        $aliases[$key] = $row.code
    }
}

# Find a workbook open in any Excel instance, without opening or activating it.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
public static class DebtRunningBook {
    [DllImport("ole32.dll")] static extern int GetRunningObjectTable(int reserved, out IRunningObjectTable table);
    [DllImport("ole32.dll")] static extern int CreateBindCtx(int reserved, out IBindCtx context);
    public static object Find(string fullPath) {
        IRunningObjectTable table; IBindCtx context; IEnumMoniker enumerator;
        Marshal.ThrowExceptionForHR(GetRunningObjectTable(0, out table));
        Marshal.ThrowExceptionForHR(CreateBindCtx(0, out context));
        table.EnumRunning(out enumerator);
        var item = new IMoniker[1];
        while (enumerator.Next(1, item, IntPtr.Zero) == 0) {
            try {
                string name; item[0].GetDisplayName(context, null, out name);
                if (String.Equals(name, fullPath, StringComparison.OrdinalIgnoreCase)) {
                    object book; table.GetObject(item[0], out book); return book;
                }
            } catch (COMException) { /* An unrelated app may already have closed. */ }
            finally { if (item[0] != null) Marshal.ReleaseComObject(item[0]); }
        }
        return null;
    }
    delegate bool EnumWindow(IntPtr handle, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindow callback, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumWindow callback, IntPtr param);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr handle, StringBuilder name, int length);
    [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr window, uint objectId,
        ref Guid iid, [MarshalAs(UnmanagedType.IDispatch)] out object result);
    static string ClassName(IntPtr handle) {
        var name = new StringBuilder(80); GetClassName(handle, name, name.Capacity); return name.ToString();
    }
    // A second Excel process may not have a registered file moniker yet.
    // NativeOM exposes each Excel window's own object model without activating it.
    public static object[] ExcelWindows() {
        var windows = new List<object>();
        EnumWindows(delegate(IntPtr top, IntPtr unused) {
            if (ClassName(top) == "XLMAIN") EnumChildWindows(top, delegate(IntPtr child, IntPtr ignored) {
                if (ClassName(child) != "EXCEL7") return true;
                Guid iid = new Guid("00020400-0000-0000-C000-000000000046"); object found;
                if (AccessibleObjectFromWindow(child, 0xfffffff0, ref iid, out found) == 0 && found != null)
                    windows.Add(found);
                return false;
            }, IntPtr.Zero);
            return true;
        }, IntPtr.Zero);
        return windows.ToArray();
    }
}
'@

function ColumnName([int]$index) {
    $letters = ''
    while ($index -gt 0) {
        $index--
        $letters = [char](65 + $index % 26) + $letters
        $index = [math]::Floor($index / 26)
    }
    return $letters
}

function Headers($sheet, [int]$row, $wanted) {
    $used = $sheet.UsedRange
    $last = $used.Column + $used.Columns.Count - 1
    $range = $sheet.Range("A${row}:$(ColumnName $last)$row")
    $cells = $range.Value2
    $columns = @{}
    for ($i=1; $i -le $last; $i++) {
        $name = [string]$cells[1,$i]
        if ($name -and $wanted -contains $name) {
            if ($columns.ContainsKey($name)) { throw "Повторяющийся заголовок $name на листе $($sheet.Name)." }
            $columns[$name] = $i
        }
    }
    return @{ Columns=$columns; Last=$last }
}

function CountryRows($sheet, [int]$start, [int]$width, [int]$isoColumn) {
    $used = $sheet.UsedRange
    $last = $used.Row + $used.Rows.Count - 1
    $items = $sheet.Range("A1:$(ColumnName ([Math]::Max(2,$width)))$last").Value2
    $iso = if ($isoColumn -gt 0) { ,$sheet.Range("$(ColumnName $isoColumn)1:$(ColumnName $isoColumn)$last").Value2 }
    $found = @{}
    $lastName = $start-1
    $maxNumber = 0
    for ($i=$start; $i -le $last; $i++) {
        $code = $null
        if ($iso -and $iso[$i,1]) { $code = $aliases[(NameKey $iso[$i,1])] }
        for ($j=1; $j -le $width; $j++) {
            $v = $items[$i,$j]
            if ($null -eq $v -or $v -ceq '') { continue }
            $lastName = $i
            if ($width -gt 1 -and $j -eq 1) {
                if ($v -is [double]) { $maxNumber = [Math]::Max($maxNumber, [int]$v) }
                continue
            }
            $candidate = $aliases[(NameKey ([string]$v))]
            if (!$candidate) { continue }
            if ($code -and $code -ne $candidate) { throw "Разные страны в строке $i листа $($sheet.Name)." }
            $code = $candidate
        }
        if ($code) { $found[$code] = @($found[$code] | Where-Object { $_ }) + $i }
    }
    return @{ Rows=$found; Last=$last; LastName=$lastName; MaxNumber=$maxNumber }
}

function DebtValue($row, [string]$key) {
    if ($urls -contains $key) { return $row.$key }
    return $row.debt.$key
}

function SameValue($left, $right) {
    if ($null -eq $left) { return ($null -eq $right -or ($right -is [string] -and $right.Length -eq 0)) }
    if ($left -is [string]) { return ($right -is [string] -and $left -ceq $right) }
    if ($null -eq $right -or $right -is [string] -or $right -is [bool]) { return $false }
    return ([Math]::Abs([double]$left-[double]$right) -le [Math]::Max(1e-14, [Math]::Abs([double]$left)*1e-14))
}

# Log each individual change in the open workbook so a calculation/validation/save
# failure can restore only our cells. Group adjacent cells into single COM writes.
function SetRangeProperty($range, [string]$property, $value) {
    $argsForExcel = [object[]]::new(1)
    $argsForExcel[0] = $value.PSObject.BaseObject
    try {
        $null = $range.GetType().InvokeMember($property, [Reflection.BindingFlags]::SetProperty,
            $null, $range, $argsForExcel, [Globalization.CultureInfo]::GetCultureInfo('en-US'))
    } catch {
        if ($value -isnot [array] -or $value.Rank -ne 2) {
            throw ("Excel: {0}!{1} ({2}): {3}" -f $range.Worksheet.Name,$range.Address(),$property,$_.Exception.GetBaseException().Message)
        }
        # Some Excel builds reject a mixed SAFEARRAY. Use the same values cell by cell.
        for ($r = 0; $r -lt $value.GetLength(0); $r++) {
            for ($c = 0; $c -lt $value.GetLength(1); $c++) {
                $cell = $range.Cells.Item($r+1,$c+1)
                $item = $value[($r+$value.GetLowerBound(0)),($c+$value.GetLowerBound(1))]
                if ($null -eq $item) { $null = $cell.ClearContents() }
                else { SetRangeProperty $cell $property $item }
            }
        }
    }
}

function SetBlock($sheet, [int]$row, [int]$start, [int]$end, $values, [bool]$formula) {
    $range = $sheet.Range("$(ColumnName $start)${row}:$(ColumnName $end)${row}")
    if (!$ownExcel) { $journal.Add(@{ Range=$range; Formula=$range.Formula }) }
    $width = $end - $start + 1
    $matrix = New-Object 'object[,]' 1,$width
    for ($i=0; $i -lt $width; $i++) {
        $v = $values[($i+$start)]
        if ($null -ne $v -and $v -isnot [string]) { $v = [double]$v }
        if ($null -ne $v) { $matrix[0,$i] = $v.PSObject.BaseObject }
    }
    if ($width -eq 1) {
        $scalar = $matrix[0,0]
        if ($null -eq $scalar) { $null = $range.ClearContents() }
        elseif ($formula) { SetRangeProperty $range 'Formula' $scalar }
        else { SetRangeProperty $range 'Value2' $scalar }
    } elseif ($formula) { SetRangeProperty $range 'Formula' $matrix }
    else { SetRangeProperty $range 'Value2' $matrix }
}

function WriteColumns($sheet, [int]$row, $values, [bool]$formula) {
    $numbers = @($values.Keys | Sort-Object)
    if ($numbers.Count -eq 0) { return }
    $start = $prev = $numbers[0]
    foreach ($c in $numbers | Select-Object -Skip 1) {
        if ($c -ne $prev+1) {
            SetBlock $sheet $row $start $prev $values $formula
            $start = $c
        }
        $prev = $c
    }
    SetBlock $sheet $row $start $prev $values $formula
}

function SheetFormula([int]$row, [int]$source, [int]$summaryKey, [int]$debtKey, [int]$last, [bool]$percent) {
    $letter = ColumnName $source
    $ref = ('INDEX(debt!${0}$3:${0}${4},MATCH(${1}{2},debt!${3}$3:${3}${4},0))' -f $letter,(ColumnName $summaryKey),$row,(ColumnName $debtKey),$last)
    $result = if ($percent) { "$ref/100" } else { $ref }
    return ('=IF(ISBLANK({0}),"",{1})' -f $ref,$result)
}

$app = $null
$book = $null
$ownExcel = $false
$lockedUI = $false
$journal = [Collections.Generic.List[object]]::new()
$formats = [Collections.Generic.List[object]]::new()
$saved = $false
$priorCalculation = $null
$errorText = ''
$hash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash(
    [Text.Encoding]::UTF8.GetBytes($fullPath.ToUpperInvariant()))).Replace('-','')
$mutex = [Threading.Mutex]::new($false, "Local\AtlanticDebt-$hash")
$owned = $false
try {
    try { $owned = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $owned = $true }
    if (!$owned) { throw 'Уже идёт обновление основной книги.' }
    $book = [DebtRunningBook]::Find($fullPath)
    if (!$book) {
        try { $active = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application') }
        catch [Runtime.InteropServices.COMException] { $active = $null }
        if ($active) {
            foreach ($item in $active.Workbooks) {
                if ($item.FullName -eq $fullPath) { $book = $item; break }
            }
        }
    }
    if (!$book) {
        foreach ($window in [DebtRunningBook]::ExcelWindows()) {
            foreach ($item in $window.Application.Workbooks) {
                if ($item.FullName -eq $fullPath) { $book = $item; break }
            }
            if ($book) { break }
        }
    }
    if ($book) {
        $app = $book.Application
    } else {
        $app = New-Object -ComObject Excel.Application
        $ownExcel = $true
        $app.Visible = $false
        $app.DisplayAlerts = $false
        $app.EnableEvents = $false
        $app.AutomationSecurity = 3
        $book = $app.Workbooks.Open($fullPath,0,$false)
    }
    if ($book.FullName -ne $fullPath -or $book.ReadOnly) { throw 'Книга занята или доступна только для чтения. Проверьте data.xlsx в Excel.' }
    if (!$ownExcel -and !$book.Saved) { throw 'Сохраните изменения в открытой data.xlsx (Ctrl+S) и повторите обновление.' }
    $debt = $book.Worksheets.Item('debt')
    $summary = $book.Worksheets.Item('Sheet1')
    $localPercentFormat = '0' + $app.International(3) + '00%'
    if ($debt.ProtectContents -or $summary.ProtectContents) { throw 'Лист debt или Sheet1 защищён от записи.' }
    $sourceNames = @($inputData.rows[0].debt.PSObject.Properties.Name)
    if ($sourceNames.Count -lt 15 -or @($sourceNames | Where-Object { $_ -like 'country_name*' }).Count) { throw 'Некорректные поля листа debt.' }
    foreach ($row in $inputData.rows) {
        if (Compare-Object $sourceNames @($row.debt.PSObject.Properties.Name)) { throw "Различный состав полей для $($row.code)." }
    }
    $debtMeta = Headers $debt 2 ($sourceNames + $urls + @('debt_iso3','debt_historical_note'))
    $summaryMeta = Headers $summary 1 (@($fieldMap.Values) + 'debt_iso3')
    $dc = $debtMeta.Columns
    $sc = $summaryMeta.Columns
    foreach($key in $sourceNames) { if (!$dc.ContainsKey($key)) { throw "В основной книге отсутствует заголовок debt '$key'." } }
    foreach($key in $fieldMap.Keys) {
        if ($key -notin $urls -and $key -notin $sourceNames) { throw "В выгрузке отсутствует поле '$key'." }
    }
    $debtHeaders = @{}
    $summaryHeaders = @{}
    $debtIndex = CountryRows $debt 3 1 $dc['debt_iso3']
    $summaryIndex = CountryRows $summary 2 6 $sc['debt_iso3']
    foreach($key in ($urls + @('debt_iso3','debt_historical_note'))) {
        if (!$dc.ContainsKey($key)) { $debtMeta.Last++; $dc[$key]=$debtMeta.Last; $debtHeaders[$debtMeta.Last]=$key }
    }
    foreach($key in (@($fieldMap.Values) + 'debt_iso3')) {
        if (!$sc.ContainsKey($key)) { $summaryMeta.Last++; $sc[$key]=$summaryMeta.Last; $summaryHeaders[$summaryMeta.Last]=$key }
    }
    $plans = @()
    $formatPlan = @()
    $needsCalculate = $false
    $checks = @{}
    # Keep unmatched rows outside the refresh. New identities go below the used
    # range so template formulas or annotations in otherwise empty rows survive.
    $lastDebt = $debtIndex.Last
    $lastSummary = $summaryIndex.Last
    $maxNumber = $summaryIndex.MaxNumber
    $oldHeader = [string]$debt.Range('A2').Value2
    $oldYear = [regex]::Match($oldHeader,'20\d{2}').Value
    $maxYear = ($inputData.rows.debt.debt_year | Measure-Object -Maximum).Maximum
    $title = if ($maxYear) { "country_name, $maxYear (год по каждой стране – debt_year)" } else { 'country_name (год по каждой стране – debt_year)' }
    $headerChanged = ($oldHeader -cne $title)
    $missing = @($inputData.rows | Where-Object { !$debtIndex.Rows.ContainsKey($_.code) }).Count
    $lookupEnd = if ($missing) { $lastDebt + $missing } else { $debtIndex.LastName }
    foreach ($row in $inputData.rows) {
        $code = $row.code
        $debtRows = $debtIndex.Rows[$code]
        if (!$debtRows) { $lastDebt++; $debtRows = @($lastDebt) }
        $summaryRows = $summaryIndex.Rows[$code]
        if (!$summaryRows) { $lastSummary++; $summaryRows = @($lastSummary) }
        # MATCH on ISO always points to the first occurrence. Source and summary
        # may both contain deliberately retained alternate country spellings.
        $primary = $debt.Range("A$($debtRows[0]):$(ColumnName $debtMeta.Last)$($debtRows[0])").Value2
        $effective = @{}
        foreach ($key in ($sourceNames + $urls)) { $effective[$key] = DebtValue $row $key }
        $shifted = !$primary[1,$dc.debt_iso3] -and !$primary[1,$dc.isDebtZero] -and !$primary[1,$dc.debt_alt_comment] -and
            (($primary[1,16] -is [string] -and $primary[1,16] -in @('yes','no')) -or
             ($primary[1,17] -is [string] -and $primary[1,17].Length -gt 15) -or
             ($primary[1,99] -is [string] -and $primary[1,99] -match 'IMF|DSA|SRDSF'))
        $shift = if ($shifted) { 3 } else { 0 }
        # The World Bank does not publish an IMF risk rating. Retain the
        # previous manual rating and its metadata when the report list lacks one.
        $previousRatingYear = $primary[1,($dc.rating_report_year+$shift)]
        if ($primary[1,$dc.rating] -and (!$effective.rating -or
            ($previousRatingYear -is [double] -and $effective.rating_report_year -and $previousRatingYear -gt $effective.rating_report_year))) {
            $effective.rating = $primary[1,$dc.rating]
            foreach ($key in @('rating_report_year','rating_framework')) {
                $effective[$key] = $primary[1,($dc[$key]+$shift)]
            }
        }
        $checks[$code] = @{ Rows=$summaryRows; Values=$effective }
        foreach ($dr in $debtRows) {
            $debtValues = if ($dr -eq $debtRows[0]) { ,$primary } else { ,$debt.Range("A${dr}:$(ColumnName $debtMeta.Last)$dr").Value2 }
            $changes = @{}
            if (!$debtIndex.Rows.ContainsKey($code)) { $changes[1] = $row.country }
            if ($debtValues[1,$dc.debt_iso3] -cne $code) { $changes[$dc.debt_iso3] = $code }
            if (!$debtValues[1,$dc.debt_iso3] -and !$debtValues[1,$dc.debt_historical_note]) {
                $priorNote = $debtValues[1,($dc.debt_alt_comment+$shift)]
                $priorYear = $debtValues[1,($dc.debt_year+$shift)]
                if (!$priorYear) { $priorYear = $oldYear }
                $history = @()
                if ($priorNote -and $priorNote -cne $effective.debt_alt_comment) { $history += [string]$priorNote }
                foreach($key in @('ppg_debt_to_gdp_pct','gg_external_debt_usd','gg_external_debt_gdp_pct')) {
                    $i = $dc[$key]
                    if ($key -ne 'ppg_debt_to_gdp_pct') { $i += $shift }
                    if ($null -ne $debtValues[1,$i] -and $null -eq $effective[$key]) {
                        $history += "$key = $($debtValues[1,$i])."
                    }
                }
                if ($history.Count) {
                    $changes[$dc.debt_historical_note] = ("$priorYear г. " + ($history -join ' ') + ' ' + $debtValues[1,$dc.source]).Trim()
                }
            }
            foreach ($key in ($sourceNames + $urls)) {
                $c = $dc[$key]
                $desired = $effective[$key]
                if (!(SameValue $desired $debtValues[1,$c])) { $changes[$c] = $desired }
            }
            if ($changes.Count) { $plans += @{ Sheet=$debt; Row=$dr; Values=$changes; Formula=$false } }
        }
        foreach ($sr in $summaryRows) {
        $summaryRange = $summary.Range("A${sr}:$(ColumnName $summaryMeta.Last)$sr")
        $summaryValues = $summaryRange.Value2
        $summaryFormulas = $summaryRange.Formula
        $identity = @{}
        if (!$summaryIndex.Rows.ContainsKey($code)) {
            $maxNumber++
            $identity = @{ 1=$maxNumber; 2=$code; 3=$row.imf_name; 4=$row.country; 5=$row.un_name; 6=$row.name_ru }
        }
        if ($summaryValues[1,$sc.debt_iso3] -cne $code) { $identity[$sc.debt_iso3] = $code }
        if ($identity.Count) { $plans += @{ Sheet=$summary; Row=$sr; Values=$identity; Formula=$false } }
        $formulas = @{}
        foreach ($key in $fieldMap.Keys) {
            $c = $sc[$fieldMap[$key]]
            $isPercent = $percentFields -contains $key
            $formula = SheetFormula $sr $dc[$key] $sc.debt_iso3 $dc.debt_iso3 $lookupEnd $isPercent
            if ($formula -cne $summaryFormulas[1,$c]) { $formulas[$c] = $formula }
            $desired = $effective[$key]
            if ($null -ne $desired -and $isPercent) { $desired = [double]$desired / 100 }
            if (!(SameValue $desired $summaryValues[1,$c])) { $needsCalculate = $true }
            if ($isPercent) {
                $cell = $summary.Cells.Item($sr,$c)
                $format = $cell.NumberFormatLocal
                if ($format -cne $localPercentFormat) { $formatPlan += @{ Range=$cell; Format=$format } }
            }
        }
        if ($formulas.Count) { $plans += @{ Sheet=$summary; Row=$sr; Values=$formulas; Formula=$true } }
        }
    }
    if (!$headerChanged -and !$plans.Count -and !$debtHeaders.Count -and !$summaryHeaders.Count -and !$formatPlan.Count -and !$needsCalculate) {
        [Console]::WriteLine('UNCHANGED')
        return
    }
    # A saved workbook can become dirty while we compare values. Freeze user input
    # only for the short critical section and always restore it on exit.
    if (!$ownExcel) {
        if (!$app.Interactive -or !$app.Ready) { throw 'Excel занят. Завершите текущую операцию и повторите обновление.' }
        $app.Interactive = $false
        $lockedUI = $true
        if (!$book.Saved) { throw 'Сохраните изменения в открытой data.xlsx (Ctrl+S) и повторите обновление.' }
    }
    $priorCalculation = $app.Calculation
    if ($priorCalculation -ne -4135) { $app.Calculation = -4135 }
    WriteColumns $debt 2 $debtHeaders $false
    WriteColumns $summary 1 $summaryHeaders $false
    foreach ($plan in $plans) {
        WriteColumns $plan.Sheet $plan.Row $plan.Values $plan.Formula
    }
    if ($headerChanged) { SetBlock $debt 2 1 1 @{1=$title} $false }
    foreach ($entry in $formatPlan) {
        if (!$ownExcel) { $formats.Add($entry) }
        $entry.Range.NumberFormatLocal = $localPercentFormat
    }
    $null = $summary.Calculate()
    foreach($row in $inputData.rows) {
      foreach ($r in $checks[$row.code].Rows) {
        $actual = $summary.Range("A${r}:$(ColumnName $summaryMeta.Last)$r").Value2
        foreach($key in $fieldMap.Keys) {
            $expectedValue = $checks[$row.code].Values[$key]
            $value = $actual[1,$sc[$fieldMap[$key]]]
            if ($null -ne $expectedValue -and $percentFields -contains $key) { $expectedValue = [double]$expectedValue / 100 }
            if (!(SameValue $expectedValue $value)) { throw "Проверка Sheet1 после пересчёта: $($row.code), поле '$key'." }
        }
      }
    }
    if ($priorCalculation -ne -4135) { $app.Calculation = $priorCalculation }
    $priorCalculation = $null
    $book.Save()
    $saved = $true
    [Console]::WriteLine('UPDATED')
} catch {
    $errorText = $_.Exception.Message
    if (!$ownExcel -and !$saved -and ($journal.Count -or $formats.Count)) {
        try {
            for ($i=$journal.Count-1; $i -ge 0; $i--) { $entry=$journal[$i]; SetRangeProperty $entry.Range 'Formula' $entry.Formula }
            for ($i=$formats.Count-1; $i -ge 0; $i--) { $entry=$formats[$i]; $entry.Range.NumberFormatLocal=$entry.Format }
            $null = $summary.Calculate()
            $book.Saved = $true
        } catch { $errorText += ' Не удалось восстановить ячейки в окне Excel. Закройте книгу без сохранения и откройте сохранённую версию.' }
    }
} finally {
    if ($null -ne $priorCalculation -and $priorCalculation -ne -4135) { $app.Calculation = $priorCalculation }
    if ($lockedUI) { $app.Interactive = $true }
    if ($ownExcel) {
        try { if ($book) { $book.Close($false) } } finally { if ($app) { $app.Quit() } }
    }
    if ($owned) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
if ($errorText) { [Console]::Error.WriteLine($errorText); exit 1 }
"""


import subprocess
from contextlib import contextmanager
from zipfile import BadZipFile


@contextmanager
def single_writer(directory):
    import msvcrt

    directory.mkdir(parents=True, exist_ok=True)
    with (directory / "dashboard-refresh.lock").open("a+b") as lock:
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            raise RuntimeError("Обновление уже запущено в другом окне дашборда.") from None
        try:
            yield
        finally:
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)


def refresh_dashboard(main_book):
    if os.name != "nt":
        raise RuntimeError("Для записи в data.xlsx требуется Excel для Windows.")
    root = DEBT_DIRECTORY
    if not main_book.is_file():
        raise FileNotFoundError(f"Основная книга не найдена: {main_book}")
    cache = root / ".wb-debt-cache"
    with single_writer(cache), TemporaryDirectory(prefix="debt-update-", dir=cache) as temp:
        stage = Path(temp)
        total = len(COUNTRY_DICTIONARY)
        def progress(note, done):
            print(f"PROGRESS Проверка Всемирного банка · {done}/{total}. {note}", flush=True)

        dataset = fetch_debt(root, list(COUNTRY_DICTIONARY), datetime.now().year, force=True, progress=progress)
        print(f"PROGRESS Сверяю записи словаря ({total}) с листом debt и пересчитываю Sheet1.", flush=True)
        export = write_debt_workbook(stage, prepare_debt_rows(dataset), dataset, latest_file=True)
        payload = prepare_payload(export)
        payload_path = stage / "rows.json"
        payload_path.write_text(json.dumps(payload, ensure_ascii=False, allow_nan=False), encoding="utf-8")
        # Windows PowerShell 5.1 reads the Cyrillic Excel labels from UTF-8 with a BOM.
        writer = stage / "sync_debt_excel.ps1"
        writer.write_text(EXCEL_SYNC_POWERSHELL, encoding="utf-8-sig")
        ps = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
        result = subprocess.run(
            [str(ps), "-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "RemoteSigned",
             "-File", str(writer), "-Workbook", str(main_book),
             "-Payload", str(payload_path), "-DictionaryPath", str(root / "debt_countries.tsv")],
            capture_output=True, encoding="utf-8", errors="replace", check=False,
        )
        if result.returncode:
            raise RuntimeError((result.stderr or result.stdout).strip() or "Excel не подтвердил обновление.")
        marker = result.stdout.strip().splitlines()[-1] if result.stdout.strip() else ""
        if marker not in {"UPDATED", "UNCHANGED"}:
            raise RuntimeError("Excel не подтвердил результат сравнения. Проверьте состояние книги.")
        # Only a saved, readable Sheet1 may be reported as the new dashboard data.
        dashboard_rows(main_book)
        destination = root / "Внешний_долг_все_страны.xlsx"
        message = (f"Sheet1 обновлён. Проверено стран и территорий: {total}." if marker == "UPDATED"
                   else f"Изменений нет. Проверено стран и территорий: {total}.")
        try:
            if marker == "UNCHANGED" and destination.is_file():
                try:
                    if prepare_payload(destination) == payload:
                        return message
                except (OSError, ValueError, KeyError, BadZipFile):
                    pass
            os.replace(export, destination)
        except OSError:
            return message + " Не удалось сохранить выгрузку «Внешний_долг_все_страны.xlsx». Проверьте, закрыт ли этот файл в Excel, и повторите запуск."
    return message


def run_export(root, selected, year, exact_year, force, offline, phase, note, *, latest_file=False, output_dir=None):
    dataset = rows = output = None
    with phase("Данные Всемирного банка", len(selected)) as progress:
        dataset = fetch_debt(root, selected, year, exact_year=exact_year, force=force, offline=offline, progress=progress)
    for item in dataset["results"]:
        ppg = "есть" if item["ppg"] is not None else "нет данных"
        gg = "есть" if item["gg"] is not None else "нет данных"
        period = "нет наблюдений" if item.get("unavailable_reason") else item["year"]
        note(f'{item["code"]} · {period} · PPG: {ppg} · госуправление: {gg}')

    if dataset is None:
        raise RuntimeError("Сначала выполни загрузку из Всемирного банка.")
    rows = prepare_debt_rows(dataset)
    note(f"Строк для шаблона: {len(rows)}.")

    if rows is None:
        raise RuntimeError("Сначала выполни расчёт долей и кредиторов.")
    output = write_debt_workbook(root, rows, dataset, latest_file=latest_file, output_dir=output_dir)
    note("Excel сохранён.")

    return output


def main(argv=None):
    from contextlib import contextmanager
    for stream in (sys.stdout, sys.stderr):
        if not stream.isatty() and hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="Внешний долг по странам. Всемирный банк, IDS / QEDS / WDI.")
    parser.add_argument("--countries", nargs="+", default=COUNTRIES, metavar="ISO3", help="Коды стран через пробел.")
    parser.add_argument("--year", type=int, help="Год или верхняя граница периода.")
    parser.add_argument("--exact-year", action=argparse.BooleanOptionalAction, default=EXACT_YEAR, help="Только указанный год.")
    parser.add_argument("--force", action=argparse.BooleanOptionalAction, default=FORCE_DOWNLOAD, help="Повторно скачать данные.")
    parser.add_argument("--offline", action=argparse.BooleanOptionalAction, default=OFFLINE, help="Собрать книгу из локального кэша.")
    parser.add_argument("--latest-file", action="store_true", help="Использовать текущий год по умолчанию, даже если в настройках ноутбука указан другой.")
    parser.add_argument("--output-dir", type=Path, default=OUTPUT_DIR, help="Папка для Excel. По умолчанию полная книга лежит рядом со скриптом, выборки – в ~/Downloads.")
    commands = parser.add_subparsers(dest="operation", title="Команды дашборда")
    commands.add_parser("scope", help="Вывести список стран из словаря.")
    commands.add_parser("read", help="Прочитать карточки из сохранённого Sheet1.").add_argument("workbook", type=Path)
    commands.add_parser("refresh", help="Обновить debt, пересчитать Sheet1 и сохранить Excel.").add_argument("workbook", type=Path)
    payload_command = commands.add_parser("payload", help="Подготовить записи для Excel из полной выгрузки.")
    payload_command.add_argument("export", type=Path)
    payload_command.add_argument("json_file", type=Path)
    args = parser.parse_args(argv)
    if args.operation:
        try:
            if args.operation == "scope":
                print(json.dumps(country_scope(), ensure_ascii=False))
            elif args.operation == "read":
                print(json.dumps(dashboard_rows(args.workbook), ensure_ascii=False, allow_nan=False))
            elif args.operation == "payload":
                args.json_file.write_text(json.dumps(prepare_payload(args.export), ensure_ascii=False, allow_nan=False), encoding="utf-8")
            else:
                print(refresh_dashboard(args.workbook.resolve()), flush=True)
        except Exception as error:
            parser.exit(1, f"{error}\n")
        return
    if args.year is None:
        args.year = date.today().year if args.latest_file else YEAR
    try:
        selected = validate_debt_settings(args.countries, args.year, args.exact_year, args.force, args.offline)
    except ValueError as exc:
        parser.error(str(exc))
    def note(message):
        print(message, file=sys.stderr, flush=True)
    @contextmanager
    def phase(label, total):
        note(label)
        def progress(message, done):
            note(f"[{done}/{total}] {message}")
        yield progress
    output = run_export(DEBT_DIRECTORY, selected, args.year, args.exact_year, args.force, args.offline, phase, note, latest_file=args.latest_file, output_dir=args.output_dir)
    print(output, flush=True)


if __name__ == "__main__":
    main()
