"""Read named country trade with Russia without modifying Excel."""
import argparse
import hashlib
import json
import math
from pathlib import Path
from urllib.parse import urlparse

import openpyxl
from openpyxl.utils.cell import get_column_letter

from education_source import COUNTRY_ALIASES as LEGACY_COUNTRY_ALIASES, normalized
from import_countries import COUNTRY_CODES, ISO3


COUNTRY_ALIASES = {**ISO3, **LEGACY_COUNTRY_ALIASES}
FLOW_FIELDS = tuple(f'{side}_{kind}_{index}' for side in ('imp_ru', 'exp_ru')
                    for kind in ('name', 'value') for index in range(1, 11))
PROJECT_FIELDS = tuple(f'pr_ru_{index}{suffix}' for index in range(1, 9) for suffix in ('', '_link'))


def _text(value):
    if not isinstance(value, str):
        return None
    text = value.replace('_x000B_', ' ').replace(chr(0x0B), ' ').replace(chr(0x2014), '–').strip()
    return text if text and not text.startswith('#') else None


def _number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
        return None
    return value


def _year(value):
    if isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return int(number) if math.isfinite(number) and number == int(number) and 1900 <= number <= 2100 else None


def _load_tables(path):
    path = Path(path)
    if path.suffix.lower() == '.json':
        payload = json.loads(path.read_text(encoding='utf-8-sig'))
        books = payload.get('books', []) if isinstance(payload, dict) else payload
        matches = [book for book in books if str(book.get('path', '')).replace('\\', '/').casefold().endswith('/atlantic/data.xlsx')]
        if len(matches) != 1:
            raise ValueError('В JSON не найдена единственная исходная книга atlantic/data.xlsx')
        book = matches[0]
        return {sheet['name']: sheet.get('rows', []) for sheet in book.get('sheets', [])
                if sheet.get('name') in ('tr_ru', 'Sheet1')}, {'book': book.get('path'), 'format': 'open-workbook-json'}
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        return {name: list(workbook[name].iter_rows(max_row=len(COUNTRY_CODES) + 1 if name == 'Sheet1' else None, values_only=True))
                for name in ('tr_ru', 'Sheet1') if name in workbook.sheetnames}, {'book': str(path.resolve()), 'format': 'xlsx-read-only'}
    finally:
        workbook.close()


def _header_columns(row):
    indices = {}
    for index, value in enumerate(row):
        if value is not None:
            indices.setdefault(str(value).strip(), []).append(index)
    columns = {key: values[0] for key, values in indices.items()}
    for number in range(1, 11):
        name, value = f'exp_ru_name_{number}', f'exp_ru_value_{number}'
        if value not in columns and len(indices.get(name, [])) > 1:
            columns[value] = indices[name][1]
    return columns, indices


def _read_ru_trade(path):
    tables, provenance = _load_tables(path)
    if 'tr_ru' not in tables:
        raise ValueError('В исходной книге отсутствует лист tr_ru')
    table = tables['tr_ru']
    heading = None
    for row_number, row in enumerate(table[:30], 1):
        columns, indices = _header_columns(row)
        country_column = columns.get('country', columns.get('страна'))
        if country_column is not None and set(FLOW_FIELDS) <= columns.keys():
            heading = row_number, columns, indices, country_column
            break
    if heading is None:
        raise ValueError('Не найдены исходные заголовки торговли с Россией')
    header_row, columns, indices, country_column = heading
    source_column = next((columns[key] for key in ('по данным', 'tr_ru_country_source', 'trade_ru_source') if key in columns), None)
    year_column = next((columns[key] for key in ('год', 'tr_ru_year', 'trade_ru_year', 'year', 'date') if key in columns), None)
    total_columns = {'imp_ru_total_mln': columns.get('имп_всего_млн'), 'exp_ru_total_mln': columns.get('эксп_всего_млн')}
    records = {code: None for code in COUNTRY_CODES}
    rows, ignored, invalid, flow_stats = [], [], [], []
    for row_number, row in enumerate(table[header_row:], header_row + 1):
        row = list(row) + [None] * max(0, max(columns.values()) + 1 - len(row))
        raw_country = row[country_column]
        code = COUNTRY_ALIASES.get(normalized(raw_country))
        if not code:
            if raw_country is not None:
                ignored.append({'row': row_number, 'country': raw_country})
            continue
        if records[code] is not None:
            raise ValueError(f'Повторная исходная строка торговли с Россией для {code}')
        record = {'ru_trade_source_sheet': 'tr_ru', 'ru_trade_source_book': provenance['book']}
        cells = {}
        for field in FLOW_FIELDS:
            raw = row[columns[field]]
            record[field] = _number(raw) if '_value_' in field else _text(raw)
            cells[field] = f'tr_ru!{get_column_letter(columns[field] + 1)}{row_number}'
            if raw is not None and record[field] is None:
                invalid.append({'code': code, 'field': field, 'cell': cells[field], 'rawValue': raw})
        for field, column in total_columns.items():
            record[field] = _number(row[column]) if column is not None else None
            cells[field] = f'tr_ru!{get_column_letter(column + 1)}{row_number}' if column is not None else None
        record['tr_ru_year'] = _year(row[year_column]) if year_column is not None else None
        record['tr_ru_country_source'] = _text(row[source_column]) if source_column is not None else None
        cells['tr_ru_year'] = f'tr_ru!{get_column_letter(year_column + 1)}{row_number}' if year_column is not None else None
        cells['tr_ru_country_source'] = f'tr_ru!{get_column_letter(source_column + 1)}{row_number}' if source_column is not None else None
        for field in PROJECT_FIELDS:
            column = columns.get(field)
            value = _text(row[column]) if column is not None else None
            if field.endswith('_link') and value and (urlparse(value).scheme not in ('https', 'http') or not urlparse(value).netloc):
                value = None
            record[field] = value
            cells[field] = f'tr_ru!{get_column_letter(column + 1)}{row_number}' if column is not None else None
        for side in ('imp_ru', 'exp_ru'):
            values = [record[f'{side}_value_{index}'] for index in range(1, 11)]
            positive = [value for value in values if value is not None and value > 0]
            flow_stats.append({'code': code, 'flow': side, 'sourceTotalMillion': record[f'{side}_total_mln'],
                               'sumComponentsMillion': sum(value for value in values if value is not None),
                               'positiveItems': len(positive), 'minimumPositiveMillion': min(positive) if positive else None,
                               'maximumMillion': max(positive) if positive else None,
                               'missingNames': [index for index in range(1, 11) if record[f'{side}_name_{index}'] is None]})
        records[code] = record
        rows.append({'code': code, 'country': raw_country, 'row': row_number, 'record': record, 'cells': cells})
    false_zeros, mismatches, sheet1_duplicates = [], [], {}
    if tables.get('Sheet1'):
        selected = tables['Sheet1']
        selected_columns, selected_indices = _header_columns(selected[0])
        sheet1_duplicates = {key: [get_column_letter(index + 1) for index in values]
                             for key, values in selected_indices.items() if key in FLOW_FIELDS and len(values) > 1}
        identities = [selected_columns[key] for key in ('name_WB', 'name_IMF', 'name_ru', 'ISO3', 'code') if key in selected_columns]
        for row_number, row in enumerate(selected[1:len(COUNTRY_CODES) + 1], 2):
            code = next((COUNTRY_ALIASES.get(normalized(row[column])) for column in identities
                         if column < len(row) and COUNTRY_ALIASES.get(normalized(row[column]))), None)
            if not code or records.get(code) is None:
                continue
            for field in (*FLOW_FIELDS, 'tr_ru_year', 'tr_ru_country_source', *PROJECT_FIELDS):
                column = selected_columns.get(field)
                if column is None or column >= len(row):
                    continue
                expected, raw = records[code][field], row[column]
                actual = _year(raw) if field == 'tr_ru_year' else _number(raw) if '_value_' in field else _text(raw)
                if expected is None and raw == 0:
                    false_zeros.append({'code': code, 'field': field, 'sheet1Cell': f'{get_column_letter(column + 1)}{row_number}', 'sourceValue': None})
                elif actual != expected:
                    mismatches.append({'code': code, 'field': field, 'sheet1Cell': f'{get_column_letter(column + 1)}{row_number}',
                                       'sheet1Value': raw, 'sourceValue': expected})
    report = {'sheet': 'tr_ru', 'source': provenance, 'headerRow': header_row,
              'units': 'All values and totals are million USD; no rounding or scaling in the reader.',
              'coverageCountries': len(rows), 'expectedCountries': len(COUNTRY_CODES),
              'coverageByField': {field: sum(record is not None and record.get(field) is not None for record in records.values())
                                  for field in (*FLOW_FIELDS, 'tr_ru_year', 'tr_ru_country_source', *PROJECT_FIELDS)},
              'missingCountries': [code for code, record in records.items() if record is None],
              'sourceYears': sorted({record['tr_ru_year'] for record in records.values() if record is not None and record.get('tr_ru_year') is not None}),
              'sourceInstitution': None, 'invalidCells': invalid, 'flowStats': flow_stats,
              'falseLookupZeros': false_zeros, 'cachedValueMismatches': mismatches,
              'duplicateSheet1Headers': sheet1_duplicates, 'rows': rows, 'ignoredRows': ignored,
              'brunei': next((entry for entry in rows if entry['code'] == 'BRN'), None)}
    return records, report


def read_ru_trade(path):
    return _read_ru_trade(path)[0]


def audit_ru_trade(path):
    return _read_ru_trade(path)[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True)
    parser.add_argument('--out', required=True)
    args = parser.parse_args()
    source, output = Path(args.source).resolve(), Path(args.out).resolve()
    if source == output:
        parser.error('Отчёт не может заменять исходную книгу')
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    report = audit_ru_trade(source)
    after = hashlib.sha256(source.read_bytes()).hexdigest()
    report.update({'sha256Before': before, 'sha256After': after, 'sourceUnchanged': before == after})
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps({'coverageCountries': report['coverageCountries'], 'sourceYears': report['sourceYears'],
                      'invalidCells': len(report['invalidCells']), 'sourceUnchanged': before == after}))


if __name__ == '__main__':
    main()
