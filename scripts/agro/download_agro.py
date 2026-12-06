# -*- coding: utf-8 -*-
# Создан из ноутбука сельского хозяйства (FAOSTAT). Для изменений откройте .ipynb.


COUNTRIES = "ALL"
YEAR = 2023
SOURCE_ZIP = "faostat_sources.zip"
REFRESH_SOURCES = False


import argparse
import sys
from datetime import date
from pathlib import Path

# Для новой страны можно указать её трёхзначный код ООН и подпись: "404=Kenya".
COUNTRIES_BY_ISO = {
    "DEU": ("276", "Germany"), "ITA": ("380", "Italy"), "GBR": ("826", "United Kingdom"),
    "FRA": ("250", "France"), "CAN": ("124", "Canada"), "AUS": ("036", "Australia"),
    "ARG": ("032", "Argentina"), "BRN": ("096", "Brunei Darussalam"), "VNM": ("704", "Viet Nam"),
    "IDN": ("360", "Indonesia"), "CHN": ("156", "China"), "MYS": ("458", "Malaysia"),
    "SGP": ("702", "Singapore"), "THA": ("764", "Thailand"), "PHL": ("608", "Philippines"),
    "USA": ("840", "United States"), "KOR": ("410", "Korea, Rep."), "JPN": ("392", "Japan"),
    "MEX": ("484", "Mexico"), "BRA": ("076", "Brazil"), "IND": ("356", "India"),
    "SAU": ("682", "Saudi Arabia"), "TUR": ("792", "Türkiye, Republic of"), "ZAF": ("710", "South Africa"),
}


def select_countries(codes, year):
    if type(year) is not int or not 2010 <= year <= date.today().year:
        raise ValueError(f"Укажите целый год от 2010 до {date.today().year}.")
    if isinstance(codes, str) and codes.strip().upper() == "ALL":
        return None
    if isinstance(codes, (list, tuple)) and len(codes) == 1 and str(codes[0]).strip().upper() == "ALL":
        return None
    if isinstance(codes, str) or not codes:
        raise ValueError("В COUNTRIES укажите ALL или список стран.")
    selected = []
    for token in codes:
        text = str(token).strip()
        if text.upper() in COUNTRIES_BY_ISO:
            entry = COUNTRIES_BY_ISO[text.upper()]
        else:
            m49, separator, label = text.partition("=")
            if not (separator and len(m49) == 3 and m49.isascii() and m49.isdigit() and label.strip()
                    and m49 not in ("001", "002")):
                raise ValueError(f"Для страны {text!r} задайте известный ISO3 либо код и название, например 404=Kenya.")
            entry = m49, label.strip()
        selected.append(entry)
    if len({code for code, _ in selected}) != len(selected):
        raise ValueError("Список стран содержит повторяющийся код.")
    return selected


import csv
import io
import json
import os
import shutil
import tempfile
import time
import urllib.request
import zipfile
from contextlib import contextmanager
from pathlib import Path

try:
    from tqdm.auto import tqdm as _fao_tqdm
except ImportError:
    _fao_tqdm = None


FAOSTAT_CATALOG = "https://bulks-faostat.fao.org/production/datasets_E.json"
FAOSTAT_ORIGINAL_URLS = {
    "SCL": "https://bulks-faostat.fao.org/production/SUA_Crops_Livestock_E_All_Data_(Normalized).zip",
    "FBS": "https://bulks-faostat.fao.org/production/FoodBalanceSheets_E_All_Data_(Normalized).zip",
}


@contextmanager
def _fao_progress(total, desc, enabled):
    """tqdm в Jupyter или терминале, текстовый ход чтения при отсутствии пакета."""
    if _fao_tqdm is not None:
        with _fao_tqdm(total=total, desc=desc, unit="Б", unit_scale=True, disable=not enabled) as bar:
            yield bar
        return

    class TextProgress:
        n = 0
        milestone = 0

        def update(self, increment):
            self.n += increment
            if enabled and total:
                percent = self.n * 100 // total
                if percent >= self.milestone + 10:
                    self.milestone = (percent // 10) * 10
                    print(f"{desc}: {self.milestone}%", flush=True)

    if enabled:
        print(desc, flush=True)
    yield TextProgress()


def _fao_open(url):
    request = urllib.request.Request(url, headers={"User-Agent": "FAOSTAT agriculture workbook/1.0"})
    return urllib.request.urlopen(request, timeout=90)


def _fao_bulk_urls():
    try:
        with _fao_open(FAOSTAT_CATALOG) as response:
            catalog = json.load(response)["Datasets"]["Dataset"]
    except (OSError, ValueError, KeyError):
        # Сам архив может быть доступен даже при временной недоступности каталога.
        return dict(FAOSTAT_ORIGINAL_URLS)
    urls = dict(FAOSTAT_ORIGINAL_URLS)
    for entry in catalog:
        code = entry.get("DatasetCode")
        if code in urls and entry.get("FileLocation"):
            urls[code] = entry["FileLocation"]
    return urls


def _fao_csv_entry(archive):
    candidates = [
        entry for entry in archive.infolist()
        if "All_Data" in entry.filename and entry.filename.lower().endswith(".csv")
    ]
    if len(candidates) != 1:
        raise ValueError("В исходном архиве ожидался один CSV с пометкой All_Data.")
    return candidates[0]


def _download_fao_archive(code, url, destination, progress):
    for attempt in range(3):
        try:
            with _fao_open(url) as response, destination.open("wb") as out:
                size = response.headers.get("Content-Length")
                with _fao_progress(int(size) if size else None, f"Скачивание {code}", progress) as bar:
                    while block := response.read(1024 * 1024):
                        out.write(block)
                        bar.update(len(block))
            with zipfile.ZipFile(destination) as archive:
                _fao_csv_entry(archive)
                broken = archive.testzip()
                if broken:
                    raise zipfile.BadZipFile(f"{code}: повреждён {broken}")
            return
        except (OSError, EOFError, zipfile.BadZipFile):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def ensure_sources(source_zip, refresh=False, progress=True):
    """Вернуть локальный комплект исходников, при необходимости скачать обе базы ФАО."""
    source_zip = Path(source_zip)
    if source_zip.exists() and not refresh:
        with zipfile.ZipFile(source_zip) as bundle:
            if sorted(bundle.namelist()) != ["FBS.zip", "SCL.zip"]:
                raise ValueError(f"В {source_zip} ожидаются два файла: SCL.zip и FBS.zip.")
        return source_zip

    source_zip.parent.mkdir(parents=True, exist_ok=True)
    urls = _fao_bulk_urls()
    # Временный комплект рядом с целевым позволяет заменить его атомарно.
    with tempfile.TemporaryDirectory(dir=source_zip.parent) as temp:
        temp_dir = Path(temp)
        bundle_path = temp_dir / "bundle.zip"
        with zipfile.ZipFile(bundle_path, "w", compression=zipfile.ZIP_STORED) as bundle:
            for code, url in urls.items():
                original = temp_dir / f"{code}.zip"
                _download_fao_archive(code, url, original, progress)
                bundle.write(original, arcname=original.name)
        os.replace(bundle_path, source_zip)
    return source_zip


# Коды Item Code из прежнего перечня 132 первичных культур FAOSTAT SCL.
# Европейские страны и страны других регионов рассчитываются по одному перечню.
from decimal import Decimal


CROP_NAMES_BY_CODE = {
    "15": "Wheat",
    "27": "Rice",
    "44": "Barley",
    "56": "Maize (corn)",
    "71": "Rye",
    "75": "Oats",
    "79": "Millet",
    "83": "Sorghum",
    "89": "Buckwheat",
    "94": "Fonio",
    "97": "Triticale",
    "101": "Canary seed",
    "108": "Cereals n.e.c.",
    "116": "Potatoes",
    "122": "Sweet potatoes",
    "125": "Cassava, fresh",
    "135": "Yautia",
    "136": "Taro",
    "137": "Yams",
    "149": "Edible roots and tubers with high starch or inulin content, n.e.c., fresh",
    "156": "Sugar cane",
    "157": "Sugar beet",
    "176": "Beans, dry",
    "181": "Broad beans and horse beans, dry",
    "187": "Peas, dry",
    "191": "Chick peas, dry",
    "195": "Cow peas, dry",
    "197": "Pigeon peas, dry",
    "201": "Lentils, dry",
    "203": "Bambara beans, dry",
    "205": "Vetches",
    "210": "Lupins",
    "211": "Other pulses n.e.c.",
    "216": "Brazil nuts, in shell",
    "217": "Cashew nuts, in shell",
    "220": "Chestnuts, in shell",
    "221": "Almonds, in shell",
    "222": "Walnuts, in shell",
    "223": "Pistachios, in shell",
    "224": "Kola nuts",
    "225": "Hazelnuts, in shell",
    "234": "Other nuts (excluding wild edible nuts and groundnuts), in shell, n.e.c.",
    "236": "Soya beans",
    "242": "Groundnuts, excluding shelled",
    "249": "Coconuts, in shell",
    "254": "Oil palm fruit",
    "260": "Olives",
    "263": "Karite nuts (sheanuts)",
    "265": "Castor oil seeds",
    "267": "Sunflower seed",
    "270": "Rape or colza seed",
    "275": "Tung nuts",
    "280": "Safflower seed",
    "289": "Sesame seed",
    "292": "Mustard seed",
    "299": "Melonseed",
    "333": "Linseed",
    "339": "Other oil seeds, n.e.c.",
    "358": "Cabbages",
    "366": "Artichokes",
    "367": "Asparagus",
    "372": "Lettuce and chicory",
    "373": "Spinach",
    "378": "Cassava leaves",
    "388": "Tomatoes",
    "393": "Cauliflowers and broccoli",
    "394": "Pumpkins, squash and gourds",
    "397": "Cucumbers and gherkins",
    "399": "Eggplants (aubergines)",
    "401": "Chillies and peppers, green (Capsicum spp. and Pimenta spp.)",
    "402": "Onions and shallots, green",
    "403": "Onions and shallots, dry (excluding dehydrated)",
    "406": "Green garlic",
    "407": "Leeks and other alliaceous vegetables",
    "414": "Other beans, green",
    "417": "Peas, green",
    "420": "Broad beans and horse beans, green",
    "423": "String beans",
    "426": "Carrots and turnips",
    "430": "Okra",
    "446": "Green corn (maize)",
    "449": "Mushrooms and truffles",
    "459": "Chicory roots",
    "461": "Locust beans (carobs)",
    "463": "Other vegetables, fresh n.e.c.",
    "486": "Bananas",
    "489": "Plantains and cooking bananas",
    "490": "Oranges",
    "495": "Tangerines, mandarins, clementines",
    "497": "Lemons and limes",
    "507": "Pomelos and grapefruits",
    "512": "Other citrus fruit, n.e.c.",
    "515": "Apples",
    "521": "Pears",
    "523": "Quinces",
    "526": "Apricots",
    "531": "Cherries",
    "534": "Peaches and nectarines",
    "536": "Plums and sloes",
    "541": "Other stone fruits",
    "544": "Strawberries",
    "547": "Raspberries",
    "550": "Currants",
    "552": "Blueberries",
    "554": "Cranberries",
    "558": "Other berries and fruits of the genus vaccinium n.e.c.",
    "560": "Grapes",
    "567": "Watermelons",
    "568": "Cantaloupes and other melons",
    "569": "Figs",
    "571": "Mangoes, guavas and mangosteens",
    "572": "Avocados",
    "574": "Pineapples",
    "577": "Dates",
    "591": "Cashewapple",
    "592": "Kiwi fruit",
    "600": "Papayas",
    "603": "Other tropical fruits, n.e.c.",
    "619": "Other fruits, n.e.c.",
    "656": "Coffee, green",
    "661": "Cocoa beans",
    "667": "Tea leaves",
    "671": "Maté leaves",
    "687": "Pepper (Piper spp.), raw",
    "689": "Chillies and peppers, dry (Capsicum spp., Pimenta spp.), raw",
    "692": "Vanilla, raw",
    "693": "Cinnamon and cinnamon-tree flowers, raw",
    "698": "Cloves (whole stems), raw",
    "702": "Nutmeg, mace, cardamoms, raw",
    "711": "Anise, badian, coriander, cumin, caraway, fennel and juniper berries, raw",
    "720": "Ginger, raw",
    "723": "Other stimulant, spice and aromatic crops, n.e.c.",
}

# Краткие подписи к отдельным продуктам Food Balances. Коды 29xx обозначают агрегаты.
FOOD_NAMES_BY_CODE = {
    "2511": "Пшеница", "2513": "Ячмень", "2514": "Кукуруза", "2515": "Рожь",
    "2516": "Овёс", "2517": "Просо", "2518": "Сорго", "2520": "Прочие зерновые",
    "2531": "Картофель", "2532": "Маниок", "2533": "Батат", "2534": "Прочие корнеплоды",
    "2535": "Ямс", "2536": "Сахарный тростник", "2537": "Сахарная свёкла",
    "2541": "Нецентрифугированный сахар", "2542": "Сахар", "2543": "Другие подсластители",
    "2546": "Фасоль", "2547": "Горох", "2549": "Бобовые", "2551": "Орехи",
    "2552": "Арахис", "2555": "Соевые бобы", "2557": "Семена подсолнечника",
    "2558": "Рапс и семена горчицы", "2559": "Семена хлопчатника", "2560": "Кокосы",
    "2561": "Кунжут", "2563": "Оливки", "2570": "Прочие масличные культуры",
    "2571": "Соевое масло", "2572": "Арахисовое масло", "2573": "Подсолнечное масло",
    "2574": "Рапсовое и горчичное масло", "2575": "Хлопковое масло", "2576": "Пальмоядровое масло",
    "2577": "Пальмовое масло", "2578": "Кокосовое масло", "2579": "Кунжутное масло",
    "2580": "Оливковое масло", "2581": "Масло рисовых отрубей", "2582": "Кукурузное масло",
    "2586": "Прочие растительные масла", "2601": "Томаты", "2602": "Репчатый лук",
    "2605": "Овощи", "2611": "Апельсины и мандарины", "2612": "Лимоны, лаймы и продукты из них",
    "2613": "Грейпфруты", "2614": "Прочие цитрусовые", "2615": "Бананы",
    "2616": "Плантаны", "2617": "Яблоки", "2618": "Ананасы", "2619": "Финики",
    "2620": "Виноград и продукты из него, кроме вина", "2625": "Прочие фрукты",
    "2630": "Кофе", "2633": "Какао-бобы и какао-продукты", "2635": "Чай и мате",
    "2640": "Перец горошком", "2641": "Стручковый перец", "2642": "Гвоздика",
    "2645": "Специи без перца, чили и гвоздики", "2655": "Вино", "2656": "Пиво", "2657": "Напитки брожения",
    "2658": "Алкогольные напитки", "2680": "Детское питание", "2731": "Говядина",
    "2732": "Баранина и козлятина", "2733": "Свинина", "2734": "Мясо птицы", "2735": "Прочее мясо",
    "2736": "Пищевые субпродукты", "2737": "Животные жиры", "2740": "Сливочное и топленое масло",
    "2743": "Сливки", "2744": "Яйца", "2745": "Мёд", "2761": "Пресноводная рыба",
    "2762": "Донная рыба", "2763": "Пелагическая рыба", "2764": "Прочая морская рыба",
    "2765": "Ракообразные", "2766": "Головоногие моллюски", "2767": "Прочие моллюски",
    "2769": "Прочие водные животные", "2775": "Водные растения", "2781": "Рыбий жир",
    "2782": "Жир печени рыб", "2807": "Рис", "2848": "Молоко и молочные продукты",
    "2899": "Прочие пищевые продукты",
}

CROP_ELEMENTS = {
    "5510": "production_value", "5910": "export_value", "5023": "processed_value",
    "5610": "import_value", "5071": "stock_value",
}
AGRO_HEADERS = ["country"]
for _rank in range(1, 5):
    AGRO_HEADERS.extend(f"top_{_rank}_{field}" for field in
                        ("production_value", "production_name", "export_value",
                         "processed_value", "import_value", "stock_value"))
AGRO_HEADERS += [f"others_{field}" for field in CROP_ELEMENTS.values()] + ["agro_year", "data_status"]
FOOD_VALUE_FIELDS = ["top_1_food_value", "top_2_food_value", "top_3_food_Value",
                     "top_4_food_value", "top_5_food_value", "top_6_food_value"]
FOOD_HEADERS = (["country"] + [f"top_{rank}_food_name_ru" for rank in range(1, 7)]
                + FOOD_VALUE_FIELDS + ["total", "world_total", "food_year", "food_comment",
                                       "food_comment_brief", "", "Источник", "source_flag", "data_status"])


def _country_directory(archive):
    """Прочитать справочник стран и территорий из архива одного набора."""
    entries = [entry for entry in archive.namelist() if entry.lower().endswith("_areacodes.csv")]
    if len(entries) != 1:
        raise ValueError("В архиве FAOSTAT ожидался один справочник AreaCodes.")
    directory = {}
    with archive.open(entries[0]) as raw, io.TextIOWrapper(raw, encoding="utf-8-sig", newline="") as text:
        reader = csv.reader(text)
        fields = [name.strip() for name in next(reader)]
        fao_pos, m49_pos, name_pos = (fields.index(key) for key in ("Area Code", "M49 Code", "Area"))
        for row in reader:
            if not row:
                continue
            fao = int(row[fao_pos])
            m49 = row[m49_pos].strip("' ").zfill(3)
            # Региональные группы, мировой итог и составной итог ФАО «China».
            if fao >= 5000 or m49 == "159":
                continue
            name = row[name_pos].strip().replace("; ", ", ")
            previous = directory.setdefault(m49, name)
            if previous != name:
                raise ValueError(f"Разные подписи для кода M49 {m49} в справочнике FAOSTAT.")
    return directory


def _read_country_observations(archive, domain, targets, year, progress):
    """За один проход по CSV собрать наблюдения для расчёта выбранных показателей."""
    index = {}
    entry = _fao_csv_entry(archive)
    with archive.open(entry) as raw, io.TextIOWrapper(raw, encoding="utf-8-sig", newline="") as text:
        reader = csv.reader(text)
        fields = [name.strip() for name in next(reader)]
        year_at, m49_at, item_at, el_at, unit_at, value_at, flag_at = (
            fields.index(key) for key in ("Year", "Area Code (M49)", "Item Code", "Element Code", "Unit", "Value", "Flag")
        )
        crop_balance = domain == "SCL"
        cpc_at = fields.index("Item Code (CPC)") if crop_balance else None
        with _fao_progress(entry.file_size, f"Чтение {domain}", progress) as bar:
            for row_number, row in enumerate(reader):
                if progress and row_number % 50000 == 0:
                    bar.update(raw.tell() - bar.n)
                if not row or row[year_at] != year:
                    continue
                area = row[m49_at].strip("' ").zfill(3)
                if area not in targets:
                    continue
                item, element = row[item_at], row[el_at]
                if crop_balance:
                    if (item not in CROP_NAMES_BY_CODE or element not in CROP_ELEMENTS
                            or row[unit_at] != "t" or not row[cpc_at].lstrip("'").startswith("01")):
                        continue
                elif (element != "664" or row[unit_at] != "kcal/cap/d"
                      or (item != "2901" and (area == "001" or int(item) >= 2900))):
                    continue
                elements = index.setdefault(area, {}).setdefault(item, {})
                if element in elements:
                    raise ValueError(f"Повтор наблюдения {domain}: {area}/{item}/{element}/{year}")
                value_text = row[value_at].strip()
                value = Decimal(value_text) if value_text else None
                if value is not None and not value.is_finite():
                    raise ValueError(f"Некорректное значение {domain}: {area}/{item}/{element} = {value_text}")
                elements[element] = (value, row[flag_at] or None)
            if progress:
                bar.update(entry.file_size - bar.n)
    return index


def read_source_indexes(source_zip, countries, year, progress=True):
    """Вернуть подписи и два индекса. None выбирает все страны из справочников ZIP."""
    selected = None if countries is None else dict(countries)
    available = {}
    indexes = {}
    with zipfile.ZipFile(source_zip) as bundle:
        for domain in ("SCL", "FBS"):
            # Во временный файл переносится только вложенный ZIP; большой CSV читается потоком.
            with tempfile.TemporaryFile() as local:
                with bundle.open(f"{domain}.zip") as inner:
                    shutil.copyfileobj(inner, local, length=1024 * 1024)
                local.seek(0)
                with zipfile.ZipFile(local) as archive:
                    directory = _country_directory(archive)
                    for area, name in directory.items():
                        available.setdefault(area, name)
                    targets = set(directory if selected is None else selected)
                    if domain == "FBS":
                        targets.add("001")
                    indexes[domain] = _read_country_observations(archive, domain, targets, str(year), progress)
    if selected is None:
        # Сохраняем подписи прежних выгрузок для сопоставления с шаблоном.
        display_names = {area: label for area, label in COUNTRIES_BY_ISO.values()}
        display_names["156"] = "China, mainland"
        entries = [(area, display_names.get(area, label)) for area, label in available.items()]
        selected = dict(sorted(entries, key=lambda entry: (entry[1].casefold(), entry[0])))
    if not selected or not (indexes["SCL"] or indexes["FBS"]):
        raise ValueError(f"В архивах нет данных для выбранной выгрузки за {year} год.")
    return selected, indexes["SCL"], indexes["FBS"]


def observed_sum(values):
    """Суммирует опубликованные значения; при полном отсутствии наблюдений возвращает None."""
    observed = [value for value in values if value is not None]
    return sum(observed) if observed else None


def agro_record(country_name, crops, year):
    row = dict.fromkeys(AGRO_HEADERS)
    row["country"] = country_name
    row["data_status"] = f"В SCL нет данных по 132 культурам за {year} год"
    if not crops or not any(value is not None for data in crops.values() for value, _ in data.values()):
        return row

    values = {crop: {element: observation[0] for element, observation in data.items()}
              for crop, data in crops.items()}
    produced = [crop for crop, data in values.items() if (data.get("5510") or 0) > 0]
    leading = sorted(produced, key=lambda crop: (-values[crop]["5510"], int(crop)))[:4]
    others = values.keys() - set(leading)
    for rank, crop in enumerate(leading, start=1):
        row[f"top_{rank}_production_name"] = CROP_NAMES_BY_CODE[crop]
        for element, field in CROP_ELEMENTS.items():
            row[f"top_{rank}_{field}"] = values[crop].get(element)
    for element, field in CROP_ELEMENTS.items():
        row[f"others_{field}"] = observed_sum(values[crop].get(element) for crop in others)
    row["agro_year"] = int(year)
    row["data_status"] = f"FAOSTAT SCL {year}, тонны"
    if not any(data.get("5510") is not None for data in values.values()):
        row["data_status"] += ". Нет значений производства для расчёта рейтинга"
    return row


def food_record(country_name, items, world_total, year):
    row = dict.fromkeys(FOOD_HEADERS)
    row.update(country=country_name, world_total=world_total)
    official, flag = items.get("2901", {}).get("664", (None, None))
    if official is None:
        row["data_status"] = f"В FBS нет общей калорийности за {year} год"
        return row
    leaves = {code: data["664"][0] for code, data in items.items()
              if int(code) < 2900 and data["664"][0] is not None}
    row.update(total=official, food_year=int(year), source_flag=flag, data_status=f"FAOSTAT FBS {year}, ккал/чел./сутки")
    if not leaves:
        row["data_status"] += ". Нет разбивки по продуктам"
        return row
    positive = [code for code, value in leaves.items() if value > 0]
    leading = sorted(positive, key=lambda code: (-leaves[code], int(code)))[:5]
    for rank, code in enumerate(leading, start=1):
        if code not in FOOD_NAMES_BY_CODE:
            raise ValueError(f"Добавьте в FOOD_NAMES_BY_CODE русский перевод продукта FAOSTAT {code}")
        row[f"top_{rank}_food_name_ru"] = FOOD_NAMES_BY_CODE[code]
        row[FOOD_VALUE_FIELDS[rank - 1]] = leaves[code]
    row["top_6_food_name_ru"] = "Прочее"
    row[FOOD_VALUE_FIELDS[5]] = official - sum(leaves[code] for code in leading)
    if row[FOOD_VALUE_FIELDS[5]] < 0:
        raise ValueError(f"{country_name}: сумма пяти продуктов превышает общий показатель FBS")
    return row


from datetime import datetime
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter


def write_workbook(output_dir, agro_rows, food_rows, year):
    """Сохранить два листа с числовыми ячейками и заголовками для шаблона."""
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    target = output_dir / f"Сельское_хозяйство_{len(agro_rows)}_{year}_{stamp}.xlsx"
    workbook = Workbook()
    workbook.remove(workbook.active)
    specs = [
        ("agro", AGRO_HEADERS, agro_rows, "SCL", "285647"),
        ("food", FOOD_HEADERS, food_rows, "FBS", "285869"),
    ]
    for title, headers, records, domain, color in specs:
        sheet = workbook.create_sheet(title)
        sheet.sheet_properties.pageSetUpPr.fitToPage = True
        sheet.sheet_properties.tabColor = color
        sheet.sheet_view.showGridLines = False
        sheet.freeze_panes = "B2"
        sheet.row_dimensions[1].height = 31
        for j, field in enumerate(headers, 1):
            cell = sheet.cell(1, j, field or None)
            cell.fill = PatternFill("solid", fgColor=color)
            cell.font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
            cell.alignment = Alignment(vertical="center", horizontal="left")
            values = [row.get(field) for row in records]
            lengths = [len(str(v)) for v in values if v is not None]
            width = min(60, max(len(field) + 4, max(lengths, default=0) + 3, 11))
            sheet.column_dimensions[get_column_letter(j)].width = width if field else 4
        for i, record in enumerate(records, 2):
            sheet.row_dimensions[i].height = 29
            for j, field in enumerate(headers, 1):
                value = record.get(field)
                cell = sheet.cell(i, j, value)
                if i % 2 == 0:
                    cell.fill = PatternFill("solid", fgColor="F0F5F3")
                cell.font = Font(name="Calibri", size=11, bold=field in {"country", "total"})
                cell.alignment = Alignment(vertical="center", wrap_text=isinstance(value, str))
                if field.endswith(("_value", "_Value")) or field in {"total", "world_total"}:
                    cell.number_format = '#,##0.00;[Red](#,##0.00);0.00'
                if field == "data_status":
                    cell.hyperlink = f"https://www.fao.org/faostat/en/#data/{domain}"
                    cell.font = Font(name="Calibri", size=11, color="155B76", underline="single")
        sheet.auto_filter.ref = sheet.dimensions
    with tempfile.TemporaryDirectory(dir=output_dir) as temp:
        pending = Path(temp) / "agro_food.xlsx"
        workbook.save(pending)
        workbook.close()
        os.replace(pending, target)
    return target


def run_export(selected, year, source_zip, refresh, output_dir, progress):
    if progress:
        mode = "Скачивание с сайта ФАО" if refresh or not source_zip.exists() else "Чтение локального комплекта"
        print(f"{mode}: {source_zip.name}", flush=True)
    archive = ensure_sources(source_zip, refresh=refresh, progress=progress)
    country_names, scl, fbs = read_source_indexes(archive, selected, year, progress=progress)
    if progress:
        print(f"В выборке {len(country_names)} стран и территорий. Данные за {year} год прочитаны.")

    world = fbs.get("001", {}).get("2901", {}).get("664", (None, None))[0]
    agro_rows = [agro_record(name, scl.get(code, {}), year) for code, name in country_names.items()]
    food_rows = [food_record(name, fbs.get(code, {}), world, year) for code, name in country_names.items()]
    if progress:
        for sheet, rows, year_field in (("agro", agro_rows, "agro_year"), ("food", food_rows, "food_year")):
            missing = [row["country"] for row in rows if row[year_field] is None]
            print(f"{sheet}: с данными {len(rows) - len(missing)} из {len(rows)}.")
            if missing:
                print("Без данных: " + ", ".join(missing))

    output = write_workbook(output_dir, agro_rows, food_rows, year)

    return output


def main():
    parser = argparse.ArgumentParser(description="FAOSTAT: балансы культур и продовольственная калорийность.")
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument("--all-countries", dest="countries", action="store_const", const="ALL",
                           help="Все страны и территории из справочников FAOSTAT.")
    selection.add_argument("--countries", nargs="+", help='Коды ISO3 из справочника либо "404=Kenya".')
    parser.add_argument("--year", type=int, default=YEAR, help="Точный год выгрузки.")
    parser.add_argument("--source-zip", type=Path, default=Path(SOURCE_ZIP), help="Путь к комплекту FAOSTAT.")
    parser.add_argument("--refresh-sources", action=argparse.BooleanOptionalAction, default=REFRESH_SOURCES,
                        help="Загрузить обе базы заново и заменить локальный ZIP.")
    parser.add_argument("--output-dir", type=Path, default=Path("outputs"), help="Папка для Excel.")
    parser.add_argument("--quiet", action="store_true", help="Вывести только путь к готовой книге.")
    parser.set_defaults(countries=COUNTRIES)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    try:
        selected = select_countries(args.countries, args.year)
        output = run_export(selected, args.year, root / args.source_zip, args.refresh_sources,
                            root / args.output_dir, not args.quiet)
    except (ValueError, OSError, zipfile.BadZipFile) as exc:
        parser.exit(1, f"Ошибка: {exc}\n")
    print(output)


if __name__ == "__main__":
    main()
