"""Проверка строк листа hist или TSV. Файл открывается только для чтения."""

import argparse
import csv
import re
import sys
from pathlib import Path


HEADER = [""] + [f"{field}_{n}" for n in range(1, 16) for field in ("year", "text")]


def read_table(path):
    if path.suffix.lower() not in {".xlsx", ".xlsm"}:
        with path.open(encoding="utf-8-sig", newline="") as stream:
            return list(csv.reader(stream, delimiter="\t"))
    try:
        from openpyxl import load_workbook
    except ImportError as exc:
        raise ValueError("Для Excel требуется пакет openpyxl. Также поддерживается TSV.") from exc
    book = load_workbook(path, read_only=True, data_only=False)
    try:
        if "hist" not in book.sheetnames:
            raise ValueError("В книге отсутствует лист hist.")
        return [
            ["" if value is None else str(value) for value in row]
            for row in book["hist"].values
        ]
    finally:
        book.close()


def country_rows(path):
    rows = read_table(path)
    if rows and rows[0] and rows[0][0].strip() == "<--- К началу":
        rows = rows[1:]
    if not rows or rows[0][:31] != HEADER or any(rows[0][31:]):
        raise ValueError(f"{path.name}: ожидается шапка из 31 колонки, от пустой A до text_15.")
    result = {}
    for row in rows[1:]:
        if not any(row):
            continue
        if len(row) < len(HEADER) or any(row[len(HEADER):]):
            raise ValueError(f"Строка {row[0]!r}: проверьте число колонок и табуляцию.")
        key = row[0]
        if not key.strip() or key in result:
            raise ValueError(f"Пустой или повторный ключ страны: {key!r}.")
        result[key] = row[1:31]
    if not result:
        raise ValueError("После шапки нет ни одной страны.")
    return result


def plain_year(value):
    match = re.fullmatch(r"(\d{1,4})(?:\s*г\.?)?(?:\s*(до\s+н\.\s*э\.))?", value, re.I)
    if match:
        year = int(match[1])
        return -year if match[2] else year
    return None


def inspect(fields, separator, at_most):
    pairs = []
    seen = set()
    errors = []
    gap = False
    previous_year = None
    for index, (year, desc) in enumerate(zip(fields[::2], fields[1::2]), 1):
        if not year and not desc:
            gap = True
            continue
        if not year.strip() or not desc.strip():
            errors.append(f"пара {index} неполная")
        if gap:
            errors.append(f"пропуск перед парой {index}")
            gap = False
        if any(s != s.strip() or re.search(r"[\r\n\t]", s) for s in (year, desc)):
            errors.append(f"лишний пробел, перенос или табуляция в паре {index}")
        if year.startswith("=") or desc.startswith("="):
            errors.append(f"в паре {index} записана формула")
        normalized = " ".join(desc.casefold().split()).rstrip(".")
        if normalized and normalized in seen:
            errors.append(f"повтор описания в паре {index}")
        seen.add(normalized)
        current_year = plain_year(year)
        if current_year == 0:
            errors.append(f"нулевой год в паре {index}")
        if current_year is not None:
            if previous_year is not None and current_year < previous_year:
                errors.append(f"нарушена хронология в паре {index}")
            previous_year = current_year
        pairs.append((year, desc))
    text_length = sum(len(desc) for _, desc in pairs)
    slide_length = len("\n".join(year + separator + desc for year, desc in pairs))
    if not pairs:
        errors.append("история не заполнена")
    else:
        if text_length > 415 or (not at_most and text_length != 415):
            errors.append("описания должны занимать до 415 символов" if at_most
                          else "описания должны занимать 415 символов")
        if not 480 <= slide_length <= 500:
            errors.append("блок выходит за диапазон 480–500")
    return len(pairs), text_length, slide_length, errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("--template", type=Path, help="Сверить список и порядок ключей.")
    parser.add_argument("--country", action="append", help="Проверить страну по ключу из колонки A.")
    parser.add_argument("--at-most", action="store_true", help="Принять до 415 символов описаний.")
    parser.add_argument("--separator", default=" – ", help="Разделитель между датой и описанием на слайде.")
    args = parser.parse_args()
    try:
        rows = country_rows(args.file)
        if args.template and list(rows) != list(country_rows(args.template)):
            raise ValueError("Список стран или их порядок расходится с шаблоном.")
        keys = list(dict.fromkeys(args.country or rows))
        missing = [key for key in keys if key not in rows]
        if missing:
            raise ValueError("Нет ключей в таблице: " + ", ".join(missing))
    except (OSError, ValueError, csv.Error) as exc:
        parser.exit(2, f"{exc}\n")

    failed = 0
    print("Страна\tПар\tОписания\tБлок\tПроверка")
    for key in keys:
        count, text_length, slide_length, errors = inspect(rows[key], args.separator, args.at_most)
        print(key, count, text_length, slide_length, " / ".join(errors) or "ОК", sep="\t")
        if errors:
            failed += 1
    print(f"Проверено стран: {len(keys)}. С замечаниями: {failed}.")
    return int(bool(failed))


if __name__ == "__main__":
    sys.exit(main())
