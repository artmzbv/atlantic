"""Read the direct pol source without relying on cached Sheet1 lookups."""
import datetime
import hashlib
import math
from pathlib import Path
import re
from urllib.parse import urlparse
import openpyxl
from openpyxl.utils.cell import get_column_letter
from education_source import COUNTRY_ALIASES, COUNTRY_CODES, normalized
from tourism_source import _hyperlinks
from import_countries import country_code, identity_columns, row_identity
from workbook_source import SHEET_NAME, column_positions


SHEET1_FIELDS = ('pol_leader', 'pol_post', 'pol_post_date', 'pol_post_elections',
                 'pol_post_years', 'pol_post_entry', 'pol_territory')


def read_sheet1_politics(path):
    path = Path(path)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        rows = workbook[SHEET_NAME].iter_rows()
        headers = [str(cell.value).strip() if cell.value is not None else '' for cell in next(rows)]
        columns = column_positions(headers)
        fields = list(SHEET1_FIELDS)
        if 'pol_source_url' in columns:
            fields.append('pol_source_url')
        for field in fields:
            if len(columns.get(field, ())) != 1:
                raise ValueError(f'В Sheet1 ожидается один столбец политики {field}')
        identity = identity_columns(headers)
        indices = {field: columns[field][0] for field in fields}
        records, audit_rows, errors = {}, [], []
        for row_number, row in enumerate(rows, 2):
            names = row_identity([cell.value for cell in row], identity)
            if not any(names.values()):
                continue
            code = country_code(names, row_number)
            record = {}
            cells = {}
            for field, column in indices.items():
                cell = row[column]
                value = clean(cell)
                coordinate = f'{SHEET_NAME}!{get_column_letter(column + 1)}{row_number}'
                if cell.data_type == 'e':
                    errors.append({'code': code, 'cell': coordinate, 'error': str(cell.value)})
                if field == 'pol_territory' and value == 0:
                    value = None
                if field in NUMBERS and value is not None and not isinstance(value, (int, float)):
                    try:
                        number = float(value)
                        value = number if math.isfinite(number) else None
                    except (TypeError, ValueError):
                        value = None
                if field == 'pol_source_url' and not valid_url(value):
                    value = None
                if value is not None:
                    record[field] = value
                    cells[field] = coordinate
            if not record:
                continue
            if code in records:
                raise ValueError(f'Повторная строка политики в Sheet1: {code}')
            records[code] = record
            audit_rows.append({'code': code, 'row': row_number, 'record': record, 'cells': cells})
    finally:
        workbook.close()
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError('data.xlsx изменилась во время чтения политики')
    return records, {'sheet': SHEET_NAME, 'sha256': digest, 'countries': len(records),
                     'errors': errors, 'rows': audit_rows, 'workbookUnchanged': True}

CORE_COLUMNS = {'pol_leader': 1, 'pol_leader_latin': 2, 'pol_post': 3, 'pol_post_date': 4,
                'pol_post_elections': 5, 'pol_post_years': 6, 'pol_post_entry': 7, 'pol_territory': 8,
                'pol_materials': 10, 'pol_entry_details': 11, 'pol_source_references': 12,
                'pol_source_changes': 13, 'pol_verification_status': 14,
                'pol_party': 20, 'pol_finance_minister': 32, 'pol_agriculture_minister': 33,
                'pol_defence_minister': 34, 'pol_foreign_minister': 35, 'pol_regime_classification': 36,
                'pol_government_form': 37, 'pol_legacy_elections': 38}
NUMBERS = {'pol_post_years', 'pol_territory'}


def clean(cell):
    value = cell.value
    if cell.data_type in ('e', 'f') or isinstance(value, bool):
        return None
    if isinstance(value, (datetime.datetime, datetime.date)):
        return value.isoformat()
    if isinstance(value, (int, float)):
        return value if math.isfinite(value) else None
    if isinstance(value, str):
        return value.strip().replace('\u2014', '\u2013') or None
    return None


def valid_url(value):
    if not isinstance(value, str):
        return False
    parsed = urlparse(value)
    return parsed.scheme in ('https', 'http') and bool(parsed.netloc)


def read_politics(path):
    path = Path(path)
    before = hashlib.sha256(path.read_bytes()).hexdigest()
    links = _hyperlinks(path, 'pol')
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        sheet = workbook['pol']
        rows = list(sheet.iter_rows())
        header_index = next((index for index, row in enumerate(rows[:8])
                             if len(row) > 8 and 'Должность фактического лидера' in str(row[3].value)
                             and 'Дата вступления' in str(row[4].value)), None)
        if header_index is None:
            raise ValueError('Direct pol source headers were not found; existing policy data preserved')
        header = rows[header_index]
        records, audit_rows, errors = {}, [], []
        for row_index, row in enumerate(rows[header_index + 1:], header_index + 2):
            code = COUNTRY_ALIASES.get(normalized(row[0].value))
            if not code:
                continue
            if code in records:
                raise ValueError(f'Duplicate policy row: {code}')
            record, cells = {}, {}
            for field, column in CORE_COLUMNS.items():
                value = clean(row[column])
                if field in NUMBERS and value is not None and not isinstance(value, (int, float)):
                    raise ValueError(f'Expected a number in pol!{get_column_letter(column+1)}{row_index}')
                record[field] = value
                cells[field] = f'pol!{get_column_letter(column+1)}{row_index}'
                if row[column].data_type == 'e':
                    errors.append({'code': code, 'cell': cells[field], 'error': str(row[column].value)})
            if record['pol_post_date'] is not None:
                value = record['pol_post_date']
                if not isinstance(value, str) or not re.match(r'^\d{4}-\d{2}-\d{2}', value):
                    raise ValueError(f'Policy date must come from a dated direct source cell: {code}')
            urls = []
            for column, cell in enumerate(row):
                coordinate = f'{get_column_letter(column+1)}{row_index}'
                candidate = links.get(coordinate) or clean(cell)
                if valid_url(candidate) and candidate not in urls:
                    urls.append(candidate)
            source_values = {f'{get_column_letter(column+1)}{row_index}': clean(cell)
                             for column, cell in enumerate(row) if clean(cell) is not None}
            record.update({'pol_source_urls': urls, 'pol_source_url': urls[0] if urls else None,
                           'pol_source_sheet': 'pol', 'pol_source_book': path.name,
                           'pol_territory_year': 2025 if record['pol_territory'] is not None else None,
                           'pol_source_row': row_index, 'pol_source_raw_cells': source_values})
            records[code] = record
            audit_rows.append({'code': code, 'row': row_index, 'country': row[0].value, 'record': record, 'cells': cells})
        missing = [code for code in COUNTRY_CODES if code not in records]
        if missing:
            raise ValueError('Missing policy countries: ' + ', '.join(missing))
        false_zeros = []
        if 'Sheet1' in workbook.sheetnames:
            lookup = list(workbook['Sheet1'].iter_rows(max_row=13))
            columns = {str(cell.value).strip(): index for index, cell in enumerate(lookup[0]) if cell.value is not None}
            territory = columns.get('pol_territory')
            for row in lookup[1:]:
                code = next((COUNTRY_ALIASES.get(normalized(cell.value)) for cell in row[:4]
                             if COUNTRY_ALIASES.get(normalized(cell.value))), None)
                if code and territory is not None and records[code]['pol_territory'] is None and row[territory].value == 0:
                    false_zeros.append({'code': code, 'field': 'pol_territory', 'sheet1Value': 0, 'sourceValue': None})
        report = {'source': str(path), 'sha256': before, 'sheet': 'pol', 'headerRow': header_index+1,
                  'countries': len(records), 'errors': errors, 'falseLookupZeros': false_zeros, 'rows': audit_rows,
                  'globalSourceUrlsExcludedFromCountryAttribution': [clean(cell) for row in rows[:header_index] for cell in row if valid_url(clean(cell))]}
    finally:
        workbook.close()
    if hashlib.sha256(path.read_bytes()).hexdigest() != before:
        raise ValueError('Source workbook changed during readonly policy audit')
    report['workbookUnchanged'] = True
    return records, report
