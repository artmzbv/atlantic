"""Read the digital economy metrics named in the dig worksheet."""
import hashlib
import json
import math
from pathlib import Path
import openpyxl
from openpyxl.utils.cell import get_column_letter
from education_source import COUNTRY_ALIASES, COUNTRY_CODES, normalized
from import_countries import country_code, identity_columns, row_identity
from workbook_source import SHEET_NAME, column_positions


def number(cell):
    value = cell.value
    return value if cell.data_type not in ('e', 'f') and isinstance(value, (int, float)) \
        and not isinstance(value, bool) and math.isfinite(value) else None


def reporting_year(cell):
    value = cell.value
    if value in (None, '', 0):
        return None
    try:
        year = float(value)
    except (TypeError, ValueError):
        raise ValueError(f'Invalid digital metric year: {value}')
    if not math.isfinite(year) or year != int(year) or not 2000 <= year <= 2100:
        raise ValueError(f'Invalid digital metric year: {value}')
    return int(year)


def extend_digital_record(record, row, columns, catalog):
    required = {'fixed_speed_median_ookla', 'price', 'made_rec_paym', 'made_rec_paym_year',
                'benchmark_made_rec_paym_name', 'benchmark_made_rec_paym_value', 'benchmark_made_rec_paym_year'}
    if not required <= columns.keys():
        return
    metrics = {'median_speed_fixed_internet_ookla': 'fixed_speed_median_ookla',
               'price_mob_internet': 'price', 'made_rec_paym': 'made_rec_paym',
               'benchmark_made_rec_paym_value': 'benchmark_made_rec_paym_value'}
    for key, header in metrics.items():
        cell = row[columns[header]]
        value = number(cell)
        if cell.value not in (None, '') and value is None:
            raise ValueError(f'Invalid supplied digital metric: {header}')
        if value is not None and value < 0:
            raise ValueError(f'Negative supplied digital metric: {header}')
        fractional = key in ('made_rec_paym', 'benchmark_made_rec_paym_value')
        if value is not None and fractional and not 0 <= value <= 1:
            raise ValueError(f'Expected payment fraction0to1: {header}')
        group = 'benchmark_made_rec_paym' if key == 'benchmark_made_rec_paym_value' else key
        record.update({key: value, f'{group}_source_sheet': 'dig', f'{group}_source_book': record['ind_internet_source_book'],
                       f'{group}_source_cell': f'dig!{openpyxl.utils.get_column_letter(columns[header]+1)}{getattr(row[0], "row", 0)}', f'{group}_source_header': header,
                       f'{group}_source': catalog['providers'][group], f'{group}_source_url': None,
                       f'{group}_unit': catalog['units'][group], f'{group}_year': None,
                       f'{group}_number_format': cell.number_format})
    for key in ('made_rec_paym', 'benchmark_made_rec_paym'):
        year_cell = row[columns[f'{key}_year']]
        actual_year = reporting_year(year_cell)
        value_key = 'benchmark_made_rec_paym_value' if key.startswith('benchmark') else key
        if record[value_key] is not None and actual_year is None:
            raise ValueError(f'Missing supplied payment reporting year: {key}')
        record[f'{key}_year'] = actual_year
        record[f'{key}_year_source_cell'] = f'dig!{openpyxl.utils.get_column_letter(columns[f"{key}_year"]+1)}{getattr(row[0], "row", 0)}'
    benchmark_name = row[columns['benchmark_made_rec_paym_name']].value
    record['benchmark_made_rec_paym_name'] = benchmark_name.strip() if isinstance(benchmark_name, str) and benchmark_name.strip() else None
    if record['benchmark_made_rec_paym_value'] is not None and not record['benchmark_made_rec_paym_name']:
        raise ValueError('Missing payment benchmark group name')
    record.update({'data_centers_source': catalog['providers']['data_centers'],
                   'digital_metrics_source_sheet': 'dig', 'digital_metrics_profile': 'named-dig-digital-metrics',
                   'digital_metric_sources_template_sha256': catalog['templateSha256']})


def read_sheet1_digital_metrics(path, *, include_price=True):
    path = Path(path)
    before = hashlib.sha256(path.read_bytes()).hexdigest()
    catalog = json.loads(Path(__file__).with_name('digital_metric_sources.json').read_text(encoding='utf-8'))
    metrics = {
        'ind_internet': ('ind_internet', 'ind_internet_year', 100),
        'data_centers': ('datacenters', 'datacenters_year', None),
        'median_speed_fixed_internet_ookla': ('fixed_speed_median_ookla', 'fixed_speed_median_ookla_year', None),
        'fixed_speed_average_ispreview': ('fixed_speed_average_ispreview', 'fixed_speed_average_ispreview_year', None),
        'made_rec_paym': ('made_rec_paym', 'made_rec_paym_year', 1),
        'benchmark_made_rec_paym': ('benchmark_made_rec_paym_value', 'benchmark_made_rec_paym_year', 1),
    }
    if include_price:
        metrics['price_mob_internet'] = ('price', 'price_year', None)
    needed = {'datacenters_rank', 'benchmark_made_rec_paym_name',
              *(field for header, year_header, _ in metrics.values() for field in (header, year_header))}
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        rows = workbook[SHEET_NAME].iter_rows()
        headers = [str(cell.value).strip() if cell.value is not None else '' for cell in next(rows)]
        columns = column_positions(headers)
        for field in needed:
            if len(columns.get(field, ())) != 1:
                raise ValueError(f'В Sheet1 ожидается один столбец цифрового блока {field}')
        identity = identity_columns(headers)
        indices = {field: positions[0] for field, positions in columns.items() if len(positions) == 1}
        records, audit = {}, []
        for row_number, row in enumerate(rows, 2):
            names = row_identity([cell.value for cell in row], identity)
            if not any(names.values()):
                continue
            code = country_code(names, row_number)
            if code in records:
                raise ValueError(f'Повторная строка цифрового блока в Sheet1: {code}')
            record = {'digital_metrics_source_sheet': SHEET_NAME, 'digital_metrics_profile': 'named-Sheet1-digital-metrics',
                      'digital_metric_sources_template_sha256': catalog['templateSha256']}
            for metric, (header, year_header, maximum) in metrics.items():
                cell, year_cell = row[indices[header]], row[indices[year_header]]
                value, year = number(cell), reporting_year(year_cell)
                location = f'{SHEET_NAME}!{get_column_letter(indices[header]+1)}{row_number}'
                invalid = value is not None and (value < 0 or (maximum is not None and value > maximum))
                if (cell.value is not None and value is None) or invalid:
                    raise ValueError(f'Некорректное значение {location}: {code}')
                if value == 0 and year is None:
                    value = None
                if value is not None and year is None:
                    raise ValueError(f'Не указан год {header}: {code}')
                key = header if metric == 'benchmark_made_rec_paym' else metric
                if metric == 'data_centers':
                    if value is not None and value != int(value):
                        raise ValueError(f'Количество ЦОДов должно быть целым: {code}')
                    value = int(value) if value is not None else None
                record.update({key: value, f'{metric}_year': year if value is not None else None,
                               f'{metric}_source_sheet': SHEET_NAME, f'{metric}_source_book': path.name,
                               f'{metric}_source_cell': location,
                               f'{metric}_year_source_cell': f'{SHEET_NAME}!{get_column_letter(indices[year_header]+1)}{row_number}',
                               f'{metric}_source_header': header, f'{metric}_number_format': cell.number_format,
                               f'{metric}_source': catalog['providers'].get(metric),
                               f'{metric}_unit': catalog['units'].get(metric)})
            rank_cell = row[indices['datacenters_rank']]
            rank = number(rank_cell)
            if rank == 0:
                rank = None
            if rank is not None and (rank < 1 or rank != int(rank)):
                raise ValueError(f'Некорректный мировой ранг ЦОДов: {code}')
            benchmark_name = row[indices['benchmark_made_rec_paym_name']].value
            record.update({
                'ind_internet_source': 'Всемирный банк',
                'ind_internet_unit': 'percent-population',
                'ind_internet_source_url': 'https://data.worldbank.org/indicator/IT.NET.USER.ZS',
                'fixed_speed_average_ispreview_unit': 'Mbps',
                'datacenters_year': record['data_centers_year'],
                'datacenters_source_sheet': SHEET_NAME,
                'datacenters_rank': int(rank) if rank is not None else None,
                'datacenters_rank_scope': 'world',
                'datacenters_rank_source_cell': f'{SHEET_NAME}!{get_column_letter(indices["datacenters_rank"]+1)}{row_number}',
                'benchmark_made_rec_paym_name': benchmark_name.strip() if isinstance(benchmark_name, str) else None,
            })
            if record['benchmark_made_rec_paym_value'] is not None and not record['benchmark_made_rec_paym_name']:
                raise ValueError(f'Не указана группа для сравнения цифровых платежей: {code}')
            records[code] = record
            audit.append({'code': code, 'row': row_number, 'record': record})
        internet = [r['ind_internet'] for r in records.values() if r['ind_internet'] is not None]
        prices = [r['price_mob_internet'] for r in records.values() if include_price and r['price_mob_internet'] is not None]
        usa = records.get('USA', {})
        us_count = usa.get('data_centers') if usa.get('datacenters_rank') == 1 else None
        for record in records.values():
            share = record['ind_internet']
            record['ind_internet_rank'] = None if share is None else 1 + sum(value > share for value in internet)
            record['ind_internet_rank_scope'] = len(internet)
            record['datacenters_us_count'] = us_count
            if include_price:
                price = record['price_mob_internet']
                record['price_mob_internet_rank'] = None if price is None else 1 + sum(value < price for value in prices)
                record['price_mob_internet_rank_scope'] = len(prices)
    finally:
        workbook.close()
    assert hashlib.sha256(path.read_bytes()).hexdigest() == before, 'Книга изменилась во время чтения'
    return records, {'source': str(path), 'sheet': SHEET_NAME, 'sha256': before, 'workbookUnchanged': True,
                     'priceIncluded': include_price, 'rows': audit}


def read_digital_metrics(path):
    path = Path(path)
    before = hashlib.sha256(path.read_bytes()).hexdigest()
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        sheet = workbook['dig']
        rows = list(sheet.iter_rows())
        columns = {}
        for index, cell in enumerate(rows[1]):
            if cell.value is not None:
                columns.setdefault(str(cell.value).strip(), index)
        required = {'Country', 'Individuals using Internet', 'Individuals using Internet - year', 'datacenters'}
        if not required <= columns.keys():
            raise ValueError('Missing named internet/data-center headers; countries preserved')
        source_url = next((str(cell.value).strip() for cell in rows[0]
                           if str(cell.value or '').startswith('https://data.worldbank.org/indicator/IT.NET.USER.ZS')), None)
        if source_url is None:
            raise ValueError('Missing internet indicator source and percentage-unit identification')
        catalog = json.loads(Path(__file__).with_name('digital_metric_sources.json').read_text(encoding='utf-8'))
        records, audit = {}, []
        for row_number, row in enumerate(rows[2:], 3):
            code = COUNTRY_ALIASES.get(normalized(row[columns['Country']].value))
            if code is None:
                continue
            if code in records:
                raise ValueError(f'Duplicate digital metrics country: {code}')
            internet_cell = row[columns['Individuals using Internet']]
            year_cell = row[columns['Individuals using Internet - year']]
            centers_cell = row[columns['datacenters']]
            internet, year, centers = number(internet_cell), number(year_cell), number(centers_cell)
            if internet is None or not 0 <= internet <= 100 or '%' in (internet_cell.number_format or ''):
                raise ValueError(f'Invalid internet percentage points: {code}')
            if year is None or year != int(year) or not 2000 <= year <= 2100:
                raise ValueError(f'Invalid internet reporting year: {code}')
            if centers is None or centers != int(centers) or centers < 0:
                raise ValueError(f'Invalid number of data centers: {code}')
            record = {'ind_internet': internet, 'ind_internet_year': int(year),
                      'ind_internet_unit': 'percent-population', 'ind_internet_source': 'Всемирный банк',
                      'ind_internet_source_url': source_url, 'ind_internet_source_sheet': 'dig',
                      'ind_internet_source_book': path.name, 'ind_internet_source_cell': f'dig!{internet_cell.coordinate}',
                      'ind_internet_year_source_cell': f'dig!{year_cell.coordinate}',
                      'data_centers': int(centers), 'data_centers_unit': 'count', 'data_centers_year': None,
                      'datacenters_year': None, 'datacenters_source_sheet': 'dig',
                      'data_centers_source': None, 'data_centers_source_url': None,
                      'data_centers_source_sheet': 'dig', 'data_centers_source_book': path.name,
                      'data_centers_source_cell': f'dig!{centers_cell.coordinate}'}
            if 'datacenters_rank' in columns:
                rank_cell = row[columns['datacenters_rank']]
                rank = number(rank_cell)
                if rank_cell.value not in (None, '') and (rank is None or rank < 1 or rank != int(rank)):
                    raise ValueError(f'Invalid data center world rank: {code}')
                record.update({'datacenters_rank': int(rank) if rank is not None else None,
                               'datacenters_rank_scope': 'world',
                               'datacenters_rank_source_cell': (
                                   f'dig!{openpyxl.utils.get_column_letter(columns["datacenters_rank"]+1)}{row_number}')})
            extend_digital_record(record, row, columns, catalog)
            records[code] = record
            audit.append({'code': code, 'row': row_number, 'record': record})
        missing = [code for code in COUNTRY_CODES if code not in records]
        if missing:
            raise ValueError('Missing digital metrics countries: ' + ', '.join(missing))
        usa = records.get('USA', {})
        us_count = usa.get('data_centers') if usa.get('datacenters_rank') == 1 else None
        for record in records.values():
            if 'datacenters_rank' in record:
                record['datacenters_us_count'] = us_count
            record['ind_internet_rank'] = 1 + sum(other['ind_internet'] > record['ind_internet'] for other in records.values())
            record['ind_internet_rank_scope'] = len(records)
            if 'price_mob_internet' in record:
                prices = [other['price_mob_internet'] for other in records.values() if other.get('price_mob_internet') is not None]
                value = record['price_mob_internet']
                record['price_mob_internet_rank'] = None if value is None else 1 + sum(other < value for other in prices)
                record['price_mob_internet_rank_scope'] = len(prices)
    finally:
        workbook.close()
    assert hashlib.sha256(path.read_bytes()).hexdigest() == before, 'Excel changed while reading'
    return records, {'source': str(path), 'sha256': before, 'workbookUnchanged': True,
                     'units': {'internet': 'percentage points of population', 'dataCenters': 'number of centers',
                               'datacenters_rank': 'place in the world as supplied in dig',
                               'speed': 'Mbps', 'price': 'USD per1GB from user-authored template',
                               'payments': 'fraction of population15plus', 'benchmark': 'fraction of population15plus'},
                     'authoredReference': catalog,
                     'extendedCoverage': {key: sum(r.get(key) is not None for r in records.values())
                                          for key in ('median_speed_fixed_internet_ookla', 'price_mob_internet', 'made_rec_paym', 'benchmark_made_rec_paym_value')},
                     'missingPaymentCountries': [code for code,r in records.items() if 'made_rec_paym' in r and r['made_rec_paym'] is None],
                     'rankScope': f'{len(records)} countries in this application; competition ranking by unrounded values',
                     'dataCenterDateSource': 'No reporting date or source provider supplied in the requested source column',
                     'ignoredColumns': 'All other digital metrics and foreign-country source URLs are excluded', 'rows': audit}
