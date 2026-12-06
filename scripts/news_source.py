"""Read the named news fields from the cached dashboard worksheet."""
import argparse
import datetime
import hashlib
import json
from pathlib import Path
import re
from urllib.parse import urlparse

import openpyxl
from openpyxl.utils.cell import get_column_letter
from openpyxl.utils.datetime import from_excel
from education_source import COUNTRY_ALIASES, COUNTRY_CODES, normalized
from import_countries import COUNTRY_CODES as SHEET1_COUNTRIES, country_code, identity_columns, row_identity
from workbook_source import SHEET_NAME, column_positions


FIELDS = tuple(f'{kind}_{scope}_{index}' for scope in ('internal', 'international')
               for kind in ('news', 'date', 'source') for index in range(1, 6))


def clean_text(cell):
    value = cell.value
    if cell.data_type in ('e', 'f') or not isinstance(value, str):
        return None
    value = value.strip().replace('\u2014', '\u2013')
    return value if value and not value.startswith('#') else None


def clean_date(cell, epoch):
    if cell.data_type in ('e', 'f'):
        return None
    value = cell.value
    if isinstance(value, (datetime.datetime, datetime.date)):
        return value.isoformat()
    # Sheet1 can hold a cached date serial under the General number format.
    if isinstance(value, (int, float)) and not isinstance(value, bool) and 1 <= value < 2958466:
        return from_excel(value, epoch=epoch).isoformat()
    return clean_text(cell)


def clean_url(cell):
    value = clean_text(cell)
    parsed = urlparse(value or '')
    return value if parsed.scheme.lower() in ('http', 'https') and parsed.netloc else None


def _read(path):
    book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        sheet_name = SHEET_NAME if SHEET_NAME in book.sheetnames else 'news'
        if sheet_name not in book.sheetnames:
            raise ValueError('В книге отсутствуют Sheet1 и исходный лист news.')
        sheet = book[sheet_name]
        heading = None
        identities = None
        if sheet_name == SHEET_NAME:
            row = next(sheet.values)
            headers = [str(value).strip() if value is not None else '' for value in row]
            positions = column_positions(headers)
            for field in FIELDS:
                if len(positions.get(field, ())) != 1:
                    raise ValueError(f'В Sheet1 ожидается один столбец новостей {field}')
            identities = identity_columns(headers)
            heading = 1, {field: positions[field][0] for field in FIELDS}
        else:
            for row_number, row in enumerate(sheet.iter_rows(max_row=min(8, sheet.max_row)), 1):
                columns = {str(cell.value).strip(): index for index, cell in enumerate(row)
                           if str(cell.value).strip() in FIELDS}
                if set(columns) == set(FIELDS):
                    heading = row_number, columns
                    break
        if heading is None:
            raise ValueError('На листе news не найдены все 30 полей новостей, дат и ссылок.')
        records, evidence, errors, invalid_urls = {}, [], [], []
        for row_number, row in enumerate(sheet.iter_rows(min_row=heading[0] + 1), heading[0] + 1):
            if identities is None:
                code = COUNTRY_ALIASES.get(normalized(row[0].value))
                if not code:
                    continue
            else:
                names = row_identity([cell.value for cell in row], identities)
                if not any(names.values()):
                    continue
                code = country_code(names, row_number)
            if code in records:
                raise ValueError(f'Повтор строки страны {code} на листе {sheet_name}.')
            record, cells = {}, {}
            for field, index in heading[1].items():
                cell = row[index]
                raw = cell.value.isoformat() if isinstance(cell.value, (datetime.datetime, datetime.date)) else cell.value
                cells[field] = {'sheet': sheet_name, 'cell': f'{get_column_letter(index + 1)}{row_number}',
                                'value': raw, 'dataType': cell.data_type, 'numberFormat': cell.number_format}
                record[field] = clean_date(cell, book.epoch) if field.startswith('date_') else clean_url(cell) if field.startswith('source_') else clean_text(cell)
                if cell.data_type == 'e':
                    errors.append({'code': code, 'field': field, **cells[field]})
                if field.startswith('source_') and clean_text(cell) and record[field] is None:
                    invalid_urls.append({'code': code, 'field': field, **cells[field]})
            record.update(news_source_sheet=sheet_name, news_source_book=Path(path).name)
            records[code] = record
            evidence.append({'code': code, 'record': record, 'cells': cells})
        expected_codes = SHEET1_COUNTRIES if sheet_name == SHEET_NAME else COUNTRY_CODES
        missing = [code for code in expected_codes if code not in records]
        if missing:
            raise ValueError(f'На листе {sheet_name} нет строк стран: ' + ', '.join(missing) + '. Сохраните книгу перед импортом.')
        return {'records': records, 'rows': evidence, 'sourceSheet': sheet_name, 'errors': errors, 'invalidUrls': invalid_urls,
                'coverage': {code: {scope: sum(bool(record[f'news_{scope}_{i}']) for i in range(1, 6))
                                    for scope in ('internal', 'international')} for code, record in records.items()}}
    finally:
        book.close()


def read_news(path):
    return _read(path)['records']


def audit_news(path):
    result = _read(path)
    result.pop('records')
    result['sha256'] = hashlib.sha256(Path(path).read_bytes()).hexdigest()
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source')
    parser.add_argument('--audit', required=True)
    args = parser.parse_args()
    Path(args.audit).write_text(json.dumps(audit_news(args.source), ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
