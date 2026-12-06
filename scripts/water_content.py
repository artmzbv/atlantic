"""Build drinking-water comparisons and preserve every other country section."""
from copy import deepcopy
import math
import re


WATER_DATA_FIELDS = frozenset({'water_country', 'water_sub_africa', 'water_world', 'water_year',
    'water_world year', 'water_name_ru', 'water_unit', 'water_metric', 'water_source',
    'water_source_url', 'water_indicator_code', 'water_indicator_name', 'water_source_sheet',
    'water_source_book', 'water_source_cells'})
WATER_TEXT_FIELDS = frozenset(f'p2-water_{suffix}' for suffix in ('title', 'caption', 'info', 'source'))
WATER_CHART_ID = 'p2-water_chart'


def valid_percent(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and 0 <= value <= 100


def build_water_content(record, country_name):
    fields = ('water_country', 'water_sub_africa', 'water_world')
    if not all(valid_percent(record.get(field)) for field in fields):
        raise ValueError('Water comparison requires three original percentages from 0 to 100')
    year = record.get('water_year')
    if not isinstance(year, int) or isinstance(year, bool) or not 1900 <= year <= 2100:
        raise ValueError('Water comparison requires an explicit source year')
    labels = {'water_country': country_name, 'water_sub_africa': 'Африка\nюжнее Сахары', 'water_world': 'Мир'}
    columns = sorted(((field, record[field]) for field in fields), key=lambda item: item[1])
    keys = [field for field, _ in columns]
    country_index = keys.index('water_country')
    world_index = keys.index('water_world')
    region_index = keys.index('water_sub_africa')
    points = {str(index): '#4190CB' if index == country_index else '#4190CB99' for index in range(3)}
    caption = f'Население, использующее как минимум базовые услуги питьевого водоснабжения, %, {year} г.'
    chart = {'categories': [labels[field] for field in keys],
             'series': [{'name': 'Доступ к питьевой воде', 'values': [value / 100 for _, value in columns],
                         'format': '0%', 'points': points}],
             'categoryKeys': keys, 'countryCategoryIndex': country_index,
             'benchmarkCategoryIndex': world_index, 'benchmarkScope': 'world',
             'regionalBenchmarkCategoryIndex': region_index, 'regionalBenchmarkScope': 'sub-saharan-africa',
             'sourceValuesPercent': [value for _, value in columns], 'sourceUnit': 'percent-population',
             'valueScale': .01, 'sourceYear': year, 'labelNumFmt': '0%',
             'sourceUrl': record.get('water_source_url'), 'indicatorCode': record.get('water_indicator_code'),
             'nativeTitle': caption}
    source = [['Источник: ', {'t': record.get('water_source', 'Всемирный банк'), 'href': record.get('water_source_url')}]]
    text = {'p2-water_title': [['Доступ к воде']], 'p2-water_caption': [[caption]],
            'p2-water_info': [[caption]], 'p2-water_source': source}
    return chart, text


def outside_water(country):
    result = dict(country)
    result['data'] = {key: value for key, value in country.get('data', {}).items() if key not in WATER_DATA_FIELDS}
    result['text'] = {key: value for key, value in country.get('text', {}).items() if key not in WATER_TEXT_FIELDS}
    result['charts'] = {key: value for key, value in country.get('charts', {}).items() if key != WATER_CHART_ID}
    return result


def merge_water(current, record):
    result = deepcopy(current)
    result.setdefault('data', {}).update({key: value for key, value in record.items() if key in WATER_DATA_FIELDS})
    result['data']['water_name_ru'] = current['name']
    chart, text = build_water_content(record, current['name'])
    result.setdefault('charts', {})[WATER_CHART_ID] = chart
    result.setdefault('text', {}).update(text)
    assert outside_water(current) == outside_water(result), 'Unexpected non-water change'
    return result


def preserve_water(fresh, current):
    """Keep validated water and its comments through an unrelated full rebuild."""
    result = deepcopy(fresh)
    predicates = {'data': lambda key: key == 'water' or key.startswith('water_'),
                  'text': lambda key: re.sub(r'^p\d+-', '', key).startswith('water_'),
                  'charts': lambda key: key == WATER_CHART_ID}
    for collection, matches in predicates.items():
        result[collection] = {key: value for key, value in result.get(collection, {}).items() if not matches(key)}
        result[collection].update({key: deepcopy(value) for key, value in current.get(collection, {}).items() if matches(key)})
    return result


def run_water_import(legacy, only=None):
    import hashlib
    import json
    from pathlib import Path
    from water_source import read_water

    source = Path(legacy.SOURCE)
    listing = json.loads(Path(legacy.LIST).read_text(encoding='utf-8'))
    selected = {code.strip().upper() for code in only.split(',')} if only else None
    required = tuple(country['code'] for country in listing if not selected or country['code'] in selected)
    records, audit = read_water(source, required_codes=required)
    prepared = []
    for country in listing:
        code = country['code']
        if selected and code not in selected:
            continue
        path = Path(legacy.COUNTRIES_DIR) / f'{code}.json'
        before = path.read_bytes()
        result = merge_water(json.loads(before), records[code])
        prepared.append((code, path, before, result))
    assert hashlib.sha256(source.read_bytes()).hexdigest() == audit['sourceSha256'], 'Water source changed before writing'
    for code, path, before, result in prepared:
        assert path.read_bytes() == before, f'Concurrent country change: {code}'
        path.write_text(json.dumps(result, ensure_ascii=False, indent=1, allow_nan=False) + '\n', encoding='utf-8')
    assert hashlib.sha256(source.read_bytes()).hexdigest() == audit['sourceSha256'], 'Water source changed'
    print(f'Записано стран: {len(prepared)} – ' + ', '.join(row[0] for row in prepared))
    return audit
