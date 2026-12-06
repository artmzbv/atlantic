"""Read World Mining Data rows by country and retain global shares and ranks."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re

from source_country_scope import required_country_codes
import openpyxl
from openpyxl.utils.cell import get_column_letter

from education_source import COUNTRY_ALIASES, COUNTRY_CODES, normalized
from import_countries import COUNTRY_CODES as SELECTED_COUNTRY_CODES, country_code, identity_columns, row_identity
from workbook_source import read_workbook_table


RESOURCE_ALIASES = {**COUNTRY_ALIASES, normalized('Korea, South'): 'KOR'}
RESOURCE_LIMIT = 20
RESOURCE_FIELDS = tuple(field for index in range(1, RESOURCE_LIMIT + 1)
                        for field in (f'com_{index}', f'top_com_{index}_share', f'top_com_{index}_rank'))
RESOURCE_TYPE_FIELDS = tuple(f'top_{index}_res_type' for index in range(1, RESOURCE_LIMIT + 1))
RESOURCE_TYPES = {normalized(value): value for value in ('Крупнотоннажное', 'Малотоннажное')}


def _text(value):
    if not isinstance(value, str):
        return None
    text = value.strip().replace(chr(0x2014), '–')
    return text if text and not text.startswith('#') else None


def _number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
        return None
    return value


def _rank(value):
    number = _number(value)
    return int(number) if number is not None and number == int(number) and number > 0 else None


def _resource_type(value):
    text = _text(value)
    if text is None:
        return None
    result = RESOURCE_TYPES.get(normalized(text))
    if result is None:
        raise ValueError(f'Неизвестный тип ресурса: {text!r}')
    return result


def _type_columns(header):
    columns = {}
    for index, field in enumerate(RESOURCE_TYPE_FIELDS, 1):
        positions = [column for column, value in enumerate(header) if value == field]
        if len(positions) > 1:
            raise ValueError(f'Повторный заголовок типа ресурса: {field}')
        if positions:
            columns[index] = positions[0]
    return columns


def _compiled_blocks(header):
    starts = [next((i for i, value in enumerate(header) if value == name), None)
              for name in ('top_1_res', 'top_1_share', 'top_1_rank')]
    if any(value is None for value in starts):
        return None
    width = starts[1] - starts[0]
    if width not in (RESOURCE_LIMIT, RESOURCE_LIMIT * 2) or starts[2] - starts[1] != RESOURCE_LIMIT:
        raise ValueError(f'Неверная ширина трёх блоков ресурсов по {RESOURCE_LIMIT} колонок')
    if width == RESOURCE_LIMIT * 2:
        for index in range(1, RESOURCE_LIMIT + 1):
            position = starts[0] + (index - 1) * 2
            if list(header[position:position + 2]) != [f'top_{index}_res', f'top_{index}_res_type']:
                raise ValueError(f'Неполная пара имени и типа ресурса: {index}')
    return starts


def _row_block_offset(row, starts):
    """Распознаёт повтор первых названий перед полным рядом из 20 ресурсов."""
    names, shares, ranks = starts
    extra = len(row) - ranks - RESOURCE_LIMIT
    for shift in range(1, min(extra, RESOURCE_LIMIT - 1) + 1):
        prefix = row[names:names + shift]
        if (all(_text(value) for value in prefix)
                and prefix == row[names + shift:names + 2 * shift]
                and all(_text(value) for value in row[shares:shares + shift])
                and _number(row[shares + shift]) is not None):
            return shift
    return 0


def _raw_compiled_fallback(table, records, context, path):
    """Validate the retained AH:AP raw schema against accepted compiled triples."""
    grouped = {code: [] for code in COUNTRY_CODES}
    for row_number, row in enumerate(table[1:], 2):
        if len(row) < 42:
            continue
        code = RESOURCE_ALIASES.get(normalized(row[33]))
        name, share, rank = _text(row[35]), _number(row[41]), _rank(row[37])
        if not code or not name or share is None or not 0 < share <= 100 or rank is None:
            continue
        if _text(row[36]) != str(row[33]).strip() + name or not _text(row[39]):
            continue
        grouped[code].append({'name': name, 'commodity': _text(row[34]),
                              'sharePercent': share, 'shareFraction': share / 100, 'rankWorld': rank,
                              'production': _number(row[40]), 'productionUnit': _text(row[39]),
                              'row': row_number, 'cells': {'name': f'com!AJ{row_number}',
                              'share': f'com!AP{row_number}', 'rank': f'com!AL{row_number}',
                              'production': f'com!AO{row_number}'}})
    matched, countries = 0, set()
    for code, record in records.items():
        if record is None:
            continue
        raw = {item['name']: item for item in grouped[code]}
        for index in range(1, record['resources_selected_count'] + 1):
            item = raw.get(record.get(f'com_{index}'))
            if item and math.isclose(item['shareFraction'], record[f'top_com_{index}_share'], rel_tol=1e-12, abs_tol=1e-12) \
                    and item['rankWorld'] == record[f'top_com_{index}_rank']:
                matched += 1
                countries.add(code)
    evidence = {'matchedCompiledTriples': matched, 'matchedCompiledCountries': sorted(countries),
                'rawColumns': {'country': 'AH', 'commodity': 'AI', 'name': 'AJ', 'identity': 'AK',
                               'rank': 'AL', 'unit': 'AN', 'production': 'AO', 'sharePercent': 'AP'},
                'metadataAuthority': context['authority']}
    if matched < 10 or len(countries) < 3:
        return [], evidence
    added = []
    for code, raw in grouped.items():
        if not raw or records[code] is not None and (records[code]['resources_data_available']
                                                     or code in context['commodityCounts']):
            continue
        if len({item['name'] for item in raw}) != len(raw):
            raise ValueError(f'Повторное исходное название ресурса: {code}')
        count = RESOURCE_LIMIT
        selected = sorted(raw, key=lambda item: (-item['sharePercent'], item['rankWorld'], item['name']))[:count]
        record = {**context['metadata'], 'resources_source_sheet': 'com', 'resources_source_book': str(Path(path).resolve()),
                  'resources_selected_count': count, 'resources_source_schema': 'validated-raw-AH-AP',
                  'resources_commodity_count': len(raw), 'resources_data_available': bool(selected)}
        cells = {}
        for index in range(1, count + 1):
            item = selected[index - 1] if index <= len(selected) else None
            if item:
                item['sourceIndex'] = index
            for field, raw_key, cell_key in ((f'com_{index}', 'name', 'name'),
                                             (f'top_com_{index}_share', 'shareFraction', 'share'),
                                             (f'top_com_{index}_rank', 'rankWorld', 'rank')):
                record[field] = item[raw_key] if item else None
                cells[field] = item['cells'][cell_key] if item else None
        records[code] = record
        added.append({'code': code, 'record': record, 'cells': cells, 'selected': selected,
                      'rawCommodityCount': len(raw)})
    return added, evidence


def _read_compiled_resources(path, table, required_codes=None):
    starts = _compiled_blocks(table[0])
    typed_names = starts[1] - starts[0] == RESOURCE_LIMIT * 2
    type_columns = _type_columns(table[0])
    context = json.loads(Path(__file__).with_name('resources_source_context.json').read_text(encoding='utf-8'))
    records, rows = {code: None for code in COUNTRY_CODES}, []
    for row_number, row in enumerate(table[1:], 2):
        code = next((RESOURCE_ALIASES.get(normalized(value)) for value in row[:2]
                     if RESOURCE_ALIASES.get(normalized(value))), None)
        if code is None:
            continue
        if records[code] is not None:
            raise ValueError(f'Повторная строка ресурсов: {code}')
        count = RESOURCE_LIMIT
        selected, cells = [], {}
        record = {**context['metadata'], 'resources_source_sheet': 'com', 'resources_source_book': str(Path(path).resolve()),
                  'resources_selected_count': count, 'resources_source_schema': ('compiled-20-name-type-columns' if typed_names else 'compiled-20-column-blocks'),
                  'resources_commodity_count': context['commodityCounts'].get(code)}
        missing_seen = False
        offset = 0 if typed_names else _row_block_offset(row, starts)
        for index in range(1, count + 1):
            positions = [starts[0] + offset + (index - 1) * (2 if typed_names else 1),
                         starts[1] + offset + index - 1, starts[2] + offset + index - 1]
            name, share, rank = _text(row[positions[0]]), _number(row[positions[1]]), _rank(row[positions[2]])
            type_column = type_columns.get(index)
            resource_type = _resource_type(row[type_column]) if type_column is not None else None
            if name is None and row[positions[1]] in (None, '') and row[positions[2]] in (None, ''):
                if resource_type is not None:
                    raise ValueError(f'Тип указан без названия ресурса: {code}/{index}')
                missing_seen = True
                item = None
            else:
                if name is None or share is None or not 0 < share <= 100 or rank is None or missing_seen:
                    raise ValueError(f'Неполная исходная тройка ресурса: {code}/{index}')
                item = {'name': name, 'sharePercent': share, 'shareFraction': share / 100, 'rankWorld': rank,
                        'resourceType': resource_type,
                        'sourceIndex': index, 'row': row_number, 'cells': {
                            key: f'com!{get_column_letter(position + 1)}{row_number}'
                            for key, position in zip(('name', 'share', 'rank'), positions)}}
                selected.append(item)
            for field, raw_key, cell_key in ((f'com_{index}', 'name', 'name'),
                                             (f'top_com_{index}_share', 'shareFraction', 'share'),
                                             (f'top_com_{index}_rank', 'rankWorld', 'rank')):
                record[field] = item[raw_key] if item else None
                cells[field] = item['cells'][cell_key] if item else None
            record[f'top_{index}_res_type'] = resource_type
            cells[f'top_{index}_res_type'] = f'com!{get_column_letter(type_column + 1)}{row_number}' if type_column is not None else None
        if len({item['name'] for item in selected}) != len(selected):
            raise ValueError(f'Повторное название ресурса: {code}')
        if any(left['sharePercent'] < right['sharePercent'] for left, right in zip(selected, selected[1:])):
            raise ValueError(f'Исходные ресурсы не упорядочены по убыванию: {code}')
        record['resources_data_available'] = bool(selected)
        records[code] = record
        rows.append({'code': code, 'record': record, 'cells': cells, 'selected': selected,
                     'rawCommodityCount': record['resources_commodity_count']})
    added, fallback = _raw_compiled_fallback(table, records, context, path)
    added_codes = {row['code'] for row in added}
    rows = [row for row in rows if row['code'] not in added_codes] + added
    missing = [code for code in required_country_codes(required_codes) if records[code] is None]
    if missing:
        raise ValueError('Отсутствуют строки ресурсов: ' + ', '.join(missing))
    metadata = context['metadata']
    return records, {'sheet': 'com', 'headerRow': 1, 'schema': ('compiled-20-name-type-columns' if typed_names else 'compiled-20-column-blocks'),
                     'source': {'name': metadata['resources_source'], 'url': metadata['resources_source_url'],
                                'edition': metadata['resources_edition'], 'productionYear': metadata['resources_year']},
                     'metadataAuthority': context['authority'], 'rawFallback': fallback,
                     'rawFallbackCountries': [row['code'] for row in added],
                     'coverageCountries': len(rows), 'expectedCountries': len(COUNTRY_CODES),
                     'dataCountries': [code for code, record in records.items() if record and record['resources_data_available']],
                     'emptyCountries': [code for code, record in records.items() if record and not record['resources_data_available']],
                     'missingCountries': [code for code, record in records.items() if record is None], 'rankScope': 'world',
                     'units': 'Compiled source shares are percentages0to100; divide by100 once, without normalization.',
                     'coverageByField': {field: sum(record is not None and record.get(field) is not None for record in records.values()) for field in RESOURCE_FIELDS},
                     'resourceTypeColumns': {f'top_{index}_res_type': get_column_letter(column + 1) for index, column in type_columns.items()},
                     'coverageByResourceType': {value: sum(record.get(field) == value for record in records.values() if record for field in RESOURCE_TYPE_FIELDS)
                                                for value in RESOURCE_TYPES.values()},
                     'rows': rows}



def _read_sheet_resources(path, required_codes):
    table = read_workbook_table(path, 'Sheet1')
    headers = table.headers
    names = [key for i in range(1, RESOURCE_LIMIT + 1) for key in (f'top_{i}_res', f'top_{i}_res_type')]
    shares = [f'top_{i}_share' for i in range(1, RESOURCE_LIMIT + 1)]
    ranks = [f'top_{i}_rank' for i in range(1, RESOURCE_LIMIT + 1)]
    expected = names + shares + ranks
    start = headers.index('com') + 1 if 'com' in headers else headers.index('top_1_res')
    aliases = {'top_4_share': 'top__share', 'top_9_rank': 'top_9_share'}
    for offset, field in enumerate(expected, start):
        if offset >= len(headers) or headers[offset] not in (field, aliases.get(field)):
            raise ValueError(f'В Sheet1 не найден столбец ресурсов {field}')
    columns = dict(zip(expected, range(start, start + len(expected))))
    identity = identity_columns(headers)
    metadata = json.loads(Path(__file__).with_name('resources_source_context.json').read_text(encoding='utf-8'))['metadata']
    records = {}
    rows = []
    for row_number, row in zip(table.row_numbers, table.rows):
        identity_values = row_identity(row, identity)
        if not any(identity_values.values()):
            continue
        code = country_code(identity_values, row_number)
        if code in records:
            raise ValueError(f'Повторная строка ресурсов в Sheet1: {code}')
        record = {**metadata, 'resources_source_sheet': 'Sheet1', 'resources_source_book': str(Path(path).resolve()),
                  'resources_selected_count': RESOURCE_LIMIT, 'resources_source_schema': 'sheet1-typed-resource-blocks'}
        selected = []
        for index in range(1, RESOURCE_LIMIT + 1):
            keys = (f'top_{index}_res', f'top_{index}_res_type', f'top_{index}_share', f'top_{index}_rank')
            name, kind, share, rank = [row[columns[key]] for key in keys]
            name, kind, share, rank = _text(name), _resource_type(kind), _number(share), _rank(rank)
            if name is not None:
                if kind is None or share is None or not 0 < share <= 100 or rank is None:
                    raise ValueError(f'Неполный набор полей ресурса в Sheet1: {code}/{index}')
                selected.append({'sourceIndex': index, 'name': name, 'resourceType': kind,
                                 'shareFraction': share / 100, 'rankWorld': rank,
                                 'cells': {key: f'Sheet1!{get_column_letter(columns[field] + 1)}{row_number}'
                                           for key, field in zip(('name', 'type', 'share', 'rank'), keys)}})
            elif kind is not None or share not in (None, 0) or rank is not None:
                raise ValueError(f'Значения без названия ресурса в Sheet1: {code}/{index}')
            record.update({f'com_{index}': name, f'top_{index}_res_type': kind,
                           f'top_com_{index}_share': share / 100 if name else None,
                           f'top_com_{index}_rank': rank if name else None})
        if len({item['name'] for item in selected}) != len(selected):
            raise ValueError(f'Повторное название ресурса в Sheet1: {code}')
        record['resources_data_available'] = bool(selected)
        records[code] = record
        rows.append({'code': code, 'row': row_number, 'record': record, 'selected': selected})
    missing = [code for code in required_country_codes(required_codes, known_codes=SELECTED_COUNTRY_CODES)
               if code not in records]
    if missing:
        raise ValueError('Отсутствуют строки ресурсов в Sheet1: ' + ', '.join(missing))
    return records, {'sheet': 'Sheet1', 'headerRow': 1, 'coverageCountries': len(rows),
                     'source': metadata, 'rows': rows,
                     'dataCountries': [code for code, record in records.items() if record['resources_data_available']],
                     'emptyCountries': [code for code, record in records.items() if not record['resources_data_available']]}


def _read_resources(path, required_codes=None):
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if 'Sheet1' in workbook.sheetnames:
            return _read_sheet_resources(path, required_codes)
        if 'com' not in workbook.sheetnames:
            raise ValueError('В книге отсутствует лист com')
        table = list(workbook['com'].iter_rows(values_only=True))
        if table and _compiled_blocks(table[0]):
            return _read_compiled_resources(path, table, required_codes=required_codes)
        heading = None
        for row_number, row in enumerate(table[:30], 1):
            columns = {str(value).strip(): index for index, value in enumerate(row) if value is not None}
            production = next(((key, int(match.group(1))) for key in columns
                               if (match := re.fullmatch(r'Production\s+(20\d{2})', key))), None)
            if {'Country', 'Commodity', 'comm_ru', 'Share in %'} <= columns.keys() and production:
                heading = row_number, columns, production
                break
        if heading is None:
            raise ValueError('Не найдены исходные мировые данные добычи на листе com')
        header_row, columns, (production_header, year) = heading
        rank_column = columns.get(f'Rank {year}')
        source_url, source_label, edition = None, None, None
        for row in table[:header_row]:
            for value in row:
                text = _text(value)
                if not text:
                    continue
                if 'bmf.gv.at/' in text and '/wmd' in text:
                    source_url = text
                    source_label = 'World Mining Data'
                match = re.search(r'\bWMD\s+(20\d{2})\b', text)
                if match:
                    edition = int(match.group(1))
                    source_label = 'World Mining Data'
        grouped = {code: [] for code in COUNTRY_CODES}
        known = set()
        for row in table:
            for value in row[:2]:
                if code := RESOURCE_ALIASES.get(normalized(value)):
                    known.add(code)
        seen = set()
        for row_number, row in enumerate(table[header_row:], header_row + 1):
            code = RESOURCE_ALIASES.get(normalized(row[columns['Country']]))
            if not code:
                continue
            known.add(code)
            name = _text(row[columns['comm_ru']]) or _text(row[columns['Commodity']])
            share = _number(row[columns['Share in %']])
            if not name or share is None or not 0 < share <= 100:
                continue
            key = (code, name)
            if key in seen:
                raise ValueError(f'Повторный ресурс {name} для {code}')
            seen.add(key)
            rank = _rank(row[rank_column]) if rank_column is not None else None
            grouped[code].append({'name': name, 'commodity': _text(row[columns['Commodity']]),
                                  'sharePercent': share, 'shareFraction': share / 100, 'rankWorld': rank,
                                  'production': _number(row[columns[production_header]]),
                                  'productionUnit': _text(row[columns['unit']]) if 'unit' in columns else None,
                                  'row': row_number, 'cells': {
                                      'name': f'com!{get_column_letter(columns["comm_ru"] + 1)}{row_number}',
                                      'share': f'com!{get_column_letter(columns["Share in %"] + 1)}{row_number}',
                                      'rank': f'com!{get_column_letter(rank_column + 1)}{row_number}' if rank_column is not None else None,
                                      'production': f'com!{get_column_letter(columns[production_header] + 1)}{row_number}'}})
        records, rows = {code: None for code in COUNTRY_CODES}, []
        for code in COUNTRY_CODES:
            if code not in known:
                continue
            count = RESOURCE_LIMIT
            ranked = sorted(grouped[code], key=lambda item: (-item['sharePercent'], item['rankWorld'] or math.inf, item['name']))[:count]
            record = {'resources_source': source_label, 'resources_source_url': source_url,
                      'resources_year': year, 'resources_edition': edition, 'resources_rank_scope': 'world',
                      'resources_source_sheet': 'com', 'resources_source_book': str(Path(path).resolve()),
                      'resources_data_available': bool(ranked), 'resources_commodity_count': len(grouped[code]), 'resources_selected_count': count}
            cells = {}
            for index in range(1, count + 1):
                item = ranked[index - 1] if index <= len(ranked) else None
                for field, raw_key, cell_key in ((f'com_{index}', 'name', 'name'),
                                                 (f'top_com_{index}_share', 'shareFraction', 'share'),
                                                 (f'top_com_{index}_rank', 'rankWorld', 'rank')):
                    record[field] = item[raw_key] if item else None
                    cells[field] = item['cells'][cell_key] if item else None
            records[code] = record
            rows.append({'code': code, 'record': record, 'cells': cells, 'selected': ranked,
                         'rawCommodityCount': len(grouped[code])})
        report = {'sheet': 'com', 'headerRow': header_row,
                  'rawColumns': {key: get_column_letter(value + 1) for key, value in columns.items()
                                 if key in ('Country', 'Commodity', 'comm_ru', 'Share in %', production_header, f'Rank {year}', 'unit')},
                  'source': {'name': source_label, 'url': source_url, 'edition': edition, 'productionYear': year},
                  'units': 'Share in % is divided by 100 once; ranks are worldwide production ranks for the source year.',
                  'coverageCountries': len(rows), 'expectedCountries': len(COUNTRY_CODES),
                  'dataCountries': [code for code, record in records.items() if record and record['resources_data_available']],
                  'emptyCountries': [code for code, record in records.items() if record and not record['resources_data_available']],
                  'missingCountries': [code for code, record in records.items() if record is None],
                  'coverageByField': {field: sum(record is not None and record.get(field) is not None for record in records.values())
                                      for field in RESOURCE_FIELDS},
                  'rankScope': 'world', 'rows': rows}
        return records, report
    finally:
        workbook.close()


def read_resources(path, required_codes=None):
    return _read_resources(path, required_codes=required_codes)[0]


def audit_resources(path, required_codes=None):
    return _read_resources(path, required_codes=required_codes)[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True)
    parser.add_argument('--out', required=True)
    args = parser.parse_args()
    source, output = Path(args.source).resolve(), Path(args.out).resolve()
    if source == output:
        parser.error('Отчёт не может заменять исходную книгу')
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    report = audit_resources(source)
    after = hashlib.sha256(source.read_bytes()).hexdigest()
    report.update({'sha256Before': before, 'sha256After': after, 'sourceUnchanged': before == after})
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps({'coverageCountries': report['coverageCountries'], 'dataCountries': report['dataCountries'],
                      'emptyCountries': report['emptyCountries'], 'source': report['source'], 'sourceUnchanged': before == after}))


if __name__ == '__main__':
    main()
