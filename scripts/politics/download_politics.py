# -*- coding: utf-8 -*-
"""Собрать политический блок для страновых брифов.

python download_politics.py
python download_politics.py --countries DEU ITA GBR FRA CAN AUS ARG --offline
python download_politics.py --refresh

Требуются Python 3.10+ и openpyxl. По умолчанию берутся архивные CSV и
проверенные карточки 24 стран. Флаги --refresh, --refresh-statistics и
--refresh-allianz относятся к внешним источникам. Страновые проверки,
даты, пояснения и ссылки редактируются в разделе REGISTRY этого файла.
"""
import json


import csv
from concurrent.futures import ThreadPoolExecutor
from datetime import date
import hashlib
from html.parser import HTMLParser
from http.client import HTTPException
import io
import json
import os
from pathlib import Path
import re
import tempfile
import urllib.parse
import urllib.request
import zipfile


POL_STATS_URLS = {
    "WhoGov_crosssectional_V4.0.csv": (
        "https://www.sv.uio.no/isv/english/research/projects/getgov/whogov-4.0/whogov_crosssectional_v4.0.csv"
    ),
    "territory.csv": "https://ourworldindata.org/grapher/percentage-of-territory-controlled-by-government.csv",
    "territory.metadata.json": (
        "https://ourworldindata.org/grapher/percentage-of-territory-controlled-by-government.metadata.json"
    ),
}


def _politics_download(url, timeout):
    if urllib.parse.urlsplit(url).scheme != "https":
        raise ValueError(f"Требуется HTTPS-ссылка: {url}")
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


def _country_year_rows(data, year, iso_field, year_field, required):
    stream = io.TextIOWrapper(io.BytesIO(data), encoding="utf-8-sig", newline="")
    with stream:
        reader = csv.DictReader(stream, strict=True)
        if not required.issubset(reader.fieldnames or ()):
            missing = sorted(required.difference(reader.fieldnames or ()))
            raise ValueError(f"В исходном CSV отсутствуют столбцы {missing}.")
        rows = {}
        for row in reader:
            if None in row or None in row.values():
                raise ValueError(f"Неполная строка {reader.line_num} в CSV.")
            code = row[iso_field]
            if row[year_field] != str(year) or not re.fullmatch("[A-Z]{3}", code):
                continue
            if code in rows:
                raise ValueError(f"Повтор наблюдения {code} за {year} год.")
            rows[code] = row
        if not rows:
            raise ValueError(f"В CSV с ключом {iso_field} нет данных за {year} год.")
        return rows


def _read_politics_bundle(bundle_path, year):
    with zipfile.ZipFile(bundle_path) as bundle:
        expected = {*POL_STATS_URLS, "source_manifest.json"}
        if set(bundle.namelist()) != expected or len(bundle.namelist()) != len(expected):
            raise ValueError("Ожидается ZIP с исходными CSV, метаданными OWID и source_manifest.json.")
        payload = {name: bundle.read(name) for name in POL_STATS_URLS}
        manifest = json.loads(bundle.read("source_manifest.json"))
    if not isinstance(manifest, list) or len(manifest) != len(payload):
        raise ValueError("Некорректный реестр исходных файлов.")
    checked = set()
    for entry in manifest:
        name = entry["name"]
        if name not in payload or name in checked or not entry.get("retrieved") or not entry.get("url"):
            raise ValueError("Некорректная запись в реестре исходных файлов.")
        if len(payload[name]) != entry["bytes"] or hashlib.sha256(payload[name]).hexdigest() != entry["sha256"]:
            raise ValueError(f"Размер или SHA-256 исходника {name} отличается от реестра.")
        checked.add(name)
    metadata = json.loads(payload["territory.metadata.json"])
    if not any(c.get("titleShort") == "Territory under state control" for c in metadata.get("columns", {}).values()):
        raise ValueError("Метаданные OWID не содержат показатель контроля территории.")
    whogov = _country_year_rows(payload["WhoGov_crosssectional_V4.0.csv"], year, "country_isocode", "year", {
        "year", "country_isocode", "country_name", "leader", "leader_party", "leader_start_date", "leader_end_date",
        "system_category", "n_total", "n_individuals", "n_core", "n_minister", "n_party",
        "age_total", "age_core", "age_minister", "age_share", "party_share",
        "average_total", "average_core", "average_minister",
    })
    territory = _country_year_rows(payload["territory.csv"], year, "Code", "Year", {
        "Entity", "Code", "Year", "Territory under state control",
    })
    return whogov, territory, manifest


def load_statistics(bundle_path, year, refresh=False, offline=False, progress=True):
    """Вернуть исходные страновые записи выбранного года и реестр происхождения файлов."""
    bundle_path = Path(bundle_path)
    if refresh and offline:
        raise ValueError("Режимы обновления и работы без сети несовместимы.")
    if bundle_path.is_file() and not refresh:
        if progress:
            print(f"Чтение WhoGov и V-Dem из {bundle_path.name}", flush=True)
        return _read_politics_bundle(bundle_path, year)
    if offline:
        raise FileNotFoundError(f"Для работы без сети нужен архив {bundle_path}.")
    bundle_path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=bundle_path.parent) as temp:
        candidate = Path(temp) / "politics_sources.zip"
        manifest = []
        with zipfile.ZipFile(candidate, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
            for name, url in POL_STATS_URLS.items():
                if progress:
                    print(f"Скачивание {name}", flush=True)
                body = _politics_download(url, timeout=50)
                bundle.writestr(name, body)
                manifest.append({"name": name, "url": url, "bytes": len(body),
                                 "sha256": hashlib.sha256(body).hexdigest(), "retrieved": date.today().isoformat()})
            bundle.writestr("source_manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        result = _read_politics_bundle(candidate, year)
        os.replace(candidate, bundle_path)
        return result


class _AllianzTable(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows = []
        self.text = []
        self.row = None
        self.cell = None

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.row = []
        elif self.row is not None and tag in ("td", "th"):
            self.cell = []
        elif self.cell is not None and tag in ("br", "p", "div", "li"):
            self.cell.append(" ")

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)
        if data.strip():
            self.text.append(data)

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.cell is not None and self.row is not None:
            self.row.append(" ".join("".join(self.cell).split()))
            self.cell = None
        elif tag == "tr" and self.row is not None:
            self.rows.append(self.row)
            self.row = self.cell = None


def _allianz_fields(rows):
    fields = {}
    for cells in rows:
        if len(cells) < 2:
            continue
        label = cells[0].strip().strip(":").strip()
        key = label.casefold()
        value = " ".join(" ".join(cells[1:]).split())
        if not value:
            continue
        if key == "form of state":
            fields["form"] = value
        elif key.startswith("head of "):
            fields["head_kind"], fields["head"] = label, value
        elif key == "next elections":
            fields["next"] = value
    if not {"form", "head", "next"}.issubset(fields):
        raise ValueError("В карточке Allianz отсутствуют обязательные строки о форме правления, главе или выборах.")
    return fields


def _archived_card(raw):
    # Сохранённые карточки первых 12 стран и следующей пятёрки имеют разные имена полей.
    card = dict(raw)
    for old, new in (("formRu", "form_ru"), ("nextRu", "next_ru"), ("headKind", "head_kind")):
        if old in card and new not in card:
            card[new] = card[old]
    if "rows" in card and not all(key in card for key in ("form", "head", "next")):
        card.update(_allianz_fields(card["rows"]))
    card["status"] = "archive"
    card["card_checked"] = card.get("card_checked") or card.get("checked") or card.get("retrieved")
    card["updated"] = card.get("updated") or card.get("source_date")
    return card


def _merge_allianz_fields(archive, fields, status):
    card = {**archive, **fields, "status": status}
    for field in ("form", "next"):
        if fields[field].casefold() != str(archive.get(field, "")).casefold():
            card[field + "_ru"] = None
    return card


def _current_allianz_card(archive):
    parser = _AllianzTable()
    parser.feed(_politics_download(archive["url"], timeout=16).decode("utf-8-sig"))
    parser.close()
    fields = _allianz_fields(parser.rows)
    dates = re.findall(r"\bUpdated in ([A-Za-z]+ 20\d\d)\b", " ".join(" ".join(parser.text).split()), re.I)
    fields.update(updated=dates[-1] if dates else None, card_checked=date.today().isoformat())
    return _merge_allianz_fields(archive, fields, "downloaded")


_ALLIANZ_CACHE_FIELDS = ("form", "head", "next", "head_kind", "updated", "card_checked")


def _read_allianz_cache(path, archive):
    if not path.is_file():
        return archive
    saved = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(saved, dict) or saved.get("url") != archive["url"]:
        return archive
    fields = {k: saved.get(k) for k in _ALLIANZ_CACHE_FIELDS}
    if any(not isinstance(fields[k], str) or not fields[k].strip() for k in ("form", "head", "next", "card_checked")):
        raise ValueError("Неполная сохранённая карточка Allianz.")
    if any(fields[k] is not None and not isinstance(fields[k], str) for k in ("head_kind", "updated")):
        raise ValueError("Некорректные подписи в сохранённой карточке Allianz.")
    retrieved = date.fromisoformat(fields["card_checked"])
    if archive.get("card_checked") and retrieved < date.fromisoformat(archive["card_checked"]):
        return archive
    return _merge_allianz_fields(archive, fields, "archive")


def _save_allianz_cache(path, card):
    path.parent.mkdir(parents=True, exist_ok=True)
    fields = {k: card.get(k) for k in ("url", *_ALLIANZ_CACHE_FIELDS)}
    with tempfile.TemporaryDirectory(dir=path.parent) as temp:
        pending = Path(temp) / path.name
        pending.write_text(json.dumps(fields, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(pending, path)


def load_allianz(archived, *, refresh=False, progress=True, cache_dir=None):
    """Прочитать карточки, отдельно обозначив результат загрузки и дату получения."""
    manual = {iso: _archived_card(card) for iso, card in archived.items()}
    cards = manual.copy()
    warnings = []
    if cache_dir is not None:
        cache_dir = Path(cache_dir)
        for iso, card in manual.items():
            if not re.fullmatch("[A-Z]{3}", iso):
                raise ValueError(f"Некорректный ISO3-код {iso}.")
            try:
                cards[iso] = _read_allianz_cache(cache_dir / f"{iso}.json", card)
            except (OSError, ValueError) as exc:
                warnings.append(f"{iso}: сохранённая карточка Allianz недоступна ({exc}).")
    if refresh and cards:
        with ThreadPoolExecutor(max_workers=4) as pool:
            pending = {iso: pool.submit(_current_allianz_card, card) for iso, card in manual.items()}
            for iso, future in pending.items():
                try:
                    cards[iso] = future.result()
                except (OSError, ValueError, HTTPException) as exc:
                    cards[iso]["status"] = "archive_after_error"
                    warnings.append(f"{iso}: используется архивная карточка Allianz ({exc}).")
                else:
                    if cache_dir is not None:
                        try:
                            _save_allianz_cache(cache_dir / f"{iso}.json", cards[iso])
                        except OSError as exc:
                            warnings.append(f"{iso}: карточка Allianz получена, но не сохранена в кэш ({exc}).")
                if progress:
                    print(f"Allianz {iso}: {cards[iso]['status']}", flush=True)
    return cards, warnings


import math
import os
import tempfile
from datetime import date
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter


def _pol_headers(year):
    return [
        "Страна", "Фактический лидер, русский", "Фактический лидер, английский",
        "Должность фактического лидера", "Дата вступления или начала непрерывного лидерства",
        "Ближайшие общенациональные выборы на дату проверки", "Полных лет непрерывного лидерства",
        "Как пришёл к власти", f"Территория под контролем, %, {year}", None,
        "Основной источник проверки", "Как пришёл к власти. Пояснение", "Коды источников проверки",
        "Что уточнено относительно WhoGov / Allianz", "Статус проверки",
        *[f"{field}, WhoGov {year}" for field in ("n_total", "n_individuals", "n_core", "n_minister")],
        "Дата прекращения текущих полномочий", "Партия текущего лидера",
        "Непрерывный стаж на дату проверки, полных лет", "Суммарный стаж на дату проверки, полных лет",
        *[f"{metric}, {group}, WhoGov {year}" for metric in ("Средний стаж", "Средний возраст")
          for group in ("total", "core", "minister")],
        f"Доля с известным возрастом, WhoGov {year}", f"Число партий, WhoGov {year}",
        f"Доля с указанной партией, WhoGov {year}",
        "Министр финансов на дату проверки", "Министр сельского хозяйства на дату проверки",
        "Министр обороны на дату проверки", "Министр иностранных дел на дату проверки",
        f"Тип режима, WhoGov {year}", "Форма правления, Allianz", "Выборы по Allianz",
        "Дата проверки", "Год показателей WhoGov", "Запрошенный год V-Dem",
        f"Лидер в исходном WhoGov {year}", "Уточнение министерских портфелей",
        "Статус показателя территории",
    ]


def _pol_number(value):
    try:
        number = float(value)
    except (ValueError, TypeError):
        return None
    if not math.isfinite(number):
        return None
    return int(number) if number.is_integer() else number


def _pol_date(value):
    if not value or isinstance(value, date):
        return value or None
    return date.fromisoformat(value)


def _pol_text(value):
    return None if value is None or str(value).strip().lower() in ("", "na", "nan") else value


def _pol_sheet(book, name, labels, widths, title, first_row=1, head_height=46):
    sheet = book.create_sheet(name)
    sheet.sheet_view.showGridLines = False
    sheet.sheet_properties.tabColor = "31546B"
    sheet.merge_cells(start_row=1, start_column=1, end_row=1, end_column=min(len(labels), 8))
    caption = sheet.cell(1, 1, title)
    caption.font = Font(name="Calibri", size=12, bold=True, color="24465C")
    caption.alignment = Alignment(vertical="center", indent=1)
    sheet.row_dimensions[1].height = 28
    header_row = first_row + 1
    fill = PatternFill("solid", fgColor="31546B")
    font = Font(name="Calibri", color="FFFFFF", bold=True, size=11)
    for index, (label, width) in enumerate(zip(labels, widths), 1):
        cell = sheet.cell(header_row, index, label)
        cell.fill, cell.font = fill, font
        cell.alignment = Alignment(vertical="center", wrap_text=True)
        sheet.column_dimensions[get_column_letter(index)].width = width
    sheet.row_dimensions[header_row].height = head_height
    sheet.freeze_panes = f"B{header_row + 1}"
    return sheet


def _pol_append(sheet, values, min_height=24, max_height=125):
    sheet.append(list(values))
    row_num = sheet.max_row
    stripe = PatternFill("solid", fgColor="F1F6F8")
    lines = 1
    for cell in sheet[row_num]:
        if row_num % 2 == 0:
            cell.fill = stripe
        cell.alignment = Alignment(vertical="center", wrap_text=True)
        if isinstance(cell.value, date):
            cell.number_format = "yyyy-mm-dd"
        elif isinstance(cell.value, str):
            # Строки HTML/CSV являются данными, в том числе когда начинаются со знака равенства.
            cell.data_type = "s"
            width = sheet.column_dimensions[cell.column_letter].width
            approx_width = max(1, int(width * 0.9))
            lines = max(lines, sum(max(1, math.ceil(len(part) / approx_width))
                                   for part in cell.value.splitlines()))
    sheet.row_dimensions[row_num].height = min(max_height, max(min_height, 16 * lines + 6))
    return row_num


def _pol_link(cell, url):
    if url and str(url).startswith(("https://", "http://")):
        cell.hyperlink = url
        cell.font = Font(name="Calibri", size=11, color="07598F", underline="single")


def write_politics_workbook(output_path, countries, whogov, territory, allianz, sources, definitions, year, manifest=None):
    """Записать проверенные сведения и статистику за выбранный год в одну книгу."""
    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    countries = list(countries)
    codes = {item["code"] for item in countries}
    if not codes or len(codes) != len(countries):
        raise ValueError("В выборке должны быть уникальные страны.")
    book = Workbook()
    book.remove(book.active)
    pol = _pol_sheet(book, "pol", _pol_headers(year),
                     [28, 32, 33, 39, 21, 64, 21, 29, 22, 3, 48, 70, 54, 83, 26, 20, 20, 20, 20,
                      23, 24, 21, 21, 22, 22, 22, 22, 22, 22, 22, 20, 22, 32, 32, 32, 34, 30, 44, 44,
                      18, 20, 20, 40, 80, 60],
                     "Политический блок | Дата проверки должностных лиц и выборов указана в столбце AN.")
    summary = _pol_sheet(book, "Сводка",
                         ["Страна", "Фактический лидер", "Должность", "Лидерство с", "Полных лет",
                          "Ближайшие общенациональные выборы", f"Контроль территории, %, {year}",
                          "Форма правления", "Проверено"],
                         [27, 32, 45, 17, 14, 55, 25, 41, 17],
                         f"Политический блок | Стран в выборке: {len(countries)}")
    wg_sheet = _pol_sheet(book, f"WhoGov_{year}", ["Страна", "ISO3", "Год", "Поле WhoGov",
                          "Исходная запись CSV", "Числовое значение"], [28, 11, 12, 35, 65, 28],
                          f"WhoGov Cross-sectional 4.0 | Данные за {year} год")
    vd_sheet = _pol_sheet(book, f"VDem_{year}", ["Страна", "ISO3", "Год", "Территория под контролем, %",
                          "Исходная запись CSV", "Наличие данных"], [28, 11, 12, 30, 30, 62],
                          f"V-Dem через Our World in Data | Доля территории под контролем государства, {year}")
    cards = _pol_sheet(book, "Allianz", ["Страна", "ISO3", "Форма правления, исходная", "Поле о лидере",
                       "Лидер в карточке", "Выборы в карточке", "Обновление карточки", "Дата чтения карточки",
                       "Режим получения", "Проверенный календарь", "Дата проверки календаря", "Источник Allianz"],
                       [28, 11, 40, 26, 42, 45, 25, 21, 43, 60, 23, 68], "Страновые карточки Allianz Trade")
    refs = _pol_sheet(book, "Источники", ["Код", "ISO3", "Какие поля подтверждены", "Организация",
                      "Публикация / обновление", "Дата проверки", "Ссылка", "Содержание проверки"],
                      [16, 12, 45, 39, 44, 18, 75, 79],
                      "Источники | Коды в столбце M листа pol относятся к дате проверки страны.")
    mode = {"archive": "Сохранённая карточка", "downloaded": "Поля получены с сайта",
            "archive_after_error": "Сохранённая карточка после ошибки загрузки"}
    checked_dates = {c["checked"] for c in countries}
    for country in countries:
        code, name = country["code"], country["name"]
        wg = whogov.get(code, {})
        checked, start = _pol_date(country["checked"]), _pol_date(country["start"])
        if start > checked:
            raise ValueError(f"{code}: начало полномочий позже даты проверки.")
        tenure = checked.year - start.year - ((checked.month, checked.day) < (start.month, start.day))
        raw_territory = territory.get(code, {}).get("Territory under state control")
        control = _pol_number(raw_territory)
        if control is not None and not 0 <= control <= 100:
            raise ValueError(f"{code}: процент контролируемой территории вне диапазона 0–100.")
        status = (f"Есть значение за {year}" if control is not None
                  else f"Нет значения {code} за {year} в выгрузке V-Dem / OWID")
        old_status = country.get("territory_status", "")
        if year == 2025 and old_status and old_status.startswith("Нет значения") == (control is None):
            status = old_status
        vrow = _pol_append(vd_sheet, [name, code, year, control, raw_territory, status])
        vd_sheet.cell(vrow, 4).number_format = "0.0##"
        for field, value in wg.items():
            r = _pol_append(wg_sheet, [name, code, year, field or "Номер строки CSV", value, _pol_number(value)])
            wg_sheet.cell(r, 5).number_format = "@"
        card = allianz[code]
        form = card.get("form_ru") or card.get("form")
        election_raw = card.get("next_ru") or card.get("next")
        card_checked = _pol_date(card.get("card_checked") or card.get("checked"))
        r = _pol_append(cards, [name, code, card.get("form"), card.get("head_kind"), card.get("head"),
                               card.get("next"), card.get("updated"), card_checked,
                               mode[card.get("status", "archive")], country["elections"], checked, card["url"]])
        _pol_link(cards.cell(r, 12), card["url"])
        values = [name, country["leader_ru"], country["leader_en"], country["post"], start, country["elections"],
                  tenure, country["entry"], control, None, country["primary_value"], country["story"],
                  country["source_ids_text"], country["notes"], f"Проверено {checked:%d.%m.%Y}",
                  *[_pol_number(wg.get(k)) for k in ("n_total", "n_individuals", "n_core", "n_minister")],
                  None, country["party"], tenure, tenure + country["prior_full_years"],
                  *[_pol_number(wg.get(k)) for k in ("average_total", "average_core", "average_minister",
                    "age_total", "age_core", "age_minister", "age_share", "n_party", "party_share")],
                  *[country["ministers"].get(k) for k in ("finance", "agriculture", "defense", "foreign")],
                  _pol_text(wg.get("system_category")), form, election_raw, checked, year if wg else None,
                  year, _pol_text(wg.get("leader")), country["agri_portfolio"] or None, status]
        r = _pol_append(pol, values)
        pol.cell(r, 9).number_format = "0.0##"
        for col in range(24, 30):
            pol.cell(r, col).number_format = "0.00"
        for col in (30, 32):
            pol.cell(r, col).number_format = "0.0%"
        _pol_link(pol.cell(r, 11), country["primary_url"])
        r = _pol_append(summary, [name, country["leader_ru"], country["post"], start, tenure,
                                  country["elections"], control, form, checked])
        summary.cell(r, 7).number_format = "0.0##"
    for sheet in (pol, summary, cards, vd_sheet, wg_sheet):
        sheet.auto_filter.ref = f"A2:{get_column_letter(sheet.max_column)}{sheet.max_row}"
    for src in sources:
        if src["country"] not in codes and not (src["country"] == "ALL" and src["checked"] in checked_dates):
            continue
        r = _pol_append(refs, [src["id"], src["country"], src["fields"], src.get("institution"), src["published"],
                               _pol_date(src["checked"]), src["url"], src["claim"]])
        _pol_link(refs.cell(r, 7), src["url"])
    refs.auto_filter.ref = f"A2:H{refs.max_row}"
    if manifest:
        refs.append([])
        _pol_append(refs, ["Технические сведения об исходных файлах"])
        _pol_append(refs, ["Имя файла", None, "SHA-256", "Размер, байты", "Получен", None, "Ссылка"])
        for file in manifest:
            r = _pol_append(refs, [file["name"], None, file.get("sha256"), file.get("bytes"),
                                   file.get("retrieved"), None, file.get("url")])
            _pol_link(refs.cell(r, 7), file.get("url"))
    if definitions:
        wg_sheet.append([])
        _pol_append(wg_sheet, [None, None, None, "Поле WhoGov", "Определение", "Источник"])
        for key, definition in definitions.items():
            _pol_append(wg_sheet, [None, None, None, key, definition, "W02"])
    book.properties.title = "Политический блок по странам"
    with tempfile.TemporaryDirectory(dir=target.parent) as temp_dir:
        temp_file = Path(temp_dir) / "politics.xlsx"
        try:
            book.save(temp_file)
        finally:
            book.close()
        os.replace(temp_file, target)
    return target


# Исходные записи проверок. Даты checked относятся к фактической проверке.
REGISTRY = json.loads(r'''{
  "countries": {
    "BRN": {
      "code": "BRN",
      "name": "Brunei Darussalam",
      "post": "султан и премьер-министр",
      "start": "1967-10-05",
      "party": "independent",
      "entry": "наследование престола",
      "story": "Унаследовал престол 05.10.1967 после отречения отца. Премьер-министр с 01.01.1984.",
      "elections": "Общенациональные выборы не предусмотрены.",
      "leader_ru": "Хассанал Болкиах",
      "leader_en": "Hassanal Bolkiah",
      "notes": "В WhoGov дата 04.10.1967; исправлена по PMO на 05.10.1967. Главой МИД стал принц Абдул Матин. В V-Dem нет значения за 2025 год.",
      "agri_portfolio": "Отдельного министра сельского хозяйства нет. Агросектор относится к Министерству экономики, торговли и промышленности; министр Abdul Manaf Metussin.",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Hassanal Bolkiah",
        "agriculture": null,
        "defense": "Hassanal Bolkiah",
        "foreign": "Prince Abdul Mateen"
      },
      "territory_status": "Нет значения BRN за 2025 в выгрузке V-Dem / OWID",
      "checked": "2026-11-06",
      "primary_value": "BRN01",
      "primary_url": "https://www.pmo.gov.bn/prime-minister/",
      "source_ids": [
        "BRN01",
        "BRN02",
        "BRN03",
        "A_BRN",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "BRN01; BRN02; BRN03; A_BRN; W01; W02; V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Brunei.html",
        "form": "Absolute monarchy",
        "head": "Hassanal Bolkiah (PM)",
        "next": "None",
        "updated": null,
        "form_ru": "Абсолютная монархия",
        "next_ru": "Нет",
        "head_kind": null,
        "checked": "2026-11-06"
      }
    },
    "VNM": {
      "code": "VNM",
      "name": "Viet Nam",
      "post": "генеральный секретарь ЦК КПВ и президент",
      "start": "2024-08-03",
      "party": "dcvn",
      "entry": "внутрипартийное избрание",
      "story": "Избран генеральным секретарем ЦК КПВ 03.08.2024; переизбран 23.01.2026. С 07.04.2026 одновременно президент страны.",
      "elections": "2031 – очередной парламентский цикл; точная дата не назначена.",
      "leader_ru": "То Лам",
      "leader_en": "To Lam",
      "notes": "Начало фактического лидерства связано с руководством КПВ. Парламентские выборы 15.03.2026 уже прошли. Министры финансов и агросектора обновлены.",
      "agri_portfolio": "Министр сельского хозяйства и окружающей среды.",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Ngo Van Tuan",
        "agriculture": "Trinh Viet Hung",
        "defense": "Phan Van Giang",
        "foreign": "Le Hoai Trung"
      },
      "territory_status": "Есть значение за 2025",
      "checked": "2026-11-06",
      "primary_value": "VNM01",
      "primary_url": "https://en.baochinhphu.vn/inaugural-address-of-general-secretary-of-communist-party-of-viet-nam-central-committee-11124080315413583.htm",
      "source_ids": [
        "VNM01",
        "VNM02",
        "VNM03",
        "VNM04",
        "VNM05",
        "A_VNM",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "VNM01; VNM02; VNM03; VNM04; VNM05; A_VNM; W01; W02; V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Vietnam.html",
        "form": "Communist party-led state",
        "head": "Tô Lâm (General Secretary of the Communist Party)",
        "next": "2026, legislative",
        "updated": "February 2026",
        "form_ru": "Государство под руководством коммунистической партии",
        "next_ru": "2026, парламентские",
        "head_kind": null,
        "checked": "2026-11-06"
      }
    },
    "IDN": {
      "code": "IDN",
      "name": "Indonesia",
      "post": "президент",
      "start": "2024-10-20",
      "party": "gerindra",
      "entry": "конкурентные выборы",
      "story": "Победил на президентских выборах 2024 года; вступил в должность 20.10.2024.",
      "elections": "2029 – президентские и парламентские; точная дата не назначена.",
      "leader_ru": "Прабово Субианто",
      "leader_en": "Prabowo Subianto",
      "notes": "Финансы: Suahasil Nazara с 14.09.2026. МИД: Arrmanatha Nasir с 01.10.2026. В общей карточке кабинета есть несогласованные годы; приоритет отдан актам назначения.",
      "agri_portfolio": "",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Suahasil Nazara",
        "agriculture": "Andi Amran Sulaiman",
        "defense": "Sjafrie Sjamsoeddin",
        "foreign": "Arrmanatha Nasir"
      },
      "territory_status": "Есть значение за 2025",
      "checked": "2026-11-06",
      "primary_value": "IDN01",
      "primary_url": "https://setkab.go.id/en/highlight-of-first-100-days-of-the-red-and-white-cabinet/",
      "source_ids": [
        "IDN01",
        "IDN02",
        "IDN03",
        "IDN04",
        "A_IDN",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "IDN01; IDN02; IDN03; IDN04; A_IDN; W01; W02; V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Indonesia.html",
        "form": "Presidential Republic",
        "head": "Prabowo Subianto (President)",
        "next": "2029 (legislative and presidential)",
        "updated": "February 2026",
        "form_ru": "Президентская республика",
        "next_ru": "2029, парламентские и президентские",
        "head_kind": null,
        "checked": "2026-11-06"
      }
    },
    "CHN": {
      "code": "CHN",
      "name": "China",
      "post": "генеральный секретарь ЦК КПК и председатель КНР",
      "start": "2012-11-15",
      "party": "cpc",
      "entry": "внутрипартийное избрание",
      "story": "Избран генеральным секретарем ЦК КПК 15.11.2012. Председатель КНР с марта 2013 года; срок лидерства считается с руководства КПК.",
      "elections": "2028 – плановый цикл ВНС, непрямое избрание; точная дата не назначена.",
      "leader_ru": "Си Цзиньпин",
      "leader_en": "Xi Jinping",
      "notes": "В WhoGov министр финансов ошибочно указан как Zheng Shanjie; проверено Lan Fo’an. Агросектор: Zhang Zhu. Год 2027 у Allianz не соответствует пятилетнему циклу ВНС.",
      "agri_portfolio": "",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Lan Fo'an",
        "agriculture": "Zhang Zhu",
        "defense": "Dong Jun",
        "foreign": "Wang Yi"
      },
      "territory_status": "Есть значение за 2025",
      "checked": "2026-11-06",
      "primary_value": "CHN01",
      "primary_url": "https://english.news.cn/20220429/4fa7d2b6c056413c94424b5ae2c76bc1/c.html",
      "source_ids": [
        "CHN01",
        "CHN02",
        "CHN03",
        "CHN04",
        "CHN05",
        "CHN06",
        "A_CHN",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "CHN01; CHN02; CHN03; CHN04; CHN05; CHN06; A_CHN; W01; W02; V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/China.html",
        "form": "Communist party-led state",
        "head": "Xi Jinping (General Secretary of the Communist Party)",
        "next": "2027, Legislative",
        "updated": "January 2026",
        "form_ru": "Государство под руководством коммунистической партии",
        "next_ru": "2027, парламентские",
        "head_kind": null,
        "checked": "2026-11-06"
      }
    },
    "MYS": {
      "code": "MYS",
      "name": "Malaysia",
      "post": "премьер-министр",
      "start": "2022-11-24",
      "party": "pkr",
      "entry": "конкурентные выборы",
      "story": "Назначен премьер-министром 24.11.2022 после парламентских выборов и формирования коалиционного большинства.",
      "elections": "Парламентские – не позднее февраля 2028; возможны раньше, дата не назначена.",
      "leader_ru": "Анвар Ибрагим",
      "leader_en": "Anwar Ibrahim",
      "notes": "Партия исправлена с umno в WhoGov на PKR. Предельный срок очередных выборов – февраль 2028.",
      "agri_portfolio": "",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Anwar Ibrahim",
        "agriculture": "Mohamad Sabu",
        "defense": "Mohamed Khaled Nordin",
        "foreign": "Mohamad Hasan"
      },
      "territory_status": "Есть значение за 2025",
      "checked": "2026-11-06",
      "primary_value": "MYS01",
      "primary_url": "https://www.pmo.gov.my/ms/beritabahasamelayu/anwar-ibrahim-dilantik-perdana-menteri-ke-10-3/",
      "source_ids": [
        "MYS01",
        "MYS02",
        "MYS03",
        "MYS04",
        "A_MYS",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "MYS01; MYS02; MYS03; MYS04; A_MYS; W01; W02; V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Malaysia.html",
        "form": "Constitutional Monarchy",
        "head": "Anwar Ibrahim (PM)",
        "next": "2028, legislative",
        "updated": "February 2026",
        "form_ru": "Конституционная монархия",
        "next_ru": "2028, парламентские",
        "head_kind": null,
        "checked": "2026-11-06"
      }
    },
    "SGP": {
      "code": "SGP",
      "name": "Singapore",
      "post": "премьер-министр",
      "start": "2024-05-15",
      "party": "pap",
      "entry": "политический преемник",
      "story": "Принял полномочия премьер-министра 15.05.2024 после Ли Сянь Луна. Продолжил руководить кабинетом после парламентских выборов 2025 года.",
      "elections": "2029 – президентские; парламентские – до 2030, точные даты не назначены.",
      "leader_ru": "Лоуренс Вонг",
      "leader_en": "Lawrence Wong",
      "notes": "Исправлена дата: 15.05.2024, у WhoGov – 15.04.2024. Ближайшие общенациональные выборы – президентские 2029, раньше парламентских 2030.",
      "agri_portfolio": "Отдельного министра сельского хозяйства нет. Продовольствие курирует Ministry of Sustainability and the Environment, министр Grace Fu Hai Yien; SFA подведомственно этому министерству.",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Lawrence Wong",
        "agriculture": null,
        "defense": "Chan Chun Sing",
        "foreign": "Vivian Balakrishnan"
      },
      "territory_status": "Есть значение за 2025",
      "checked": "2026-11-06",
      "primary_value": "SGP01",
      "primary_url": "https://www.pmo.gov.sg/newsroom/pm-lawrence-wong-at-the-swearing-in-ceremony-may-2024/",
      "source_ids": [
        "SGP01",
        "SGP02",
        "SGP03",
        "SGP04",
        "A_SGP",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "SGP01; SGP02; SGP03; SGP04; A_SGP; W01; W02; V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Singapore.html",
        "form": "Parliamentary Republic",
        "head": "Lawrence Wong (PM)",
        "next": "2030, general election",
        "updated": "February 2026",
        "form_ru": "Парламентская республика",
        "next_ru": "2030, всеобщие",
        "head_kind": null,
        "checked": "2026-11-06"
      }
    },
    "THA": {
      "code": "THA",
      "name": "Thailand",
      "post": "премьер-министр",
      "start": "2025-09-07",
      "party": "bjt",
      "entry": "парламентское избрание",
      "story": "Получил большинство голосов парламента 05.09.2025; королевское назначение 07.09.2025. Сформировал следующий кабинет после выборов 2026 года.",
      "elections": "2030 – очередной парламентский цикл; возможны досрочные, дата не назначена.",
      "leader_ru": "Анутин Чарнвиракул",
      "leader_en": "Anutin Charnvirakul",
      "notes": "В WhoGov 2025 указан другой лидер – Suriya Chungrungruangkit. Дата 07.09.2025 – королевское назначение Анутина; кабинет назначен 19.09.2025. Состав министров обновлен на кабинет 2026 года.",
      "agri_portfolio": "",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Ekniti Nitithanprapas",
        "agriculture": "Suriya Juangroongruangkit",
        "defense": "Adul Boonthumjaroen",
        "foreign": "Sihasak Phuangketkeow"
      },
      "territory_status": "Есть значение за 2025",
      "checked": "2026-11-06",
      "primary_value": "THA01",
      "primary_url": "https://thailand.prd.go.th/en/content/category/detail/id/48/iid/421551",
      "source_ids": [
        "THA01",
        "THA02",
        "A_THA",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "THA01; THA02; A_THA; W01; W02; V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Thailand.html",
        "form": "Constitutional Monarchy",
        "head": "Anutin Charnvirakul (Prime Minister)",
        "next": "2030, general",
        "updated": "February 2026",
        "form_ru": "Конституционная монархия",
        "next_ru": "2030, всеобщие",
        "head_kind": null,
        "checked": "2026-11-06"
      }
    },
    "PHL": {
      "code": "PHL",
      "name": "Philippines",
      "post": "президент",
      "start": "2022-06-30",
      "party": "pfp",
      "entry": "конкурентные выборы",
      "story": "Избран на президентских выборах 2022 года; вступил в должность 30.06.2022.",
      "elections": "2028 – президентские и парламентские.",
      "leader_ru": "Фердинанд Маркос-младший",
      "leader_en": "Ferdinand Marcos Jr.",
      "notes": "Министр финансов – Frederick Go; его полномочия подтверждены сообщением 06.11.2026. Имя Ralph Recto из WhoGov 2025 сохранено только в исходных данных.",
      "agri_portfolio": "",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Frederick D. Go",
        "agriculture": "Francisco Tiu Laurel Jr.",
        "defense": "Gilberto C. Teodoro Jr.",
        "foreign": "Ma. Theresa P. Lazaro"
      },
      "territory_status": "Есть значение за 2025",
      "checked": "2026-11-06",
      "primary_value": "PHL01",
      "primary_url": "https://pco.gov.ph/presidential-speech/speech-of-president-ferdinand-bongbong-romualdez-marcos-jr-during-his-inauguration/",
      "source_ids": [
        "PHL01",
        "PHL02",
        "PHL03",
        "PHL04",
        "PHL05",
        "PHL06",
        "PHL07",
        "A_PHL",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "PHL01; PHL02; PHL03; PHL04; PHL05; PHL06; PHL07; A_PHL; W01; W02; V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Philippines.html",
        "form": "Presidential Republic",
        "head": "Ferdinand Marcos Jr. (President)",
        "next": "2028, general election",
        "updated": "September 2026",
        "form_ru": "Президентская республика",
        "next_ru": "2028, всеобщие",
        "head_kind": null,
        "checked": "2026-11-06"
      }
    },
    "USA": {
      "code": "USA",
      "name": "United States",
      "post": "президент",
      "start": "2025-01-20",
      "party": "rep",
      "entry": "конкурентные выборы",
      "story": "Победил на выборах 2024 года; начал второй, непоследовательный срок 20.01.2025. Первый срок: 20.01.2017–20.01.2021.",
      "elections": "07.11.2028 – президентские и выборы Конгресса.",
      "leader_ru": "Дональд Трамп",
      "leader_en": "Donald Trump",
      "notes": "Непрерывный стаж считается заново с 20.01.2025; к суммарному добавлены 4 полных года первого срока. Выборы Конгресса 2026 уже прошли.",
      "agri_portfolio": "Министр обороны в текущей карточке Белого дома обозначен также как Secretary of War.",
      "prior_full_years": 4,
      "ministers": {
        "finance": "Scott Bessent",
        "agriculture": "Brooke Rollins",
        "defense": "Pete Hegseth",
        "foreign": "Marco Rubio"
      },
      "territory_status": "Есть значение за 2025",
      "checked": "2026-11-06",
      "primary_value": "USA01",
      "primary_url": "https://www.whitehouse.gov/remarks/2025/01/the-inaugural-address/",
      "source_ids": [
        "USA01",
        "USA02",
        "USA03",
        "USA04",
        "A_USA",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "USA01; USA02; USA03; USA04; A_USA; W01; W02; V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/United-States.html",
        "form": "Federal Republic",
        "head": "Donald TRUMP (President)",
        "next": "2026, legislative",
        "updated": "September 2026",
        "form_ru": "Федеративная республика",
        "next_ru": "2026, выборы Конгресса",
        "head_kind": null,
        "checked": "2026-11-06"
      }
    },
    "KOR": {
      "code": "KOR",
      "name": "Korea, Rep.",
      "post": "президент",
      "start": "2025-06-04",
      "party": "dpk",
      "entry": "конкурентные выборы",
      "story": "Избран на досрочных президентских выборах 03.06.2025 после отстранения предыдущего президента. Срок начался 04.06.2025.",
      "elections": "2028 – парламентские.",
      "leader_ru": "Ли Чжэ Мён",
      "leader_en": "Lee Jae Myung",
      "notes": "Учтены перестановки 2026 года: финансы – Lee Hyoung Il, оборона – Kang Shin-chul. Министры из WhoGov 2025 не использованы как действующие.",
      "agri_portfolio": "",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Lee Hyoung Il",
        "agriculture": "Song Miryung",
        "defense": "Kang Shin-chul",
        "foreign": "Cho Hyun"
      },
      "territory_status": "Есть значение за 2025",
      "checked": "2026-11-06",
      "primary_value": "KOR01",
      "primary_url": "https://www.korea.net/Government/Current-Affairs/National-Affairs?affairId=2796",
      "source_ids": [
        "KOR01",
        "KOR02",
        "KOR03",
        "KOR04",
        "KOR05",
        "A_KOR",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "KOR01; KOR02; KOR03; KOR04; KOR05; A_KOR; W01; W02; V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/South-Korea.html",
        "form": "Presidential Republic",
        "head": "Lee Jae Myung (President)",
        "next": "2028, legislative",
        "updated": "February 2026",
        "form_ru": "Президентская республика",
        "next_ru": "2028, парламентские",
        "head_kind": null,
        "checked": "2026-11-06"
      }
    },
    "JPN": {
      "code": "JPN",
      "name": "Japan",
      "post": "премьер-министр",
      "start": "2025-10-21",
      "party": "ldp",
      "entry": "парламентское избрание",
      "story": "Избрана премьер-министром парламентом 21.10.2025. Повторное формирование кабинета в 2026 году не прерывает непрерывное лидерство.",
      "elections": "2028 – выборы половины Палаты советников; нижняя палата может быть распущена раньше.",
      "leader_ru": "Санаэ Такаити",
      "leader_en": "Sanae Takaichi",
      "notes": "Лидер и министры WhoGov 2025 относились к кабинету Исибы. Текущий состав сверяется с официальной страницей посольства на 02.11.2026.",
      "agri_portfolio": "",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Satsuki Katayama",
        "agriculture": "Arata Takebe",
        "defense": "Shinjiro Koizumi",
        "foreign": "Toshimitsu Motegi"
      },
      "territory_status": "Есть значение за 2025",
      "checked": "2026-11-06",
      "primary_value": "JPN01",
      "primary_url": "https://japan.kantei.go.jp/104/actions/202510/21shimei.html",
      "source_ids": [
        "JPN01",
        "JPN02",
        "A_JPN",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "JPN01; JPN02; A_JPN; W01; W02; V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Japan.html",
        "form": "Parliamentary democracy with a Constitutional Monarchy",
        "head": "Sanae Takaichi (Prime Minister)",
        "next": "2028, Legislative (House of Councillors)",
        "updated": "October 2026",
        "form_ru": "Парламентская демократия, конституционная монархия",
        "next_ru": "2028, Палата советников",
        "head_kind": null,
        "checked": "2026-11-06"
      }
    },
    "MEX": {
      "code": "MEX",
      "name": "Mexico",
      "post": "президент",
      "start": "2024-10-01",
      "party": "morena",
      "entry": "конкурентные выборы",
      "story": "Победила на президентских выборах 2024 года; вступила в должность 01.10.2024 на шестилетний срок.",
      "elections": "2027 – Палата депутатов; 2030 – президентские.",
      "leader_ru": "Клаудия Шейнбаум",
      "leader_en": "Claudia Sheinbaum Pardo",
      "notes": "Агросектор – Columba Lopez вместо Julio Berdegue; МИД – Roberto Velasco с 01.04.2026. Ближайшие федеральные выборы – 2027, не 2030.",
      "agri_portfolio": "",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Edgar Amador Zamora",
        "agriculture": "Columba Jazmin Lopez Gutierrez",
        "defense": "Ricardo Trevilla Trejo",
        "foreign": "Roberto Velasco Alvarez"
      },
      "territory_status": "Есть значение за 2025",
      "checked": "2026-11-06",
      "primary_value": "MEX01",
      "primary_url": "https://www.gob.mx/presidencia/prensa/hoy-llegamos-las-mujeres-a-conducir-los-destinos-de-nuestra-hermosa-nacion-presidenta-claudia-sheinbaum",
      "source_ids": [
        "MEX01",
        "MEX02",
        "MEX03",
        "MEX04",
        "MEX05",
        "MEX06",
        "A_MEX",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "MEX01; MEX02; MEX03; MEX04; MEX05; MEX06; A_MEX; W01; W02; V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Mexico.html",
        "form": "Federal Republic",
        "head": "Claudia Sheinbaum Pardo (President)",
        "next": "2030, General Election",
        "updated": "January 2026",
        "form_ru": "Федеративная республика",
        "next_ru": "2030, всеобщие",
        "head_kind": null,
        "checked": "2026-11-06"
      }
    },
    "BRA": {
      "code": "BRA",
      "name": "Brazil",
      "post": "Президент",
      "start": "2023-01-01",
      "party": "pt",
      "entry": "Прямые президентские выборы",
      "story": "Победил во втором туре 30.10.2022 и вступил в должность 01.01.2023. Переизбран 25.10.2026. Новый срок начинается 05.01.2027.",
      "elections": "2030 – президентские и парламентские",
      "leader_ru": "Луис Инасиу Лула да Силва",
      "leader_en": "Luiz Inácio Lula da Silva",
      "notes": "В WhoGov начало указано как 01.12.2023. Дата вступления в должность по протоколу Конгресса – 01.01.2023. В 2026 году Dario Durigan сменил Fernando Haddad, а André de Paula – Carlos Fávaro.",
      "agri_portfolio": "Портфель сельского хозяйства – Министерство сельского хозяйства и животноводства. В суммарный стаж включены восемь лет двух сроков 2003–2010 годов.",
      "prior_full_years": 8,
      "ministers": {
        "finance": "Dario Durigan",
        "agriculture": "André de Paula",
        "defense": "José Múcio Monteiro Filho",
        "foreign": "Mauro Vieira"
      },
      "checked": "2026-11-20",
      "source_ids": [
        "BRA01",
        "BRA02",
        "BRA03",
        "BRA04",
        "BRA05",
        "BRA06",
        "BRA07",
        "BRA08",
        "A_BRA",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "BRA01, BRA02, BRA03, BRA04, BRA05, BRA06, BRA07, BRA08, A_BRA, W01, W02, V01",
      "primary_value": "https://www.tse.jus.br/comunicacao/noticias/2026/Outubro/presidente-do-tse-anuncia-reeleicao-de-lula-e-faz-balanco-do-2o-turno-das-eleicoes-2026",
      "primary_url": "https://www.tse.jus.br/comunicacao/noticias/2026/Outubro/presidente-do-tse-anuncia-reeleicao-de-lula-e-faz-balanco-do-2o-turno-das-eleicoes-2026",
      "territory_status": "Опубликовано за 2025 год",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Brazil.html",
        "form": "Presidential republic",
        "head": "Luiz Inácio Lula da Silva (President)",
        "next": "2030, presidential and legislative",
        "updated": "Октябрь 2026",
        "form_ru": "Президентская республика",
        "next_ru": "2030, президентские и парламентские",
        "head_kind": "Head of state",
        "checked": "2026-11-20"
      }
    },
    "IND": {
      "code": "IND",
      "name": "India",
      "post": "Премьер-министр",
      "start": "2014-05-26",
      "party": "bjp",
      "entry": "Назначение после парламентских выборов",
      "story": "Лидер Бхаратия джаната парти (BJP). Принёс присягу премьер-министра 26.05.2014, после парламентской победы BJP. В третий раз принёс присягу 09.06.2024.",
      "elections": "2027 – косвенные выборы президента. 2029 – очередные выборы в Лок сабху.",
      "leader_ru": "Нарендра Моди",
      "leader_en": "Narendra Modi",
      "notes": "В WhoGov указано 29.05.2014. Использована дата первой присяги 26.05.2014. Май 2029 у Allianz – ориентир для выборов в Лок сабху. Срок действующей палаты заканчивается 23.06.2029.",
      "agri_portfolio": "Глава государства – президент Драупади Мурму, в должности с 25.07.2022. Президента избирает коллегия выборщиков. Указанные министры возглавляют соответствующие ведомства на союзном уровне.",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Nirmala Sitharaman",
        "agriculture": "Shivraj Singh Chouhan",
        "defense": "Rajnath Singh",
        "foreign": "Subrahmanyam Jaishankar"
      },
      "checked": "2026-11-20",
      "source_ids": [
        "IND01",
        "IND02",
        "IND03",
        "IND04",
        "IND05",
        "IND06",
        "IND07",
        "A_IND",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "IND01, IND02, IND03, IND04, IND05, IND06, IND07, A_IND, W01, W02, V01",
      "primary_value": "https://www.pmindia.gov.in/en/pms-profile/",
      "primary_url": "https://www.pmindia.gov.in/en/pms-profile/",
      "territory_status": "Опубликовано за 2025 год",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/India.html",
        "form": "Federal Republic",
        "head": "Narendra Modi (PM)",
        "next": "May 2029, general",
        "updated": "Октябрь 2026",
        "form_ru": "Федеративная республика",
        "next_ru": "Май 2029, всеобщие",
        "head_kind": "Head of government",
        "checked": "2026-11-20"
      }
    },
    "SAU": {
      "code": "SAU",
      "name": "Saudi Arabia",
      "post": "Наследный принц и премьер-министр",
      "start": "2022-09-27",
      "party": "independent",
      "entry": "Назначение королевским указом",
      "story": "Наследный принц с 21.06.2017. Король Салман назначил его премьер-министром 27.09.2022. В августе 2026 года королевским указом подтверждено его руководство кабинетом.",
      "elections": "Общенациональные выборы не предусмотрены",
      "leader_ru": "Мухаммед ибн Салман Аль Сауд",
      "leader_en": "Mohammed bin Salman Al Saud",
      "notes": "Дата WhoGov 23.01.2015 совпадает с восшествием на престол короля Салмана. Для расчёта стажа Мухаммеда ибн Салмана взята документированная дата назначения премьер-министром, 27.09.2022. Allianz указывает короля в карточке страны и наследного принца как фактического лидера в тексте.",
      "agri_portfolio": "Салман ибн Абдул-Азиз Аль Сауд – король и глава государства. Abdulrahman Al-Fadley возглавляет Министерство окружающей среды, водных ресурсов и сельского хозяйства.",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Mohammed Al-Jadaan",
        "agriculture": "Abdulrahman Al-Fadley",
        "defense": "Khalid bin Salman Al Saud",
        "foreign": "Faisal bin Farhan Al Saud"
      },
      "checked": "2026-11-20",
      "source_ids": [
        "SAU01",
        "SAU02",
        "SAU03",
        "SAU04",
        "SAU05",
        "SAU06",
        "SAU07",
        "A_SAU",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "SAU01, SAU02, SAU03, SAU04, SAU05, SAU06, SAU07, A_SAU, W01, W02, V01",
      "primary_value": "https://www.spa.gov.sa/2387811",
      "primary_url": "https://www.spa.gov.sa/2387811",
      "territory_status": "Опубликовано за 2025 год",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Saudi-Arabia.html",
        "form": "Monarchy",
        "head": "King SALMAN bin Abdulaziz Al Saud",
        "next": "None",
        "updated": "Февраль 2026",
        "form_ru": "Монархия",
        "next_ru": "Нет",
        "head_kind": "Head of government",
        "checked": "2026-11-20"
      }
    },
    "TUR": {
      "code": "TUR",
      "name": "Turkiye",
      "post": "Президент",
      "start": "2003-03-14",
      "party": "akp",
      "entry": "Формирование правительства после парламентских выборов",
      "story": "Возглавил 59-е правительство 14.03.2003 как лидер Партии справедливости и развития (AKP). Президент с 28.08.2014. Переизбран во втором туре 28.05.2023.",
      "elections": "2028 – очередные президентские и парламентские",
      "leader_ru": "Реджеп Тайип Эрдоган",
      "leader_en": "Recep Tayyip Erdoğan",
      "notes": "Непрерывный стаж включает годы премьерства. Дата 14.03.2003 – образование кабинета по реестру парламента и WhoGov. Биография президентуры датирует вступление в обязанности премьера 15.03.2003.",
      "agri_portfolio": "Сельское хозяйство – Министерство сельского и лесного хозяйства. Оборона – Министерство национальной обороны. Финансы – Министерство казначейства и финансов.",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Mehmet Şimşek",
        "agriculture": "İbrahim Yumaklı",
        "defense": "Yaşar Güler",
        "foreign": "Hakan Fidan"
      },
      "checked": "2026-11-20",
      "source_ids": [
        "TUR01",
        "TUR02",
        "TUR03",
        "TUR04",
        "TUR05",
        "A_TUR",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "TUR01, TUR02, TUR03, TUR04, TUR05, A_TUR, W01, W02, V01",
      "primary_value": "https://cdn.tbmm.gov.tr/TbmmWeb/Albumler/Tbmm_Albumu/Cilt3.pdf",
      "primary_url": "https://cdn.tbmm.gov.tr/TbmmWeb/Albumler/Tbmm_Albumu/Cilt3.pdf",
      "territory_status": "Опубликовано за 2025 год",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Turkey.html",
        "form": "Presidential Republic",
        "head": "Recep Tayyip ERDOGAN (President)",
        "next": "2028, presidential and legislative",
        "updated": "Сентябрь 2026",
        "form_ru": "Президентская республика",
        "next_ru": "2028, президентские и парламентские",
        "head_kind": "Head of government",
        "checked": "2026-11-20"
      }
    },
    "ZAF": {
      "code": "ZAF",
      "name": "South Africa",
      "post": "Президент",
      "start": "2018-02-15",
      "party": "anc",
      "entry": "Избрание Национальной ассамблеей",
      "story": "Вступил в должность 15.02.2018 после отставки Джейкоба Зумы. Избран Национальной ассамблеей после выборов 2019 и 2024 годов. Возглавляет правительство национального единства. Партия – Африканский национальный конгресс (ANC).",
      "elections": "2029 – очередные выборы в Национальную ассамблею",
      "leader_ru": "Сирил Рамафоса",
      "leader_en": "Cyril Ramaphosa",
      "notes": "WhoGov за 2025 год указывает John Steenhuisen в сельском хозяйстве. С 01.07.2026 министр – Willie Aucamp. Поле МИД WhoGov содержит Na. Действующий министр Ronald Lamola подтверждён ведомством.",
      "agri_portfolio": "Президента избирает Национальная ассамблея. Министр международных отношений и сотрудничества занимает портфель иностранных дел.",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Enoch Godongwana",
        "agriculture": "Willie Aucamp",
        "defense": "Angie Motshekga",
        "foreign": "Ronald Lamola"
      },
      "checked": "2026-11-20",
      "source_ids": [
        "ZAF01",
        "ZAF02",
        "ZAF03",
        "ZAF04",
        "ZAF05",
        "ZAF06",
        "ZAF07",
        "A_ZAF",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "ZAF01, ZAF02, ZAF03, ZAF04, ZAF05, ZAF06, ZAF07, A_ZAF, W01, W02, V01",
      "primary_value": "https://www.presidency.gov.za/node/197",
      "primary_url": "https://www.presidency.gov.za/node/197",
      "territory_status": "Опубликовано за 2025 год",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/South-Africa.html",
        "form": "Republic",
        "head": "Cyril Ramaphosa (President)",
        "next": "2029, Legislative",
        "updated": "Февраль 2026",
        "form_ru": "Республика",
        "next_ru": "2029, парламентские",
        "head_kind": "Head of government",
        "checked": "2026-11-20"
      }
    },
    "DEU": {
      "code": "DEU",
      "name": "Germany",
      "post": "Федеральный канцлер",
      "start": "2025-05-06",
      "party": "cdu",
      "entry": "избрание Бундестагом по предложению федерального президента",
      "story": "6 мая 2025 года Бундестаг избрал Фридриха Мерца канцлером во втором туре. За него проголосовали 325 депутатов.",
      "elections": "30 января 2027 года Федеральное собрание изберёт президента. Очередные прямые выборы Бундестага должны состояться между 26 января и 25 марта 2029 года.",
      "leader_ru": "Фридрих Мерц",
      "leader_en": "Friedrich Merz",
      "notes": "Фактический лидер и четыре профильных министра совпадают со срезом WhoGov за 2025 год. Более ранние президентские выборы в 2027 году проходят косвенно.",
      "agri_portfolio": "Федеральное министерство сельского хозяйства, продовольствия и региональной идентичности.",
      "ministers": {
        "finance": "Lars Klingbeil",
        "agriculture": "Alois Rainer",
        "defense": "Boris Pistorius",
        "foreign": "Johann Wadephul"
      },
      "prior_full_years": 0,
      "territory_status": "Есть значение за 2025",
      "checked": "2026-12-01",
      "primary_value": "https://www.bundestag.de/dokumente/textarchiv/2025/kw19-de-kanzlerwahl-1062470",
      "primary_url": "https://www.bundestag.de/dokumente/textarchiv/2025/kw19-de-kanzlerwahl-1062470",
      "source_ids": [
        "DEU01",
        "DEU02",
        "DEU03",
        "DEU04",
        "A_DEU",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "DEU01, DEU02, DEU03, DEU04, A_DEU, W01, W02, V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Germany.html",
        "form": "Federal Republic",
        "head": "Friedrich Merz (Chancellor)",
        "next": "2029, legislative",
        "updated": "February 2026",
        "form_ru": "Федеративная республика",
        "next_ru": "2029 год, парламентские выборы",
        "head_kind": "Head of government",
        "checked": "2026-12-01"
      }
    },
    "ITA": {
      "code": "ITA",
      "name": "Italy",
      "post": "Председатель Совета министров",
      "start": "2022-10-22",
      "party": "fdi",
      "entry": "назначение президентом республики после парламентских выборов",
      "story": "После парламентских выборов 2022 года президент Серджо Маттарелла поручил Джордже Мелони сформировать правительство. Кабинет принёс присягу 22 октября 2022 года.",
      "elections": "В 2027 году ожидаются очередные выборы Палаты депутатов и Сената по завершении пятилетнего срока. Точный день голосования пока не объявлен.",
      "leader_ru": "Джорджа Мелони",
      "leader_en": "Giorgia Meloni",
      "notes": "Премьер-министр и руководители четырёх профильных ведомств совпадают со срезом WhoGov за 2025 год.",
      "agri_portfolio": "Министерство сельского хозяйства, продовольственного суверенитета и лесов.",
      "ministers": {
        "finance": "Giancarlo Giorgetti",
        "agriculture": "Francesco Lollobrigida",
        "defense": "Guido Crosetto",
        "foreign": "Antonio Tajani"
      },
      "prior_full_years": 0,
      "territory_status": "Есть значение за 2025",
      "checked": "2026-12-01",
      "primary_value": "https://www.quirinale.it/it/comunicato/cerimonia-giuramento-governo-meloni-1",
      "primary_url": "https://www.quirinale.it/it/comunicato/cerimonia-giuramento-governo-meloni-1",
      "source_ids": [
        "ITA01",
        "ITA02",
        "ITA03",
        "ITA04",
        "ITA05",
        "ITA06",
        "A_ITA",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "ITA01, ITA02, ITA03, ITA04, ITA05, ITA06, A_ITA, W01, W02, V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Italy.html",
        "form": "Republic",
        "head": "Giorgia Meloni (PM)",
        "next": "2027, legislative",
        "updated": "January 2026",
        "form_ru": "Республика",
        "next_ru": "2027 год, парламентские выборы",
        "head_kind": "Head of government",
        "checked": "2026-12-01"
      }
    },
    "GBR": {
      "code": "GBR",
      "name": "United Kingdom",
      "post": "Премьер-министр",
      "start": "2026-07-20",
      "party": "lab",
      "entry": "назначение монархом после выборов лидера правящей партии",
      "story": "17 июля 2026 года лейбористы избрали Энди Бёрнема лидером партии. 20 июля он сменил Кира Стармера на посту премьер-министра.",
      "elections": "Следующие выборы Палаты общин должны состояться не позднее 15 августа 2029 года. Возможен досрочный роспуск парламента.",
      "leader_ru": "Энди Бёрнем",
      "leader_en": "Andy Burnham",
      "notes": "После среза WhoGov за 2025 год сменились премьер-министр и главы всех четырёх ведомств. Джон Хили перешёл из Министерства обороны в Казначейство.",
      "agri_portfolio": "Аграрный портфель входит в компетенцию министра окружающей среды, продовольствия и сельских дел.",
      "ministers": {
        "finance": "John Healey",
        "agriculture": "Angela Eagle",
        "defense": "Wes Streeting",
        "foreign": "Ed Miliband"
      },
      "prior_full_years": 0,
      "territory_status": "Есть значение за 2025",
      "checked": "2026-12-01",
      "primary_value": "https://www.gov.uk/government/ministers/prime-minister",
      "primary_url": "https://www.gov.uk/government/ministers/prime-minister",
      "source_ids": [
        "GBR01",
        "GBR02",
        "GBR03",
        "GBR04",
        "GBR05",
        "A_GBR",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "GBR01, GBR02, GBR03, GBR04, GBR05, A_GBR, W01, W02, V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/United-Kingdom.html",
        "form": "Constitutional Monarchy",
        "head": "Andy Burnham (Prime Minister)",
        "next": "2029 (general)",
        "updated": "September 2026",
        "form_ru": "Конституционная монархия",
        "next_ru": "2029 год, всеобщие выборы",
        "checked": "2026-12-01",
        "head_kind": "Head of government"
      }
    },
    "FRA": {
      "code": "FRA",
      "name": "France",
      "post": "Президент",
      "start": "2017-05-14",
      "party": "larem",
      "entry": "прямые президентские выборы",
      "story": "Эмманюэль Макрон избран президентом 7 мая 2017 года, вступил в должность 14 мая и переизбран 24 апреля 2022 года. Оба срока непрерывны.",
      "elections": "Президентские выборы назначены на 18 апреля 2027 года, второй тур – на 2 мая. Очередные выборы Национального собрания ожидаются в 2029 году при отсутствии досрочного роспуска.",
      "leader_ru": "Эмманюэль Макрон",
      "leader_en": "Emmanuel Macron",
      "notes": "WhoGov указывает президентом Макрона (код партии larem, нынешнее название – Renaissance). Правительство возглавляет Себастьен Лекорню. После среза WhoGov сменились главы ведомств финансов и обороны. Allianz относит парламентские выборы к 2027 году, официальный календарь – к 2029 году при отсутствии роспуска.",
      "agri_portfolio": "Министерство сельского хозяйства, продовольствия и продовольственного суверенитета.",
      "ministers": {
        "finance": "Roland Lescure",
        "agriculture": "Annie Genevard",
        "defense": "Catherine Vautrin",
        "foreign": "Jean-Noël Barrot"
      },
      "prior_full_years": 0,
      "territory_status": "Есть значение за 2025",
      "checked": "2026-12-01",
      "primary_value": "https://www.elysee.fr/emmanuel-macron",
      "primary_url": "https://www.elysee.fr/emmanuel-macron",
      "source_ids": [
        "FRA01",
        "FRA02",
        "FRA03",
        "FRA04",
        "FRA05",
        "FRA06",
        "A_FRA",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "FRA01, FRA02, FRA03, FRA04, FRA05, FRA06, A_FRA, W01, W02, V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/France.html",
        "form": "Semi-presidential republic",
        "head": "Emmanuel Macron (President)",
        "next": "2027, presidential and legislative",
        "updated": "September 2026",
        "form_ru": "Полупрезидентская республика",
        "next_ru": "2027 год, президентские и парламентские выборы (по карточке Allianz)",
        "head_kind": "Head of state",
        "checked": "2026-12-01"
      }
    },
    "CAN": {
      "code": "CAN",
      "name": "Canada",
      "post": "Премьер-министр",
      "start": "2025-03-14",
      "party": "lp",
      "entry": "назначение генерал-губернатором после выборов лидера правящей партии",
      "story": "9 марта 2025 года Марк Карни возглавил Либеральную партию. 14 марта он принёс присягу как премьер-министр. Федеральные выборы прошли 28 апреля 2025 года.",
      "elections": "По федеральному избирательному календарю следующие выборы Палаты общин запланированы на 15 октября 2029 года. Возможны досрочные выборы.",
      "leader_ru": "Марк Карни",
      "leader_en": "Mark Carney",
      "notes": "Премьер-министр и главы четырёх ведомств совпадают со срезом WhoGov за 2025 год. Написание имён уточнено по федеральным ведомствам.",
      "agri_portfolio": "Министр сельского хозяйства и агропродовольствия.",
      "ministers": {
        "finance": "François-Philippe Champagne",
        "agriculture": "Heath MacDonald",
        "defense": "David J. McGuinty",
        "foreign": "Anita Anand"
      },
      "prior_full_years": 0,
      "territory_status": "Есть значение за 2025",
      "checked": "2026-12-01",
      "primary_value": "https://www.pm.gc.ca/en/news/news-releases/2025/03/14/swearing-30th-canadian-ministry",
      "primary_url": "https://www.pm.gc.ca/en/news/news-releases/2025/03/14/swearing-30th-canadian-ministry",
      "source_ids": [
        "CAN01",
        "CAN02",
        "CAN03",
        "CAN04",
        "CAN05",
        "CAN06",
        "CAN07",
        "CAN08",
        "A_CAN",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "CAN01, CAN02, CAN03, CAN04, CAN05, CAN06, CAN07, CAN08, A_CAN, W01, W02, V01",
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Canada.html",
        "form": "Constitutional parliamentary monarchy",
        "head": "Mark Carney (PM)",
        "next": "2029, legislative",
        "updated": "September 2026",
        "form_ru": "Конституционная парламентская монархия",
        "next_ru": "2029 год, парламентские выборы",
        "checked": "2026-12-01",
        "head_kind": "Head of government"
      }
    },
    "AUS": {
      "code": "AUS",
      "name": "Australia",
      "post": "Премьер-министр",
      "start": "2022-05-23",
      "party": "alp",
      "entry": "Назначение генерал-губернатором после парламентских выборов",
      "story": "Австралийская лейбористская партия победила на федеральных выборах в мае 2022 года. Албанизи принёс присягу 23.05.2022. После выборов 03.05.2025 лейбористы сохранили большинство, и 13.05.2025 Албанизи начал второй срок.",
      "elections": "Палата представителей – до 23.09.2028. При совмещении с выборами половины Сената – до 20.05.2028. Это предельные сроки.",
      "leader_ru": "Энтони Албанизи",
      "leader_en": "Anthony Albanese",
      "notes": "Премьер-министр и руководители четырёх портфелей совпадают со срезом WhoGov за 2025 год. Должность Minister for Finance занимает Кэти Галлахер. Отдельную должность казначея (Treasurer) занимает Джим Чалмерс.",
      "agri_portfolio": "Джули Коллинз возглавляет Министерство сельского хозяйства, рыболовства и лесного хозяйства.",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Katy Gallagher",
        "agriculture": "Julie Collins",
        "defense": "Richard Marles",
        "foreign": "Penny Wong"
      },
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Australia.html",
        "form": "Constitutional parliamentary monarchy",
        "head": "Anthony Albanese (Prime Minister)",
        "next": "By September 2028, Federal Elections",
        "updated": "Октябрь 2026",
        "form_ru": "Конституционная парламентская монархия",
        "next_ru": "Федеральные выборы до сентября 2028 года",
        "head_kind": "Head of government",
        "checked": "2026-12-01"
      },
      "checked": "2026-12-01",
      "source_ids": [
        "AUS01",
        "AUS02",
        "AUS03",
        "AUS04",
        "A_AUS",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "AUS01, AUS02, AUS03, AUS04, A_AUS, W01, W02, V01",
      "primary_url": "https://www.pm.gov.au/about-prime-minister",
      "primary_value": "https://www.pm.gov.au/about-prime-minister",
      "territory_status": "Опубликовано за 2025 год"
    },
    "ARG": {
      "code": "ARG",
      "name": "Argentina",
      "post": "Президент",
      "start": "2023-12-10",
      "party": "lla",
      "entry": "Прямые президентские выборы",
      "story": "Кандидат La Libertad Avanza Хавьер Милей получил 55,65% голосов во втором туре 19.11.2023 и вступил в должность 10.12.2023.",
      "elections": "2027 год – президентские выборы и частичное обновление обеих палат Конгресса.",
      "leader_ru": "Хавьер Милей",
      "leader_en": "Javier Milei",
      "notes": "По сравнению со срезом WhoGov за 2025 год сменились два министра. Оборону вместо Луиса Петри возглавляет Карлос Альберто Прести, иностранные дела вместо Херардо Вертейна – Пабло Кирно. Финансовый портфель представляет министр экономики Луис Капуто.",
      "agri_portfolio": "В Министерстве экономики за сельское хозяйство, животноводство и рыболовство отвечает государственный секретарь Серхио Ираэта. Отдельной министерской должности нет.",
      "prior_full_years": 0,
      "ministers": {
        "finance": "Luis Caputo",
        "agriculture": null,
        "defense": "Carlos Alberto Presti",
        "foreign": "Pablo Quirno"
      },
      "allianz": {
        "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Argentina.html",
        "form": "Presidential republic",
        "head": "Javier Milei (President)",
        "next": "2027, Presidential and Legislative",
        "updated": "Сентябрь 2026",
        "form_ru": "Президентская республика",
        "next_ru": "2027, президентские и парламентские выборы",
        "head_kind": "Head of state",
        "checked": "2026-12-01"
      },
      "checked": "2026-12-01",
      "source_ids": [
        "ARG01",
        "ARG02",
        "ARG03",
        "ARG04",
        "ARG05",
        "ARG06",
        "A_ARG",
        "W01",
        "W02",
        "V01"
      ],
      "source_ids_text": "ARG01, ARG02, ARG03, ARG04, ARG05, ARG06, A_ARG, W01, W02, V01",
      "primary_url": "https://www.argentina.gob.ar/noticias/el-presidente-milei-recibio-al-papa-leon-xiv-con-una-ceremonia-de-bienvenida-en-casa-rosada",
      "primary_value": "https://www.argentina.gob.ar/noticias/el-presidente-milei-recibio-al-papa-leon-xiv-con-una-ceremonia-de-bienvenida-en-casa-rosada",
      "territory_status": "Опубликовано за 2025 год"
    }
  },
  "sources": [
    {
      "id": "W01",
      "country": "ALL",
      "fields": "whogov_all_fields",
      "url": "https://www.sv.uio.no/isv/english/research/projects/getgov/whogov-4.0/whogov_crosssectional_v4.0.csv",
      "published": "версия 4.0, опубликована 30.05.2026; наблюдения 2025",
      "checked": "2026-11-06",
      "claim": "Оригинальная выгрузка WhoGov. Показатели состава, возраста и стажа правительства относятся к 2025 году.",
      "institution": null
    },
    {
      "id": "W02",
      "country": "ALL",
      "fields": "definitions",
      "url": "https://politicscentre.nuffield.ox.ac.uk/media/4117/whogov_codebook.pdf",
      "published": "кодбук WhoGov",
      "checked": "2026-11-06",
      "claim": "Определения переменных n_total, n_individuals, n_core, n_minister, average_*, age_*, party_share и system_category.",
      "institution": null
    },
    {
      "id": "V01",
      "country": "ALL",
      "fields": "territory_2025",
      "url": "https://ourworldindata.org/grapher/percentage-of-territory-controlled-by-government",
      "published": "V-Dem (2026), наблюдения 2025; обновление 17.03.2026",
      "checked": "2026-11-06",
      "claim": "Экспертная центральная оценка доли территории под эффективным контролем правительства. Значения сохранены без округления.",
      "institution": null
    },
    {
      "id": "BRN01",
      "country": "BRN",
      "fields": "leader, start, post, finance, defense",
      "url": "https://www.pmo.gov.bn/prime-minister/",
      "published": "страница действующего премьер-министра",
      "checked": "2026-11-06",
      "claim": "Султан с 5 октября 1967 года; премьер-министр, министр финансов и министр обороны.",
      "institution": null
    },
    {
      "id": "BRN02",
      "country": "BRN",
      "fields": "foreign",
      "url": "https://www.mfa.gov.bn/site/home-mfa40.aspx",
      "published": "2 ноября 2026; действующая страница",
      "checked": "2026-11-06",
      "claim": "МИД возглавляет Prince Abdul Mateen.",
      "institution": null
    },
    {
      "id": "BRN03",
      "country": "BRN",
      "fields": "cabinet, agriculture_portfolio",
      "url": "https://www.pmo.gov.bn/titah-perutusan-kdymm-sempena-rombakan-dan-pelantikan-menteri-menteri-kabinet-dan-timbalan-timbalan-menteri-yang-baharu-2026/",
      "published": "4 июня 2026",
      "checked": "2026-11-06",
      "claim": "Перестановки кабинета; MPRT переименовано в Министерство экономики, торговли и промышленности; министр Abdul Manaf Metussin.",
      "institution": null
    },
    {
      "id": "VNM01",
      "country": "VNM",
      "fields": "leader, start, party, entry",
      "url": "https://en.baochinhphu.vn/inaugural-address-of-general-secretary-of-communist-party-of-viet-nam-central-committee-11124080315413583.htm",
      "published": "3 августа 2024",
      "checked": "2026-11-06",
      "claim": "Избрание генеральным секретарем ЦК КПВ.",
      "institution": null
    },
    {
      "id": "VNM02",
      "country": "VNM",
      "fields": "post, leader",
      "url": "https://en.baochinhphu.vn/general-secretary-to-lam-unanimously-elected-as-state-president-of-viet-nam-111260407092432176.htm",
      "published": "7 апреля 2026",
      "checked": "2026-11-06",
      "claim": "Избрание То Лама президентом на срок 2026–2031.",
      "institution": null
    },
    {
      "id": "VNM03",
      "country": "VNM",
      "fields": "finance, agriculture",
      "url": "https://en.baochinhphu.vn/central-steering-committee-on-national-target-program-for-20262035-founded-111261014103538059.htm",
      "published": "14 октября 2026",
      "checked": "2026-11-06",
      "claim": "В составе комитета названы Minister of Finance Ngo Van Tuan и Minister of Agriculture and Environment Trinh Viet Hung.",
      "institution": null
    },
    {
      "id": "VNM04",
      "country": "VNM",
      "fields": "defense, foreign",
      "url": "https://en.baochinhphu.vn/prime-minister-le-minh-hung-starts-official-visit-to-laos-111261008150422679.htm",
      "published": "8 октября 2026",
      "checked": "2026-11-06",
      "claim": "В делегации названы министр обороны Phan Van Giang и министр иностранных дел Le Hoai Trung.",
      "institution": null
    },
    {
      "id": "VNM05",
      "country": "VNM",
      "fields": "elections",
      "url": "https://en.baochinhphu.vn/general-election-begins-nationwide-111260315082355505.htm",
      "published": "15 марта 2026",
      "checked": "2026-11-06",
      "claim": "Депутаты нового парламента избраны на пятилетний срок 2026–2031; 2031 указан как плановый цикл.",
      "institution": null
    },
    {
      "id": "IDN01",
      "country": "IDN",
      "fields": "leader, start",
      "url": "https://setkab.go.id/en/highlight-of-first-100-days-of-the-red-and-white-cabinet/",
      "published": "29 января 2025",
      "checked": "2026-11-06",
      "claim": "Официальное описание инаугурации Прабово 20 октября 2024 года.",
      "institution": null
    },
    {
      "id": "IDN02",
      "country": "IDN",
      "fields": "finance",
      "url": "https://www.kemenkeu.go.id/en/profile/profile-pejabat/menteri-keuangan",
      "published": "действующая биография; 14 сентября 2026",
      "checked": "2026-11-06",
      "claim": "Suahasil Nazara занимает должность министра финансов с 14 сентября 2026 года.",
      "institution": null
    },
    {
      "id": "IDN03",
      "country": "IDN",
      "fields": "foreign",
      "url": "https://kemlu.go.id/en/berita/presiden-prabowo-lantik-arrmanatha-nasir-sebagai-menteri-luar-negeri?type=publication",
      "published": "2 октября 2026",
      "checked": "2026-11-06",
      "claim": "Arrmanatha Nasir вступил в должность министра иностранных дел 1 октября 2026 года.",
      "institution": null
    },
    {
      "id": "IDN04",
      "country": "IDN",
      "fields": "agriculture, defense",
      "url": "https://setkab.go.id/profil-kabinet/",
      "published": "действующий реестр кабинета",
      "checked": "2026-11-06",
      "claim": "Министр сельского хозяйства Andi Amran Sulaiman; министр обороны Sjafrie Sjamsoeddin.",
      "institution": null
    },
    {
      "id": "CHN01",
      "country": "CHN",
      "fields": "leader, start, entry",
      "url": "https://english.news.cn/20220429/4fa7d2b6c056413c94424b5ae2c76bc1/c.html",
      "published": "29 апреля 2022",
      "checked": "2026-11-06",
      "claim": "Си Цзиньпин избран генеральным секретарем 15 ноября 2012 года.",
      "institution": null
    },
    {
      "id": "CHN02",
      "country": "CHN",
      "fields": "finance",
      "url": "https://www.mof.gov.cn/en/news/mn/202610/t20261027_4003582.htm",
      "published": "29 сентября 2026; страница октября 2026",
      "checked": "2026-11-06",
      "claim": "Министр финансов Lan Fo’an.",
      "institution": null
    },
    {
      "id": "CHN03",
      "country": "CHN",
      "fields": "agriculture",
      "url": "https://english.moa.gov.cn/news_522/202610/t20261012_301658.html",
      "published": "10 октября 2026",
      "checked": "2026-11-06",
      "claim": "Министр сельского хозяйства и сельских дел Zhang Zhu.",
      "institution": null
    },
    {
      "id": "CHN04",
      "country": "CHN",
      "fields": "defense",
      "url": "https://eng.mod.gov.cn/2025xb/N/T/16486875.html",
      "published": "16 сентября 2026",
      "checked": "2026-11-06",
      "claim": "Министр обороны Dong Jun.",
      "institution": null
    },
    {
      "id": "CHN05",
      "country": "CHN",
      "fields": "foreign, leader",
      "url": "https://www.mfa.gov.cn/eng/xw/fyrbt/202611/t20261102_12051648.html",
      "published": "2 ноября 2026",
      "checked": "2026-11-06",
      "claim": "Президент Xi Jinping; министр иностранных дел Wang Yi.",
      "institution": null
    },
    {
      "id": "CHN06",
      "country": "CHN",
      "fields": "elections",
      "url": "https://english.www.gov.cn/archive/laws_regulations/201911/20/content_WS5ed8856ec6d0b3f0e9499913.html",
      "published": "Конституция, редакция после поправок 2018",
      "checked": "2026-11-06",
      "claim": "Статья 60 устанавливает пятилетний срок ВНС. Для созыва 2023 года плановый следующий цикл – 2028; это расчет цикла, дата не объявлена.",
      "institution": null
    },
    {
      "id": "MYS01",
      "country": "MYS",
      "fields": "leader, start, entry",
      "url": "https://www.pmo.gov.my/ms/beritabahasamelayu/anwar-ibrahim-dilantik-perdana-menteri-ke-10-3/",
      "published": "24 ноября 2022",
      "checked": "2026-11-06",
      "claim": "Официальное сообщение о назначении Анвара премьер-министром.",
      "institution": null
    },
    {
      "id": "MYS02",
      "country": "MYS",
      "fields": "finance, agriculture, defense, foreign",
      "url": "https://www.pmo.gov.my/en/cabinet/",
      "published": "действующая страница кабинета",
      "checked": "2026-11-06",
      "claim": "Финансы: Anwar Ibrahim; сельское хозяйство: Mohamad Sabu; оборона: Mohamed Khaled Nordin; МИД: Mohamad Hasan.",
      "institution": null
    },
    {
      "id": "MYS03",
      "country": "MYS",
      "fields": "party",
      "url": "https://www.bernama.com/en/news.php?id=2595257",
      "published": "16 августа 2026",
      "checked": "2026-11-06",
      "claim": "Анвар назван президентом Parti Keadilan Rakyat.",
      "institution": null
    },
    {
      "id": "MYS04",
      "country": "MYS",
      "fields": "elections",
      "url": "https://bernama.com/en/general/news.php?id=2606346",
      "published": "12 сентября 2026",
      "checked": "2026-11-06",
      "claim": "Глава МВД подтвердил крайний срок очередных всеобщих выборов – февраль 2028.",
      "institution": null
    },
    {
      "id": "SGP01",
      "country": "SGP",
      "fields": "leader, start, entry",
      "url": "https://www.pmo.gov.sg/newsroom/pm-lawrence-wong-at-the-swearing-in-ceremony-may-2024/",
      "published": "15 мая 2024",
      "checked": "2026-11-06",
      "claim": "Инаугурационная речь премьер-министра Лоуренса Вонга.",
      "institution": null
    },
    {
      "id": "SGP02",
      "country": "SGP",
      "fields": "finance, defense, foreign, agriculture_portfolio",
      "url": "https://www.pmo.gov.sg/about-us/the-cabinet/",
      "published": "27 июля 2026",
      "checked": "2026-11-06",
      "claim": "Действующий состав кабинета: Wong, Chan Chun Sing, Vivian Balakrishnan; продовольственный портфель MSE – Grace Fu.",
      "institution": null
    },
    {
      "id": "SGP03",
      "country": "SGP",
      "fields": "elections",
      "url": "https://www.eld.gov.sg/faq_voters.html",
      "published": "действующая страница избирательного ведомства",
      "checked": "2026-11-06",
      "claim": "ELD прямо называет президентские выборы 2029 года следующими выборами.",
      "institution": null
    },
    {
      "id": "SGP04",
      "country": "SGP",
      "fields": "agriculture_portfolio",
      "url": "https://fhd2hub.sfa.gov.sg/",
      "published": "действующая страница SFA",
      "checked": "2026-11-06",
      "claim": "SFA – ведомство Ministry of Sustainability and the Environment.",
      "institution": null
    },
    {
      "id": "THA01",
      "country": "THA",
      "fields": "leader, start, party, entry",
      "url": "https://thailand.prd.go.th/en/content/category/detail/id/48/iid/421551",
      "published": "7 сентября 2025",
      "checked": "2026-11-06",
      "claim": "Королевское назначение лидера Bhumjaithai после голосования парламента.",
      "institution": null
    },
    {
      "id": "THA02",
      "country": "THA",
      "fields": "finance, agriculture, defense, foreign",
      "url": "https://thailand.prd.go.th/en/content/category/detail/id/48/iid/490252",
      "published": "31 марта 2026",
      "checked": "2026-11-06",
      "claim": "Новый кабинет: Ekniti Nitithanprapas, Suriya Juangroongruangkit, Adul Boonthumjaroen, Sihasak Phuangketkeow.",
      "institution": null
    },
    {
      "id": "PHL01",
      "country": "PHL",
      "fields": "leader, start, entry",
      "url": "https://pco.gov.ph/presidential-speech/speech-of-president-ferdinand-bongbong-romualdez-marcos-jr-during-his-inauguration/",
      "published": "30 июня 2022",
      "checked": "2026-11-06",
      "claim": "Инаугурационная речь президента Маркоса.",
      "institution": null
    },
    {
      "id": "PHL02",
      "country": "PHL",
      "fields": "finance",
      "url": "https://www.dof.gov.ph/secretarys-page/",
      "published": "действующая биография",
      "checked": "2026-11-06",
      "claim": "Министр финансов Frederick D. Go.",
      "institution": null
    },
    {
      "id": "PHL03",
      "country": "PHL",
      "fields": "finance",
      "url": "https://www.pna.gov.ph/article/frederick-go-stays-as-dof-chief-to-sustain-fiscal-reforms",
      "published": "6 ноября 2026",
      "checked": "2026-11-06",
      "claim": "Государственное агентство подтвердило сохранение Frederick Go в должности министра финансов.",
      "institution": null
    },
    {
      "id": "PHL04",
      "country": "PHL",
      "fields": "agriculture",
      "url": "https://www.da.gov.ph/",
      "published": "действующая страница; новости 5 ноября 2026",
      "checked": "2026-11-06",
      "claim": "Министр сельского хозяйства Francisco Tiu Laurel Jr.",
      "institution": null
    },
    {
      "id": "PHL05",
      "country": "PHL",
      "fields": "defense",
      "url": "https://pco.gov.ph/news_releases/ph-defense-chief-highlights-unity-sovereignty-clarity-in-purpose-and-open-dialogue-at-the-asean-defence-ministers-meeting/",
      "published": "28 октября 2026",
      "checked": "2026-11-06",
      "claim": "Министр национальной обороны Gilberto Teodoro Jr.",
      "institution": null
    },
    {
      "id": "PHL06",
      "country": "PHL",
      "fields": "foreign",
      "url": "https://pco.gov.ph/news_releases/joint-statement-between-the-philippine-secretary-of-foreign-affairs-and-the-new-zealand-minister-of-foreign-affairs/",
      "published": "2026",
      "checked": "2026-11-06",
      "claim": "Министр иностранных дел Ma. Theresa Lazaro.",
      "institution": null
    },
    {
      "id": "PHL07",
      "country": "PHL",
      "fields": "elections",
      "url": "https://www.comelec.gov.ph/?r=2028NLE%2FResolutions",
      "published": "15 октября 2026",
      "checked": "2026-11-06",
      "claim": "Раздел решений COMELEC по выборам 2028 года.",
      "institution": null
    },
    {
      "id": "USA01",
      "country": "USA",
      "fields": "leader, start, entry",
      "url": "https://www.whitehouse.gov/remarks/2025/01/the-inaugural-address/",
      "published": "20 января 2025",
      "checked": "2026-11-06",
      "claim": "Инаугурационная речь Трампа.",
      "institution": null
    },
    {
      "id": "USA02",
      "country": "USA",
      "fields": "leader, prior_terms",
      "url": "https://www.whitehouse.gov/administration/donald-j-trump/",
      "published": "действующая биография",
      "checked": "2026-11-06",
      "claim": "Трамп – 45-й и 47-й президент; предыдущая администрация длилась четыре года.",
      "institution": null
    },
    {
      "id": "USA03",
      "country": "USA",
      "fields": "finance, agriculture, defense, foreign",
      "url": "https://www.whitehouse.gov/administration/cabinet/",
      "published": "действующая страница кабинета",
      "checked": "2026-11-06",
      "claim": "Bessent, Rollins, Hegseth, Rubio.",
      "institution": null
    },
    {
      "id": "USA04",
      "country": "USA",
      "fields": "elections",
      "url": "https://www.usa.gov/presidential-election-process",
      "published": "действующая страница",
      "checked": "2026-11-06",
      "claim": "Следующие президентские выборы назначены на 7 ноября 2028 года.",
      "institution": null
    },
    {
      "id": "KOR01",
      "country": "KOR",
      "fields": "leader, start",
      "url": "https://www.korea.net/Government/Current-Affairs/National-Affairs?affairId=2796",
      "published": "действующая страница президента",
      "checked": "2026-11-06",
      "claim": "Начало срока Ли Чжэ Мёна – 4 июня 2025 года.",
      "institution": null
    },
    {
      "id": "KOR02",
      "country": "KOR",
      "fields": "finance",
      "url": "https://english.mofe.go.kr/co/selectAboutMosf.do?boardCd=C0001",
      "published": "22 сентября 2026",
      "checked": "2026-11-06",
      "claim": "Lee Hyoung Il – заместитель премьера и министр финансов и экономики с сентября 2026 года.",
      "institution": null
    },
    {
      "id": "KOR03",
      "country": "KOR",
      "fields": "agriculture",
      "url": "https://www.mafra.go.kr/english/2879/subview.do",
      "published": "действующая биография",
      "checked": "2026-11-06",
      "claim": "Министр сельского хозяйства Song Miryung.",
      "institution": null
    },
    {
      "id": "KOR04",
      "country": "KOR",
      "fields": "defense",
      "url": "https://english.motir.go.kr/eng/article/EATCLdfa319ada",
      "published": "5 ноября 2026",
      "checked": "2026-11-06",
      "claim": "Официальный пресс-центр MOTIR называет Kang Shin-chul министром обороны в сообщении о проекте от 4 ноября.",
      "institution": null
    },
    {
      "id": "KOR05",
      "country": "KOR",
      "fields": "foreign",
      "url": "https://www.mofa.go.kr/eng/brd/m_5674/list.do",
      "published": "новости до 5 ноября 2026",
      "checked": "2026-11-06",
      "claim": "Министр иностранных дел Cho Hyun, в том числе выступление 19 октября 2026 года.",
      "institution": null
    },
    {
      "id": "JPN01",
      "country": "JPN",
      "fields": "leader, start, entry",
      "url": "https://japan.kantei.go.jp/104/actions/202510/21shimei.html",
      "published": "21 октября 2025",
      "checked": "2026-11-06",
      "claim": "Избрание Такаити премьер-министром обеими палатами парламента.",
      "institution": null
    },
    {
      "id": "JPN02",
      "country": "JPN",
      "fields": "leader, finance, agriculture, defense, foreign",
      "url": "https://www.de.emb-japan.go.jp/itpr_de/j-info_kabinett.html",
      "published": "2 ноября 2026",
      "checked": "2026-11-06",
      "claim": "Официальный состав кабинета: Takaichi, Katayama, Takebe, Koizumi, Motegi.",
      "institution": null
    },
    {
      "id": "MEX01",
      "country": "MEX",
      "fields": "leader, start, entry",
      "url": "https://www.gob.mx/presidencia/prensa/hoy-llegamos-las-mujeres-a-conducir-los-destinos-de-nuestra-hermosa-nacion-presidenta-claudia-sheinbaum",
      "published": "1 октября 2024",
      "checked": "2026-11-06",
      "claim": "Сообщение президентуры о вступлении Шейнбаум в должность.",
      "institution": null
    },
    {
      "id": "MEX02",
      "country": "MEX",
      "fields": "finance",
      "url": "https://www.gob.mx/presidencia/articulos/version-estenografica-conferencia-de-prensa-de-la-presidenta-claudia-sheinbaum-pardo-del-09-de-septiembre-de-2026",
      "published": "9 сентября 2026",
      "checked": "2026-11-06",
      "claim": "Президентура называет Edgar Amador министром финансов.",
      "institution": null
    },
    {
      "id": "MEX03",
      "country": "MEX",
      "fields": "agriculture",
      "url": "https://www.gob.mx/presidencia/articulos/version-estenografica-conferencia-de-prensa-de-la-presidenta-claudia-sheinbaum-pardo-del-14-de-octubre-de-2026?idiom=es",
      "published": "14 октября 2026",
      "checked": "2026-11-06",
      "claim": "Президентура называет Columba Lopez министром сельского хозяйства и сельского развития.",
      "institution": null
    },
    {
      "id": "MEX04",
      "country": "MEX",
      "fields": "foreign",
      "url": "https://www.gob.mx/sre/estructuras/juan-ramon-de-la-fuente",
      "published": "действующая биография; назначение 1 апреля 2026",
      "checked": "2026-11-06",
      "claim": "Текущая страница содержит биографию Roberto Velasco Alvarez; адрес сохранил имя прежнего министра.",
      "institution": null
    },
    {
      "id": "MEX05",
      "country": "MEX",
      "fields": "defense",
      "url": "https://www.gob.mx/presidencia/articulos/version-estenografica-conferencia-de-prensa-de-la-presidenta-claudia-sheinbaum-pardo-del-10-de-septiembre-de-2026",
      "published": "10 сентября 2026",
      "checked": "2026-11-06",
      "claim": "Президентура подтверждает роль генерала Ricardo Trevilla в руководстве вооруженными силами.",
      "institution": null
    },
    {
      "id": "MEX06",
      "country": "MEX",
      "fields": "elections",
      "url": "https://www.ine.mx/voto-y-elecciones/elecciones-2027/",
      "published": "избирательный процесс 2026–2027",
      "checked": "2026-11-06",
      "claim": "В 2027 году избираются 500 депутатов нижней палаты; президентский цикл отдельно в 2030 году.",
      "institution": null
    },
    {
      "id": "A_BRN",
      "country": "BRN",
      "fields": "allianz_form, allianz_raw_head, allianz_raw_elections",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Brunei.html",
      "published": "дата обновления не указана",
      "checked": "2026-11-06",
      "claim": "Исходные поля Allianz сохранены. Текущий календарь указан отдельно; записи о прошедших выборах не использованы как будущие.",
      "institution": null
    },
    {
      "id": "A_VNM",
      "country": "VNM",
      "fields": "allianz_form, allianz_raw_head, allianz_raw_elections",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Vietnam.html",
      "published": "February 2026",
      "checked": "2026-11-06",
      "claim": "Исходные поля Allianz сохранены. Текущий календарь указан отдельно; записи о прошедших выборах не использованы как будущие.",
      "institution": null
    },
    {
      "id": "A_IDN",
      "country": "IDN",
      "fields": "allianz_form, allianz_raw_head, allianz_raw_elections",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Indonesia.html",
      "published": "February 2026",
      "checked": "2026-11-06",
      "claim": "Исходные поля Allianz сохранены. Текущий календарь указан отдельно; записи о прошедших выборах не использованы как будущие.",
      "institution": null
    },
    {
      "id": "A_CHN",
      "country": "CHN",
      "fields": "allianz_form, allianz_raw_head, allianz_raw_elections",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/China.html",
      "published": "January 2026",
      "checked": "2026-11-06",
      "claim": "Исходные поля Allianz сохранены. Текущий календарь указан отдельно; записи о прошедших выборах не использованы как будущие.",
      "institution": null
    },
    {
      "id": "A_MYS",
      "country": "MYS",
      "fields": "allianz_form, allianz_raw_head, allianz_raw_elections",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Malaysia.html",
      "published": "February 2026",
      "checked": "2026-11-06",
      "claim": "Исходные поля Allianz сохранены. Текущий календарь указан отдельно; записи о прошедших выборах не использованы как будущие.",
      "institution": null
    },
    {
      "id": "A_SGP",
      "country": "SGP",
      "fields": "allianz_form, allianz_raw_head, allianz_raw_elections",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Singapore.html",
      "published": "February 2026",
      "checked": "2026-11-06",
      "claim": "Исходные поля Allianz сохранены. Текущий календарь указан отдельно; записи о прошедших выборах не использованы как будущие.",
      "institution": null
    },
    {
      "id": "A_THA",
      "country": "THA",
      "fields": "allianz_form, allianz_raw_head, allianz_raw_elections",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Thailand.html",
      "published": "February 2026",
      "checked": "2026-11-06",
      "claim": "Исходные поля Allianz сохранены. Текущий календарь указан отдельно; записи о прошедших выборах не использованы как будущие.",
      "institution": null
    },
    {
      "id": "A_PHL",
      "country": "PHL",
      "fields": "allianz_form, allianz_raw_head, allianz_raw_elections",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Philippines.html",
      "published": "September 2026",
      "checked": "2026-11-06",
      "claim": "Исходные поля Allianz сохранены. Текущий календарь указан отдельно; записи о прошедших выборах не использованы как будущие.",
      "institution": null
    },
    {
      "id": "A_USA",
      "country": "USA",
      "fields": "allianz_form, allianz_raw_head, allianz_raw_elections",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/United-States.html",
      "published": "September 2026",
      "checked": "2026-11-06",
      "claim": "Исходные поля Allianz сохранены. Текущий календарь указан отдельно; записи о прошедших выборах не использованы как будущие.",
      "institution": null
    },
    {
      "id": "A_KOR",
      "country": "KOR",
      "fields": "allianz_form, allianz_raw_head, allianz_raw_elections",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/South-Korea.html",
      "published": "February 2026",
      "checked": "2026-11-06",
      "claim": "Исходные поля Allianz сохранены. Текущий календарь указан отдельно; записи о прошедших выборах не использованы как будущие.",
      "institution": null
    },
    {
      "id": "A_JPN",
      "country": "JPN",
      "fields": "allianz_form, allianz_raw_head, allianz_raw_elections",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Japan.html",
      "published": "October 2026",
      "checked": "2026-11-06",
      "claim": "Исходные поля Allianz сохранены. Текущий календарь указан отдельно; записи о прошедших выборах не использованы как будущие.",
      "institution": null
    },
    {
      "id": "A_MEX",
      "country": "MEX",
      "fields": "allianz_form, allianz_raw_head, allianz_raw_elections",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Mexico.html",
      "published": "January 2026",
      "checked": "2026-11-06",
      "claim": "Исходные поля Allianz сохранены. Текущий календарь указан отдельно; записи о прошедших выборах не использованы как будущие.",
      "institution": null
    },
    {
      "id": "W01",
      "country": "ALL",
      "fields": "WhoGov Cross-sectional, исходные строки 2025",
      "url": "https://www.sv.uio.no/isv/english/research/projects/getgov/whogov-4.0/whogov_crosssectional_v4.0.csv",
      "published": "Версия 4.0, 30.05.2026",
      "checked": "2026-11-20",
      "claim": "Выпуск 4.0. Из файла взяты состав, возраст, стаж, партийные показатели и тип режима за 2025 год.",
      "institution": "WhoGov / Университет Осло"
    },
    {
      "id": "W02",
      "country": "ALL",
      "fields": "Определения полей WhoGov",
      "url": "https://politicscentre.nuffield.ox.ac.uk/media/4117/whogov_codebook.pdf",
      "published": "Кодбук",
      "checked": "2026-11-20",
      "claim": "Раздел B описывает агрегированную таблицу и классификацию режима Cheibub, Bjørnskov и Rode.",
      "institution": "WhoGov / Nuffield Politics Research Centre"
    },
    {
      "id": "V01",
      "country": "ALL",
      "fields": "Доля территории под контролем государства",
      "url": "https://ourworldindata.org/grapher/percentage-of-territory-controlled-by-government",
      "published": "Наблюдения 2025. Обновлено 17.03.2026",
      "checked": "2026-11-20",
      "claim": "Центральная экспертная оценка эффективного контроля в процентах. Сохранена точность выгрузки.",
      "institution": "V-Dem v16 / Our World in Data"
    },
    {
      "id": "BRA01",
      "country": "BRA",
      "fields": "Лидер и итоги выборов",
      "url": "https://www.tse.jus.br/comunicacao/noticias/2026/Outubro/presidente-do-tse-anuncia-reeleicao-de-lula-e-faz-balanco-do-2o-turno-das-eleicoes-2026",
      "published": "25.10.2026",
      "checked": "2026-11-20",
      "claim": "Переизбрание Лулы во втором туре 25 октября 2026 года.",
      "institution": "Высший избирательный суд Бразилии"
    },
    {
      "id": "BRA02",
      "country": "BRA",
      "fields": "Начало лидерства",
      "url": "https://www.camara.leg.br/internet/plenario/notas/conjuntas/2023/1/CN0101231455.pdf",
      "published": "01.01.2023",
      "checked": "2026-11-20",
      "claim": "Протокол инаугурации 01.01.2023 по итогам выборов 30.10.2022.",
      "institution": "Национальный конгресс Бразилии"
    },
    {
      "id": "BRA03",
      "country": "BRA",
      "fields": "Партия и прежние сроки",
      "url": "https://www.gov.br/secretariageral/pt-br/centrais-de-conteudo/biblioteca-da-pr/galeria-dos-ex-presidentes/luiz-inacio-lula-da-silva",
      "published": "Справка",
      "checked": "2026-11-20",
      "claim": "Партийная принадлежность к PT и сроки президентства в 2003–2010 годах.",
      "institution": "Библиотека президентуры Бразилии"
    },
    {
      "id": "BRA04",
      "country": "BRA",
      "fields": "Выборы и следующий срок",
      "url": "https://www2.camara.leg.br/legin/fed/consti/1988/constituicao-1988-5-outubro-1988-322142-normaatualizada-pl.html",
      "published": "Действующая редакция",
      "checked": "2026-11-20",
      "claim": "Конституция, статьи 77 и 82. Выборы проходят по четырёхлетнему циклу. Новый срок начинается 5 января года, следующего за выборами.",
      "institution": "Палата депутатов Бразилии"
    },
    {
      "id": "BRA05",
      "country": "BRA",
      "fields": "Министр финансов",
      "url": "https://www.gov.br/fazenda/pt-br/assuntos/noticias/2026/novembro/ministerio-da-fazenda-apresenta-avancos-da-transformacao-ecologica-durante-cop31-na-turquia/",
      "published": "Ноябрь 2026",
      "checked": "2026-11-20",
      "claim": "Dario Durigan назван министром финансов.",
      "institution": "Министерство финансов Бразилии"
    },
    {
      "id": "BRA06",
      "country": "BRA",
      "fields": "Министр сельского хозяйства",
      "url": "https://www.gov.br/agricultura/pt-br/assuntos/noticias/2026/ministros-andre-de-paula-e-esther-dweck-anunciam-continuidade-do-processo-de-nomeacao-de-196-aprovados-no-cnu-para-o-mapa/",
      "published": "11.11.2026",
      "checked": "2026-11-20",
      "claim": "André de Paula назван министром сельского хозяйства и животноводства.",
      "institution": "Министерство сельского хозяйства Бразилии"
    },
    {
      "id": "BRA07",
      "country": "BRA",
      "fields": "Министр обороны",
      "url": "https://www.fab.mil.br/wp-content/uploads/2026/11/MOVIMENTO-DE-AUTORIDADE-DE-03-DE-NOVEMBRO-DE-2026.pdf",
      "published": "03.11.2026",
      "checked": "2026-11-20",
      "claim": "José Mucio Monteiro Filho указан как министр обороны в официальном документе ВВС.",
      "institution": "Министерство обороны Бразилии"
    },
    {
      "id": "BRA08",
      "country": "BRA",
      "fields": "Министр иностранных дел",
      "url": "https://www.gov.br/planalto/pt-br/acompanhe-o-planalto/discursos-e-pronunciamentos/2026/11/declaracao-a-imprensa-do-presidente-lula-no-fechamento-da-missao-oficial-as-filipinas",
      "published": "Ноябрь 2026",
      "checked": "2026-11-20",
      "claim": "Mauro Vieira указан как министр иностранных дел в стенограмме президентуры.",
      "institution": "Президентура Бразилии"
    },
    {
      "id": "A_BRA",
      "country": "BRA",
      "fields": "Форма правления, карточка лидера и выборы",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Brazil.html",
      "published": "Октябрь 2026",
      "checked": "2026-11-20",
      "claim": "Поля карточки сохранены на листе Allianz.",
      "institution": "Allianz Trade Country Risk Report"
    },
    {
      "id": "IND01",
      "country": "IND",
      "fields": "Лидер и третий срок",
      "url": "https://www.pmindia.gov.in/en/pms-profile/",
      "published": "Биография",
      "checked": "2026-11-20",
      "claim": "Narendra Modi возглавляет правительство. Начало третьего срока 09.06.2024.",
      "institution": "Канцелярия премьер-министра Индии"
    },
    {
      "id": "IND02",
      "country": "IND",
      "fields": "Первая присяга и партия",
      "url": "https://www.pib.gov.in/newsite/printrelease.aspx?lang=2&reg=48&relid=105683",
      "published": "Июнь 2014",
      "checked": "2026-11-20",
      "claim": "Правительство подтверждает, что Моди принёс присягу 26.05.2014.",
      "institution": "Информационное бюро правительства Индии"
    },
    {
      "id": "IND03",
      "country": "IND",
      "fields": "Партия и назначение",
      "url": "https://www.pib.gov.in/newsite/PrintRelease.aspx?lang=2&reg=48&relid=105107",
      "published": "20.05.2014",
      "checked": "2026-11-20",
      "claim": "Моди возглавил парламентскую группу BJP и получил назначение от президента.",
      "institution": "Информационное бюро правительства Индии"
    },
    {
      "id": "IND04",
      "country": "IND",
      "fields": "Четыре министерских портфеля",
      "url": "https://www.pmindia.gov.in/en/news_updates/portfolios-of-the-union-council-of-ministers-2/",
      "published": "25.07.2026",
      "checked": "2026-11-20",
      "claim": "Официальное распределение портфелей подтверждает Sitharaman, Chouhan, Raj Nath Singh и Jaishankar.",
      "institution": "Канцелярия премьер-министра Индии"
    },
    {
      "id": "IND05",
      "country": "IND",
      "fields": "Сроки президента и Лок сабхи",
      "url": "https://www.eci.gov.in/term-of-the-houses/",
      "published": "Действующий состав",
      "checked": "2026-11-20",
      "claim": "Срок Лок сабхи заканчивается 23.06.2029. Текущий президентский срок заканчивается 24.07.2027.",
      "institution": "Избирательная комиссия Индии"
    },
    {
      "id": "IND06",
      "country": "IND",
      "fields": "Порядок выборов",
      "url": "https://www.eci.gov.in/faq/1/5",
      "published": "19.08.2026",
      "checked": "2026-11-20",
      "claim": "Президент избирается коллегией. Обычный срок Лок сабхи составляет пять лет с первого заседания.",
      "institution": "Избирательная комиссия Индии"
    },
    {
      "id": "IND07",
      "country": "IND",
      "fields": "Формальный глава государства",
      "url": "https://www.presidentofindia.gov.in/about-presidents-secretariat",
      "published": "Действующая справка",
      "checked": "2026-11-20",
      "claim": "Драупади Мурму – президент и глава государства с 25.07.2022.",
      "institution": "Секретариат президента Индии"
    },
    {
      "id": "A_IND",
      "country": "IND",
      "fields": "Форма правления, карточка лидера и выборы",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/India.html",
      "published": "Октябрь 2026",
      "checked": "2026-11-20",
      "claim": "Поля карточки сохранены на листе Allianz.",
      "institution": "Allianz Trade Country Risk Report"
    },
    {
      "id": "SAU01",
      "country": "SAU",
      "fields": "Назначение премьер-министра",
      "url": "https://www.spa.gov.sa/2387811",
      "published": "27.09.2022",
      "checked": "2026-11-20",
      "claim": "Королевский указ о назначении Мухаммеда ибн Салмана премьер-министром.",
      "institution": "Саудовское агентство печати (SPA)"
    },
    {
      "id": "SAU02",
      "country": "SAU",
      "fields": "Наследный принц и действующий премьер-министр",
      "url": "https://spa.gov.sa/en/N2723563",
      "published": "10.11.2026",
      "checked": "2026-11-20",
      "claim": "Мухаммед ибн Салман председательствует на заседании кабинета как наследный принц и премьер-министр.",
      "institution": "Саудовское агентство печати (SPA)"
    },
    {
      "id": "SAU03",
      "country": "SAU",
      "fields": "Наследный принц",
      "url": "https://www.spa.gov.sa/1642187",
      "published": "21.06.2017",
      "checked": "2026-11-20",
      "claim": "В июне 2017 года Мухаммед ибн Салман указан в новом статусе наследного принца.",
      "institution": "Саудовское агентство печати (SPA)"
    },
    {
      "id": "SAU04",
      "country": "SAU",
      "fields": "Король и дата вступления",
      "url": "https://www.spa.gov.sa/1c018bd96b",
      "published": "Справка",
      "checked": "2026-11-20",
      "claim": "Салман вступил на престол 23 января 2015 года.",
      "institution": "Саудовское агентство печати (SPA)"
    },
    {
      "id": "SAU05",
      "country": "SAU",
      "fields": "Состав кабинета",
      "url": "https://spa.gov.sa/en/N2653199",
      "published": "13.08.2026",
      "checked": "2026-11-20",
      "claim": "Королевский указ о сохранении состава кабинета под председательством наследного принца.",
      "institution": "Саудовское агентство печати (SPA)"
    },
    {
      "id": "SAU06",
      "country": "SAU",
      "fields": "Четыре министерских портфеля",
      "url": "https://my.gov.sa/en/content/govmechanism",
      "published": "Действующий состав",
      "checked": "2026-11-20",
      "claim": "Портал правительства приводит действующих министров финансов, обороны, иностранных дел и сельского хозяйства.",
      "institution": "Национальный портал Саудовской Аравии"
    },
    {
      "id": "SAU07",
      "country": "SAU",
      "fields": "Форма правления",
      "url": "https://laws.boe.gov.sa/Files/Download/?attId=ed4842e1-9543-40b9-973b-ada200d4ed10",
      "published": "Основной закон, статья 5",
      "checked": "2026-11-20",
      "claim": "Основной закон устанавливает монархию и порядок престолонаследия.",
      "institution": "Бюро экспертов Совета министров"
    },
    {
      "id": "A_SAU",
      "country": "SAU",
      "fields": "Форма правления, карточка лидера и выборы",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Saudi-Arabia.html",
      "published": "Февраль 2026",
      "checked": "2026-11-20",
      "claim": "Поля карточки сохранены на листе Allianz.",
      "institution": "Allianz Trade Country Risk Report"
    },
    {
      "id": "TUR01",
      "country": "TUR",
      "fields": "Начало непрерывного лидерства",
      "url": "https://cdn.tbmm.gov.tr/TbmmWeb/Albumler/Tbmm_Albumu/Cilt3.pdf",
      "published": "Исторический справочник",
      "checked": "2026-11-20",
      "claim": "59-е правительство Эрдогана образовано 14.03.2003.",
      "institution": "Великое национальное собрание Турции"
    },
    {
      "id": "TUR02",
      "country": "TUR",
      "fields": "Биография, партия и выборы",
      "url": "https://www.tccb.gov.tr/receptayyiperdogan/biyografi/",
      "published": "Биография",
      "checked": "2026-11-20",
      "claim": "Роль лидера AKP, переход к президентству и итоги президентских выборов 2023 года.",
      "institution": "Президентура Турции"
    },
    {
      "id": "TUR03",
      "country": "TUR",
      "fields": "Президент на текущую дату",
      "url": "https://tccb.gov.tr/haberler/410/166897/cumhurbaskanligi-kabinesi-cumhurbaskani-erdogan-baskanliginda-toplandi",
      "published": "Ноябрь 2026",
      "checked": "2026-11-20",
      "claim": "Президент Эрдоган председательствует на заседании кабинета.",
      "institution": "Президентура Турции"
    },
    {
      "id": "TUR04",
      "country": "TUR",
      "fields": "Четыре министерских портфеля",
      "url": "https://www.tccb.gov.tr/en/cabinet/",
      "published": "Действующий состав",
      "checked": "2026-11-20",
      "claim": "В перечне кабинета указаны Şimşek, Yumaklı, Güler и Fidan.",
      "institution": "Президентура Турции"
    },
    {
      "id": "TUR05",
      "country": "TUR",
      "fields": "Выборы",
      "url": "https://www.anayasa.gov.tr/tr/mevzuat/anayasa/",
      "published": "Конституция, статья 77",
      "checked": "2026-11-20",
      "claim": "Очередные парламентские и президентские выборы проводятся совместно каждые пять лет.",
      "institution": "Конституционный суд Турции"
    },
    {
      "id": "A_TUR",
      "country": "TUR",
      "fields": "Форма правления, карточка лидера и выборы",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Turkey.html",
      "published": "Сентябрь 2026",
      "checked": "2026-11-20",
      "claim": "Поля карточки сохранены на листе Allianz.",
      "institution": "Allianz Trade Country Risk Report"
    },
    {
      "id": "ZAF01",
      "country": "ZAF",
      "fields": "Лидер, вступление и переизбрание",
      "url": "https://www.presidency.gov.za/node/197",
      "published": "Биография",
      "checked": "2026-11-20",
      "claim": "Вступление 15.02.2018 и переизбрание Национальной ассамблеей 14.06.2024.",
      "institution": "Президентура ЮАР"
    },
    {
      "id": "ZAF02",
      "country": "ZAF",
      "fields": "Партия лидера",
      "url": "https://www.anc1912.org.za/officials/",
      "published": "Действующий состав",
      "checked": "2026-11-20",
      "claim": "Cyril Ramaphosa указан в руководстве ANC.",
      "institution": "Африканский национальный конгресс"
    },
    {
      "id": "ZAF03",
      "country": "ZAF",
      "fields": "Четыре министерских портфеля",
      "url": "https://parliament.gov.za/ministers",
      "published": "Действующий состав",
      "checked": "2026-11-20",
      "claim": "Официальный перечень членов кабинета. Министерства финансов, сельского хозяйства, обороны и международных отношений.",
      "institution": "Парламент ЮАР"
    },
    {
      "id": "ZAF04",
      "country": "ZAF",
      "fields": "Смена министра сельского хозяйства",
      "url": "https://www.gov.za/about-government/contact-directory/agriculture-ministry/willie-aucamp-mr",
      "published": "С 01.07.2026",
      "checked": "2026-11-20",
      "claim": "Willie Aucamp вступил в должность 01.07.2026.",
      "institution": "Правительство ЮАР"
    },
    {
      "id": "ZAF05",
      "country": "ZAF",
      "fields": "Министр иностранных дел",
      "url": "https://dirco.gov.za/ministry/",
      "published": "Действующий состав",
      "checked": "2026-11-20",
      "claim": "Ronald Lamola указан как министр международных отношений и сотрудничества.",
      "institution": "МИД ЮАР (DIRCO)"
    },
    {
      "id": "ZAF06",
      "country": "ZAF",
      "fields": "Общенациональные выборы",
      "url": "https://www.gov.za/about-sa/elections",
      "published": "Действующая справка",
      "checked": "2026-11-20",
      "claim": "Национальные и провинциальные выборы проводятся раз в пять лет.",
      "institution": "Правительство ЮАР"
    },
    {
      "id": "ZAF07",
      "country": "ZAF",
      "fields": "Предыдущие общенациональные выборы",
      "url": "https://www.parliament.gov.za/road-establishing-seventh-democratic-parliament",
      "published": "Май 2024",
      "checked": "2026-11-20",
      "claim": "Выборы в Национальную ассамблею прошли 29.05.2024. Ассамблея избирает президента.",
      "institution": "Парламент ЮАР"
    },
    {
      "id": "A_ZAF",
      "country": "ZAF",
      "fields": "Форма правления, карточка лидера и выборы",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/South-Africa.html",
      "published": "Февраль 2026",
      "checked": "2026-11-20",
      "claim": "Поля карточки сохранены на листе Allianz.",
      "institution": "Allianz Trade Country Risk Report"
    },
    {
      "id": "DEU01",
      "country": "DEU",
      "fields": "Лидер, партия, дата и способ избрания",
      "url": "https://www.bundestag.de/dokumente/textarchiv/2025/kw19-de-kanzlerwahl-1062470",
      "published": "2025-05-06",
      "checked": "2026-12-01",
      "claim": "Бундестаг избрал депутата ХДС Фридриха Мерца федеральным канцлером во втором туре 6 мая 2025 года.",
      "institution": "Бундестаг Германии"
    },
    {
      "id": "DEU02",
      "country": "DEU",
      "fields": "Канцлер и четыре профильных министра",
      "url": "https://www.bundesregierung.de/breg-en/federal-cabinet",
      "published": "Дата публикации не указана",
      "checked": "2026-12-01",
      "claim": "Перечень членов кабинета Мерца и их ведомств.",
      "institution": "Федеральное правительство Германии"
    },
    {
      "id": "DEU03",
      "country": "DEU",
      "fields": "Следующие косвенные президентские выборы",
      "url": "https://www.bundestag.de/presse/pressemitteilungen/2026/pm-260226-bundesversammlung-1150358",
      "published": "2026-02-26",
      "checked": "2026-12-01",
      "claim": "Председатель Бундестага назначила заседание Федерального собрания для выборов президента на 30 января 2027 года.",
      "institution": "Бундестаг Германии"
    },
    {
      "id": "DEU04",
      "country": "DEU",
      "fields": "Очередные выборы Бундестага",
      "url": "https://www.bundeswahlleiterin.de/bundestagswahlen/2029.html",
      "published": "Дата публикации не указана",
      "checked": "2026-12-01",
      "claim": "Период для проведения очередных выборов установлен с 26 января по 25 марта 2029 года.",
      "institution": "Федеральная руководительница выборов Германии"
    },
    {
      "id": "A_DEU",
      "country": "DEU",
      "fields": "Форма правления, лидер и выборы в карточке Allianz",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Germany.html",
      "published": "February 2026",
      "checked": "2026-12-01",
      "claim": "Исходные формулировки сохранены на листе Allianz.",
      "institution": "Allianz Trade Country Risk Report"
    },
    {
      "id": "ITA01",
      "country": "ITA",
      "fields": "Вступление в должность",
      "url": "https://www.quirinale.it/it/comunicato/cerimonia-giuramento-governo-meloni-1",
      "published": "2022-10-22",
      "checked": "2026-12-01",
      "claim": "Джорджа Мелони и министры принесли присягу перед президентом Серджо Маттареллой.",
      "institution": "Президент Итальянской Республики"
    },
    {
      "id": "ITA02",
      "country": "ITA",
      "fields": "Актуальный состав кабинета и портфели",
      "url": "https://presidenza.governo.it/ufficio_cerimoniale/cerimoniale/precedenze_ministri.html",
      "published": "Дата публикации не указана",
      "checked": "2026-12-01",
      "claim": "Официальный протокольный список подтверждает Джорджетти, Лоллобриджиду, Крозетто и Таяни.",
      "institution": "Председательство Совета министров Италии"
    },
    {
      "id": "ITA03",
      "country": "ITA",
      "fields": "Партийная принадлежность",
      "url": "https://presidenza.governo.it/AmministrazioneTrasparente/Organizzazione/OrganiIndirizzoPolitico/GovernoMeloni/PresMeloni/PresMeloni_curriculum.pdf",
      "published": "Дата публикации не указана",
      "checked": "2026-12-01",
      "claim": "Мелони основала партию «Братья Италии» и стала её национальным председателем.",
      "institution": "Председательство Совета министров Италии"
    },
    {
      "id": "ITA04",
      "country": "ITA",
      "fields": "Срок полномочий палат парламента",
      "url": "https://www.senato.it/istituzione/la-costituzione/parte-ii/titolo-i/sezione-i/articolo-60",
      "published": "Дата публикации не указана",
      "checked": "2026-12-01",
      "claim": "По статье 60 конституции Палата депутатов и Сенат избираются на пять лет.",
      "institution": "Сенат Италии"
    },
    {
      "id": "ITA05",
      "country": "ITA",
      "fields": "Начало XIX легислатуры",
      "url": "https://storia.camera.it/legislature",
      "published": "Дата публикации не указана",
      "checked": "2026-12-01",
      "claim": "Первое заседание XIX легислатуры состоялось 13 октября 2022 года.",
      "institution": "Палата депутатов Италии"
    },
    {
      "id": "ITA06",
      "country": "ITA",
      "fields": "Формирование правительства",
      "url": "https://www.quirinale.it/it/comunicato/presidente-mattarella-ha-conferito-onorevole-meloni-incarico-formare-governo",
      "published": "2022-10-21",
      "checked": "2026-12-01",
      "claim": "Президент поручил Джордже Мелони сформировать правительство.",
      "institution": "Президент Итальянской Республики"
    },
    {
      "id": "A_ITA",
      "country": "ITA",
      "fields": "Форма правления, лидер и выборы в карточке Allianz",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Italy.html",
      "published": "January 2026",
      "checked": "2026-12-01",
      "claim": "Исходные формулировки сохранены на листе Allianz.",
      "institution": "Allianz Trade Country Risk Report"
    },
    {
      "id": "GBR01",
      "country": "GBR",
      "fields": "Глава правительства, дата вступления",
      "url": "https://www.gov.uk/government/ministers/prime-minister",
      "published": "Действующая страница должности",
      "checked": "2026-12-01",
      "claim": "Энди Бёрнем занимает пост премьер-министра с 20 июля 2026 года.",
      "institution": "GOV.UK"
    },
    {
      "id": "GBR02",
      "country": "GBR",
      "fields": "Партия, внутрипартийные выборы",
      "url": "https://labour.org.uk/updates/stories/andy-burnham-elected-leader-of-the-labour-party/",
      "published": "2026-07-17",
      "checked": "2026-12-01",
      "claim": "Лейбористская партия избрала Энди Бёрнема лидером 17 июля 2026 года.",
      "institution": "The Labour Party"
    },
    {
      "id": "GBR03",
      "country": "GBR",
      "fields": "Четыре министра, названия портфелей",
      "url": "https://www.gov.uk/government/ministers",
      "published": "Действующий список кабинета",
      "checked": "2026-12-01",
      "claim": "Казначейство возглавляет Джон Хили, аграрное ведомство — Анджела Игл, оборонное — Уэс Стритинг, внешнеполитическое — Эд Милибэнд.",
      "institution": "GOV.UK"
    },
    {
      "id": "GBR04",
      "country": "GBR",
      "fields": "Назначения четырёх министров",
      "url": "https://www.gov.uk/government/news/ministerial-appointments-july-2026",
      "published": "Июль 2026",
      "checked": "2026-12-01",
      "claim": "Правительственный перечень назначений подтверждает имена министров и распределение портфелей.",
      "institution": "Prime Minister's Office, 10 Downing Street"
    },
    {
      "id": "GBR05",
      "country": "GBR",
      "fields": "Срок следующих выборов",
      "url": "https://commonslibrary.parliament.uk/research-briefings/cbp-10971/",
      "published": "2026-09-28",
      "checked": "2026-12-01",
      "claim": "По расчёту библиотеки Палаты общин последняя возможная дата всеобщих выборов — 15 августа 2029 года.",
      "institution": "House of Commons Library"
    },
    {
      "id": "A_GBR",
      "country": "GBR",
      "fields": "Форма правления, глава правительства, следующие выборы",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/United-Kingdom.html",
      "published": "September 2026",
      "checked": "2026-12-01",
      "claim": "Конституционная монархия. 2029 год, всеобщие выборы.",
      "institution": "Allianz Trade"
    },
    {
      "id": "FRA01",
      "country": "FRA",
      "fields": "Президент, выборы и переизбрание",
      "url": "https://www.elysee.fr/emmanuel-macron",
      "published": "Дата публикации не указана",
      "checked": "2026-12-01",
      "claim": "Эмманюэль Макрон, основатель движения En Marche, избран 7 мая 2017 года и переизбран 24 апреля 2022 года.",
      "institution": "Президент Французской Республики"
    },
    {
      "id": "FRA02",
      "country": "FRA",
      "fields": "Дата начала непрерывного пребывания в должности",
      "url": "https://www.elysee.fr/linvestiture-demmanuel-macron",
      "published": "Дата публикации не указана",
      "checked": "2026-12-01",
      "claim": "Первая инаугурация Макрона состоялась 14 мая 2017 года.",
      "institution": "Президент Французской Республики"
    },
    {
      "id": "FRA03",
      "country": "FRA",
      "fields": "Премьер-министр и четыре профильных министра",
      "url": "https://www.info.gouv.fr/composition-du-gouvernement",
      "published": "2026-02-26",
      "checked": "2026-12-01",
      "claim": "Кабинет Лекорню. Экономика и финансы – Лескюр, сельское хозяйство – Женевар, вооружённые силы – Вотрен, иностранные дела – Барро.",
      "institution": "Правительство Франции"
    },
    {
      "id": "FRA04",
      "country": "FRA",
      "fields": "Даты президентских выборов",
      "url": "https://www.service-public.gouv.fr/particuliers/actualites/A15053",
      "published": "2026-07-02",
      "checked": "2026-12-01",
      "claim": "Общефранцузские даты туров – 18 апреля и 2 мая 2027 года. Для части заморских территорий голосование проводится накануне.",
      "institution": "Service Public, правительство Франции"
    },
    {
      "id": "FRA05",
      "country": "FRA",
      "fields": "Президентские и очередные парламентские выборы",
      "url": "https://www.service-public.gouv.fr/particuliers/vosdroits/F1939",
      "published": "2026-11-09",
      "checked": "2026-12-01",
      "claim": "Президентские выборы состоятся в 2027 году. Выборы в Национальное собрание ожидаются в 2029 году при отсутствии роспуска.",
      "institution": "Service Public, правительство Франции"
    },
    {
      "id": "FRA06",
      "country": "FRA",
      "fields": "Современное название партии и статус президента",
      "url": "https://parti-renaissance.fr/le-parti",
      "published": "Дата публикации не указана",
      "checked": "2026-12-01",
      "claim": "Партия Renaissance называет Эмманюэля Макрона своим почётным председателем.",
      "institution": "Партия Renaissance"
    },
    {
      "id": "A_FRA",
      "country": "FRA",
      "fields": "Форма правления, лидер и выборы в карточке Allianz",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/France.html",
      "published": "September 2026",
      "checked": "2026-12-01",
      "claim": "Исходные формулировки сохранены на листе Allianz.",
      "institution": "Allianz Trade Country Risk Report"
    },
    {
      "id": "CAN01",
      "country": "CAN",
      "fields": "Глава правительства, дата вступления",
      "url": "https://www.pm.gc.ca/en/news/news-releases/2025/03/14/swearing-30th-canadian-ministry",
      "published": "2025-03-14",
      "checked": "2026-12-01",
      "claim": "14 марта 2025 года Марк Карни принёс присягу премьер-министра в присутствии генерал-губернатора Мэри Саймон.",
      "institution": "Prime Minister of Canada"
    },
    {
      "id": "CAN02",
      "country": "CAN",
      "fields": "Партия, избрание лидером",
      "url": "https://liberal.ca/liberal-party-of-canada-announces-mark-carney-as-leader/",
      "published": "2025-03-09",
      "checked": "2026-12-01",
      "claim": "Либеральная партия Канады объявила Марка Карни своим новым лидером.",
      "institution": "Liberal Party of Canada"
    },
    {
      "id": "CAN03",
      "country": "CAN",
      "fields": "Федеральные выборы",
      "url": "https://www.elections.ca/content.aspx?dir=oec&document=p2&lang=e&section=abo",
      "published": "Май 2025",
      "checked": "2026-12-01",
      "claim": "Предыдущие выборы прошли 28 апреля 2025 года. Следующая установленная дата — 15 октября 2029 года, закон допускает другой день голосования.",
      "institution": "Elections Canada"
    },
    {
      "id": "CAN04",
      "country": "CAN",
      "fields": "Министр финансов",
      "url": "https://www.canada.ca/en/department-finance/news/2026/11/minister-champagne-advances-trade-diversification-and-investment-partnerships-in-the-gulf-region.html",
      "published": "2026-11-20",
      "checked": "2026-12-01",
      "claim": "Франсуа-Филипп Шампань занимает пост министра финансов и национальных доходов.",
      "institution": "Department of Finance Canada"
    },
    {
      "id": "CAN05",
      "country": "CAN",
      "fields": "Министр сельского хозяйства",
      "url": "https://www.canada.ca/en/agriculture-agri-food/news/2026/11/minister-macdonald-launches-50-million-agricultural-clean-technology-program-intake-to-help-producers-across-canada-adopt-clean-technology-and-redu.html",
      "published": "2026-11-30",
      "checked": "2026-12-01",
      "claim": "Хит Макдональд возглавляет ведомство сельского хозяйства и агропродовольствия.",
      "institution": "Agriculture and Agri-Food Canada"
    },
    {
      "id": "CAN06",
      "country": "CAN",
      "fields": "Министр обороны",
      "url": "https://www.canada.ca/en/department-national-defence/news/2026/11/minister-mcguinty-to-attend-ukraine-defence-contact-group-meeting-in-brussels.html",
      "published": "2026-11-13",
      "checked": "2026-12-01",
      "claim": "Дэвид Макгинти возглавляет Министерство национальной обороны.",
      "institution": "Department of National Defence"
    },
    {
      "id": "CAN07",
      "country": "CAN",
      "fields": "Министр иностранных дел",
      "url": "https://www.canada.ca/en/global-affairs/news/2026/11/minister-anand-to-participate-in-nato-and-organization-for-security-and-co-operation-in-europe-ministerial-meetings.html",
      "published": "2026-11-30",
      "checked": "2026-12-01",
      "claim": "Анита Ананд занимает пост министра иностранных дел.",
      "institution": "Global Affairs Canada"
    },
    {
      "id": "CAN08",
      "country": "CAN",
      "fields": "Действующий глава правительства и партия",
      "url": "https://www.ourcommons.ca/members/en/mark-carney%2828286%29/roles",
      "published": "Действующая страница депутата",
      "checked": "2026-12-01",
      "claim": "Палата общин указывает Марка Карни как премьер-министра Канады и лидера Либеральной партии.",
      "institution": "House of Commons of Canada"
    },
    {
      "id": "A_CAN",
      "country": "CAN",
      "fields": "Форма правления, глава правительства, следующие выборы",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Canada.html",
      "published": "September 2026",
      "checked": "2026-12-01",
      "claim": "Конституционная парламентская монархия. 2029 год, парламентские выборы.",
      "institution": "Allianz Trade"
    },
    {
      "id": "AUS01",
      "country": "AUS",
      "fields": "Лидер, партия и дата вступления",
      "url": "https://www.pm.gov.au/about-prime-minister",
      "published": "без даты",
      "checked": "2026-12-01",
      "claim": "Энтони Албанизи возглавил Австралийскую лейбористскую партию в 2019 году и принёс присягу премьер-министра 23 мая 2022 года.",
      "institution": "Аппарат премьер-министра Австралии"
    },
    {
      "id": "AUS02",
      "country": "AUS",
      "fields": "Переизбрание",
      "url": "https://peo.gov.au/understand-our-parliament/how-parliament-works/parliament-at-work/parliamentary-statistics",
      "published": "сведения о выборах 03.05.2025",
      "checked": "2026-12-01",
      "claim": "Лейбористы сохранили большинство в Палате представителей. 13 мая 2025 года Албанизи и министры принесли присягу.",
      "institution": "Парламент Австралии, Parliamentary Education Office"
    },
    {
      "id": "AUS03",
      "country": "AUS",
      "fields": "Лидер и действующие министры",
      "url": "https://www.pmc.gov.au/resources/ministerial-offices-departments-state-and-guide-responsibilities-6-november-2026",
      "published": "06.11.2026",
      "checked": "2026-12-01",
      "claim": "В списке кабинета Албанизи указаны Кэти Галлахер (финансы), Джули Коллинз (сельское хозяйство), Ричард Марлз (оборона) и Пенни Вонг (иностранные дела). Казначей – Джим Чалмерс.",
      "institution": "Австралия, Department of the Prime Minister and Cabinet"
    },
    {
      "id": "AUS04",
      "country": "AUS",
      "fields": "Сроки федеральных выборов",
      "url": "https://www.aph.gov.au/About_Parliament/Parliamentary_departments/Parliamentary_Library/Research/FlagPost/2025/August/When_is_the_next_federal_election",
      "published": "август 2025",
      "checked": "2026-12-01",
      "claim": "Библиотека парламента рассчитала крайние даты: 20 мая 2028 года для половины Сената и совмещённых выборов, 23 сентября 2028 года для отдельных выборов Палаты представителей.",
      "institution": "Парламентская библиотека Австралии"
    },
    {
      "id": "A_AUS",
      "country": "AUS",
      "fields": "Форма правления, глава правительства, следующие выборы",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Australia.html",
      "published": "октябрь 2026",
      "checked": "2026-12-01",
      "claim": "Карточка указывает конституционную парламентскую монархию, премьер-министра Энтони Албанизи и федеральные выборы до сентября 2028 года.",
      "institution": "Allianz Trade"
    },
    {
      "id": "ARG01",
      "country": "ARG",
      "fields": "Президент и действующие министры",
      "url": "https://www.argentina.gob.ar/noticias/el-presidente-milei-recibio-al-papa-leon-xiv-con-una-ceremonia-de-bienvenida-en-casa-rosada",
      "published": "08.11.2026",
      "checked": "2026-12-01",
      "claim": "Сообщение президентской администрации называет президента Милея, министра экономики Капуто, министра иностранных дел Кирно и министра обороны Прести.",
      "institution": "Администрация президента Аргентины"
    },
    {
      "id": "ARG02",
      "country": "ARG",
      "fields": "Партия и способ избрания",
      "url": "https://www.hcdn.gob.ar/prensa/noticia/LA-ASAMBLEA-LEGISLATIVA-PROCLAMO-LA-FORMULA-PRESIDENCIAL-JAVIER-MILEI-VICTORIA-VILLARRUEL/",
      "published": "29.11.2023",
      "checked": "2026-12-01",
      "claim": "Конгресс подтвердил победу кандидатов La Libertad Avanza Хавьера Милея и Виктории Вильярруэль во втором туре 19 ноября 2023 года с 55,65% голосов.",
      "institution": "Палата депутатов Аргентины"
    },
    {
      "id": "ARG03",
      "country": "ARG",
      "fields": "Начало президентского срока",
      "url": "https://www.argentina.gob.ar/noticias/comunicado-oficial-numero-18",
      "published": "06.02.2024",
      "checked": "2026-12-01",
      "claim": "Канцелярия президента указывает 10 декабря 2023 года как дату вступления Хавьера Милея в должность.",
      "institution": "Канцелярия президента Аргентины"
    },
    {
      "id": "ARG04",
      "country": "ARG",
      "fields": "Министр экономики и статус аграрного портфеля",
      "url": "https://www.argentina.gob.ar/economia/transparencia/autoridades-personal",
      "published": "без даты",
      "checked": "2026-12-01",
      "claim": "Министр экономики – Луис Капуто. Секретариат сельского хозяйства, животноводства и рыболовства в составе министерства возглавляет Серхио Ираэта.",
      "institution": "Министерство экономики Аргентины"
    },
    {
      "id": "ARG05",
      "country": "ARG",
      "fields": "Срок полномочий президента и обновление палат Конгресса",
      "url": "https://www.argentina.gob.ar/normativa/nacional/ley-24430-804/texto",
      "published": "Конституция в редакции 1994 года",
      "checked": "2026-12-01",
      "claim": "Президентский срок – четыре года. Каждые два года обновляются половина Палаты депутатов и представительство трети сенатских округов (ст. 50, 56 и 90).",
      "institution": "Аргентина, официальный портал законодательства"
    },
    {
      "id": "ARG06",
      "country": "ARG",
      "fields": "Министр обороны и министр иностранных дел",
      "url": "https://www.argentina.gob.ar/noticias/pasamos-de-sostener-nuestra-presencia-en-la-antartida-potenciar-nuestra-proyeccion",
      "published": "ноябрь 2026",
      "checked": "2026-12-01",
      "claim": "Министр обороны Карлос Альберто Прести и министр иностранных дел Пабло Кирно вместе открыли антарктическую кампанию.",
      "institution": "Министерство обороны Аргентины"
    },
    {
      "id": "A_ARG",
      "country": "ARG",
      "fields": "Форма правления, глава государства, следующие выборы",
      "url": "https://www.allianz-trade.com/en_global/economic-research/country-reports/Argentina.html",
      "published": "сентябрь 2026",
      "checked": "2026-12-01",
      "claim": "Карточка указывает президентскую республику, президента Хавьера Милея и президентские и парламентские выборы в 2027 году.",
      "institution": "Allianz Trade"
    },
    {
      "id": "W01",
      "country": "ALL",
      "fields": "WhoGov Cross-sectional, исходные строки 2025",
      "url": "https://www.sv.uio.no/isv/english/research/projects/getgov/whogov-4.0/whogov_crosssectional_v4.0.csv",
      "published": "Версия 4.0, 30.05.2026",
      "checked": "2026-12-01",
      "claim": "Выпуск 4.0. Из файла взяты состав, возраст, стаж, партийные показатели и тип режима за 2025 год.",
      "institution": "WhoGov / Университет Осло"
    },
    {
      "id": "W02",
      "country": "ALL",
      "fields": "Определения полей WhoGov",
      "url": "https://doi.org/10.18710/OLPOZK/J4LCTE",
      "published": "2026-08-26",
      "checked": "2026-12-01",
      "claim": "Кодбук и приложение к WhoGov. Определения полей агрегированной таблицы.",
      "institution": "WhoGov / DataverseNO"
    },
    {
      "id": "V01",
      "country": "ALL",
      "fields": "Доля территории под контролем государства",
      "url": "https://ourworldindata.org/grapher/percentage-of-territory-controlled-by-government",
      "published": "Наблюдения 2025. Обновлено 17.03.2026",
      "checked": "2026-12-01",
      "claim": "Центральная экспертная оценка эффективного контроля в процентах. Сохранена точность выгрузки.",
      "institution": "V-Dem v16 / Our World in Data"
    }
  ],
  "definitions": {
    "n_total": "Число записей / должностей в базе, включая вакансии и несколько должностей одного человека.",
    "n_individuals": "Число уникальных людей без вакансий и повторных должностей одного человека.",
    "n_core": "Уникальные люди на ключевых должностях правительства.",
    "n_minister": "Число министров кабинета; заместители и junior ministers исключены.",
    "leaderexperience_continuous": "Число последовательных ежегодных наблюдений лидера в WhoGov. Счет начинается с 1; не равно полным календарным годам.",
    "leaderexperience_total": "Количество ежегодных наблюдений лидера в WhoGov за все его сроки. Зависит от начала покрытия страны.",
    "average_total": "Средний стаж в правительстве, группа total; годы, значение WhoGov за 2025.",
    "average_core": "Средний стаж в правительстве, группа core; годы, значение WhoGov за 2025.",
    "average_minister": "Средний стаж в правительстве, министры кабинета; годы, значение WhoGov за 2025.",
    "age_total": "Средний возраст в группе total; годы, исходное значение WhoGov.",
    "age_core": "Средний возраст в группе core; годы, исходное значение WhoGov.",
    "age_minister": "Средний возраст министров кабинета; годы, исходное значение WhoGov.",
    "age_share": "Доля записей total с известным возрастом. Хранится от 0 до 1, показывается в процентах.",
    "n_party": "Число партий, представленных в правительстве по WhoGov за 2025.",
    "party_share": "Доля записей с указанной партийной принадлежностью. Из расчёта исключены представители при ООН, послы и руководители центральных банков.",
    "system_category": "Классификация Cheibub с обновлением Bjørnskov и Rode, перенесенная в WhoGov. Сохранена как категория источника за 2025.",
    "leader_start_date": "Исходная дата начала лидерства WhoGov. В текущих полях используются отдельно проверенные даты.",
    "leader_end_date": "Дата окончания лидерства. NA означает отсутствие даты в исходной выгрузке.",
    "m_finance": "Имя министра финансов в WhoGov 2025; текущая должность проверена отдельно.",
    "m_agriculture": "Имя министра сельского хозяйства в WhoGov 2025; NA / Na означает отсутствие записи.",
    "m_defense": "Имя министра обороны в WhoGov 2025; текущая должность проверена отдельно.",
    "m_foreignaffairs": "Имя министра иностранных дел в WhoGov 2025; текущая должность проверена отдельно."
  }
}''')


import argparse
import sys
import zipfile
from datetime import date, datetime
from pathlib import Path


def select_verified(registry, requested):
    """Выбрать проверенные карточки стран в заданном порядке."""
    cards = registry["countries"]
    if requested is None or requested == ["ALL"]:
        return list(cards.values())
    unknown = [code for code in requested if code not in cards]
    if unknown:
        raise ValueError("Для этих кодов в реестре нет проверенной карточки: " + ", ".join(unknown))
    if len(requested) != len(set(requested)):
        raise ValueError("Одна и та же страна указана несколько раз.")
    return [cards[code] for code in requested]


def export_politics(codes, year, *, bundle, output_dir, refresh_statistics=False,
                    refresh_allianz=False, offline=False, progress=True):
    """Соединить статистику и датированные страновые проверки в рабочую книгу pol."""
    if offline and (refresh_statistics or refresh_allianz):
        raise ValueError("При --offline архивы и карточки читаются локально. Уберите флаги обновления.")
    if type(year) is not int or not 1900 <= year <= date.today().year:
        raise ValueError("Проверьте год статистических данных.")
    requested = [code.strip().upper() for code in codes] if codes is not None else None
    countries = select_verified(REGISTRY, requested)
    selected_codes = {country["code"] for country in countries}
    source_scope = selected_codes | {"ALL"}
    sources = [source for source in REGISTRY["sources"] if source["country"] in source_scope]

    # Дата текущего запуска не меняет дату содержательной проверки.
    if progress:
        print(f"Стран в выборке: {len(countries)}. Статистический год: {year}.", flush=True)
    whogov, territory, manifest = load_statistics(
        Path(bundle), year, refresh=refresh_statistics, offline=offline, progress=progress)
    archived = {country["code"]: country["allianz"] for country in countries}
    reports, warnings = load_allianz(archived, refresh=refresh_allianz, progress=progress,
                                     cache_dir=Path(bundle).parent / ".allianz-cache")
    for warning in warnings:
        print(warning, file=sys.stderr)
    if progress:
        print("Сборка Excel из статистики, карточек Allianz и проверенных страновых записей.", flush=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    path = Path(output_dir) / f"Политика_{len(countries)}_стран_{year}_{stamp}.xlsx"
    path.parent.mkdir(parents=True, exist_ok=True)
    write_politics_workbook(path, countries, whogov, territory, reports, sources,
                            REGISTRY["definitions"], year, manifest=manifest)
    return path


def main():
    root = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--countries", nargs="+", default=None, metavar="ISO3",
                        help="Коды стран в порядке вывода. По умолчанию весь проверенный реестр.")
    parser.add_argument("--year", type=int, default=2025, help="Общий год WhoGov и V-Dem (по умолчанию 2025).")
    parser.add_argument("--source-zip", type=Path, default=Path("politics_sources.zip"), help="Архив CSV источников.")
    parser.add_argument("--output-dir", type=Path, default=Path("outputs"), help="Папка результата.")
    parser.add_argument("--refresh", action="store_true", help="Загрузить статистику и проверить карточки Allianz.")
    parser.add_argument("--refresh-statistics", action="store_true", help="Заново скачать WhoGov и V-Dem/OWID.")
    parser.add_argument("--refresh-allianz", action="store_true", help="Запросить карточки Allianz для выбранных стран.")
    parser.add_argument("--offline", action="store_true", help="Работать только с локальными копиями.")
    parser.add_argument("--quiet", action="store_true", help="Вывести только путь к книге и предупреждения, если есть.")
    args = parser.parse_args()
    try:
        output = export_politics(
            args.countries, args.year, bundle=root / args.source_zip, output_dir=root / args.output_dir,
            refresh_statistics=args.refresh or args.refresh_statistics,
            refresh_allianz=args.refresh or args.refresh_allianz, offline=args.offline, progress=not args.quiet)
    except (OSError, ValueError, zipfile.BadZipFile) as exc:
        parser.exit(1, f"Ошибка: {exc}\n")
    print(output)


if __name__ == "__main__":
    main()
