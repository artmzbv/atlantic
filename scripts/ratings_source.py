"""Read sovereign rating source rows without changing the workbook."""
import argparse
import datetime
import hashlib
import json
from pathlib import Path

import openpyxl
from openpyxl.utils.cell import get_column_letter

from education_source import COUNTRY_ALIASES, normalized
from import_countries import COUNTRY_CODES, ISO3, normalize as normalize_country
from workbook_source import clean_cell_value


HEADERS = {
    'Страна': 'country', 'Country': 'country', 'Rating': 'sov_r', 'Source': 'sov_sour',
    'S&P': 'sov_r_sp', 'Moody’s': 'sov_r_moodys', "Moody's": 'sov_r_moodys', 'Fitch': 'sov_r_fitch',
    'Число агентств': 'sov_r_agency_count', 'Статус': 'sov_r_status',
    'Источник S&P': 'sov_r_sp_source', 'Источник Moody’s': 'sov_r_moodys_source',
    "Источник Moody's": 'sov_r_moodys_source', 'Источник Fitch': 'sov_r_fitch_source',
    'Дата проверки': 'sov_r_checked_at',
    'S&P Outlook': 'sov_r_sp_outlook', 'Moody’s Outlook': 'sov_r_moodys_outlook',
    "Moody's Outlook": 'sov_r_moodys_outlook', 'Fitch Outlook': 'sov_r_fitch_outlook',
    'Прогноз S&P': 'sov_r_sp_outlook', 'Прогноз Moody’s': 'sov_r_moodys_outlook',
    'Прогноз Fitch': 'sov_r_fitch_outlook',
}
HEADER_KEYS = {normalized(header): field for header, field in HEADERS.items()}
NO_RATING = frozenset({'nr', 'нет', 'notrated', 'notavailable', 'na', 'нд'})


def _value(cell):
    value = clean_cell_value(cell.value, cell.data_type)
    if isinstance(value, (datetime.datetime, datetime.date)):
        return value.date().isoformat() if isinstance(value, datetime.datetime) and value.time() == datetime.time() else value.isoformat()
    return value


def _read_ratings(path):
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if 'sov_r' not in workbook.sheetnames:
            raise ValueError('В книге отсутствует лист sov_r')
        sheet = workbook['sov_r']
        heading = None
        for row_number, row in enumerate(sheet.iter_rows(max_row=min(sheet.max_row, 30)), 1):
            columns = {HEADER_KEYS[normalized(cell.value)]: index for index, cell in enumerate(row)
                       if normalized(cell.value) in HEADER_KEYS}
            if {'country', 'sov_r', 'sov_sour'} <= columns.keys():
                heading = row_number, columns
                break
        if heading is None:
            raise ValueError('Не найдены поля Страна, Rating и Source на листе sov_r')
        header_row, columns = heading
        records = {code: None for code in COUNTRY_CODES}
        rows = []
        for row_number, row in enumerate(sheet.iter_rows(min_row=header_row + 1), header_row + 1):
            raw_country = _value(row[columns['country']])
            code = ISO3.get(normalize_country(raw_country)) or COUNTRY_ALIASES.get(normalized(raw_country))
            if not code:
                continue
            if records[code] is not None:
                raise ValueError(f'Повторная исходная строка суверенных рейтингов для {code}')
            record = {field: _value(row[column]) for field, column in columns.items() if field != 'country'}
            selected = record.get('sov_r')
            # NR остаётся исходным рейтингом, но не становится названием агентства.
            record['sov_r_display_source'] = record.get('sov_sour')
            if selected is None or normalized(selected) in NO_RATING:
                record['sov_sour'] = None
            record.update({'sov_r_source_sheet': 'sov_r', 'sov_r_source_book': Path(path).name,
                           'sov_r_source_country': raw_country})
            records[code] = record
            rows.append({'code': code, 'country': raw_country, 'row': row_number, 'record': record,
                         'cells': {field: f'sov_r!{get_column_letter(column + 1)}{row_number}'
                                   for field, column in columns.items()}})
        report = {'source': str(Path(path).resolve()), 'sheet': 'sov_r', 'headerRow': header_row,
                  'coverageCountries': [code for code in COUNTRY_CODES if records[code] is not None],
                  'missingCountries': [code for code in COUNTRY_CODES if records[code] is None],
                  'ratedCountries': [code for code, record in records.items() if record is not None
                                     and record.get('sov_r') is not None
                                     and normalized(record['sov_r']) not in NO_RATING],
                  'rows': rows}
        return records, report
    finally:
        workbook.close()


def read_ratings(path):
    return _read_ratings(path)[0]


def audit_ratings(path):
    return _read_ratings(path)[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True)
    parser.add_argument('--out', required=True)
    args = parser.parse_args()
    source, output = Path(args.source).resolve(), Path(args.out).resolve()
    if source == output:
        parser.error('Отчёт не может заменять исходную книгу')
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    report = audit_ratings(source)
    after = hashlib.sha256(source.read_bytes()).hexdigest()
    report.update({'sha256Before': before, 'sha256After': after, 'sourceUnchanged': before == after})
    if before != after:
        raise RuntimeError('Исходная книга изменилась во время чтения')
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps({'coverageCountries': report['coverageCountries'], 'ratedCountries': report['ratedCountries'],
                      'missingCountries': report['missingCountries'], 'sourceUnchanged': before == after}))


if __name__ == '__main__':
    main()
