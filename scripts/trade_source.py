"""Read raw import/export tables from an XLSX or read-only open-workbook JSON dump."""
import argparse
import hashlib
import json
import math
from pathlib import Path

import openpyxl
from openpyxl.utils.cell import get_column_letter

from education_source import COUNTRY_ALIASES as LEGACY_COUNTRY_ALIASES, normalized
from import_countries import COUNTRY_CODES, ISO3


COUNTRY_ALIASES = {**ISO3, **LEGACY_COUNTRY_ALIASES}


FLOW_FIELDS = tuple([f'p{i}' for i in range(1, 6)] + [f'c{i}' for i in range(1, 11)]
                    + [f'c{i}_{suffix}' for i in range(1, 11)
                       for suffix in ('p1', 'p2', 'p3', 'p4', 'p5', 'other', 'total')])
NUMBER_FIELDS = frozenset(field for field in FLOW_FIELDS if '_' in field)
FLOW_SHEETS = {'import': ('import', 'imp'), 'export': ('export', 'exp')}
TRADE_SHEET_NAMES = frozenset(name for aliases in FLOW_SHEETS.values() for name in aliases)
YEAR_HEADERS = ('date', 'year', 'год', 'reporting_year', 'trade_year')
SOURCE_HEADERS = ('source', 'source_url', 'source_link', 'источник', 'url')


def _text(value):
    if not isinstance(value, str):
        return None
    text = value.strip().replace(chr(0x2014), '–')
    return text if text and not text.startswith('#') else None


def _number(value, percent=False):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
        return None
    return value if not percent or value <= 100 else None


def _year(value):
    if isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return int(number) if math.isfinite(number) and number == int(number) and 1900 <= number <= 2100 else None


def _methodology_source(path):
    if not path or not Path(path).is_file():
        return None
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        for name in workbook.sheetnames:
            if normalized(name) not in ('методика', 'methodology'):
                continue
            for row in workbook[name].iter_rows(max_row=100, values_only=True):
                if any(isinstance(value, str) and 'un comtrade' in value.casefold() for value in row):
                    return {'label': 'UN Comtrade', 'book': str(path), 'sheet': name}
    finally:
        workbook.close()
    return None


def _companion_rows(book):
    result = {}
    tables = {sheet['name']: sheet.get('rows', []) for sheet in book.get('sheets', [])
              if sheet.get('name') in TRADE_SHEET_NAMES}
    for side, aliases in FLOW_SHEETS.items():
        name = next((name for name in aliases if name in tables), None)
        if name is None:
            continue
        rows = tables[name]
        for index, row in enumerate(rows[:30]):
            columns = {str(value).strip(): column for column, value in enumerate(row) if value is not None}
            if not {'country', *FLOW_FIELDS} <= columns.keys():
                continue
            year_column = next((columns[key] for key in YEAR_HEADERS if key in columns), None)
            if year_column is None:
                break
            named = {}
            for row_number, data in enumerate(rows[index + 1:], index + 2):
                code = COUNTRY_ALIASES.get(normalized(data[columns['country']])) if len(data) > columns['country'] else None
                if not code or len(data) <= max(columns.values()):
                    continue
                named[code] = {'data': data, 'columns': columns, 'yearColumn': year_column, 'row': row_number}
            result[side] = named
            break
    return result


def _load_tables(path):
    path = Path(path)
    if path.suffix.lower() == '.json':
        data = json.loads(path.read_text(encoding='utf-8-sig'))
        books = data.get('books', []) if isinstance(data, dict) else data
        primary = [book for book in books
                   if str(book.get('path', '')).replace('\\', '/').casefold().endswith('/atlantic/data.xlsx')]
        if len(primary) != 1:
            raise ValueError('В JSON не найдена единственная исходная книга atlantic/data.xlsx')
        book = primary[0]
        tables = {sheet['name']: sheet.get('rows', []) for sheet in book.get('sheets', [])
                  if sheet.get('name') in TRADE_SHEET_NAMES}
        companions = []
        for candidate in books:
            if candidate is book or not str(candidate.get('name', '')).startswith('comtrade_'):
                continue
            companions.append({'book': candidate.get('path'), 'tables': _companion_rows(candidate),
                               'methodology': _methodology_source(candidate.get('path'))})
        return tables, {'book': book.get('path'), 'format': 'open-workbook-json',
                        'savedBefore': book.get('savedBefore'), 'savedAfter': book.get('savedAfter')}, companions
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        tables = {name: list(workbook[name].iter_rows(values_only=True))
                  for name in workbook.sheetnames if name in TRADE_SHEET_NAMES}
        return tables, {'book': str(path.resolve()), 'format': 'xlsx-read-only'}, []
    finally:
        workbook.close()


def _read_trade(path):
    tables, provenance, companions = _load_tables(path)
    records = {code: None for code in COUNTRY_CODES}
    by_code = {}
    headings, coverage, invalid_cells, sums, ignored, confirmations = {}, {}, [], [], [], []
    sheet_names = {side: next((name for name in aliases if name in tables), None)
                   for side, aliases in FLOW_SHEETS.items()}
    for side, sheet_name in sheet_names.items():
        if sheet_name is None:
            raise ValueError(f'В исходной книге отсутствует лист {"/".join(FLOW_SHEETS[side])}')
    for side, sheet_name in sheet_names.items():
        table = tables[sheet_name]
        heading = None
        for row_number, row in enumerate(table[:30], 1):
            columns = {str(value).strip(): index for index, value in enumerate(row) if value is not None}
            if {'country', *FLOW_FIELDS} <= columns.keys():
                heading = row_number, columns
                break
        if heading is None:
            raise ValueError(f'Не найдены исходные торговые заголовки листа {sheet_name}')
        header_row, columns = heading
        year_column = next((columns[key] for key in YEAR_HEADERS if key in columns), None)
        if year_column is None and sheet_name == 'imp':
            # В таблице imp год записан сразу после c10_total без подписи столбца.
            candidate = columns['c10_total'] + 1
            header = table[header_row - 1]
            if candidate >= len(header) or header[candidate] is None:
                years = [row[candidate] for row in table[header_row:] if len(row) > max(candidate, columns['country'])
                         and row[candidate] is not None and COUNTRY_ALIASES.get(normalized(row[columns['country']]))]
                if years and all(_year(value) is not None for value in years):
                    year_column = candidate
        source_columns = [columns[key] for key in SOURCE_HEADERS if key in columns]
        headings[side] = {'sheet': sheet_name, 'headerRow': header_row, 'countryColumn': get_column_letter(columns['country'] + 1),
                          'yearColumn': get_column_letter(year_column + 1) if year_column is not None else None}
        seen = set()
        for row_number, row in enumerate(table[header_row:], header_row + 1):
            row = list(row) + [None] * max(0, max(columns.values()) + 1 - len(row))
            raw_country = row[columns['country']]
            code = COUNTRY_ALIASES.get(normalized(raw_country))
            if not code:
                if raw_country is not None:
                    ignored.append({'sheet': sheet_name, 'row': row_number, 'country': raw_country})
                continue
            if code in seen:
                raise ValueError(f'Повторная исходная строка {side} для {code}')
            seen.add(code)
            if records[code] is None:
                records[code] = {'trade_source_sheet': ', '.join(sheet_names.values()),
                                 'trade_source_book': provenance['book']}
                by_code[code] = {'code': code, 'record': records[code], 'cells': {}}
            record, entry = records[code], by_code[code]
            for field in FLOW_FIELDS:
                raw = row[columns[field]]
                value = _number(raw, percent=not field.endswith('_total')) if field in NUMBER_FIELDS else _text(raw)
                key = f'{side}_{field}'
                record[key] = value
                entry['cells'][key] = f'{sheet_name}!{get_column_letter(columns[field] + 1)}{row_number}'
                if raw is not None and value is None:
                    invalid_cells.append({'code': code, 'field': key, 'cell': entry['cells'][key], 'rawValue': raw})
            record[f'{side}_date'] = _year(row[year_column]) if year_column is not None else None
            entry['cells'][f'{side}_date'] = f'{sheet_name}!{get_column_letter(year_column + 1)}{row_number}' if year_column is not None else None
            record[f'{side}_source'] = '; '.join(dict.fromkeys(value for column in source_columns if (value := _text(row[column])))) or None
            for companion in companions:
                candidate = companion['tables'].get(side, {}).get(code)
                if not candidate:
                    continue
                candidate_row, candidate_columns = candidate['data'], candidate['columns']
                partners_match = all(_text(row[columns[f'p{i}']]) is not None
                                     and _text(row[columns[f'p{i}']]) == _text(candidate_row[candidate_columns[f'p{i}']])
                                     for i in range(1, 6))
                numbers_match = all(_number(row[columns[field]]) is not None
                                    and row[columns[field]] == candidate_row[candidate_columns[field]] for field in NUMBER_FIELDS)
                candidate_year = _year(candidate_row[candidate['yearColumn']])
                if not partners_match or not numbers_match or candidate_year is None:
                    continue
                if record[f'{side}_date'] is not None and record[f'{side}_date'] != candidate_year:
                    continue
                fallback = record[f'{side}_date'] is None
                if fallback:
                    record[f'{side}_date'] = candidate_year
                    entry['cells'][f'{side}_date'] = f"{companion['book']}::{side}!{get_column_letter(candidate['yearColumn'] + 1)}{candidate['row']}"
                if not record[f'{side}_source'] and companion['methodology']:
                    record[f'{side}_source'] = companion['methodology']['label']
                confirmations.append({'code': code, 'side': side, 'book': companion['book'],
                                      'matchedPartnerNames': 5, 'matchedNumericFields': len(NUMBER_FIELDS),
                                      'year': candidate_year, 'yearFallback': fallback, 'methodology': companion['methodology']})
                break
            for number in range(1, 11):
                values = [record[f'{side}_c{number}_{suffix}'] for suffix in ('p1', 'p2', 'p3', 'p4', 'p5', 'other')]
                total = sum(values) if all(value is not None for value in values) else None
                if total is not None and abs(total - 100) > 1e-6:
                    sums.append({'code': code, 'side': side, 'group': number, 'sumPercent': total})
        coverage[side] = len(seen)
    rows = []
    for code in COUNTRY_CODES:
        record = records[code]
        if record is None:
            continue
        for side in ('import', 'export'):
            for field in FLOW_FIELDS:
                record.setdefault(f'{side}_{field}', None)
            record.setdefault(f'{side}_date', None)
            record.setdefault(f'{side}_source', None)
        record['date'] = record['import_date'] if record['import_date'] == record['export_date'] else None
        rows.append(by_code[code])
    report = {
        'source': provenance, 'sheets': headings, 'expectedCountries': len(COUNTRY_CODES),
        'coverageCountries': len(rows), 'coverageByFlow': coverage,
        'missingCountries': [code for code, record in records.items() if record is None],
        'coverageByField': {f'{side}_{field}': sum(record is not None and record.get(f'{side}_{field}') is not None
                                                 for record in records.values())
                            for side in ('import', 'export') for field in FLOW_FIELDS},
        'units': {'partnerShares': 'Raw percent 0–100, no normalization', 'commodityTotals': 'Million USD as stored'},
        'sourceYears': {side: sorted({record[f'{side}_date'] for record in records.values()
                                     if record is not None and record.get(f'{side}_date') is not None})
                        for side in ('import', 'export')},
        'invalidCells': invalid_cells, 'shareSumDifferences': sums, 'companionConfirmations': confirmations,
        'russiaIncluded': False, 'partnerSummaryIncluded': False,
        'rows': rows, 'ignoredRows': ignored,
    }
    return records, report


def read_trade(path):
    """Return raw named import/export data for the selected ISO3 codes."""
    return _read_trade(path)[0]


def audit_trade(path):
    return _read_trade(path)[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True)
    parser.add_argument('--out', required=True)
    args = parser.parse_args()
    source, output = Path(args.source).resolve(), Path(args.out).resolve()
    if source == output:
        parser.error('Отчёт не может заменять исходные данные')
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    report = audit_trade(source)
    after = hashlib.sha256(source.read_bytes()).hexdigest()
    report.update({'sha256Before': before, 'sha256After': after, 'sourceUnchanged': before == after})
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps({'coverageCountries': report['coverageCountries'], 'coverageByFlow': report['coverageByFlow'],
                      'sourceYears': report['sourceYears'], 'invalidCells': len(report['invalidCells']),
                      'sourceUnchanged': before == after}))


if __name__ == '__main__':
    main()
