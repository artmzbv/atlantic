"""Механическая проверка таблицы долей в процентах ВВП. Стандартная библиотека Python 3."""

import argparse
import csv
import re
import sys
from collections import Counter
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlsplit


AGRICULTURE, INDUSTRY, MINING, MANUFACTURING, UTILITIES, CONSTRUCTION, TAX, SERVICES = range(1, 9)
COMMENT, ADJUSTMENT = 25, 26
ADJUSTMENT_HEADER = "Корректировка СНС, п. п."
COMBINED = 27
COMBINED_HEADER = "Промышленность и строительство вместе, %"
TEMPLATE = Path(__file__).resolve().parents[1] / "assets" / "template.tsv"
NUMBER = re.compile(r"[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)")


def read_header(reader):
    return [cell.strip() for cell in next(reader, [])]


def is_url(text):
    try:
        link = urlsplit(text)
        return link.scheme in {"http", "https"} and bool(link.hostname) and not any(c.isspace() for c in text)
    except ValueError:
        return False


def number(text):
    if not text:
        return None
    clean = text.removesuffix("%").strip().replace("−", "-")
    if not NUMBER.fullmatch(clean):
        raise ValueError(text)
    return Decimal(clean.replace(",", "."))


def fmt(value):
    return format(value.normalize(), "f").replace(".", ",")


def compare(label, parts, target):
    total = sum(parts)
    if total != target:
        return (f"{label}: сумма {fmt(total)}, требуется {fmt(target)}, "
                f"разница {fmt(total - target)} п. п.")
    return None


def check_row(row, header, step, sector_total=False):
    if not any(row[1:]):
        return [("ПУСТО", "нет данных по стране")]

    errors, review = [], []
    values = {}
    numeric_columns = [*range(1, 9), *range(16, 23)]
    if len(row) > ADJUSTMENT:
        numeric_columns.append(ADJUSTMENT)
    if len(row) > COMBINED:
        numeric_columns.append(COMBINED)
    for i in numeric_columns:
        try:
            values[i] = number(row[i])
            if values[i] is not None and values[i] % step != 0:
                errors.append(f"{header[i]}: значение {fmt(values[i])} точнее заданного шага {fmt(step)}")
        except ValueError:
            errors.append(f"{header[i]}: ожидаются проценты числом; получено {row[i]!r}")
            values[i] = None

    if not row[23] or is_url(row[23]):
        review.append("в первой колонке «Ссылка» требуется название источника")
    if not is_url(row[24]):
        review.append("во второй колонке «Ссылка» требуется URL исходной таблицы")
    if len(row) > COMMENT and not row[COMMENT]:
        review.append("отсутствует комментарий по стране")

    pairs = []
    names = []
    for i in range(7):
        name, raw = row[9 + i], row[16 + i]
        if bool(name) != bool(raw):
            errors.append(f"услуга {i + 1}: заполнена только половина пары название/значение")
        if name:
            names.append(" ".join(name.casefold().split()))
        if name and values[16 + i] is not None:
            pairs.append(values[16 + i])
    duplicates = [name for name, count in Counter(names).items() if count > 1]
    if duplicates:
        review.append("повтор названия группы услуг: " + ", ".join(duplicates))

    if not errors:
        industry_parts = [values[i] for i in (MINING, MANUFACTURING, UTILITIES)]
        industrial_total = values[INDUSTRY]
        have_all_parts = None not in industry_parts
        if industrial_total is not None and have_all_parts:
            review.append(compare("Добыча + обработка + энергоснабжение и коммунальные отрасли",
                                  industry_parts, industrial_total))
        elif industrial_total is not None:
            review.append("неполная расшифровка промышленности, равенство с итогом не проверено")
            for i in (MINING, MANUFACTURING, UTILITIES):
                if values[i] is not None and values[i] > industrial_total:
                    review.append(f"{header[i]} ({fmt(values[i])}) больше итога промышленности "
                                  f"({fmt(industrial_total)}). Сверьте охват исходных строк")

        gdp_parts = [values[i] for i in (AGRICULTURE, CONSTRUCTION, TAX, SERVICES)]
        if sector_total:
            if values[TAX] is None:
                gdp_parts = [values[i] for i in (AGRICULTURE, CONSTRUCTION, SERVICES)]
            else:
                review.append("для страны с отдельно опубликованным налогом ожидается обычная проверка баланса")
        if values.get(COMBINED) is not None:
            if industrial_total is not None or values[CONSTRUCTION] is not None:
                errors.append("совместный итог промышленности и строительства нельзя включать одновременно с раздельными строками")
            gdp_parts = [values[AGRICULTURE], values[COMBINED], values[SERVICES]]
            if not sector_total or values[TAX] is not None:
                gdp_parts.append(values[TAX])
        elif industrial_total is not None:
            gdp_parts.append(industrial_total)
        else:
            gdp_parts.extend(industry_parts)
        if values.get(ADJUSTMENT) is not None:
            gdp_parts.append(values[ADJUSTMENT])
        if None not in gdp_parts:
            review.append(compare("Структура ВВП", gdp_parts, Decimal(100)))
        else:
            review.append("баланс ВВП не проверен: есть пропуски среди непересекающихся компонентов")

        if values[SERVICES] is None:
            review.append("отсутствует итог сферы услуг")
        elif pairs:
            review.append(compare("Группы услуг", pairs, values[SERVICES]))
        elif values[SERVICES] != 0:
            review.append("нет расшифровки услуг")
    return [("ФОРМАТ", msg) for msg in errors] + [("СВЕРИТЬ", msg) for msg in review if msg]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("table", type=Path, help="путь к TSV с заголовками, UTF-8 (BOM допускается)")
    parser.add_argument("--decimals", type=int, required=True, choices=range(0, 13), metavar="N",
                        help="точность входных долей после запятой, от 0 до 12 (для целых — 0)")
    parser.add_argument("--sector-total-country", action="append", default=[], metavar="КЛЮЧ",
                        help="точное название страны, у которой отрасли образуют весь опубликованный итог и налог отдельно не дан; перед применением проверь методику источника")
    args = parser.parse_args()
    step = Decimal(1).scaleb(-args.decimals)
    seen, counts = set(), Counter()
    try:
        with TEMPLATE.open(encoding="utf-8-sig", newline="") as f:
            expected = read_header(csv.reader(f, delimiter="\t", strict=True))
        with args.table.open(encoding="utf-8-sig", newline="") as f:
            reader = csv.reader(f, delimiter="\t", strict=True)
            header = read_header(reader)
            allowed = (expected[1:COMMENT], expected[1:], [*expected[1:], ADJUSTMENT_HEADER], [*expected[1:], ADJUSTMENT_HEADER, COMBINED_HEADER])
            if not header or header[0] not in ("", "Страна") or header[1:] not in allowed:
                print("ФОРМАТ: заголовки или порядок полей не совпадают с шаблоном.", file=sys.stderr)
                return 2
            for row_number, raw in enumerate(reader, 2):
                row = [cell.strip() for cell in raw]
                if not any(row):
                    continue
                if len(row) != len(header):
                    messages = [("ФОРМАТ", f"{len(row)} полей, ожидается {len(header)}")]
                else:
                    messages = check_row(row, header, step, row[0] in args.sector_total_country)
                key = row[0].casefold()
                if not key or key in seen:
                    messages.append(("ФОРМАТ", "пустое или повторное название страны"))
                seen.add(key)
                for level, message in messages:
                    counts[level] += 1
                    print(f"{level} | запись {row_number} | {row[0] or 'без страны'} | {message}")
                if not messages:
                    counts["БЕЗ СИГНАЛОВ"] += 1
                    print(f"БЕЗ СИГНАЛОВ | {row[0]}")
    except (OSError, UnicodeError, csv.Error) as exc:
        print(f"ФОРМАТ: ошибка чтения TSV: {exc}", file=sys.stderr)
        return 2
    if not seen:
        print("ПУСТО: в таблице нет строк стран")
        return 1
    print(f"Ошибок формата: {counts['ФОРМАТ']}. Сигналов для сверки: {counts['СВЕРИТЬ']}. "
          f"Пустых строк стран: {counts['ПУСТО']}. Стран без механических сигналов: {counts['БЕЗ СИГНАЛОВ']}.")
    return 2 if counts["ФОРМАТ"] else int(bool(counts["СВЕРИТЬ"] or counts["ПУСТО"]))


if __name__ == "__main__":
    sys.exit(main())
