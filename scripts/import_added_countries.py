"""Add selected Sheet1 countries using available source values, without workbook edits."""
import argparse
from copy import deepcopy
import hashlib
import json
import math
from pathlib import Path
import re

import openpyxl


def dump(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=1, allow_nan=False) + '\n', encoding='utf-8')


def fertility_values(path):
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if 'fert' not in workbook.sheetnames:
            return {}
        rows = workbook['fert'].iter_rows(min_row=2, values_only=True)
        headers = next(rows, ())
        years = sorted(((int(year), index) for index, year in enumerate(headers)
                        if re.fullmatch(r'20\d{2}', str(year))), reverse=True)
        values = {}
        for row in rows:
            if not row or not row[0]:
                continue
            for year, index in years:
                value = row[index]
                if isinstance(value, (int, float)) and 0 < value < 20:
                    values[str(row[0]).strip().casefold()] = (value, year)
                    break
        return values
    finally:
        workbook.close()


def electricity_indicators(path):
    from import_countries import ISO3, normalize

    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if 'el' not in workbook.sheetnames:
            return {}
        rows = workbook['el'].iter_rows(min_row=2, values_only=True)
        headers = next(rows, ())
        for index, header in enumerate(headers[:-4]):
            access = re.fullmatch(r'Access to electricity,\s*(20\d{2})', str(header))
            if (access and headers[index + 1] == 'Firms experiencing electrical outages (% of firms)'
                    and headers[index + 3] == 'Electric power transmission and distribution losses (% of output)'):
                break
        else:
            return {}
        records = {}
        for row in rows:
            country, coverage, outages, outage_year, losses, loss_year = row[index - 1:index + 5]
            code = ISO3.get(normalize(country))
            if not code:
                continue
            metrics = {'el_access': (coverage, access.group(1)),
                       'el_firms': (outages, outage_year), 'el_losses': (losses, loss_year)}
            record = {}
            for field, (value, year) in metrics.items():
                if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 <= value <= 100:
                    continue
                record[field] = value
                if re.fullmatch(r'20\d{2}', str(year)):
                    record[field + '_year'] = int(year)
            records[code] = record
        return records
    finally:
        workbook.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--only', required=True, help='Comma-separated new ISO3 codes')
    parser.add_argument('--source', type=Path)
    parser.add_argument('--audit-out', type=Path, required=True)
    parser.add_argument('--available-only', action='store_true',
                        help='Import available country data without requiring resource or tourism source sheets')
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    source = args.source or root / 'data.xlsx'
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    import import_gdp as legacy
    from import_countries import build_country_list
    from selected_country_content import source_content, table_from_workbook, wb_source_values, tourism_data_key
    from tourism_source import read_tourism
    from workbook_source import read_workbook_table
    from resources_source import read_resources
    from fdi_stock_source import read_fdi_stock
    from fdi_stock_content import merge_fdi_stock
    from ratings_source import read_ratings
    from water_source import read_raw_water, read_water
    from water_content import merge_water

    listing = build_country_list(*(lambda table: (table.headers, table.rows))(read_workbook_table(source)))
    selected = set(args.only.upper().split(','))
    assert selected <= {item['code'] for item in listing}, 'Unknown country code'
    raw = table_from_workbook(source)
    wb = wb_source_values(source)
    fertility = fertility_values(source)
    resources = {} if args.available_only else read_resources(source, required_codes=())
    energy = electricity_indicators(source)
    source_issues = {}

    def available(sheet, read):
        try:
            return read()
        except (KeyError, ValueError) as error:
            source_issues[sheet] = str(error)
            return {}

    read_fdi = lambda: read_fdi_stock(source, required_codes=())[0]
    fdi = available('fdi_s', read_fdi) if args.available_only else read_fdi()
    tourism = available('tour', lambda: read_tourism(source)) if args.available_only else read_tourism(source)
    ratings = available('sov_r', lambda: read_ratings(source))
    water = available('water', lambda: read_raw_water(source, selected) if args.available_only
                      else read_water(source, required_codes=())[0])
    documents = {}
    corrections = {}
    for country in listing:
        code = country['code']
        if code not in selected:
            documents[code] = json.loads((root/f'src/data/countries/{code}.json').read_text(encoding='utf-8'))
            continue
        record = deepcopy(raw.get(country['nameImf']) or {})
        assert record.get('name_ru') == country['name'], f'Missing Sheet1 identity: {code}'
        # A missing lookup may cache zero after Excel recalculation.
        if not args.available_only:
            record = {key: value for key, value in record.items() if not tourism_data_key(key)}
            record.update(tourism.get(code) or {})
        else:
            for key, value in (tourism.get(code) or {}).items():
                if value is not None:
                    record.setdefault(key, value)
        corrected = []
        for key in list(record):
            if re.fullmatch(r'gdp_20\d{2}_(?:wb|abr)', key) and record[key] == 0:
                year = int(re.search(r'20\d{2}', key).group())
                if wb.get(country['nameImf'], {}).get(year) is None:
                    record.pop(key)
                    corrected.append(key + ': missing direct forecast')
        if record.get('res_comment') == 0:
            record.pop('res_comment')
        for key in ('landlocked_ports_general','landlocked_ports_alternative_1','landlocked_ports_alternative_2',
                    'landlocked_ports_comments_ru','port_na_comment'):
            if record.get(key) == 0:
                record.pop(key)
        if record.get('water_country') is not None:
            record['water_name_ru'] = country['name']
            corrected.append('water_name_ru: country identity')
        # Sheet1 fertility is already joined to the named World Bank source.
        name = country['nameWb'].casefold()
        if code in energy:
            indicators = energy[code]
            for key in ('el_access', 'el_firms', 'el_losses'):
                source_value = indicators.get(key)
                if source_value is None:
                    if record.get(key) == 0:
                        record.pop(key)
                        record.pop(key + '_year', None)
                    continue
                if record.get(key) is None or record.get(key) == 0:
                    record[key] = source_value
                if key + '_year' in indicators:
                    record.setdefault(key + '_year', indicators[key + '_year'])
        if ratings.get(code):
            record.update(ratings[code])
        direct = fertility.get(name)
        if record.get('fert') == 0:
            record.pop('fert')
            record.pop('fert_rate', None)
            if direct:
                record['fert'] = direct[0]
                corrected.append('fert: direct source row')
            else:
                corrected.append('fert: missing source')
        if isinstance(record.get('fert'), (int, float)):
            record['fert_rate'] = record['fert']
            if direct and math.isclose(record['fert'], direct[0]):
                record.setdefault('fert_rate_year', direct[1])
        if resources.get(code) is not None:
            record.update(resources[code])
        content = source_content(country, record, legacy)
        if fdi.get(code, {}).get('fdi_stock') is not None:
            content = merge_fdi_stock(content, fdi[code])
        if water.get(code):
            content = merge_water(content, water[code])
        content['data']['availableSourceProfile'] = 'available-source-rows'
        documents[code] = content
        corrections[code] = corrected

    # Recompute only comparable metrics present for every selected country.
    rank_columns = {**legacy.HEADER_RANKS, **legacy.ENERGY_RANKS}
    field_for_rank = {column: ('el_access' if column == 'el_rank' else column.removesuffix('_rank'))
                      for column in rank_columns.values()}
    original_documents = {code: deepcopy(document) for code, document in documents.items() if code not in selected}
    rank_changes = {}
    runs = legacy.first_paragraph_runs()
    for rank_field, field in field_for_rank.items():
        values = {code: document['data'].get(field) for code, document in documents.items()}
        if not all(isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
                   for value in values.values()):
            continue
        rank_changes[rank_field] = {}
        for code, value in values.items():
            ascending = field in {'el_firms', 'el_losses'}
            rank = 1 + sum(other < value - 1e-8 if ascending else other > value + 1e-8
                           for other in values.values())
            document = documents[code]
            document['data'][rank_field] = rank
            rank_changes[rank_field][code] = rank
            for ident, column in rank_columns.items():
                if column == rank_field:
                    document['text'][ident] = [legacy.split_rank_runs(rank, runs.get(ident, 1), len(listing))]
            if rank_field == 'fert_rank':
                document['data']['fert_rate_rank'] = rank
                document['text']['p2-fert_rate_rank'] = [[f'{rank}/{len(listing)}']]
    for document in documents.values():
        document['data']['rankTotal'] = len(listing)
        document['data']['rankScope'] = 'selected-countries'
        document['text'][legacy.RANK_LEGEND_ID] = [[f'X/{len(listing)} – ', 'рейтинг среди стран выборки']]

    allowed_data = {*rank_changes, 'fert_rate_rank', 'rankTotal', 'rankScope'}
    allowed_text = {*rank_columns, 'p2-fert_rate_rank', legacy.RANK_LEGEND_ID}
    for code, old in original_documents.items():
        def without_ranks(document):
            result = deepcopy(document)
            result['data'] = {key: value for key, value in result['data'].items() if key not in allowed_data}
            result['text'] = {key: value for key, value in result['text'].items() if key not in allowed_text}
            return result
        assert without_ranks(old) == without_ranks(documents[code]), f'Unexpected non-rank change: {code}'

    notes_path = root/'src/data/notes.json'
    notes = json.loads(notes_path.read_text(encoding='utf-8'))
    for code in selected:
        new_notes = legacy.build_notes(documents[code]['data'])
        if new_notes:
            notes[code] = new_notes
        else:
            notes.pop(code, None)
    assert hashlib.sha256(source.read_bytes()).hexdigest() == before, 'Source workbook changed'
    if args.apply:
        dump(root/'src/data/countries/list.json', listing)
        for code, document in documents.items():
            dump(root/f'src/data/countries/{code}.json', document)
        dump(notes_path, notes)
    report = {'source': str(source), 'sourceSha256': before, 'sourceUnchanged': True, 'applied': args.apply,
              'countries': [item['code'] for item in listing], 'added': sorted(selected), 'corrections': corrections,
              'recomputedRankFields': rank_changes, 'originalCountryDataAndChartsPreserved': True,
              'supplementalSourceIssues': source_issues, 'newCountries': {
                  code: {'fields': len(documents[code]['data']), 'charts': list(documents[code]['charts']),
                         'fdi': documents[code]['data'].get('fdi_stock'),
                         'gdpForecastSeries': [item['name'] for item in documents[code]['charts'].get('p1-gdp_chart', {}).get('series', [])]}
                  for code in selected}}
    dump(args.audit_out, report)
    print(json.dumps({key: report[key] for key in ('countries','added','sourceUnchanged','applied','supplementalSourceIssues','newCountries')}, ensure_ascii=False))


if __name__ == '__main__':
    main()
