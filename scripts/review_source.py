"""Read named country review text without modifying the source workbook."""
import argparse
import hashlib
import json
from pathlib import Path

import openpyxl
from openpyxl.utils.cell import get_column_letter

from education_source import COUNTRY_ALIASES as LEGACY_COUNTRY_ALIASES, normalized
from import_countries import COUNTRY_CODES, ISO3


COUNTRY_ALIASES = {**ISO3, **LEGACY_COUNTRY_ALIASES}
REVIEW_FIELDS = ('title', 'description')


def _text(cell):
    if cell.data_type in ('e', 'f') or not isinstance(cell.value, str):
        return None
    value = cell.value.strip().replace(chr(0x2014), '–')
    return value if value and not value.startswith('#') else None


def _read_review(path):
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        sheet_name = next((name for name in ('brief', 'review') if name in workbook.sheetnames), None)
        if sheet_name is None:
            raise ValueError('В книге отсутствует лист brief или review')
        sheet = workbook[sheet_name]
        heading = None
        for row_number, row in enumerate(sheet.iter_rows(max_row=min(sheet.max_row, 30)), 1):
            columns = {str(cell.value).strip(): index for index, cell in enumerate(row) if cell.value is not None}
            if {'country', *REVIEW_FIELDS} <= columns.keys():
                heading = row_number, columns
                break
        if heading is None:
            raise ValueError(f'Не найдены заголовки country, title, description листа {sheet_name}')
        header_row, columns = heading
        records = {code: None for code in COUNTRY_CODES}
        rows, ignored, errors, normalized_dashes = [], [], [], []
        for row_number, row in enumerate(sheet.iter_rows(min_row=header_row + 1), header_row + 1):
            raw_country = row[columns['country']].value
            code = COUNTRY_ALIASES.get(normalized(raw_country))
            if not code:
                if raw_country is not None:
                    ignored.append({'row': row_number, 'country': raw_country})
                continue
            if records[code] is not None:
                raise ValueError(f'Повторная исходная строка {sheet_name} для {code}')
            record = {'review_source_sheet': sheet_name}
            cells = {}
            for field in REVIEW_FIELDS:
                cell = row[columns[field]]
                record[field] = _text(cell)
                cells[field] = f'{get_column_letter(columns[field] + 1)}{row_number}'
                if cell.data_type == 'e':
                    errors.append({'code': code, 'field': field, 'cell': cell.coordinate, 'error': cell.value})
                if isinstance(cell.value, str) and chr(0x2014) in cell.value:
                    normalized_dashes.append({'code': code, 'field': field, 'cell': cell.coordinate})
            records[code] = record
            rows.append({'code': code, 'country': raw_country, 'row': row_number, 'cells': cells, 'record': record})
        mismatches, false_zeros, duplicate_headers = [], [], {}
        if 'Sheet1' in workbook.sheetnames:
            selected = list(workbook['Sheet1'].iter_rows(max_row=len(COUNTRY_CODES) + 1))
            header_indices = {}
            for index, cell in enumerate(selected[0]):
                if cell.value is not None:
                    header_indices.setdefault(str(cell.value).strip(), []).append(index)
            headers = {key: indices[0] for key, indices in header_indices.items()}
            duplicate_headers = {key: [get_column_letter(index + 1) for index in indices]
                                 for key, indices in header_indices.items() if key in REVIEW_FIELDS and len(indices) > 1}
            identity_columns = [headers[key] for key in ('name_WB', 'name_IMF', 'name_ru', 'ISO3', 'code') if key in headers]
            for row in selected[1:]:
                code = next((COUNTRY_ALIASES.get(normalized(row[column].value)) for column in identity_columns
                             if COUNTRY_ALIASES.get(normalized(row[column].value))), None)
                if not code or records.get(code) is None:
                    continue
                for field in REVIEW_FIELDS:
                    column = headers.get(field)
                    if column is None:
                        continue
                    actual, expected = _text(row[column]), records[code][field]
                    if expected is None and row[column].value == 0:
                        false_zeros.append({'code': code, 'field': field, 'sheet1Cell': row[column].coordinate,
                                            'sheet1Value': 0, 'sourceValue': None})
                    elif actual != expected:
                        mismatches.append({'code': code, 'field': field, 'sheet1Cell': row[column].coordinate,
                                           'sheet1Value': actual, 'sourceValue': expected})
        report = {
            'sheet': sheet_name, 'sourceSheet': sheet_name, 'headerRow': header_row,
            'countryColumn': get_column_letter(columns['country'] + 1),
            'fieldColumns': {field: get_column_letter(columns[field] + 1) for field in REVIEW_FIELDS},
            'coverageCountries': len(rows), 'expectedCountries': len(COUNTRY_CODES),
            'coverageByField': {field: sum(record is not None and record.get(field) is not None for record in records.values())
                                for field in REVIEW_FIELDS},
            'missingCountries': [code for code, record in records.items() if record is None],
            'sourceAttribution': 'Source citations are retained inside supplied descriptions; no separate URL or year provided.',
            'errors': errors, 'falseLookupZeros': false_zeros, 'cachedValueMismatches': mismatches,
            'normalizedDashes': normalized_dashes, 'duplicateReviewHeaders': duplicate_headers,
            'rows': rows, 'ignoredRows': ignored,
        }
        return records, report
    finally:
        workbook.close()


def read_review(path):
    """Return original review text by configured ISO3 code; blanks remain None."""
    return _read_review(path)[0]


def audit_review(path):
    return _read_review(path)[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', default=str(Path(__file__).resolve().parent.parent / 'data.xlsx'))
    parser.add_argument('--out', required=True)
    args = parser.parse_args()
    source, output = Path(args.source).resolve(), Path(args.out).resolve()
    if source == output:
        parser.error('Отчёт не может заменять исходную книгу')
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    report = audit_review(source)
    after = hashlib.sha256(source.read_bytes()).hexdigest()
    report.update({'workbook': str(source), 'sha256Before': before, 'sha256After': after, 'workbookUnchanged': before == after})
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps({'coverageCountries': report['coverageCountries'], 'coverageByField': report['coverageByField'],
                      'errors': len(report['errors']), 'workbookUnchanged': before == after}))


if __name__ == '__main__':
    main()
