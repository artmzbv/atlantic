"""Read named tourism source rows without modifying Excel."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import posixpath
import re
from urllib.parse import urlparse
import xml.etree.ElementTree as ET
import zipfile

import openpyxl
from openpyxl.utils.cell import get_column_letter

from education_source import COUNTRY_ALIASES as EXISTING_ALIASES, normalized
from import_countries import COUNTRY_CODES, COUNTRY_NAMES

COUNTRY_ALIASES = {
    **EXISTING_ALIASES,
    **{normalized(value): code for code, labels in COUNTRY_NAMES.items() for value in (code, *labels)},
}


NAMES = tuple(f'inbound_arrivals_country_{item}' for item in (*range(1, 6), 'rest'))
SHARES = tuple(f'{name}_percent' for name in NAMES)
OUTBOUND_NAMES = tuple(f'outbound_departures_country_{item}' for item in (*range(1, 6), 'rest'))
OUTBOUND_SHARES = tuple(f'{name}_percent' for name in OUTBOUND_NAMES)
CORRECTIONS = {'Инидя': 'Индия', 'Арегентина': 'Аргентина', 'Argentina': 'Аргентина',
               'Greece': 'Греция', 'Bulgaria': 'Болгария', 'Georgia': 'Грузия',
               'Saudi Arabia': 'Саудовская Аравия'}
MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'
DOC_REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'


def _hyperlinks(path, sheet_name):
    """Read hyperlink relationships directly while keeping workbook reads read-only."""
    with zipfile.ZipFile(path) as archive:
        workbook = ET.fromstring(archive.read('xl/workbook.xml'))
        relationships = ET.fromstring(archive.read('xl/_rels/workbook.xml.rels'))
        links = {item.attrib['Id']: item.attrib['Target'] for item in relationships}
        sheet = next((item for item in workbook.findall(f'{{{MAIN_NS}}}sheets/{{{MAIN_NS}}}sheet')
                      if item.attrib.get('name') == sheet_name), None)
        if sheet is None:
            return {}
        target = links[sheet.attrib[f'{{{DOC_REL_NS}}}id']]
        sheet_path = target.lstrip('/') if target.startswith('/') else posixpath.normpath(posixpath.join('xl', target))
        relationship_path = posixpath.join(posixpath.dirname(sheet_path), '_rels', posixpath.basename(sheet_path) + '.rels')
        if relationship_path not in archive.namelist():
            return {}
        relationships = ET.fromstring(archive.read(relationship_path))
        targets = {item.attrib['Id']: item.attrib['Target'] for item in relationships
                   if item.attrib.get('Type', '').endswith('/hyperlink')}
        sheet_xml = ET.fromstring(archive.read(sheet_path))
        return {item.attrib['ref']: targets[item.attrib[f'{{{DOC_REL_NS}}}id']]
                for item in sheet_xml.findall(f'{{{MAIN_NS}}}hyperlinks/{{{MAIN_NS}}}hyperlink')
                if item.attrib.get(f'{{{DOC_REL_NS}}}id') in targets}


def _text(cell):
    if cell.data_type in ('e', 'f') or not isinstance(cell.value, str):
        return None
    value = cell.value.strip()
    return value if value and not value.startswith('#') else None


def _number(cell):
    value = cell.value
    if cell.data_type in ('e', 'f') or isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return value if math.isfinite(value) and value >= 0 else None


def _url(cell, hyperlinks):
    value = hyperlinks.get(getattr(cell, 'coordinate', None)) or _text(cell)
    if value and urlparse(value).scheme in ('http', 'https') and urlparse(value).netloc:
        return value
    return None


def _read_tourism(path):
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if 'tour' not in workbook.sheetnames:
            raise ValueError('В книге отсутствует лист tour')
        sheet = workbook['tour']
        heading = None
        required = {'name_WB', *NAMES, *SHARES}
        for row_number, row in enumerate(sheet.iter_rows(max_row=min(sheet.max_row, 30)), 1):
            columns = {str(cell.value).strip(): index for index, cell in enumerate(row) if cell.value is not None}
            if required <= columns.keys():
                heading = row_number, row, columns
                break
        if heading is None:
            raise ValueError('Не найдены исходные заголовки туризма')
        header_row, header_cells, columns = heading
        country_column = columns['name_WB']
        outbound_fields = (*OUTBOUND_NAMES, *OUTBOUND_SHARES)
        outbound_present = set(outbound_fields) & columns.keys()
        if outbound_present and len(outbound_present) != len(outbound_fields):
            raise ValueError('Неполные именованные заголовки выездного туризма: '
                             + ', '.join(field for field in outbound_fields if field not in columns))
        has_outbound = bool(outbound_present)
        metric_columns = {}
        metric_years = {'total_visitors_mln': None, 'tour_dir_gdp': None, 'tour_dir_empl': None}
        for index, cell in enumerate(header_cells):
            text = str(cell.value or '').strip()
            key = None
            if text == 'total_visitors_mln':
                key = text
            elif text == 'tour_dir_gdp' or re.search(r'T&T\s+Direct GDP Contribution', text, re.I):
                key = 'tour_dir_gdp'
            elif text == 'tour_dir_empl' or re.search(r'T&T\s+Employment Direct Contribution', text, re.I):
                key = 'tour_dir_empl'
            if key:
                metric_columns[key] = index
                match = re.search(r'\b(19\d{2}|20\d{2})\b', text)
                metric_years[key] = int(match.group(1)) if match else None
        link_columns = [columns[key] for key in ('WTTC_factsheet', 'report_link', 'full_report', 'full_report_pdf') if key in columns]
        hyperlinks = _hyperlinks(path, 'tour')
        records = {code: None for code in COUNTRY_CODES}
        rows, ignored, corrections, sums, outbound_sums = [], [], [], [], []
        for row_number, row in enumerate(sheet.iter_rows(min_row=header_row + 1), header_row + 1):
            raw_country = row[country_column].value
            code = COUNTRY_ALIASES.get(normalized(raw_country))
            if not code:
                if raw_country is not None:
                    ignored.append({'row': row_number, 'country': raw_country})
                continue
            if records[code] is not None:
                raise ValueError(f'Повторная исходная строка туризма для {code}')
            record, cells, raw_names = {}, {}, {}
            for name in NAMES:
                cell = row[columns[name]]
                raw = _text(cell)
                record[name] = CORRECTIONS.get(raw, raw)
                raw_names[name] = raw
                cells[name] = f'{get_column_letter(columns[name] + 1)}{row_number}'
                if record[name] != raw:
                    corrections.append({'code': code, 'cell': cell.coordinate, 'raw': raw, 'display': record[name]})
            for name in SHARES:
                cell = row[columns[name]]
                record[name] = _number(cell)
                cells[name] = f'{get_column_letter(columns[name] + 1)}{row_number}'
            raw_outbound_names = {}
            if has_outbound:
                for name in OUTBOUND_NAMES:
                    cell = row[columns[name]]
                    raw = _text(cell)
                    record[name] = CORRECTIONS.get(raw, raw)
                    raw_outbound_names[name] = raw
                    cells[name] = f'{get_column_letter(columns[name] + 1)}{row_number}'
                    if record[name] != raw:
                        corrections.append({'code': code, 'cell': cell.coordinate, 'raw': raw, 'display': record[name]})
                for name in OUTBOUND_SHARES:
                    cell = row[columns[name]]
                    value = _number(cell)
                    if value is not None and value > 1:
                        raise ValueError(f'Доля выездного туризма должна быть исходной дробью: {cell.coordinate}={value}')
                    record[name] = value
                    cells[name] = f'{get_column_letter(columns[name] + 1)}{row_number}'
                record['outbound_departures_year'] = None
                record['outbound_departures_source_sheet'] = 'tour'
                record['outbound_departures_source_book'] = Path(path).name
                record['outbound_departures_unit'] = 'fraction'
            for metric in metric_years:
                column = metric_columns.get(metric)
                record[metric] = _number(row[column]) if column is not None else None
                record[f'{metric}_year'] = metric_years[metric]
                cells[metric] = f'{get_column_letter(column + 1)}{row_number}' if column is not None else None
            source_urls = list(dict.fromkeys(url for column in link_columns if (url := _url(row[column], hyperlinks))))
            factsheet_column = columns.get('WTTC_factsheet')
            factsheet_url = _url(row[factsheet_column], hyperlinks) if factsheet_column is not None else None
            wttc = factsheet_url and (urlparse(factsheet_url).hostname or '').lower() in ('wttc.org', 'www.wttc.org', 'researchhub.wttc.org')
            record.update({'tour_source_urls': source_urls, 'tourism_source': 'WTTC' if wttc else (source_urls[0] if source_urls else None),
                           'tourism_year': None, 'tourism_metric_unit': 'fraction'})
            cells['tour_source_urls'] = [row[column].coordinate for column in link_columns if _url(row[column], hyperlinks)]
            shares = [record[name] for name in SHARES]
            total = sum(shares) if all(value is not None for value in shares) else None
            if total is not None and abs(total - 1) > 1e-8:
                sums.append({'code': code, 'sumFraction': round(total, 12), 'sumPercent': round(total * 100, 10)})
            outbound_shares = [record.get(name) for name in OUTBOUND_SHARES]
            outbound_total = sum(outbound_shares) if has_outbound and all(value is not None for value in outbound_shares) else None
            if outbound_total is not None and abs(outbound_total - 1) > 1e-8:
                outbound_sums.append({'code': code, 'sumFraction': round(outbound_total, 12),
                                      'sumPercent': round(outbound_total * 100, 10)})
            records[code] = record
            rows.append({'code': code, 'country': raw_country, 'row': row_number, 'cells': cells,
                         'rawNames': raw_names, 'shareSumFraction': round(total, 12) if total is not None else None,
                         'rawOutboundNames': raw_outbound_names,
                         'outboundShareSumFraction': round(outbound_total, 12) if outbound_total is not None else None,
                         'record': record})
        false_zeros = []
        if 'Sheet1' in workbook.sheetnames:
            selected = list(workbook['Sheet1'].iter_rows(max_row=len(COUNTRY_CODES) + 1))
            headers = {str(cell.value): index for index, cell in enumerate(selected[0]) if cell.value is not None}
            identity_columns = [headers[key] for key in ('name_WB', 'name_IMF', 'name_ru', 'ISO3') if key in headers]
            for row in selected[1:]:
                code = next((COUNTRY_ALIASES.get(normalized(row[column].value)) for column in identity_columns
                             if COUNTRY_ALIASES.get(normalized(row[column].value))), None)
                if not code or records.get(code) is None:
                    continue
                for field in metric_years:
                    column = headers.get(field)
                    if column is not None and records[code].get(field) is None and row[column].value == 0:
                        false_zeros.append({'code': code, 'field': field, 'sheet1Cell': row[column].coordinate,
                                            'sheet1Value': 0, 'sourceValue': None})
        all_urls = list(dict.fromkeys(url for row in rows for url in row['record']['tour_source_urls']))
        report = {'sheet': 'tour', 'headerRow': header_row, 'countryColumn': get_column_letter(country_column + 1),
                  'sourceColumns': {key: get_column_letter(columns[key] + 1) for key in (*NAMES, *SHARES)},
                  'metricColumns': {key: get_column_letter(value + 1) for key, value in metric_columns.items()},
                  'units': {'shares': 'Original fractions, no normalization', 'total_visitors_mln': 'million visitors',
                            'outbound_shares': 'Original fractions, no normalization',
                            'tour_dir_gdp': 'Original Excel fraction; displayed as percent once', 'tour_dir_empl': 'Original Excel fraction; displayed as percent once'},
                  'arrivalYear': None, 'metricYearsFromHeaders': metric_years,
                  'sourceAttribution': 'WTTC identified from factsheet URL; no explicit tourism-year caption in source table',
                  'coverageCountries': len(rows), 'expectedCountries': len(COUNTRY_CODES),
                  'coverageByField': {field: sum(record is not None and record.get(field) is not None for record in records.values())
                                      for field in (*SHARES, *metric_years)},
                  'missingCountries': [code for code, record in records.items() if record is None],
                  'sourceUrls': all_urls, 'displayCorrections': corrections, 'shareSumDifferences': sums,
                  'outboundColumns': {field: get_column_letter(columns[field] + 1) for field in outbound_fields if field in columns},
                  'outboundCoverageCountries': sum(all(record.get(field) is not None for field in outbound_fields)
                                                   for record in records.values() if record is not None) if has_outbound else 0,
                  'outboundCoverageByField': {field: sum(record is not None and record.get(field) is not None
                                                        for record in records.values()) for field in outbound_fields},
                  'outboundDepartureYear': None, 'outboundShareSumDifferences': outbound_sums,
                  'falseLookupZeros': false_zeros, 'rows': rows, 'ignoredRows': ignored,
                  'excludedLegacyArea': ('AH:AJ migration columns are outside the tourism source fields'
                                         if has_outbound else 'AB:AJ is outside the named source columns')}
        return records, report
    finally:
        workbook.close()


def read_tourism(path):
    """Return source records for selected ISO3 codes, retaining blanks as None."""
    return _read_tourism(path)[0]


def audit_tourism(path):
    return _read_tourism(path)[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', default=str(Path(__file__).resolve().parent.parent / 'data.xlsx'))
    parser.add_argument('--out', required=True)
    args = parser.parse_args()
    source, output = Path(args.source).resolve(), Path(args.out).resolve()
    if source == output:
        parser.error('Отчёт не может заменять исходную книгу')
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    report = audit_tourism(source)
    after = hashlib.sha256(source.read_bytes()).hexdigest()
    report.update({'workbook': str(source), 'sha256Before': before, 'sha256After': after, 'workbookUnchanged': before == after})
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps({'coverageCountries': report['coverageCountries'], 'coverageByField': report['coverageByField'],
                      'workbookUnchanged': before == after, 'falseLookupZeros': len(report['falseLookupZeros'])}))


if __name__ == '__main__':
    main()
