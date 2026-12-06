"""Read the named lang/eth sources without changing any workbook cells."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re

import openpyxl
from openpyxl.utils.cell import get_column_letter

from education_source import COUNTRY_ALIASES as LEGACY_COUNTRY_ALIASES, COUNTRY_CODES, normalized
from import_countries import COUNTRY_CODES as DASHBOARD_COUNTRY_CODES, ISO3, country_code, identity_columns, row_identity
from workbook_source import read_workbook_table, column_positions


COUNTRY_ALIASES = {**ISO3, **LEGACY_COUNTRY_ALIASES}
LANG_FIELDS = tuple(f'{prefix}_lang_{index}' for prefix, count in (('off', 4), ('local', 7))
                    for index in range(1, count + 1))
ETH_FIELDS = tuple(f'eth_{kind}_{index}' for kind in ('name', 'value') for index in range(1, 7))
REL_FIELDS = tuple(f'rel_{kind}_{index}' for kind in ('name', 'value') for index in range(1, 7))
FIELDS = LANG_FIELDS + ETH_FIELDS


def field_name(value, sheet):
    value = str(value or '').strip().lower()
    match = re.fullmatch(r'(off|local)_lang_?(\d+)', value)
    if match and value.replace('_', '') in {field.replace('_', '') for field in LANG_FIELDS}:
        return f'{match[1]}_lang_{int(match[2])}'
    match = re.fullmatch(r'(?:eth_)?(name|value)_?(\d+)', value)
    if match and 1 <= int(match[2]) <= 6 and sheet == 'eth':
        return f'eth_{match[1]}_{int(match[2])}'
    if sheet == 'rel' and value in REL_FIELDS:
        return value
    return None


def text_value(cell):
    value = cell.value
    if cell.data_type in ('e', 'f') or not isinstance(value, str):
        return None
    value = value.strip().replace('\u2014', '\u2013')
    return value if value and not value.startswith('#') else None


def number_value(cell):
    value = cell.value
    if cell.data_type in ('e', 'f') or isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return value if math.isfinite(value) and value >= 0 else None


def cell_info(cell, sheet, coordinate):
    return {'sheet': sheet, 'cell': coordinate, 'value': cell.value,
            'dataType': cell.data_type, 'numberFormat': cell.number_format}


def source_rows(workbook, sheet_name, required, country_codes=COUNTRY_CODES):
    if sheet_name not in workbook.sheetnames:
        raise ValueError(f'В книге отсутствует исходный лист {sheet_name}; данные языков и этнического состава сохранены.')
    sheet = workbook[sheet_name]
    heading = None
    for row_number, row in enumerate(sheet.iter_rows(max_row=min(8, sheet.max_row)), 1):
        columns = {field: index for index, cell in enumerate(row)
                   if (field := field_name(cell.value, sheet_name)) in required}
        if set(columns) == set(required):
            heading = (row_number, columns)
            break
    if heading is None:
        raise ValueError(f'Не найдены все новые поля листа {sheet_name}; существующие данные не обновлены.')
    records, cells, raw_rows = {}, {}, {}
    for row_number, row in enumerate(sheet.iter_rows(min_row=heading[0] + 1), heading[0] + 1):
        code = COUNTRY_ALIASES.get(normalized(row[0].value))
        if code not in country_codes:
            continue
        if code in records:
            raise ValueError(f'Повтор страны {code} на листе {sheet_name}.')
        record, evidence = {}, {}
        for field, column in heading[1].items():
            cell = row[column]
            record[field] = number_value(cell) if field.startswith(('eth_value_', 'rel_value_')) else text_value(cell)
            evidence[field] = cell_info(cell, sheet_name, f'{get_column_letter(column + 1)}{row_number}')
        urls = [value for cell in row if (value := text_value(cell)) and value.startswith(('https://', 'http://'))]
        record[f'{sheet_name}_source_url'] = urls[0] if urls else None
        if sheet_name in ('lang', 'eth'):
            annotations = (text_value(cell) for cell in row[max(heading[1].values()) + 1:])
            notes = next((value for value in annotations if value and not value.startswith(('https://', 'http://'))), None)
            if notes:
                record[f'{sheet_name}_source_notes'] = notes
                if sheet_name == 'lang' and code == 'ARE' and 'Дубае' in notes:
                    record['lang_local_scope'] = 'Дубай'
                if sheet_name == 'eth' and 'по гражданству' in notes.casefold():
                    record['eth_source_basis'] = 'citizenship'
            if sheet_name == 'eth' and len(urls) > 1:
                record['eth_source_secondary_url'] = urls[1]
        record[f'{sheet_name}_source_sheet'] = sheet_name
        records[code], cells[code], raw_rows[code] = record, evidence, row
    missing = [code for code in country_codes if code not in records]
    if missing:
        raise ValueError(f'На исходном листе {sheet_name} нет строк стран: ' + ', '.join(missing)
                         + '. Сохраните книгу перед импортом.')
    return records, cells, raw_rows


def share_unit(cells):
    values = [item for row in cells.values() for field, item in row.items()
              if field.startswith('eth_value_') and isinstance(item['value'], (int, float))
              and not isinstance(item['value'], bool) and math.isfinite(item['value']) and item['value'] >= 0]
    nonzero = [item for item in values if item['value'] != 0]
    if not nonzero:
        return None, 'no-positive-values'
    formatted = [item for item in nonzero if '%' in (item['numberFormat'] or '')]
    if formatted:
        if len(formatted) != len(nonzero):
            raise ValueError('В eth смешаны проценты Excel и числа без единиц; уточните единицы до импорта.')
        return 'fraction', 'excel-percent-number-format'
    if max(item['value'] for item in nonzero) > 1:
        return 'percent', 'unformatted-values-above-one'
    totals = [sum(item['value'] for field, item in row.items() if field.startswith('eth_value_')
                  and isinstance(item['value'], (int, float)) and not isinstance(item['value'], bool))
              for row in cells.values()]
    if all(abs(total - 1) < 1e-6 or total == 0 for total in totals):
        return 'fraction', 'complete-rows-sum-to-one'
    raise ValueError('Неоднозначные единицы eth: значения меньше единицы без процентного формата.')


def _ethnicity_records(workbook, country_codes=COUNTRY_CODES):
    records, cells, _ = source_rows(workbook, 'eth', ETH_FIELDS, country_codes)
    unit, reason = share_unit(cells)
    multiplier = 100 if unit == 'fraction' else 1
    for record in records.values():
        pairs = [(record[f'eth_name_{index}'], record[f'eth_value_{index}']) for index in range(1, 7)]
        complete = [(name, value) for name, value in pairs if name is not None and value is not None]
        total = sum(value for _, value in complete) * multiplier
        record.update({
            'eth_value_unit': unit, 'eth_value_unit_evidence': reason,
            'eth_total_share': sum(value for _, value in pairs if value is not None) * multiplier,
            'eth_complete_share': total, 'eth_partial': bool(complete) and abs(total - 100) > 1e-6,
            'eth_incomplete_pairs': [{'index': index, 'name': name, 'value': value}
                                     for index, (name, value) in enumerate(pairs, 1)
                                     if (name is None) != (value is None)],
        })
    return records, cells, unit, reason


def read_ethnicity(path):
    """Read ethnicity for the dashboard countries independently of languages and religions."""
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        return _ethnicity_records(workbook, DASHBOARD_COUNTRY_CODES)[0]
    finally:
        workbook.close()


def _read(path, compare_lookups=True, country_codes=COUNTRY_CODES):
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        languages, lang_cells, _ = source_rows(workbook, 'lang', LANG_FIELDS, country_codes)
        ethnicity, eth_cells, unit, reason = _ethnicity_records(workbook, country_codes)
        religions, _, _ = source_rows(workbook, 'rel', REL_FIELDS, country_codes) if 'rel' in workbook.sheetnames else ({}, {}, {})
        records, rows, false_zeros, errors = {}, [], [], []
        lookup = {}
        if compare_lookups and 'Sheet1' in workbook.sheetnames:
            sheet = workbook['Sheet1']
            iterator = sheet.iter_rows()
            headers = next(iterator)
            columns = {str(cell.value).strip(): index for index, cell in enumerate(headers) if str(cell.value).strip() in FIELDS}
            for row in iterator:
                code = next((COUNTRY_ALIASES.get(normalized(cell.value)) for cell in row[:4]
                             if COUNTRY_ALIASES.get(normalized(cell.value))), None)
                if code:
                    lookup[code] = {field: row[index] for field, index in columns.items()}
        for code in country_codes:
            record = {**languages[code], **ethnicity[code], **religions.get(code, {}),
                      'language_ethnicity_source_book': Path(path).name}
            evidence = {**lang_cells[code], **eth_cells[code]}
            for field, cell in evidence.items():
                if cell['dataType'] == 'e':
                    errors.append({'code': code, 'field': field, **cell})
                cached = lookup.get(code, {}).get(field)
                if record[field] is None and cached is not None and cached.value == 0:
                    false_zeros.append({'code': code, 'field': field, 'lookupCell': cached.coordinate,
                                        'sourceSheet': cell['sheet'], 'sourceCell': cell['cell']})
            records[code] = record
            rows.append({'code': code, 'record': record, 'cells': evidence})
        return {'records': records, 'rows': rows, 'sourceSheets': ['lang', 'eth'] + (['rel'] if religions else []),
                'coverage': {'countries': len(records), 'languages': sum(any(row[field] for field in LANG_FIELDS) for row in records.values()),
                             'ethnicity': sum(any(row[f'eth_name_{i}'] and row[f'eth_value_{i}'] is not None for i in range(1, 7)) for row in records.values())},
                'falseLookupZeros': false_zeros, 'errors': errors, 'shareUnit': unit, 'unitEvidence': reason}
    finally:
        workbook.close()


def _sheet1_records(path, fields, source_key):
    table = read_workbook_table(path)
    columns = column_positions(table.headers)
    for field in fields:
        if len(columns.get(field, ())) != 1:
            raise ValueError(f'В Sheet1 ожидается один столбец {field}')
    identity = identity_columns(table.headers)
    indices = {field: columns[field][0] for field in fields}
    records = {}
    for row_number, row in zip(table.row_numbers, table.rows):
        names = row_identity(row, identity)
        if not any(names.values()):
            continue
        code = country_code(names, row_number)
        if code in records:
            raise ValueError(f'Повторная строка страны в Sheet1: {code}')
        records[code] = {field: row[index] for field, index in indices.items()}
        records[code][source_key] = table.sheet_name
    return records


def read_languages(path):
    records = _sheet1_records(path, LANG_FIELDS, 'lang_source_sheet')
    for record in records.values():
        for field in LANG_FIELDS:
            value = record[field]
            record[field] = value.replace('\u2014', '\u2013') if isinstance(value, str) else None
    return records


def read_religions(path):
    return _sheet1_records(path, REL_FIELDS, 'rel_source_sheet')


def read_languages_religions(path):
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        languages, _, _ = source_rows(workbook, 'lang', LANG_FIELDS)
        religions, _, _ = source_rows(workbook, 'rel', REL_FIELDS)
        return {code: {**languages[code], **religions[code]} for code in COUNTRY_CODES}
    finally:
        workbook.close()


def read_languages_ethnicity(path, country_codes=COUNTRY_CODES):
    return _read(path, compare_lookups=False, country_codes=country_codes)['records']


def audit_languages_ethnicity(path):
    result = _read(path)
    result.pop('records')
    result['sourceBook'] = Path(path).name
    result['sha256'] = hashlib.sha256(Path(path).read_bytes()).hexdigest()
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source')
    parser.add_argument('--audit', required=True)
    args = parser.parse_args()
    Path(args.audit).write_text(json.dumps(audit_languages_ethnicity(args.source), ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
