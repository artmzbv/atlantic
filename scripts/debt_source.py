"""Read public and publicly guaranteed external debt without changing Excel."""
import hashlib
import math
import re
from pathlib import Path
import openpyxl
from education_source import COUNTRY_ALIASES as LEGACY_COUNTRY_ALIASES, COUNTRY_CODES, normalized
from import_countries import COUNTRY_CODES as DASHBOARD_COUNTRY_CODES, ISO3
from source_country_scope import required_country_codes


COUNTRY_ALIASES = {**ISO3, **LEGACY_COUNTRY_ALIASES}

SOURCE_COLUMNS = {'debt_level': 'rating', 'ppg_debt_to_gdp_pct': 'ppg_debt_to_gdp_pct',
                  'multilateral_gdp': 'multilateral_gdp', 'bonds_gdp': 'bonds_gdp',
                  'top1_debt_country': 'top1_debt_country', 'top1_debt_value': 'top1_debt_value',
                  'top2_debt_country': 'top2_debt_country', 'top2_debt_value': 'top2_debt_value',
                  'debt_others': 'others', 'debt_source': 'source',
                  'debt_is_zero': 'isDebtZero', 'debt_alt_comment': 'debt_alt_comment'}
NUMERIC_KEYS = ('ppg_debt_to_gdp_pct', 'multilateral_gdp', 'bonds_gdp',
                'top1_debt_value', 'top2_debt_value', 'debt_others')
COMPONENT_KEYS = NUMERIC_KEYS[1:]
GG_HEADERS = ('debt_year', 'gg_external_debt_usd', 'gg_external_debt_gdp_pct')


def _blank(cell):
    return cell.value in (None, '')


def _year(cell):
    value = number(cell)
    if value is None or value != int(value) or not 2000 <= value <= 2100 or '%' in (cell.number_format or ''):
        raise ValueError(f'Invalid debt reporting year: {getattr(cell, "coordinate", "empty cell")}')
    return int(value)


def _gg_values(row, indexes):
    cells = [row[index] for index in indexes]
    if all(_blank(cell) for cell in cells[1:]):
        if not _blank(cells[0]):
            _year(cells[0])
        return None
    year = _year(cells[0])
    usd, percentage = number(cells[1]), number(cells[2])
    if usd is None or percentage is None or usd < 0 or percentage < 0 \
            or any('%' in (cell.number_format or '') for cell in cells[1:]) \
            or ((usd == 0) != (percentage == 0)):
        raise ValueError(f'Incoherent general-government external debt cells: {getattr(cells[0], "coordinate", "empty cell")}')
    return year, usd, percentage


def _source_layout(rows, columns, country_column):
    known = [row for row in rows[1:] if COUNTRY_ALIASES.get(normalized(row[country_column].value))]
    selected = dict(columns)
    flag_shift = 0
    flag_columns = [columns['isDebtZero'], columns['debt_alt_comment']]
    if flag_columns == [12, 13] and columns['source'] == 10 \
            and all(_blank(row[index]) for row in known for index in flag_columns):
        candidate = [index + 3 for index in flag_columns]
        valid, confirmed_zero = bool(known), False
        for row in known:
            if max(candidate) >= len(row):
                valid = False
                break
            flag = (text(row[candidate[0]]) or '').lower()
            total = number(row[columns['ppg_debt_to_gdp_pct']])
            parts = [number(row[columns[SOURCE_COLUMNS[key]]]) for key in COMPONENT_KEYS]
            if flag not in ('', 'yes', 'no') or (not _blank(row[candidate[1]]) and text(row[candidate[1]]) is None):
                valid = False
            if total == 0:
                valid = valid and flag == 'yes' and all(value in (None, 0) for value in parts)
                confirmed_zero = confirmed_zero or flag == 'yes'
            elif total is not None:
                valid = valid and flag == 'no'
            elif flag == 'yes':
                valid = False
        if valid and confirmed_zero:
            flag_shift = 3
            for header, index in zip(('isDebtZero', 'debt_alt_comment'), candidate):
                selected[header] = index
    gg_indexes, gg_shift = None, None
    if all(header in columns for header in GG_HEADERS):
        named = [columns[header] for header in GG_HEADERS]
        if any(not _blank(row[index]) for row in known for index in named):
            for row in known:
                _gg_values(row, named)
            gg_indexes, gg_shift = named, 0
        elif flag_shift == 3 and max(named) + 3 < len(rows[0]):
            candidate = [index + 3 for index in named]
            observations = [_gg_values(row, candidate) for row in known]
            if any(value is not None for value in observations):
                for row, observation in zip(known, observations):
                    if observation is None:
                        continue
                    if observation[0] != int(re.search(r'\b(20\d{2})\b', next(k for k,v in columns.items() if v == country_column)).group(1)):
                        raise ValueError('Shifted GG reporting year differs from the explicit debt year')
                    for header in ('rating_report_year', 'rating_framework'):
                        if header not in columns or columns[header] + 3 >= len(row):
                            raise ValueError('Missing corroborating shifted debt rating metadata')
                    rating_year = _year(row[columns['rating_report_year'] + 3])
                    framework = text(row[columns['rating_framework'] + 3])
                    if rating_year < observation[0] or not framework or not re.search(r'\b(?:DSA|SRDSF)\b', framework):
                        raise ValueError('Incoherent shifted debt rating metadata')
                gg_indexes, gg_shift = candidate, 3
    return selected, gg_indexes, {'flagsOffset': flag_shift, 'ggOffset': gg_shift,
                                'namedFlagColumns': [openpyxl.utils.get_column_letter(index + 1) for index in flag_columns],
                                'actualFlagColumns': [openpyxl.utils.get_column_letter(selected[header] + 1) for header in ('isDebtZero', 'debt_alt_comment')],
                                'actualGGColumns': [openpyxl.utils.get_column_letter(index + 1) for index in gg_indexes] if gg_indexes else []}


def _gg_record(row, indexes, columns, shift, comment, path, row_number):
    values = _gg_values(row, indexes) if indexes else None
    if values is None:
        return {}
    year, usd, percentage = values
    periods = set(re.findall(r'\b(20\d{2})\s*Q([1-4])\b', comment or ''))
    if len(periods) > 1 or any(int(y) != year for y,q in periods):
        raise ValueError('Ambiguous general-government debt source quarter')
    period = next((f'{y}Q{q}' for y,q in periods), None)
    keys = ('debt_gg_year', 'debt_gg_external_debt_usd', 'debt_gg_external_debt_gdp_pct')
    cells = {key: f'debt!{openpyxl.utils.get_column_letter(index + 1)}{row_number}' for key,index in zip(keys,indexes)}
    result = dict(zip(keys, values))
    result.update({'debt_gg_measure': 'general-government-external-debt', 'debt_gg_share_unit': 'percent-gdp',
                   'debt_gg_amount_unit': 'USD', 'debt_gg_period': period,
                   'debt_gg_source': 'QEDS' if re.search(r'\bQEDS\b', comment or '') else None,
                   'debt_gg_source_sheet': 'debt', 'debt_gg_source_book': path.name,
                   'debt_gg_source_cells': cells, 'debt_gg_column_shift': shift,
                   'debt_gg_number_formats': {key: row[index].number_format for key,index in zip(keys,indexes)}})
    for key,header in (('debt_rating_report_year','rating_report_year'), ('debt_rating_framework','rating_framework'),
                       ('debt_bilateral_unallocated_usd','bilateral_unallocated_usd')):
        if header not in columns or columns[header] + shift >= len(row):
            continue
        cell = row[columns[header] + shift]
        value = text(cell) if key.endswith('framework') else _year(cell) if key.endswith('year') and not _blank(cell) else number(cell)
        if isinstance(value, (int,float)) and value < 0:
            raise ValueError(f'Negative debt diagnostic: {cell.coordinate}')
        result[key] = value
        cells[key] = f'debt!{openpyxl.utils.get_column_letter(columns[header] + shift + 1)}{row_number}'
    return result


def number(cell):
    value = cell.value
    return value if cell.data_type not in ('e', 'f') and isinstance(value, (int, float)) \
        and not isinstance(value, bool) and math.isfinite(value) else None


def text(cell):
    value = cell.value
    return value.strip() if cell.data_type not in ('e', 'f') and isinstance(value, str) and value.strip() else None


def read_debt(path, *, only=None):
    expected_codes = COUNTRY_CODES if only is None else required_country_codes(only, known_codes=DASHBOARD_COUNTRY_CODES)
    path = Path(path)
    before = hashlib.sha256(path.read_bytes()).hexdigest()
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        sheet = workbook['debt']
        rows = list(sheet.iter_rows())
        for header_row, header in enumerate(rows[:30], 1):
            columns = {str(cell.value).strip(): index for index, cell in enumerate(header) if cell.value is not None}
            country_header = next((name for name in columns if name.startswith('country_name')), None)
            if country_header is not None and set(SOURCE_COLUMNS.values()) <= columns.keys():
                break
        else:
            raise ValueError('Missing named debt source columns; countries preserved')
        year_match = re.search(r'\b(20\d{2})\b', country_header)
        if not year_match:
            raise ValueError('Debt source does not identify its reporting year')
        year = int(year_match.group(1))
        country_column = columns[country_header]
        selected_rows = []
        for row_number, row in enumerate(rows[header_row:], header_row + 1):
            code = COUNTRY_ALIASES.get(normalized(row[country_column].value))
            if code in expected_codes:
                selected_rows.append((row_number, row, code))
        source_columns, gg_indexes, layout_audit = _source_layout(
            [rows[header_row - 1], *(row for _, row, _ in selected_rows)], columns, country_column)
        records, audit = {}, []
        for row_number, row, code in selected_rows:
            if code in records:
                raise ValueError(f'Duplicate debt country: {code}')
            record, cells = {}, {}
            for key, header in SOURCE_COLUMNS.items():
                cell = row[source_columns[header]]
                value = number(cell) if key in NUMERIC_KEYS else text(cell)
                if key in NUMERIC_KEYS and value is not None:
                    if value < 0:
                        raise ValueError(f'Negative debt component: {code}/{key}')
                    if '%' in (cell.number_format or ''):
                        raise ValueError(f'Ambiguous fractional debt units: {code}/{key}')
                record[key] = value
                cells[key] = f'debt!{openpyxl.utils.get_column_letter(source_columns[header]+1)}{row_number}'
            record.update(_gg_record(row, gg_indexes, columns, layout_audit['ggOffset'], record['debt_alt_comment'], path, row_number))
            if record.get('debt_gg_source_cells'):
                cells.update(record['debt_gg_source_cells'])
            total = record['ppg_debt_to_gdp_pct']
            parts = [record[key] for key in COMPONENT_KEYS]
            explicit_zero = (record['debt_is_zero'] or '').lower() == 'yes'
            if total is None:
                if any(value is not None for value in parts):
                    raise ValueError(f'Debt components supplied without a total: {code}')
                status = 'unavailable'
            elif total == 0:
                if not explicit_zero or any(value not in (None, 0) for value in parts):
                    raise ValueError(f'Unconfirmed zero public external debt: {code}')
                status = 'zero'
            else:
                if any(value is None for value in parts) or abs(sum(parts) - total) > 1e-9:
                    raise ValueError(f'Debt components do not reconcile: {code}')
                for index in (1, 2):
                    if record[f'top{index}_debt_value'] > 0 and not record[f'top{index}_debt_country']:
                        raise ValueError(f'Missing bilateral creditor name: {code}/{index}')
                status = 'reported'
            urls = sorted({url.rstrip('.,;)') for cell in row if cell.value is not None
                           for url in re.findall(r'https?://[^\s<>]+', str(cell.value))})
            record.update({'debt_year': year, 'debt_source_unit': 'percent-gdp',
                           'debt_measure': 'public-and-publicly-guaranteed-external-debt',
                           'debt_status': status, 'debt_is_zero': explicit_zero,
                           'debt_source_urls': urls, 'debt_source_sheet': 'debt',
                           'debt_source_book': path.name, 'debt_source_cells': cells})
            records[code] = record
            audit.append({'code': code, 'row': row_number, 'record': record, 'cells': cells,
                          'componentsSumPercentGDP': sum(parts) if all(v is not None for v in parts) else None,
                          'totalPercentGDP': total})
        missing = [code for code in expected_codes if code not in records]
        if missing:
            raise ValueError('Missing direct debt countries: ' + ', '.join(missing))
    finally:
        workbook.close()
    assert hashlib.sha256(path.read_bytes()).hexdigest() == before, 'Excel changed while reading'
    return records, {'source': str(path), 'sha256': before, 'workbookUnchanged': True,
                     'units': 'Source percentages of GDP; chart fractions divide by100 once',
                     'measure': 'Public and publicly guaranteed external debt, not total external or private debt',
                     'columnLayout': layout_audit,
                     'ignoredDiagnostics': 'Unmapped creditor diagnostics are excluded from PPG; optional GG data retain their own measure and source cells',
                     'rows': audit}
