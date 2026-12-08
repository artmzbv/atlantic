"""Проверка устройства TSV российских двусторонних проектов без сетевых запросов."""
import argparse
import csv
import sys
from pathlib import Path
from urllib.parse import urlsplit


def present(value):
    return value.strip() not in ("", "0")


def valid_url(value):
    try:
        address = urlsplit(value)
        return address.scheme in {"http", "https"} and bool(address.hostname) and not any(ch.isspace() for ch in value)
    except ValueError:
        return False


def check(path):
    expected = [f"pr_ru_{n}" for n in range(1, 9)]
    seen = set()
    errors = 0
    placeholders = 0
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.reader(stream, delimiter="\t", strict=True)
        header = next(rows, [])
        if not header or header[0] not in {"", "country", "Страна"} or header[1:] != expected + [n + "_link" for n in expected]:
            raise ValueError("Шапка должна содержать страну, восемь описаний и восемь ссылок в порядке номеров.")
        for line, row in enumerate(rows, 2):
            if not any(row):
                continue
            if len(row) != 17:
                print(f"Строка {line}: {len(row)} полей, ожидается 17")
                errors += 1
                continue
            country = row[0].strip()
            if not country or country.casefold() in seen:
                print(f"Строка {line}: пустой или повторный ключ {country!r}")
                errors += 1
            seen.add(country.casefold())
            for index in range(1, 9):
                description, url = row[index].strip(), row[index + 8].strip()
                placeholders += int(description == "0" or url == "0")
                if present(description) != present(url):
                    print(f"{country}, позиция {index}: заполнена только одна половина пары")
                    errors += 1
                elif present(url):
                    for address in url.splitlines():
                        if address.strip() and not valid_url(address.strip()):
                            print(f"{country}, позиция {index}: некорректный URL {address.strip()!r}")
                            errors += 1
    print(f"Стран: {len(seen)}. Пар с нулевым заполнителем: {placeholders}. Структурных ошибок: {errors}.")
    return int(bool(errors))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("table", type=Path)
    try:
        sys.exit(check(parser.parse_args().table))
    except (OSError, ValueError, csv.Error) as error:
        print(error, file=sys.stderr)
        sys.exit(2)
