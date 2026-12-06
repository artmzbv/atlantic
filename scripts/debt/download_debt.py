# -*- coding: utf-8 -*-
# Создан из ноутбука внешнего долга (World Bank). Для изменений откройте .ipynb.


COUNTRIES = ["DEU", "ITA", "GBR", "FRA", "CAN", "AUS", "ARG"]
YEAR = 2024             # Последний допустимый отчётный год
EXACT_YEAR = False      # True – взять ровно YEAR
FORCE_DOWNLOAD = False  # True – запросить детализацию заново
OFFLINE = False         # True – собрать Excel из кэша без интернета


import argparse
import json
import re
import sys
from datetime import date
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
        if code not in best:
            raise ValueError(f"{code}: не найдено ни долга, ни ВВП в выбранном периоде.")
        selections[code] = best[code]
    return selections


def _debt_attach_creditors(client, catalog, selected):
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


def fetch_debt(root, countries, year, exact_year=False, force=False, offline=False, progress=None):
    """Получить опубликованные долговые показатели Всемирного банка, годовой ВВП и двусторонние позиции."""
    if type(year) is not int or not WB_DEBT_FIRST_YEAR <= year <= datetime.now().year:
        raise ValueError(f"Допустим год от {WB_DEBT_FIRST_YEAR} до {datetime.now().year}.")
    if offline and force:
        raise ValueError("Для принудительного обновления требуется интернет.")
    codes = [str(c).strip().upper() for c in countries]
    if not codes or len(set(codes)) != len(codes) or any(not re.fullmatch(r"[A-Z]{3}", c) for c in codes):
        raise ValueError("Укажи непустой список уникальных трёхбуквенных кодов стран.")
    callback = progress or (lambda message, done: None)
    cache = Path(root) / ".wb-debt-cache"
    results = {}
    def status(message):
        callback(message, len(results))
    if offline:
        for code in codes:
            results[code] = _debt_offline(cache, code, year, exact_year)
            status(f"{code} · {results[code]['year']} · из локального кэша")
        return {"results":list(results.values()), "offline":True}
    status("Сверяю даты выпусков IDS, QEDS и WDI")
    releases = _wb_releases(status)
    client = _DebtWB(cache, releases, force, status)
    catalog = client.catalog()
    if unknown := [code for code in codes if code not in catalog["names"]]:
        raise ValueError("В справочнике стран Всемирного банка нет: " + ", ".join(unknown))
    release_key = _wb_hash(releases)[:24]
    mode = "exact" if exact_year else "latest"
    missing = []
    for code in codes:
        path = cache / "countries" / code / release_key / f"{year}-{mode}.json"
        saved = None if force else _wb_read(path)
        if saved and saved["releases"] == releases and saved["result"]["code"] == code:
            results[code] = saved["result"]
            status(f"{code} · {results[code]['year']} · кэш сверён с выпуском ВБ")
        else:
            missing.append(code)
    for start in range(0, len(missing), 12):
        selected = _debt_select(client, catalog, missing[start:start+12], year, exact_year)
        _debt_attach_creditors(client, catalog, selected)
        if _wb_releases(status) != releases:
            raise RuntimeError("Во время загрузки Всемирный банк обновил один из источников. Повтори запуск.")
        for code, item in selected.items():
            path = cache / "countries" / code / release_key / f"{year}-{mode}.json"
            _wb_write(path, {"releases": releases, "result": item})
            results[code] = item
            status(f"{code} · {item['year']} · данные готовы")
    return {"results": [results[code] for code in codes], "offline":False, "releases":releases}


# Реестр вручную проверенных выводов страновых докладов МВФ.
# Дата проверки и год публикации хранятся отдельно от периода денежной статистики.
# Поля записи: общий риск, год и номер доклада, первичный источник, место в тексте, дата проверки.
DEBT_RISK_REPORTS = {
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
    return {
        "rating": rating, "rating_year": year, "rating_report": number, "rating_url": url,
        "rating_locator": locator, "rating_framework": "IMF SRDSF" if rating is not None else None,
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


def _debt_save(book, cache, folder, rows):
    """Записать формулы и вычисленные значения в одной книге, затем опубликовать готовый файл."""
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    years = sorted({r["year"] for r in rows})
    period = str(years[0]) if len(years) == 1 else f"{years[0]}-{years[-1]}"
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
        target = folder / f"{prefix}.xlsx"
        if target.exists():
            target = folder / f"{prefix}_{Path(work).name.split('-')[-1]}.xlsx"
        os.replace(final, target)
    return target


def write_debt_workbook(root, rows, dataset):
    """Сохранить шаблон debt, обзор, исходные суммы, кредиторов и описание источников."""
    if not rows:
        raise ValueError("Нет строк для книги внешнего долга.")
    book = Workbook()
    debt = book.active
    debt.title = "debt"
    overview, data, cred, guide = [book.create_sheet(title) for title in ("Обзор", "Данные", "Кредиторы", "Методика")]
    cache = {s.title: {} for s in book}
    widths = [24,18,23,23,19,29,24,29,23,21,50,4,15,78,4,29,23,29,23,28,28] + [28]*70 + [14,26,25,17,44,30]
    _debt_header(debt, zip(DEBT_HEADERS, widths, strict=True))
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
        ("Шаблон", "Лист debt повторяет все 97 полей шаблона A:CS. Фактический год каждой строки записан в CN (debt_year)."),
        ("PPG", "Долгосрочный внешний государственный и гарантированный государством долг перед нерезидентами. Источник – International Debt Statistics Всемирного банка."),
        ("Госуправление", "QEDS, долг сектора General Government перед нерезидентами на конец IV квартала, все сроки. На листе debt это CO (доллары США) и CP (% ВВП)."),
        ("ВВП", "Номинальный ВВП за тот же календарный год в текущих долларах США: WDI, NY.GDP.MKTP.CD."),
        ("Доли", "Число 8,95 означает 8,95%. На debt знаменатель для C:J – ВВП, а для Q, S, U и стран-кредиторов в V:CM – итог PPG."),
        ("Кредиторы", "В топ входят до двух отдельных стран с положительной суммой. Совместные и нераспределённые кредиторы учитываются в сумме позиций и остаются в прочих."),
        ("Прочие", "Из PPG вычтены долг международным организациям, облигации и позиции двух крупнейших стран-кредиторов. Расчёт выполняется при доступной разбивке."),
        ("Пропуски", "Пустая ячейка означает отсутствие опубликованного значения или данных, необходимых для расчёта. Опубликованное нулевое значение сохраняется числом."),
        ("Риск МВФ", "Используется опубликованная оценка долгового риска из странового отчёта. Её год и источник приводятся отдельно от года долговой статистики. Список проверенных документов встроен в загрузчик."),
        ("Режим выгрузки", "Использован локальный кэш без проверки новых публикаций." if dataset.get("offline") else "При сборке проверены публикации Всемирного банка."),
    ]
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
                         (14,row["note"]),(16,one.get("name")),(18,two.get("name")),(92,row["year"]),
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
        for i,v in ((1,row["name_ru"]),(6,row.get("rating")),(7,row.get("rating_year")),(8,row["year"]),(9,row["note"])):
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
        return _debt_save(book, cache, Path(root)/"outputs", rows)
    finally:
        book.close()


def run_export(root, selected, year, exact_year, force, offline, phase, note):
    dataset = rows = output = None
    with phase("Данные Всемирного банка", len(selected)) as progress:
        dataset = fetch_debt(root, selected, year, exact_year=exact_year, force=force, offline=offline, progress=progress)
    for item in dataset["results"]:
        ppg = "есть" if item["ppg"] is not None else "нет данных"
        gg = "есть" if item["gg"] is not None else "нет данных"
        note(f'{item["code"]} · {item["year"]} · PPG: {ppg} · госуправление: {gg}')

    if dataset is None:
        raise RuntimeError("Сначала выполни загрузку из Всемирного банка.")
    rows = prepare_debt_rows(dataset)
    note(f"Строк для шаблона: {len(rows)}.")

    if rows is None:
        raise RuntimeError("Сначала выполни расчёт долей и кредиторов.")
    output = write_debt_workbook(root, rows, dataset)
    note("Excel сохранён.")

    return output


def main(argv=None):
    from contextlib import contextmanager
    for stream in (sys.stdout, sys.stderr):
        if not stream.isatty() and hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="Внешний долг по странам. Всемирный банк, IDS / QEDS / WDI.")
    parser.add_argument("--countries", nargs="+", default=COUNTRIES, metavar="ISO3", help="Коды стран через пробел.")
    parser.add_argument("--year", type=int, default=YEAR, help="Год или верхняя граница периода.")
    parser.add_argument("--exact-year", action=argparse.BooleanOptionalAction, default=EXACT_YEAR, help="Только указанный год.")
    parser.add_argument("--force", action=argparse.BooleanOptionalAction, default=FORCE_DOWNLOAD, help="Повторно скачать данные.")
    parser.add_argument("--offline", action=argparse.BooleanOptionalAction, default=OFFLINE, help="Собрать книгу из локального кэша.")
    args = parser.parse_args(argv)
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
    output = run_export(Path(__file__).resolve().parent, selected, args.year, args.exact_year, args.force, args.offline, phase, note)
    print(output, flush=True)


if __name__ == "__main__":
    main()
