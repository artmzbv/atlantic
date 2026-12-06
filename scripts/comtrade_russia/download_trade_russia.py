# -*- coding: utf-8 -*-
# Создан из ноутбука торговли с Россией (UN Comtrade). Для изменений откройте .ipynb.


# Здесь меняй страны и год.
COUNTRIES = ["DEU", "ITA", "GBR", "FRA", "CAN", "AUS", "ARG"]
YEAR = 2025
EXACT_YEAR = False      # True – нужен ровно YEAR для каждой страны
FORCE_DOWNLOAD = False  # True – скачать заново даже при наличии сохранённой копии
AGGREGATE_EU = False     # True – считать страны ЕС одним торговым партнёром
OFFLINE = False          # True – собрать Excel из кэша без подключения к UN Comtrade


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
    "PNG": (598, "Papua New Guinea", "Папуа – Новая Гвинея"),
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

def validate_settings(country_codes, year, exact_year, force_download, aggregate_eu, offline=False):
    if type(year) is not int or not MIN_YEAR <= year <= date.today().year:
        raise ValueError(f"Укажи целый год от {MIN_YEAR} до {date.today().year}.")
    if any(type(flag) is not bool for flag in (exact_year, force_download, aggregate_eu, offline)):
        raise ValueError("Для EXACT_YEAR, FORCE_DOWNLOAD, AGGREGATE_EU и OFFLINE укажи True или False.")
    if force_download and offline:
        raise ValueError("Выбери один режим: FORCE_DOWNLOAD для новой загрузки или OFFLINE для чтения из кэша.")
    selected = resolve_countries(country_codes)
    if any(row[0] == 643 for row in selected):
        raise ValueError("Выбери зарубежных партнёров России: Россия не может быть своим контрагентом.")
    return selected


from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.comments import Comment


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


# Источник всех потоков – ежегодная статистика товаров UN Comtrade, партнёр 643.
RUSSIA_CODE = 643
RU_CACHE_VERSION = "comtrade-russia-v1"


def _ru_digest(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


class _RussiaRun:
    """Отдельные кэши по редакции публикации и свежий перечень публикаций для каждого запуска."""

    def __init__(self, root, scratch, force, status):
        self.cache = Path(root) / ".comtrade-cache"
        self.work = Path(scratch)
        self.client = ComtradeClient(self.work / "metadata", status)
        self.known = {}
        self.references = {}
        self.force = force

    def metadata(self, reporters, years, refresh=False):
        reporters, years = list(dict.fromkeys(reporters)), list(dict.fromkeys(years))
        if not refresh:
            years = [y for y in years if any((c, y) not in self.known for c in reporters)]
        if not reporters or not years:
            return
        if refresh:
            # Новый каталог не подставит кэш предварительной проверки.
            with TemporaryDirectory(dir=self.work) as directory:
                self.client.cache = Path(directory)
                rows = _metadata(self.client, reporters, years)
        else:
            self.client.cache = self.work / "metadata"
            rows = _metadata(self.client, reporters, years)
        for code in reporters:
            for y in years:
                self.known[code, y] = [r for r in rows if int(r["reporterCode"]) == code and int(r["period"]) == y]

    def release(self, reporter, year):
        return [list(row) for row in _release(self.known[reporter, year], reporter)]

    def bind(self, reporter, year, dependencies):
        self.metadata([reporter], [year])
        release = self.release(reporter, year)
        dependencies[reporter, year] = release
        base = self.work if self.force or not release else self.cache
        self.client.cache = base / "requests" / str(reporter) / _signature(RU_CACHE_VERSION, [year, release])
        return self.client

    def check_dependencies(self, dependencies, *, refresh):
        grouped = defaultdict(list)
        for code, year in dependencies:
            grouped[code].append(year)
        for code, years in grouped.items():
            self.metadata([code], years, refresh=refresh)
        return all(self.release(code, year) == value for (code, year), value in dependencies.items())

    def check_after_download(self, dependencies):
        if not self.check_dependencies(dependencies, refresh=True):
            # Частичные ответы старой редакции нельзя смешивать с новой.
            raise RuntimeError("Во время загрузки изменилась публикация UN Comtrade. Повтори запуск.")


def _ru_find_top(rows):
    positive = [r for r in rows if r["cmdCode"][:2] not in ("98", "99") and float(r["primaryValue"]) > 0]
    return min(positive, key=lambda r: (-float(r["primaryValue"]), r["cmdCode"]), default=None)


def _ru_missing(flow, checked, note):
    return dict(country_flow=flow, record=None, year=None, api_reporter=None, api_partner=None,
                api_flow=None, source=None, checked_years=checked, note=note, warnings=[],
                total=None, hs2=[], hs4_candidates=[], hs4_selected=[], hs2_gap=None)


def _ru_pick_source(run, country, year, flow, totals, exact, dependencies):
    code, _, name, _ = country
    checked = []
    direct_years = [year] if exact else _periods(year, 4)
    if not exact and year >= 2021 and 2021 not in direct_years:
        direct_years.append(2021)
    for y in direct_years:
        client = run.bind(code, y, dependencies)
        checked.append(y)
        reported = [r for r in totals if int(r["partnerCode"]) == RUSSIA_CODE] if y == year else []
        if not reported and run.known[code, y]:
            # Отдельная проверка партнёра нужна, когда в полной таблице строки России нет.
            reported = _rows(client, code, y, (flow,), ("TOTAL",), (RUSSIA_CODE,))
        if reported:
            return dict(record=reported[0], year=y, api_reporter=code, api_partner=RUSSIA_CODE,
                        api_flow=flow, country_flow=flow, source=name, checked_years=checked,
                        note="" if y == year else f"В {year} году строка TOTAL не опубликована; структура взята за {y} год.",
                        warnings=[])
    if not exact:
        # Для структуры пробуем последние опубликованные обратные потоки России.
        # В исходном ряду Брунея это импорт России за 2021 год.
        mirror_years = list(range(year, min(year, 2021) - 1, -1))
        run.metadata([RUSSIA_CODE], mirror_years)
        for mirror_year in mirror_years:
            client = run.bind(RUSSIA_CODE, mirror_year, dependencies)
            if not run.known[RUSSIA_CODE, mirror_year]:
                continue
            inverse = "X" if flow == "M" else "M"
            reported = _rows(client, RUSSIA_CODE, mirror_year, (inverse,), ("TOTAL",), (code,))
            if reported:
                return dict(record=reported[0], year=mirror_year, api_reporter=RUSSIA_CODE, api_partner=code,
                            api_flow=inverse, country_flow=flow, source="Россия", checked_years=checked, warnings=[],
                            note=f"За проверенные годы у страны нет строки TOTAL. Взяты зеркальные данные России за {mirror_year} год.")
    note = ("Прямая строка TOTAL за выбранный год не опубликована." if exact else
            "Строка TOTAL не найдена за проверенные годы и в зеркальном отчёте России.")
    return _ru_missing(flow, checked, note)


def _ru_four_digit_codes(client, classification, references):
    if classification not in references:
        if not re.fullmatch(r"H\d+", classification):
            raise ValueError(f"Неизвестная редакция товарного классификатора: {classification}")
        source = client.get(f"/files/v1/app/reference/{classification}.json")["payload"]
        if source.get("classCode", classification) != classification or not source.get("results"):
            raise ValueError(f"Не удалось получить справочник {classification}.")
        references[classification] = sorted({str(row["id"]) for row in source["results"]
                                            if str(row.get("aggrlevel")) == "4" and
                                            re.fullmatch(r"\d{4}", str(row["id"]))})
        if not references[classification]:
            raise ValueError(f"В справочнике {classification} нет кодов HS4.")
    return references[classification]


def _ru_structure(run, info, dependencies, need_top):
    if info["record"] is None:
        return
    code, y, flow, partner = (info["api_reporter"], info["year"], info["api_flow"], info["api_partner"])
    client = run.bind(code, y, dependencies)
    classification = info["record"]["classificationCode"]
    total = float(info["record"]["primaryValue"])
    hs2 = _flow_rows(_rows(client, code, y, (flow,), ("AG2",), (partner,)), flow, classification)
    gap = total - sum(float(r["primaryValue"]) for r in hs2)
    tolerance = max(1, total * 1e-8)
    if gap < -tolerance:
        raise ValueError(f"Сумма глав HS2 превышает TOTAL: {code}, {y}, {flow}, партнёр {partner}.")
    if gap > tolerance:
        info["warnings"].append("Часть суммы TOTAL не раскрыта по главам HS2 и включена в «Прочее».")
    hs4 = []
    positive = {r["cmdCode"]:float(r["primaryValue"]) for r in hs2 if float(r["primaryValue"]) > 0}
    if positive:
        codes = _ru_four_digit_codes(client, classification, run.references)
        large = {k for k,v in positive.items() if v > total * .05}

        def chapters(selected):
            lookup = [item for item in codes if item[:2] in selected]
            return _flow_rows(_commodity_rows(client, code, y, (flow,), lookup, (partner,)), flow, classification)

        hs4 = chapters(large)
        if need_top:
            # Пропуск глав меньше 5% безопасен для структуры, но там может быть крупнейший
            # именованный товар. Проверяем все главы, чей итог ещё позволяет его обогнать.
            winner = _ru_find_top(hs4)
            bound = float(winner["primaryValue"]) if winner else 0
            challenge = {k for k,v in positive.items() if k not in large and k not in ("98","99") and v >= bound}
            if challenge:
                hs4.extend(chapters(challenge))
    selected, conflicts = _choose_breakouts(total, hs2, hs4, [], [], [])
    if conflicts:
        info["warnings"].append("Опубликованная детализация HS4 расходится с главой HS2; "
                                "глава сохранена целиком. Коды: " + ", ".join(conflicts) + ".")
    info.update(total=total, hs2=hs2, hs4_candidates=hs4, hs4_selected=selected, hs2_gap=gap)


def _ru_cache_hit(run, folder, file_names, country, year):
    for filename in file_names:
        cached = _read(folder / filename)
        if not isinstance(cached, dict):
            continue
        data = cached.get("snapshot")
        if not isinstance(data, dict) or cached.get("digest") != _ru_digest(data):
            continue
        if ((data.get("code"), data.get("country"), data.get("страна"), data.get("iso")) != tuple(country)
                or data.get("year") != year):
            continue
        dependency_rows = cached.get("dependencies")
        if not isinstance(dependency_rows, list):
            continue
        try:
            dependencies = {(int(r["reporter"]), int(r["year"])): r["release"] for r in dependency_rows}
            required = {(country[0], year)}
            for flow in data["flows"].values():
                required.update((country[0], y) for y in flow["checked_years"])
                if flow["api_reporter"] == RUSSIA_CODE or (flow["record"] is None and filename == "latest.json"):
                    end = flow["year"] or min(year, 2021)
                    required.update((RUSSIA_CODE, y) for y in range(year, end - 1, -1))
            if not required.issubset(dependencies):
                continue
            if run.check_dependencies(dependencies, refresh=False):
                return data
        except (KeyError, TypeError):
            continue
    return None


def _ru_year(run, country, year, exact):
    code, english, name, iso = country
    dependencies = {}
    client = run.bind(code, year, dependencies)
    release = dependencies[code, year]
    folder = run.cache / iso / _signature(RU_CACHE_VERSION, release)
    mode = "exact.json" if exact else "latest.json"
    if release and not run.force:
        cached = _ru_cache_hit(run, folder, ("direct.json", mode), country, year)
        if cached is not None:
            return cached, True
        if _read(folder / "no-world.json") == {"year":year}:
            return None, True
    client = run.bind(code, year, dependencies)
    client.status(f"Проверяю мировые и двусторонние итоги за {year}")
    rows = _rows(client, code, year, FLOWS, ("TOTAL",), None)
    totals = {f:[r for r in rows if r["flowCode"] == f] for f in FLOWS}
    world = {f:next((r for r in block if int(r["partnerCode"]) == 0), None) for f,block in totals.items()}
    if any(row is None or float(row["primaryValue"]) <= 0 for row in world.values()):
        run.check_after_download(dependencies)
        if release and not run.force:
            _write(folder / "no-world.json", {"year":year})
        return None, False
    for f in FLOWS:
        totals[f] = _flow_rows(totals[f], f, world[f]["classificationCode"])
    snapshot = dict(code=code, country=english, страна=name, iso=iso, year=year, latest_country_year=year,
                    flows={}, totals_by_partner=totals, product_code=None, product_suppliers=[])
    direct_m = next((r for r in totals["M"] if int(r["partnerCode"]) == RUSSIA_CODE), None)
    for f in ("M", "X"):
        client.status("Импорт из России" if f == "M" else "Экспорт в Россию")
        info = _ru_pick_source(run, country, year, f, totals[f], exact, dependencies)
        need_top = f == "M" and direct_m is not None and float(direct_m["primaryValue"]) > 0
        _ru_structure(run, info, dependencies, need_top)
        snapshot["flows"][f] = info
        if need_top:
            winner = _ru_find_top(info["hs4_candidates"])
            if winner:
                client = run.bind(code, year, dependencies)
                hs4 = winner["cmdCode"]
                client.status(f"Проверяю поставщиков главного товара HS4 {hs4}")
                sellers = _flow_rows(_rows(client, code, year, ("M",), (hs4,), None),
                                     "M", winner["classificationCode"])
                ru_value = next((float(r["primaryValue"]) for r in sellers if int(r["partnerCode"]) == RUSSIA_CODE), None)
                if ru_value is None or not math.isclose(ru_value, float(winner["primaryValue"]), abs_tol=1, rel_tol=1e-9):
                    raise ValueError(f"{name}, {year}: данные о России в импорте HS4 {hs4} расходятся с двусторонним отчётом.")
                snapshot.update(product_code=hs4, product_suppliers=sellers)
    run.check_after_download(dependencies)
    if release and all(value or not run.known[key] for key,value in dependencies.items()):
        direct = all(v["year"] == year and v["api_reporter"] == code for v in snapshot["flows"].values())
        destination = folder / ("direct.json" if direct else mode)
        dependency_rows = [dict(reporter=r, year=y, release=value) for (r,y),value in sorted(dependencies.items())]
        _write(destination, dict(snapshot=snapshot, dependencies=dependency_rows, digest=_ru_digest(snapshot)))
    return snapshot, False


def download_ru_selected(root, countries, year, exact_year, force, progress):
    """Подготовить по одному наблюдению на страну. Структура и годовые места хранятся раздельно."""
    if type(year) is not int or not MIN_YEAR <= year <= date.today().year:
        raise ValueError(f"Укажи целый год от {MIN_YEAR} до {date.today().year}.")
    countries = list(countries)
    if not countries or len({c[0] for c in countries}) != len(countries):
        raise ValueError("Список стран должен быть непустым; повторяющиеся страны недопустимы.")
    if any(c[0] == RUSSIA_CODE for c in countries):
        raise ValueError("Россия уже выбрана как партнёр; укажи другие страны-респонденты.")
    result, hits = [], 0
    first_years = _periods(year, 1 if exact_year else 4)
    label = "Публикации UN Comtrade"
    with _cache_lock(Path(root) / ".comtrade-cache"), TemporaryDirectory(prefix="russia-comtrade-") as tmp:
        run = _RussiaRun(root, tmp, force, lambda msg: progress(f"{label} · {msg}", len(result)))
        for start in range(0, len(countries), 12):
            group = countries[start:start+12]
            progress(f"Проверяю список публикаций · стран в запросе {len(group)}", 0)
            run.metadata([c[0] for c in group], first_years)
        for country in countries:
            code, _, label, _ = country
            years = first_years
            snapshot = None
            while True:
                run.metadata([code], years)
                for y in years:
                    if run.known[code, y]:
                        snapshot, from_cache = _ru_year(run, country, y, exact_year)
                        if snapshot is not None:
                            hits += int(from_cache)
                            break
                if snapshot is not None or exact_year or years[-1] <= MIN_YEAR:
                    break
                years = _periods(years[-1]-1, 4)
            if snapshot is None:
                raise ValueError(f"{label}: нет отчёта с мировым импортом и экспортом за выбранный период.")
            result.append(snapshot)
            origin = "из кэша" if from_cache else "данные получены"
            progress(f"{label} · {snapshot['year']} · {origin}", len(result))
    progress(f"Готово · из кэша {hits}, загружено {len(result)-hits}", len(result))
    return result


def _ru_offline_release_date(release, year):
    """Проверить поля годового отпечатка и вернуть дату наиболее поздней публикации."""
    if not isinstance(release, list) or not release or release != sorted(release):
        raise ValueError("Нет полного годового отпечатка UN Comtrade.")
    stamps = []
    for row_year, dataset, hs, stamp, checksum in release:
        if (row_year != year or not isinstance(dataset, str) or not dataset.isdigit()
                or not re.fullmatch(r"H\d+", hs) or not isinstance(checksum, str) or not checksum.strip()):
            raise ValueError("Некорректный год, набор, классификация или контрольная сумма.")
        t = datetime.fromisoformat(stamp)
        stamps.append(t if t.tzinfo is not None else t.replace(tzinfo=timezone.utc))
    return max(stamps)


def _ru_offline_candidate(path, country, upper, exact):
    """Проверить контрольную сумму и принадлежность отчёта нужной редакции и стране."""
    envelope = _read(path)
    if not isinstance(envelope, dict):
        return None
    snap = envelope["snapshot"]
    code, _, _, iso = country
    year = snap["year"]
    if ((snap["code"], snap["country"], snap["страна"], snap["iso"]) != tuple(country)
            or type(year) is not int or not MIN_YEAR <= year <= upper or (exact and year != upper)
            or snap["latest_country_year"] != year or envelope["digest"] != _ru_digest(snap)):
        return None
    dependencies = {}
    dates = {}
    for item in envelope["dependencies"]:
        reporter, y, release = item["reporter"], item["year"], item["release"]
        if (reporter not in (code, RUSSIA_CODE) or type(y) is not int or not MIN_YEAR <= y <= year
                or not isinstance(release, list) or (reporter, y) in dependencies):
            return None
        dependencies[reporter, y] = release
        if release:
            dates[reporter, y] = _ru_offline_release_date(release, y)
    primary = dependencies[code, year]
    if not primary or path.parent.name != _signature(RU_CACHE_VERSION, primary):
        return None
    for side in ("M", "X"):
        info = snap["flows"][side]
        if (info["country_flow"] != side or not info["checked_years"] or info["checked_years"][0] != year
                or any((code,y) not in dependencies for y in info["checked_years"])):
            return None
        reported = info["record"]
        if reported is None:
            if path.name == "direct.json":
                return None
            continue
        reporter, y = info["api_reporter"], info["year"]
        if not dependencies.get((reporter, y)):
            return None
        direct = reporter == code
        if (path.name in ("direct.json", "exact.json") and (not direct or y != year)):
            return None
        api_flow = side if direct else ("M" if side == "X" else "X")
        partner = RUSSIA_CODE if direct else code
        if ((info["api_flow"], info["api_partner"]) != (api_flow, partner)
                or (int(reported["reporterCode"]), int(reported["period"]), reported["flowCode"],
                    int(reported["partnerCode"]), reported["cmdCode"]) != (reporter, y, api_flow, partner, "TOTAL")
                or reported["classificationCode"] not in {v[2] for v in dependencies[reporter, y]}):
            return None
    priority = (year, dates[code, year], max(dates.values()), path.name == "direct.json")
    return priority, dict(snap, offline_cache=True)


def download_ru_cached(root, countries, year, exact_year, progress):
    """Открыть сохранённые отчёты без сети. Актуальность на сервере в этом режиме не проверяется."""
    if type(year) is not int or not MIN_YEAR <= year <= date.today().year:
        raise ValueError(f"Укажи целый год от {MIN_YEAR} до {date.today().year}.")
    countries = list(countries)
    if (not countries or len({c[0] for c in countries}) != len(countries)
            or any(c[0] == RUSSIA_CODE or not re.fullmatch(r"[A-Z]{3}", c[3]) for c in countries)):
        raise ValueError("Нужны уникальные страны с кодами ISO3. Россия уже выбрана как партнёр.")
    cache = Path(root) / ".comtrade-cache"
    modes = ("direct.json", "exact.json" if exact_year else "latest.json")
    result = []
    for country in countries:
        directory = cache / country[3]
        best = None
        for mode in modes:
            for path in sorted(directory.glob("*/" + mode)):
                try:
                    candidate = _ru_offline_candidate(path, country, year, exact_year)
                except (KeyError, ValueError, TypeError, OSError, IndexError):
                    continue
                if candidate is not None and (best is None or candidate[0] > best[0]):
                    best = candidate
        if best is None:
            span = f"за {year} год" if exact_year else f"по {year} год включительно"
            raise FileNotFoundError(f"{country[2]} ({country[3]}): нет проверенного локального отчёта {span}. "
                                    "Для первой загрузки этой выборки запусти обычный режим с сетью.")
        result.append(best[1])
        progress(f"{country[2]} · {best[1]['year']} · проверен локальный кэш", len(result))
    return result


from collections import defaultdict
import math
from urllib.parse import urlencode


# Русские подписи берутся из прежних выгрузок для торговых диаграмм.
# Для HS4 сохраняем также родительный падеж для подписи остатка главы HS2.
BILATERAL_CHAPTER_NAMES = {
    '01': 'Живые животные',
    '02': 'Мясо',
    '03': 'Рыба и морепродукты',
    '04': 'Молочная продукция и яйца',
    '05': 'Прочие продукты животного происхождения',
    '06': 'Живые растения и цветы',
    '07': 'Овощи и корнеплоды',
    '08': 'Фрукты и орехи',
    '09': 'Кофе, чай и пряности',
    '10': 'Злаки',
    '11': 'Мукомольная продукция',
    '12': 'Масличные семена',
    '13': 'Камеди, смолы и растительные экстракты',
    '14': 'Растительные материалы для плетения и прочие растительные продукты',
    '15': 'Жиры и масла',
    '16': 'Продукция из мяса и рыбы',
    '17': 'Сахар и кондитерские изделия',
    '18': 'Какао и продукты из него',
    '19': 'Готовые продукты из зерна и муки',
    '20': 'Продукты переработки овощей и фруктов',
    '21': 'Прочие пищевые продукты',
    '22': 'Напитки',
    '23': 'Корма и пищевые отходы',
    '24': 'Табак',
    '25': 'Соль, сера, камень и цемент',
    '26': 'Руды',
    '27': 'Топливо и энергия',
    '28': 'Неорганическая химия',
    '29': 'Органическая химия',
    '30': 'Фармацевтика',
    '31': 'Удобрения',
    '32': 'Красители, краски и лаки',
    '33': 'Парфюмерия и косметика',
    '34': 'Мыло и моющие средства',
    '35': 'Белковые вещества, крахмалы и клеи',
    '36': 'Взрывчатые вещества и пиротехника',
    '37': 'Фото- и кинотовары',
    '38': 'Прочая химическая продукция',
    '39': 'Пластмассы',
    '40': 'Каучук и резина',
    '41': 'Кожевенное сырьё',
    '42': 'Изделия из кожи',
    '43': 'Мех и изделия из него',
    '44': 'Древесина',
    '45': 'Пробка',
    '46': 'Изделия из материалов для плетения',
    '47': 'Целлюлоза',
    '48': 'Бумага и картон',
    '49': 'Печатная продукция',
    '50': 'Шёлк',
    '51': 'Шерсть',
    '52': 'Хлопок',
    '53': 'Прочие растительные текстильные волокна',
    '54': 'Химические нити',
    '55': 'Химические волокна',
    '56': 'Вата и нетканые материалы',
    '57': 'Ковры',
    '58': 'Специальные ткани',
    '59': 'Ткани с пропиткой и покрытием',
    '60': 'Трикотажные полотна',
    '61': 'Трикотажная одежда',
    '62': 'Одежда',
    '63': 'Прочий текстиль',
    '64': 'Обувь',
    '65': 'Головные уборы',
    '66': 'Зонты и трости',
    '67': 'Обработанные перья и искусственные цветы',
    '68': 'Изделия из камня и цемента',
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
    '81': 'Прочие недрагоценные металлы',
    '82': 'Инструменты',
    '83': 'Прочие изделия из металлов',
    '84': 'Механическое оборудование',
    '85': 'Электрооборудование',
    '86': 'Железнодорожная техника',
    '87': 'Автомобили и транспорт',
    '88': 'Летательные аппараты',
    '89': 'Суда',
    '90': 'Приборы и оптика',
    '91': 'Часы',
    '92': 'Музыкальные инструменты',
    '93': 'Оружие и боеприпасы',
    '94': 'Мебель и освещение',
    '95': 'Игрушки и спорттовары',
    '96': 'Разные готовые изделия',
    '97': 'Произведения искусства и антиквариат',
    '99': 'Прочие товары',
}

BILATERAL_GOOD_NAMES = {
    '0202': ('Мороженая говядина', 'мороженой говядины'),
    '0203': ('Свинина', 'свинины'),
    '0207': ('Мясо и пищевые субпродукты птицы', 'мяса и пищевых субпродуктов птицы'),
    '0303': ('Мороженая рыба', 'мороженой рыбы'),
    '0306': ('Ракообразные', 'ракообразных'),
    '0801': ('Кокосы, бразильские орехи и кешью', 'кокосов, бразильских орехов и кешью'),
    '0803': ('Бананы', 'бананов'),
    '0804': ('Финики, инжир, ананасы, авокадо, гуайява, манго и мангостины', 'фиников, инжира, ананасов, авокадо, гуайявы, манго и мангостинов'),
    '0805': ('Цитрусовые', 'цитрусовых'),
    '0808': ('Свежие яблоки, груши и айва', 'свежих яблок, груш и айвы'),
    '0810': ('Прочие свежие фрукты', 'прочих свежих фруктов'),
    '0901': ('Кофе', 'кофе'),
    '0904': ('Перец', 'перца'),
    '1001': ('Пшеница и меслин', 'пшеницы и меслина'),
    '1005': ('Кукуруза', 'кукурузы'),
    '1006': ('Рис', 'риса'),
    '1201': ('Соевые бобы', 'соевых бобов'),
    '1202': ('Необжаренный арахис', 'необжаренного арахиса'),
    '1302': ('Растительные экстракты и загустители', 'растительных экстрактов и загустителей'),
    '1507': ('Соевое масло', 'соевого масла'),
    '1511': ('Пальмовое масло', 'пальмового масла'),
    '1513': ('Кокосовое и пальмоядровое масло', 'кокосового и пальмоядрового масла'),
    '1701': ('Сахар', 'сахара'),
    '1804': ('Масло какао', 'масла какао'),
    '2008': ('Готовые и консервированные фрукты и орехи', 'готовых и консервированных фруктов и орехов'),
    '2101': ('Экстракты кофе, чая и мате, жареный цикорий и заменители кофе', 'экстрактов кофе, чая и мате, жареного цикория и заменителей кофе'),
    '2106': ('Прочие готовые пищевые продукты', 'прочих готовых пищевых продуктов'),
    '2202': ('Безалкогольные напитки, кроме соков', 'безалкогольных напитков (кроме соков)'),
    '2304': ('Соевый жмых и шрот', 'соевого жмыха и шрота'),
    '2401': ('Табачное сырьё и табачные отходы', 'табачного сырья и табачных отходов'),
    '2523': ('Цемент', 'цемента'),
    '2601': ('Железные руды', 'железных руд'),
    '2603': ('Медные руды и концентраты', 'медных руд и концентратов'),
    '2610': ('Хромовые руды', 'хромовых руд'),
    '2614': ('Титановые руды', 'титановых руд'),
    '2615': ('Циркониевые и другие руды', 'циркониевых и других руд'),
    '2701': ('Каменный уголь', 'каменного угля'),
    '2707': ('Каменноугольные масла и аналогичные продукты', 'каменноугольных масел и аналогичных продуктов'),
    '2709': ('Нефть сырая', 'сырой нефти'),
    '2710': ('Нефтепродукты', 'нефтепродуктов'),
    '2711': ('Нефтяной газ', 'нефтяного газа'),
    '2803': ('Технический углерод и прочие формы углерода', 'технического углерода и прочих форм углерода'),
    '2818': ('Оксид и гидроксид алюминия', 'оксида и гидроксида алюминия'),
    '2844': ('Радиоактивные элементы и изотопы', 'радиоактивных элементов и изотопов'),
    '2902': ('Циклические углеводороды', 'циклических углеводородов'),
    '2905': ('Ациклические спирты', 'ациклических спиртов'),
    '2933': ('Азотсодержащие гетероциклические соединения', 'азотсодержащих гетероциклических соединений'),
    '3001': ('Гепарин и сырьё для органотерапии', 'гепарина и сырья для органотерапии'),
    '3002': ('Кровь, вакцины и иммунологические препараты', 'крови, вакцин и иммунологических препаратов'),
    '3004': ('Лекарства', 'лекарств'),
    '3102': ('Азотные удобрения', 'азотных удобрений'),
    '3104': ('Калийные удобрения', 'калийных удобрений'),
    '3105': ('Смешанные и прочие удобрения', 'смешанных и прочих удобрений'),
    '3304': ('Косметика и средства ухода за кожей', 'косметики и средств ухода за кожей'),
    '3823': ('Промышленные жирные кислоты и спирты', 'промышленных жирных кислот и спиртов'),
    '3901': ('Полимеры этилена в первичных формах', 'полимеров этилена в первичных формах'),
    '3902': ('Полимеры пропилена', 'полимеров пропилена'),
    '3909': ('Аминосмолы, фенольные смолы и полиуретаны', 'аминосмол, фенольных смол и полиуретанов'),
    '4002': ('Синтетический каучук и фактис', 'синтетического каучука и фактиса'),
    '4011': ('Новые пневматические шины', 'новых пневматических шин'),
    '4015': ('Изделия одежды из резины', 'изделий одежды из резины'),
    '6203': ('Мужские костюмы, пиджаки и брюки', 'мужских костюмов, пиджаков и брюк'),
    '7102': ('Алмазы', 'алмазов'),
    '7108': ('Золото', 'золота'),
    '7110': ('Платина и металлы платиновой группы', 'платины и металлов платиновой группы'),
    '7113': ('Ювелирные изделия', 'ювелирных изделий'),
    '7202': ('Ферросплавы', 'ферросплавов'),
    '7207': ('Полуфабрикаты из стали', 'полуфабрикатов из стали'),
    '7208': ('Горячекатаный прокат', 'горячекатаного проката'),
    '7326': ('Прочие изделия из железа и стали', 'прочих изделий из железа и стали'),
    '7601': ('Необработанный алюминий', 'необработанного алюминия'),
    '8411': ('Турбореактивные и газотурбинные двигатели', 'турбореактивных и газотурбинных двигателей'),
    '8429': ('Бульдозеры, экскаваторы и другая землеройная техника', 'бульдозеров, экскаваторов и другой землеройной техники'),
    '8471': ('Вычислительные машины', 'вычислительных машин'),
    '8473': ('Части вычислительной и офисной техники', 'частей вычислительной и офисной техники'),
    '8481': ('Трубопроводная арматура', 'трубопроводной арматуры'),
    '8504': ('Трансформаторы и преобразователи', 'трансформаторов и преобразователей'),
    '8517': ('Телефоны и аппаратура связи', 'телефонов и аппаратуры связи'),
    '8524': ('Модули плоских дисплеев', 'модулей плоских дисплеев'),
    '8528': ('Мониторы и телевизоры', 'мониторов и телевизоров'),
    '8541': ('Полупроводниковые приборы', 'полупроводниковых приборов'),
    '8542': ('Интегральные схемы', 'интегральных схем'),
    '8543': ('Прочие электрические машины и аппараты', 'прочих электрических машин и аппаратов'),
    '8544': ('Изолированные провода и кабели', 'изолированных проводов и кабелей'),
    '8701': ('Тракторы и тягачи', 'тракторов и тягачей'),
    '8703': ('Легковые автомобили', 'легковых автомобилей'),
    '8704': ('Грузовые автомобили', 'грузовых автомобилей'),
    '8708': ('Части автомобилей', 'частей автомобилей'),
    '8800': ('Авиационная продукция', 'авиационной продукции'),
    '8802': ('Самолёты и вертолёты', 'самолётов и вертолётов'),
    '8806': ('Беспилотные летательные аппараты', 'беспилотных летательных аппаратов'),
    '8807': ('Части летательных аппаратов', 'частей летательных аппаратов'),
    '9001': ('Оптоволокно и неоправленные оптические элементы', 'оптоволокна и неоправленных оптических элементов'),
    '9018': ('Медицинские приборы', 'медицинских приборов'),
    '9021': ('Ортопедические приспособления и имплантаты', 'ортопедических приспособлений и имплантатов'),
    '9027': ('Приборы для физико-химического анализа и измерений', 'приборов для физико-химического анализа и измерений'),
    '9999': ('Товары без расшифровки', 'товаров без расшифровки'),
    '0204': ('Баранина и козлятина', 'баранины и козлятины'),
    '0206': ('Пищевые субпродукты крупного рогатого скота, свиней, овец, коз и лошадиных', 'пищевых субпродуктов крупного рогатого скота, свиней, овец, коз и лошадиных'),
    '0304': ('Рыбное филе и другое мясо рыбы', 'рыбного филе и другого мяса рыбы'),
    '0407': ('Птичьи яйца в скорлупе', 'птичьих яиц в скорлупе'),
    '0511': ('Прочие животные материалы, включая непригодные в пищу туши', 'прочих животных материалов, включая непригодные в пищу туши'),
    '2204': ('Виноградные вина и виноградное сусло', 'виноградных вин и виноградного сусла'),
    '2816': ('Гидроксид и пероксид магния, оксиды, гидроксиды и пероксиды стронция и бария', 'гидроксида и пероксида магния, оксидов, гидроксидов и пероксидов стронция и бария'),
    '2845': ('Стабильные изотопы и их соединения', 'стабильных изотопов и их соединений'),
    '2934': ('Нуклеиновые кислоты, их соли и прочие гетероциклические соединения', 'нуклеиновых кислот, их солей и прочих гетероциклических соединений'),
    '3302': ('Смеси душистых веществ для промышленности и производства напитков', 'смесей душистых веществ для промышленности и производства напитков'),
    '3305': ('Средства для волос', 'средств для волос'),
    '3822': ('Диагностические и лабораторные реагенты, сертифицированные эталонные материалы', 'диагностических и лабораторных реагентов, сертифицированных эталонных материалов'),
    '4412': ('Фанера, фанерованные панели и аналогичная слоистая древесина', 'фанеры, фанерованных панелей и аналогичной слоистой древесины'),
    '6404': ('Обувь с текстильным верхом и подошвой из резины, пластика или кожи', 'обуви с текстильным верхом и подошвой из резины, пластика или кожи'),
    '7201': ('Передельный и зеркальный чугун в первичных формах', 'передельного и зеркального чугуна в первичных формах'),
    '7203': ('Железо прямого восстановления, губчатое и высокочистое железо', 'железа прямого восстановления, губчатого и высокочистого железа'),
    '7403': ('Рафинированная медь и медные сплавы в необработанном виде', 'рафинированной меди и медных сплавов в необработанном виде'),
    '7502': ('Необработанный никель', 'необработанного никеля'),
    '8108': ('Титан и изделия из него, включая отходы и лом', 'титана и изделий из него, включая отходы и лом'),
    '8540': ('Электронные лампы и трубки', 'электронных ламп и трубок'),
}

BILATERAL_SOURCE_GENITIVE = {
    'ARG': 'Аргентины',
    'AUS': 'Австралии',
    'BRA': 'Бразилии',
    'BRN': 'Брунея',
    'CAN': 'Канады',
    'CHN': 'Китая',
    'DEU': 'Германии',
    'FRA': 'Франции',
    'GBR': 'Великобритании',
    'IDN': 'Индонезии',
    'IND': 'Индии',
    'ITA': 'Италии',
    'JPN': 'Японии',
    'KOR': 'Республики Корея',
    'MEX': 'Мексики',
    'MYS': 'Малайзии',
    'PHL': 'Филиппин',
    'SAU': 'Саудовской Аравии',
    'SGP': 'Сингапура',
    'THA': 'Таиланда',
    'TUR': 'Турции',
    'USA': 'США',
    'VNM': 'Вьетнама',
    'ZAF': 'ЮАР',
}


STRUCTURE_HEADERS = (
    ['country', 'страна', 'по данным', 'год', 'имп_всего_млн', 'эксп_всего_млн']
    + [f'{flow}_ru_{field}_{slot}' for field in ('name', 'value', 'share')
       for flow in ('imp', 'exp') for slot in range(1, 11)]
    + ['год импорта', 'год экспорта', 'источник импорта', 'источник экспорта',
       'примечание импорта', 'примечание экспорта', 'ссылка импорта', 'ссылка экспорта']
)


def bilateral_source_url(info, product='TOTAL'):
    """Воспроизводимая ссылка на фактическую запись, включая зеркальные наблюдения."""
    if not info or not info.get('record'):
        return ''
    params = dict(reporterCode=info['api_reporter'], partnerCode=info['api_partner'],
                  period=info['year'], flowCode=info['api_flow'], cmdCode=product,
                  partner2Code=0, customsCode='C00', motCode=0, breakdownMode='classic',
                  includeDesc='true', maxRecords=500)
    return 'https://comtradeapi.un.org/public/v1/preview/C/A/HS?' + urlencode(params)


def flow_components(info):
    """Разложить один двусторонний поток на непересекающиеся позиции в долларах США."""
    if not info or not info.get('total'):
        return []
    total = info['total']
    tolerance = max(1., total * 1e-8)
    excluded_values = defaultdict(float)
    excluded_names = defaultdict(list)
    parts = []
    for record in info['hs4_selected']:
        code, value = record['cmdCode'], record['primaryValue']
        if not value > total * .05:
            raise ValueError(f'Товар {code} не превышает порог 5% двустороннего потока.')
        official = record['cmdDesc']
        name, genitive = BILATERAL_GOOD_NAMES.get(code, (official, None))
        excluded_values[code[:2]] += value
        excluded_names[code[:2]].append(genitive or f'категории «{name}»')
        parts.append(dict(code=code, level='HS4', name=name, description=official, value=value))
    for record in info['hs2']:
        code, official = record['cmdCode'], record['cmdDesc']
        value = record['primaryValue'] - excluded_values[code]
        if value < -tolerance:
            raise ValueError(f'Стоимость выделенных товаров превышает стоимость главы HS {code}.')
        if value <= .000001:
            continue
        name = BILATERAL_CHAPTER_NAMES.get(code, official)
        terms = excluded_names[code]
        if terms:
            name += ' без ' + (', '.join(terms[:-1]) + ' и ' + terms[-1] if len(terms) > 1 else terms[0])
        parts.append(dict(code=code, level='HS2 без выделенных HS4' if terms else 'HS2',
                          name=name, description=official, value=value))
    gap = total - sum(r['value'] for r in parts)
    if gap < -tolerance:
        raise ValueError('Стоимость товарных групп превышает итог двустороннего потока.')
    if gap > tolerance:
        parts.append(dict(code='GAP', level='Разница TOTAL и HS2', name='Без товарной разбивки',
                          description='Часть опубликованного итога TOTAL без отдельной товарной главы.', value=gap))
    return sorted(parts, key=lambda item: -item['value'])


def _bilateral_slots(info):
    total = info.get('total') if info else None
    if total is None or total == 0:
        return [''] * 10, [total] * 10, [None] * 10
    parts = flow_components(info)
    top = [part for part in parts if part['code'] not in ('99', 'GAP')][:9]
    codes = {part['code'] for part in top}
    remainder = sum(part['value'] for part in parts if part['code'] not in codes)
    slots = top + [{'name': '', 'value': 0.}] * (9 - len(top)) + [{'name': 'Прочее', 'value': remainder}]
    return ([part['name'] for part in slots], [part['value'] / 1e6 for part in slots],
            [part['value'] / total for part in slots])


def _bilateral_source(snapshot, info):
    if not info or info.get('total') is None:
        return None
    if info.get('api_reporter') == 643:
        return 'России'
    return BILATERAL_SOURCE_GENITIVE.get(snapshot['iso'], f'страны «{snapshot["страна"]}»')


def _bilateral_note(info, flow):
    if not info:
        return None
    notes = [part for part in [info.get('note'), *(info.get('warnings') or [])] if part]
    # При крупном нераскрытом остатке топлива поясняем, почему в топ попала глава.
    if flow == 'M' and info.get('total') and 'hs4_candidates' in info:
        chapter = next((r['primaryValue'] for r in info['hs2'] if r['cmdCode'] == '27'), 0)
        # Только главы с весом выше порога обязательно исследованы до уровня HS4.
        if chapter > info['total'] * .05:
            amount = sum(r['primaryValue'] for r in info['hs4_candidates'] if r['cmdCode'].startswith('27'))
            gap = chapter - amount
            if gap > info['total'] * .05:
                text = f'{gap / 1e6:,.2f}'.replace(',', ' ').replace('.', ',')
                notes.append(f'{text} млн долл. США в главе 27 учтены в общем импорте топлива '
                             'и не детализированы в опубликованных позициях HS4.')
    return ' '.join(notes) or None


def structure_row(snapshot):
    """Одна строка из 74 полей листа tr_ru по двум направлениям торговли страны."""
    flows = [snapshot['flows'].get(f) for f in ('M', 'X')]
    years = [info.get('year') if info and info.get('total') is not None else None for info in flows]
    sources = [_bilateral_source(snapshot, info) for info in flows]
    totals = [info['total'] / 1e6 if info and info.get('total') is not None else None for info in flows]
    slots = [_bilateral_slots(info) for info in flows]
    values = [
        snapshot['country'], snapshot['страна'],
        sources[0] if sources[0] == sources[1] else None, years[0] if years[0] == years[1] else None,
        *totals, *(v for i in range(3) for flow in slots for v in flow[i]), *years, *sources,
        *(_bilateral_note(info, f) for info, f in zip(flows, ('M', 'X'))),
        *(bilateral_source_url(info) for info in flows),
    ]
    return dict(zip(STRUCTURE_HEADERS, values, strict=True))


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


"""Показатели России в торговле страны по её собственной отчётности UN Comtrade."""
from math import fsum, isclose, isfinite
from urllib.parse import urlencode

# Служебные партнёры и нераспределённые территории не занимают места в рейтинге.
# Их стоимость остаётся в опубликованном мировом итоге (код партнёра 0).
RU_RANK_OMIT = {0, 473, 527, 568, 577, 637, 837, 838, 839, 899}
RU_PARTNER_CODE = 643
RU_PRODUCT_NAMES = {
    "2701": "Каменный уголь и топливо из него",
    "2709": "Сырая нефть",
    "2710": "Нефтепродукты, кроме сырой нефти",
    "2711": "Нефтяные газы и прочие газообразные углеводороды",
    "3102": "Азотные удобрения",
    "3105": "Комплексные и прочие минеральные удобрения",
    "8541": "Полупроводниковые приборы",
}

METRIC_HEADERS = (
    "country", "страна", "iso", "ru_trade_share_year", "ru_trade_share", "ru_trade_share_rank",
    "ru_import_share", "ru_import_share_rank", "ru_export_share", "ru_export_share_rank",
    "good_from_russia_code", "good_from_russia", "good_from_russia_share", "good_from_russia_rank",
    "good_from_russia_bilateral_share", "good_from_russia_value_mln", "good_from_russia_world_import_mln",
    "ru_import_mln", "world_import_mln", "ru_export_mln", "world_export_mln", "ru_turnover_mln",
    "world_turnover_mln", "source", "product_source", "supplier_source", "notes",
)


def _ru_partner_tables(snapshot, flows, commodity, *, aggregate_eu, require_world=True):
    """Таблица мировых итогов, строки России и значения всех партнёров для рангов."""
    world, russia, partners = {}, {}, {}
    for flow, rows in flows.items():
        seen = {}
        for row in rows:
            code = int(row["partnerCode"])
            value = float(row["primaryValue"])
            if (int(row["reporterCode"]) != snapshot["code"] or int(row["period"]) != snapshot["year"]
                    or row["flowCode"] != flow or str(row["cmdCode"]) != commodity
                    or int(row["partner2Code"]) != 0 or row["customsCode"] != "C00"
                    or int(row["motCode"]) != 0 or not isfinite(value) or value < 0):
                raise ValueError(f'{snapshot["iso"]} · неверная запись UN Comtrade для {flow} / {commodity}.')
            if code in seen and seen[code] != value:
                raise ValueError(f'{snapshot["iso"]} · противоречивые суммы для партнёра {code}.')
            seen[code] = value
            if code:
                item = partners.setdefault(str(code), {"name":row["partnerDesc"], "M":0.0, "X":0.0})
                item[flow] = value
        if require_world and seen.get(0, 0) <= 0:
            raise ValueError(f'{snapshot["iso"]} · отсутствует положительный мировой итог {flow} / {commodity}.')
        world[flow] = seen.get(0)
        russia[flow] = seen.get(RU_PARTNER_CODE)
        if (world[flow] is not None and russia[flow] is not None
                and russia[flow] > world[flow] + max(1, world[flow]*1e-9)):
            raise ValueError(f'{snapshot["iso"]} · стоимость по России превышает мировой итог {flow} / {commodity}.')
    if aggregate_eu:
        partners = plan_eu({**snapshot, "partners":partners})[0]
    return world, russia, partners


def _ru_rank(partners, flows, russia_value):
    if russia_value is None or russia_value <= 0:
        return None
    return 1 + sum(
        sum(info[flow] for flow in flows) > russia_value
        for code, info in partners.items() if int(code) not in RU_RANK_OMIT
    )


def _ru_source(snapshot, code="TOTAL", *, all_suppliers=False):
    flow = "M,X" if code == "TOTAL" else "M"
    if all_suppliers:
        params = dict(reporterCode=snapshot["code"], period=snapshot["year"], flowCode=flow,
                      cmdCode=code, partner2Code=0, customsCode="C00", motCode=0,
                      breakdownMode="classic", includeDesc="true", maxRecords=500)
        return "https://comtradeapi.un.org/public/v1/preview/C/A/HS?" + urlencode(params)
    params = dict(type="C", freq="A", cl="HS", period=snapshot["year"], reporter=snapshot["code"],
                  partner=RU_PARTNER_CODE, cmd=code, flow=flow)
    return "https://comtradeplus.un.org/en/trade-statistics?" + urlencode(params)


def _ru_product_notes(info, code, value):
    """Отметить, когда расхождения HS2/HS4 или неназванная позиция меняют смысл лидерства."""
    unknown = []
    totals = {str(r["cmdCode"]): float(r["primaryValue"]) for r in info["hs2"]}
    published = {}
    for row in info["hs4_candidates"]:
        child = str(row["cmdCode"])
        amount = float(row["primaryValue"])
        if child[:2] in {"98", "99"}:
            unknown.append((amount, child))
        else:
            published.setdefault(child[:2], {})[child] = amount
    notes = []
    if unknown and max(unknown)[0] > value:
        amount, child = max(unknown)
        shown = f"{amount / 1e6:.2f}".replace(".", ",")
        notes.append(f"Среди названных товаров это крупнейшая позиция. Служебная позиция {child} "
                     f"составляет {shown} млн долл. США.")
    for chapter, chapter_total in totals.items():
        if chapter in {"98","99"}:
            continue
        children = published.get(chapter, {})
        remainder = max(0.0, chapter_total - fsum(children.values()))
        other = max((v for c,v in children.items() if c != code), default=0.0)
        if remainder > max(1, chapter_total * 1e-9) and other + remainder >= value:
            gap = f"{remainder / 1e6:,.2f}".replace(",", " ").replace(".", ",")
            notes.append(f"Лидер среди раскрытых HS4. В главе {chapter} ещё {gap} млн долл. США "
                         "не распределены между опубликованными позициями HS4.")
    return notes


def calculate_metrics(snapshot, aggregate_eu=False):
    """Оценить объёмы в млн долл., доли от 0 до 1 и места России (равные значения делят место)."""
    year = snapshot["year"]
    world, ru, partners = _ru_partner_tables(snapshot, snapshot["totals_by_partner"], "TOTAL",
                                            aggregate_eu=aggregate_eu)
    total_world = world["M"] + world["X"]
    known_ru = [v for v in ru.values() if v is not None]
    turnover = sum(known_ru) if known_ru else None
    result = dict.fromkeys(METRIC_HEADERS)
    result.update(country=snapshot["country"], страна=snapshot["страна"], iso=snapshot["iso"],
                  ru_trade_share_year=year, world_turnover_mln=total_world/1e6,
                  ru_trade_share=turnover/total_world if turnover is not None else None,
                  ru_trade_share_rank=_ru_rank(partners, ("M","X"), turnover),
                  ru_turnover_mln=turnover/1e6 if turnover is not None else None, source=_ru_source(snapshot))
    notes = []
    for side, field in (("M","import"),("X","export")):
        amount = ru[side]
        result[f"world_{field}_mln"] = world[side]/1e6
        if amount is not None:
            result[f"ru_{field}_mln"] = amount/1e6
            result[f"ru_{field}_share"] = amount/world[side]
            result[f"ru_{field}_share_rank"] = _ru_rank(partners, (side,), amount)
        else:
            description = "импорту из России" if side == "M" else "экспорту в Россию"
            notes.append(f"По {description} за {year} год у респондента нет отдельной строки TOTAL.")
    if len(known_ru) == 1:
        notes.append("Оборот с Россией и место рассчитаны по опубликованному направлению.")

    code = snapshot.get("product_code")
    if code is not None:
        code = str(code)
        info = snapshot["flows"]["M"]
        if (not info or info["year"] != year or info["api_reporter"] != snapshot["code"]
                or info["api_partner"] != RU_PARTNER_CODE or info["api_flow"] != "M" or not ru["M"]):
            raise ValueError(f'{snapshot["iso"]} · главный товар не подтверждён прямой отчётностью за {year} год.')
        named = {str(r["cmdCode"]): r for r in info["hs4_candidates"] if len(str(r["cmdCode"])) == 4
                 and str(r["cmdCode"]).isdigit() and str(r["cmdCode"])[:2] not in {"98","99"}
                 and float(r["primaryValue"]) > 0}
        if code not in named or float(named[code]["primaryValue"]) < max(float(r["primaryValue"]) for r in named.values()):
            raise ValueError(f'{snapshot["iso"]} · код {code} не соответствует крупнейшему раскрытому товару.')
        product_world, product_ru, suppliers = _ru_partner_tables(
            snapshot, {"M":snapshot["product_suppliers"]}, code, aggregate_eu=aggregate_eu, require_world=False)
        value, market = float(named[code]["primaryValue"]), product_world["M"]
        if product_ru["M"] is not None and not isclose(product_ru["M"], value, rel_tol=1e-9, abs_tol=1.0):
            raise ValueError(f'{snapshot["iso"]} · стоимость HS4 {code} различается в двух срезах UN Comtrade.')
        if value > ru["M"] + max(1,ru["M"]*1e-9):
            raise ValueError(f'{snapshot["iso"]} · стоимость HS4 {code} больше всего импорта из России.')
        if market is not None and value > market + max(1, market*1e-9):
            raise ValueError(f'{snapshot["iso"]} · стоимость товара из России больше мирового итога по товару.')
        if not market:
            notes.append(f"Мировой импорт страны по HS4 {code} не опубликован.")
        if product_ru["M"] is None:
            notes.append(f"В разбивке HS4 {code} по поставщикам строка России отсутствует.")
        result.update(good_from_russia_code=code,
                      good_from_russia=RU_PRODUCT_NAMES.get(code) or BILATERAL_GOOD_NAMES.get(code, (None, None))[0] or named[code]["cmdDesc"],
                      good_from_russia_share=value/market if market else None,
                      good_from_russia_rank=_ru_rank(suppliers, ("M",), product_ru["M"]),
                      good_from_russia_bilateral_share=value/ru["M"], good_from_russia_value_mln=value/1e6,
                      good_from_russia_world_import_mln=market/1e6 if market is not None else None,
                      product_source=_ru_source(snapshot, code),
                      supplier_source=_ru_source(snapshot, code, all_suppliers=True))
        notes.extend(_ru_product_notes(info, code, value))
    elif ru["M"] is not None and ru["M"] > 0:
        notes.append("Крупнейший названный товар не установлен по опубликованным HS4.")
    result["notes"] = " ".join(notes) or None
    return result


def _source_link(reporter, partner, flow, year, cmd="TOTAL"):
    if not reporter or partner is None or not year or not flow:
        return None
    return BASE + PREVIEW + "?" + urlencode(query_params(reporter, year, (flow,), (cmd,), (partner,)))


def _sheet(book, title, columns, rows, *, percents=(), money=(), integers=(), links=(), wide=()):
    """Единицы отражены в названиях полей; денежные величины и доли остаются числами Excel."""
    sheet = book.create_sheet(title)
    sheet.freeze_panes = "C2" if title == "tr_ru" else "B2"
    sheet.sheet_view.showGridLines = False
    sheet.append(list(columns))
    header = PatternFill("solid", fgColor="17324D")
    for i, (cell, field) in enumerate(zip(sheet[1], columns), 1):
        cell.font = Font(name="Arial", size=10, bold=True, color="FFFFFF")
        cell.fill = header
        cell.alignment = Alignment(wrap_text=True, vertical="center")
        width = 72 if field in wide else 38 if field in links or "name_" in field else min(31, max(16, len(field) + 4))
        sheet.column_dimensions[get_column_letter(i)].width = width
    sheet.row_dimensions[1].height = 40
    pct = set(percents)
    money = set(money)
    integers = set(integers)
    links = set(links)
    wide = set(wide)
    for n, values in enumerate(rows, 2):
        if len(values) != len(columns):
            raise ValueError(f"{title}: строка не совпадает с заголовком по количеству столбцов.")
        sheet.append(values)
        for j, (field, value) in enumerate(zip(columns, values), 1):
            if value is None:
                continue
            cell = sheet.cell(n, j)
            if isinstance(value, float):
                if not math.isfinite(value):
                    raise ValueError(f"{title}!{cell.coordinate}: некорректное число.")
                cell.value = repr(value)
                cell.data_type = "n"
            elif isinstance(value, str):
                cell.data_type = "s"
            if field in pct:
                magnitude = abs(value) if isinstance(value, (float, int)) else 0
                if 0 < magnitude < 0.0001:
                    # Сохраняем две значащие цифры для малых положительных долей.
                    places = 1 - math.floor(math.log10(magnitude * 100))
                    cell.number_format = "0." + "0" * places + "%" if places <= 6 else "0.0E+00%"
                else:
                    cell.number_format = "0.00%"
            elif field in money:
                cell.number_format = "#,##0.000"
            elif field in integers:
                cell.number_format = "0"
            if field in links and isinstance(value, str) and value.startswith("https://"):
                cell.hyperlink = value
                cell.style = "Hyperlink"
            if field in wide or "name_" in field:
                cell.alignment = Alignment(vertical="center", wrap_text=True)
        if title in ("tr_ru", "Показатели", "Сводка", "Методика"):
            sheet.row_dimensions[n].height = 48
    sheet.auto_filter.ref = sheet.dimensions
    return sheet


def _structure_detail_rows(snapshots):
    for snapshot in snapshots:
        for direction, label in (("M", "Импорт из России"), ("X", "Экспорт в Россию")):
            info = snapshot["flows"][direction]
            if not info or info.get("total") is None:
                continue
            for item in flow_components(info):
                yield [snapshot["country"], snapshot["страна"], label, info["year"], info["source"],
                       item["level"], item["code"], item["name"], item["description"], item["value"],
                       item["value"] / info["total"] if info["total"] else None,
                       _source_link(info["api_reporter"], info["api_partner"], info["api_flow"], info["year"], item["code"])
                       if str(item["code"]).isdigit() else None]


def _raw_rows(snapshots):
    for snap in snapshots:
        def line(side, level, row):
            return [snap["country"], side, int(row["period"]), row["reporterCode"], row.get("reporterDesc"),
                    row["partnerCode"], row.get("partnerDesc"), row["flowCode"], level, str(row["cmdCode"]),
                    row.get("cmdDesc"), row["primaryValue"], row.get("netWgt"), row["classificationCode"]]
        for side in ("M", "X"):
            for row in snap["totals_by_partner"][side]:
                yield line(side, "Партнёры: TOTAL", row)
            info = snap["flows"][side]
            if not info or not info.get("record"):
                continue
            yield line(side, "РФ: TOTAL", info["record"])
            for field, level in (("hs2", "РФ: HS2"), ("hs4_candidates", "РФ: HS4")):
                for row in info[field]:
                    yield line(side, level, row)
        for row in snap["product_suppliers"]:
            yield line("M", "Поставщики главного товара", row)


def write_russia_excel(root, snapshots, structures, metrics, aggregate_eu):
    if not snapshots or not (len(snapshots) == len(structures) == len(metrics)):
        raise ValueError("Наборы стран в структуре и показателях должны совпадать.")
    if any(s["country"] != b["country"] or s["iso"] != m["iso"] for s,b,m in zip(snapshots, structures, metrics)):
        raise ValueError("Нарушен порядок стран.")
    book = Workbook()
    book.remove(book.active)
    summary = [
        ("Страна", "страна"),
        ("Год", "ru_trade_share_year"),
        ("Импорт из России, млн долл.", "ru_import_mln"),
        ("Импорт из всех стран, млн долл.", "world_import_mln"),
        ("Экспорт в Россию, млн долл.", "ru_export_mln"),
        ("Экспорт во все страны, млн долл.", "world_export_mln"),
        ("Оборот с Россией, млн долл.", "ru_turnover_mln"),
        ("Оборот со всем миром, млн долл.", "world_turnover_mln"),
        ("Стоимость товара, млн долл.", "good_from_russia_value_mln"),
        ("Объёмы и партнёры UN Comtrade", "source"),
        ("Товар UN Comtrade", "product_source"),
        ("Год", "ru_trade_share_year"),
        ("Доля в обороте", "ru_trade_share"),
        ("Место по обороту", "ru_trade_share_rank"),
        ("Доля в импорте", "ru_import_share"),
        ("Место по импорту", "ru_import_share_rank"),
        ("Доля в экспорте", "ru_export_share"),
        ("Место по экспорту", "ru_export_share_rank"),
        ("Код HS4", "good_from_russia_code"),
        ("Главный товар импорта из России", "good_from_russia"),
        ("Стоимость товара, млн долл.", "good_from_russia_value_mln"),
        ("Доля товара в импорте из России", "good_from_russia_share"),
        ("Место России в импорт товара", "good_from_russia_rank"),
        ("Примечание", "notes"),
    ]
    try:
        sheet = _sheet(
            book, "Сводка", [name for name, _ in summary],
            ([row[field] for _, field in summary] for row in metrics),
            percents=[name for name, field in summary if field.endswith("_share")],
            money=[name for name, field in summary if field.endswith("_mln")],
            links=["Объёмы и партнёры UN Comtrade", "Товар UN Comtrade"],
            wide=["Примечание", "Главный товар импорта из России"],
        )
        share_column = next(i for i, (_, field) in enumerate(summary, 1) if field == "good_from_russia_share")
        note = Comment(
            "В шаблоне tr_ru (CF) это доля России среди поставщиков товара. "
            "Расчёт: импорт данного HS4 из России / импорт того же HS4 из всех стран. "
            "Доля товара во всём импорте из России приведена на листе «Показатели» "
            "в столбце good_from_russia_bilateral_share.",
            "UN Comtrade · пояснение к расчёту",
        )
        note.width, note.height = 380, 95
        sheet.cell(1, share_column).comment = note
        headers = list(structures[0])
        _sheet(book, "tr_ru", headers, ([v[h] for h in headers] for v in structures),
               percents=[h for h in headers if "_share_" in h],
               money=[h for h in headers if "_value_" in h or "млн" in h], links=["ссылка импорта", "ссылка экспорта"],
               wide=["примечание импорта", "примечание экспорта"])
        mheaders = list(metrics[0])
        _sheet(book, "Показатели", mheaders, ([m[h] for h in mheaders] for m in metrics),
               percents=[h for h in mheaders if h.endswith("_share")], money=[h for h in mheaders if h.endswith("_mln")],
               links=["source", "product_source", "supplier_source"], wide=["notes", "good_from_russia"])
        for label, field, year_field in (("Импорт_названия","imp_ru","год импорта"),("Экспорт_названия","exp_ru","год экспорта")):
            _sheet(book, label, ["country", "Страна", "Год", *[f"c{i}" for i in range(1,11)]],
                   ([s["country"], s["страна"], s[year_field], *[s[f"{field}_name_{i}"] for i in range(1,11)]] for s in structures),
                   wide=[f"c{i}" for i in range(1,11)])
        fields = ["country","Страна","Направление","Год","По данным","Уровень","Код","Название для графика",
                  "Описание UN Comtrade","Значение, долл. США","Доля направления","Ссылка на исходную строку"]
        _sheet(book, "Структура", fields, _structure_detail_rows(snapshots), percents=["Доля направления"],
               money=["Значение, долл. США"], links=["Ссылка на исходную строку"], wide=["Описание UN Comtrade","Название для графика"])
        fields = ["country","Поток со стороны страны","Год","Код репортёра","Репортёр","Код партнёра","Партнёр",
                  "Поток в API","Уровень","Код товара","Описание товара","primaryValue, долл. США","netWgt, кг","Классификация"]
        _sheet(book, "raw", fields, _raw_rows(snapshots), money=["primaryValue, долл. США","netWgt, кг"], wide=["Описание товара"])
        explanations = [
            ["Источник", "Годовая торговля товарами UN Comtrade, HS. Ссылки на конкретные выборки приведены на листах Показатели и tr_ru."],
            ["Режим выгрузки", "Сохранённые данные UN Comtrade. При сборке этой книги новые публикации онлайн не проверялись." if any(s.get("offline_cache") for s in snapshots) else "При сборке книги проверены публикации UN Comtrade."],
            ["Направление", "Импорт из России и экспорт в Россию определяются с точки зрения выбранной страны. Код России в UN Comtrade – 643."],
            ["Год", "Показатели долей и мест относятся к одному отчётному году. В структуре товаров проверяй отдельно год и источник для каждого направления."],
            ["Пропуск", "Пустая ячейка означает отсутствие опубликованного значения для данного расчёта. Ноль соответствует опубликованному нулю; незанятые слоты известной товарной структуры также могут содержать ноль."],
            ["tr_ru", "Стоимости приведены в млн долл. США. Выделенные HS4 превышают 5% двустороннего потока и вычтены из своей главы HS2. Девять крупнейших групп и «Прочее» дают общий итог."],
            ["Доля России", "Стоимость потока с Россией делится на мировой итог этой страны за тот же год. При отсутствии одного потока оборот по доступным данным помечен в примечании."],
            ["Ранг", "Первое место получает наибольшее значение. При равной стоимости место одинаковое. Из рейтингов исключены мировой итог и неуказанные партнёры."],
            ["Европейский союз", "ЕС-27 объединён для рейтингов партнёров и поставщиков." if aggregate_eu else "Каждая страна ЕС участвует в рейтингах по отдельности."],
            ["Главный товар", "Крупнейшая раскрытая четырёхзначная позиция HS4 в импорте из России. Служебные главы 98 и 99 исключены. Ограничения раскрытия указаны в примечаниях."],
            ["good_from_russia_share", "Поставки товара из России / импорт этой страной того же HS4 из всего мира. good_from_russia_rank – место России среди поставщиков именно этого HS4."],
            ["good_from_russia_bilateral_share", "Поставки товара из России / весь импорт страны из России. Это доля товара в двустороннем потоке."],
        ]
        _sheet(book, "Методика", ["Параметр","Описание"], explanations, wide=["Описание"])
        folder = Path(root) / "outputs"
        folder.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(prefix=".сборка-", dir=folder) as tmp:
            ready = Path(tmp) / "report.xlsx"
            book.save(ready)
            stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
            suffix = "_ЕС27" if aggregate_eu else ""
            output = folder / f"Торговля_с_Россией_{len(metrics)}{suffix}_{stamp}.xlsx"
            ready.replace(output)
        return output
    finally:
        book.close()


def run_export(root, selected, year, exact_year, force_download, aggregate_eu, phase, note, offline=False):
    snapshots = structures = metrics = output = None
    with phase("Проверяю торговлю с Россией", len(selected)) as progress:
        if offline:
            snapshots = download_ru_cached(root, selected, year, exact_year, progress)
        else:
            try:
                snapshots = download_ru_selected(root, selected, year, exact_year, force_download, progress)
            except (TimeoutError, URLError) as exc:
                if isinstance(exc, HTTPError):
                    raise
                raise RuntimeError("UN Comtrade не ответил. Повтори загрузку позднее или используй сохранённые данные: OFFLINE = True в ноутбуке, --offline в терминале.") from exc
    for actual in sorted({s["year"] for s in snapshots}, reverse=True):
        note(f'{actual} г. · ' + ", ".join(s["страна"] for s in snapshots if s["year"] == actual))

    if snapshots is None:
        raise RuntimeError("Сначала выполни блок 3.")
    structures = [structure_row(s) for s in snapshots]
    note(f"Товарные строки tr_ru готовы: {len(structures)}.")

    if snapshots is None:
        raise RuntimeError("Сначала выполни блок 3.")
    metrics = [calculate_metrics(s, aggregate_eu=aggregate_eu) for s in snapshots]
    note(f"Доли и места рассчитаны для {len(metrics)} стран.")

    if structures is None or metrics is None:
        raise RuntimeError("Сначала выполни блоки 4 и 5.")
    note("Сохраняю сводку, tr_ru, показатели и исходные данные…")
    output = write_russia_excel(root, snapshots, structures, metrics, aggregate_eu)
    note(f"Готово. В сводке {len(metrics)} стран.")

    return output


def main(argv=None):
    # Машинный запуск возвращает русский путь к Excel и сообщения в UTF-8.
    for stream in (sys.stdout, sys.stderr):
        if not stream.isatty() and hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="Годовая торговля стран с Россией по UN Comtrade: структура, доли и места.")
    parser.add_argument("--countries", nargs="+", metavar="ISO3", default=COUNTRIES, help="Коды стран через пробел.")
    parser.add_argument("--year", type=int, default=YEAR, help="Год или верхняя граница года.")
    parser.add_argument("--exact-year", action=argparse.BooleanOptionalAction, default=EXACT_YEAR,
                        help="Использовать только прямые данные выбранного года, без замены отсутствующего потока.")
    parser.add_argument("--force", action=argparse.BooleanOptionalAction, default=FORCE_DOWNLOAD,
                        help="Скачать данные заново.")
    parser.add_argument("--eu", action=argparse.BooleanOptionalAction, default=AGGREGATE_EU,
                        help="Объединять ЕС-27 при расчёте мест.")
    parser.add_argument("--offline", action=argparse.BooleanOptionalAction, default=OFFLINE,
                        help="Прочитать сохранённые данные без обращения к UN Comtrade.")
    options = parser.parse_args(argv)
    selected = validate_settings(options.countries, options.year, options.exact_year, options.force, options.eu, options.offline)
    root = Path(__file__).resolve().parent

    def note(message):
        print(message, file=sys.stderr, flush=True)

    @contextmanager
    def phase(label, total):
        note(label)
        def progress(message, done):
            note(f"[{done}/{total}] {message}")
        yield progress

    output = run_export(root, selected, options.year, options.exact_year, options.force, options.eu, phase, note, offline=options.offline)
    print(output, flush=True)


if __name__ == "__main__":
    main()
