"""Проверка сохранённого листа news или TSV с той же шапкой. Файл открывается только для чтения."""

import argparse
import csv
import itertools
import re
import sys
from collections import Counter
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path
from urllib.parse import urlsplit


HEADER = [""]
for scope, label in (("internal", "Внутренние"), ("international", "Международние")):
    HEADER.append(label)
    HEADER.extend(f"{field}_{scope}_{i}" for field in ("news", "date", "source") for i in range(1, 6))


def blank(value):
    return value is None or (isinstance(value, str) and not value.strip())


@contextmanager
def rows_from(path):
    if path.suffix.lower() not in (".xlsx", ".xlsm"):
        with path.open(encoding="utf-8-sig", newline="") as stream:
            yield enumerate(csv.reader(stream, delimiter="\t"), 1)
        return
    from openpyxl import load_workbook

    book = load_workbook(path, read_only=True, data_only=False)
    try:
        if "news" not in book.sheetnames:
            raise ValueError(f"{path.name}: отсутствует лист news")
        yield enumerate(book["news"].values, 1)
    finally:
        book.close()


def data_rows(path):
    with rows_from(path) as rows:
        for _, row in itertools.islice(rows, 8):
            if [x if x is not None else "" for x in row[:33]] == HEADER and all(blank(x) for x in row[33:]):
                break
        else:
            raise ValueError(f"{path.name}: шапка из 33 полей не найдена в первых восьми строках")
        for n, row in rows:
            if all(blank(x) for x in row):
                continue
            if len(row) < 33 or any(not blank(x) for x in row[33:]):
                raise ValueError(f"{path.name}, строка {n}: нарушена ширина записи")
            yield n, row[:33]


def read_day(value):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str) and re.fullmatch(r"[0-9]{2}\.[0-9]{2}\.[0-9]{4}", value):
        try:
            return datetime.strptime(value, "%d.%m.%Y").date()
        except ValueError:
            pass
    return None


def valid_url(value):
    if not isinstance(value, str) or re.search(r"\s", value):
        return False
    try:
        parsed = urlsplit(value)
        return parsed.scheme in ("https", "http") and bool(parsed.hostname)
    except ValueError:
        return False


def check(path, start, end, template=None):
    errors, keys, seen = [], [], set()
    totals, incomplete = Counter(), Counter()
    for rownum, row in data_rows(path):
        key = row[0]
        if not isinstance(key, str) or blank(key) or key in seen:
            errors.append(f"Строка {rownum}: пустой или повторный ключ {key!r}")
        keys.append(key)
        seen.add(key)
        if not blank(row[1]) or not blank(row[17]):
            errors.append(f"{key}: заполнен столбец-разделитель")
        stories = set()
        for scope, first in (("internal", 2), ("international", 18)):
            count = 0
            for i in range(5):
                news, stamp, url = (row[first + i + offset] for offset in (0, 5, 10))
                missing = [blank(x) for x in (news, stamp, url)]
                loc = f"{key}, {scope}_{i+1}"
                if all(missing):
                    continue
                if any(missing):
                    errors.append(f"{loc}: неполная тройка")
                    continue
                count += 1
                if not isinstance(news, str) or news.startswith(("=", "#")):
                    errors.append(f"{loc}: требуется текст новости")
                else:
                    norm = " ".join(news.casefold().split()).rstrip(".!?")
                    if norm in stories:
                        errors.append(f"{loc}: текст новости повторён в строке страны")
                    stories.add(norm)
                day = read_day(stamp)
                if day is None or not start <= day <= end:
                    errors.append(f"{loc}: дата {stamp!r} некорректна или вне периода")
                if not valid_url(url):
                    errors.append(f"{loc}: требуется прямой HTTP(S) URL в значении ячейки")
            totals[scope] += count
            incomplete[scope] += count < 5
    if not keys:
        errors.append("Нет строк стран")
    if template and keys != [row[0] for _, row in data_rows(template)]:
        errors.append("Ключи стран или их порядок расходятся с исходным шаблоном")
    print(f"Стран: {len(keys)}. Заполненных троек: {totals['internal']} внутренних, {totals['international']} международных.")
    print(f"Стран с менее чем пятью тройками: {incomplete['internal']} для внутренних, {incomplete['international']} для международных.")
    for error in errors:
        print(error, file=sys.stderr)
    return bool(errors)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    window = parser.add_mutually_exclusive_group(required=True)
    window.add_argument("--year", type=int)
    window.add_argument("--start", type=date.fromisoformat)
    parser.add_argument("--as-of", type=date.fromisoformat)
    parser.add_argument("--template", type=Path)
    args = parser.parse_args()
    try:
        start = args.start or date(args.year, 1, 1)
        end = min(args.as_of or date.today(), date.today())
        if args.year is not None:
            end = min(end, date(args.year, 12, 31))
        if end < start:
            parser.error("Конец периода раньше начала")
        return check(args.file, start, end, args.template)
    except (OSError, ImportError, ValueError, csv.Error) as exc:
        parser.exit(2, f"{exc}\n")


if __name__ == "__main__":
    sys.exit(main())
