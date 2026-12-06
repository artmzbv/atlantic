# -*- coding: utf-8 -*-
# Создан из ноутбука минеральных ресурсов (World Mining Data). Для изменений откройте .ipynb.


COUNTRIES = "ALL"
YEAR = 2024
SOURCE_ZIP = "wmd_sources.zip"
SOURCE_URL = None      # None использует официальную ссылку выпуска 2026 года
REFRESH_SOURCES = False


import argparse
from datetime import date
from pathlib import Path


def validate_settings(year, source_zip, source_url, refresh):
    if type(year) is not int or not 1900 <= year <= date.today().year:
        raise ValueError(f"Укажите целый год добычи от 1900 до {date.today().year}.")
    if not str(source_zip).strip() or Path(source_zip).suffix.casefold() != ".zip":
        raise ValueError("Укажите путь к архиву с расширением .zip.")
    if source_url is not None and (not isinstance(source_url, str) or not source_url.startswith("https://")):
        raise ValueError("SOURCE_URL должен содержать прямую HTTPS-ссылку на исходный Excel.")
    if not isinstance(refresh, bool):
        raise ValueError("Для REFRESH_SOURCES укажите True или False.")


import io
import math
import os
import tempfile
import urllib.request
import zipfile
from pathlib import Path

from openpyxl import load_workbook

try:
    from tqdm.auto import tqdm
except ImportError:
    tqdm = None


WMD_SOURCE_PAGE = "https://www.bmf.gv.at/en/topics/mining/mineral-resources-policy/wmd.html"
WMD_SOURCE_URL = (
    "https://www.bmf.gv.at/dam/jcr%3A829ef51d-a568-434f-b9df-4e53dfe1c620/"
    "6.5.%20Share_of_World_Mineral_Production_2024_by_Countries.xlsx"
)


def _wmd_number(value):
    return type(value) in (float, int) and math.isfinite(value)


def _read_wmd_sheet(sheet, year, source_order):
    commodity = sheet.title.strip()
    rows = sheet.iter_rows(min_row=2, max_col=8, values_only=True)
    headers = tuple(str(v).strip() for v in next(rows, ()))
    expected = (f"Rank {year}", f"Rank {year - 1}", "Country", "unit", f"Production {year}",
                "Share in %", "Share cum.%", "Share HHI")
    if headers != expected:
        raise ValueError(f"{commodity}: ожидались колонки таблицы WMD 6.5 за {year} год. В файле: {headers}.")

    records, countries, total = [], set(), None
    for row_number, row in enumerate(rows, 3):
        rank, prior_rank, country, unit, production, share, cumulative, hhi = row
        if all(value is None for value in row):
            continue
        location = f"{commodity}, строка {row_number}"
        if not isinstance(country, str) or not country.strip() or not isinstance(unit, str) or not unit.strip():
            raise ValueError(f"{location}: отсутствуют страна или единица измерения.")
        if not _wmd_number(production) or production < 0 or not _wmd_number(share) or not 0 <= share <= 100 + 1e-8:
            raise ValueError(f"{location}: недопустимое значение добычи или мировой доли.")
        country, unit = country.strip(), unit.strip()
        if country == "Total":
            if total is not None:
                raise ValueError(f"{commodity}: повтор строки Total.")
            total = {"unit": unit, "production": production}
            continue
        if country in countries:
            raise ValueError(f"{location}: страна {country} повторяется.")
        if not _wmd_number(rank) or rank < 1 or int(rank) != rank:
            raise ValueError(f"{location}: некорректное место в мире.")
        countries.add(country)
        records.append(dict(country=country, commodity=commodity, unit=unit, production=production,
                            share=share, rank=int(rank), prior_rank=prior_rank, cumulative=cumulative,
                            hhi=hhi, source_order=source_order, source_row=row_number))
    if total is None or any(row["unit"] != total["unit"] for row in records):
        raise ValueError(f"{commodity}: проверьте мировой итог и единицы измерения в исходнике.")
    if not math.isclose(math.fsum(row["production"] for row in records), total["production"],
                        rel_tol=1e-9, abs_tol=1e-6):
        raise ValueError(f"{commodity}: сумма объёмов стран расходится с мировой добычей.")
    if total["production"] and not math.isclose(math.fsum(row["share"] for row in records), 100, abs_tol=1e-6):
        raise ValueError(f"{commodity}: опубликованные мировые доли не складываются в 100%.")
    return records, total


def read_source(bundle_path, year, progress=True):
    """Прочитать все страны и мировые итоги таблицы 6.5 из локального ZIP."""
    with zipfile.ZipFile(bundle_path) as bundle:
        members = [name for name in bundle.namelist() if name.lower().endswith(".xlsx")
                   and not Path(name).name.startswith("~$")]
        if len(members) != 1:
            raise ValueError("В исходном ZIP должна быть ровно одна книга WMD с таблицей 6.5.")
        workbook = load_workbook(io.BytesIO(bundle.read(members[0])), read_only=True, data_only=True)
    try:
        sheets = workbook.worksheets
        if progress and tqdm is not None:
            sheets = tqdm(sheets, desc="Чтение ресурсов WMD", unit="рес.")
        elif progress:
            print(f"Чтение листов WMD: {len(sheets)}.", flush=True)
        records, totals = [], {}
        for source_order, sheet in enumerate(sheets):
            name = sheet.title.strip()
            if name in totals:
                raise ValueError(f"В книге повторяется ресурс {name}.")
            rows, totals[name] = _read_wmd_sheet(sheet, year, source_order)
            records.extend(rows)
        if not records:
            raise ValueError("Не найдено ни одной строки производителя.")
        return records, totals
    finally:
        workbook.close()


def ensure_source(bundle_path, source_url=WMD_SOURCE_URL, refresh=False, progress=True, *, year=2024):
    """Использовать сохранённый ZIP или скачать исходную таблицу на замену."""
    bundle_path = Path(bundle_path)
    if bundle_path.is_file() and not refresh:
        return bundle_path
    bundle_path.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(source_url, headers={"User-Agent": "World-Mining-Data-Workbook/1.0"})
    with tempfile.TemporaryDirectory(dir=bundle_path.parent) as temp:
        temp_dir = Path(temp)
        xlsx = temp_dir / f"6.5. Share_of_World_Mineral_Production_{year}_by_Countries.xlsx"
        if progress:
            print(f"Скачивание таблицы WMD: {source_url}", flush=True)
        with urllib.request.urlopen(request, timeout=90) as response, xlsx.open("wb") as stream:
            while chunk := response.read(1024 * 1024):
                stream.write(chunk)
        pending = temp_dir / "sources.zip"
        with zipfile.ZipFile(pending, "w", compression=zipfile.ZIP_STORED) as bundle:
            bundle.write(xlsx, arcname=xlsx.name)
        read_source(pending, year, progress=False)
        os.replace(pending, bundle_path)
    return bundle_path


from collections import defaultdict


# Короткие подписи, применяемые в листе com странового шаблона.
RESOURCE_NAMES_RU = {
    "Iron (Fe)": "Железо",
    "Chromium (Cr2O3)": "Хром",
    "Cobalt": "Кобальт",
    "Manganese": "Марганец",
    "Molybdenum": "Молибден",
    "Nickel": "Никель",
    "Niobium (Nb2O5)": "Ниобий",
    "Tantalum (Ta2O5)": "Тантал",
    "Titanium (TiO2)": "Титан",
    "Tungsten (W)": "Вольфрам",
    "Vanadium (V)": "Ванадий",
    "Aluminium": "Алюминий",
    "Antimony": "Сурьма",
    "Arsenic": "Мышьяк",
    "Bauxite": "Бокситы",
    "Beryllium (conc.)": "Бериллий (конц.)",
    "Bismuth": "Висмут",
    "Cadmium": "Кадмий",
    "Copper": "Медь",
    "Gallium": "Галлий",
    "Germanium": "Германий",
    "Indium": "Индий",
    "Lead": "Свинец",
    "Lithium (Li2O)": "Литий",
    "Mercury": "Ртуть",
    "Rare Earths (REO)": "РЗМ",
    "Rhenium": "Рений",
    "Selenium": "Селен",
    "Tellurium": "Теллур",
    "Tin": "Олово",
    "Zinc": "Цинк",
    "Gold": "Золото",
    "Palladium": "Палладий",
    "Platinum": "Платина",
    "Rhodium": "Родий",
    "Silver": "Серебро",
    "Asbestos": "Асбест",
    "Baryte": "Барит",
    "Bentonite": "Бентонит",
    "Boron Minerals": "Борные минералы",
    "Diamonds (Gem)": "Ювелирные алмазы",
    "Diamonds (Ind)": "Техн. алмазы",
    "Diatomite": "Диатомит",
    "Feldspar": "Полевой шпат",
    "Fluorspar": "Плавиковый шпат",
    "Graphite": "Графит",
    "Gypsum and Anhydrite": "Гипс и ангидрит",
    "Kaolin (China-Clay)": "Каолин",
    "Magnesite": "Магнезит",
    "Perlite": "Перлит",
    "Phosphate Rock (P2O5)": "Фосфатное сырье",
    "Potash (K2O)": "Калийные соли",
    "Salt (rock, brines, marine)": "Соль",
    "Sulfur (elementar & industrial)": "Сера",
    "Talc, Steatite & Pyrophyllite": "Тальк, стеатит и пирофиллит",
    "Vermiculite": "Вермикулит",
    "Zircon": "Циркон",
    "Steam Coal": "Уголь (энерг.)",
    "Coking Coal": "Коксующийся уголь",
    "Lignite": "Бурый уголь",
    "Natural Gas": "Природный газ",
    "Petroleum": "Нефть",
    "Oil Sands (part of Petroleum)": "Нефтяные пески (в сост. нефти)",
    "Oil Shales": "Горючие сланцы",
    "Uranium (U3O8)": "Уран",
}

# Заголовки расставлены в том же порядке, что и в A:CD листа com.
RESOURCE_LIMIT = 20
COM_HEADERS = ["country", "country_wmd"]
for position in range(1, RESOURCE_LIMIT + 1):
    COM_HEADERS.extend([f"top_{position}_res", f"top_{position}_res_type"])
COM_HEADERS.extend(f"top_{position}_share" for position in range(1, RESOURCE_LIMIT + 1))
COM_HEADERS.extend(f"top_{position}_rank" for position in range(1, RESOURCE_LIMIT + 1))

# Форма названия в шаблоне и форма названия в исходных данных WMD.
COUNTRY_PRESETS = {
    "BRN": ("Brunei Darussalam", "Brunei"), "VNM": ("Viet Nam", "Vietnam"),
    "IDN": ("Indonesia", "Indonesia"), "CHN": ("China", "China"),
    "MYS": ("Malaysia", "Malaysia"), "SGP": ("Singapore", "Singapore"),
    "THA": ("Thailand", "Thailand"), "PHL": ("Philippines", "Philippines"),
    "USA": ("United States", "United States"), "KOR": ("Korea, Rep.", "Korea, South"),
    "JPN": ("Japan", "Japan"), "MEX": ("Mexico", "Mexico"),
    "BRA": ("Brazil", "Brazil"), "IND": ("India", "India"),
    "SAU": ("Saudi Arabia", "Saudi Arabia"), "TUR": ("Turkiye", "Türkiye"),
    "ZAF": ("South Africa", "South Africa"), "DEU": ("Germany", "Germany"),
    "ITA": ("Italy", "Italy"), "GBR": ("United Kingdom", "United Kingdom"),
    "FRA": ("France", "France"), "CAN": ("Canada", "Canada"),
    "AUS": ("Australia", "Australia"), "ARG": ("Argentina", "Argentina"),
}
COUNTRY_ALTERNATE_NAMES = {
    "Turkey": "TUR", "Türkiye, Republic of": "TUR", "Korea, Republic of": "KOR",
    "Republic of Korea": "KOR", "South Korea": "KOR", "United States of America": "USA",
    "China, People's Republic of": "CHN",
}


def countries_for_export(producers, countries=None):
    """Вернуть пары (подпись, имя WMD) в порядке строк будущей книги."""
    display_names = {wmd: display for display, wmd in COUNTRY_PRESETS.values()}
    if countries is None or (
        isinstance(countries, str) and countries.strip().upper() == "ALL"
    ) or (
        isinstance(countries, (list, tuple)) and len(countries) == 1
        and str(countries[0]).strip().upper() == "ALL"
    ):
        return sorted(
            ((display_names.get(wmd, wmd), wmd) for wmd in producers),
            key=lambda pair: pair[0].casefold(),
        )

    lookup = {name.casefold(): (display_names.get(name, name), name) for name in producers}
    for code, pair in COUNTRY_PRESETS.items():
        for label in (code, *pair):
            lookup[label.casefold()] = pair
    for label, code in COUNTRY_ALTERNATE_NAMES.items():
        lookup[label.casefold()] = COUNTRY_PRESETS[code]

    selected = []
    seen = set()
    items = [countries] if isinstance(countries, str) else countries
    for item in items:
        if isinstance(item, (list, tuple)):
            if len(item) != 2 or not str(item[0]).strip():
                raise ValueError(f"Ожидалась пара (подпись, название WMD), получено {item!r}.")
            label, name = item
        else:
            label, name = None, item
        pair = lookup.get(str(name).strip().casefold())
        if pair is None:
            raise ValueError(f"Неизвестная страна {name!r}. Укажите название из WMD или код из COUNTRY_PRESETS.")
        if pair[1] in seen:
            raise ValueError(f"Страна {pair[1]} указана несколько раз.")
        selected.append((str(label).strip() if label is not None else pair[0], pair[1]))
        seen.add(pair[1])
    if not selected:
        raise ValueError("Укажите ALL или список стран.")
    return selected


def classify_resources(totals):
    """Класс по мировой добыче ресурса. Порог проекта составляет 1 млн т за год."""
    tonnes_per_unit = {"metr. t": 1, "kg": 0.001, "ct": 0.0000002, "Mio m3": 800}
    types = {}
    for commodity, total in totals.items():
        if commodity not in RESOURCE_NAMES_RU:
            raise ValueError(f"Для нового ресурса {commodity!r} нужна русская подпись в RESOURCE_NAMES_RU.")
        unit = total["unit"]
        if unit not in tonnes_per_unit:
            raise ValueError(f"Неизвестная единица WMD {unit!r} для ресурса {commodity}.")
        # 1 карат = 0,2 г. Для газа применён приближённый пересчёт 0,8 кг/м³.
        tonnes = total["production"] * tonnes_per_unit[unit]
        types[commodity] = "Крупнотоннажное" if tonnes >= 1_000_000 else "Малотоннажное"
    return types


def prepare_com_rows(records, totals, countries=None):
    """Подготовить одну строку com на страну, сохранив числовые доли и мировые места WMD."""
    types = classify_resources(totals)
    by_country = defaultdict(list)
    for record in records:
        by_country[record["country"]].append(record)

    result = []
    for display_name, wmd_name in countries_for_export(by_country, countries):
        row = dict.fromkeys(COM_HEADERS)
        row.update(country=display_name, country_wmd=wmd_name)
        ranked = sorted(by_country.get(wmd_name, ()), key=lambda r: (-r["share"], r["source_order"]))
        for position, record in enumerate(ranked[:RESOURCE_LIMIT], 1):
            commodity = record["commodity"]
            row[f"top_{position}_res"] = RESOURCE_NAMES_RU[commodity]
            row[f"top_{position}_res_type"] = types[commodity]
            row[f"top_{position}_share"] = record["share"]
            row[f"top_{position}_rank"] = record["rank"]
        result.append(row)
    return result


from datetime import datetime
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter


def write_workbook(output_dir, rows, year):
    """Записать лист com с расположением 20 позиций, принятым в data.xlsx."""
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    target = output_dir / f"Минеральные_ресурсы_{len(rows)}_{year}_{stamp}.xlsx"
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "com"
    sheet.freeze_panes = "C2"
    sheet.sheet_view.showGridLines = False
    sheet.sheet_properties.tabColor = "495B70"
    sheet.row_dimensions[1].height = 30
    workbook.properties.title = f"World Mining Data | Добыча за {year} год"
    workbook.properties.description = f"Таблица 6.5. Доли приведены по шкале от 0 до 100. {WMD_SOURCE_PAGE}"
    header_font = Font(name="Calibri", color="FFFFFF", size=11, bold=True)
    header_fill = PatternFill("solid", fgColor="334D62")
    stripe = PatternFill("solid", fgColor="EFF4F6")
    for column, key in enumerate(COM_HEADERS, 1):
        cell = sheet.cell(1, column, key)
        cell.font, cell.fill = header_font, header_fill
        cell.alignment = Alignment(vertical="center")
        lengths = [len(str(row[key])) for row in rows if isinstance(row[key], str)]
        width = max(len(key) + 5, max(lengths, default=0) + 3, 14)
        sheet.column_dimensions[get_column_letter(column)].width = min(width, 62)
    for i, row in enumerate(rows, 2):
        sheet.row_dimensions[i].height = 26
        for column, key in enumerate(COM_HEADERS, 1):
            value = row[key]
            cell = sheet.cell(i, column, value)
            if i % 2 == 0:
                cell.fill = stripe
            cell.alignment = Alignment(vertical="center")
            if value is None and key.endswith("_res"):
                # Пробел читается шаблоном как пропуск. Текстовый формат показывает дефис.
                cell.value = " "
                cell.number_format = '"-";"-";"-";"-"'
            elif key.endswith("_share"):
                # В источнике 92.45 означает 92.45%, поэтому знак процента здесь буквальный.
                cell.number_format = '0.00"%"'
    sheet.auto_filter.ref = sheet.dimensions
    with tempfile.TemporaryDirectory(dir=output_dir) as temp:
        pending = Path(temp) / "com.xlsx"
        workbook.save(pending)
        workbook.close()
        os.replace(pending, target)
    return target


def run_export(selected, year, source_zip, source_url, refresh, output_dir, progress):
    validate_settings(year, source_zip, source_url, refresh)
    if progress and source_zip.is_file() and not refresh:
        print(f"Чтение локального архива {source_zip.name}", flush=True)
    bundle = ensure_source(source_zip, source_url or WMD_SOURCE_URL, refresh=refresh, progress=progress, year=year)
    records, totals = read_source(bundle, year, progress=progress)
    if progress:
        print(f"Обработано ресурсов: {len(totals)}. Строк производителей: {len(records)}.")

    rows = prepare_com_rows(records, totals, selected)
    if progress:
        positions = sum(row[f"top_{i}_res"] is not None for row in rows for i in range(1, RESOURCE_LIMIT + 1))
        print(f"Стран и территорий в выборке: {len(rows)}. Заполнено позиций: {positions}.")

    output = write_workbook(output_dir, rows, year)

    return output


def main():
    parser = argparse.ArgumentParser(description="World Mining Data. Мировые доли и места по ресурсам.")
    scope = parser.add_mutually_exclusive_group()
    scope.add_argument("--all-countries", dest="countries", action="store_const", const="ALL",
                       help="Все производители из таблицы WMD.")
    scope.add_argument("--countries", nargs="+", help="Страны в желаемом порядке, например DEU BRA SAU.")
    parser.set_defaults(countries=COUNTRIES)
    parser.add_argument("--year", type=int, default=YEAR, help="Год добычи в таблице 6.5.")
    parser.add_argument("--source-zip", type=Path, default=Path(SOURCE_ZIP), help="Архив с оригинальным Excel.")
    parser.add_argument("--source-url", default=SOURCE_URL, help="Прямая HTTPS-ссылка на таблицу 6.5.")
    parser.add_argument("--refresh-sources", action=argparse.BooleanOptionalAction, default=REFRESH_SOURCES,
                        help="Повторно скачать таблицу и заменить локальный архив.")
    parser.add_argument("--output-dir", type=Path, default=Path("outputs"), help="Папка для готовой книги.")
    parser.add_argument("--quiet", action="store_true", help="Вывести только путь к готовой книге.")
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    try:
        output = run_export(args.countries, args.year, root / args.source_zip, args.source_url,
                            args.refresh_sources, root / args.output_dir, not args.quiet)
    except (ValueError, OSError, zipfile.BadZipFile) as exc:
        parser.exit(1, f"Ошибка: {exc}\n")
    print(output)


if __name__ == "__main__":
    main()
