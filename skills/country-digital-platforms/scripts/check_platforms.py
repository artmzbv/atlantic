"""Подсчёт объёма status_1…status_4 без изменения входного файла."""
import argparse
import csv
from pathlib import Path
from statistics import mean


def load_rows(path):
    if path.suffix.lower() in {".xlsx", ".xlsm"}:
        from openpyxl import load_workbook
        book = load_workbook(path, read_only=True, data_only=True)
        try:
            return list(book["dig_pl"].values)
        finally:
            book.close()
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.reader(stream, delimiter="\t"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    args = parser.parse_args()
    rows = load_rows(args.file)
    head = ["country"] + [f"{key}_{i}" for i in range(1, 5)
                           for key in ("sphere", "platform", "status")] + ["Слайд", "Источник на слайде"]
    if rows and rows[0] and str(rows[0][0]).strip() == "<--- К началу":
        rows = rows[1:]
    if not rows or list(rows[0][:15]) != head:
        parser.error("Шапка расходится с присланным шаблоном.")
    counts = []
    seen = set()
    partial = 0
    for row in rows[1:]:
        if not any(row):
            continue
        if len(row) < 15 or any(row[15:]) or not row[0] or row[0] in seen:
            parser.error(f"Проверьте ключ и ширину строки {row[:1]}.")
        seen.add(row[0])
        cells = [str(x or "").replace("\r\n", "\n").replace("\r", "\n") for x in row[1:13]]
        if not any(x.strip() for x in cells):
            continue
        gaps = [str(n + 1) for n in range(4) if not all(s.strip() for s in cells[3*n:3*n+3])]
        partial += bool(gaps)
        count = sum(map(len, cells[2::3]))
        counts.append(count)
        print(row[0], count, "неполные сферы " + ", ".join(gaps) if gaps else "4 сферы", sep="\t")
    print(f"Ключей {len(seen)}, заполнено {len(counts)}, из них неполных {partial}.")
    print(f"Средняя длина описаний {mean(counts):.1f}" if counts else "Нет описаний для подсчёта.")


if __name__ == "__main__":
    main()
