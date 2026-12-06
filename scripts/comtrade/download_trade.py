# -*- coding: utf-8 -*-
# Создан из ноутбука UN Comtrade. Для изменений откройте .ipynb.


# Здесь меняй страны и год.
COUNTRIES = [
    "BRN", "VNM", "IDN", "CHN", "MYS", "SGP", "THA", "PHL",
    "USA", "KOR", "JPN", "MEX", "BRA", "IND", "SAU", "TUR", "ZAF",
]
YEAR = 2025
EXACT_YEAR = False      # True – нужен ровно YEAR для каждой страны
FORCE_DOWNLOAD = False  # True – скачать заново даже при наличии сохранённой копии
AGGREGATE_EU = True     # True – считать страны ЕС одним торговым партнёром


# Справочник респондентов UN Comtrade на 27.11.2026. Каждому коду ISO3 соответствуют
# код респондента в API, английское и русское названия. Группы стран исключены.
# Источник https://comtradeapi.un.org/files/v1/app/reference/Reporters.json
REPORTERS_BY_ISO = {
    "ABW": (533, "Aruba", "Аруба"),
    "AFG": (4, "Afghanistan", "Афганистан"),
    "AGO": (24, "Angola", "Ангола"),
    "AIA": (660, "Anguilla", "Ангилья"),
    "ALB": (8, "Albania", "Албания"),
    "AND": (20, "Andorra", "Андорра"),
    "ARE": (784, "United Arab Emirates", "ОАЭ"),
    "ARG": (32, "Argentina", "Аргентина"),
    "ARM": (51, "Armenia", "Армения"),
    "ATG": (28, "Antigua and Barbuda", "Антигуа и Барбуда"),
    "AUS": (36, "Australia", "Австралия"),
    "AUT": (40, "Austria", "Австрия"),
    "AZE": (31, "Azerbaijan", "Азербайджан"),
    "BDI": (108, "Burundi", "Бурунди"),
    "BEL": (56, "Belgium", "Бельгия"),
    "BEN": (204, "Benin", "Бенин"),
    "BES": (535, "Bonaire", "Бонэйр, Синт-Эстатиус и Саба"),
    "BFA": (854, "Burkina Faso", "Буркина-Фасо"),
    "BGD": (50, "Bangladesh", "Бангладеш"),
    "BGR": (100, "Bulgaria", "Болгария"),
    "BHR": (48, "Bahrain", "Бахрейн"),
    "BHS": (44, "Bahamas", "Багамы"),
    "BIH": (70, "Bosnia Herzegovina", "Босния и Герцеговина"),
    "BLM": (652, "Saint Barthélemy", "Сен-Бартелеми"),
    "BLR": (112, "Belarus", "Беларусь"),
    "BLZ": (84, "Belize", "Белиз"),
    "BMU": (60, "Bermuda", "Бермудские о-ва"),
    "BOL": (68, "Bolivia (Plurinational State of)", "Боливия"),
    "BRA": (76, "Brazil", "Бразилия"),
    "BRB": (52, "Barbados", "Барбадос"),
    "BRN": (96, "Brunei Darussalam", "Бруней"),
    "BTN": (64, "Bhutan", "Бутан"),
    "BWA": (72, "Botswana", "Ботсвана"),
    "CAF": (140, "Central African Rep.", "Центрально-Африканская Республика"),
    "CAN": (124, "Canada", "Канада"),
    "CHE": (757, "Switzerland", "Швейцария"),
    "CHL": (152, "Chile", "Чили"),
    "CHN": (156, "China", "Китай"),
    "CIV": (384, "Côte d'Ivoire", "Кот-д’Ивуар"),
    "CMR": (120, "Cameroon", "Камерун"),
    "COD": (180, "Dem. Rep. of the Congo", "Конго - Киншаса"),
    "COG": (178, "Congo", "Конго - Браззавиль"),
    "COK": (184, "Cook Isds", "о-ва Кука"),
    "COL": (170, "Colombia", "Колумбия"),
    "COM": (174, "Comoros", "Коморы"),
    "CPV": (132, "Cabo Verde", "Кабо-Верде"),
    "CRI": (188, "Costa Rica", "Коста-Рика"),
    "CUB": (192, "Cuba", "Куба"),
    "CUW": (531, "Curaçao", "Кюрасао"),
    "CYM": (136, "Cayman Isds", "о-ва Кайман"),
    "CYP": (196, "Cyprus", "Кипр"),
    "CZE": (203, "Czechia", "Чехия"),
    "DEU": (276, "Germany", "Германия"),
    "DJI": (262, "Djibouti", "Джибути"),
    "DMA": (212, "Dominica", "Доминика"),
    "DNK": (208, "Denmark", "Дания"),
    "DOM": (214, "Dominican Rep.", "Доминиканская Республика"),
    "DZA": (12, "Algeria", "Алжир"),
    "ECU": (218, "Ecuador", "Эквадор"),
    "EGY": (818, "Egypt", "Египет"),
    "ERI": (232, "Eritrea", "Эритрея"),
    "ESP": (724, "Spain", "Испания"),
    "EST": (233, "Estonia", "Эстония"),
    "ETH": (231, "Ethiopia", "Эфиопия"),
    "FIN": (246, "Finland", "Финляндия"),
    "FJI": (242, "Fiji", "Фиджи"),
    "FLK": (238, "Falkland Isds (Malvinas)", "Фолклендские о-ва"),
    "FRA": (251, "France", "Франция"),
    "FRO": (234, "Faroe Isds", "Фарерские о-ва"),
    "FSM": (583, "FS Micronesia", "Федеративные Штаты Микронезии"),
    "GAB": (266, "Gabon", "Габон"),
    "GBR": (826, "United Kingdom", "Великобритания"),
    "GEO": (268, "Georgia", "Грузия"),
    "GHA": (288, "Ghana", "Гана"),
    "GIB": (292, "Gibraltar", "Гибралтар"),
    "GIN": (324, "Guinea", "Гвинея"),
    "GMB": (270, "Gambia", "Гамбия"),
    "GNB": (624, "Guinea-Bissau", "Гвинея-Бисау"),
    "GNQ": (226, "Equatorial Guinea", "Экваториальная Гвинея"),
    "GRC": (300, "Greece", "Греция"),
    "GRD": (308, "Grenada", "Гренада"),
    "GRL": (304, "Greenland", "Гренландия"),
    "GTM": (320, "Guatemala", "Гватемала"),
    "GUY": (328, "Guyana", "Гайана"),
    "HKG": (344, "China, Hong Kong SAR", "Гонконг (САР)"),
    "HND": (340, "Honduras", "Гондурас"),
    "HRV": (191, "Croatia", "Хорватия"),
    "HTI": (332, "Haiti", "Гаити"),
    "HUN": (348, "Hungary", "Венгрия"),
    "IDN": (360, "Indonesia", "Индонезия"),
    "IND": (699, "India", "Индия"),
    "IRL": (372, "Ireland", "Ирландия"),
    "IRN": (364, "Iran", "Иран"),
    "IRQ": (368, "Iraq", "Ирак"),
    "ISL": (352, "Iceland", "Исландия"),
    "ISR": (376, "Israel", "Израиль"),
    "ITA": (380, "Italy", "Италия"),
    "JAM": (388, "Jamaica", "Ямайка"),
    "JOR": (400, "Jordan", "Иордания"),
    "JPN": (392, "Japan", "Япония"),
    "KAZ": (398, "Kazakhstan", "Казахстан"),
    "KEN": (404, "Kenya", "Кения"),
    "KGZ": (417, "Kyrgyzstan", "Киргизия"),
    "KHM": (116, "Cambodia", "Камбоджа"),
    "KIR": (296, "Kiribati", "Кирибати"),
    "KNA": (659, "Saint Kitts and Nevis", "Сент-Китс и Невис"),
    "KOR": (410, "Korea, Rep.", "Республика Корея"),
    "KWT": (414, "Kuwait", "Кувейт"),
    "LAO": (418, "Lao People's Dem. Rep.", "Лаос"),
    "LBN": (422, "Lebanon", "Ливан"),
    "LBR": (430, "Liberia", "Либерия"),
    "LBY": (434, "Libya", "Ливия"),
    "LCA": (662, "Saint Lucia", "Сент-Люсия"),
    "LKA": (144, "Sri Lanka", "Шри-Ланка"),
    "LSO": (426, "Lesotho", "Лесото"),
    "LTU": (440, "Lithuania", "Литва"),
    "LUX": (442, "Luxembourg", "Люксембург"),
    "LVA": (428, "Latvia", "Латвия"),
    "MAC": (446, "China, Macao SAR", "Макао (САР)"),
    "MAR": (504, "Morocco", "Марокко"),
    "MDA": (498, "Rep. of Moldova", "Молдова"),
    "MDG": (450, "Madagascar", "Мадагаскар"),
    "MDV": (462, "Maldives", "Мальдивы"),
    "MEX": (484, "Mexico", "Мексика"),
    "MHL": (584, "Marshall Isds", "Маршалловы о-ва"),
    "MKD": (807, "North Macedonia", "Северная Македония"),
    "MLI": (466, "Mali", "Мали"),
    "MLT": (470, "Malta", "Мальта"),
    "MMR": (104, "Myanmar", "Мьянма (Бирма)"),
    "MNE": (499, "Montenegro", "Черногория"),
    "MNG": (496, "Mongolia", "Монголия"),
    "MNP": (580, "N. Mariana Isds", "Северные Марианские о-ва"),
    "MOZ": (508, "Mozambique", "Мозамбик"),
    "MRT": (478, "Mauritania", "Мавритания"),
    "MSR": (500, "Montserrat", "Монтсеррат"),
    "MTQ": (474, "Martinique (Overseas France)", "Мартиника"),
    "MUS": (480, "Mauritius", "Маврикий"),
    "MWI": (454, "Malawi", "Малави"),
    "MYS": (458, "Malaysia", "Малайзия"),
    "NAM": (516, "Namibia", "Намибия"),
    "NCL": (540, "New Caledonia", "Новая Каледония"),
    "NER": (562, "Niger", "Нигер"),
    "NGA": (566, "Nigeria", "Нигерия"),
    "NIC": (558, "Nicaragua", "Никарагуа"),
    "NIU": (570, "Niue", "Ниуэ"),
    "NLD": (528, "Netherlands", "Нидерланды"),
    "NOR": (579, "Norway", "Норвегия"),
    "NPL": (524, "Nepal", "Непал"),
    "NRU": (520, "Naoero", "Науру"),
    "NZL": (554, "New Zealand", "Новая Зеландия"),
    "OMN": (512, "Oman", "Оман"),
    "PAK": (586, "Pakistan", "Пакистан"),
    "PAN": (591, "Panama", "Панама"),
    "PER": (604, "Peru", "Перу"),
    "PHL": (608, "Philippines", "Филиппины"),
    "PLW": (585, "Palau", "Палау"),
    "PNG": (598, "Papua New Guinea", "Папуа — Новая Гвинея"),
    "POL": (616, "Poland", "Польша"),
    "PRK": (408, "Dem. People's Rep. of Korea", "КНДР"),
    "PRT": (620, "Portugal", "Португалия"),
    "PRY": (600, "Paraguay", "Парагвай"),
    "PSE": (275, "State of Palestine", "Палестинские территории"),
    "PYF": (258, "French Polynesia", "Французская Полинезия"),
    "QAT": (634, "Qatar", "Катар"),
    "ROU": (642, "Romania", "Румыния"),
    "RUS": (643, "Russian Federation", "Россия"),
    "RWA": (646, "Rwanda", "Руанда"),
    "SAU": (682, "Saudi Arabia", "Саудовская Аравия"),
    "SDN": (729, "Sudan", "Судан"),
    "SEN": (686, "Senegal", "Сенегал"),
    "SGP": (702, "Singapore", "Сингапур"),
    "SHN": (654, "Saint Helena", "о-в Св. Елены"),
    "SLB": (90, "Solomon Isds", "Соломоновы о-ва"),
    "SLE": (694, "Sierra Leone", "Сьерра-Леоне"),
    "SLV": (222, "El Salvador", "Сальвадор"),
    "SMR": (674, "San Marino", "Сан-Марино"),
    "SOM": (706, "Somalia", "Сомали"),
    "SPM": (666, "Saint Pierre and Miquelon", "Сен-Пьер и Микелон"),
    "SRB": (688, "Serbia", "Сербия"),
    "SSD": (728, "South Sudan", "Южный Судан"),
    "STP": (678, "Sao Tome and Principe", "Сан-Томе и Принсипи"),
    "SUR": (740, "Suriname", "Суринам"),
    "SVK": (703, "Slovakia", "Словакия"),
    "SVN": (705, "Slovenia", "Словения"),
    "SWE": (752, "Sweden", "Швеция"),
    "SWZ": (748, "Eswatini", "Эсватини"),
    "SXM": (534, "Saint Maarten", "Синт-Мартен"),
    "SYC": (690, "Seychelles", "Сейшельские о-ва"),
    "SYR": (760, "Syria", "Сирия"),
    "TCA": (796, "Turks and Caicos Isds", "Тёркс и Кайкос"),
    "TCD": (148, "Chad", "Чад"),
    "TGO": (768, "Togo", "Того"),
    "THA": (764, "Thailand", "Таиланд"),
    "TJK": (762, "Tajikistan", "Таджикистан"),
    "TKL": (772, "Tokelau", "Токелау"),
    "TKM": (795, "Turkmenistan", "Туркменистан"),
    "TLS": (626, "Timor-Leste", "Восточный Тимор"),
    "TON": (776, "Tonga", "Тонга"),
    "TTO": (780, "Trinidad and Tobago", "Тринидад и Тобаго"),
    "TUN": (788, "Tunisia", "Тунис"),
    "TUR": (792, "Turkiye", "Турция"),
    "TUV": (798, "Tuvalu", "Тувалу"),
    "TZA": (834, "United Rep. of Tanzania", "Танзания"),
    "UGA": (800, "Uganda", "Уганда"),
    "UKR": (804, "Ukraine", "Украина"),
    "URY": (858, "Uruguay", "Уругвай"),
    "USA": (842, "United States", "США"),
    "UZB": (860, "Uzbekistan", "Узбекистан"),
    "VAT": (336, "Holy See (Vatican City State)", "Ватикан"),
    "VCT": (670, "Saint Vincent and the Grenadines", "Сент-Винсент и Гренадины"),
    "VEN": (862, "Venezuela", "Венесуэла"),
    "VGB": (92, "Br. Virgin Isds", "Виргинские о-ва (Великобритания)"),
    "VNM": (704, "Viet Nam", "Вьетнам"),
    "VUT": (548, "Vanuatu", "Вануату"),
    "WLF": (876, "Wallis and Futuna Isds", "Уоллис и Футуна"),
    "WSM": (882, "Samoa", "Самоа"),
    "YEM": (887, "Yemen", "Йемен"),
    "ZAF": (710, "South Africa", "ЮАР"),
    "ZMB": (894, "Zambia", "Замбия"),
    "ZWE": (716, "Zimbabwe", "Зимбабве"),
}


def available_countries():
    """Вернуть строки справочника в порядке ISO3."""
    return [(*fields, iso) for iso, fields in REPORTERS_BY_ISO.items()]


def resolve_countries(codes):
    """Проверить ISO3 и сохранить указанный пользователем порядок стран."""
    if isinstance(codes, str):
        codes = [codes]
    if not isinstance(codes, (list, tuple)) or not codes:
        raise ValueError('В COUNTRIES укажи хотя бы одну страну, например ["BRA", "IND"].')
    selected = {}
    for value in codes:
        iso = value.strip().upper() if isinstance(value, str) else ""
        if iso not in REPORTERS_BY_ISO:
            raise ValueError(f"Неизвестный код страны {value!r}. Список кодов есть в REPORTERS_BY_ISO.")
        selected[iso] = (*REPORTERS_BY_ISO[iso], iso)
    return list(selected.values())


import argparse
from collections import defaultdict
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import hashlib
import json
import math
from math import ceil, fsum, isclose, isfinite
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile, TemporaryDirectory
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

MIN_YEAR = 1962

def validate_settings(country_codes, year, exact_year, force_download, aggregate_eu):
    if type(year) is not int or not MIN_YEAR <= year <= date.today().year:
        raise ValueError(f"Укажи целый год от {MIN_YEAR} до {date.today().year}.")
    if any(type(flag) is not bool for flag in (exact_year, force_download, aggregate_eu)):
        raise ValueError("Для EXACT_YEAR, FORCE_DOWNLOAD и AGGREGATE_EU укажи True или False.")
    return resolve_countries(country_codes)


from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.table import Table, TableColumn, TableStyleInfo


BASE = "https://comtradeapi.un.org"
AVAILABILITY = "/public/v1/getDa/C/A/HS"
PREVIEW = "/public/v1/preview/C/A/HS"
FLOWS = ("X", "M")
MAX_ROWS = 500


def _joined(items):
    if items is None or isinstance(items, str):
        return items
    return ",".join(map(str, items))


def query_params(reporter, year, flows, codes, partners):
    return dict(reporterCode=reporter, period=year, flowCode=_joined(flows),
                cmdCode=_joined(codes), partnerCode=_joined(partners), partner2Code=0,
                customsCode="C00", motCode=0, breakdownMode="classic",
                includeDesc="true", maxRecords=MAX_ROWS)


def _api_url(endpoint, params):
    query = urlencode(sorted((key, value) for key, value in params.items() if value is not None))
    return BASE + endpoint + ("?" + query if query else "")


def _retry_seconds(header, fallback):
    if header:
        try:
            return max(0, int(header))
        except ValueError:
            try:
                return max(0, (parsedate_to_datetime(header) - datetime.now(timezone.utc)).total_seconds())
            except (ValueError, TypeError, OverflowError):
                pass
    return fallback


def _valid_payload(endpoint, payload):
    if not isinstance(payload, dict) or payload.get("error"):
        return False
    if endpoint in (AVAILABILITY, PREVIEW):
        rows, count = payload.get("data"), payload.get("count")
        return (type(count) is int and count >= 0 and
                ((rows is None and count == 0) or
                 (isinstance(rows, list) and (len(rows) == count or
                                              (count >= MAX_ROWS and len(rows) == MAX_ROWS)))))
    if endpoint.startswith("/files/v1/app/reference/"):
        return isinstance(payload.get("results"), list) and not payload.get("more")
    return True


class ComtradeClient:
    """One HTTP client, rate limiter and resumable raw-response cache per run."""

    def __init__(self, cache, status=print):
        self.cache = Path(cache)
        self.status = status
        self.last_call = 0.0

    def _cache_file(self, url):
        key = hashlib.sha256(url.encode()).hexdigest()[:24]
        return self.cache / (key + ".json")

    def discard(self, url):
        path = self._cache_file(url)
        if path.is_file():
            path.replace(path.with_suffix(".rejected"))

    def get(self, endpoint, **params):
        url = _api_url(endpoint, params)
        path = self._cache_file(url)
        if path.is_file():
            try:
                saved = json.loads(path.read_text(encoding="utf-8"))
                if (isinstance(saved, dict) and saved.get("url") == url and
                        _valid_payload(endpoint, saved.get("payload"))):
                    return saved
            except (UnicodeError, json.JSONDecodeError):
                pass
            self.discard(url)
        self.cache.mkdir(parents=True, exist_ok=True)
        request = Request(url, headers={"Accept": "application/json", "User-Agent": "UN-Comtrade-notebook/1"})
        for attempt in range(3):
            time.sleep(max(0, 2.5 - (time.monotonic() - self.last_call)))
            self.last_call = time.monotonic()
            try:
                with urlopen(request, timeout=50) as response:
                    payload = json.load(response)
                if not _valid_payload(endpoint, payload):
                    raise ValueError(f"Некорректный или неполный ответ UN Comtrade: {url}")
                break
            except HTTPError as exc:
                if exc.code == 403 and "quota" in str(exc.reason).lower():
                    delay = _retry_seconds(exc.headers.get("Retry-After"), 0)
                    after = datetime.now().astimezone() + timedelta(seconds=delay)
                    resume = f"после {after:%d.%m.%Y %H:%M:%S}" if delay else "после восстановления квоты"
                    raise RuntimeError(f"Исчерпана квота UN Comtrade. Повтори загрузку {resume}.") from exc
                if exc.code not in (408, 429, 500, 502, 503, 504) or attempt == 2:
                    raise
                delay = _retry_seconds(exc.headers.get("Retry-After"), 8 * (attempt + 1))
                self.status(f"Comtrade: HTTP {exc.code}, повтор через {math.ceil(delay)} с")
            except (URLError, TimeoutError, ConnectionError, json.JSONDecodeError) as exc:
                if attempt == 2:
                    raise
                delay = 5 * (attempt + 1)
                self.status(f"Comtrade: {type(exc).__name__}, повтор через {delay} с")
            time.sleep(delay)
        result = {"url": url, "retrieved_utc": datetime.now(timezone.utc).isoformat(), "payload": payload}
        with NamedTemporaryFile("w", encoding="utf-8", suffix=".tmp", dir=self.cache, delete=False) as stream:
            temporary = Path(stream.name)
            try:
                json.dump(result, stream, ensure_ascii=False, allow_nan=False)
            except Exception:
                stream.close()
                temporary.unlink(missing_ok=True)
                raise
        try:
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)
        return result


def _rows(client, reporter, year, flows, codes, partners):
    """Split capped selections or oversized URLs without counting a row twice."""
    try:
        response = client.get(PREVIEW, **query_params(reporter, year, flows, codes, partners))
    except HTTPError as exc:
        if exc.code not in (400, 414):
            raise
        failure = exc
    else:
        payload = response["payload"]
        if not _valid_payload(PREVIEW, payload):
            raise ValueError(f"Comtrade вернул неполный ответ для {reporter}, {year}.")
        if payload["count"] < MAX_ROWS:
            result = {}
            try:
                for row in payload.get("data") or []:
                    flow, partner, cmd = row["flowCode"], int(row["partnerCode"]), str(row["cmdCode"])
                    valid_cmd = (len(cmd) == 2 and cmd.isdigit()) if codes == ("AG2",) else cmd in codes
                    if (flow not in flows or (partners is not None and partner not in partners) or
                            not valid_cmd or int(row["reporterCode"]) != reporter or int(row["period"]) != year or
                            int(row["partner2Code"]) != 0 or row["customsCode"] != "C00" or
                            int(row["motCode"]) != 0 or not row["classificationCode"]):
                        raise ValueError("Ответ Comtrade содержит данные из другого среза.")
                    key = flow, partner, cmd
                    value = float(row["primaryValue"])
                    if not math.isfinite(value) or value < 0:
                        raise ValueError(f"Некорректная стоимость Comtrade: {key}.")
                    if key in result:
                        old = result[key]
                        if (old["classificationCode"] != row["classificationCode"] or
                                not math.isclose(value, float(old["primaryValue"]), rel_tol=1e-10, abs_tol=.01)):
                            raise ValueError(f"Противоречивые значения Comtrade: {key}.")
                    else:
                        result[key] = row
            except (KeyError, TypeError, ValueError) as exc:
                if hasattr(client, "discard"):
                    client.discard(response["url"])
                raise ValueError(f"Не удалось проверить ответ Comtrade: {response['url']}") from exc
            return list(result.values())
        failure = ValueError(f"Comtrade вернул предельные {MAX_ROWS} записей: {response['url']}")
    # TOTAL for all partners cannot be split by partner without an exhaustive partner universe.
    # Split that query by flow; explicit lists can also be divided by commodity or partner.
    for index, values in enumerate((flows, codes, partners)):
        if values is not None and len(values) > 1:
            mid = len(values) // 2
            result = []
            for part in (values[:mid], values[mid:]):
                groups = [flows, codes, partners]
                groups[index] = part
                result.extend(_rows(client, reporter, year, *groups))
            return result
    raise failure


def _commodity_rows(client, reporter, year, flows, codes, partners):
    size = min(150, 470 // (len(flows) * len(partners)))
    rows = []
    for start in range(0, len(codes), size):
        rows.extend(_rows(client, reporter, year, flows, codes[start:start + size], partners))
    return rows


def _flow_rows(rows, flow, classification):
    result = [row for row in rows if row["flowCode"] == flow]
    if any(row["classificationCode"] != classification for row in result):
        raise ValueError(f"Разные версии товарной классификации Comtrade для потока {flow}.")
    return result


def _choose_breakouts(total, hs2, hs4, p2, p4, partners):
    chapters = {row["cmdCode"]: float(row["primaryValue"]) for row in hs2}
    bilateral_chapters = {(row["cmdCode"], int(row["partnerCode"])): float(row["primaryValue"]) for row in p2}
    bilateral_goods = {(row["cmdCode"], int(row["partnerCode"])): float(row["primaryValue"]) for row in p4}
    by_chapter = defaultdict(list)
    for row in hs4:
        if float(row["primaryValue"]) > total * .05:
            by_chapter[row["cmdCode"][:2]].append(row)
    selected, conflicts = [], []
    tolerance = max(1, total * 1e-9)
    for chapter, goods in by_chapter.items():
        world_ok = sum(float(r["primaryValue"]) for r in goods) <= chapters.get(chapter, 0) + tolerance
        bilateral_ok = all(sum(bilateral_goods.get((r["cmdCode"], partner), 0) for r in goods)
                           <= bilateral_chapters.get((chapter, partner), 0) + tolerance for partner in partners)
        if world_ok and bilateral_ok:
            selected.extend(goods)
        else:
            conflicts.extend(r["cmdCode"] for r in goods)
    return selected, conflicts


def download_country(client, country, year, references):
    """Fetch one exact country-year. Return None if a positive world flow is missing."""
    code, name, ru, iso = country
    client.status(f"{iso} · итоги торговли за {year}")
    all_totals = _rows(client, code, year, FLOWS, ("TOTAL",), None)
    world = {r["flowCode"]: r for r in all_totals if int(r["partnerCode"]) == 0}
    if any(flow not in world or float(world[flow]["primaryValue"]) <= 0 for flow in FLOWS):
        return None
    totals = {f: float(world[f]["primaryValue"]) for f in FLOWS}
    versions = {f: world[f]["classificationCode"] for f in FLOWS}
    partners = {}
    for row in all_totals:
        partner = int(row["partnerCode"])
        if partner:
            item = partners.setdefault(str(partner), {"M": 0., "X": 0., "name": row["partnerDesc"]})
            item[row["flowCode"]] = float(row["primaryValue"])
    top5 = sorted((int(p) for p in partners), key=lambda p: (-(partners[str(p)]["X"] + partners[str(p)]["M"]), p))[:5]
    client.status(f"{iso} · товарные группы по миру")
    world_rows = _rows(client, code, year, FLOWS, ("AG2",), (0,))
    hs2 = {f: _flow_rows(world_rows, f, versions[f]) for f in FLOWS}
    if any(not hs2[f] for f in FLOWS):
        raise ValueError(f"{ru}, {year}: нет мировых годовых данных по главам HS2.")
    hs4, partner_hs4 = {}, {}
    # Normally the two flows use the same HS revision and can share requests.
    for classification in dict.fromkeys(versions.values()):
        if not re.fullmatch(r"H\d+", classification):
            raise ValueError(f"Неизвестная версия HS: {classification}")
        flows = tuple(f for f in FLOWS if versions[f] == classification)
        chapters = {r["cmdCode"] for f in flows for r in hs2[f] if float(r["primaryValue"]) > totals[f] * .05}
        if classification not in references:
            response = client.get(f"/files/v1/app/reference/{classification}.json")["payload"]
            if response.get("classCode", classification) != classification or not response.get("results"):
                raise ValueError(f"Нет справочника товарных кодов {classification}.")
            references[classification] = response["results"]
        codes = sorted({r["id"] for r in references[classification]
                        if str(r.get("aggrlevel")) == "4" and r["id"][:2] in chapters})
        client.status(f"{iso} · детальные товарные позиции ({len(codes)} кодов)")
        goods = _commodity_rows(client, code, year, flows, codes, (0,))
        selected_codes = sorted({r["cmdCode"] for r in goods if float(r["primaryValue"]) > totals[r["flowCode"]] * .05})
        bilateral = _commodity_rows(client, code, year, flows, selected_codes, top5) if top5 else []
        for f in flows:
            hs4[f] = _flow_rows(goods, f, classification)
            partner_hs4[f] = _flow_rows(bilateral, f, classification)
    output = {"code": code, "country": name, "страна": ru, "iso": iso, "year": year, "top5": top5,
              "partners": partners, "warnings": [], "flows": {}}
    for f in FLOWS:
        client.status(f"{iso} · {'экспорт' if f == 'X' else 'импорт'} по основным партнёрам")
        p2 = _flow_rows(_rows(client, code, year, (f,), ("AG2",), top5), f, versions[f]) if top5 else []
        gap = totals[f] - sum(float(r["primaryValue"]) for r in hs2[f])
        if gap < -max(1, totals[f] * 1e-9):
            raise ValueError(f"{ru}, {year}, {f}: сумма по главам HS2 превышает общий итог.")
        selected, conflicts = _choose_breakouts(totals[f], hs2[f], hs4[f], p2, partner_hs4[f], top5)
        if conflicts:
            flow_name = "Экспорт" if f == "X" else "Импорт"
            output["warnings"].append(f"{flow_name}: позиции HS4 {', '.join(conflicts)} оставлены в главах HS2 из-за расхождения опубликованных сумм.")
        output["flows"][f] = {
            "total": totals[f], "total_row": world[f], "totals_by_partner": _flow_rows(all_totals, f, versions[f]),
            "hs2": hs2[f], "hs4_candidates": hs4[f], "hs4_selected": selected, "partner_hs2": p2,
            "partner_hs4": partner_hs4[f], "classification": versions[f], "hs2_gap": gap,
            "hs2_url": _api_url(PREVIEW, query_params(code, year, FLOWS, "AG2", (0,))),
            "partner_hs2_url": _api_url(PREVIEW, query_params(code, year, (f,), "AG2", top5)),
        }
    # Empty display slots never go into an API request.
    while len(top5) < 5:
        empty = -100 - len(top5)
        partners[str(empty)] = {"name": "", "X": 0.0, "M": 0.0}
        top5.append(empty)
    return output


CACHE_VERSION = "comtrade-trade-v1"
# Earlier notebooks hashed the code of their two downloaders into the cache path.
LEGACY_VERSIONS = (
    "5f8f88f6fbde39433f9848135d8f5e186bb3b69ed44c8063ce3751dc1becffd7",
    "42e196da6e6ad83a88c483779e5c1d997fe48b435eb8b0fb19c35501d2d95978",
)


def _read(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, UnicodeError, json.JSONDecodeError):
        return None


def _write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(".tmp")
    part.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False), encoding="utf-8")
    part.replace(path)


@contextmanager
def _cache_lock(folder):
    folder.mkdir(exist_ok=True)
    with (folder / "run.lock").open("a+b") as lock:
        if not lock.tell():
            lock.write(b"0")
            lock.flush()
        lock.seek(0)
        try:
            if sys.platform == "win32":
                import msvcrt
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as error:
            raise RuntimeError("Другая загрузка уже обновляет торговлю в этой папке.") from error
        yield


def _release(rows, code):
    records = []
    for row in rows:
        if int(row["reporterCode"]) != code:
            continue
        if not row.get("lastReleased") or row.get("datasetChecksum") is None or not row.get("datasetCode"):
            return []
        records.append((int(row["period"]), str(row["datasetCode"]), row["classificationCode"],
                        row["lastReleased"], str(row["datasetChecksum"])))
    return sorted(records)


def _signature(version, release):
    return hashlib.sha256(json.dumps([version, release]).encode()).hexdigest()[:24]


def _complete(data, country, year):
    code, name, ru, iso = country
    try:
        if (data["code"], data["country"], data["страна"], data["iso"], data["year"]) != (code, name, ru, iso, year):
            return False
        if len(set(data["top5"])) != 5 or any(str(p) not in data["partners"] for p in data["top5"]):
            return False
        for flow in ("X", "M"):
            block = data["flows"][flow]
            row = block["total_row"]
            if (int(row["reporterCode"]), int(row["period"]), row["flowCode"]) != (code, year, flow):
                return False
            if not (math.isfinite(block["total"]) and block["total"] > 0 and
                    math.isclose(block["total"], float(row["primaryValue"]))):
                return False
            if not block["hs2"] or not block["totals_by_partner"]:
                return False
            if not block["partner_hs2"] and any(p > 0 for p in data["top5"]):
                return False
            if any(not isinstance(block[k], list) for k in ("hs4_selected", "hs4_candidates", "partner_hs4")):
                return False
        return True
    except (KeyError, TypeError, ValueError):
        return False


def _metadata(client, reporters, years):
    params = dict(reporterCode=",".join(map(str, reporters)), period=",".join(map(str, years)), maxRecords=500)
    try:
        payload = client.get(AVAILABILITY, **params)["payload"]
    except HTTPError as exc:
        if exc.code not in (400, 414) or (len(reporters) == 1 and len(years) == 1):
            raise
    else:
        rows = payload.get("data")
        count = payload.get("count")
        if rows is None and count == 0:
            return []
        if not isinstance(rows, list) or payload.get("error"):
            raise ValueError("Некорректный список публикаций UN Comtrade.")
        if len(rows) < 500 and (count is None or count < 500):
            if count is not None and count != len(rows):
                raise ValueError("UN Comtrade вернул неполный список публикаций.")
            return rows
    if len(reporters) > 1:
        mid = len(reporters) // 2
        return _metadata(client, reporters[:mid], years) + _metadata(client, reporters[mid:], years)
    if len(years) > 1:
        mid = len(years) // 2
        return _metadata(client, reporters, years[:mid]) + _metadata(client, reporters, years[mid:])
    raise ValueError("Список публикаций одной страны за один год достиг лимита ответа.")


def _periods(end, count):
    return list(range(end, max(end - count, MIN_YEAR - 1), -1))


def _cached_snapshot(folder, country, year, release, window, archived):
    # Old archives may be keyed by one release or a four-year window. EU detail
    # has always been keyed by the corresponding *annual* release.
    code = country[0]
    possible = [(version, release) for version in LEGACY_VERSIONS]
    wide = _release(window, code)
    if wide and wide != release:
        possible.append((LEGACY_VERSIONS[0], wide))
    if _release([row for row in archived if int(row["period"]) == year], code) == release:
        previous_window = _release(archived, code)
        if previous_window:
            possible.append((LEGACY_VERSIONS[0], previous_window))
    for version, key in possible:
        item = _read(folder / _signature(version, key) / "complete.json")
        if _complete(item, country, year):
            return item, _signature(version, release)
    return None, None


def _country_year(client, cache, work, country, year, year_rows, window, archived, references, force, pending):
    code, _, label, iso = country
    release = _release(year_rows, code)
    key = _signature(CACHE_VERSION, release) if release else None
    folder = cache / iso
    target = folder / key if key else work / iso / str(year)
    state = target / "complete.json"
    missing = {"no_both_flows": year}
    if release and not force:
        saved = _read(state)
        if _complete(saved, country, year):
            return saved, key, True
        if saved == missing:
            return None, key, True
        item, cached_key = _cached_snapshot(folder, country, year, release, window, archived)
        if item is not None:
            return item, cached_key, True
        if any(_read(folder / _signature(v, release) / "no-both-flows.json") == {"year": year}
               for v in LEGACY_VERSIONS):
            return None, key, True

    client.cache = (work / iso / str(year) if force else target) / "cache"
    client.cache.mkdir(parents=True, exist_ok=True)
    raw = client.cache
    data = download_country(client, country, year, references)
    if release:
        # Avoid mixing revisions when a publication changes during a long cold download.
        client.cache = work / "recheck" / iso / str(year)
        client.cache.mkdir(parents=True, exist_ok=True)
        if _release(_metadata(client, [code], [year]), code) != release:
            if not force:
                with TemporaryDirectory(dir=target) as obsolete:
                    raw.replace(Path(obsolete) / "cache")
            raise ValueError(f"{label} · публикация за {year} год изменилась. Запусти загрузку ещё раз.")
    if data is not None and not _complete(data, country, year):
        raise ValueError(f"{label} · не удалось проверить полноту импорта и экспорта за {year} год.")
    if release:
        value = data if data is not None else missing
        if force:
            pending.append((state, value))
        else:
            _write(state, value)
    return data, key, False


def download_selected(root, countries, year, exact_year, force, progress):
    """По одному правилу выбирает год с обоими потоками для каждого респондента."""
    if type(year) is not int or not MIN_YEAR <= year <= date.today().year:
        raise ValueError(f"Укажи целый год от {MIN_YEAR} до {date.today().year}.")
    countries = resolve_countries(COUNTRIES) if countries is None else list(countries)
    if not countries or len({c[0] for c in countries}) != len(countries):
        raise ValueError("Выбери хотя бы одну страну, каждую один раз.")
    for code, name, ru, iso in countries:
        if type(code) is not int or code <= 0 or not name or not ru or not re.fullmatch("[A-Z]{3}", iso):
            raise ValueError(f"Некорректная запись страны: {(code, name, ru, iso)}")
    cache = Path(root) / ".comtrade-cache"
    result, pending = [], []
    reused = 0
    with _cache_lock(cache), TemporaryDirectory(prefix="atlantic-comtrade-") as tmp:
        work = Path(tmp)
        meta_folder = work / "metadata"
        meta_folder.mkdir()
        label = "Проверка публикаций Comtrade"
        client = ComtradeClient(meta_folder, lambda message: progress(f"{label} · {message}", len(result)))
        first_years = _periods(year, 1 if exact_year else 4)
        first_rows = []
        for start in range(0, len(countries), 12):
            codes = [c[0] for c in countries[start:start + 12]]
            progress(f"Проверяю публикации Comtrade · стран в запросе {len(codes)}", 0)
            first_rows.extend(_metadata(client, codes, first_years))
        old_meta = _read(cache / "trade_latest" / "availability.json") or {}
        archived = old_meta.get("payload", {}).get("data") or []
        references = {}
        for country in countries:
            code, _, label, _ = country
            years = first_years
            rows = [r for r in first_rows if int(r["reporterCode"]) == code]
            data = None
            while True:
                for candidate in years:
                    selected = [r for r in rows if int(r["period"]) == candidate]
                    if not selected:
                        continue
                    progress(f"{label} · проверяю {candidate} год", len(result))
                    data, key, from_cache = _country_year(client, cache, work, country, candidate, selected, rows,
                                                          archived, references, force, pending)
                    if data is not None:
                        break
                if data is not None or exact_year or years[-1] == MIN_YEAR:
                    break
                years = _periods(years[-1] - 1, 4)
                progress(f"{label} · ищу публикации за {years[-1]}–{years[0]} гг.", len(result))
                client.cache = meta_folder
                rows = _metadata(client, [code], years)
            if data is None:
                period = f"за {year} год" if exact_year else f"по {year} год включительно"
                raise ValueError(f"{label} · нет года с данными и по импорту, и по экспорту {period}.")
            reused += int(from_cache)
            result.append(dict(data, _comtrade_release=key, _comtrade_dataset=_release(selected, code)))
            origin = "из кэша" if from_cache else "данные получены"
            progress(f"{label} · {data['year']} · {origin}", len(result))
        for path, item in pending:
            _write(path, item)
    progress(f"Готово · из кэша {reused}, загружено {len(result) - reused}", len(result))
    return result


EU_CODE = -27  # Внутренний код ЕС-27. В API передаются коды стран.
EU_NAME = "ЕС-27"
EU_MEMBERS = {
    40: "AUT", 56: "BEL", 100: "BGR", 191: "HRV", 196: "CYP", 203: "CZE",
    208: "DNK", 233: "EST", 246: "FIN", 251: "FRA", 276: "DEU", 300: "GRC",
    348: "HUN", 372: "IRL", 380: "ITA", 428: "LVA", 440: "LTU", 442: "LUX",
    470: "MLT", 528: "NLD", 616: "POL", 620: "PRT", 642: "ROU", 703: "SVK",
    705: "SVN", 724: "ESP", 752: "SWE",
}
# В старых рядах встречаются объединённые территории и исторические коды.
# Пересекающиеся записи одного потока нужно выявить до сложения.
_ALTERNATES = {58: (56, 442), 200: (203, 703), 250: (251,), 278: (276,), 280: (276,)}


def _ranking(partners):
    return sorted(
        (int(code) for code, value in partners.items() if value["M"] + value["X"] > 0),
        key=lambda code: (-(partners[str(code)]["X"] + partners[str(code)]["M"]), code),
    )


def eu_turnover_summary(country):
    """Место ЕС-27 и доля в мировом обороте страны по суммам экспорта и импорта."""
    partners = country["partners"]
    if str(EU_CODE) not in partners:
        partners, _, _ = plan_eu(country)
    eu = partners[str(EU_CODE)]
    turnover = eu["X"] + eu["M"]
    if not turnover:
        return None, 0.0
    world = sum(country["flows"][flow]["total"] for flow in ("X", "M"))
    return _ranking(partners).index(EU_CODE) + 1, 100 * turnover / world


def plan_eu(country):
    """Собрать суммы по партнёрам и определить, какие страны входят в каждую из пяти позиций."""
    reporter = next(
        (code for code, iso in EU_MEMBERS.items() if iso == country.get("iso")),
        country["code"],
    )
    raw = {int(key): value for key, value in country["partners"].items()}
    members = set(EU_MEMBERS) - {reporter}
    skipped = {0, 97}  # Мировой итог и готовый агрегат ЕС из источника.
    if reporter in EU_MEMBERS:
        skipped.add(reporter)
    for alternate, overlap in _ALTERNATES.items():
        if alternate not in raw:
            continue
        for flow in ("X", "M"):
            if not raw[alternate][flow]:
                continue
            if any(raw.get(code, {}).get(flow, 0) for code in overlap):
                raise ValueError(
                    f'{country["страна"]}, {country["year"]} · перекрываются коды партнёров '
                    f'Comtrade {alternate} и {overlap}. Однозначно получить сумму ЕС-27 нельзя.'
                )
            if reporter in overlap and len(overlap) > 1:
                raise ValueError(f'{country["страна"]}, {country["year"]} · в коде {alternate} нельзя отделить торговлю страны с самой собой.')
        if reporter in overlap:
            skipped.add(alternate)
        else:
            members.add(alternate)

    partners = {
        str(code): dict(value) for code, value in raw.items()
        if code not in members and code not in skipped
    }
    eu = {"name": EU_NAME}
    for flow in ("X", "M"):
        eu[flow] = fsum(raw[code][flow] for code in members if code in raw)
    partners[str(EU_CODE)] = eu
    ranked = _ranking(partners)[:5]
    groups = {code: (tuple(sorted(members)) if code == EU_CODE else (code,)) for code in ranked}
    # При числе партнёров меньше пяти оставляем свободные позиции пустыми.
    while len(ranked) < 5:
        empty = -100 - len(ranked)
        ranked.append(empty)
        partners[str(empty)] = {"name": "", "M": 0, "X": 0}
        groups[empty] = ()
    return partners, ranked, groups


def apply_eu(country, plan, rows):
    """Сложить двусторонние значения по товарам до расчёта долей партнёров."""
    partners, top5, groups = plan
    logical = {physical: display for display, codes in groups.items() for physical in codes}
    needed = {
        flow: {str(row["cmdCode"]) for key in ("hs2", "hs4_selected") for row in info[key]}
        for flow, info in country["flows"].items()
    }
    seen = {}
    buckets = defaultdict(list)

    def collect(row):
        physical = int(row["partnerCode"])
        flow = row["flowCode"]
        cmd = str(row["cmdCode"])
        if physical not in logical or cmd not in needed[flow]:
            return
        value = float(row["primaryValue"])
        if not isfinite(value) or value < 0:
            raise ValueError(f'{country["страна"]} · некорректная стоимость для партнёра {physical}, {flow}, код {cmd}.')
        key = (flow, physical, cmd)
        if key in seen:
            if not isclose(value, seen[key], rel_tol=1e-12, abs_tol=0.01):
                raise ValueError(f'{country["страна"]} · разные значения одного показателя Comtrade: {key}.')
            return
        seen[key] = value
        buckets[flow, logical[physical], cmd].append(value)

    for info in country["flows"].values():
        for key in ("partner_hs2", "partner_hs4"):
            for row in info[key]:
                collect(row)
    for row in rows:
        collect(row)

    flows = {flow: dict(info, partner_hs2=[], partner_hs4=[]) for flow, info in country["flows"].items()}
    for (flow, partner, cmd), values in sorted(buckets.items()):
        field = "partner_hs2" if len(cmd) == 2 else "partner_hs4"
        flows[flow][field].append({
            "flowCode": flow, "cmdCode": cmd, "partnerCode": partner,
            "partnerDesc": partners[str(partner)]["name"], "primaryValue": fsum(values),
        })
    return dict(country, partners=partners, top5=top5, flows=flows)


def _digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _goods(country):
    return {flow: sorted({r["cmdCode"] for key in ("hs2", "hs4_selected") for r in info[key]})
            for flow, info in country["flows"].items()}


def _eu_rows(client, country, partners, goods):
    all_codes = sorted(set(goods["M"]) | set(goods["X"]))
    rows = []
    for start in range(0, len(partners), 5):
        group = partners[start:start + 5]
        batches = [(("X",), goods["X"], "экспорт"), (("M",), goods["M"], "импорт")]
        if len(group) * len(all_codes) * 2 < MAX_ROWS:
            batches = [(FLOWS, all_codes, "экспорт и импорт")]
        for flows, codes, label in batches:
            client.status(f"{label} · партнёры {start+1}–{start+len(group)} из {len(partners)}")
            full = _rows(client, country["code"], country["year"], flows, tuple(codes), group)
            for flow in flows:
                checked = _flow_rows(full, flow, country["flows"][flow]["classification"])
                for row in checked:
                    if row["cmdCode"] in goods[flow]:
                        rows.append({"flowCode": flow, "cmdCode": row["cmdCode"], "partnerCode": int(row["partnerCode"]),
                                     "primaryValue": float(row["primaryValue"])})
    return rows


def enrich_eu(root, countries, force, progress):
    """Загрузить недостающие двусторонние данные и объединить партнёров ЕС-27."""
    base = Path(root) / ".comtrade-cache"
    result = []
    with _cache_lock(base), TemporaryDirectory(prefix="atlantic-comtrade-eu-") as tmp:
        work = Path(tmp)
        client = ComtradeClient(work)
        for index, country in enumerate(countries):
            def status(message):
                progress(f'{country["страна"]} · {message}', index)
            client.status = status
            plan = plan_eu(country)
            native = set(country["top5"])
            partners = sorted({p for members in plan[2].values() for p in members} - native)
            rows = []
            origin = "достаточно основной выгрузки"
            if partners:
                goods = _goods(country)
                release = country.get("_comtrade_release")
                signature = _digest(["eu-partners-v1", partners, goods])[:20]
                folder = work / country["iso"]
                if isinstance(release, str) and re.fullmatch(r"[a-f0-9]{24}", release):
                    folder = base / "eu-details" / country["iso"] / release / signature
                complete = folder / "rows.json"
                paths = [complete]
                dataset = country.get("_comtrade_dataset")
                if dataset and release == _signature(CACHE_VERSION, dataset):
                    for version in LEGACY_VERSIONS:
                        paths.append(folder.parent.parent / _signature(version, dataset) / signature / "rows.json")
                saved = None
                for path in ([] if force else paths):
                    old = _read(path)
                    if (isinstance(old, dict) and old.get("signature") == signature
                            and isinstance(old.get("rows"), list) and old.get("digest") == _digest(old["rows"])):
                        saved = old
                        break
                if saved is not None:
                    rows = saved["rows"]
                    origin = "из кэша"
                else:
                    raw = (work / ("force-" + country["iso"]) if force else folder) / "requests"
                    client.cache = raw
                    rows = _eu_rows(client, country, partners, goods)
                    expected = country.get("_comtrade_dataset")
                    if expected:
                        status("проверяю версию публикации после загрузки")
                        client.cache = work / ("verify-" + country["iso"])
                        records = _metadata(client, [country["code"]], [country["year"]])
                        if _release(records, country["code"]) != sorted(tuple(r) for r in expected):
                            if not force and raw.is_dir():
                                with TemporaryDirectory(dir=folder) as obsolete:
                                    raw.replace(Path(obsolete) / "requests")
                            raise ValueError(f'{country["страна"]} · публикация изменилась. Повтори загрузку.')
                    # Validate the regrouped rows before publishing this cache entry.
                    aggregated = apply_eu(country, plan, rows)
                    _write(complete, {"signature": signature, "digest": _digest(rows), "rows": rows})
                    result.append(aggregated)
                    progress(f'{country["страна"]} · {country["year"]} · двусторонние данные получены', index+1)
                    continue
            result.append(apply_eu(country, plan, rows))
            progress(f'{country["страна"]} · {country["year"]} · {origin}', index+1)
    return result


# Для кратких товарных подписей используются русские названия глав HS2 и позиций HS4.
# В названии остатка перечисляются конкретные позиции, учтённые отдельно.
RU = {
    'Areas, nes': 'Неуказанные территории',
    'Argentina': 'Аргентина',
    'Australia': 'Австралия',
    'Brazil': 'Бразилия',
    'Canada': 'Канада',
    'China': 'Китай',
    'China, Hong Kong SAR': 'Гонконг',
    'France': 'Франция',
    'Germany': 'Германия',
    'India': 'Индия',
    'Indonesia': 'Индонезия',
    'Italy': 'Италия',
    'Japan': 'Япония',
    'Malaysia': 'Малайзия',
    'Mexico': 'Мексика',
    'Netherlands': 'Нидерланды',
    'Other Africa, nes': 'Прочая Африка, н.у.д.',
    'Other Asia, nes': 'Прочая Азия, н.у.д.',
    'Other Europe, nes': 'Прочая Европа, н.у.д.',
    'Philippines': 'Филиппины',
    'Rep. of Korea': 'Республика Корея',
    'Russian Federation': 'Россия',
    'Saudi Arabia': 'Саудовская Аравия',
    'Singapore': 'Сингапур',
    'South Africa': 'ЮАР',
    'Spain': 'Испания',
    'Switzerland': 'Швейцария',
    'Thailand': 'Таиланд',
    'Turkiye': 'Турция',
    'Türkiye': 'Турция',
    'USA': 'США',
    'United Arab Emirates': 'ОАЭ',
    'United Kingdom': 'Великобритания',
    'United States': 'США',
    'Viet Nam': 'Вьетнам',
}

HS4_RU = {
    '1005': 'Кукуруза',
    '1006': 'Рис',
    '1201': 'Соевые бобы',
    '1507': 'Соевое масло',
    '1511': 'Пальмовое масло',
    '1701': 'Сахар',
    '2304': 'Соевый жмых и шрот',
    '2523': 'Цемент',
    '2601': 'Железные руды и концентраты',
    '2610': 'Хромовые руды',
    '2614': 'Титановые руды',
    '2615': 'Циркониевые и другие руды',
    '2701': 'Каменный уголь',
    '2709': 'Нефть сырая',
    '2710': 'Нефтепродукты',
    '2711': 'Газообразные углеводороды (включая природный газ)',
    '2902': 'Циклические углеводороды',
    '2905': 'Ациклические спирты',
    '3002': 'Вакцины, сыворотки и препараты крови',
    '3004': 'Лекарства в дозах или розничной упаковке',
    '3901': 'Полимеры этилена',
    '3902': 'Полимеры пропилена',
    '7102': 'Алмазы',
    '7108': 'Золото',
    '7110': 'Платина и металлы платиновой группы',
    '7113': 'Ювелирные изделия',
    '7202': 'Ферросплавы',
    '7207': 'Полуфабрикаты из железа и нелегированной стали',
    '7208': 'Горячекатаный прокат',
    '8411': 'Турбореактивные и газотурбинные двигатели',
    '8471': 'Вычислительные машины',
    '8473': 'Части вычислительной и офисной техники',
    '8504': 'Трансформаторы и преобразователи',
    '8517': 'Телефоны и аппаратура связи',
    '8524': 'Модули плоских дисплеев',
    '8528': 'Мониторы и телевизоры',
    '8541': 'Полупроводниковые приборы',
    '8542': 'Интегральные схемы',
    '8544': 'Изолированные провода и кабели',
    '8701': 'Тракторы и тягачи',
    '8703': 'Легковые автомобили',
    '8704': 'Грузовые автомобили',
    '8708': 'Части автомобилей',
    '8800': 'Авиационная продукция',
    '8802': 'Самолёты и вертолёты',
    '8807': 'Части летательных аппаратов',
    '9018': 'Медицинские приборы',
    '9999': 'Товары без расшифровки',
}

SHORT2 = {
    '01': 'Живые животные',
    '02': 'Мясо',
    '03': 'Рыба и морепродукты',
    '04': 'Молочная продукция и яйца',
    '05': 'Прочие продукты животного происхождения',
    '06': 'Живые растения и срезанные цветы',
    '07': 'Овощи',
    '08': 'Фрукты и орехи',
    '09': 'Кофе, чай и пряности',
    '10': 'Злаки',
    '11': 'Продукция мукомольной промышленности',
    '12': 'Масличные семена',
    '13': 'Природные смолы, растительные соки и экстракты',
    '14': 'Растительные материалы для плетения и прочие растительные продукты',
    '15': 'Жиры и масла',
    '16': 'Продукция из мяса и рыбы',
    '17': 'Сахар и кондитерские изделия',
    '18': 'Какао и продукты из него',
    '19': 'Продукция из зерна и муки',
    '20': 'Продукты из овощей и фруктов',
    '21': 'Разные пищевые продукты',
    '22': 'Напитки',
    '23': 'Корма и отходы пищевой промышленности',
    '24': 'Табак и табачные изделия',
    '25': 'Соль, сера и минеральное сырьё',
    '26': 'Руды',
    '27': 'Топливо и энергия',
    '28': 'Неорганическая химия',
    '29': 'Органическая химия',
    '30': 'Фармацевтика',
    '31': 'Удобрения',
    '32': 'Красители и краски',
    '33': 'Парфюмерия и косметика',
    '34': 'Мыло и моющие средства',
    '35': 'Белковые вещества и клеи',
    '36': 'Взрывчатые вещества, пиротехника и спички',
    '37': 'Фото- и киноматериалы',
    '38': 'Прочая химическая продукция',
    '39': 'Пластмассы',
    '40': 'Каучук и резина',
    '41': 'Кожевенное сырьё и кожа',
    '42': 'Изделия из кожи, дорожные сумки и чемоданы',
    '43': 'Натуральный и искусственный мех и изделия из него',
    '44': 'Древесина',
    '45': 'Пробка и изделия из неё',
    '46': 'Плетёные изделия из растительных материалов',
    '47': 'Целлюлоза',
    '48': 'Бумага и картон',
    '49': 'Печатная продукция и рукописи',
    '50': 'Шёлк',
    '51': 'Шерсть и другие волокна животного происхождения',
    '52': 'Хлопок',
    '53': 'Прочие растительные текстильные волокна и бумажная пряжа',
    '54': 'Химические нити',
    '55': 'Химические волокна',
    '56': 'Вата, войлок, нетканые материалы, специальные нити и канаты',
    '57': 'Ковры и прочие текстильные напольные покрытия',
    '58': 'Специальные ткани, кружева, гобелены и вышивка',
    '59': 'Ткани с покрытием и технические текстильные изделия',
    '60': 'Трикотажные полотна',
    '61': 'Трикотажная одежда',
    '62': 'Одежда',
    '63': 'Прочий текстиль',
    '64': 'Обувь',
    '65': 'Головные уборы и их части',
    '66': 'Зонты, трости и их части',
    '67': 'Обработанные перья и пух, искусственные цветы и изделия из волос',
    '68': 'Изделия из камня и минеральных материалов',
    '69': 'Керамика',
    '70': 'Стекло',
    '71': 'Драгоценные металлы и камни',
    '72': 'Чёрные металлы',
    '73': 'Изделия из чёрных металлов',
    '74': 'Медь',
    '75': 'Никель',
    '76': 'Алюминий',
    '78': 'Свинец',
    '79': 'Цинк',
    '80': 'Олово',
    '81': 'Прочие недрагоценные металлы и металлокерамика',
    '82': 'Инструменты',
    '83': 'Прочие изделия из металлов',
    '84': 'Механическое оборудование',
    '85': 'Электрооборудование',
    '86': 'Железнодорожная техника',
    '87': 'Автомобили и транспорт',
    '88': 'Летательные аппараты',
    '89': 'Суда',
    '90': 'Приборы и оптика',
    '91': 'Часы и их части',
    '92': 'Музыкальные инструменты, их части и принадлежности',
    '93': 'Оружие, боеприпасы и их части',
    '94': 'Мебель и освещение',
    '95': 'Игрушки и спорттовары',
    '96': 'Разные готовые изделия',
    '97': 'Произведения искусства, предметы коллекционирования и антиквариат',
    '99': 'Прочие товары',
}

EXCLUDED_RU = {
    '1005': 'кукурузы',
    '1006': 'риса',
    '1201': 'соевых бобов',
    '1507': 'соевого масла',
    '1511': 'пальмового масла',
    '1701': 'сахара',
    '2304': 'соевого жмыха и шрота',
    '2523': 'цемента',
    '2601': 'железных руд и концентратов',
    '2610': 'хромовых руд',
    '2614': 'титановых руд',
    '2615': 'циркониевых и других руд',
    '2701': 'каменного угля',
    '2702': 'бурого угля',
    '2703': 'торфа',
    '2704': 'кокса и полукокса',
    '2705': 'каменноугольного, водяного и генераторного газа',
    '2706': 'угольных и других минеральных смол',
    '2707': 'масел и других продуктов перегонки каменноугольной смолы',
    '2708': 'пека и пекового кокса',
    '2709': 'сырой нефти',
    '2710': 'нефтепродуктов',
    '2711': 'газа',
    '2712': 'вазелина, парафина и минеральных восков',
    '2713': 'нефтяного кокса и битума',
    '2714': 'природных битума и асфальта',
    '2715': 'битумных смесей',
    '2716': 'электроэнергии',
    '2902': 'циклических углеводородов',
    '2905': 'ациклических спиртов',
    '3002': 'вакцин, сывороток и препаратов крови',
    '3004': 'лекарств в дозах или розничной упаковке',
    '3901': 'полимеров этилена',
    '3902': 'полимеров пропилена',
    '7102': 'алмазов',
    '7108': 'золота',
    '7110': 'платины и металлов платиновой группы',
    '7113': 'ювелирных изделий',
    '7202': 'ферросплавов',
    '7207': 'полуфабрикатов из железа и нелегированной стали',
    '7208': 'горячекатаного проката',
    '8411': 'турбореактивных и газотурбинных двигателей',
    '8471': 'вычислительных машин',
    '8473': 'частей вычислительной и офисной техники',
    '8504': 'трансформаторов и преобразователей',
    '8517': 'аппаратуры связи',
    '8524': 'модулей плоских дисплеев',
    '8528': 'мониторов и телевизоров',
    '8541': 'полупроводниковых приборов',
    '8542': 'интегральных схем',
    '8544': 'изолированных проводов и кабелей',
    '8701': 'тракторов и тягачей',
    '8703': 'легковых автомобилей',
    '8704': 'грузовых автомобилей',
    '8708': 'автомобильных запчастей',
    '8800': 'авиационной продукции',
    '8802': 'самолётов и вертолётов',
    '8807': 'частей летательных аппаратов',
    '9018': 'медицинских приборов',
    '9999': 'товаров по коду 9999',
}


def join_product_names(names):
    return ', '.join(names[:-1]) + ' и ' + names[-1] if len(names) > 1 else names[0]


def make_components(country, flow):
    """Выделить крупные товары HS4 и вычесть их стоимость из соответствующих глав HS2."""
    info = country['flows'][flow]
    top5 = country['top5']
    total = info['total']
    tolerance = max(1, total * 1e-9)
    p2 = {(r['cmdCode'], int(r['partnerCode'])): float(r['primaryValue']) for r in info['partner_hs2']}
    p4 = {(r['cmdCode'], int(r['partnerCode'])): float(r['primaryValue']) for r in info['partner_hs4']}
    cut = defaultdict(float)
    cut_partners = defaultdict(float)
    exclusions = defaultdict(list)
    components = []
    for row in info['hs4_selected']:
        code = row['cmdCode']
        value = float(row['primaryValue'])
        assert value > total * .05
        cut[code[:2]] += value
        label = HS4_RU.get(code) or row.get('cmdDesc') or f'Товары HS {code}'
        exclusions[code[:2]].append((code, EXCLUDED_RU.get(code, f'товаров категории «{label}»')))
        partners = [p4.get((code, p), 0.0) for p in top5]
        for p, v in zip(top5, partners):
            cut_partners[(code[:2], p)] += v
        components.append({'code': code, 'level': 'HS4', 'label': label,
                           'description': row.get('cmdDesc') or label, 'value': value, 'partners': partners})
    for row in info['hs2']:
        code = row['cmdCode']
        value = float(row['primaryValue']) - cut[code]
        partners = [p2.get((code, p), 0.0) - cut_partners[(code, p)] for p in top5]
        if value < -tolerance or min(partners, default=0) < -tolerance:
            raise RuntimeError(f'Negative HS2 residual: {country["country"]} {flow} {code}')
        value = max(0.0, value)
        partners = [max(0.0, v) for v in partners]
        if value <= .000001:
            continue
        label = SHORT2.get(code) or row.get('cmdDesc') or f'Товарная группа HS {code}'
        if cut[code]:
            names = [name for _, name in sorted(exclusions[code])]
            label += ' без ' + join_product_names(names)
        components.append({'code': code, 'level': 'HS2 без выделенных HS4' if cut[code] else 'HS2',
                           'label': label, 'description': row.get('cmdDesc') or label, 'value': value, 'partners': partners})
    if info['hs2_gap'] > 1:
        components.append({'code': 'GAP', 'level': 'Остаток TOTAL', 'label': 'Прочее',
                           'description': 'Разность TOTAL и суммы опубликованных глав HS2',
                           'value': info['hs2_gap'], 'partners': [0.0] * 5})
    for component in components:
        if sum(component['partners']) > component['value'] + tolerance:
            raise RuntimeError(f'Partner shares exceed total: {country["country"]} {flow} {component["code"]}')
    assert math.isclose(sum(c['value'] for c in components), total, rel_tol=1e-9, abs_tol=1)
    components.sort(key=lambda c: -c['value'])
    return components


def make_flat(country, components, partner_names=None):
    """Собрать строку Excel из девяти крупнейших позиций и остатка для одного потока."""
    top5 = country['top5']
    partner_names = partner_names or {}
    row = {'country': country['country'], 'страна': country['страна']}
    for index, partner in enumerate(top5, 1):
        original = country['partners'][str(partner)]['name']
        row[f'p{index}'] = RU.get(original) or partner_names.get(int(partner), original)
    top9 = [c for c in components if c['code'] not in ('99', 'GAP')][:9]
    top_ids = {id(c) for c in top9}
    remainder = [c for c in components if id(c) not in top_ids]
    tail = {'label': 'Прочее', 'value': sum(c['value'] for c in remainder),
            'partners': [sum(c['partners'][p] for c in remainder) for p in range(5)]}
    slots = top9 + [{'label': '', 'value': 0.0, 'partners': [0.0] * 5}] * (9 - len(top9)) + [tail]
    for index, component in enumerate(slots, 1):
        row[f'c{index}'] = component['label']
    for index, component in enumerate(slots, 1):
        value = component['value']
        shares = [v / value * 100 if value else 0.0 for v in component['partners']]
        if sum(shares) > 100 and sum(shares) < 100.000001:
            shares = [v / sum(shares) * 100 for v in shares]
        for p, share in enumerate(shares, 1):
            row[f'c{index}_p{p}'] = share
        row[f'c{index}_other'] = max(0.0, 100 - sum(shares)) if value else 0.0
        # Стоимость в таблице указывается в миллионах долларов США.
        row[f'c{index}_total'] = value / 1e6
        if value:
            assert math.isclose(sum(shares) + row[f'c{index}_other'], 100, abs_tol=1e-7)
    row['date'] = country['year']
    assert len(row) == 88
    return row, top_ids


def flat_columns():
    """Порядок 88 столбцов одинаков для листов import и export."""
    columns = ['country', 'страна'] + [f'p{i}' for i in range(1, 6)] + [f'c{i}' for i in range(1, 11)]
    columns += [key for i in range(1, 11) for key in [*[f'c{i}_p{j}' for j in range(1, 6)], f'c{i}_other', f'c{i}_total']]
    columns += ['date']
    return columns


def prepare_tables(root, countries, progress):
    """Построить по строке на страну в каждом потоке и сверить суммы с итогом Comtrade."""
    if not countries or len({row["iso"] for row in countries}) != len(countries):
        raise ValueError("Для таблицы выбери хотя бы одну страну, каждую один раз.")
    columns = flat_columns()
    partner_names = {code: name_ru for code, _, name_ru, _ in available_countries()}
    result = {"flat_columns": columns, "import": [], "export": []}
    for index, country in enumerate(countries):
        for flow, sheet, name in (("M", "import", "импорт"), ("X", "export", "экспорт")):
            progress(f'{country["страна"]} · {name} · расчёт товарных групп', index)
            groups = make_components(country, flow)
            row, _ = make_flat(country, groups, partner_names)
            total_usd = sum(row[f"c{slot}_total"] for slot in range(1, 11)) * 1e6
            if not isclose(total_usd, country["flows"][flow]["total"], rel_tol=1e-9, abs_tol=1):
                raise ValueError(f'{country["страна"]} · {name} · сумма товаров расходится с итогом Comtrade.')
            result[sheet].append([row[column] for column in columns])
        progress(f'{country["страна"]} · импорт и экспорт проверены', index + 1)
    return [result]


def _write_trade_sheet(book, name, columns, rows):
    sheet = book.create_sheet(name)
    sheet.freeze_panes = "A2"
    sheet.sheet_view.showGridLines = False
    sheet.append(columns)

    header_font = Font(name="Arial", size=10, bold=True, color="FFFFFFFF")
    header_fill = PatternFill("solid", fgColor="FF17324D")
    text_font = Font(name="Arial", size=10, color="FF1F2937")
    wrapped = Alignment(vertical="center", wrap_text=True)
    centered = Alignment(vertical="center")

    sheet.row_dimensions[1].height = 34
    for index, cell in enumerate(sheet[1], start=1):
        cell.font, cell.fill, cell.alignment = header_font, header_fill, wrapped
        width = 24 if index <= 7 else 31 if index <= 17 else 17
        sheet.column_dimensions[get_column_letter(index)].width = width

    for row_number, values in enumerate(rows, start=2):
        longest_label = max(len(str(value)) for value in values[7:17])
        height = min(409, ceil(longest_label / 25) * 15 + 6) if longest_label > 64 else 44
        sheet.row_dimensions[row_number].height = height
        for col_number, (column, value) in enumerate(zip(columns, values), start=1):
            cell = sheet.cell(row_number, col_number, value)
            cell.font = text_font
            cell.alignment = wrapped if col_number <= 17 else centered
            if isinstance(value, float):
                if not isfinite(value):
                    raise ValueError(f"{name} · {cell.coordinate} содержит бесконечность или NaN.")
                # Числовая ячейка с полным десятичным представлением исходного float.
                # Иначе openpyxl округляет часть значений при записи XML.
                cell.value = repr(value)
                cell.data_type = "n"
            elif isinstance(value, str):
                cell.data_type = "s"
            if column == "date":
                cell.number_format = "0"
            elif column.endswith("_total"):
                cell.number_format = "#,##0.000"
            elif col_number > 17:
                cell.number_format = "0.00"

    table = Table(displayName="TradeImport" if name == "import" else "TradeExport",
                  ref=sheet.dimensions, totalsRowCount=0, totalsRowShown=False)
    table.tableColumns = [TableColumn(id=index, name=column) for index, column in enumerate(columns, start=1)]
    table.tableStyleInfo = TableStyleInfo(name="TableStyleLight9", showRowStripes=True,
                                         showColumnStripes=False, showFirstColumn=False, showLastColumn=False)
    sheet.add_table(table)


def write_excel(root, tables, *, eu27=False):
    """Сохранить проверенную книгу import/export в outputs и вернуть путь."""
    columns = flat_columns()
    rows = {"import": [], "export": []}
    for table in tables:
        if table["flat_columns"] != columns:
            raise ValueError("Схема столбцов таблицы изменилась.")
        for name in rows:
            rows[name].extend(table[name])
    for name, values in rows.items():
        if not values or any(len(row) != len(columns) or not row[0] or type(row[-1]) is not int for row in values):
            raise ValueError(f"Некорректные строки на листе {name}.")
        if len({row[0] for row in values}) != len(values):
            raise ValueError(f"На листе {name} повторяется страна.")
    if [(r[0], r[-1]) for r in rows["import"]] != [(r[0], r[-1]) for r in rows["export"]]:
        raise ValueError("Страны, их порядок или годы на листах import и export различаются.")

    count = len(rows["import"])
    endings = {1: "страна", 2: "страны", 3: "страны", 4: "страны"}
    noun = "стран" if 11 <= count % 100 <= 14 else endings.get(count % 10, "стран")
    suffix = "_ЕС27" if eu27 else ""
    folder = Path(root) / "outputs"
    folder.mkdir(parents=True, exist_ok=True)
    book = Workbook()
    book.remove(book.active)
    try:
        for name, values in rows.items():
            _write_trade_sheet(book, name, columns, values)
        # Имя готовой выгрузки появляется только после успешного сохранения обоих листов.
        with TemporaryDirectory(prefix=".сборка-", dir=folder) as tmp:
            ready = Path(tmp) / "торговля.xlsx"
            book.save(ready)
            stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
            output = folder / f"Торговля_{count}_{noun}{suffix}_{stamp}.xlsx"
            ready.replace(output)
    finally:
        book.close()
    return output


def run_export(root, selected, year, exact_year, force_download, aggregate_eu, phase, note):
    countries = partner_countries = tables = output = None
    with phase("Проверяю публикации UN Comtrade", len(selected)) as progress:
        countries = download_selected(root, selected, year, exact_year, force_download, progress)

    for actual_year in sorted({c["year"] for c in countries}, reverse=True):
        names = ", ".join(c["страна"] for c in countries if c["year"] == actual_year)
        note(f"{actual_year} г. — {names}")

    partner_countries = tables = output = None
    if countries is None:
        raise RuntimeError("Сначала выполни блок 4 с загрузкой стран.")
    if aggregate_eu:
        for country in countries:
            rank, share = eu_turnover_summary(country)
            percent = f"{share:.2f}%".replace(".", ",")
            place = f"место {rank}" if rank is not None else "оборот с названными странами ЕС не указан"
            note(f'{country["страна"]} · ЕС-27 · {place} · {percent} товарооборота')
        with phase("Объединяю партнёров из ЕС", len(countries)) as progress:
            partner_countries = enrich_eu(root, countries, force_download, progress)
    else:
        partner_countries = countries
        note("Партнёры учтены по отдельным странам.")

    tables = output = None
    if partner_countries is None:
        raise RuntimeError("Сначала выполни блок 5 с торговыми партнёрами.")
    with phase("Готовлю таблицы", len(partner_countries)) as progress:
        tables = prepare_tables(root, partner_countries, progress)

    if tables is None:
        raise RuntimeError("Сначала выполни блок 6 с расчётом таблиц.")
    note("Записываю листы import и export…")
    output = write_excel(root, tables, eu27=aggregate_eu)
    note(f"Готово. Стран на каждом листе: {len(partner_countries)}.")

    return output


def main(argv=None):
    parser = argparse.ArgumentParser(description="Годовая торговля UN Comtrade. Excel с листами import и export.")
    parser.add_argument("--countries", nargs="+", metavar="ISO3", default=COUNTRIES, help="Коды стран через пробел.")
    parser.add_argument("--year", type=int, default=YEAR, help="Год или верхняя граница года.")
    parser.add_argument("--exact-year", action=argparse.BooleanOptionalAction, default=EXACT_YEAR,
                        help="Требовать импорт и экспорт строго за указанный год.")
    parser.add_argument("--force", action=argparse.BooleanOptionalAction, default=FORCE_DOWNLOAD,
                        help="Скачать данные заново.")
    parser.add_argument("--eu", action=argparse.BooleanOptionalAction, default=AGGREGATE_EU,
                        help="Объединять ЕС-27 в одного контрагента.")
    options = parser.parse_args(argv)
    selected = validate_settings(options.countries, options.year, options.exact_year, options.force, options.eu)
    root = Path(__file__).resolve().parent

    def note(message):
        print(message, file=sys.stderr, flush=True)

    @contextmanager
    def phase(label, total):
        note(label)
        def progress(message, done):
            note(f"[{done}/{total}] {message}")
        yield progress

    output = run_export(root, selected, options.year, options.exact_year, options.force, options.eu, phase, note)
    print(output, flush=True)


if __name__ == "__main__":
    main()
