# -*- coding: utf-8 -*-
# Создан из ноутбука рыболовства FAO FishStat.


COUNTRIES = ["DEU", "ITA", "GBR", "FRA", "CAN", "AUS", "ARG"]
YEAR = 2024
RELEASE = "2026.1.0"
SOURCE_ZIP = "fishstat_sources.zip"
OUTPUT_DIR = "outputs"
REFRESH_SOURCES = False


import base64
import hashlib
import io
import json
import os
import re
import shutil
import tempfile
import time
import urllib.request
import zipfile
import zlib
from contextlib import nullcontext
from pathlib import Path


# FAO публикует релизы по версионным ссылкам. RELEASE в настройках выбирает публикацию.
FISHSTAT_FILES = {
    "capture": ("Capture", "Capture_Quantity.csv"),
    "processed": ("FI_Trade_PP", "TRADE_PP_QUANTITY.csv"),
    "trade": ("FI_Trade", "TRADE_QUANTITY.csv"),
}


def fishstat_urls(release):
    if not isinstance(release, str) or not re.fullmatch(r"[0-9]{4}\.[0-9]+\.[0-9]+", release):
        raise ValueError("Укажите номер выпуска FishStat, например 2026.1.0.")
    return {key: f"https://www.fao.org/fishery/static/Data/{prefix}_{release}.zip"
            for key, (prefix, _) in FISHSTAT_FILES.items()}


def _validate_source_file(path, dataset):
    required = {FISHSTAT_FILES[dataset][1], "CL_FI_COUNTRY_GROUPS.csv",
                "CL_FI_SPECIES_GROUPS.csv" if dataset == "capture" else "CL_FI_COMMODITY_ISSCFC.csv"}
    with zipfile.ZipFile(path) as source:
        available = {Path(name).name for name in source.namelist()}
        missing = sorted(required - available)
        if missing:
            raise ValueError(f"Неполный архив {path.name}. Отсутствуют файлы: {', '.join(missing)}.")
        broken = source.testzip()
        if broken:
            raise zipfile.BadZipFile(f"{path.name}: повреждён {broken}")


def _fish_source_progress(label, size, enabled):
    if enabled:
        try:
            from tqdm.auto import tqdm
            return tqdm(total=size, desc=label, unit="Б", unit_scale=True, mininterval=0.5)
        except ImportError:
            print(label, flush=True)
    return nullcontext(None)


def _download_fish_source(url, target, dataset, progress):
    for attempt in range(3):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "FishStat country workbook/1.0"})
            with urllib.request.urlopen(request, timeout=90) as response, target.open("wb") as out:
                size = response.headers.get("Content-Length")
                total = int(size) if size and size.isdigit() else None
                with _fish_source_progress(target.name, total, progress) as bar:
                    while block := response.read(1024 * 1024):
                        out.write(block)
                        if bar is not None:
                            bar.update(len(block))
            _validate_source_file(target, dataset)
            return
        except (OSError, EOFError, zipfile.BadZipFile, ValueError) as exc:
            if attempt == 2 or getattr(exc, "code", None) == 404:
                raise ValueError(f"Не удалось получить {target.name} из {url}. {exc}") from exc
            time.sleep(2 ** attempt)


def _fish_digest(stream):
    hash_value = hashlib.sha256()
    while block := stream.read(1024 * 1024):
        hash_value.update(block)
    return hash_value.hexdigest()


def _validate_fish_bundle(path, release):
    urls = fishstat_urls(release)
    expected = [url.rsplit("/", 1)[-1] for url in urls.values()] + ["fishstat_labels.json"]
    with zipfile.ZipFile(path) as bundle:
        manifest = json.loads(bundle.read("manifest.json"))
        if manifest["release"] != release:
            raise ValueError(f"В {path.name} выпуск {manifest['release']}, а выбран {release}. "
                             "Для замены включите REFRESH_SOURCES или --refresh.")
        for name in expected:
            with bundle.open(name) as entry:
                if _fish_digest(entry) != manifest["sha256"][name]:
                    raise ValueError(f"В {path.name} не совпала контрольная сумма {name}.")
    return manifest


def _write_fish_bundle(target, directory, release):
    urls = fishstat_urls(release)
    labels = zlib.decompress(base64.b64decode(FISHSTAT_LABELS_B64))
    with tempfile.NamedTemporaryFile(dir=target.parent, prefix=".fishstat-", suffix=".zip", delete=False) as tmp:
        pending = Path(tmp.name)
    try:
        hashes = {"fishstat_labels.json": hashlib.sha256(labels).hexdigest()}
        with zipfile.ZipFile(pending, "w") as bundle:
            for url in urls.values():
                source = directory / url.rsplit("/", 1)[-1]
                with source.open("rb") as stream:
                    hashes[source.name] = _fish_digest(stream)
                bundle.write(source, source.name)
            bundle.writestr("fishstat_labels.json", labels, compress_type=zipfile.ZIP_DEFLATED)
            manifest = {"release": release, "urls": urls, "sha256": hashes}
            bundle.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8"))
        _validate_fish_bundle(pending, release)
        os.replace(pending, target)
    finally:
        pending.unlink(missing_ok=True)


def ensure_fish_sources(source_zip, release, refresh=False, progress=True):
    """Прочитать локальный комплект либо получить три архива и заменить комплект целиком."""
    target = Path(source_zip).expanduser()
    urls = fishstat_urls(release)
    if target.is_file() and not refresh:
        try:
            _validate_fish_bundle(target, release)
        except (KeyError, zipfile.BadZipFile, json.JSONDecodeError) as exc:
            raise ValueError(f"Не удалось проверить {target}. Включите REFRESH_SOURCES или --refresh.") from exc
        if progress:
            print(f"Проверен локальный архив FishStat {release}: {target}", flush=True)
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    if progress:
        print(f"Загрузка трёх официальных архивов ФАО, выпуск {release}.", flush=True)
    with tempfile.TemporaryDirectory(dir=target.parent, prefix=".fishstat-input-") as tmp:
        directory = Path(tmp)
        for dataset, url in urls.items():
            _download_fish_source(url, directory / url.rsplit("/", 1)[-1], dataset, progress)
        _write_fish_bundle(target, directory, release)
    return target


import csv
import io
import json
import math
import re
from collections import Counter, defaultdict
from contextlib import contextmanager, nullcontext
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

try:
    from tqdm.auto import tqdm as fish_tqdm
except ImportError:
    fish_tqdm = None


# В таблицах ФАО вылов измерен в тоннах живого веса, остальные потоки – в тоннах продукции.
FISH_TABLES = (
    ("capture", "Capture", "Capture_Quantity.csv", "COUNTRY.UN_CODE", "SPECIES.ALPHA_3_CODE", None, "Q_tlw", "Вылов"),
    ("processed", "FI_Trade_PP", "TRADE_PP_QUANTITY.csv", "COUNTRY.UN_CODE", "COMMODITY.FAO_CODE",
     "PPRODUCTION_ELEMENT.ALPHA_CODE", "Q_tpw", "Переработка"),
    ("trade", "FI_Trade", "TRADE_QUANTITY.csv", "COUNTRY_REPORTER.UN_CODE", "COMMODITY.FAO_CODE",
     "TRADE_FLOW.ALPHA_CODE", "Q_tpw", "Торговля"),
)
FISH_BRIEF_NAMES = {
    "CHN": "China, People's Republic of", "KOR": "Korea, Republic of", "TUR": "Türkiye, Republic of",
    "USA": "United States", "VNM": "Vietnam", "GBR": "United Kingdom",
}
# В CSV ФАО пропуск иногда имеет техническое значение 0; исходная строка сохраняется целиком.
FISH_MISSING_STATUS = frozenset(("L", "M", "O", "Q"))


def _fish_member(archive, name):
    matches = [member for member in archive.namelist() if PurePosixPath(member).name == name]
    if len(matches) != 1:
        raise ValueError(f"В архиве ожидается один файл {name}. Найдено: {len(matches)}.")
    return matches[0]


@contextmanager
def _fish_dataset(bundle, prefix):
    # Версия в имени трёх архивов может меняться при обновлении.
    pattern = re.compile(re.escape(prefix) + r"_\d+(?:\.\d+)*\.zip", re.I)
    matches = [member for member in bundle.namelist() if pattern.fullmatch(PurePosixPath(member).name)]
    if len(matches) != 1:
        raise ValueError(f"В пакете FishStat ожидается один архив {prefix}_<версия>.zip. Найдено: {len(matches)}.")
    with io.BytesIO(bundle.read(matches[0])) as raw, ZipFile(raw) as nested:
        yield nested


def _fish_lookup(archive, filename, code_field):
    with archive.open(_fish_member(archive, filename)) as raw, io.TextIOWrapper(raw, encoding="utf-8-sig", newline="") as text:
        result = {}
        for row in csv.DictReader(text):
            code = row[code_field]
            if code in result:
                raise ValueError(f"{filename}: повторяется код {code!r}.")
            result[code] = row
        return result


def _fish_select(catalog, requested):
    by_iso = {}
    for row in catalog.values():
        iso = row["ISO3_Code"].strip()
        label = row["Name_En"].strip()
        # ALL – страны и территории с действующим ISO3 в справочнике FishStat.
        # ЕС, исторические записи и неклассифицированный улов Other NEI исключаются.
        if not re.fullmatch("[A-Z]{3}", iso) or iso == "EUR" or "[former" in label.lower():
            continue
        if iso in by_iso:
            raise ValueError(f"Справочник FishStat содержит два действующих соответствия ISO3 {iso}.")
        by_iso[iso] = dict(iso=iso, code=row["UN_Code"], name=FISH_BRIEF_NAMES.get(iso, label),
                           source_name=label, ru=row["Name_Ru"])
    if requested is None:
        selected = ["ALL"]
    else:
        selected = [requested] if isinstance(requested, str) else list(requested)
        selected = [code.strip().upper() for code in selected]
    if selected == ["ALL"]:
        return sorted(by_iso.values(), key=lambda item: item["name"].casefold())
    if not selected or len(set(selected)) != len(selected):
        raise ValueError("Укажите ALL либо непустой список стран с уникальными кодами ISO3.")
    absent = [code for code in selected if code not in by_iso]
    if absent:
        raise ValueError("В перечне FishStat отсутствуют коды: " + ", ".join(absent))
    return [by_iso[code] for code in selected]


def _fish_labels(reference, item, kind, labels):
    if kind == "capture":
        match = labels["species"].get(item)
        if match:
            category, method, family = match
            group = labels["species_groups"][category]
            method_name = labels["species_methods"][method]
            family_name = labels["species_families"][family]
        else:
            group = reference.get("ISSCAAP_Group_Ru") or reference.get("ISSCAAP_Group_En") or reference["Name_En"]
            method_name = "Новый код вида, группа ISSCAAP по справочнику текущего выпуска ФАО"
            family_name = ""
        return dict(name_en=reference["Name_En"], name_ru=reference.get("Name_Ru") or None,
                    scientific=reference.get("Scientific_Name"), family=family_name, method=method_name, group=group)
    name_en = reference["Name_En"]
    match = labels["products"].get(item)
    # Не переносить старое название, если ФАО заново определила код.
    name_ru = trade_group = None
    historical = False
    if match and match[0] == name_en:
        _, name_ru, trade_group, historical = match
    if kind == "processed":
        group = name_ru or name_en
        method = "Товарная категория с сохранением обработки"
    else:
        group = trade_group or name_ru or name_en
        method = "Прежний словарь торговли" if historical else "Дополнение словаря товаров"
    if not name_ru and group == name_en:
        method = "Название ФАО на английском, русский перевод отсутствует"
    return dict(name_en=name_en, name_ru=name_ru, group=group, group_method=method)


def _fish_coverage():
    return dict(rows=0, reported=0, flags=Counter(), estimated_tonnes=0.0, imputed_tonnes=0.0)


def _fish_read_table(archive, spec, labels, country_codes, year, groups, coverage, progress):
    kind, _, filename, country_field, item_field, flow_field, measure, description = spec
    if kind == "capture":
        reference = _fish_lookup(archive, "CL_FI_SPECIES_GROUPS.csv", "3A_Code")
    else:
        reference = _fish_lookup(archive, "CL_FI_COMMODITY_ISSCFC.csv", "Code")
    annotations = {}
    seen = set()
    observations = []
    years = set()
    wanted_year = str(year)
    member = archive.getinfo(_fish_member(archive, filename))
    if progress and fish_tqdm is None:
        print(f"{description}: читаю {filename}", flush=True)
    meter = fish_tqdm(total=member.file_size, desc=description, unit="Б", unit_scale=True, unit_divisor=1024
                      ) if progress and fish_tqdm is not None else nullcontext(None)
    allowed_flows = {"capture": ("C",), "processed": ("P",), "trade": ("I", "E", "R")}[kind]
    with archive.open(member) as raw, io.TextIOWrapper(raw, encoding="utf-8-sig", newline="") as text, \
            meter as bar:
        reader = csv.DictReader(text)
        needed = {country_field, item_field, "MEASURE", "PERIOD", "STATUS", "VALUE",
                  flow_field if flow_field else "AREA.CODE"}
        missing = needed.difference(reader.fieldnames or ())
        if missing:
            raise ValueError(f"{filename}: отсутствуют столбцы {', '.join(sorted(missing))}.")
        for index, row in enumerate(reader):
            if bar is not None and index % 8192 == 0:
                bar.update(raw.tell() - bar.n)
            if row["MEASURE"] != measure:
                continue
            period = row["PERIOD"]
            status = row["STATUS"]
            value_text = row["VALUE"].strip()
            if value_text and status not in FISH_MISSING_STATUS:
                years.add(period)
            country = row[country_field]
            if period != wanted_year or country not in country_codes:
                continue
            item = row[item_field]
            flow = row[flow_field] if flow_field else "C"
            if flow not in allowed_flows:
                raise ValueError(f"{filename}: неизвестный вид потока {flow!r}.")
            area = row.get("AREA.CODE", "")
            identity = (country, item, flow, area)
            if identity in seen:
                raise ValueError(f"{filename}, {year}: повторяющаяся запись {identity!r}.")
            seen.add(identity)
            if item not in annotations:
                if item not in reference:
                    raise ValueError(f"{filename}: в справочнике нет кода {item}.")
                annotations[item] = _fish_labels(reference[item], item, kind, labels)
            annotation = annotations[item]
            value = float(value_text) if value_text else None
            if value is not None and not math.isfinite(value):
                raise ValueError(f"{filename}: неконечное значение {row['VALUE']!r} для {identity!r}.")
            observations.append(dict(country=country, item=item, flow=flow, area=area, value=value,
                                     status=status, measure=measure, **annotation))
            key = (country, flow)
            info = coverage[key]
            info["rows"] += 1
            info["flags"][status] += 1
            if value is not None and status not in FISH_MISSING_STATUS:
                groups[key][annotation["group"]] += value
                info["reported"] += 1
                if status == "E":
                    info["estimated_tonnes"] += value
                elif status == "I":
                    info["imputed_tonnes"] += value
        if bar is not None:
            bar.update(member.file_size - bar.n)
    return observations, years


def read_fishstat(bundle_path, countries, year=2024, *, progress=True):
    """Прочитать три CSV один раз, сгруппировать записи FAO по странам и направлениям."""
    if type(year) is not int or year < 1000 or year > 9999:
        raise ValueError("Год указывается четырьмя цифрами, например 2024.")
    groups = defaultdict(lambda: defaultdict(float))
    coverage = defaultdict(_fish_coverage)
    available = set()
    data = {"year": year}
    with ZipFile(Path(bundle_path)) as bundle:
        labels = json.loads(bundle.read(_fish_member(bundle, "fishstat_labels.json")))
        if labels.get("schema") != 1:
            raise ValueError("Неизвестный формат редакционного справочника групп FishStat.")
        for spec in FISH_TABLES:
            kind, prefix = spec[:2]
            with _fish_dataset(bundle, prefix) as archive:
                if kind == "capture":
                    catalog = _fish_lookup(archive, "CL_FI_COUNTRY_GROUPS.csv", "UN_Code")
                    data["countries"] = _fish_select(catalog, countries)
                    country_codes = {item["code"] for item in data["countries"]}
                data[kind], periods = _fish_read_table(archive, spec, labels, country_codes, year,
                                                       groups, coverage, progress)
                available.update(periods)
    if str(year) not in available:
        periods = sorted(int(period) for period in available if period.isdigit())
        ranges = []
        for period in periods:
            if ranges and period == ranges[-1][-1] + 1:
                ranges[-1][-1] = period
            else:
                ranges.append([period, period])
        message = ", ".join(str(a) if a == b else f"{a}–{b}" for a, b in ranges) or "нет записей"
        raise ValueError(f"В архивах FishStat нет данных за {year} год. Доступные годы: {message}.")
    data["grouped"] = []
    data["coverage"] = []
    for country in data["countries"]:
        for flow in ("C", "P", "I", "E", "R"):
            key = (country["code"], flow)
            ranked = sorted(groups.get(key, {}).items(), key=lambda pair: (-pair[1], pair[0]))
            for rank, (group, value) in enumerate(ranked, 1):
                data["grouped"].append(dict(country=country["code"], name=country["name"], flow=flow,
                                            rank=rank, group=group, value=value))
            data["coverage"].append(dict(country=country["code"], flow=flow, **coverage[key]))
    return data


from collections import defaultdict
from datetime import datetime
from itertools import chain
import math
import os
from pathlib import Path
import shutil
import tempfile
from xml.etree import ElementTree
from zipfile import ZipFile

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
try:
    from tqdm.auto import tqdm as _fish_write_tqdm
except ImportError:
    _fish_write_tqdm = None


FISH_FLOW_NAMES = {"C": "Вылов", "P": "Переработка", "I": "Импорт", "E": "Экспорт", "R": "Реэкспорт"}
FISH_SUFFIXES = {"C": "catch", "P": "processed", "I": "import", "E": "export", "R": "reexport"}
FISH_TONNES_FORMAT = "#,##0.000###"
FISH_TITLE_FONT = Font(name="Arial", size=14, color="17324D", bold=True)
FISH_NOTE_FONT = Font(name="Arial", size=10, color="475D70")
FISH_LINK_FONT = Font(name="Arial", size=10, color="17627E", underline="single")
FISH_HEADER_FONT = Font(name="Arial", size=10, color="FFFFFF", bold=True)
FISH_HEADER_FILL = PatternFill("solid", fgColor="17324D")
FISH_WRAPPED = Alignment(vertical="center", wrap_text=True)
FISH_HEADER_ALIGN = Alignment(horizontal="center", vertical="center", wrap_text=True)
FISH_NUMBER_ALIGN = Alignment(horizontal="right", vertical="center", indent=1)
FISH_CODE_ALIGN = Alignment(horizontal="center", vertical="center")


def _fish_heading(sheet, row, start, labels):
    for col, label in enumerate(labels, start):
        cell = sheet.cell(row, col, label)
        cell.font = FISH_HEADER_FONT
        cell.fill = FISH_HEADER_FILL
        cell.alignment = FISH_HEADER_ALIGN
    sheet.row_dimensions[row].height = 32


def _fish_caption(sheet, row, width, value, link=None):
    sheet.merge_cells(start_row=row, start_column=1, end_row=row, end_column=width)
    cell = sheet.cell(row, 1, value)
    cell.alignment = FISH_WRAPPED
    cell.font = FISH_LINK_FONT if link else FISH_TITLE_FONT if row == 1 else FISH_NOTE_FONT
    if link:
        cell.hyperlink = link
    sheet.row_dimensions[row].height = 30 if row == 1 else 23


def _fish_table(sheet, labels, widths, caption, notes):
    for i, width in enumerate(widths, 1):
        sheet.column_dimensions[get_column_letter(i)].width = width
    _fish_caption(sheet, 1, len(labels), caption)
    for row, (text, link) in enumerate(notes, 2):
        _fish_caption(sheet, row, len(labels), text, link)
    _fish_heading(sheet, 5, 1, labels)
    sheet.freeze_panes = "B6"


def _fish_cached_copy(origin, destination, caches):
    """Добавить к формулам вычисленные результаты для читателей Excel с data_only."""
    ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ElementTree.register_namespace("", ns)
    ElementTree.register_namespace("r", "http://schemas.openxmlformats.org/officeDocument/2006/relationships")
    with ZipFile(origin) as source, ZipFile(destination, "w") as final:
        for member in source.infolist():
            with source.open(member) as entry:
                xml = ElementTree.parse(entry) if member.filename in caches else None
                # Файлы с исходными наблюдениями переносятся потоком.
                with final.open(member, "w") as output:
                    if xml is None:
                        shutil.copyfileobj(entry, output)
                        continue
                    results = caches[member.filename]
                    written = set()
                    for cell in xml.iter(f"{{{ns}}}c"):
                        coordinate = cell.get("r")
                        if coordinate in results:
                            cell.find(f"{{{ns}}}v").text = str(results[coordinate])
                            written.add(coordinate)
                    if written != set(results):
                        raise ValueError("При сохранении Excel потеряны ссылки на расчётные ячейки.")
                    xml.write(output, encoding="utf-8", xml_declaration=True)


def _fish_fit_details(sheet, row, text_columns):
    lines = 1
    for col, width in text_columns:
        cell = sheet.cell(row, col)
        if cell.value and len(str(cell.value)) > width:
            cell.alignment = FISH_WRAPPED
            lines = max(lines, math.ceil(len(str(cell.value)) / (width * .86)))
    if lines > 1:
        sheet.row_dimensions[row].height = 15 * lines + 3


def _fish_writing_rows(rows, count, label, progress):
    if progress:
        if _fish_write_tqdm is not None:
            return _fish_write_tqdm(rows, total=count, desc=label, unit="стр.")
        print(f"{label}. Строк: {count}.", flush=True)
    return rows


def write_fish_workbook(output_dir, data, *, source_urls, release, progress=False):
    """Сохранить рабочие листы для шаблона, сводку и исходные наблюдения FAO."""
    year, countries = data["year"], data["countries"]
    if not countries:
        raise ValueError("Для выгрузки нужна хотя бы одна страна.")
    if progress:
        print(f"Подготовка листов fish, trade_fish и сводки. Стран и территорий: {len(countries)}.",
              flush=True)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    book = Workbook()
    summary = book.active
    summary.title = "Сводка"
    fish, trade, groups, catches, products = [book.create_sheet(name) for name in
        ("fish", "trade_fish", "Группы", "Вылов_данные", "Продукция_данные")]
    for sheet in book:
        sheet.sheet_view.showGridLines = False
        sheet.sheet_properties.pageSetUpPr.fitToPage = True
        sheet.sheet_properties.tabColor = "17324D" if sheet in (summary, fish, trade) else "4C7785"
    cached = {s.title: {} for s in (summary, fish, trade)}
    by_country = {c["code"]: c["name"] for c in countries}
    coverage = {(r["country"], r["flow"]): r for r in data["coverage"]}
    grouped = defaultdict(list)
    for item in data["grouped"]:
        grouped[item["country"], item["flow"]].append(item)
    _fish_table(groups, ["Страна", "Показатель", "Группа", "Год", "Объем, т", "Единица"],
                [39, 20, 83, 12, 22, 24], f"Рыболовство и рыбная продукция по группам за {year} год",
                [(f"FAO FishStat, выпуск {release}. Исходные наблюдения приведены на двух следующих листах.", None),
                 ("Группы упорядочены по убыванию объёма внутри каждого показателя страны.", None)])
    references = {}
    next_group_row = 6
    for c in countries:
        for flow in FISH_FLOW_NAMES:
            pair = (c["code"], flow)
            rows = sorted(grouped[pair], key=lambda r: r["rank"])
            if rows:
                start = next_group_row
                for item in rows:
                    unit = "т живого веса" if flow == "C" else "т массы продукции"
                    groups.append([c["name"], FISH_FLOW_NAMES[flow], item["group"], year, item["value"], unit])
                    groups.cell(next_group_row, 5).number_format = FISH_TONNES_FORMAT
                    groups.cell(next_group_row, 5).alignment = FISH_NUMBER_ALIGN
                    _fish_fit_details(groups, next_group_row, ((1, 39), (3, 83)))
                    next_group_row += 1
                references[pair] = (start, rows)

    def formula(sheet, row, col, expression, value):
        cell = sheet.cell(row, col, expression)
        cached[sheet.title][cell.coordinate] = value

    for sheet, flows in ((fish, ("C", "P")), (trade, ("I", "E", "R"))):
        sheet.freeze_panes = "B2"
        for block_index, flow in enumerate(flows):
            col = 1 + 14 * block_index
            suffix = FISH_SUFFIXES[flow]
            value_tail = "value_others " if flow == "C" else f"value_others_{suffix}"
            name_tail = "name_others " if flow == "C" else f"name_others_{suffix}"
            headers = [FISH_FLOW_NAMES[flow], *[f"value_{i}_{suffix}" for i in range(1, 6)],
                       value_tail, *[f"name_{i}_{suffix}" for i in range(1, 6)], name_tail]
            _fish_heading(sheet, 1, col, headers)
            for j, width in enumerate([40, *([24] * 6), *([45] * 6)]):
                sheet.column_dimensions[get_column_letter(col + j)].width = width
            if block_index:
                sheet.column_dimensions[get_column_letter(col - 1)].width = 3
            for row, country in enumerate(countries, 2):
                sheet.cell(row, col, country["name"]).alignment = FISH_WRAPPED
                sheet.row_dimensions[row].height = 40
                ref = references.get((country["code"], flow))
                if ref is None:
                    continue
                start, direction = ref
                top = [item for item in direction if item["value"] > 0][:5]
                for i in range(5):
                    if i < len(top):
                        item = top[i]
                        formula(sheet, row, col + i + 1, f"='Группы'!E{start + i}", item["value"])
                        sheet.cell(row, col + 7 + i, item["group"]).alignment = FISH_WRAPPED
                    else:
                        sheet.cell(row, col + i + 1, 0)
                    sheet.cell(row, col + i + 1).number_format = FISH_TONNES_FORMAT
                    sheet.cell(row, col + i + 1).alignment = FISH_NUMBER_ALIGN
                rest = direction[len(top):]
                if rest:
                    expression = f"=SUM('Группы'!E{start + len(top)}:E{start + len(direction) - 1})"
                    formula(sheet, row, col + 6, expression, math.fsum(r["value"] for r in rest))
                else:
                    sheet.cell(row, col + 6, 0)
                sheet.cell(row, col + 6).number_format = FISH_TONNES_FORMAT
                sheet.cell(row, col + 6).alignment = FISH_NUMBER_ALIGN
                sheet.cell(row, col + 12, "Прочие").alignment = FISH_WRAPPED

    _fish_table(summary, ["Страна", *[f"{name}, тыс. т" for name in FISH_FLOW_NAMES.values()],
                          "ISO3", "Название FAO", "Примечание"], [36, 18, 21, 18, 18, 18, 10, 40, 83],
                f"Рыболовство и рыбная продукция за {year} год",
                [(f"FAO FishStat, выпуск {release}. Число стран и территорий в выборке – {len(countries)}.", None),
                 ("Сводка представлена в тысячах тонн, листы fish и trade_fish – в тоннах. "
                  "Вылов измеряется в живом весе, переработка и торговля – в массе продукции.", None)])
    for row, c in enumerate(countries, 6):
        notes, absent, rounded = [], [], []
        flag_descriptions = {"E": "Оценки FAO", "I": "Вменённые значения FAO",
                             "P": "Есть предварительные данные", "Q": "Есть скрытые наблюдения"}
        flags_by_flow = defaultdict(list)
        summary.cell(row, 1, c["name"]).alignment = FISH_WRAPPED
        summary.cell(row, 7, c["iso"]).alignment = FISH_CODE_ALIGN
        summary.cell(row, 8, c["source_name"]).alignment = FISH_WRAPPED
        for col, (flow, name) in enumerate(FISH_FLOW_NAMES.items(), 2):
            pair = (c["code"], flow)
            detail = coverage[pair]
            flags = detail["flags"]
            for flag in flag_descriptions:
                if flags.get(flag):
                    flags_by_flow[flag].append(name.lower())
            ref = references.get(pair)
            if ref is None:
                absent.append(name.lower())
                continue
            start, direction = ref
            end = start + len(direction) - 1
            total = math.fsum(item["value"] for item in direction)
            formula(summary, row, col, f"=SUM('Группы'!E{start}:E{end})/1000", total / 1000)
            summary.cell(row, col).number_format = "#,##0.0##"
            summary.cell(row, col).alignment = FISH_NUMBER_ALIGN
            if total == 0 and flags.get("N"):
                rounded.append(name.lower())
            if detail.get("reported", detail["rows"]) < detail["rows"] and not flags.get("Q"):
                notes.append(f"{name} – часть объёмов не опубликована.")
        status_notes = [(description, flags_by_flow[flag]) for flag, description in flag_descriptions.items()]
        for description, parts in [("Нет опубликованного значения", absent), *status_notes,
                                   ("Есть малые объёмы, округлённые до нуля", rounded)]:
            if parts:
                notes.append(f"{description} ({', '.join(parts)}).")
        summary.cell(row, 9, " ".join(notes) or None).alignment = FISH_WRAPPED
        summary.row_dimensions[row].height = max(42, 15 * (1 + len(" ".join(notes)) // 70))
    last_summary = len(countries) + 5
    summary.auto_filter.ref = f"A5:I{last_summary}"
    for offset, note in enumerate((
        "В каждом направлении показаны пять крупнейших групп с положительным объёмом. В «Прочие» включены все остальные группы.",
        "Пустой блок означает, что FAO не публикует объём для страны и направления за выбранный год.",
        "Статусы FAO в исходных наблюдениях. A – официальное значение, E – оценка, I – вменённое значение, "
        "P – предварительное значение, X – данные международной организации.",
        "N – малый ненулевой объём, округлённый в публикации до нуля. "
        "Q – значение скрыто. Коды L, M, O и Q обозначают пропуск и исключаются из итогов, в том числе при техническом нуле в CSV.",
    ), 2):
        _fish_caption(summary, last_summary + offset, 9, note)

    _fish_table(catches, ["Страна", "Код ООН", "Год", "ASFIS", "Вид FAO, английский", "Научное название",
                          "Русское название (если есть)", "Группа", "Район FAO", "Объем, т", "Единица",
                          "Статус FAO", "Способ группировки", "Семейство ASFIS"],
                [37, 12, 10, 11, 58, 52, 48, 68, 13, 22, 21, 14, 54, 28],
                f"Исходные наблюдения FAO по вылову за {year} год",
                [("FAO FishStat – исходный архив с данными о вылове", source_urls["capture"]),
                 ("Промысловый вылов во всех районах FAO. Единица измерения – тонны живого веса.", None)])
    catch_rows = _fish_writing_rows(data["capture"], len(data["capture"]), "Запись исходного вылова в Excel", progress)
    for row, item in enumerate(catch_rows, 6):
        catches.append([by_country[item["country"]], item["country"], year, item["item"], item["name_en"],
                        item["scientific"], item["name_ru"], item["group"], item["area"], item["value"],
                        "т живого веса", item["status"], item["method"], item["family"]])
        catches.cell(row, 10).number_format = FISH_TONNES_FORMAT
        catches.cell(row, 10).alignment = FISH_NUMBER_ALIGN
        _fish_fit_details(catches, row, ((1, 37), (5, 58), (6, 52), (7, 48), (8, 68), (13, 54)))
    _fish_table(products, ["Страна", "Код ООН", "Показатель", "Год", "Код товара FAO", "Товар FAO, английский",
                           "Товар, русский", "Группа", "Объем, т", "Единица", "Статус FAO", "Способ группировки"],
                [37, 12, 20, 10, 21, 83, 68, 68, 22, 24, 14, 56],
                f"Исходные наблюдения FAO по переработке и торговле за {year} год",
                [("FAO FishStat – исходный архив с данными о переработке", source_urls["processed"]),
                 ("FAO FishStat – исходный архив с данными о торговле рыбной продукцией", source_urls["trade"])])
    production_and_trade = chain(data["processed"], data["trade"])
    count = len(data["processed"]) + len(data["trade"])
    product_rows = _fish_writing_rows(production_and_trade, count, "Запись переработки и торговли в Excel", progress)
    for row, item in enumerate(product_rows, 6):
        products.append([by_country[item["country"]], item["country"], FISH_FLOW_NAMES[item["flow"]], year,
                         item["item"], item["name_en"], item["name_ru"], item["group"], item["value"],
                         "т массы продукции", item["status"], item["group_method"]])
        products.cell(row, 9).number_format = FISH_TONNES_FORMAT
        products.cell(row, 9).alignment = FISH_NUMBER_ALIGN
        _fish_fit_details(products, row, ((1, 37), (6, 83), (7, 68), (8, 68), (12, 56)))
    for sheet in (groups, catches, products):
        sheet.auto_filter.ref = f"A5:{get_column_letter(sheet.max_column)}{sheet.max_row}"
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    path = output_dir / f"Рыболовство_{len(countries)}_стран_{year}_{stamp}.xlsx"
    if progress:
        print("Сохранение шести листов и результатов формул в файл Excel.", flush=True)
    with tempfile.TemporaryDirectory(dir=output_dir) as temp:
        origin, final = Path(temp) / "fish_formulas.xlsx", Path(temp) / "fish.xlsx"
        try:
            book.save(origin)
        finally:
            book.close()
        xml_caches = {f"xl/worksheets/sheet{i}.xml": cached[s.title]
                      for i, s in enumerate(book, 1) if s.title in cached}
        _fish_cached_copy(origin, final, xml_caches)
        os.replace(final, path)
    return path


FISHSTAT_LABELS_B64 = (
    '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'
)


def run_export(countries, year, release, source_zip, output_dir, refresh=False, progress=True):
    archive_path = ensure_fish_sources(source_zip, release, refresh, progress)

    data = read_fishstat(archive_path, countries, year, progress=progress)
    if progress:
        print(f"Стран и территорий в выборке: {len(data['countries'])}.")
        for flow, title in (("C", "Вылов"), ("P", "Переработка"), ("I", "Импорт"),
                            ("E", "Экспорт"), ("R", "Реэкспорт")):
            have_values = {row["country"] for row in data["grouped"]
                           if row["flow"] == flow and row["value"] is not None}
            print(f"{title}: есть значения для {len(have_values)} из {len(data['countries'])}.")

    if progress:
        print("Запись листов fish, trade_fish и проверочных таблиц…", flush=True)
    output = write_fish_workbook(output_dir, data, source_urls=fishstat_urls(release), release=release, progress=progress)
    if progress:
        print("Готовый Excel:", output, flush=True)

    return output


import argparse


def main():
    parser = argparse.ArgumentParser(description="Вылов, переработка и торговля рыбой по странам из FAO FishStat.")
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument("--countries", nargs="+", metavar="ISO3", help="Коды стран в порядке вывода.")
    selection.add_argument("--all-countries", dest="countries", action="store_const", const="ALL",
                           help="Все действующие страны и территории.")
    parser.set_defaults(countries=COUNTRIES)
    parser.add_argument("--year", type=int, default=YEAR, help="Год наблюдений.")
    parser.add_argument("--release", default=RELEASE, help="Версия файлов ФАО, например 2026.1.0.")
    parser.add_argument("--source-zip", type=Path, default=Path(SOURCE_ZIP), help="Путь к комплекту исходников.")
    parser.add_argument("--output-dir", type=Path, default=Path(OUTPUT_DIR), help="Папка для нового Excel.")
    parser.add_argument("--refresh", action=argparse.BooleanOptionalAction, default=REFRESH_SOURCES,
                        help="Повторно скачать выбранный выпуск с сайта ФАО.")
    parser.add_argument("--quiet", action="store_true", help="Напечатать только путь к итоговому файлу.")
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    try:
        output = run_export(args.countries, args.year, args.release, root / args.source_zip,
                            root / args.output_dir, args.refresh, not args.quiet)
    except (OSError, ValueError, zipfile.BadZipFile) as exc:
        parser.exit(1, f"Ошибка: {exc}\n")
    if args.quiet:
        print(output)


if __name__ == "__main__":
    main()
