"""Проверка формата и округления долей в выгрузке UTF-8 TSV."""
import argparse
import csv
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import urlsplit


HEADER = ["Страна", "period"] + [
    f"{key}_{i}" for i in range(1, 9) for key in ("category", "share")
] + ["source", "commentary"]


def read_table(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return [row for row in csv.reader(stream, delimiter="\t") if any(row)]


def parse_share(value):
    s = value.strip().replace(",", ".")
    percent = s.endswith("%")
    token = s[:-1].strip() if percent else s
    try:
        n = Decimal(token)
    except InvalidOperation as error:
        raise ValueError(f"нечисловая доля {value}") from error
    if not n.is_finite() or not 0 <= n <= (100 if percent else 1):
        raise ValueError(f"доля вне шкалы {value}, проценты запишите со знаком %")
    if not percent and n == 1:
        raise ValueError("уточните 1: запишите 1% или 100%")
    scale = 1 if percent else 100
    step = Decimal(1).scaleb(n.as_tuple().exponent) * scale
    # Целый ноль в старой записи-доле сам по себе не задаёт точность 100 п. п.
    return n * scale, min(step, Decimal(1)), percent


def row_errors(row, complete):
    if len(row) != 20:
        return [f"полей {len(row)}, ожидается 20"]
    period, source, note = row[1].strip(), row[18].strip(), row[19].strip()
    if not any(x.strip() for x in row[2:18]):
        if not any((period, source, note)) and not complete:
            return []
        if note and urlsplit(source).scheme in {"http", "https"} and urlsplit(source).netloc:
            return []
        return ["нет распределения: укажите причину и источник проверки"]
    issues, names, modes = [], set(), set()
    if not period:
        issues.append("нет периода")
    if urlsplit(source).scheme not in {"http", "https"} or not urlsplit(source).netloc:
        issues.append("нет прямой ссылки на источник")
    if not note:
        issues.append("нет комментария о методе и базе расчёта")
    total, tolerance = Decimal(0), Decimal(0)
    gap = False
    for i in range(2, 18, 2):
        category, value = (x.strip() for x in row[i:i+2])
        if not category and not value:
            gap = True
            continue
        if gap:
            issues.append("разрыв между парами")
            gap = False
        if not category or not value:
            issues.append(f"неполная пара {i//2}")
            continue
        normalized = " ".join(category.casefold().split())
        if normalized in names:
            issues.append(f"повтор категории {category}")
        names.add(normalized)
        try:
            share, step, mode = parse_share(value)
        except ValueError as error:
            issues.append(str(error))
            continue
        if share:
            modes.add(mode)
        total += share
        tolerance += step / 2
    if len(modes) > 1:
        issues.append("в строке смешаны дроби и проценты")
    delta = abs(100 - total)
    if delta > tolerance:
        issues.append(f"сумма {total}%, вне допуска округления {tolerance} п. п.")
    elif delta and not any(word in note.casefold() for word in ("округл", "round")):
        issues.append(f"сумма {total}%: подтвердите округление в commentary")
    return issues


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("--template", type=Path)
    parser.add_argument("--complete", action="store_true")
    args = parser.parse_args()
    table = read_table(args.file)
    if not table or table[0] != HEADER:
        parser.error("заголовок расходится с 20 колонками шаблона")
    keys = [row[0].strip() for row in table[1:]]
    if args.template and keys != [r[0].strip() for r in read_table(args.template)[1:]]:
        parser.error("состав или порядок стран расходится с шаблоном")
    seen = set()
    bad = filled = 0
    for row, key in zip(table[1:], keys):
        errors = row_errors(row, args.complete)
        if not key or key in seen:
            errors.append("пустой или повторный ключ")
        seen.add(key)
        filled += any(v.strip() for v in row[2:18])
        if errors:
            print(f"{key}: " + "; ".join(errors))
            bad += 1
    print(f"Стран {len(keys)}, распределений {filled}, строк с замечаниями {bad}.")
    return int(bool(bad))


if __name__ == "__main__":
    raise SystemExit(main())
