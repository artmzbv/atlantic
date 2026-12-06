"""Read named health data and validated cached ranks without modifying Excel."""
import argparse
import hashlib
import json
import math
from pathlib import Path

import openpyxl
from openpyxl.utils.cell import get_column_letter

from education_source import COUNTRY_ALIASES, COUNTRY_CODES, normalized
from import_countries import country_code, identity_columns, row_identity
from workbook_source import column_positions


HEALTH_FIELDS = {
    'h_spend_sh_gdp': 'h_spend_year', 'fert_rate': 'fert_rate_year',
    'inf_mort': 'inf_mort_year', 'basic_sanit': 'basic_sanit_year',
    'out_pocket_exp': 'out_pocket_exp_year', 'beds_per_10000': 'beds_per_10000_year',
}
EXTRA_HEALTH_FIELDS = {
    'h_life_exp_value': ('h_life_exp_year', 'h_life_exp', 'Years of healthy life expectancy'),
    'inf_mort_5_value': ('inf_mort_5_year', 'inf_mort_5', 'Deaths before age five per 1,000 live births'),
}
IDENTITY_FIELDS = ('name_WB', 'name_IMF', 'name_ru', 'ISO3', 'code')


def _number(cell):
    value = cell.value
    if cell.data_type in ('e', 'f') or isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return value if math.isfinite(value) and value >= 0 else None


def _year(cell):
    if cell.data_type in ('e', 'f') or isinstance(cell.value, bool):
        return None
    try:
        value = float(cell.value)
    except (TypeError, ValueError):
        return None
    return int(value) if math.isfinite(value) and value == int(value) and 1900 <= value <= 2100 else None


def _rank(cell):
    value = _number(cell)
    return int(value) if value is not None and value == int(value) and 1 <= value <= len(COUNTRY_CODES) else None



def _read_sheet1_health(sheet, *, current_ranks):
    rows = sheet.iter_rows()
    headers = [str(cell.value).strip() if cell.value is not None else '' for cell in next(rows)]
    columns = column_positions(headers)
    world_year = 'h_spend_sh_gdp_world_year'
    spend_years = columns.get('h_spend_year', ())
    world_values = columns.get('h_spend_sh_gdp_world', ())
    if world_year not in columns and len(spend_years) == 2 and len(world_values) == 1:
        if spend_years[0] < world_values[0] and spend_years[1] == world_values[0] + 1:
            columns['h_spend_year'] = spend_years[:1]
            columns[world_year] = spend_years[1:]
    identity = identity_columns(headers)
    pairs = {**HEALTH_FIELDS, **{field: details[0] for field, details in EXTRA_HEALTH_FIELDS.items()},
             'inf_mort_world': 'inf_mort_world_year', 'out_pocket_exp_world': 'out_pocket_exp_world_year',
             'h_spend_sh_gdp_world': world_year, 'basic_sanit_world': 'basic_sanit_world_year'}
    pairs = {metric: year for metric, year in pairs.items()
             if metric in HEALTH_FIELDS or metric in columns or year in columns}
    fields = set(pairs) | set(pairs.values())
    ranks = {metric: metric + '_rank' for metric in HEALTH_FIELDS if metric + '_rank' in columns}
    for key in fields | set(ranks.values()):
        if len(columns.get(key, ())) != 1:
            raise ValueError(f'В Sheet1 ожидается один столбец здравоохранения {key}')
    indices = {key: columns[key][0] for key in fields | set(ranks.values())}
    records, trace, false_zeros, cached_ranks = {}, [], [], {}
    for row_number, row in enumerate(rows, 2):
        names = row_identity([cell.value for cell in row], identity)
        if not any(names.values()):
            continue
        code = country_code(names, row_number)
        if code in records:
            raise ValueError(f'Повторная строка здравоохранения в Sheet1: {code}')
        record = {'health_source_sheet': 'Sheet1', 'health_source': None}
        cells = {}
        for metric, year_field in pairs.items():
            found = _number(row[indices[metric]])
            year = _year(row[indices[year_field]])
            if found == 0 and year is None:
                false_zeros.append({'code': code, 'field': metric, 'sheet1Cell': row[indices[metric]].coordinate})
                found = None
            record[metric], record[year_field] = found, year if found is not None else None
            for field in (metric, year_field):
                cells[field] = f'Sheet1!{get_column_letter(indices[field] + 1)}{row_number}'
        cached_ranks[code] = {field: row[indices[field]].value for field in ranks.values()}
        records[code] = record
        trace.append({'code': code, 'row': row_number, 'cells': cells, 'record': record})
    valid, invalid = [], []
    for metric, rank_field in ranks.items():
        values = {code: record[metric] for code, record in records.items() if record[metric] is not None}
        for code, value in values.items():
            rank = 1 + sum(other > value + 1e-8 for other in values.values())
            cached = cached_ranks[code][rank_field]
            if cached is not None:
                (valid if cached == rank else invalid).append({'code': code, 'field': rank_field,
                                                              'cachedValue': cached, 'expectedRank': rank})
            if current_ranks or cached == rank:
                records[code][rank_field] = rank
                records[code][rank_field + '_scope'] = len(values)
    return records, {'sheet': 'Sheet1', 'sourceSheet': 'Sheet1', 'headerRow': 1, 'rows': trace,
                     'coverageCountries': len(records), 'coverageByField':
                         {key: sum(record[key] is not None for record in records.values()) for key in sorted(fields)},
                     'validatedRanks': valid, 'invalidRanks': invalid, 'falseLookupZeros': false_zeros}


def _read_health(path, *, current_ranks=False):
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if 'Sheet1' in workbook.sheetnames:
            sheet = workbook['Sheet1']
            header = next(sheet.iter_rows(max_row=1, values_only=True), ())
            if 'health' in header or (set(HEALTH_FIELDS) | set(HEALTH_FIELDS.values())) <= set(header):
                return _read_sheet1_health(sheet, current_ranks=current_ranks)
        if 'health' not in workbook.sheetnames:
            raise ValueError('В книге отсутствует лист health')
        sheet = workbook['health']
        required = set(HEALTH_FIELDS) | set(HEALTH_FIELDS.values())
        heading = None
        for row_number, row in enumerate(sheet.iter_rows(max_row=min(sheet.max_row, 30)), 1):
            columns = {str(cell.value).strip(): index for index, cell in enumerate(row) if cell.value is not None}
            if required <= columns.keys() and min(columns[field] for field in HEALTH_FIELDS) > 0:
                heading = row_number, columns
                break
        if heading is None:
            raise ValueError('Не найдены шесть исходных показателей здравоохранения и их годы')
        header_row, columns = heading
        extra_columns = {}
        for field, (year_field, alias, unit) in EXTRA_HEALTH_FIELDS.items():
            column = columns.get(field, columns.get(alias))
            if column is not None:
                extra_columns[field] = (column, year_field, columns.get(year_field), unit)
        country_column = min(columns[field] for field in HEALTH_FIELDS) - 1
        records = {code: None for code in COUNTRY_CODES}
        rows, ignored = [], []
        by_code = {}
        for row_number, row in enumerate(sheet.iter_rows(min_row=header_row + 1), header_row + 1):
            raw_country = row[country_column].value
            code = COUNTRY_ALIASES.get(normalized(raw_country))
            if not code:
                if raw_country is not None:
                    ignored.append({'row': row_number, 'country': raw_country})
                continue
            if records[code] is not None:
                raise ValueError(f'Повторная исходная строка здравоохранения для {code}')
            record = {'health_source': None, 'health_source_sheet': 'health'}
            cells = {}
            for metric, year_field in HEALTH_FIELDS.items():
                record[metric] = _number(row[columns[metric]])
                record[year_field] = _year(row[columns[year_field]])
                cells[metric] = f'{get_column_letter(columns[metric] + 1)}{row_number}'
                cells[year_field] = f'{get_column_letter(columns[year_field] + 1)}{row_number}'
            for field, (column, year_field, year_column, _) in extra_columns.items():
                record[field] = _number(row[column])
                record[year_field] = _year(row[year_column]) if year_column is not None else None
                cells[field] = f'{get_column_letter(column + 1)}{row_number}'
                if year_column is not None:
                    cells[year_field] = f'{get_column_letter(year_column + 1)}{row_number}'
            records[code] = record
            entry = {'code': code, 'country': raw_country, 'row': row_number, 'cells': cells, 'record': record}
            rows.append(entry)
            by_code[code] = entry
        values_by_metric = {
            metric: {code: record[metric] for code, record in records.items()
                     if record is not None and record[metric] is not None}
            for metric in HEALTH_FIELDS
        }
        ranks = {
            metric: {code: 1 + sum(other > value + 1e-8 for other in values.values())
                     for code, value in values.items()}
            for metric, values in values_by_metric.items()
        }
        false_zeros, invalid_ranks, validated_ranks, mismatches, fertility = [], [], [], [], []
        duplicate_headers = {}
        headers = {}
        if 'Sheet1' in workbook.sheetnames:
            selected = list(workbook['Sheet1'].iter_rows(max_row=len(COUNTRY_CODES) + 1))
            header_indices = {}
            for index, cell in enumerate(selected[0]):
                if cell.value is not None:
                    header_indices.setdefault(str(cell.value).strip(), []).append(index)
            duplicate_headers = {key: [get_column_letter(index + 1) for index in indices]
                                 for key, indices in header_indices.items() if len(indices) > 1
                                 and (key in required or key.startswith(('health', 'fert')))}
            headers = {key: indices[0] for key, indices in header_indices.items()}
            identities = [headers[key] for key in IDENTITY_FIELDS if key in headers]
            for row in selected[1:]:
                code = next((COUNTRY_ALIASES.get(normalized(row[column].value)) for column in identities
                             if COUNTRY_ALIASES.get(normalized(row[column].value))), None)
                if not code or records.get(code) is None:
                    continue
                record, entry = records[code], by_code[code]
                for metric, year_field in HEALTH_FIELDS.items():
                    for field in (metric, year_field):
                        column = headers.get(field)
                        if column is None:
                            continue
                        actual = _year(row[column]) if field == year_field else _number(row[column])
                        expected = record[field]
                        if expected is None and actual == 0:
                            false_zeros.append({'code': code, 'field': field, 'sheet1Cell': row[column].coordinate,
                                                'sheet1Value': 0, 'sourceValue': None})
                        elif actual != expected:
                            mismatches.append({'code': code, 'field': field, 'sheet1Cell': row[column].coordinate,
                                               'sheet1Value': actual, 'sourceValue': expected})
                    rank_field = metric + '_rank'
                    rank_column = headers.get(rank_field)
                    if rank_column is None:
                        continue
                    rank = _rank(row[rank_column])
                    expected_rank = ranks[metric].get(code)
                    if rank is not None and expected_rank is not None and rank == expected_rank:
                        record[rank_field] = rank
                        entry['cells'][rank_field] = f'Sheet1!{row[rank_column].coordinate}'
                        validated_ranks.append({'code': code, 'field': rank_field, 'value': rank,
                                                'cell': row[rank_column].coordinate})
                    elif row[rank_column].value is not None:
                        invalid_ranks.append({'code': code, 'field': rank_field, 'cell': row[rank_column].coordinate,
                                              'cachedValue': row[rank_column].value, 'expectedRank': expected_rank})
                if 'fert' in headers:
                    column = headers['fert']
                    value = _number(row[column])
                    health_value = record['fert_rate']
                    fertility.append({'code': code, 'sheet1Cell': row[column].coordinate, 'fert': value,
                                      'healthCell': entry['cells']['fert_rate'], 'fert_rate': health_value,
                                      'same': value is not None and health_value is not None and abs(value - health_value) < 1e-8})
        if current_ranks:
            for metric, countries in ranks.items():
                rank_field = metric + '_rank'
                if rank_field in headers:
                    for code, rank in countries.items():
                        records[code][rank_field] = rank
                        records[code][rank_field + '_scope'] = len(countries)
        report = {
            'sheet': 'health', 'sourceSheet': 'health', 'headerRow': header_row,
            'countryColumn': get_column_letter(country_column + 1),
            'metricColumns': {field: get_column_letter(columns[field] + 1) for field in HEALTH_FIELDS},
            'units': {'h_spend_sh_gdp': 'Percent of GDP as stored', 'fert_rate': 'Births per woman',
                      'inf_mort': 'Deaths per 1,000 live births', 'basic_sanit': 'Percent of population as stored',
                      'out_pocket_exp': 'Percent of health expenditure as stored', 'beds_per_10000': 'Beds per 10,000 people'},
            'sourceAttribution': None,
            'coverageCountries': len(rows), 'expectedCountries': len(COUNTRY_CODES),
            'coverageByField': {field: sum(record is not None and record.get(field) is not None for record in records.values())
                                for field in required},
            'sourceYears': {metric: sorted({record[year_field] for record in records.values()
                                          if record is not None and record.get(year_field) is not None})
                            for metric, year_field in HEALTH_FIELDS.items()},
            'missingCountries': [code for code, record in records.items() if record is None],
            'falseLookupZeros': false_zeros, 'cachedValueMismatches': mismatches,
            'validatedRanks': validated_ranks, 'invalidRanks': invalid_ranks,
            'fertilityCounterpart': fertility, 'duplicateHealthHeaders': duplicate_headers,
            'rows': rows, 'ignoredRows': ignored,
        }
        for field, (column, year_field, _, unit) in extra_columns.items():
            report['metricColumns'][field] = get_column_letter(column + 1)
            report['units'][field] = unit
            report['sourceYears'][field] = sorted({row['record'][year_field] for row in rows
                                                  if row['record'][year_field] is not None})
            for key in (field, year_field):
                report['coverageByField'][key] = sum(row['record'][key] is not None for row in rows)
        return records, report
    finally:
        workbook.close()


def read_health(path, *, current_ranks=False):
    """Read selected countries, retaining source blanks and optionally computing ranks."""
    return _read_health(path, current_ranks=current_ranks)[0]


def audit_health(path):
    return _read_health(path)[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', default=str(Path(__file__).resolve().parent.parent / 'data.xlsx'))
    parser.add_argument('--out', required=True)
    args = parser.parse_args()
    source, output = Path(args.source).resolve(), Path(args.out).resolve()
    if source == output:
        parser.error('Отчёт не может заменять исходную книгу')
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    report = audit_health(source)
    after = hashlib.sha256(source.read_bytes()).hexdigest()
    report.update({'workbook': str(source), 'sha256Before': before, 'sha256After': after, 'workbookUnchanged': before == after})
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps({'coverageCountries': report['coverageCountries'], 'coverageByField': report['coverageByField'],
                      'validatedRanks': len(report['validatedRanks']), 'invalidRanks': len(report['invalidRanks']),
                      'workbookUnchanged': before == after}))


if __name__ == '__main__':
    main()
