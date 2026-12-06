
"""Read the agro and food fields published on Sheet1."""
import hashlib
import math
from pathlib import Path

from openpyxl.utils.cell import get_column_letter

from import_countries import country_code, identity_columns, row_identity
from workbook_source import read_workbook_table

AGRO_FIELDS = tuple(f'{prefix}_{field}' for prefix in ('top_1', 'top_2', 'top_3', 'top_4', 'others')
                    for field in ('production_value', 'export_value', 'processed_value', 'import_value', 'stock_value'))
AGRO_NAMES = tuple(f'top_{index}_production_name' for index in range(1, 5))
FOOD_NAMES = tuple(f'top_{index}_food_name_ru' for index in range(1, 7))
FOOD_VALUES = ('top_1_food_value', 'top_2_food_value', 'top_3_food_Value', 'top_4_food_value', 'top_5_food_value', 'top_6_food_value')


def number(value, signed=False):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        return None
    if value < 0 and not signed:
        raise ValueError('Negative amount outside stock variation')
    return value


def read_agro_food(path):
    path = Path(path)
    before = hashlib.sha256(path.read_bytes()).hexdigest()
    table = read_workbook_table(path, 'Sheet1')
    identity = identity_columns(table.headers)
    fields = {
        'agro': (*AGRO_NAMES, *AGRO_FIELDS, 'agro_year'),
        'food': (*FOOD_NAMES, *FOOD_VALUES, 'food_country_total', 'food_world_total', 'food_year'),
    }
    optional_food = ('food_comment', 'food_comment_brief', 'food_comment_source', 'food_comment_source_url')
    columns = {}
    for field in (*fields['agro'], *fields['food'], *optional_food):
        found = [idx for idx, header in enumerate(table.headers) if header.casefold() == field.casefold()]
        if len(found) > 1:
            raise ValueError(f'Sheet1: duplicate source column {field}')
        if found:
            columns[field] = found[0]
    records = {'agro': {}, 'food': {}}
    audit = {section: {'sheet': 'Sheet1', 'rows': [], 'unavailable': []} for section in fields}
    seen = set()
    for row_number, row in zip(table.row_numbers, table.rows):
        names = row_identity(row, identity)
        if not any(names.values()):
            continue
        code = country_code(names, row_number)
        if code in seen:
            raise ValueError(f'Sheet1!{row_number}: duplicate source row for {code}')
        seen.add(code)
        for section, required in fields.items():
            record = {}
            cells = {}
            for field in (*required, *(optional_food if section == 'food' else ())):
                index = columns.get(field)
                if index is None:
                    continue
                value = row[index]
                cell = f'Sheet1!{get_column_letter(index + 1)}{row_number}'
                if field in (*AGRO_NAMES, *FOOD_NAMES, *optional_food):
                    record[field] = value if isinstance(value, str) else None
                else:
                    try:
                        record[field] = number(value, signed=field.endswith('_stock_value'))
                    except ValueError as error:
                        raise ValueError(f'{cell}: {error}') from error
                cells[field] = cell
            missing = [field for field in required if record.get(field) is None]
            if missing or not 1900 <= record[section + '_year'] <= 2100:
                audit[section]['unavailable'].append({'code': code, 'row': row_number, 'fields': missing})
                continue
            if section == 'agro':
                record.update({'agro_source_unit': 'million-tonnes', 'agro_value_scale': 1,
                               'agro_display_unit': 'million-tonnes', 'agro_source': 'FAOSTAT SCL',
                               'agro_data_available': True})
            else:
                record.update({'food_benchmark_scope': 'world', 'food_source_unit': 'kcal/capita/day',
                               'food_source': 'FAOSTAT', 'food_data_available': True})
            record[f'{section}_source_sheet'] = 'Sheet1'
            record[f'{section}_source_book'] = path.name
            records[section][code] = record
            audit[section]['rows'].append({'code': code, 'row': row_number, 'cells': cells, 'record': record})
    if before != hashlib.sha256(path.read_bytes()).hexdigest():
        raise ValueError('Source workbook changed during read')
    audit.update({'source': str(path.resolve()), 'sha256': before, 'workbookUnchanged': True})
    return records, audit
