"""Read the workbook's basic drinking-water indicator and validate its lookups."""
import hashlib
import math
from pathlib import Path
import re

import openpyxl
from openpyxl.utils import get_column_letter

from education_source import COUNTRY_ALIASES, normalized
from import_countries import COUNTRY_NAMES, ISO3, normalize
from source_country_scope import required_country_codes


INDICATOR_CODE = 'SH.H2O.BASW.ZS'
INDICATOR_NAME = 'People using at least basic drinking water services (% of population)'


def percent(value):
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) \
        and math.isfinite(value) and 0 <= value <= 100 else None


def _metadata(code, year, path, source_url, cells):
    return {'water_name_ru': COUNTRY_NAMES[code][0], 'water_year': year,
            'water_world year': year, 'water_unit': 'percent-population',
            'water_metric': 'at-least-basic-drinking-water-services',
            'water_source': 'Всемирный банк', 'water_source_url': source_url,
            'water_indicator_code': INDICATOR_CODE, 'water_indicator_name': INDICATOR_NAME,
            'water_source_sheet': 'water', 'water_source_book': path.name,
            'water_source_cells': cells}


def read_raw_water(path, codes):
    """Use the latest original WDI drinking-water value and same-year benchmarks."""
    if isinstance(codes, str):
        raise TypeError('codes must be a collection of ISO3 codes')
    requested = tuple(dict.fromkeys(str(code).upper() for code in codes))
    unknown = set(requested) - COUNTRY_NAMES.keys()
    if unknown:
        raise ValueError('Неизвестные коды стран water: ' + ', '.join(sorted(unknown)))

    path = Path(path)
    before = hashlib.sha256(path.read_bytes()).hexdigest()
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        sheet = workbook['water']
        rows = sheet.iter_rows(min_row=2)
        headers = [str(cell.value or '').strip() for cell in next(rows)]
        indicator_column = headers.index('Indicator Name')
        country_column = indicator_column - 1
        if country_column < 0 or headers[country_column] != INDICATOR_NAME:
            raise ValueError('Не подтвержден исходный индикатор питьевого водоснабжения')
        year_columns = sorted(((int(header), column) for column, header in enumerate(headers)
                               if re.fullmatch(r'20\d{2}', header)), reverse=True)
        if not year_columns:
            raise ValueError('В исходном ряду water нет лет')
        source_rows = {}
        benchmarks = {'World': 'water_world', 'Sub-Saharan Africa': 'water_sub_africa'}
        for row_number, row in enumerate(rows, 3):
            name = str(row[country_column].value or '').strip()
            ident = benchmarks.get(name) or ISO3.get(normalize(name))
            if ident not in requested and ident not in benchmarks.values():
                continue
            if ident in source_rows:
                raise ValueError(f'Повтор исходного ряда water: {ident}')
            if str(row[indicator_column].value or '').strip() != INDICATOR_NAME:
                raise ValueError(f'Не подтвержден исходный индикатор water: {ident}')
            source_rows[ident] = row_number, row

        source_url = f'https://data.worldbank.org/indicator/{INDICATOR_CODE}'
        records = {}
        for code in requested:
            if code not in source_rows:
                continue
            source_number, source_row = source_rows[code]
            for year, column in year_columns:
                value = percent(source_row[column].value)
                if value is not None:
                    break
            else:
                continue
            record = {'water_country': value}
            cells = {'water_country': f'water!{get_column_letter(column + 1)}{source_number}'}
            for field in benchmarks.values():
                reference = source_rows.get(field)
                if not reference or (number := percent(reference[1][column].value)) is None:
                    raise ValueError(f'Нет ориентира water: {code}/{field}/{year}')
                record[field] = number
                cells[field] = f'water!{get_column_letter(column + 1)}{reference[0]}'
            record.update(_metadata(code, year, path, source_url, cells))
            records[code] = record
    finally:
        workbook.close()

    assert hashlib.sha256(path.read_bytes()).hexdigest() == before, 'Workbook changed during water read'
    return records


def read_water(path, required_codes=None):
    path = Path(path)
    before = hashlib.sha256(path.read_bytes()).hexdigest()
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if 'water' not in workbook.sheetnames:
            raise ValueError('В книге отсутствует лист water')
        rows = list(workbook['water'].iter_rows())
        if len(rows) < 3:
            raise ValueError('Лист water не содержит исходной таблицы')
        headers = [str(cell.value or '').strip() for cell in rows[1]]
        if headers[1:5] in (['country', 'countinent', 'World', 'year'], ['country', 'continent', 'World', 'year']):
            # The summary can pair an older national observation with newer benchmarks.
            records = read_raw_water(path, COUNTRY_NAMES)
            missing = [code for code in required_country_codes(required_codes, known_codes=COUNTRY_NAMES) if code not in records]
            if missing:
                raise ValueError('В источнике water нет стран: ' + ', '.join(missing))
            assert hashlib.sha256(path.read_bytes()).hexdigest() == before, 'Workbook changed during water read'
            return records, {'source': str(path), 'sourceSha256': before, 'sourceUnchanged': True,
                             'coverageCountries': len(records), 'indicatorCode': INDICATOR_CODE,
                             'units': 'Source values are percentages 0 to 100; chart values divide by 100 once.',
                             'sourceTable': 'annual observations',
                             'rows': [{'code': code, 'year': record['water_year'], 'record': record}
                                      for code, record in records.items()]}
        source_url = next((str(cell.value).strip() for row in rows[:2] for cell in row
                           if isinstance(cell.value, str) and cell.value.startswith('https://data.worldbank.org/indicator/')
                           and INDICATOR_CODE in cell.value), None)
        if source_url is None or 'Indicator Name' not in headers:
            raise ValueError('Не подтверждены источник и индикатор питьевого водоснабжения')
        indicator_column = headers.index('Indicator Name')
        raw_country_column = indicator_column - 1
        year_columns = {int(header): column for column, header in enumerate(headers)
                        if re.fullmatch(r'20\d{2}', header)}
        required_headers = {'Sub-Saharan Africa', 'World', 'year'}
        if not required_headers <= set(headers) or raw_country_column < 0 or not year_columns:
            raise ValueError('Не найдены именованные ориентиры и годы данных water')
        compiled_columns = {'water_country': 1, 'water_sub_africa': headers.index('Sub-Saharan Africa'),
                            'water_world': headers.index('World'), 'water_year': headers.index('year')}
        raw_rows = {}
        for row_number, row in enumerate(rows[2:], 3):
            label = row[raw_country_column].value
            if not isinstance(label, str) or not label.strip():
                continue
            label = label.strip()
            if label in raw_rows:
                raise ValueError(f'Повтор исходной страны water: {label}')
            raw_rows[label] = (row_number, row)
        raw_countries = {}
        for label, source in raw_rows.items():
            code = COUNTRY_ALIASES.get(normalized(label))
            if code:
                if code in raw_countries:
                    raise ValueError(f'Повтор ISO3 в исходных данных water: {code}')
                raw_countries[code] = source
        records, audit_rows = {}, []
        for row_number, row in enumerate(rows[2:], 3):
            code = COUNTRY_ALIASES.get(normalized(row[0].value))
            if code is None:
                continue
            if code in records:
                raise ValueError(f'Повтор страны в сводке water: {code}')
            year_value = row[compiled_columns['water_year']].value
            if not isinstance(year_value, (int, float)) or isinstance(year_value, bool) \
                    or not math.isfinite(year_value) or int(year_value) != year_value or int(year_value) not in year_columns:
                raise ValueError(f'Нет однозначного исходного года water: {code}')
            year = int(year_value)
            column = year_columns[year]
            names = {'water_country': raw_countries.get(code),
                     'water_sub_africa': raw_rows.get('Sub-Saharan Africa'),
                     'water_world': raw_rows.get('World')}
            record, cells = {}, {}
            for field, source in names.items():
                if source is None:
                    raise ValueError(f'Нет исходного ряда water: {code}/{field}')
                source_number, source_row = source
                indicator = str(source_row[indicator_column].value or '').strip()
                cell = source_row[column]
                value = percent(cell.value) if cell.data_type not in ('e', 'f') else None
                compiled_cell = row[compiled_columns[field]]
                compiled_value = percent(compiled_cell.value) if compiled_cell.data_type not in ('e', 'f') else None
                if indicator != INDICATOR_NAME or value is None or compiled_value is None:
                    raise ValueError(f'Недоступен исходный процент water: {code}/{field}')
                if not math.isclose(value, compiled_value, rel_tol=0, abs_tol=1e-10):
                    raise ValueError(f'Сводка water не совпадает с исходным рядом: {code}/{field}')
                record[field] = value
                cells[field] = f'water!{get_column_letter(column + 1)}{source_number}'
            record.update(_metadata(code, year, path, source_url, cells))
            records[code] = record
            audit_rows.append({'code': code, 'compiledRow': row_number, 'year': year,
                               'record': record, 'compiledValuesMatchRaw': True})
        missing = [code for code in required_country_codes(required_codes) if code not in records]
        if missing:
            raise ValueError('В источнике water нет стран: ' + ', '.join(missing))
    finally:
        workbook.close()
    assert hashlib.sha256(path.read_bytes()).hexdigest() == before, 'Workbook changed during water read'
    return records, {'source': str(path), 'sourceSha256': before, 'sourceUnchanged': True,
                     'coverageCountries': len(records), 'indicatorCode': INDICATOR_CODE,
                     'units': 'Source values are percentages 0 to 100; chart values divide by 100 once.',
                     'compiledCountryHeader': headers[1],
                     'compiledCountryHeaderPolicy': 'Country values in B are verified by ISO3 against raw yearly rows, independent of the stale Africa heading.',
                     'lookupFieldsIgnored': ['Sheet1.water_name_ru', 'Sheet1.water_comment', 'Sheet1.water_comment_brief'],
                     'rows': audit_rows}


def read_water_for_full_import(path, required_codes=None):
    """Use the new selected-country summary when the workbook contains one."""
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if 'water' not in workbook.sheetnames:
            return None
        sheet = workbook['water']
        headers, = list(sheet.iter_rows(min_row=2, max_row=2, values_only=True))
        years = {str(cell).strip() for cell in headers if re.fullmatch(r'20\d{2}', str(cell).strip())}
        rows = list(sheet.iter_rows(min_row=3, max_col=5, values_only=True))
        has_new_summary = any(
            COUNTRY_ALIASES.get(normalized(row[0])) not in (None, 'ZAF')
            and str(row[4]).strip().removesuffix('.0') in years for row in rows
        )
    finally:
        workbook.close()
    if not has_new_summary:
        return None
    return read_water(path, required_codes=required_codes)[0]
