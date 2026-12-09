"""Refresh saved Sheet1 values without editing data.xlsx or fetching external data."""

import argparse
from datetime import time
from functools import lru_cache
import hashlib
import json
from pathlib import Path
import re
from shutil import copyfile
from tempfile import TemporaryDirectory
from time import sleep

from openpyxl import load_workbook

import import_gdp as legacy
from agro_food_content import merge_agro_food
from agro_food_source import read_agro_food
from debt.download_debt import country_aliases, country_scope, sheet_country_code
from fdi_stock_content import merge_fdi_stock
from fdi_stock_source import read_fdi_stock
from digital_metrics_content import merge_digital_metrics
from education_source import COUNTRY_ALIASES, normalized
from fishing_content import merge_fishing
from import_countries import ISO3, normalize
from politics_content import merge_politics
from selected_country_content import (
    PUBLIC_FINANCES_FIELDS, numeric, source_content, table_from_workbook,
    wb_source_values,
)
from water_content import merge_water, valid_percent

ROOT = Path(__file__).resolve().parents[1]
GROWTH = re.compile(r'^gdp_(20\d{2})_(?:imf|wb|abr|adb)$')
IDENTITY = ('debt_iso3', 'ISO', 'name_IMF', 'name_WB', 'name_UN', 'name_ru')
COLLECTIONS = ('data', 'text', 'charts', 'tables')
IDENTITY_FIELDS = {'№', *IDENTITY}
NO_VALUE = frozenset({'no data', 'n/a', 'not available', 'н/д', '-', '–', '\u2014'})


def digest(path):
    return hashlib.sha256(path.read_bytes()).digest()


def read_identities(source):
    countries = {country['code']: country for country in country_scope()}
    workbook = load_workbook(source, read_only=True, data_only=True)
    try:
        rows = workbook['Sheet1'].iter_rows(values_only=True)
        headers = next(rows)
        columns = {key: headers.index(key) for key in IDENTITY if key in headers}
        listing, seen, countries_with_data = [], set(), set()
        for row_number, row in enumerate(rows, 2):
            values = {key: row[index] for key, index in columns.items()}
            if not any(isinstance(value, str) and value.strip() for value in values.values()):
                continue
            code = sheet_country_code(values.values())
            if not code:
                raise ValueError(f'Sheet1, строка {row_number}: страна отсутствует в словаре')
            if code in seen:
                raise ValueError(f'Sheet1, строка {row_number}: повтор страны {code}')
            seen.add(code)
            identity = {**countries[code], **{
                key: value.strip()
                for key, name in [('name', 'name_ru'), ('nameImf', 'name_IMF'), ('nameWb', 'name_WB')]
                if isinstance(value := values.get(name), str) and value.strip()
            }}
            listing.append(identity)
            for value in (*values.values(), *country_aliases(code)):
                if isinstance(value, str) and value.strip():
                    ISO3.setdefault(normalize(value), code)
                    COUNTRY_ALIASES.setdefault(normalized(value), code)
            ISO3[normalize(code)] = code
            cutoff = columns.get('debt_iso3', len(headers))
            if any(header and header not in IDENTITY_FIELDS and
                   value is not None and value != 0 and not isinstance(value, time) and
                   (not isinstance(value, str) or
                    (value.strip().casefold() not in NO_VALUE and not value.startswith('#')))
                   for header, value in zip(headers[:cutoff], row[:cutoff])):
                countries_with_data.add(code)
        return listing, countries_with_data
    finally:
        workbook.close()


def usable_values(record, forecasts):
    """Treat lookup zeros without supporting values as missing."""
    fiscal_available = all(numeric(record.get(field)) not in (None, 0) for field in ('rev', 'exp'))
    has_politics = isinstance(record.get('pol_leader'), str) and bool(record['pol_leader'].strip())
    has_gdp_growth = any(numeric(record.get(f'gdp_{year}_imf')) not in (None, 0) for year in range(2021, 2032))
    clean = {}
    for key, value in record.items():
        if isinstance(value, time) or (isinstance(value, str) and value.strip().casefold() in NO_VALUE):
            continue
        if key in PUBLIC_FINANCES_FIELDS and not fiscal_available:
            continue
        if key.startswith('pol_') and not has_politics:
            continue
        if match := GROWTH.fullmatch(key):
            if key.endswith('_imf') and not has_gdp_growth:
                continue
            if key.endswith(('_wb', '_abr', '_adb')) and value == 0 and forecasts.get(int(match[1])) is None:
                continue
        if value == 0 and (key.endswith(('_year', ' year', '_rank')) or key in
                           {'gdp_n', 'gdp_ppp', 'gdp_pc_ppp', 'fert', 'fert_rate', 'pol_territory',
                            'res', 'datacenters', 'price'}):
            continue
        if key.startswith(('off_lang_', 'local_lang_', 'eth_name_', 'rel_name_', 'news_', 'source_',
                           'pr_ru_', 'inv_pr_')) and value == 0:
            continue
        clean[key] = value
    return clean


def resource_values(record):
    resources = {}
    for index in range(1, 21):
        name = record.get(f'top_{index}_res')
        share = numeric(record.get(f'top_{index}_share'))
        if isinstance(name, str) and share is not None and 0 < share <= 100:
            resources.update({
                f'com_{index}': name,
                f'top_com_{index}_share': share / 100,
                f'top_com_{index}_rank': record.get(f'top_{index}_rank'),
            })
    if resources:
        resources.update(resources_data_available=True, resources_source_sheet='Sheet1',
                         resources_selected_count=len(resources)//3)
    return resources


DIGITAL_FIELDS = {
    'ind_internet': 'ind_internet', 'data_centers': 'datacenters',
    'median_speed_fixed_internet_ookla': 'fixed_speed_median_ookla',
    'fixed_speed_average_ispreview': 'fixed_speed_average_ispreview',
    'price_mob_internet': 'price', 'made_rec_paym': 'made_rec_paym',
    'benchmark_made_rec_paym_value': 'benchmark_made_rec_paym_value',
}


def digital_values(record, catalog):
    result = {}
    for key, header in DIGITAL_FIELDS.items():
        name = 'benchmark_made_rec_paym' if key == 'benchmark_made_rec_paym_value' else key
        year_key = name + '_year' if name == 'benchmark_made_rec_paym' else header + '_year'
        year, value = numeric(record.get(year_key)), numeric(record.get(header))
        if not year or not year.is_integer() or not 1900 <= year <= 2100 or value is None or value < 0:
            continue
        if key == 'benchmark_made_rec_paym_value' and not record.get('benchmark_made_rec_paym_name'):
            continue
        result.update({
            key: value, name + '_year': int(year), name + '_source_sheet': 'Sheet1',
            name + '_source': catalog['providers'].get(name), name + '_unit': catalog['units'].get(name),
        })
    for name in ('datacenters_year', 'datacenters_rank', 'benchmark_made_rec_paym_name'):
        if record.get(name):
            result[name] = record[name]
    return result


def apply_generated(current, identity, record):
    """Preserve prior supplemental values and apply changed generated bindings."""
    baseline = current.get('data', {})
    incoming = {key: value for key, value in record.items()
                if not external_debt_key(key)}
    effective = {**baseline, **incoming}
    current_fields = source_content(identity, baseline, legacy) if baseline else {}
    new_fields = source_content(identity, effective, legacy)
    updated = {**current, 'code': identity['code'], 'name': identity['name']}
    for collection in COLLECTIONS:
        old_generated = current_fields.get(collection, {})
        changes = {key: value for key, value in new_fields.get(collection, {}).items()
                   if old_generated.get(key) != value or (collection == 'charts' and key == 'p1-ethnic_groups_chart')}
        updated[collection] = {**current.get(collection, {}), **changes}
    return updated


def external_debt_key(key):
    return key not in PUBLIC_FINANCES_FIELDS and (
        key.startswith('debt_') or key.endswith('_debt_gdp_pct')
        or key in {'ppg_debt_to_gdp_pct', 'multilateral_gdp', 'bonds_gdp', 'top1_debt_country',
                   'top1_debt_value', 'top2_debt_country', 'top2_debt_value', 'source_ppg_url',
                   'source_gg_url', 'rating_report_year', 'rating_framework', 'isDebtZero'}
    )


def supplemental_profiles(source):
    # These readers carry units and source metadata not stored in raw display fields.
    agro, _ = read_agro_food(source)
    fdi, _ = read_fdi_stock(source, required_codes=())
    from fishing_source import read_fishing
    fish, _ = read_fishing(source, required_codes=())
    styles_path = ROOT / 'src/data/templates/template_1/layout.json'
    layout = json.loads(styles_path.read_bytes())
    styles = {element['name']: element['chart'] for sheet in layout['sheets']
              for element in sheet['elements'] if element['name'] in ('agro_chart', 'food_chart')}
    catalog = json.loads((ROOT / 'scripts/digital_metric_sources.json').read_bytes())
    return agro, fdi, fish, styles, catalog


def merge_supplements(profile, incoming, prior, supplements):
    agro, fdi, fish, styles, catalog = supplements
    code = profile['code']
    data = profile['data']
    # Preserve active chart styling when the workbook has the same source values.
    sections = {section: records[code] for section, records in agro.items()
                if code in records and any(prior.get(key) != value for key, value in records[code].items()
                                           if key not in {f'{section}_source_sheet', f'{section}_source_book'})}
    if sections:
        profile = merge_agro_food(profile, sections, styles)
    fdi_record = fdi.get(code)
    if fdi_record and any(prior.get(key) != fdi_record.get(key) for key in ('fdi_stock', 'fdi_stock_year')):
        profile = merge_fdi_stock(profile, fdi_record)
    water = ('water_country', 'water_sub_africa', 'water_world')
    year = numeric(incoming.get('water_year'))
    if year and year.is_integer() and all(valid_percent(incoming.get(key)) for key in water):
        fields = {key: incoming[key] for key in water}
        fields['water_year'] = int(year)
        if any(prior.get(key) != value for key, value in fields.items()):
            profile = merge_water(profile, {**data, **fields})
    if incoming.get('pol_leader') and any(prior.get(key) != value for key, value in incoming.items()
                                         if key.startswith('pol_')):
        profile = merge_politics(profile, {key: value for key, value in incoming.items() if key.startswith('pol_')})
    fish_record = fish.get(code)
    if fish_record and any(fish_record.get(f'fishing_{kind}_available') and
                           prior.get(f'fishing_{kind}_items') != fish_record[f'fishing_{kind}_items']
                           for kind in ('catch', 'processed')):
        profile = merge_fishing(profile, fish_record)
    digital = digital_values(incoming, catalog)
    if any(prior.get(key) != digital[key] for key in DIGITAL_FIELDS if key in digital):
        keys = (*DIGITAL_FIELDS, 'ind_internet_year', 'ind_internet_rank', 'ind_internet_rank_scope',
                'made_rec_paym_year', 'benchmark_made_rec_paym_year', 'benchmark_made_rec_paym_name',
                'price_mob_internet_rank', 'price_mob_internet_rank_scope', 'price_mob_internet_year')
        metadata = {key: None for key in keys}
        metadata.update(ind_internet_source='Всемирный банк',
                        ind_internet_source_url='https://data.worldbank.org/indicator/IT.NET.USER.ZS')
        payload = {**metadata, **data, **digital}
        profile = merge_digital_metrics(profile, payload)
    return profile


def copy_workbook_snapshot(source, snapshot):
    for attempt in range(3):
        try:
            before = digest(source)
            copyfile(source, snapshot)
            if digest(snapshot) == before == digest(source):
                return
        except (FileNotFoundError, PermissionError):
            if attempt == 2:
                raise
        if attempt < 2:
            sleep(0.25)
    raise ValueError('Книга менялась во время копирования. Дождитесь окончания сохранения и повторите команду.')


def build_profiles(source, current, destination):
    with TemporaryDirectory(prefix='atlantic-excel-') as folder:
        snapshot = Path(folder) / source.name
        copy_workbook_snapshot(source, snapshot)
        # Once the copy is verified, later saves apply to the next import.
        listing, with_data = read_identities(snapshot)
        registered = {country['code'] for country in json.loads((current / 'list.json').read_bytes())}
        records = table_from_workbook(snapshot)
        forecasts = wb_source_values(snapshot)
        supplements = supplemental_profiles(snapshot)
        # Repeated lookups all read the same authored layout during this run.
        legacy.first_paragraph_runs = lru_cache(maxsize=1)(legacy.first_paragraph_runs)
        legacy.layout_element = lru_cache(maxsize=None)(legacy.layout_element)
        legacy.chart_series_colors = lru_cache(maxsize=None)(legacy.chart_series_colors)
        destination.mkdir(parents=True, exist_ok=True)
        generated = 0
        for country in listing:
            code = country['code']
            target = destination / (code + '.json')
            existing = current / target.name
            data = json.loads(existing.read_bytes()) if code in registered and existing.is_file() else {}
            if code not in with_data:
                if data:
                    copyfile(existing, target)
                continue
            name = country['nameImf']
            incoming = usable_values(records.get(name, {}), forecasts.get(name, {}))
            incoming.update(resource_values(incoming))
            updated = apply_generated(data, country, incoming)
            updated = merge_supplements(updated, incoming, data.get('data', {}), supplements)
            target.write_text(json.dumps(updated, ensure_ascii=False, indent=1, allow_nan=False) + '\n',
                              encoding='utf-8')
            generated += 1
        if not generated:
            raise ValueError('В Sheet1 не найдено ни одной строки с данными брифа.')
        (destination / 'list.json').write_text(json.dumps(listing, ensure_ascii=False, indent=2) + '\n',
                                                encoding='utf-8')
        print(f'Excel прочитан. Обновлено профилей: {generated}, стран в списке: {len(listing)}.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=ROOT / 'data.xlsx')
    parser.add_argument('--current', type=Path, default=ROOT / 'src/data/countries')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    build_profiles(args.source, args.current, args.output)


if __name__ == '__main__':
    main()