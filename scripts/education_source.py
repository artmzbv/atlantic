"""Read named education source rows without modifying Excel."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import unicodedata

import openpyxl
from openpyxl.utils.cell import get_column_letter

from import_countries import country_code, identity_columns, row_identity
from workbook_source import column_positions


COUNTRY_CODES = ('BRN', 'VNM', 'IDN', 'CHN', 'MYS', 'SGP', 'THA', 'PHL', 'USA', 'KOR', 'JPN', 'MEX', 'BRA', 'IND', 'SAU', 'TUR', 'ZAF')
COUNTRY_NAMES = {
    'BRN': ('Brunei Darussalam', 'Brunei', 'Бруней'),
    'VNM': ('Viet Nam', 'Vietnam', 'Вьетнам'),
    'IDN': ('Indonesia', 'Индонезия'),
    'CHN': ('China', "China, People's Republic of", 'Китай'),
    'MYS': ('Malaysia', 'Малайзия'), 'SGP': ('Singapore', 'Сингапур'),
    'THA': ('Thailand', 'Таиланд'),
    'PHL': ('Philippines', 'The Philippines', 'Филиппины'),
    'USA': ('United States', 'United States of America', 'США'),
    'KOR': ('Korea, Rep.', 'Korea, Republic of', 'South Korea', 'Republic of Korea', 'Республика Корея'),
    'JPN': ('Japan', 'Япония'), 'MEX': ('Mexico', 'Мексика'),
    'BRA': ('Brazil', 'Бразилия'),
    'IND': ('India', 'Индия'),
    'SAU': ('Saudi Arabia', 'Kingdom of Saudi Arabia', 'Саудовская Аравия'),
    'TUR': ('Türkiye, Republic of', 'Türkiye', 'Turkiye', 'Turkey', 'Republic of Türkiye', 'Турция'),
    'ZAF': ('South Africa', 'Republic of South Africa', 'ЮАР', 'Южно-Африканская Республика'),
}
METRIC_HEADERS = {
    'school_enrollment_primary': ('School enrollment, primary (% gross)', 'school_enrollment_primary'),
    'school_enrollment_secondary': ('School enrollment, secondary (% gross)', 'school_enrollment_secondary'),
    'school_enrollment_tertiary': ('School enrollment, tertiary (% gross)', 'school_enrollment_tertiary'),
    'gov_exp_on_edu_%_gdp': ('Government expenditure on education, total (% of GDP)', 'gov_exp_on_edu_%_gdp'),
}


def normalized(value):
    text = unicodedata.normalize('NFKD', str(value or '')).casefold()
    return ''.join(char for char in text if char.isalnum())


COUNTRY_ALIASES = {normalized(name): code for code, names in COUNTRY_NAMES.items() for name in (code, *names)}
METRIC_ALIASES = {normalized(name): metric for metric, names in METRIC_HEADERS.items() for name in names}


def number(cell):
    value = cell.value
    if cell.data_type in ('e', 'f') or isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    # Gross enrollment is a percentage and may exceed 100 or 150.
    return value if math.isfinite(value) and value >= 0 else None


def year(cell):
    if cell.data_type in ('e', 'f') or isinstance(cell.value, bool):
        return None
    try:
        value = float(cell.value)
    except (TypeError, ValueError):
        return None
    return int(value) if math.isfinite(value) and value == int(value) and 1900 <= value <= 2100 else None


def source_text(cell):
    if cell.data_type in ('e', 'f') or not isinstance(cell.value, str):
        return None
    value = cell.value.strip()
    return value if value and not value.startswith('#') else None


# Published template_3 references for the legacy Sheet1 headings.
# The legacy values are accepted as world references only when they match these benchmarks.
TEMPLATE_BENCHMARKS = {
    'primary': (102, 0, 2024),
    'secondary': (77, 0, 2024),
    'tertiary': (44, 0, 2024),
    'gov': (3.6, 1, 2023),
}


def _read_sheet1_education(sheet):
    rows = sheet.iter_rows()
    headers = [str(cell.value).strip() if cell.value is not None else '' for cell in next(rows)]
    columns = column_positions(headers)
    fields = [key for metric in METRIC_HEADERS for key in (metric, metric + '_year')]
    if 'edu' not in columns and not all(key in columns for key in fields):
        return None

    benchmark_fields = [key for group in TEMPLATE_BENCHMARKS
                        for stem in ('_world', '_sub_saharan_africa')
                        for key in (group + stem, group + stem + '_year')]
    for key in fields + [key for key in ['edu_source', *benchmark_fields] if key in columns]:
        if len(columns.get(key, ())) != 1:
            raise ValueError(f'В Sheet1 ожидается один столбец образования {key}')
    identity = identity_columns(headers)
    indices = {key: positions[0] for key, positions in columns.items()}
    records, trace, false_zeros = {}, [], []
    for row_number, row in enumerate(rows, 2):
        names = row_identity([cell.value for cell in row], identity)
        if not any(names.values()):
            continue
        code = country_code(names, row_number)
        if code in records:
            raise ValueError(f'Повторная строка образования в Sheet1: {code}')
        record = {'education_source_sheet': 'Sheet1'}
        cells = {}
        for metric in METRIC_HEADERS:
            value_cell = row[indices[metric]]
            year_field = metric + '_year'
            value, period = number(value_cell), year(row[indices[year_field]])
            if value == 0 and period is None:
                false_zeros.append({'code': code, 'field': metric, 'sheet1Cell': value_cell.coordinate})
                value = None
            record[metric] = value
            record[year_field] = period if value is not None else None
            cells[metric] = f'{get_column_letter(indices[metric]+1)}{row_number}'
            cells[year_field] = f'{get_column_letter(indices[year_field]+1)}{row_number}'
        provider = source_text(row[indices['edu_source']]) if 'edu_source' in indices else None
        legacy_matches = 0
        for group, (reference, decimals, reference_year) in TEMPLATE_BENCHMARKS.items():
            key = group + '_world'
            legacy = group + '_sub_saharan_africa'
            column = key if key in indices else legacy
            value = number(row[indices[column]]) if column in indices else None
            year_key = column + '_year'
            period = year(row[indices[year_key]]) if year_key in indices else None
            if column == legacy:
                if value is not None and round(value, decimals) == reference:
                    period = period or reference_year
                    legacy_matches += 1
                else:
                    value, period = None, None
            record[key], record[key + '_year'] = value, period if value is not None else None
            cells[key] = f'{get_column_letter(indices[column]+1)}{row_number}' if column in indices else None
        record['education_benchmark_scope'] = 'world' if any(
            record[group + '_world'] is not None for group in TEMPLATE_BENCHMARKS) else None
        record['edu_source'] = provider or ('ЮНЕСКО' if legacy_matches == len(TEMPLATE_BENCHMARKS) else None)
        records[code] = record
        trace.append({'code': code, 'row': row_number, 'cells': cells, 'record': record})
    return records, {
        'sheet': 'Sheet1', 'headerRow': 1, 'rows': trace,
        'coverageCountries': len(records),
        'coverageByField': {key: sum(record[key] is not None for record in records.values()) for key in fields},
        'falseLookupZeros': false_zeros,
    }


def _read_education(path):
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if 'Sheet1' in workbook.sheetnames:
            current = _read_sheet1_education(workbook['Sheet1'])
            if current is not None:
                return current
        if 'edu' not in workbook.sheetnames:
            raise ValueError('В книге отсутствует лист edu')
        sheet = workbook['edu']
        heading = None
        for row_number, row in enumerate(sheet.iter_rows(max_row=min(sheet.max_row, 30)), 1):
            columns = {METRIC_ALIASES[normalized(cell.value)]: index
                       for index, cell in enumerate(row) if normalized(cell.value) in METRIC_ALIASES}
            if len(columns) == len(METRIC_HEADERS) and min(columns.values()) > 0:
                heading = (row_number, row, columns)
                break
        if heading is None:
            raise ValueError('Не найдены четыре исходных показателя образования')
        header_row, header_cells, columns = heading
        country_column = min(columns.values()) - 1
        year_columns = {metric: column + 1 for metric, column in columns.items()
                        if column + 1 < len(header_cells) and normalized(header_cells[column + 1].value) in ('year', 'год')}
        benchmarks = {}
        for column, cell in enumerate(header_cells):
            match = re.fullmatch(r'(primary|secondary|tertiary|gov)_world_(\d{4})', str(cell.value or '').strip(), re.I)
            if match and 1900 <= int(match.group(2)) <= 2100:
                benchmarks[f'{match.group(1).lower()}_world'] = (column, int(match.group(2)))
        source_column = next((index for index, cell in enumerate(header_cells)
                              if normalized(cell.value) in ('source', 'источник', 'edusource')), None)
        records = {code: None for code in COUNTRY_CODES}
        rows = []
        ignored = []
        source_urls = {}
        seen = set()
        for row_number, row in enumerate(sheet.iter_rows(min_row=header_row + 1), header_row + 1):
            raw_country = row[country_column].value
            if normalized(raw_country) == 'source':
                for cell in row:
                    value = source_text(cell)
                    if not value or not value.startswith(('https://', 'http://')):
                        continue
                    for indicator, metric in (('SE.PRM.ENRR', 'school_enrollment_primary'),
                                              ('SE.SEC.ENRR', 'school_enrollment_secondary'),
                                              ('SE.TER.ENRR', 'school_enrollment_tertiary')):
                        if indicator in value:
                            source_urls[metric] = value
                    if 'uis.unesco.org' in value:
                        source_urls['gov_exp_on_edu_%_gdp'] = value
                continue
            code = COUNTRY_ALIASES.get(normalized(raw_country))
            if not code:
                if raw_country is not None:
                    ignored.append({'row': row_number, 'country': raw_country})
                continue
            if code in seen:
                raise ValueError(f'Повторная исходная строка образования для {code}')
            seen.add(code)
            record = {}
            cells = {}
            for metric, column in columns.items():
                record[metric] = number(row[column])
                record[f'{metric}_year'] = year(row[year_columns[metric]]) if metric in year_columns else None
                cells[metric] = f'{get_column_letter(column + 1)}{row_number}'
                cells[f'{metric}_year'] = f'{get_column_letter(year_columns[metric] + 1)}{row_number}' if metric in year_columns else None
            record['edu_source'] = source_text(row[source_column]) if source_column is not None else None
            record['education_benchmark_scope'] = 'world' if benchmarks else None
            for benchmark in ('primary_world', 'secondary_world', 'tertiary_world', 'gov_world'):
                column_and_year = benchmarks.get(benchmark)
                record[benchmark] = number(row[column_and_year[0]]) if column_and_year else None
                record[f'{benchmark}_year'] = column_and_year[1] if column_and_year else None
                cells[benchmark] = f'{get_column_letter(column_and_year[0] + 1)}{row_number}' if column_and_year else None
            records[code] = record
            rows.append({'code': code, 'country': raw_country, 'row': row_number, 'cells': cells, 'record': record})
        false_zeros = []
        if 'Sheet1' in workbook.sheetnames:
            selected = list(workbook['Sheet1'].iter_rows(max_row=13))
            headers = {str(cell.value): index for index, cell in enumerate(selected[0]) if cell.value is not None}
            identity_columns = [headers[key] for key in ('name_WB', 'name_IMF', 'name_ru', 'ISO3') if key in headers]
            for row in selected[1:]:
                code = next((COUNTRY_ALIASES.get(normalized(row[column].value)) for column in identity_columns
                             if COUNTRY_ALIASES.get(normalized(row[column].value))), None)
                if not code or records.get(code) is None:
                    continue
                for field in [key for metric in METRIC_HEADERS for key in (metric, f'{metric}_year')]:
                    column = headers.get(field)
                    if column is not None and records[code].get(field) is None and row[column].value == 0:
                        false_zeros.append({'code': code, 'field': field, 'sheet1Cell': row[column].coordinate,
                                            'sheet1Value': 0, 'sourceValue': None})
        report = {
            'sheet': 'edu', 'headerRow': header_row, 'countryColumn': country_column + 1,
            'metricColumns': {metric: column + 1 for metric, column in columns.items()},
            'units': 'Percent values as stored; no fraction conversion or gross-enrollment ceiling.',
            'benchmarkScope': 'world' if benchmarks else None,
            'benchmarkYearsFromHeaders': {key: value[1] for key, value in benchmarks.items()},
            'sourceUrls': source_urls,
            'coverageByField': {metric: sum(record is not None and record.get(metric) is not None for record in records.values())
                                for metric in METRIC_HEADERS},
            'coverageCountries': len(seen), 'expectedCountries': len(COUNTRY_CODES),
            'missingCountries': [code for code, record in records.items() if record is None],
            'falseLookupZeros': false_zeros, 'rows': rows, 'ignoredRows': ignored,
        }
        return records, report
    finally:
        workbook.close()


def read_education(path):
    """Return education values by ISO3 code; blanks remain None."""
    return _read_education(path)[0]


def audit_education(path):
    return _read_education(path)[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', default=str(Path(__file__).resolve().parent.parent / 'data.xlsx'))
    parser.add_argument('--out', required=True)
    args = parser.parse_args()
    source, output = Path(args.source).resolve(), Path(args.out).resolve()
    if source == output:
        parser.error('Отчёт не может заменять исходную книгу')
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    records, report = _read_education(source)
    after = hashlib.sha256(source.read_bytes()).hexdigest()
    report.update({'workbook': str(source), 'sha256Before': before, 'sha256After': after,
                   'workbookUnchanged': before == after})
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(f'Education coverage: {sum(record is not None for record in records.values())}/{report.get("expectedCountries", len(records))}; {report["coverageByField"]}')
    print(f'Read-only workbook hash unchanged: {before == after}; false lookup zeros: {len(report["falseLookupZeros"])}')
    print(output)


if __name__ == '__main__':
    main()
