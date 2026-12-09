# -*- coding: utf-8 -*-
# Создан из ноутбука ПИИ (IMF DIP). Для изменений откройте .ipynb.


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


def validate_fdi_settings(countries, year, exact_year, force, offline):
    if type(year) is not int or not 2009 <= year <= date.today().year:
        raise ValueError(f"Укажи год от 2009 до {date.today().year}.")
    if any(type(flag) is not bool for flag in (exact_year, force, offline)):
        raise ValueError("Для EXACT_YEAR, FORCE_DOWNLOAD и OFFLINE укажи True или False.")
    if offline and force:
        raise ValueError("Выбери один режим: OFFLINE для чтения кэша или FORCE_DOWNLOAD для новой загрузки.")
    if not isinstance(countries, (list, tuple)) or not countries:
        raise ValueError('Укажи хотя бы один код, например ["DEU", "FRA"].')
    codes = [s.strip().upper() if isinstance(s, str) else "" for s in countries]
    if any(not re.fullmatch("[A-Z]{3}", s) or s in {"AFR","APD","EUR","MCD","WHD","SDS"} for s in codes):
        raise ValueError("В COUNTRIES укажи трёхбуквенные коды стран или территорий МВФ.")
    if len(set(codes)) != len(codes):
        raise ValueError("В списке COUNTRIES повторяются коды.")
    return codes


# Подписи стран и территорий для листа fdi и русской сводки.
FDI_COUNTRY_LABELS = {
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


from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from email.utils import parsedate_to_datetime
from http.client import IncompleteRead
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import hashlib
import json
import os
import re
import time
import xml.etree.ElementTree as ET


DIP_FIRST_YEAR = 2009
DIP_BASE = "https://api.imf.org/external/sdmx"
DIP_FLOW = DIP_BASE + "/3.0/structure/dataflow/IMF.STA/DIP/+"
DIP_INDICATOR = "INWD_D_NETLA_FALL_ALL"
DIP_XML = "application/vnd.sdmx.structurespecificdata+xml;version=2.1"
DIP_REGIONS = {"AFR", "APD", "EUR", "MCD", "WHD", "SDS"}


def _dip_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _dip_digest(payload):
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _dip_save(path, payload):
    """Атомарная запись с контрольной суммой, в том числе при параллельном запуске."""
    path.parent.mkdir(parents=True, exist_ok=True)
    envelope = {"schema": 1, "sha256": _dip_digest(payload), "payload": payload}
    tmp = None
    try:
        with NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as stream:
            tmp = Path(stream.name)
            json.dump(envelope, stream, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        for attempt in range(7):
            try:
                os.replace(tmp, path)
                break
            except PermissionError as exc:
                if attempt == 6 or getattr(exc, "winerror", None) not in (5, 32, 33):
                    raise
                time.sleep(0.1 * (attempt + 1))
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)


def _dip_read(path):
    try:
        envelope = json.loads(path.read_bytes())
        payload = envelope["payload"]
        if envelope.get("schema") == 1 and envelope["sha256"] == _dip_digest(payload):
            return payload
    except (FileNotFoundError, ValueError, KeyError, TypeError):
        pass
    return None


def _dip_request(url, accept, status, *, allow_empty=False):
    request = Request(url, headers={"Accept": accept, "User-Agent": "IMF-DIP-country-briefs/1.0"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=50) as response:
                if response.status == 204 and allow_empty:
                    return None
                return response.read()
        except HTTPError as exc:
            if exc.code == 404 and allow_empty:
                body = exc.read(2000).lower()
                if any(mark in body for mark in (b"no records", b"no data", b"no results", b"no matching")):
                    return None
            if attempt == 2 or exc.code not in (408, 429, 500, 502, 503, 504):
                raise
            retry = exc.headers.get("Retry-After", "")
            try:
                delay = max(0, int(retry))
            except ValueError:
                try:
                    delay = max(0, (parsedate_to_datetime(retry) - datetime.now(timezone.utc)).total_seconds())
                except (ValueError, TypeError, OverflowError):
                    delay = 2 ** (attempt + 1)
            message = f"HTTP {exc.code}"
        except (URLError, TimeoutError, ConnectionError, IncompleteRead) as exc:
            if attempt == 2:
                raise
            message, delay = type(exc).__name__, 2 ** (attempt + 1)
        status(f"МВФ: {message}, повтор через {delay:g} с")
        time.sleep(delay)


def _dip_flow_info(raw):
    data = json.loads(raw)["data"]
    flow, = [item for item in data["dataflows"] if item["id"] == "DIP" and item["agencyID"] == "IMF.STA"]
    version = flow["version"]
    if not re.fullmatch(r"\d+(?:\.\d+)+", version):
        raise ValueError("Не удалось распознать версию набора DIP.")
    return version, data


def _dip_metadata(cache, *, offline, force, status):
    if offline:
        latest = _dip_read(cache / "latest.json")
        if not latest or not re.fullmatch(r"\d+(?:\.\d+)+", str(latest.get("version"))):
            raise FileNotFoundError("В кэше нет справочника МВФ. Сначала запусти с подключением к сети.")
        version = latest["version"]
        metadata = _dip_read(cache / version / "metadata.json")
        if not metadata or metadata.get("version") != version or not metadata.get("names"):
            raise ValueError("Сохранённый справочник МВФ повреждён. Обнови его в обычном режиме.")
        return metadata
    status("Проверяю актуальную версию IMF DIP")
    version, _ = _dip_flow_info(_dip_request(DIP_FLOW, "application/json", status))
    metadata = _dip_read(cache / version / "metadata.json") if not force else None
    if not metadata or metadata.get("version") != version or not metadata.get("names"):
        status("Загружаю справочник стран и территорий МВФ")
        actual, data = _dip_flow_info(_dip_request(DIP_FLOW + "?references=all", "application/json", status))
        if actual != version:
            raise RuntimeError("МВФ изменил версию DIP во время запроса. Повтори запуск.")
        registry, = [item for item in data["codelists"] if item["id"] == "CL_DIP_COUNTRY"]
        names = {c["id"]: c["name"] for c in registry["codes"]}
        if "G001" not in names or "USA" not in names:
            raise ValueError("Справочник DIP неполон.")
        metadata = {"version": version, "names": names}
        _dip_save(cache / version / "metadata.json", metadata)
    return metadata


def _dip_url(version, codes, first, last, *, basis="O+SCC", partner=""):
    key = ".".join(("+".join(codes), basis, DIP_INDICATOR, partner, "A"))
    return f"{DIP_BASE}/2.1/data/IMF.STA,DIP,{version}/{key}?" + urlencode({"startPeriod": first, "endPeriod": last})


def _dip_rows(raw, version, countries, first, last, *, totals_only=False):
    if raw is None:
        return {}, {}
    root = ET.fromstring(raw)
    if root.tag.rsplit("}", 1)[-1] != "StructureSpecificData":
        raise ValueError("Вместо статистики API МВФ вернул служебное сообщение.")
    dataset = root.find("{*}DataSet")
    if dataset is None:
        raise ValueError("В ответе API МВФ отсутствует DataSet.")
    expected_ref = "IMF.STA_DIP_" + version.replace(".", "_")
    if any(v != expected_ref for k, v in dataset.attrib.items() if k.endswith("}structureRef")):
        raise ValueError("Версия полученных наблюдений не соответствует запрошенной версии DIP.")
    release = {key: dataset.get(key) for key in ("UPDATE_DATE", "PUBLICATION_DATE") if dataset.get(key)}
    values = defaultdict(dict)
    for group in dataset.findall("{*}Group"):
        if group.get("INDICATOR") == DIP_INDICATOR and group.get("UNIT", "USD") != "USD":
            raise ValueError("Единица измерения в ответе МВФ отличается от долларов США.")
    for series in dataset.findall("{*}Series"):
        c, b, p = (series.get(key) for key in ("COUNTRY", "DV_TYPE", "COUNTERPART_COUNTRY"))
        if not (c in countries and b in ("O", "SCC") and p and (not totals_only or p == "G001")
                and series.get("INDICATOR") == DIP_INDICATOR and series.get("FREQUENCY") == "A"):
            raise ValueError("API МВФ вернул строки из другого статистического среза.")
        for obs in series.findall("{*}Obs"):
            value = obs.get("OBS_VALUE")
            if value in (None, ""):
                continue
            year = int(obs.attrib["TIME_PERIOD"])
            if not first <= year <= last:
                raise ValueError("API МВФ вернул наблюдение за другой год.")
            try:
                finite = Decimal(value).is_finite()
            except InvalidOperation:
                finite = False
            if not finite:
                raise ValueError(f"Некорректное значение ПИИ для {c}, {p}, {year}: {value!r}")
            key = c, year, b
            if p in values[key]:
                raise ValueError(f"В ответе МВФ повторяется наблюдение {c}, {p}, {b}, {year}.")
            values[key][p] = {**series.attrib, **obs.attrib}
    return release, values


def _dip_results_for_group(cache, countries, year, exact_year, force, version, status, *, allow_missing=False, check_release=None):
    first = year if exact_year else DIP_FIRST_YEAR
    status(f"Проверяю доступные публикации за {first}–{year} гг.")
    url = _dip_url(version, countries, first, year, partner="G001")
    release, totals = _dip_rows(_dip_request(url, DIP_XML, status, allow_empty=True),
                                version, countries, first, year, totals_only=True)
    if check_release and release:
        check_release(release)
    selected = {}
    missing = []
    for code in countries:
        choices = [(y, b == "O", b) for c, y, b in totals if c == code and "G001" in totals[c,y,b]]
        if not choices:
            missing.append(code)
            continue
        y, _, basis = max(choices)
        selected[code] = (y, basis, totals[code, y, basis]["G001"]["OBS_VALUE"])
    if missing and not allow_missing:
        span = str(year) if exact_year else f"{first}–{year}"
        raise ValueError(f"Для {', '.join(missing)} в IMF DIP отсутствует опубликованный мировой итог (G001) за {span}.")
    results, todo = {}, defaultdict(list)
    for code, (y, basis, total) in selected.items():
        path = cache / version / code / f"{y}.json"
        saved = _dip_read(path) if not force and release else None
        stamp = [version, code, y, basis, release, total]
        if saved and saved.get("stamp") == stamp:
            results[code] = saved["result"]
        else:
            todo[y].append(code)
    for y, group in todo.items():
        status(f"Загружаю позиции по странам-инвесторам за {y} г.: " + ", ".join(group))
        url = _dip_url(version, group, y, y)
        full_release, records = _dip_rows(_dip_request(url, DIP_XML, status), version, group, y, y)
        if release != full_release:
            raise RuntimeError("МВФ изменил выпуск DIP во время загрузки. Повтори запуск.")
        checked_at = _dip_now()
        for code in group:
            _, basis, total = selected[code]
            rows = records.get((code, y, basis), {})
            reported_total = rows.get("G001", {}).get("OBS_VALUE")
            if reported_total is None or Decimal(reported_total) != Decimal(total):
                raise RuntimeError(f"Мировой итог {code} различается в ответах МВФ. Повтори запуск.")
            result = {"code": code, "year": y, "basis": basis, "records": list(rows.values()),
                      "url": _dip_url(version, [code], y, y, basis=basis), "retrieved_utc": checked_at}
            _dip_save(cache / version / code / f"{y}.json",
                      {"stamp": [version, code, y, basis, release, total], "result": result})
            results[code] = result
    return results, len(selected) - sum(map(len, todo.values()))


def _dip_offline_country(cache, version, code, year, exact_year):
    directory = cache / version / code
    candidates = [directory / f"{year}.json"] if exact_year else sorted(directory.glob("*.json"), reverse=True)
    for path in candidates:
        if not re.fullmatch(r"\d{4}", path.stem) or not DIP_FIRST_YEAR <= int(path.stem) <= year:
            continue
        saved = _dip_read(path)
        if saved is None:
            if path.exists():
                raise ValueError(f"Повреждена локальная копия {code} за {path.stem}. Обнови её с подключением к сети.")
            continue
        result = saved["result"]
        if (result["code"] != code or result["year"] != int(path.stem) or
                saved["stamp"][:4] != [version, code, int(path.stem), result["basis"]]):
            raise ValueError(f"Локальная запись не соответствует стране и году: {code}, {path.stem}.")
        return result
    raise FileNotFoundError(f"Нет сохранённых данных ПИИ {code} за выбранный период. Выполни обычную загрузку.")


def fetch_dip(root, countries, year, exact_year=False, force=False, offline=False, progress=None):
    """Выбрать год и тип источника на основе мирового итога; вернуть исходные SDMX-строки в долларах."""
    cache = Path(root) / ".imf-dip-cache"
    if type(year) is not int or not DIP_FIRST_YEAR <= year <= datetime.now().year:
        raise ValueError(f"Год должен быть от {DIP_FIRST_YEAR} до {datetime.now().year}.")
    if offline and force:
        raise ValueError("Для повторной загрузки требуется подключение к сети. Отключи режим offline.")
    codes = [str(c).strip().upper() for c in countries]
    if not codes or len(set(codes)) != len(codes) or any(not re.fullmatch(r"[A-Z]{3}", c) for c in codes):
        raise ValueError("Укажи непустой список уникальных трёхбуквенных кодов стран МВФ.")
    notify = progress or (lambda message, done: None)
    done = 0

    def status(message):
        notify(message, done)

    metadata = _dip_metadata(cache, offline=offline, force=force, status=status)
    version, names = metadata["version"], metadata["names"]
    invalid = [code for code in codes if code not in names or code in DIP_REGIONS]
    if invalid:
        raise ValueError(f"Неизвестные страны в справочнике МВФ DIP: {', '.join(invalid)}.")
    result = []
    if offline:
        for code in codes:
            item = _dip_offline_country(cache, version, code, year, exact_year)
            result.append(item)
            done += 1
            status(f"{code} · {item['year']} · из локального кэша")
    else:
        hits = 0
        for start in range(0, len(codes), 12):
            group = codes[start:start+12]
            rows, reused = _dip_results_for_group(cache, group, year, exact_year, force, version, status)
            hits += reused
            for code in group:
                result.append(rows[code])
                done += 1
                source = "официальные" if rows[code]["basis"] == "O" else "зеркальные"
                status(f"{code} · {rows[code]['year']} · {source} данные")
        _dip_save(cache / "latest.json", {"version": version})
        status(f"Готово · из кэша после сверки {hits}, загружено {len(codes)-hits}")
    return {"version": version, "names": names, "results": result, "offline": offline}


from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree
from zipfile import ZipFile

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter


_FDI_MILLION = Decimal(1_000_000)
_FDI_GROUP_CODES = {"AFR", "APD", "EUR", "MCD", "WHD", "SDS"}
_FDI_SPECIAL_TERRITORIES = {"TX374", "TX585", "TX871", "TX872"}
_FDI_CENTER = Alignment(vertical="center")
_FDI_WRAP = Alignment(wrap_text=True, vertical="center")
FDI_HEADERS = ["recipient_name", "year", "total_inward_usd_mn", "total_basis", "investors_reported"]
for _fdi_index in range(1, 6):
    FDI_HEADERS.extend([f"investor_{_fdi_index}", f"investor_{_fdi_index}_usd_mn", f"investor_{_fdi_index}_share_pct"])


def _fdi_counterpart_type(code):
    if code == "G001":
        return "Мировой итог"
    if code == "TX983":
        return "Нераскрытый контрагент"
    if code in _FDI_SPECIAL_TERRITORIES or (len(code) == 3 and code.isascii() and code.isalpha() and code not in _FDI_GROUP_CODES):
        return "Страна или территория"
    return "Агрегат"


def _fdi_decimal(value):
    if value is None or value == "":
        return None
    amount = Decimal(str(value))
    if not amount.is_finite():
        raise ValueError(f"Недопустимое значение ПИИ в источнике: {value}.")
    return amount


def prepare_fdi_rows(dataset):
    """Рассчитать доли пяти крупнейших непосредственных инвесторов от опубликованного итога МВФ."""
    rows = []
    names = dataset["names"]
    for item in dataset["results"]:
        values = {}
        for record in item["records"]:
            code = record["COUNTERPART_COUNTRY"]
            if code in values:
                raise ValueError(f"Повтор контрагента {code} в данных {item['code']} за {item['year']} г.")
            values[code] = _fdi_decimal(record.get("OBS_VALUE"))
        world = values.get("G001")
        positions = {
            code: usd for code, usd in values.items()
            if usd is not None and _fdi_counterpart_type(code) in {"Страна или территория", "Нераскрытый контрагент"}
        }
        ranked = [(code, usd) for code, usd in positions.items() if code != "TX983" and usd > 0]
        ranked.sort(key=lambda pair: (-pair[1], pair[0]))
        top = []
        for code, usd in ranked[:5]:
            name = names.get(code) or code
            ru_name = FDI_COUNTRY_LABELS.get(code, (name, name))[1]
            share = ((usd / world * 100).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
                     if world is not None and world > 0 else None)
            top.append({"code": code, "name": name, "ru": ru_name, "amount": usd / _FDI_MILLION, "share": share})
        recipients = FDI_COUNTRY_LABELS.get(item["code"], (names[item["code"]], names[item["code"]]))
        notes = []
        if world is None:
            notes.append("МВФ не опубликовал итог World.")
        elif world <= 0:
            notes.append("Доли не рассчитаны: мировой итог равен нулю или отрицателен.")
        if len(top) < 5:
            notes.append(f"Опубликовано положительных позиций с указанием инвестора: {len(top)}.")
        if world is not None and positions:
            gap = world - sum(positions.values())
            if abs(gap) > max(Decimal(1), abs(world) * Decimal("1e-10")):
                notes.append(f"Разница между World и суммой опубликованных двусторонних позиций: {gap / _FDI_MILLION:,.3f} млн долл. США.")
        unspecified = positions.get("TX983")
        others = None
        if world is not None and world > 0 and positions:
            others = Decimal(100) - sum((p["share"] for p in top), Decimal(0))
        rows.append({
            "code": item["code"], "name": recipients[0], "ru": recipients[1], "year": item["year"],
            "basis": item["basis"], "world": world / _FDI_MILLION if world is not None else None,
            "count": len(positions), "negative": sum(v < 0 for v in positions.values()),
            "unspecified": unspecified / _FDI_MILLION if unspecified is not None else None,
            "others": others, "url": item["url"], "retrieved_utc": item["retrieved_utc"],
            "top": top, "notes": " ".join(notes) or None,
        })
    return rows


def _fdi_header(sheet, number, labels, widths, freeze):
    for i, (label, width) in enumerate(zip(labels, widths, strict=True), 1):
        cell = sheet.cell(number, i, label)
        cell.fill = PatternFill("solid", fgColor="214B63")
        cell.font = Font(name="Arial", size=10, bold=True, color="FFFFFF")
        cell.alignment = Alignment(wrap_text=True, horizontal="center", vertical="center")
        sheet.column_dimensions[get_column_letter(i)].width = width
    sheet.row_dimensions[number].height = 42
    sheet.sheet_view.showGridLines = False
    sheet.freeze_panes = freeze


def _fdi_put(sheet, row, col, value, *, fmt=None, wrap=False):
    if value is None:
        return
    cell = sheet.cell(row, col)
    if isinstance(value, Decimal):
        value = float(value)
    cell.value = value
    if isinstance(value, str):
        cell.data_type = "s"
    if fmt:
        cell.number_format = fmt
    cell.alignment = _FDI_WRAP if wrap else _FDI_CENTER
    return cell


def _fdi_save_formulas(workbook, folder, cache, target):
    """Сохранить формулы вместе с числовым результатом для Excel и режима data_only."""
    base = Path(folder) / "base.xlsx"
    output = Path(folder) / "complete.xlsx"
    workbook.save(base)
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    with ZipFile(base, "r") as source, ZipFile(output, "w") as destination:
        for member in source.infolist():
            content = source.read(member)
            if member.filename in cache:
                root = ElementTree.fromstring(content)
                expected = cache[member.filename]
                found = set()
                for cell in root.iter(ns + "c"):
                    ref = cell.attrib["r"]
                    if ref in expected:
                        found.add(ref)
                        if cell.find(ns + "f") is None:
                            raise ValueError(f"В ячейке {ref} отсутствует формула.")
                        cell.find(ns + "v").text = str(expected[ref])
                if found != set(expected):
                    raise ValueError("Не удалось сохранить значения формул.")
                content = ElementTree.tostring(root, encoding="utf-8")
            destination.writestr(member, content)
    output.replace(target)


def write_fdi_workbook(root, rows, dataset, *, missing=None):
    """Записать лист, совместимый с шаблоном fdi, русскую сводку и данные источника."""
    if not rows:
        raise ValueError("Нет данных для записи в Excel.")
    book = Workbook()
    fdi = book.active
    fdi.title = "fdi"
    sources = book.create_sheet("Источники")
    summary = book.create_sheet("Сводка")
    raw = book.create_sheet("raw")
    cash = "#,##0.000"
    displayed_share = "0.000"
    widths = [28, 11, 22, 23, 20] + [40, 22, 19] * 5
    _fdi_header(fdi, 1, FDI_HEADERS, widths, "B2")
    ru_fields = ["Страна", "Год", "Входящие ПИИ, млн долл. США", "Основа данных", "Двусторонние позиции"]
    for i in range(1, 6):
        ru_fields.extend([f"Инвестор {i}", f"ПИИ от инвестора {i}, млн долл. США", f"Доля инвестора {i}, %"])
    _fdi_header(summary, 1, ru_fields, widths, "B2")
    source_fields = ["Страна", "Код", "Год", "Основа данных", "Другие страны, %", "Нераскрыто, млн долл. США",
                     "Отрицательных позиций", "API МВФ: исходные значения", "Получено, UTC", "Примечание"]
    _fdi_header(sources, 12, source_fields, [24, 12, 12, 23, 20, 24, 21, 66, 30, 62], "C13")
    labels = [
        ("Международный валютный фонд · Direct Investment Positions (DIP, ранее CDIS)", "https://data.imf.org/en/datasets/IMF.STA:DIP"),
        (f"Индикатор INWD_D_NETLA_FALL_ALL. Редакция набора DIP {dataset['version']}.", None),
        ("Накопленные входящие прямые инвестиции на конец указанного года по стране непосредственного инвестора. Суммы в млн долларов США.", None),
        ("O / official_reported – отчётность получателя. SCC / mirror_derived – зеркальные данные, рассчитанные МВФ по отчётности инвесторов.", None),
        ("Топ-5 включает страны и территории с положительной позицией. Агрегаты и нераскрытые контрагенты исключены из рейтинга.", None),
        ("Доля инвестора равна его позиции, делённой на положительный итог World на той же основе, в процентах с округлением до 0,001.", None),
        ("Число двусторонних позиций учитывает нули, отрицательные значения и нераскрытые позиции. Отрицательные значения также входят в итог World.", None),
        ("«Другие страны» – 100 минус сумма долей топ-5. В остаток входят нераскрытые позиции и возможная разница между итогом и опубликованной детализацией.", None),
        ("Режим выгрузки – сохранённые данные без проверки новых публикаций." if dataset.get("offline") else "Режим выгрузки – онлайн.", None),
    ]
    for i, (label, url) in enumerate(labels, 1):
        sources.merge_cells(start_row=i, end_row=i, start_column=1, end_column=10)
        cell = _fdi_put(sources, i, 1, label, wrap=True)
        sources.row_dimensions[i].height = 25 if i == 1 else 22
        if url:
            cell.hyperlink = url
            cell.style = "Hyperlink"
    raw_headers = ["COUNTRY", "DV_TYPE", "INDICATOR", "COUNTERPART_COUNTRY", "Контрагент МВФ", "Вид контрагента",
                   "FREQUENCY", "TIME_PERIOD", "OBS_VALUE, долл. США", "SCALE", "DERIVATION_TYPE", "OBS_STATUS"]
    _fdi_header(raw, 1, raw_headers, [16, 14, 35, 23, 62, 30, 14, 16, 26, 12, 21, 17], "E2")
    fdi_cache, source_cache = {}, {}
    for n, row in enumerate(rows, 2):
        basis = {"O": "official_reported", "SCC": "mirror_derived"}[row["basis"]]
        ru_basis = {"O": "Отчётность получателя", "SCC": "Зеркальные данные"}[row["basis"]]
        for sheet, country, caption in ((fdi, row["name"], basis), (summary, row["ru"], ru_basis)):
            for c, value in enumerate([country, row["year"], row["world"], caption, row["count"]], 1):
                _fdi_put(sheet, n, c, value, fmt=cash if c == 3 else None, wrap=c in (1, 4))
            sheet.row_dimensions[n].height = 40
        for i, position in enumerate(row["top"]):
            col = 6 + i * 3
            for sheet, name in ((fdi, position["name"]), (summary, position["ru"])):
                _fdi_put(sheet, n, col, name, wrap=True)
                _fdi_put(sheet, n, col + 1, position["amount"], fmt=cash)
            if position["share"] is not None:
                amount_cell = get_column_letter(col + 1) + str(n)
                cell = fdi.cell(n, col + 2, f'=IF($C{n}>0,ROUND({amount_cell}/$C{n}*100,3),"")')
                cell.number_format = displayed_share
                cell.alignment = _FDI_CENTER
                fdi_cache[cell.coordinate] = position["share"]
                _fdi_put(summary, n, col + 2, position["share"], fmt=displayed_share)
        srow = n + 11
        info = [row["ru"], row["code"], row["year"], basis, None, row["unspecified"], row["negative"],
                row["url"], row["retrieved_utc"], row["notes"]]
        for col, value in enumerate(info, 1):
            cell = _fdi_put(sources, srow, col, value, fmt=cash if col == 6 else None, wrap=col in (8, 10))
            if col == 8 and value:
                cell.hyperlink = value
                cell.style = "Hyperlink"
                cell.alignment = Alignment(wrap_text=True, vertical="center")
        sources.row_dimensions[srow].height = 46
        if row["others"] is not None:
            refs = ",".join(f"'fdi'!{letter}{n}" for letter in ("H", "K", "N", "Q", "T"))
            cell = sources.cell(srow, 5, f'=IF(\'fdi\'!$C{n}>0,100-SUM({refs}),"")')
            cell.number_format = displayed_share
            cell.alignment = _FDI_CENTER
            source_cache[cell.coordinate] = row["others"]
    raw_row = 1
    for result in dataset["results"]:
        for record in result["records"]:
            code = record["COUNTERPART_COUNTRY"]
            values = [result["code"], result["basis"], record.get("INDICATOR"), code, dataset["names"].get(code, code),
                      _fdi_counterpart_type(code), record.get("FREQUENCY"), result["year"], _fdi_decimal(record.get("OBS_VALUE")),
                      record.get("SCALE"), record.get("DERIVATION_TYPE"), record.get("OBS_STATUS") or record.get("STATUS")]
            raw_row += 1
            for col, value in enumerate(values, 1):
                _fdi_put(raw, raw_row, col, value, fmt=cash if col == 9 else None)
    for sheet, region in ((fdi, f"A1:T{len(rows)+1}"), (summary, f"A1:T{len(rows)+1}"),
                          (sources, f"A12:J{12+len(rows)}"), (raw, f"A1:L{raw_row}")):
        sheet.auto_filter.ref = region
    if missing:
        gaps = book.create_sheet("Нет данных")
        gaps.append(["ISO-3", "Страна", "Причина"])
        for code, reason in missing.items():
            gaps.append([code, FDI_COUNTRY_LABELS.get(code, (code, code))[1], reason])
        _fdi_header(gaps, 1, ["ISO-3", "Страна", "Причина"], [12, 38, 68], "A2")
    folder = Path(root) / "outputs"
    folder.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    years = sorted({row["year"] for row in rows})
    period = str(years[0]) if len(years) == 1 else f"{years[0]}-{years[-1]}"
    basename = f"ПИИ_{len(rows)}_{period}_{stamp}"
    try:
        with TemporaryDirectory(prefix=".сборка-", dir=folder) as tmp:
            target = folder / f"{basename}.xlsx"
            if target.exists():
                target = folder / f"{basename}_{Path(tmp).name.rsplit('-', 1)[-1]}.xlsx"
            cache = {"xl/worksheets/sheet1.xml": fdi_cache, "xl/worksheets/sheet2.xml": source_cache}
            _fdi_save_formulas(book, tmp, cache, target)
    finally:
        book.close()
    return target


def fdi_dashboard_modules():
    # Только режим дашборда использует общий словарь и транзакцию Excel.
    scripts = Path(__file__).resolve().parents[1]
    if str(scripts) not in sys.path:
        sys.path.insert(0, str(scripts))
    from debt.download_debt import COUNTRY_DICTIONARY, country_name, sheet_country_code, single_writer
    from workbook_update import excel_book, same
    return COUNTRY_DICTIONARY, country_name, sheet_country_code, single_writer, excel_book, same


def fdi_columns(header):
    columns = {}
    for key in FDI_HEADERS:
        if header.count(key) != 1:
            raise ValueError(f"В листе fdi нужен ровно один столбец {key}.")
        columns[key] = header.index(key)
    return columns


def fdi_row_values(item):
    values = [item["name"], item["year"], float(item["world"]),
              {"O": "official_reported", "SCC": "mirror_derived"}[item["basis"]], item["count"]]
    for partner in item["top"]:
        values.extend([partner["name"], float(partner["amount"]),
                       float(partner["share"]) if partner["share"] is not None else None])
    return dict(zip(FDI_HEADERS, values + [None] * (len(FDI_HEADERS) - len(values)), strict=True))


def sync_fdi(path, items):
    from itertools import groupby
    if not items:
        return 0, []
    _, country_name, resolve, _, excel_book, same = fdi_dashboard_modules()
    changed, older = 0, []
    with excel_book(path, "fdi") as (book, write):
        sheet = book.Worksheets("fdi")
        used = sheet.UsedRange
        last = used.Row + used.Rows.Count - 1
        width = used.Column + used.Columns.Count - 1
        headers = list(sheet.Range(sheet.Cells(2, 1), sheet.Cells(2, width)).Value2[0])
        cols = fdi_columns(headers)
        grid = sheet.Range(sheet.Cells(2, 1), sheet.Cells(last, max(cols.values()) + 1))
        old, formulas = grid.Value2, grid.Formula
        ids = {}
        for n, row in enumerate(old[1:], 3):
            name = row[cols["recipient_name"]]
            if not name:
                continue
            code = resolve([name])
            if not code or code in ids:
                raise ValueError(f"Страна в fdi, строка {n}, не распознана однозначно: {name}.")
            ids[code] = n
        for item in items:
            code = item["code"]
            n = ids.get(code)
            existing = n is not None
            if not existing:
                last += 1
                n = last
            row = old[n-2] if existing else [None] * len(headers)
            prior_year = row[cols["year"]]
            if isinstance(prior_year, (int, float)) and prior_year > item["year"]:
                older.append(code)
                continue
            values = fdi_row_values(item)
            values["recipient_name"] = row[cols["recipient_name"]] if existing else country_name(code)
            edits = {}
            derived = []
            for key, value in values.items():
                j = cols[key]
                formula = formulas[n-2][j] if existing else None
                if isinstance(formula, str) and formula.startswith("="):
                    if not key.endswith("_share_pct"):
                        if same(row[j], value):
                            continue
                        raise ValueError(f"Запись прервана: fdi!{get_column_letter(j+1)}{n} содержит формулу.")
                    # Оставляем собственную формулу Excel при смене сумм.
                    derived.append((key, j, value))
                elif not same(row[j], value):
                    edits[j] = value
            for _, run in groupby(enumerate(sorted(edits)), lambda pair: pair[1]-pair[0]):
                columns = [col for _, col in run]
                area = sheet.Range(sheet.Cells(n, columns[0]+1), sheet.Cells(n, columns[-1]+1))
                batch = tuple(edits[col] for col in columns)
                write(area, "Value2", batch[0] if len(batch)==1 else (batch,))
            dirty = bool(edits)
            if derived:
                area = sheet.Range(sheet.Cells(n, 1), sheet.Cells(n, max(cols.values())+1))
                if dirty:
                    area.Calculate()
                for key, j, value in derived:
                    if same(sheet.Cells(n, j+1).Value2, value):
                        continue
                    # Старая формула без проверки знаменателя даёт ошибку при нулевом итоге.
                    amount = get_column_letter(cols[key.replace("_share_pct", "_usd_mn")]+1) + str(n)
                    total = "$" + get_column_letter(cols["total_inward_usd_mn"]+1) + str(n)
                    if value is not None:
                        raise ValueError(f"Доля МВФ расходится с формулой fdi!{get_column_letter(j+1)}{n}.")
                    write(sheet.Cells(n, j+1), "Formula", f'=IF(OR({amount}="",{total}<=0),"",ROUND({amount}/{total}*100,3))')
                    dirty = True
            if dirty:
                area = sheet.Range(sheet.Cells(n, 1), sheet.Cells(n, max(cols.values())+1))
                area.Calculate()
                actual = area.Value2[0]
                if any(not same(actual[cols[k]], v) for k,v in values.items()):
                    raise ValueError(f"Проверка записанной строки fdi для {code} не пройдена.")
                changed += 1
    return changed, older


def read_fdi_dashboard(path, root):
    from openpyxl import load_workbook
    _, _, resolve, _, _, _ = fdi_dashboard_modules()
    labels = {name: ru for name, ru in FDI_COUNTRY_LABELS.values()}
    cache = root / ".imf-dip-cache"
    latest = _dip_read(cache / "latest.json") or {}
    if latest.get("version"):
        meta = _dip_read(cache / latest["version"] / "metadata.json") or {}
        labels.update({name: FDI_COUNTRY_LABELS[code][1] for code,name in meta.get("names", {}).items()
                       if code in FDI_COUNTRY_LABELS})
    book = load_workbook(path, read_only=True, data_only=True)
    try:
        stream = book["fdi"].iter_rows(min_row=2, values_only=True)
        cols = fdi_columns(next(stream))
        result = []
        seen = set()
        for row in stream:
            if row[cols["year"]] is None or row[cols["total_inward_usd_mn"]] is None:
                continue
            code = resolve([row[cols["recipient_name"]]])
            if not code or code in seen:
                raise ValueError("Неоднозначная строка страны на листе fdi.")
            seen.add(code)
            rec = {key:row[col] for key,col in cols.items()}
            partners = []
            for i in range(1,6):
                name = rec[f"investor_{i}"]
                partners.append(dict(name=name, ru=labels.get(name, name), amount=rec[f"investor_{i}_usd_mn"],
                                     share=rec[f"investor_{i}_share_pct"]))
            result.append(dict(code=code, year=rec["year"], total=rec["total_inward_usd_mn"],
                               basis=rec["total_basis"], count=rec["investors_reported"], partners=partners))
        return result
    finally:
        book.close()


def refresh_fdi_dashboard(root, book, country=None, resume=False):
    dictionary, _, _, single_writer, _, _ = fdi_dashboard_modules()
    if country is not None and country not in dictionary:
        raise ValueError("Страны нет в словаре дашборда.")
    if not book.is_file():
        raise FileNotFoundError(book)
    scope = [country] if country else list(dictionary)
    year = date.today().year
    cache = root / ".imf-dip-cache"
    control = cache / "dashboard"
    key = country or "all"
    checkpoint = control / (key + ".json")
    stop_file = control / (key + ".stop")

    def report(message):
        print("PROGRESS " + message, flush=True)

    with single_writer(control):
        meta = _dip_metadata(cache, offline=False, force=True, status=report)
        version, names = meta["version"], meta["names"]
        _dip_save(cache / "latest.json", {"version":version})
        state = _dip_read(checkpoint) if resume else None
        if not state or (state["version"],state["year"],state["scope"]) != (version,year,scope):
            state = {"version":version, "year":year, "scope":scope, "results":[], "missing":{}, "done":0}
        _dip_save(checkpoint, state)

        def stopped():
            if stop_file.exists():
                print("PAUSED Загрузка ПИИ остановлена. Проверено стран: " + str(state["done"]) + ".", flush=True)
                return True
            return False

        for start in range(state["done"], len(scope), 12):
            if stopped():
                return
            group = scope[start:start+12]
            lookup = {}
            for iso in group:
                dip = next((v for v in (iso, dictionary[iso]["imf_code"]) if v in names), None)
                if dip:
                    if dip in lookup:
                        raise ValueError(f"Повтор кода МВФ {dip} в словаре стран.")
                    lookup[dip] = iso
                else:
                    state["missing"][iso] = "Страна отсутствует в справочнике IMF DIP."
            if lookup:
                def progress(message):
                    report(f"{start}/{len(scope)} · {message}")
                def check_release(release):
                    if "release" in state and state["release"] != release:
                        raise RuntimeError("Выпуск МВФ изменился. Нажмите «Обновить», чтобы загрузить единый выпуск.")
                    state["release"] = release
                rows, _ = _dip_results_for_group(cache, list(lookup), year, False, True, version, progress,
                                                 allow_missing=True, check_release=check_release)
                state["results"].extend(rows.values())
                for dip, iso in lookup.items():
                    if dip not in rows:
                        state["missing"][iso] = "МВФ не опубликовал мировой итог."
            state["done"] = start + len(group)
            _dip_save(checkpoint, state)
            report(f'Проверено стран: {state["done"]} из {len(scope)}.')
        if stopped():
            return
        dataset = {"version":version, "names":names, "results":state["results"], "offline":False}
        items = prepare_fdi_rows(dataset)
        by_dip = {next((v for v in (iso, dictionary[iso]["imf_code"]) if v in names), iso):iso for iso in scope}
        for item in items:
            item["code"] = by_dip[item["code"]]
        report("Сравниваю данные МВФ с листом fdi.")
        changed, older = sync_fdi(book, items)
        if not country and items:
            folder = root / "outputs"
            folder.mkdir(exist_ok=True)
            with TemporaryDirectory(dir=folder) as temp:
                output = write_fdi_workbook(Path(temp), items, dataset, missing=state["missing"])
                os.replace(output, folder / "ПИИ_все_страны.xlsx")
        checkpoint.unlink(missing_ok=True)
        stop_file.unlink(missing_ok=True)
        print(f'ПИИ · проверено {len(scope)}, с данными {len(items)}, обновлено строк {changed}, '
              f'без публикации {len(state["missing"])}, сохранено более новых строк {len(older)}.', flush=True)


def run_export(root, selected, year, exact_year, force, offline, phase, note):
    dataset = rows = output = None
    with phase("Данные МВФ", len(selected)) as progress:
        dataset = fetch_dip(root, selected, year, exact_year=exact_year, force=force, offline=offline, progress=progress)
    for item in dataset["results"]:
        basis = "отчёт страны" if item["basis"] == "O" else "зеркальные данные"
        note(f'{item["code"]} · {item["year"]} · {basis}')

    if dataset is None:
        raise RuntimeError("Сначала выполни блок загрузки данных МВФ.")
    rows = prepare_fdi_rows(dataset)
    note(f"Подготовлено стран: {len(rows)}.")

    if rows is None:
        raise RuntimeError("Сначала выполни блок расчёта топ-5.")
    output = write_fdi_workbook(root, rows, dataset)
    note("Excel сохранён.")

    return output


def main(argv=None):
    from contextlib import contextmanager
    for stream in (sys.stdout, sys.stderr):
        if not stream.isatty() and hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="Накопленные входящие ПИИ и пять крупнейших инвесторов по данным МВФ.")
    parser.add_argument("--countries", nargs="+", default=COUNTRIES, metavar="ISO3", help="Страны-получатели через пробел.")
    parser.add_argument("--year", type=int, default=YEAR, help="Год или верхняя граница периода.")
    parser.add_argument("--exact-year", action=argparse.BooleanOptionalAction, default=EXACT_YEAR, help="Только указанный год.")
    parser.add_argument("--force", action=argparse.BooleanOptionalAction, default=FORCE_DOWNLOAD, help="Повторно скачать данные.")
    parser.add_argument("--offline", action=argparse.BooleanOptionalAction, default=OFFLINE, help="Собрать книгу из локального кэша.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dashboard", type=Path, help="Сверить данные МВФ и обновить лист fdi.")
    mode.add_argument("--read-dashboard", type=Path, help="Прочитать сохранённый лист fdi для дашборда.")
    parser.add_argument("--country", metavar="ISO3", help="Одна страна в режиме дашборда.")
    parser.add_argument("--resume", action="store_true", help="Продолжить прерванное обновление ПИИ.")
    args = parser.parse_args(argv)
    root = Path(__file__).resolve().parent
    if args.read_dashboard:
        print(json.dumps(read_fdi_dashboard(args.read_dashboard.resolve(strict=True), root), ensure_ascii=False, allow_nan=False))
        return
    if args.dashboard:
        refresh_fdi_dashboard(root, args.dashboard.resolve(strict=True), args.country, args.resume)
        return
    if args.country or args.resume:
        parser.error("--country и --resume используются с --dashboard.")
    try:
        selected = validate_fdi_settings(args.countries, args.year, args.exact_year, args.force, args.offline)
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
