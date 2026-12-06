"""Read the named energy-generation rows without changing the workbook."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re

import openpyxl


from education_source import COUNTRY_ALIASES as LEGACY_COUNTRY_ALIASES, normalized
from import_countries import COUNTRY_CODES, ISO3

FUEL_NAMES = (
    'Газ', 'Уголь', 'Нефтепродукты и прочее ископаемое топливо',
    'Ветроэнергетика', 'Биоэнергетика', 'Солнечная энергетика',
    'Гидроэнергетика', 'Атомная энергетика', 'Прочие возобновляемые источники',
)
FUEL_HEADERS = (
    ('Gas', 'Газ'), ('Coal', 'Уголь'),
    ('Other fossil', 'Нефтепродукты и прочее ископаемое топливо'),
    ('Wind', 'Ветроэнергетика'), ('Bioenergy', 'Биоэнергетика'),
    ('Solar', 'Солнечная энергетика'), ('Hydro', 'Гидроэнергетика'),
    ('Nuclear', 'Атомная энергетика'), ('Other renewables', 'Прочие возобновляемые источники'),
)
COUNTRY_ALIASES = {**ISO3, **LEGACY_COUNTRY_ALIASES}
FUEL_ALIASES = {normalized(name): canonical for canonical, names in zip(FUEL_NAMES, FUEL_HEADERS) for name in names}


def numeric(cell):
    value = cell.value
    if cell.data_type in ('e', 'f') or isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return value if math.isfinite(value) and value >= 0 else None


def observation_year(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    label = str(value).strip()
    if not re.fullmatch(r'\d{4}', label):
        return None
    year = int(label)
    return year if 1900 <= year <= 2100 else None


def _entered_shares(path, heading_row, country_column, fuel_columns, empty_rows):
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=False)
    try:
        rows = enumerate(workbook['el'].iter_rows(max_row=heading_row - 1), 1)
        header = next((row for _, row in rows
                       if all(FUEL_ALIASES.get(normalized(row[column].value)) == fuel
                              for fuel, column in fuel_columns.items())), None)
        if header is None:
            return {}
        result = {}
        for row_number, row in rows:
            country = row[country_column].value
            code = COUNTRY_ALIASES.get(normalized(country))
            if code not in empty_rows:
                continue
            cells = {fuel: row[column] for fuel, column in fuel_columns.items()}
            if any(cell.data_type in ('e', 'f') for cell in cells.values()):
                continue
            shares = {fuel: numeric(cell) for fuel, cell in cells.items()}
            total = sum(value for value in shares.values() if value is not None)
            if any(value is not None and value > 1 for value in shares.values()) or not math.isclose(total, 1, abs_tol=.005):
                continue
            if code in result:
                raise ValueError(f'Повторная строка введённых долей генерации для {code}')
            result[code] = (row_number, country, shares, total)
        return result
    finally:
        workbook.close()


def _read_energy_mix(path):
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if 'el' not in workbook.sheetnames:
            raise ValueError('В книге отсутствует лист el')
        sheet = workbook['el']
        heading = None
        for row_number, row in enumerate(sheet.iter_rows(max_row=min(sheet.max_row, 100)), 1):
            country_columns = [index for index, cell in enumerate(row)
                               if normalized(cell.value) in ('rowlabels', 'country', 'countryname', 'страна')]
            fuels = {FUEL_ALIASES[normalized(cell.value)]: index for index, cell in enumerate(row)
                     if normalized(cell.value) in FUEL_ALIASES}
            if len(fuels) != len(FUEL_NAMES):
                continue
            country_column = min(fuels.values()) - 1
            check_column = max(fuels.values()) + 1
            table_year = (observation_year(row[country_column].value)
                          if country_column >= 0 and check_column < len(row)
                          and normalized(row[check_column].value) == 'check' else None)
            if country_column in country_columns or table_year:
                heading = (row_number, country_column, fuels, row, table_year)
                break
        if heading is None:
            raise ValueError('Не найдена исходная таблица генерации с названиями стран и девятью видами топлива')
        heading_row, country_column, fuel_columns, header_cells, table_year = heading
        generation_columns = range(country_column, max(fuel_columns.values()) + 1)
        source_url = None
        source_scan_end = sheet.max_row if table_year else heading_row - 1
        for row in sheet.iter_rows(max_row=source_scan_end, max_col=generation_columns.stop):
            for column in generation_columns:
                value = row[column].value
                if isinstance(value, str):
                    match = re.search(r'https?://(?:www\.)?ember-energy\.org/[^\s]*', value, re.I)
                    if match:
                        source_url = match.group(0)
        year_column = next((index for index, cell in enumerate(header_cells)
                            if normalized(cell.value) in ('year', 'год', 'generationyear')), None)
        records = {code: None for code in COUNTRY_CODES}
        evidence = []
        ignored = []
        seen = set()
        started = False
        for row_number, row in enumerate(sheet.iter_rows(min_row=heading_row + 1), heading_row + 1):
            country = row[country_column].value
            if country is None and started:
                break
            code = COUNTRY_ALIASES.get(normalized(country))
            if not code:
                if country is not None:
                    ignored.append({'row': row_number, 'country': country})
                continue
            started = True
            if code in seen:
                raise ValueError(f'Повторная исходная строка генерации для {code}')
            seen.add(code)
            raw_values = {fuel: numeric(row[column]) for fuel, column in fuel_columns.items()}
            total = sum(value for value in raw_values.values() if value is not None)
            year = table_year or (observation_year(row[year_column].value) if year_column is not None else None)
            record = None
            if total > 0:
                if table_year:
                    if (not all(value is not None and value <= 1 for value in raw_values.values())
                            or not math.isclose(total, 1, rel_tol=0, abs_tol=1e-6)):
                        raise ValueError(f'Доли генерации не складываются в 100%: {code}/{table_year}')
                    record = raw_values.copy()
                else:
                    record = {fuel: None if raw_values[fuel] is None else raw_values[fuel] / total for fuel in FUEL_NAMES}
                record.update({
                    'generation_source': 'Ember' if source_url else None,
                    'generation_source_url': source_url,
                    'generation_year': year,
                })
                records[code] = record
            evidence.append({
                'code': code, 'sheet': 'el', 'row': row_number, 'country': country,
                'rawValues': {fuel: row[fuel_columns[fuel]].value for fuel in FUEL_NAMES},
                'rawNumericTotal': total,
                'missingFuels': [fuel for fuel in FUEL_NAMES if raw_values[fuel] is None],
                'zeroFuels': [fuel for fuel in FUEL_NAMES if raw_values[fuel] == 0],
                'shares': record,
            })
        evidence_by_code = {row['code']: row for row in evidence}
        empty_rows = {row['code'] for row in evidence if all(value is None for value in row['rawValues'].values())}
        if empty_rows and not table_year:
            for code, (row_number, country, shares, total) in _entered_shares(
                    path, heading_row, country_column, fuel_columns, empty_rows).items():
                record = {fuel: None if value is None else value / total for fuel, value in shares.items()}
                record.update({'generation_source': 'Ember' if source_url else None,
                               'generation_source_url': source_url, 'generation_year': None})
                records[code] = record
                evidence_by_code[code].update({
                    'row': row_number, 'country': country, 'rawValues': shares,
                    'rawNumericTotal': total, 'missingFuels': [fuel for fuel, value in shares.items() if value is None],
                    'zeroFuels': [fuel for fuel, value in shares.items() if value == 0], 'shares': record,
                })
        audit = {
            'sheet': 'el', 'headerRow': heading_row,
            'countryColumn': country_column + 1,
            'fuelColumns': {fuel: column + 1 for fuel, column in fuel_columns.items()},
            'generationSource': 'Ember' if source_url else None,
            'generationSourceUrl': source_url,
            'generationYear': table_year,
            'coverage': sum(record is not None for record in records.values()),
            'expectedCountries': len(COUNTRY_CODES),
            'missingCountries': [code for code, record in records.items() if record is None],
            'rows': evidence, 'ignoredRows': ignored,
            'policy': 'Join raw country names; use directly entered shares for explicitly empty named raw rows; exclude helper formulas and totals; normalize known values.',
        }
        return records, audit
    finally:
        workbook.close()


def read_energy_mix(path):
    """Return all configured ISO3 keys; missing raw-country rows have value None."""
    return _read_energy_mix(path)[0]


def audit_energy_mix(path):
    """Return the exact row/column evidence used for the import."""
    return _read_energy_mix(path)[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', default=str(Path(__file__).resolve().parent.parent / 'data.xlsx'))
    parser.add_argument('--out', required=True)
    args = parser.parse_args()
    source, output = Path(args.source).resolve(), Path(args.out).resolve()
    if source == output:
        parser.error('Отчёт не может заменять исходную книгу')
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    records, audit = _read_energy_mix(source)
    after = hashlib.sha256(source.read_bytes()).hexdigest()
    audit.update({'workbook': str(source), 'sha256Before': before, 'sha256After': after,
                  'workbookUnchanged': before == after})
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(audit, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(f'Energy coverage: {sum(record is not None for record in records.values())}/{len(records)}, missing: {audit["missingCountries"]}')
    print(f'Read-only workbook hash unchanged: {before == after}')
    print(output)


if __name__ == '__main__':
    main()
