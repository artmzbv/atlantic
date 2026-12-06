"""Общее чтение Sheet1 без изменения книги и без формульных ошибок в данных."""

from collections import defaultdict
from dataclasses import dataclass
import math
from pathlib import Path
from typing import Any

import openpyxl


SHEET_NAME = 'Sheet1'
EXCEL_ERRORS = frozenset({
    '#N/A', '#REF!', '#VALUE!', '#DIV/0!', '#NAME?', '#NUM!', '#NULL!',
    '#SPILL!', '#CALC!', '#GETTING_DATA', '#FIELD!', '#BLOCKED!', '#CONNECT!',
    '#UNKNOWN!', '#BUSY!', '#Н/Д', '#ССЫЛКА!', '#ЗНАЧ!', '#ДЕЛ/0!', '#ИМЯ?',
    '#ЧИСЛО!', '#ПУСТО!',
})


def is_excel_error(value: Any, data_type: str | None = None) -> bool:
    return data_type == 'e' or (
        isinstance(value, str) and value.strip().upper() in EXCEL_ERRORS
    )


def clean_cell_value(value: Any, data_type: str | None = None) -> Any:
    """Ошибки и формулы без вычисленного результата считаются пропусками."""
    if is_excel_error(value, data_type) or data_type == 'f':
        return None
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if isinstance(value, str):
        return value.strip() or None
    return value


def column_positions(headers: list[str]) -> dict[str, tuple[int, ...]]:
    """Возвращает все позиции каждого заголовка, сохраняя дубли для проверки."""
    positions = defaultdict(list)
    for index, header in enumerate(headers):
        if header:
            positions[header].append(index)
    return {header: tuple(indices) for header, indices in positions.items()}


@dataclass
class WorkbookTable:
    sheet_name: str
    headers: list[str]
    rows: list[list[Any]]
    row_numbers: list[int]
    errors: list[dict[str, Any]]
    duplicate_headers: dict[str, list[int]]


def read_workbook_table(path: str | Path, sheet_name: str = SHEET_NAME) -> WorkbookTable:
    """Читает именно именованный лист. Все номера строк и колонок – как в Excel."""
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if sheet_name not in workbook.sheetnames:
            raise ValueError(
                f'В книге нет листа {sheet_name!r}. Доступны: {", ".join(workbook.sheetnames)}'
            )
        sheet = workbook[sheet_name]
        cells = sheet.iter_rows()
        first = next(cells, None)
        if first is None:
            raise ValueError(f'Лист {sheet_name!r} пуст')
        headers = [str(clean_cell_value(cell.value, cell.data_type) or '').strip() for cell in first]
        rows = []
        row_numbers = []
        errors = []
        for row_number, cell_row in enumerate(cells, start=2):
            values = []
            for column_number, cell in enumerate(cell_row, start=1):
                if is_excel_error(cell.value, cell.data_type):
                    errors.append({
                        'sheet': sheet_name,
                        'row': row_number,
                        'column': column_number,
                        'header': headers[column_number - 1] if column_number <= len(headers) else '',
                        'error': str(cell.value),
                    })
                values.append(clean_cell_value(cell.value, cell.data_type))
            rows.append(values)
            row_numbers.append(row_number)
        duplicates = {
            header: [index + 1 for index in positions]
            for header, positions in column_positions(headers).items() if len(positions) > 1
        }
        return WorkbookTable(sheet_name, headers, rows, row_numbers, errors, duplicates)
    finally:
        workbook.close()


def read_sheet(path: str | Path, sheet_name: str = SHEET_NAME) -> tuple[list[str], list[list[Any]]]:
    table = read_workbook_table(path, sheet_name)
    return table.headers, table.rows
