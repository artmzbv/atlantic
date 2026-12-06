"""Read the supplied sector structure without normalizing or completing its shares."""
import argparse
import hashlib
import json
import math
import re
from pathlib import Path

import openpyxl
from openpyxl.utils.cell import get_column_letter

from education_source import COUNTRY_ALIASES as LEGACY_COUNTRY_ALIASES, normalized
from import_countries import COUNTRY_CODES, ISO3

COUNTRY_ALIASES = {**ISO3, **LEGACY_COUNTRY_ALIASES}


SECTORS = (
    'Сельское, лесное и рыбное хозяйство', 'Промышленность', 'Добыча',
    'Обрабатывающая промышленность', 'Электроэнергетика, газо- и водоснабжение',
    'Строительство', 'Налоги на продукты за вычетом субсидий', 'Сфера услуг',
)
INDUSTRY_COMPONENTS = SECTORS[2:5]
SERVICE_FIELDS = tuple(f'{kind}_service_{index}' for kind in ('name', 'value') for index in range(1, 8))


def _number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < -2000000000:
        return None
    return value


def _text(value):
    if not isinstance(value, str):
        return None
    text = value.strip().replace(chr(0x2014), '–')
    return text if text and not text.startswith('#') else None


def _read_economy(path):
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if 'gdp_str' not in workbook.sheetnames:
            raise ValueError('В книге отсутствует лист gdp_str')
        table = list(workbook['gdp_str'].iter_rows(values_only=True))
        heading = None
        for row_number, row in enumerate(table[:30], 1):
            indices = {}
            for column, value in enumerate(row):
                if value is not None:
                    indices.setdefault(str(value).strip(), []).append(column)
            columns = {key: values[0] for key, values in indices.items()}
            if set(SECTORS) | set(SERVICE_FIELDS) <= columns.keys():
                heading = row_number, columns, indices
                break
        if heading is None:
            raise ValueError('Не найдены исходные отрасли и семь полей услуг листа gdp_str')
        header_row, columns, indices = heading
        country_column = min(columns[field] for field in SECTORS) - 1
        link_columns = indices.get('Ссылка', [])
        metadata = {}
        if 'Sheet1' in workbook.sheetnames:
            selected = workbook['Sheet1'].iter_rows(values_only=True)
            headers = {str(value).strip(): column for column, value in enumerate(next(selected)) if value is not None}
            identities = [headers[key] for key in ('name_WB', 'name_IMF', 'name_ru', 'ISO3', 'code') if key in headers]
            for row_number, row in enumerate(selected, 2):
                code = next((COUNTRY_ALIASES.get(normalized(row[column])) for column in identities
                             if COUNTRY_ALIASES.get(normalized(row[column]))), None)
                if code:
                    source_column = headers.get('econ_str_source')
                    structure_column = headers.get('structure')
                    metadata[code] = {'source': _text(row[source_column]) if source_column is not None else None,
                                      'sourceRaw': row[source_column] if source_column is not None else None,
                                      'sourceCell': f'Sheet1!{get_column_letter(source_column + 1)}{row_number}' if source_column is not None else None,
                                      'structure': _number(row[structure_column]) if structure_column is not None else None,
                                      'structureCell': f'Sheet1!{get_column_letter(structure_column + 1)}{row_number}' if structure_column is not None else None}
        records = {code: None for code in COUNTRY_CODES}
        rows, ignored, false_zeros, mismatches = [], [], [], []
        for row_number, row in enumerate(table[header_row:], header_row + 1):
            raw_country = row[country_column]
            code = COUNTRY_ALIASES.get(normalized(raw_country))
            if not code:
                if raw_country is not None:
                    ignored.append({'row': row_number, 'country': raw_country})
                continue
            if records[code] is not None:
                raise ValueError(f'Повторная исходная строка структуры экономики для {code}')
            record, cells = {}, {}
            for field in (*SECTORS, *SERVICE_FIELDS):
                value = row[columns[field]]
                record[field] = _text(value) if field.startswith('name_service_') else _number(value)
                cells[field] = f'gdp_str!{get_column_letter(columns[field] + 1)}{row_number}'
            industry = record['Промышленность']
            components = [record[field] for field in INDUSTRY_COMPONENTS]
            industry_breakdown = (industry is not None and industry > 0
                                  and all(value is not None for value in components)
                                  and math.isclose(industry, math.fsum(components), rel_tol=0, abs_tol=1e-7))
            sectors = [field for field in SECTORS if not industry_breakdown or field != 'Промышленность']
            values = [record[field] for field in sectors if record[field] is not None]
            total = math.fsum(values) if values else None
            tolerance = 1e-5 if industry_breakdown else 1e-7
            services = [record[f'value_service_{index}'] for index in range(1, 8)
                        if record[f'value_service_{index}'] is not None]
            service_total = sum(services) if services else None
            meta = metadata.get(code, {})
            source = meta.get('source')
            raw_source = _text(row[link_columns[0]]) if link_columns else None
            source_url = _text(row[link_columns[1]]) if len(link_columns) > 1 else None
            period = re.search(r'\s·\s*((?:19|20)\d{2}(?:/\d{2}\s+фин\. год)?)\b', raw_source or '')
            source_period = period.group(1) if period else None
            fiscal_period = source_period if source_period and '/' in source_period else None
            record.update({'structure': total, 'econ_total_share': total,
                           'econ_partial': abs(total - 100) > tolerance if total is not None else None,
                           'econ_industry_breakdown': industry_breakdown,
                           'econ_services_total': service_total,
                           'econ_services_match': abs(service_total - record['Сфера услуг']) <= 1e-7
                           if service_total is not None and record['Сфера услуг'] is not None else None,
                           'econ_str_source': source or raw_source,
                           'econ_str_year': int(source_period) if source_period and not fiscal_period else None,
                           'econ_str_period': fiscal_period,
                           'econ_source_name_raw': raw_source, 'econ_source_url': source_url,
                           'econ_source_sheet': 'gdp_str', 'econ_source_book': str(Path(path).resolve())})
            cells['econ_str_source'] = meta.get('sourceCell')
            cells['structure'] = meta.get('structureCell')
            if meta.get('sourceRaw') == 0 and source is None:
                false_zeros.append({'code': code, 'field': 'econ_str_source', 'cell': meta.get('sourceCell'), 'cachedValue': 0})
            if total is None and meta.get('structure') == 0:
                false_zeros.append({'code': code, 'field': 'structure', 'cell': meta.get('structureCell'), 'cachedValue': 0})
            if total is not None and meta.get('structure') is not None and abs(total - meta['structure']) > 1e-7:
                mismatches.append({'code': code, 'field': 'structure', 'sourceTotal': total, 'sheet1Value': meta['structure']})
            records[code] = record
            rows.append({'code': code, 'country': raw_country, 'row': row_number, 'record': record, 'cells': cells,
                         'totals': {'sectors': total, 'serviceAggregate': record['Сфера услуг'], 'serviceLeaves': service_total,
                                    'partial': record['econ_partial'], 'servicesMatch': record['econ_services_match']}})
        report = {'sheet': 'gdp_str', 'headerRow': header_row, 'countryColumn': get_column_letter(country_column + 1),
                  'units': 'Raw GDP shares. Industry components are counted once when they match the supplied aggregate.',
                  'coverageCountries': len(rows), 'expectedCountries': len(COUNTRY_CODES),
                  'coverageByField': {field: sum(record is not None and record.get(field) is not None for record in records.values())
                                      for field in (*SECTORS, *SERVICE_FIELDS, 'econ_str_source')},
                  'dataCountries': [code for code, record in records.items() if record is not None and record['structure'] is not None],
                  'emptyCountries': [code for code, record in records.items() if record is not None and record['structure'] is None],
                  'missingCountries': [code for code, record in records.items() if record is None],
                  'sourceYears': sorted({row['record']['econ_str_year'] for row in rows
                                         if row['record']['econ_str_year'] is not None}),
                  'falseLookupZeros': false_zeros, 'cachedValueMismatches': mismatches,
                  'rows': rows, 'ignoredRows': ignored}
        return records, report
    finally:
        workbook.close()


def read_economy(path):
    return _read_economy(path)[0]


def audit_economy(path):
    return _read_economy(path)[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True)
    parser.add_argument('--out', required=True)
    args = parser.parse_args()
    source, output = Path(args.source).resolve(), Path(args.out).resolve()
    if source == output:
        parser.error('Отчёт не может заменять исходную книгу')
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    report = audit_economy(source)
    after = hashlib.sha256(source.read_bytes()).hexdigest()
    report.update({'sha256Before': before, 'sha256After': after, 'sourceUnchanged': before == after})
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps({'coverageCountries': report['coverageCountries'], 'dataCountries': report['dataCountries'],
                      'emptyCountries': report['emptyCountries'], 'sourceUnchanged': before == after}))


if __name__ == '__main__':
    main()
