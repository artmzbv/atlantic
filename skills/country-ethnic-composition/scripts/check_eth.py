"""Проверка типов, пар, источников и сумм листа eth. Книга открывается для чтения."""
import argparse
import math
import re
import sys
from collections import Counter

from openpyxl import load_workbook


def audit(sheet):
    fields = [f'{kind}_{i}' for kind in ('name', 'value') for i in range(1, 7)]
    for row in sheet.iter_rows(min_row=1, max_row=min(8, sheet.max_row)):
        names = [str(c.value or '').strip().lower() for c in row]
        if all(name in names for name in fields):
            if any(names.count(name) != 1 for name in fields):
                raise ValueError('Повтор заголовка name_N или value_N')
            pos = {name: names.index(name) for name in fields}
            sources = [i for i, name in enumerate(names) if name in ('source_1', 'source_2', 'source_3')]
            if not sources:
                sources = list(range(max(pos.values()) + 1, max(pos.values()) + 4))
            first = row[0].row + 1
            break
    else:
        raise ValueError('Шапка eth не найдена в первых восьми строках')
    counts = Counter()
    seen = set()
    units = set()
    for row in sheet.iter_rows(min_row=first):
        country = str(row[0].value or '').strip()
        if not country:
            if any(row[i].value is not None for i in pos.values()):
                yield row[0].coordinate, 'нет ключа страны у заполненной строки'
            continue
        key = ' '.join(country.casefold().split())
        if key in seen:
            yield country, 'повтор ключа страны'
        seen.add(key)
        if not any(row[i].value is not None for i in pos.values()):
            counts['пустых строк'] += 1
            continue
        counts['строк с данными'] += 1
        percentages = []
        labels = set()
        complete = True
        for i in range(1, 7):
            n, v = row[pos[f'name_{i}']], row[pos[f'value_{i}']]
            if n.value is None and v.value is None:
                continue
            valid_name = n.data_type == 's' and isinstance(n.value, str) and bool(n.value.strip()) and not re.fullmatch(r'[-+\d.,%\s]+', n.value) and not re.match(r'https?://', n.value.strip(), re.I)
            valid_value = v.data_type == 'n' and type(v.value) in (int, float) and math.isfinite(v.value)
            if not valid_name or not valid_value:
                yield country, f'{n.coordinate} / {v.coordinate}: проверить имя и числовую долю'
                complete = False
                continue
            label = ' '.join(n.value.casefold().split())
            if label in labels:
                yield country, f'{n.coordinate}: повтор названия группы'
            labels.add(label)
            fraction = '%' in v.number_format
            if v.value != 0:
                units.add(fraction)
            value = v.value * 100 if fraction else v.value
            if not 0 <= value <= 100:
                yield country, f'{v.coordinate}: доля вне 0–100%'
            percentages.append(value)
        if complete and not math.isclose(sum(percentages), 100, abs_tol=0.000001):
            yield country, f'сумма {sum(percentages):g}%. Проверить точность и знаменатель'
        cells = [row[i] for i in sources if i < len(row)]
        if not any(re.search(r'https?://', str(cell.value or ''), re.I) or (cell.hyperlink and cell.hyperlink.target) for cell in cells):
            yield country, 'в полях источников не найдена ссылка'
    if len(units) > 1:
        yield sheet.title, 'на листе смешаны форматы процентов Excel и обычных чисел'
    print(f"Стран {len(seen)}, строк с данными {counts['строк с данными']}, пустых {counts['пустых строк']}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('book')
    args = parser.parse_args()
    book = load_workbook(args.book, data_only=False)
    try:
        issues = list(audit(book['eth']))
        for country, problem in issues:
            print(f'{country} – {problem}')
        return int(bool(issues))
    finally:
        book.close()


if __name__ == '__main__':
    sys.exit(main())
