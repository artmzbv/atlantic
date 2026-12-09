"""Импорт текущей выборки Sheet1 без наследования данных прежних стран."""

import datetime
import decimal
import json
import math
import os
import re
import openpyxl
from pathlib import Path
from urllib.parse import urlparse

from workbook_source import clean_cell_value, read_workbook_table
from source_annotations import annotation_fields, annotation_text
from economy_source import INDUSTRY_COMPONENTS


from import_countries import COUNTRY_CODES, country_code, identity_columns, row_identity

RANK_TOTAL = len(COUNTRY_CODES)
GDP_WORLD_RANK_METRICS = ('gdp_n', 'gdp_ppp', 'gdp_pc_ppp')
RU_TRADE_CARD_FIELDS = frozenset({
    'ru_trade_share', 'ru_trade_share_year', 'ru_trade_share_rank',
    'ru_import_share', 'ru_import_share_rank',
    'ru_export_share', 'ru_export_share_rank',
    'good_from_russia', 'good_from_russia_share', 'good_from_russia_rank',
})
INVESTMENT_PROJECT_FIELDS = tuple(
    f'inv_pr_{index}{suffix}' for index in range(1, 7) for suffix in ('', '_link')
)
ENERGY_FUELS = frozenset({
    'Газ', 'Уголь', 'Нефтепродукты и прочее ископаемое топливо', 'Ветроэнергетика',
    'Биоэнергетика', 'Солнечная энергетика', 'Гидроэнергетика', 'Атомная энергетика',
    'Прочие возобновляемые источники',
})


def clean_record(record):
    result = {}
    for name, value in record.items():
        value = clean_cell_value(value)
        if value is None or not name:
            continue
        if isinstance(value, (datetime.date, datetime.datetime)):
            value = value.isoformat()
        elif isinstance(value, decimal.Decimal):
            value = float(value)
        result[name] = value

    # Старые lookup-формулы возвращают 0 при отсутствии новой страны в источнике.
    if not any(result.get(f'name_{index}_processed') for index in range(1, 4)):
        for key in ('value_1_processed', 'value_2_processed', 'value_3_processed', 'value_4_others'):
            if result.get(key) == 0:
                result.pop(key, None)
    if result.get('тыс_км') == 0:
        result.pop('тыс_км', None)
        result.pop('тыс_км_rank', None)
    if 'water_country' not in result:
        result.pop('water_name_ru', None)
    return result


def wb_source_values(path):
    """Читает подписи WB и исходные значения для проверки пустых lookup-нулей."""
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        sheet = next((name for name in ('gdp_g', 'gdp_g_imf') if name in workbook.sheetnames), None)
        if sheet is None:
            return {}
        rows = workbook[sheet].iter_rows(values_only=True)
        next(rows, None)
        headers = next(rows, ())
        columns = {int(match.group(1)): index for index, header in enumerate(headers)
                   if (match := re.fullmatch(r'(20\d{2})_wb', str(header).strip(), re.I))}
        return {str(row[0]).strip(): {year: numeric(row[index]) if index < len(row) else None
                                     for year, index in columns.items()}
                for row in rows if row and row[0]}
    finally:
        workbook.close()


def normalize_wb(record, source):
    """Новые WB-имена имеют приоритет; старые abr принимаются как алиасы."""
    record = dict(record)
    for year in range(2026, 2032):
        key, alias = f'gdp_{year}_wb', f'gdp_{year}_abr'
        if key in record:
            continue
        value = numeric(record.get(alias))
        reference = source.get(year)
        if value is not None and reference is not None and abs(value - reference) < 1e-8:
            record[key] = value
    return record


POPULATION_YEARS = ('2000', '2025', '2050')
POPULATION_FIELDS = (
    *(prefix + year for prefix in ('pop_0-15_', 'pop_15-59_', 'pop_60+_', 'median_')
      for year in POPULATION_YEARS),
    'pop_2050', 'tfr_2050', 'urb_2025',
)


def population_fertility(record):
    # Снимок показателей Sheet1 для слайда населения до импорта раздела здравоохранения.
    rate = numeric(record.get('fert_rate'))
    year = education_year(record.get('fert_rate_year'))
    return {
        'population_fert_rate': rate if rate is not None and rate > 0 and year else 0,
        'population_fert_rate_year': year or 0,
    }


def population_sheet_records(path):
    table = read_workbook_table(path, 'Sheet1')
    identity = identity_columns(table.headers)
    fields = {key: table.headers.index(key) for key in (*POPULATION_FIELDS, 'fert_rate', 'fert_rate_year')
              if key in table.headers}
    records = {}
    for row_number, row in zip(table.row_numbers, table.rows):
        names = row_identity(row, identity)
        if not any(names.values()):
            continue
        code = country_code(names, row_number)
        if code in records:
            raise ValueError(f'Sheet1, строка {row_number} – повторная строка для {code}')
        values = {key: numeric(row[index]) for key, index in fields.items()}
        record = {}
        for key in POPULATION_FIELDS:
            value = values.get(key)
            limit = 100 if key == 'urb_2025' else math.inf
            record[key] = value if value is not None and 0 <= value <= limit else None
        record.update(population_fertility(values))
        records[code] = record
    return records


def investment_project_rows(path):
    """Читает проекты и ссылки из первичного листа по заголовкам."""
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if 'inv_pr' not in workbook.sheetnames:
            return {}
        rows = workbook['inv_pr'].iter_rows(values_only=True)
        headers = next((row for _, row in zip(range(30), rows) if 'inv_pr_1' in row), ())
        columns = {field: headers.index(field) for field in INVESTMENT_PROJECT_FIELDS if field in headers}
        if not columns:
            return {}
        # Старый лист оставлял заголовок шестой ссылки пустым рядом со ссылкой 5.
        if {'inv_pr_6', 'inv_pr_5_link'} <= columns.keys() and 'inv_pr_6_link' not in columns:
            adjacent = columns['inv_pr_5_link'] + 1
            if adjacent < len(headers) and not headers[adjacent]:
                columns['inv_pr_6_link'] = adjacent
        result = {}
        for row in rows:
            country = clean_cell_value(row[0])
            if not country:
                continue
            projects = {}
            for field, index in columns.items():
                value = clean_cell_value(row[index])
                if not isinstance(value, str):
                    continue
                if field.endswith('_link') and not investment_project_url(value):
                    continue
                projects[field] = value
            if 'inv_pr_6' not in projects:
                projects.pop('inv_pr_6_link', None)
            result[str(country).casefold()] = projects
        return result
    finally:
        workbook.close()


def investment_project_values(rows, record):
    for field in ('name_ru', 'name_WB', 'name_IMF'):
        name = str(record.get(field) or '').strip().casefold()
        if name in rows:
            return rows[name]
    return None


def same_gdp_amount(left, right):
    left, right = numeric(left), numeric(right)
    return left is not None and right is not None and math.isclose(left, right, rel_tol=1e-12)


PUBLIC_FINANCES_FIELDS = ('rev', 'rev_av', 'rev_$_bln', 'exp', 'exp_av', 'exp_$_mln',
                          'def', 'def_av', 'def_$_mln', 'debt', 'debt_av', 'debt_$_bln')
PUBLIC_FINANCES_ALIASES = {'exp_$_bln': 'exp_$_mln', 'def_$_bln': 'def_$_mln', 'debt_$_mln': 'debt_$_bln'}


def public_finances_columns(headers):
    normalized = [PUBLIC_FINANCES_ALIASES.get(header, header) for header in headers]
    if 'fisc' in headers:
        start = headers.index('fisc') + 1
        columns = {}
        for index in range(start, len(normalized)):
            field = normalized[index]
            if field not in PUBLIC_FINANCES_FIELDS:
                break
            if field in columns:
                raise ValueError(f'Sheet1: повтор поля госфинансов {field}')
            columns[field] = index
        return columns
    return {field: normalized.index(field) for field in PUBLIC_FINANCES_FIELDS if normalized.count(field) == 1}


HISTORY_FIELDS = tuple(f'hist_{kind}_{index}' for index in range(1, 16) for kind in ('year', 'text'))


def history_lines(record):
    lines = []
    for index in range(1, 16):
        year = record.get(f'hist_year_{index}')
        text = record.get(f'hist_text_{index}')
        if isinstance(year, (int, float)) and not isinstance(year, bool) and year and float(year).is_integer():
            year = str(int(year))
        if not isinstance(year, str) or not year.strip() or year.strip() == '0':
            continue
        if not isinstance(text, str) or not text.strip() or text.strip() == '0':
            continue
        lines.append(f'{year.strip()} – {text.strip()}'.replace('\u2014', '–'))
    return lines


DIGITAL_PLATFORM_FIELDS = tuple(
    f'{field}_{index}' for index in range(1, 5) for field in ('sphere', 'platform', 'status')
)


def digital_platform_values(row, start, source_column):
    def text(index):
        value = row[index]
        return value.replace('\u2014', '–') if isinstance(value, str) and value != '0' else ''

    cells = [[text(index + column) for column in range(3)] for index in range(start, start + 12, 3)]
    return {'digital_platforms_table': {'cells': cells, 'byRow': True},
            'digital_platforms_source': [[text(source_column) if source_column is not None else '']]}


def table_from_workbook(path):
    table = read_workbook_table(path, 'Sheet1')
    wb_values = wb_source_values(path)
    investment_projects = investment_project_rows(path)
    keys = []
    seen = set()
    for index, name in enumerate(table.headers):
        key = str(name).strip() if name is not None else ''
        if key in seen and '_name_' in key:
            key = key.replace('_name_', '_value_')
        seen.add(key)
        if key == 'year' and index:
            key = f'{keys[index - 1]} year'
        keys.append(key)
    fiscal_columns = public_finances_columns(keys)
    has_history = any(key in seen for key in HISTORY_FIELDS)
    platforms = next((index for index, key in enumerate(keys) if key == 'sphere_1'
                      and tuple(keys[index:index + len(DIGITAL_PLATFORM_FIELDS)]) == DIGITAL_PLATFORM_FIELDS), None)
    platforms_source = (platforms + len(DIGITAL_PLATFORM_FIELDS) if platforms is not None else None)
    if platforms_source is not None and keys[platforms_source:platforms_source + 1] != ['Источник на слайде']:
        platforms_source = None
    result = {}
    for row in table.rows:
        record = clean_record({key: value for key, value in zip(keys, row) if key not in PUBLIC_FINANCES_ALIASES} |
                              {field: row[index] for field, index in fiscal_columns.items()})
        name = record.get('name_IMF')
        if not name:
            continue
        if has_history:
            record['history'] = history_lines(record)
        if platforms is not None:
            record.update(digital_platform_values(row, platforms, platforms_source))
        # Alias нужен старым builder-функциям; исходный gdp_2022 тоже сохранён.
        if 'gdp_2022_imf' not in record and 'gdp_2022' in record:
            record['gdp_2022_imf'] = record['gdp_2022']
        record.update(population_fertility(record))
        for metric in GDP_WORLD_RANK_METRICS:
            rank = numeric(record.get(f'{metric}_rank'))
            if rank is not None and rank > 0 and rank.is_integer():
                record[f'{metric}_world_rank'] = int(rank)
        projects = investment_project_values(investment_projects, record)
        if projects is not None:
            # На листе Sheet1 ссылки могут сместиться после добавления inv_pr_6.
            for field in INVESTMENT_PROJECT_FIELDS:
                record.pop(field, None)
            record.update(projects)
        result[str(name).strip()] = normalize_wb(record, wb_values.get(str(name).strip(), {}))
    return result


def numeric(value):
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def has(record, *columns):
    return any(column in record and record[column] is not None and record[column] != '' for column in columns)


ADB_FORECAST_COUNTRIES = frozenset({'BRN', 'IDN', 'KOR', 'SGP'})


def forecast_info(code):
    if code in ADB_FORECAST_COUNTRIES:
        return {'provider': 'asian-development-bank', 'edition': '2026-09',
                'short': 'АБР', 'date': 'сентябрь 2026 г.', 'name': 'Азиатского банка развития'}
    return {'provider': 'world-bank', 'edition': '2026-06',
            'short': 'ВБ', 'date': 'июнь 2026 г.', 'name': 'Всемирного банка'}


def build_current_gdp(record, name, code=None):
    years = range(2021, 2032)
    values = [numeric(record.get(f'gdp_{year}_imf')) for year in years]
    if all(value is None for value in values):
        return None
    series = [{'name': f'{name}, МВФ', 'values': values, 'kind': 'line', 'color': '#4190CB'}]
    info = forecast_info(code)
    forecast = [numeric(record.get(f'gdp_{year}_adb', record.get(f'gdp_{year}_wb')))
                if year >= 2026 and info['provider'] == 'asian-development-bank'
                else numeric(record.get(f'gdp_{year}_wb')) if year >= 2026 else None for year in years]
    if any(value is not None for value in forecast):
        forecast[4] = numeric(record.get('gdp_2025_imf'))
        series.insert(0, {'name': f"{name},\n{info['short']}, {info['date']}", 'values': forecast,
                          'kind': 'line', 'color': '#C0DAEE', 'anchorYear': 2025,
                          'forecastProvider': info['provider'], 'forecastEdition': info['edition']})
    world = [numeric(record.get(f'gdp_{year}_imf_world')) for year in years]
    if any(value is not None for value in world):
        series.append({'name': 'Мир, МВФ', 'values': world, 'kind': 'line', 'color': '#112C3F'})
    # Пропуски мирового ряда сохраняются; другие региональные данные его не заменяют.
    return {'categories': [str(year) for year in years], 'series': series, 'valAuto': False}


def visible_text(value):
    if isinstance(value, list):
        return ''.join(visible_text(item) for item in value)
    if isinstance(value, dict):
        return visible_text(value.get('runs', value.get('t', '')))
    return '' if value is None else str(value)


def build_current_population(record):
    """Исходные возрастные группы заданы в тысячах человек, возраст – в годах."""
    years = POPULATION_YEARS
    groups = (
        ('Люди до 15 лет', 'pop_0-15_{year}', '#4190CB'),
        ('Люди в возрасте 15–59 лет', 'pop_15-59_{year}', '#80B5DC'),
        ('Люди старше 60 лет', 'pop_60+_{year}', '#C0DAEE'),
    )
    series = []
    for name, column, color in groups:
        values = [numeric(record.get(column.format(year=year))) for year in years]
        if all(value is None for value in values):
            return None
        series.append({'name': name, 'values': values, 'color': color, 'kind': 'bar'})
    series.append({'name': 'Медианный возраст, лет (пр. ось)',
                   'values': [numeric(record.get(f'median_{year}')) for year in years],
                   'kind': 'line', 'axis': 'secondary', 'color': '#112C3F'})
    return {'categories': list(years), 'series': series, 'valAuto': True,
            'valNumFmt': '#,##0.0', 'labelNumFmt': '#,##0.0,'}


def population_subtitle(chart):
    neutral = 'Численность и возрастная структура'
    years = [str(value) for value in chart.get('categories', [])]
    groups = [series for series in chart.get('series', [])
              if series.get('axis') != 'secondary' and series.get('kind') != 'line'][:3]
    if '2025' not in years or '2050' not in years or len(groups) != 3:
        return neutral
    totals = []
    for year in ('2025', '2050'):
        index = years.index(year)
        values = [numeric(series.get('values', [])[index]) if index < len(series.get('values', [])) else None
                  for series in groups]
        if any(value is None or value < 0 for value in values):
            return neutral
        totals.append(sum(values))
    if math.isclose(totals[0], totals[1], rel_tol=1e-10, abs_tol=1e-10):
        return neutral
    return 'Население будет расти' if totals[1] > totals[0] else 'Население будет падать'


def population_content(record, legacy):
    chart = build_current_population(record)
    if not chart:
        return {}, {}
    totals = [sum(value or 0 for value in values) for values in zip(
        *(series['values'] for series in chart['series'][:3]))]
    step = legacy.axis_step(max(totals) * 1.05, legacy.POPULATION_AXIS_TICKS)
    if step:
        chart['valUnit'] = step
    return {legacy.POPULATION_CHART_ID: chart}, {
        legacy.POPULATION_UNIT_ID: [['млн чел.']],
        'p2-pop_subtitle': [[population_subtitle(chart)]],
        'p2-pop_source': [['Слева – млн человек, справа – лет. 2050 г. – прогноз.']],
    }


def run_population_import(legacy, only=None):
    with open(legacy.LIST, encoding='utf-8') as stream:
        listing = json.load(stream)
    selected = {code.strip().upper() for code in only.split(',')} if only else {row['code'] for row in listing}
    records = population_sheet_records(legacy.SOURCE)
    missing = selected - (records.keys() & {country['code'] for country in listing})
    if missing:
        raise ValueError('На листе Sheet1 или в списке стран отсутствуют ' + ', '.join(sorted(missing)))
    updates = []
    for country in listing:
        code = country['code']
        if code not in selected:
            continue
        path = Path(legacy.COUNTRIES_DIR) / f'{code}.json'
        current = json.loads(path.read_text(encoding='utf-8'))
        record = records[code]
        chart, text = population_content(record, legacy)
        if not chart:
            raise ValueError(f'На листе Sheet1 нет возрастных групп для {code}')
        data = {**current['data'], **{key: value for key, value in record.items() if value is not None}}
        data.pop('pop_2025', None)
        for key, value in record.items():
            if value is None:
                data.pop(key, None)
        result = {**current, 'data': data, 'text': {**current['text'], **text},
                  'charts': {**current['charts'], **chart}}
        if result != current:
            updates.append((code, path, json.dumps(result, ensure_ascii=False, indent=1, allow_nan=False)))
    for code, path, payload in updates:
        temporary = path.with_suffix('.json.tmp')
        temporary.write_text(payload, encoding='utf-8')
        temporary.replace(path)
    print(f'Обновлено стран: {len(updates)} – ' + ', '.join(code for code, _, _ in updates))


EDUCATION_METRICS = (
    ('school_enrollment_primary', 'primary_world', 'primary_sub_saharan_africa', 'TextBox 3843'),
    ('school_enrollment_secondary', 'secondary_world', 'secondary_sub_saharan_africa', 'TextBox 3839'),
    ('school_enrollment_tertiary', 'tertiary_world', 'tertiary_sub_saharan_africa', 'tertiary_sub_saharan_africa_caption'),
    ('gov_exp_on_edu_%_gdp', 'gov_world', 'gov_sub_saharan_africa', 'gov_sub_saharan_africa_caption'),
)


def education_year(value):
    number = numeric(value)
    return int(number) if number is not None and number == int(number) and 1900 <= number <= 2100 else None


def education_percent(value):
    number = numeric(value)
    if number is None or number < 0:
        return ''
    return f'{number:.1f}'.rstrip('0').rstrip('.').replace('.', ',') + '%'


def build_current_education(record):
    text = {'p2-edu_subtitle': [['Валовой коэффициент охвата*']]}
    for field, world, slot, caption in EDUCATION_METRICS:
        year = education_year(record.get(field + '_year'))
        value = numeric(record.get(field))
        if value == 0 and year is None:
            value = None
        display = education_percent(value)
        text['p2-' + field] = [[display + (' ВВП' if display and field.startswith('gov_') else '')]]
        text['p2-' + field + '_year'] = [[f'{year} г.' if display and year else '']]
        benchmark = education_percent(record.get(world)) if record.get('education_benchmark_scope') == 'world' else ''
        benchmark_year = education_year(record.get(world + '_year'))
        text['p2-' + slot] = [[benchmark]]
        text['p2-' + caption] = [[f"Мир{f', {benchmark_year} г.' if benchmark_year else ''}" if benchmark else '']]
    provider = record.get('edu_source')
    provider = provider.strip() if isinstance(provider, str) else ''
    text['p2-edu_source'] = [[f'Источник: {provider}' if provider else '']]
    text['p2-edu_explanation'] = [['Валовой охват учитывает учащихся всех возрастов и может превышать 100%.'
                                  + (f' Источник: {provider}.' if provider else '')]]
    return text


def build_current_tourism(record, legacy):
    """Доли турпотока сохраняют исходные значения, пропуски не становятся нулями."""
    slices = []
    for number in [1, 2, 3, 4, 5, 'rest']:
        name = record.get(f'inbound_arrivals_country_{number}')
        share = numeric(record.get(f'inbound_arrivals_country_{number}_percent'))
        if isinstance(name, str) and name.strip() and share is not None and 0 < share <= 1:
            slices.append((name.strip(), share))
    chart = {'categories': [name for name, _ in slices],
             'series': [{'name': 'Въездные туристические прибытия', 'format': '0%',
                         'values': [share for _, share in slices]}]} if slices else None
    year = education_year(record.get('inbound_arrivals_year', record.get('tourism_year')))
    if chart:
        chart['nativeTitle'] = f"Въездные прибытия, доля в %{f', {year} г.' if year else ''}"
    provider = record.get('tourism_source')
    provider = provider.strip() if isinstance(provider, str) else ''
    note = f'Источник: {provider}.' if provider else ''
    if slices and abs(sum(share for _, share in slices) - 1) > 1e-8:
        note += ' Сумма долей может отличаться от 100% из-за округления.'
    text = {
        'p2-inbound_arrivals_title': [['Откуда приезжают туристы' if slices else '']],
        'p2-tourism_info': [[f"Въездные прибытия, доля в %{f', {year} г.' if year else ''}" if slices else '']],
        'p2-tourism_note': [[note.strip()]],
        'p2-total_visitors_mln': [['']],
    }
    if numeric(record.get('total_visitors_mln')) is not None:
        text.update(legacy.build_tourism_total(record) or {})
    for field, ids in legacy.TOURISM_KPI.items():
        value = numeric(record.get(field))
        text[ids['value']] = [[legacy.format_tourism_share(value) if value is not None else '']]
        metric_year = education_year(record.get(field + '_year'))
        text[ids['year']] = [[f'{metric_year} г.' if value is not None and metric_year else '']]
        text[ids['average']] = [['']]
        text[ids['caption']] = [['']]
    text['p2-TextBox 3996'] = [['Прямой вклад туризма в занятость, % общей занятости']]
    return chart, text


HEALTH_METRICS = (
    ('h_spend_sh_gdp', 'h_spend_year', 1, '%'),
    ('fert_rate', 'fert_rate_year', 1, ''),
    ('inf_mort', 'inf_mort_year', 1, ''),
    ('basic_sanit', 'basic_sanit_year', 0, '%'),
    ('out_pocket_exp', 'out_pocket_exp_year', 0, '%'),
    ('beds_per_10000', 'beds_per_10000_year', 1, ''),
)


def health_number(value, digits=1):
    number = numeric(value)
    if number is None or number < 0:
        return ''
    rounded = decimal.Decimal(str(number)).quantize(decimal.Decimal(1).scaleb(-digits),
                                                   rounding=decimal.ROUND_HALF_UP)
    result = f'{rounded:.{digits}f}'
    if digits:
        result = result.rstrip('0').rstrip('.')
    return result.replace('.', ',')


def build_current_health(record):
    text = {}
    for field, year_field, digits, suffix in HEALTH_METRICS:
        display = health_number(record.get(field), digits)
        year = education_year(record.get(year_field))
        text['p2-' + field] = [[display + suffix if display else '']]
        text['p2-' + year_field] = [[f'{year} г.' if display and year else '']]
        rank = numeric(record.get(field + '_rank'))
        rank_scope = record.get(field + '_rank_scope', RANK_TOTAL)
        text['p2-' + field + '_rank'] = [[f'{int(rank)}/{rank_scope}'
                                        if display and rank is not None and rank == int(rank) and 1 <= rank <= rank_scope else '']]
    text['p2-health_source'] = [['']]
    for metric, label in [('h_life_exp', 'Ожидаемая продолжительность активной жизни, лет'),
                          ('inf_mort_5', 'Смертность до 5 лет (на 1 000 живорождений)')]:
        field = f'{metric}_value'
        if field not in record:
            continue
        value = health_number(record[field])
        year = education_year(record.get(f'{metric}_year'))
        text[f'p2-{field}'] = [[value]]
        text[f'p2-{metric}_year'] = [[f'{year} г.' if year else '']]
        text[f'p2-{metric}_caption'] = [[label + (f', {year} г.' if year else '')]]
    fertility = health_number(record.get('fert_rate'))
    text['p1-fert'] = [[fertility]]
    text['p1-fert_rank'] = text['p2-fert_rate_rank']
    return text


def build_current_trade(record, legacy):
    charts, text = {}, {}
    if not any(record.get(f'{side}_c1') for side in ('import', 'export')):
        return charts, text
    palette = legacy.chart_series_colors('p1-import_chart')
    default_palette = ['#112C3F', '#4190CB', '#80B5DC', '#C0DAEE', '#B3C5CE']
    partner_palette = list(palette[:5])
    partner_palette += default_palette[len(partner_palette):]
    colors = legacy.trade_partner_colors(record, partner_palette)
    others_color = palette[-1] if len(palette) >= 6 else '#D9D9D9'
    for side, (chart_id, totals_id) in legacy.TRADE_CHARTS.items():
        valid = all(isinstance(record.get(f'{side}_c{i}'), str)
                    and numeric(record.get(f'{side}_c{i}_total')) is not None
                    and all(numeric(record.get(f'{side}_c{i}_{suffix}')) is not None
                            for suffix in ('p1', 'p2', 'p3', 'p4', 'p5', 'other')) for i in range(1, 11))
        if not valid:
            continue
        chart, numbers = legacy.build_trade_flow(
            record, side, colors, others_color, legacy.TRADE_FLOW_PARTNERS + 1, share_precision=None
        )
        if not chart:
            continue
        year = education_year(record.get(f'{side}_date'))
        label = 'Импорт' if side == 'import' else 'Экспорт'
        caption = f"{label}{f', {year} г.' if year else ''}"
        chart['nativeTitle'] = caption
        charts[chart_id] = chart
        text[totals_id] = numbers
        text['p1-import_info' if side == 'import' else 'p1-export_title'] = [[caption]]
        source = record.get(f'{side}_source')
        text[f'p1-{side}_source'] = [[f'Источник: {source}' if source else '']]
        text[f'p1-{side}_unit'] = [['млн долл. США']]
    if charts:
        text.update(legacy.build_trade_subtitles(record))
        fallback = legacy.TRADE_SUBTITLE_FALLBACK.get('p1-export_subtitle', 'p1-TextBox 3613')
        if fallback in text:
            text['p1-export_subtitle'] = text[fallback]
        elif 'p1-export_subtitle' in text:
            text[fallback] = text['p1-export_subtitle']
        sources = list(dict.fromkeys(record.get(f'{side}_source') for side in ('import', 'export')
                                    if record.get(f'{side}_source')))
        source = '; '.join(sources)
        text['p1-import_source'] = [[(f'Источник: {source}. ' if source else '')
                                   + 'Объёмы товарных групп – млн долл. США; доли партнеров – %.']]
        text['p1-trade_unit'] = [['Объём товарной группы, млн долл. США']]
        has_remainder = any(isinstance(record.get(f'{side}_c{i}'), str)
                            and any(marker in record[f'{side}_c{i}'] for marker in (' без ', '(без ', '(остаток)'))
                            for side in ('import', 'export') for i in range(1, 11))
        text['p1-TextBox 3671'] = [['Из групп исключены товары, показанные отдельно.' if has_remainder else '']]
    return charts, text


def build_current_ru_trade(record, legacy):
    charts, text = {}, {}
    for chart_id, columns in legacy.RU_TRADE.items():
        items = []
        for index in range(1, legacy.RU_TRADE_COUNT + 1):
            name = record.get(columns['name'].format(number=index))
            value = numeric(record.get(columns['value'].format(number=index)))
            if isinstance(name, str) and name.strip() and value is not None and value > 0:
                items.append((name.strip(), value))
        if not items:
            continue
        chart, _ = legacy.build_ru_trade(record, columns)
        if not chart:
            continue
        items.sort(key=lambda item: (item[0] not in legacy.RU_TRADE_OTHERS, item[1]))
        top = max(value for _, value in items)
        scale, unit = (1, 'млн долл. США') if top >= 3 else (1000, 'тыс. долл. США') if top >= .003 else (1e6, 'долл. США')
        values = [value * scale for _, value in items]
        year = education_year(record.get('tr_ru_year'))
        label = 'Экспорт России' if chart_id == 'p2-imp_ru_chart' else 'Импорт России'
        caption = f"{label}, {unit}{f', {year} г.' if year else ''}"
        chart['categories'] = [name for name, _ in items]
        chart['series'][0]['values'] = values
        chart['series'][0]['name'] = str(year) if year else ''
        chart['series'][0]['labels'] = {'points': {
            str(index): ({'delete': True} if round(value, 2) == 0 else {'numFmt': legacy.ru_trade_label_format(value)})
            for index, value in enumerate(values)}}
        step = legacy.axis_step(max(values) * 1.05, legacy.RU_TRADE_TICKS)
        chart.update({'nativeTitle': caption, 'valAuto': True, 'valueScale': scale, 'valueUnit': unit,
                      'sourceUnit': 'million-usd', 'valUnit': step,
                      'valNumFmt': '#,##0.00' if step is not None and step < .1 else '#,##0.0' if step is not None and step < 1 else '#,##0'})
        charts[chart_id] = chart
        text[columns['caption']] = [[caption]]
    provider = record.get('tr_ru_country_source')
    text['p2-tr_ru_source'] = [[f'По данным {provider.strip()}' if isinstance(provider, str) and provider.strip() and charts else '']]
    text.update(build_current_ru_projects(record, legacy))
    return charts, text


def build_current_ru_projects(record, legacy):
    projects = []
    for index in range(1, 9):
        value = record.get(f'pr_ru_{index}')
        if not isinstance(value, str) or not value.strip():
            continue
        href = record.get(f'pr_ru_{index}_link')
        parts = legacy.linked_first_verb(value.strip(), href) if isinstance(href, str) and href.startswith(('http://', 'https://')) else [value.strip()]
        projects.append(parts)
    return {key: projects or [['']] for key in ('p2-pr_ru_list', 'p2-ru_projects')}


ECONOMY_SECTORS = (
    ('Сельское, лесное и рыбное хозяйство', '#173A54'), ('Промышленность', '#4190CB'),
    ('Добыча', '#112C3F'), ('Обрабатывающая промышленность', '#4190CB'),
    ('Электроэнергетика, газо- и водоснабжение', '#26587E'), ('Строительство', '#326F9F'),
    ('Налоги на продукты за вычетом субсидий', '#A6B9C6'), ('Сфера услуг', '#80B5DC'),
)


def build_current_economy(record):
    nodes = []
    sector_shares = []
    industry_breakdown = record.get('econ_industry_breakdown')
    for field, color in ECONOMY_SECTORS:
        value = numeric(record.get(field))
        if value is None or (industry_breakdown and field == 'Промышленность'):
            continue
        sector_shares.append(value)
        if field == 'Сфера услуг':
            leaves = [(record.get(f'name_service_{index}'), numeric(record.get(f'value_service_{index}')))
                      for index in range(1, 8)]
            leaves = [(name.strip(), share) for name, share in leaves if isinstance(name, str) and name.strip() and share is not None]
            if leaves:
                nodes.extend({'path': [field, name], 'value': share / 100, 'color': color} for name, share in leaves)
                continue
        path = ['Промышленность', field] if industry_breakdown and field in INDUSTRY_COMPONENTS else [field]
        nodes.append({'path': path, 'value': value / 100, 'color': color})
    total = math.fsum(sector_shares) if sector_shares else None
    tolerance = 1e-5 if industry_breakdown else 1e-7
    partial = abs(total - 100) > tolerance if total is not None else None
    precision = 3 if industry_breakdown else 1
    chart = {'nodes': nodes, 'empty': False, 'econSharePrecision': 1,
             'totalShare': total, 'partial': partial, 'coveragePrecision': precision} if nodes else None
    source = record.get('econ_str_source')
    source = source.split('\n', 1)[0].strip() if isinstance(source, str) else ''
    if source.startswith(('https://', 'http://')):
        source = urlparse(source).hostname or source
    caption = f'Источник: {source}.' if source and chart else ''
    if partial and chart:
        number = f'{total:.{precision}f}'.rstrip('0').rstrip('.').replace('.', ',')
        caption += f' Указанные доли – {number}% ВВП.'
    title = 'Структура экономики, % ВВП'
    text = {'p1-gdp_str_year': [[title]], 'p1-TextBox 11': [[title]],
            'p1-gdp_str_source': [[caption.strip()]], 'p1-Прямоугольник 39': [[caption.strip()]],
            'p1-TextBox 3391': [['']], 'p1-econ_str_source': [[caption.strip()]], 'p1-econ_str_year': [['']]}
    return chart, text


def build_current_resources(record, legacy):
    chart, text = legacy.build_resources(record)
    year = education_year(record.get('resources_year'))
    count = int(record.get('resources_selected_count') or 10)
    if chart:
        names = [str(record[f'com_{index}']).strip() for index in range(1, count + 1)
                 if isinstance(record.get(f'com_{index}'), str) and record[f'com_{index}'].strip()]
        chart['categories'] = list(reversed(names))
        shares = [numeric(record.get(f'top_com_{index}_share')) for index in range(1, count + 1)
                  if isinstance(record.get(f'com_{index}'), str) and record[f'com_{index}'].strip()]
        series = chart['series'][0]
        series['values'] = list(reversed(shares))
        smallest = min((value for value in series['values'] if value and value > 0), default=.01)
        _, smallest_format, _ = legacy.resource_scale(smallest)
        fmt = chart.get('labelNumFmt') or smallest_format
        chart['labelNumFmt'] = fmt
        precision = len(fmt.partition('.')[2].rstrip('%'))
        deletes = legacy.percent_label_deletes(series['values'], precision)
        if deletes:
            series['labels'] = {'points': deletes}
        else:
            series.pop('labels', None)
        chart['sourceIndices'] = list(reversed([index for index in range(1, count + 1) if isinstance(record.get(f'com_{index}'), str) and record[f'com_{index}'].strip()]))
        for index in range(1, count + 1):
            rank = record.get(f'top_com_{index}_rank')
            text[f'p1-top_com_{index}_rank'] = [[f'{int(rank)}-е' if isinstance(rank, (int, float)) and rank > 0 else '']]
        chart['rankChars'] = max((len(text[f'p1-top_com_{index}_rank'][0][0]) for index in range(1, count + 1)), default=0)
        chart['valAuto'] = True
        chart['rankScope'] = 'world'
        chart['nativeTitle'] = f"Доля мировой добычи, %{f', {year} г.' if year else ''}"
        text['p1-top_com_info'] = [[chart['nativeTitle']]]
        text['p1-top_com_text'] = [['Место в мире']]
        source = record.get('resources_source')
        edition = record.get('resources_edition')
        citation = f"{source}{f' {edition}' if edition else ''}" if isinstance(source, str) and source.strip() else ''
        text['p1-top_com_source'] = [[(f'Источник: {citation}.' if citation else '')
                                    + (f' Добыча за {year} г.' if year else '')]]
    else:
        text['p1-top_com_info'] = [['']]
        text['p1-top_com_text'] = [['']]
        text['p1-top_com_source'] = [['Нет исходных данных о мировой добыче для выбранной страны.']]
    return chart, text


def build_current_ratings(record):
    return {ident: [[str(record[column]).strip() if record.get(column) is not None else '']]
            for ident, column in (('p1-sov_r', 'sov_r'), ('p1-sov_sour', 'sov_sour'))}


def language_ethnicity_data_key(key):
    return key.startswith(('off_lang_', 'local_lang_', 'eth_name_', 'eth_value_', 'lang_source_',
                           'eth_source_', 'ethnicity_', 'language_ethnicity_', 'ethnic_groups_',
                           'rel_name_', 'rel_value_', 'rel_source_')) \
        or key in {'eth_total_share', 'eth_complete_share', 'eth_partial', 'eth_incomplete_pairs',
                   'eth_value_unit', 'eth_value_unit_evidence', 'lang_local_scope'}


def language_ethnicity_text_key(key):
    name = re.sub(r'^p\d+-', '', key)
    return name.startswith(('off_lang', 'local_lang', 'eth_name_', 'eth_value_', 'ethnic_groups_')) \
        or name in {'languages_religions_text', 'languages_religions_title', 'languages_source'}


def ethnic_percent_text(value):
    number = decimal.Decimal(str(value)).quantize(decimal.Decimal('.1'), rounding=decimal.ROUND_HALF_UP)
    return format(number, 'f').rstrip('0').rstrip('.').replace('.', ',') if number != 0 else '0'


def build_current_languages(record):
    text = {}
    combined = {}
    for prefix, count in (('off', 4), ('local', 7)):
        names = []
        for index in range(1, count + 1):
            value = record.get(f'{prefix}_lang_{index}')
            value = value.strip() if isinstance(value, str) else ''
            text[f'p1-{prefix}_lang_{index}'] = [[value]]
            if value:
                names.append(value)
        combined[prefix] = ', '.join(names)
        text[f'p1-{prefix}_lang'] = [[combined[prefix]]]
    text['p2-languages_religions_text'] = [[f'{label}: {combined[prefix]}']
                                             for prefix, label in (('off', 'Официальные языки'), ('local', 'Местные языки'))
                                             if combined[prefix]] or [['']]
    groups = []
    for index in range(1, 7):
        name = record.get(f'rel_name_{index}')
        share = numeric(record.get(f'rel_value_{index}'))
        if not isinstance(name, str) or not name.strip() or share is None or not 0 <= share <= 100:
            continue
        groups.append((name.strip(), share))
    groups.sort(key=lambda group: group[1], reverse=True)
    if groups:
        languages = text['p2-languages_religions_text']
        religion_list = ', '.join(f'{name} {ethnic_percent_text(share)}%' for name, share in groups)
        text['p2-languages_religions_text'] = [row for row in languages if row[0]] + [['Религии: ' + religion_list]]
    text['p2-languages_religions_title'] = [['Языки и религии' if groups else 'Языки']]
    lang_url = record.get('lang_source_url')
    text['p1-languages_source'] = [['Источник: ', {'t': urlparse(lang_url).hostname, 'href': lang_url}]] \
        if isinstance(lang_url, str) and urlparse(lang_url).hostname else [['']]
    return text


def run_languages_religions_import(legacy, only=None, *, languages_only=False):
    from languages_ethnicity_source import LANG_FIELDS, read_languages, read_religions

    listing = json.loads(Path(legacy.LIST).read_text(encoding='utf-8'))
    available = {country['code'] for country in listing}
    selected = {code.strip().upper() for code in only.split(',')} if only else available
    read_records = read_languages if languages_only else read_religions
    records = read_records(legacy.SOURCE)
    text_keys = ['p2-languages_religions_text', 'p2-languages_religions_title']
    if languages_only:
        text_keys.extend(f'p1-{field}' for field in (*LANG_FIELDS, 'off_lang', 'local_lang'))
    missing = selected - (available & records.keys())
    if missing:
        raise ValueError('В Sheet1 или в списке стран отсутствуют ' + ', '.join(sorted(missing)))

    updates = {}
    for country in listing:
        code = country['code']
        if code not in selected:
            continue
        path = Path(legacy.COUNTRIES_DIR) / f'{code}.json'
        current = json.loads(path.read_text(encoding='utf-8'))
        data = {**current['data'], **records[code]}
        text = dict(current['text'])
        rendered = build_current_languages(data)
        for key in text_keys:
            text[key] = rendered[key]
        result = {**current, 'data': data, 'text': text}
        if result != current:
            updates[path] = json.dumps(result, ensure_ascii=False, indent=1, allow_nan=False)
    for path, payload in updates.items():
        temporary = path.with_suffix('.json.tmp')
        temporary.write_text(payload, encoding='utf-8')
        temporary.replace(path)
    print(f'Обновлено стран: {len(updates)} – ' + ', '.join(path.stem for path in updates))


def build_current_languages_ethnicity(record):
    """Keep source percentages as values; never renormalize a partial composition."""
    text = build_current_languages(record)
    unit = record.get('eth_value_unit')
    shares = [numeric(record.get(f'eth_value_{index}')) for index in range(1, 7)]
    # Sheet1 profiles can provide percentage points without carrying unit metadata.
    percent = unit == 'percent' or (unit not in ('percent', 'fraction')
                                     and any(share is not None and 1 < share <= 100 for share in shares))
    divisor = 100 if percent else 1
    pairs, source_indices = [], []
    for index in range(1, 7):
        name, value = record.get(f'eth_name_{index}'), numeric(record.get(f'eth_value_{index}'))
        complete = isinstance(name, str) and bool(name.strip()) and value is not None and 0 <= value / divisor <= 1
        text[f'p1-eth_name_{index}'] = [[name.strip() if complete else '']]
        text[f'p1-eth_value_{index}'] = [[f'{ethnic_percent_text(value / divisor * 100)}%' if complete else '']]
        if complete:
            pairs.append((name.strip(), value / divisor))
            source_indices.append(index)
    by_citizenship = record.get('eth_source_basis') == 'citizenship'
    text['p1-ethnic_groups_title'] = [['Гражданство жителей' if by_citizenship else 'Этнический состав']]
    text['p1-ethnic_groups_text'] = [[f'{name} – {ethnic_percent_text(value * 100)}%'] for name, value in pairs] or [['']]
    citation = []
    url = record.get('eth_source_url')
    if isinstance(url, str) and url.startswith(('https://', 'http://')):
        citation.append(['Источник: ', {'t': urlparse(url).hostname, 'href': url}])
    if by_citizenship:
        citation.append(['Доли от всего населения.'])
    complete_share = sum(value for _, value in pairs) * 100
    if pairs and abs(complete_share - 100) > 1e-6:
        note = f'Указанные доли – {ethnic_percent_text(complete_share)}% населения.'
        orphan_values = [row.get('value') for row in record.get('eth_incomplete_pairs', [])
                         if not row.get('name') and numeric(row.get('value')) is not None]
        if orphan_values:
            shares = ', '.join(f'{ethnic_percent_text(value / divisor * 100)}%' for value in orphan_values)
            note += f' Для доли {shares} не указано название группы.'
        citation.append([note])
    text['p1-ethnic_groups_source'] = citation or [['']]
    chart = None
    if pairs:
        labels = {'showPercent': False, 'showVal': False, 'numFmt': '0.0%'}
        chart = {'categories': [name for name, _ in pairs],
                 'series': [{'name': 'Доля населения', 'values': [value for _, value in pairs],
                             'kind': 'doughnut', 'labels': labels, 'format': '0.0%'}],
                 'showPercent': False, 'showVal': False, 'labelNumFmt': '0.0%', 'sourceIndices': source_indices,
                 'ethnicityRawShareLabels': True, 'ethnicityTotalShare': complete_share}
    return chart, text


def languages_ethnicity_content(country, record):
    chart, text = build_current_languages_ethnicity(record)
    return {'code': country['code'], 'name': country['name'], 'data': clean_record(record), 'text': text,
            'charts': {'p1-ethnic_groups_chart': chart}}


def news_data_key(key):
    return bool(re.fullmatch(r'(?:news|date|source)_(?:internal|international)_[1-5]', key)) \
        or key in {'news_source_sheet', 'news_source_book'}


def news_text_key(key):
    name = re.sub(r'^p\d+-', '', key)
    return bool(re.fullmatch(r'(?:news|date)_(?:internal|international)_[1-5]', name)) \
        or name.startswith(('domestic_agenda_', 'international_agenda_'))


def news_table_key(key):
    return re.sub(r'^p\d+-', '', key) in {'domestic_agenda_table', 'international_agenda_table'}


def format_news_date(value):
    if isinstance(value, (datetime.datetime, datetime.date)):
        return value.strftime('%d.%m.%Y')
    if not isinstance(value, str) or not value.strip():
        return ''
    value = value.strip().replace('\u2014', '\u2013')
    try:
        return datetime.datetime.fromisoformat(value).strftime('%d.%m.%Y')
    except ValueError:
        return value


def build_current_news(record, legacy):
    text, tables = {}, {}
    for scope, table_id, source_id in [('internal', 'p2-domestic_agenda_table', 'p2-domestic_agenda_source'),
                                       ('international', 'p3-international_agenda_table', 'p3-international_agenda_source')]:
        cells = [['Дата', 'Событие и контекст']]
        cell_runs = [[['Дата'], ['Событие и контекст']]]
        for index in range(1, 6):
            body = record.get(f'news_{scope}_{index}')
            body = body.strip() if isinstance(body, str) else ''
            url = record.get(f'source_{scope}_{index}')
            parts = legacy.linked_first_verb(body, url) if body and isinstance(url, str) and url.startswith(('http://', 'https://')) else [body]
            date = format_news_date(record.get(f'date_{scope}_{index}')) if body else ''
            text[f'p1-news_{scope}_{index}'] = [parts]
            text[f'p1-date_{scope}_{index}'] = [[date]]
            cells.append([date, body])
            cell_runs.append([[date], parts])
        tables[table_id] = {'cells': cells, 'cellRuns': cell_runs}
        # Sources belong to the linked verb, so the Ghana source footer is cleared.
        text[source_id] = [['']]
    return text, tables


def news_content(country, record, legacy):
    text, tables = build_current_news(record, legacy)
    return {'code': country['code'], 'name': country['name'], 'data': clean_record(record), 'text': text, 'tables': tables}


def merge_news(current, fresh):
    result = {**current, 'data': dict(current.get('data', {})),
              'text': dict(current.get('text', {})), 'tables': dict(current.get('tables', {}))}
    for collection, predicate in [('data', news_data_key), ('text', news_text_key), ('tables', news_table_key)]:
        for key in list(result[collection]):
            if predicate(key):
                result[collection].pop(key)
        result[collection].update({key: value for key, value in fresh[collection].items() if predicate(key)})
    return result


def investment_project_url(value):
    if not isinstance(value, str):
        return None
    for line in value.splitlines():
        url = line.strip()
        if re.search(r'\s', url):
            continue
        parts = urlparse(url)
        if parts.scheme in ('https', 'http') and parts.netloc:
            return url
    return None


def read_sheet1_investment_projects(path):
    table = read_workbook_table(path)
    optional_fields = {'inv_pr_6', 'inv_pr_6_link'}
    for field in INVESTMENT_PROJECT_FIELDS:
        occurrences = table.headers.count(field)
        if occurrences > 1 or (not occurrences and field not in optional_fields):
            raise ValueError(f'В Sheet1 ожидается один столбец проектов {field}')
    columns = {field: table.headers.index(field) for field in INVESTMENT_PROJECT_FIELDS if field in table.headers}
    identity = identity_columns(table.headers)
    projects_source = investment_project_rows(path)
    records, source_rows = {}, {}
    for number, row in zip(table.row_numbers, table.rows):
        names = row_identity(row, identity)
        if not any(names.values()):
            continue
        code = country_code(names, number)
        if code in records:
            raise ValueError(f'Повторная строка проектов в Sheet1: {code}')
        records[code] = {field: row[index] for field, index in columns.items()}
        source_rows[code] = investment_project_values(projects_source, {
            'name_ru': names.get('name'), 'name_WB': names.get('nameWb'), 'name_IMF': names.get('nameImf'),
        }) or {}

    # In the shifted version Sheet1 receives project 6 in the first link column
    # and links 1–4 in the following columns. The position also applies to rows
    # where project 6 is empty, while a correctly labeled workbook keeps its order.
    def misplaced_text(row):
        first = row['inv_pr_1_link']
        return isinstance(first, str) and len(first) >= 60 and not investment_project_url(first)

    shifted = any(misplaced_text(row) and investment_project_url(row['inv_pr_2_link']) for row in records.values())
    uniform_shift = shifted and not any(investment_project_url(row['inv_pr_1_link']) for row in records.values())
    result = {}
    for code, row in records.items():
        shifted_row = uniform_shift or (shifted and misplaced_text(row))
        source = source_rows[code]
        projects = {}
        for index in range(1, 7):
            key = f'inv_pr_{index}'
            value = row.get(key)
            if index == 6 and not value and source.get(key) == row.get('inv_pr_1_link'):
                value = source.get(key)
            if not isinstance(value, str):
                continue
            projects[key] = value
            shifted_link = shifted_row and index < 6
            link_column = f'inv_pr_{index + int(shifted_link)}_link'
            href = investment_project_url(row.get(link_column)) if not shifted_link or index < 5 else None
            if not href and source.get(key) == value:
                href = investment_project_url(source.get(key + '_link'))
            if href:
                projects[key + '_link'] = href
        result[code] = projects
    return result


def run_investment_projects_import(legacy, only=None):
    listing = json.loads(Path(legacy.LIST).read_text(encoding='utf-8'))
    selected = {c.strip().upper() for c in only.split(',')} if only else {c['code'] for c in listing}
    records = read_sheet1_investment_projects(legacy.SOURCE)
    missing = selected - (records.keys() & {c['code'] for c in listing})
    if missing:
        raise ValueError('В Sheet1 или в списке стран отсутствуют ' + ', '.join(sorted(missing)))
    updates = {}
    for entry in listing:
        code = entry['code']
        if code not in selected or not records[code]:
            continue
        fields = records[code].copy()
        path = Path(legacy.COUNTRIES_DIR) / f'{code}.json'
        current = json.loads(path.read_text(encoding='utf-8'))
        data = current['data']
        for index in range(1, 7):
            key = f'inv_pr_{index}'
            link = key + '_link'
            if key in fields and link not in fields and data.get(key) == fields[key]:
                old = investment_project_url(data.get(link))
                if old:
                    fields[link] = old
        new_data = {k:v for k,v in data.items() if k not in INVESTMENT_PROJECT_FIELDS}
        new_data.update(fields)
        text = build_current_invest_projects(new_data, legacy)
        updated = {**current, 'data': new_data, 'text': {**current['text'], **text}}
        if updated != current:
            updates[path] = json.dumps(updated, ensure_ascii=False, indent=1, allow_nan=False)
    for path, payload in updates.items():
        tmp = path.with_suffix('.json.tmp')
        tmp.write_text(payload, encoding='utf-8')
        tmp.replace(path)
    print(f'Обновлено стран: {len(updates)} – ' + ', '.join(path.stem for path in updates))


def build_current_invest_projects(record, legacy):
    box = legacy.element_box(legacy.INVEST_PROJECTS_ID)
    if not box:
        return {}
    display = dict(record)
    for index in range(1, 7):
        field = f'inv_pr_{index}'
        if isinstance(display.get(field), str):
            display[field] = display[field].replace('\u2014', '\u2013')
        if field + '_link' in display:
            display[field + '_link'] = investment_project_url(display[field + '_link'])
    return legacy.build_invest_projects(display, box)


def source_content(country, record, legacy):
    record = clean_record(record)
    record.update(annotation_fields(record))
    source = {**record, 'sourceProfile': 'selected-countries', 'sourceSheet': 'Sheet1',
              'rankTotal': RANK_TOTAL, 'rankScope': 'selected-countries'}
    provider = forecast_info(country['code'])
    source['gdp_forecast_provider'] = provider['provider']
    source['gdp_forecast_edition'] = provider['edition']
    result = {'_comment': 'Данные страны из текущей выборки Sheet1.',
              'code': country['code'], 'name': country['name'], 'data': source,
              'text': {}, 'charts': {}, 'images': {}, 'tables': {}, 'boxes': {}, 'hidden': []}
    text, charts = result['text'], result['charts']
    text.update(annotation_text(record))
    news_text, news_tables = build_current_news(record, legacy)
    text.update(news_text)
    result['tables'].update(news_tables)
    runs = legacy.first_paragraph_runs()
    text.update(legacy.build_header(record, runs))
    text.update(build_current_ratings(record))
    text.update(build_current_invest_projects(record, legacy))
    ethnicity_chart, language_text = build_current_languages_ethnicity(record)
    text.update(language_text)
    if ethnicity_chart:
        charts['p1-ethnic_groups_chart'] = ethnicity_chart
    text.update(legacy.build_energy(record, runs))
    text.update(build_current_education(record))
    trade_charts, trade_text = build_current_trade(record, legacy)
    charts.update(trade_charts)
    text.update(trade_text)
    ru_charts, ru_text = build_current_ru_trade(record, legacy)
    charts.update(ru_charts)
    text.update(ru_text)
    text.update(build_current_health(record))
    tourism_chart, tourism_text = build_current_tourism(record, legacy)
    text.update(tourism_text)
    if tourism_chart:
        charts[legacy.TOURISM_CHART_ID] = tourism_chart
    from agro_food_content import build_outbound_tourism
    outbound_chart, outbound_text = build_outbound_tourism(record)
    text.update(outbound_text)
    if outbound_chart:
        charts['p2-outbound_arrivals_chart'] = outbound_chart

    # Отсутствующий год доступа не заменяется годом из образца.
    text['p1-el_access_year'] = [[str(record.get('el_access_year', ''))]]
    for ident, column in legacy.ENERGY_YEARS.items():
        if column is None:
            year = record.get('el_access_year')
            text[ident] = [[f'{year} г.' if year else '']]
    text[legacy.RANK_LEGEND_ID] = [[f'X/{RANK_TOTAL} – ', 'рейтинг среди стран выборки']]
    text['p1-gdp_n_year'] = [[str(record.get('gdp_n_year', ''))]]
    text.update(legacy.build_intro(record, country['name']))
    if record.get('review_source_sheet') == 'brief' and 'p1-title' in text:
        text['p1-brief_title'] = [[record['title']]]
    if has(record, 'res_comment'):
        text.update(legacy.build_res_comment(record)[0])

    chart = build_current_gdp(record, country['name'], country['code'])
    if chart:
        charts[legacy.GDP_CHART_ID] = chart
    if has(record, 'CAGR'):
        value = legacy.format_cagr(record['CAGR'])
        text[legacy.GROWTH_BULLETS_ID] = [[f'Среднегодовой темп роста в 2021–2025 гг. – {value}.']]
    wb = next((series for series in (chart or {}).get('series', []) if series.get('forecastProvider')), None)
    if wb:
        forecasts = '; '.join(f'{year} – {value:g}%'.replace('.', ',')
                              for year, value in zip(chart['categories'], wb['values']) if int(year) >= 2026 and value is not None)
        existing = visible_text(text.get(legacy.GROWTH_BULLETS_ID, []))
        text[legacy.GROWTH_BULLETS_ID] = [[f"{existing} Прогноз {provider['name']} ({provider['date']}): {forecasts}.".strip()]]

    population_charts, population_text = population_content(record, legacy)
    charts.update(population_charts)
    text.update(population_text)

    # Остальные старые builder-функции запускаются только при наличии своих
    # исходных полей. Пустая секция не получает образец прежнего шаблона.
    if has(record, 'pol_leader', 'pol_post', 'pol_post_date', 'pol_post_elections'):
        value = legacy.build_politics(record)
        if value:
            text.update(value)
    if has(record, 'pol_territory'):
        value = legacy.build_territory(record)
        if value:
            text.update(value)
    resources_chart, resources_text = build_current_resources(record, legacy)
    if resources_chart:
        charts[legacy.RESOURCE_CHART_ID] = resources_chart
    text.update(resources_text)
    economy_chart, economy_text = build_current_economy(record)
    if economy_chart:
        charts[legacy.TREEMAP_CHART_ID] = economy_chart
    text.update(economy_text)
    if has(record, 'Газ', 'Уголь', 'Нефтепродукты и прочее ископаемое топливо',
           'Ветроэнергетика', 'Биоэнергетика', 'Солнечная энергетика',
           'Гидроэнергетика', 'Атомная энергетика', 'Прочие возобновляемые источники'):
        value = legacy.build_generation(record, country['name'],
                                        legacy.chart_series_colors(legacy.GENERATION_CHART_ID), country['code'])
        if value:
            charts[legacy.GENERATION_CHART_ID] = value
            text.update(legacy.build_generation_title(record, country['code']))
            provider = record.get('generation_source')
            year = record.get('generation_year')
            citation = f"{provider}{f', {year} г.' if year else ''}" if provider else ''
            text['p2-generation_source'] = [[f'Источник: {citation}' if citation else 'Доли в выработке электроэнергии, %']]
            text['p1-TextBox 3451'] = [[f'Источник генерации: {citation}' if citation else '']]
    if isinstance(record.get('el_text'), str) and record['el_text'].strip():
        box = legacy.element_box(legacy.ENERGY_TEXT_ID) or [0, 0, 251.4, 213.3]
        text.update(legacy.build_energy_text(record, box))
    if has(record, 'Магистрали', 'Национальные дороги', 'Региональные дороги', 'Прочие дороги'):
        value, labels = legacy.build_roads(record)
        if value:
            charts[legacy.ROADS_CHART_ID] = value
            text.update(labels)

    # Ни пропуски, ни технические обозначения отсутствия не становятся
    # значениями; родственные данные доступны frontend через result.data.
    result['text'] = {ident: value for ident, value in text.items()
                      if visible_text(value).strip() not in ('', '—', '–', '-', 'н/д')}
    return result


def merge_gdp(current, fresh):
    """Обновление ВВП сохраняет остальные разделы и их исходные значения."""
    result = {**current, 'data': dict(current.get('data', {})),
              'text': dict(current.get('text', {})), 'charts': dict(current.get('charts', {}))}
    growth_key = re.compile(r'^gdp_20\d{2}(?:_imf(?:_world|_africa)?|_wb|_abr)?$')
    for key in list(result['data']):
        if growth_key.fullmatch(key) or key.startswith('gdp_forecast_') or key in {'CAGR', 'CAGR_w', 'cagr_w'}:
            result['data'].pop(key)
    result['data'].update({key: value for key, value in fresh['data'].items()
                           if growth_key.fullmatch(key) or key.startswith('gdp_forecast_') or key in {'CAGR', 'CAGR_w', 'cagr_w'}})
    for metric in GDP_WORLD_RANK_METRICS:
        key = f'{metric}_world_rank'
        # Обновление темпов роста не меняет уровень ВВП в карточке.
        if key in fresh['data'] and same_gdp_amount(result['data'].get(metric), fresh['data'].get(metric)):
            result['data'][key] = fresh['data'][key]
    for collection, key in [('charts', 'p1-gdp_chart'), ('text', 'p1-gdp_note')]:
        result[collection].pop(key, None)
        if key in fresh[collection]:
            result[collection][key] = fresh[collection][key]
    return result


def energy_data_key(key):
    return key in ENERGY_FUELS or key.startswith(('el_', 'generation_'))


def energy_text_key(key):
    name = re.sub(r'^p\d+-', '', key)
    return name.startswith(('el_', 'generation_')) or name in {'TextBox 3451', 'TextBox 3467', 'TextBox 3588'}


def merge_energy(current, fresh):
    """Обновляет энергетику, сохраняя ВВП, население и остальные разделы."""
    result = {**current, 'data': dict(current.get('data', {})),
              'text': dict(current.get('text', {})), 'charts': dict(current.get('charts', {}))}
    for collection, matches in [('data', energy_data_key), ('text', energy_text_key),
                                ('charts', lambda key: key == 'p1-generation_chart')]:
        for key in list(result[collection]):
            if matches(key):
                result[collection].pop(key)
        result[collection].update({key: value for key, value in fresh[collection].items() if matches(key)})
    return result


def education_data_key(key):
    return key.startswith(('school_enrollment_', 'gov_exp_on_edu_', 'edu_', 'education_')) or bool(
        re.match(r'^(?:primary|secondary|tertiary|gov)_(?:world|sub_saharan_africa)', key))


def education_text_key(key):
    name = re.sub(r'^p\d+-', '', key)
    return education_data_key(name) or name in {'TextBox 3843', 'TextBox 3839'}


def merge_education(current, fresh):
    result = {**current, 'data': dict(current.get('data', {})), 'text': dict(current.get('text', {}))}
    for collection, matches in [('data', education_data_key), ('text', education_text_key)]:
        for key in list(result[collection]):
            if matches(key):
                result[collection].pop(key)
        result[collection].update({key: value for key, value in fresh[collection].items() if matches(key)})
    return result


def tourism_data_key(key):
    return key.startswith(('inbound_arrivals_', 'outbound_departures_', 'tour_dir_', 'tourism_', 'tour_source_', 'total_visitors_')) and not key.startswith('tourism_ru_')


def tourism_text_key(key):
    name = re.sub(r'^p\d+-', '', key)
    return tourism_data_key(name) or name.startswith('outbound_arrivals_') or bool(re.fullmatch(r'TextBox 399[2-9]', name))


def merge_tourism(current, fresh):
    result = {**current, 'data': dict(current.get('data', {})),
              'text': dict(current.get('text', {})), 'charts': dict(current.get('charts', {}))}
    for collection, matches in [('data', tourism_data_key), ('text', tourism_text_key),
                                ('charts', lambda key: key in ('p2-inbound_arrivals_chart', 'p2-outbound_arrivals_chart'))]:
        for key in list(result[collection]):
            if matches(key):
                result[collection].pop(key)
        result[collection].update({key: value for key, value in fresh[collection].items() if matches(key)})
    return result


def health_data_key(key):
    return key.startswith(('h_spend_', 'fert_rate', 'inf_mort', 'basic_sanit', 'out_pocket_exp',
                           'beds_per_10000', 'health_', 'h_life_exp_')) or key in {'fert', 'fert_rank', 'fert_year'}


def health_text_key(key):
    return health_data_key(re.sub(r'^p\d+-', '', key))


def merge_health(current, fresh):
    result = {**current, 'data': dict(current.get('data', {})), 'text': dict(current.get('text', {}))}
    for collection, matches in [('data', health_data_key), ('text', health_text_key)]:
        for key in list(result[collection]):
            if matches(key):
                result[collection].pop(key)
        result[collection].update({key: value for key, value in fresh[collection].items() if matches(key)})
    if result['data'].get('health_source_sheet') == 'Sheet1':
        result['data'].update(population_fertility(result['data']))
    return result


def review_data_key(key):
    return key in {'title', 'description', 'review_source_sheet'}


def merge_review(current, fresh):
    result = {**current, 'data': dict(current.get('data', {})), 'text': dict(current.get('text', {}))}
    for collection, matches in [('data', review_data_key),
                                ('text', lambda key: key in {'p1-title', 'p1-description', 'p1-brief_title'})]:
        for key in list(result[collection]):
            if matches(key):
                result[collection].pop(key)
        result[collection].update({key: value for key, value in fresh[collection].items() if matches(key)})
    return result


def trade_data_key(key):
    return key.startswith(('import_', 'export_', 'trade_')) and not key.startswith(('trade_ru_', 'import_maritime_', 'export_maritime_'))


def trade_text_key(key):
    name = re.sub(r'^p\d+-', '', key)
    return trade_data_key(name) or name in {'TextBox 3613', 'TextBox 3671'}


def merge_trade(current, fresh):
    result = {**current, 'data': dict(current.get('data', {})),
              'text': dict(current.get('text', {})), 'charts': dict(current.get('charts', {}))}
    for collection, matches in [('data', trade_data_key), ('text', trade_text_key),
                                ('charts', lambda key: key in {'p1-import_chart', 'p1-export_chart'})]:
        for key in list(result[collection]):
            if matches(key):
                result[collection].pop(key)
        result[collection].update({key: value for key, value in fresh[collection].items() if matches(key)})
    return result


def ru_trade_data_key(key):
    return key in RU_TRADE_CARD_FIELDS or key.startswith(
        ('imp_ru_', 'exp_ru_', 'tr_ru_', 'trade_ru_', 'ru_trade_', 'pr_ru_', 'ru_projects'))


def ru_trade_text_key(key):
    return ru_trade_data_key(re.sub(r'^p\d+-', '', key))


def merge_ru_trade(current, fresh):
    result = {**current, 'data': dict(current.get('data', {})),
              'text': dict(current.get('text', {})), 'charts': dict(current.get('charts', {}))}
    for collection, matches in [('data', ru_trade_data_key), ('text', ru_trade_text_key),
                                ('charts', lambda key: key in {'p2-imp_ru_chart', 'p2-exp_ru_chart'})]:
        for key in list(result[collection]):
            if matches(key):
                result[collection].pop(key)
        result[collection].update({key: value for key, value in fresh[collection].items() if matches(key)})
    return result


def economy_data_key(key):
    old_sectors = {'Сельское хозяйство', 'ЖКХ', 'Торговля, гостиницы и рестораны',
                   'Транспорт, склады и коммуникации', 'Финансы, страхование, бизнес и недвижимость',
                   'Гос. услуги и безопасность', 'Образование', 'Здравоохранение', 'Искусство, развлечения и отдых',
                   'Фин. посредничество', 'Taxes less subsidies on products (% of GDP)'}
    return key in {field for field, _ in ECONOMY_SECTORS} | old_sectors | {'structure', 'gdp_str_source', 'gdp_str_year'} \
        or key.startswith(('econ_', 'name_service_', 'value_service_'))


def economy_text_key(key):
    name = re.sub(r'^p\d+-', '', key)
    return name.startswith(('econ_', 'gdp_str_')) or name in {'TextBox 11', 'TextBox 3391', 'Прямоугольник 39'}


def merge_economy(current, fresh):
    result = {**current, 'data': dict(current.get('data', {})),
              'text': dict(current.get('text', {})), 'charts': dict(current.get('charts', {}))}
    for collection, matches in [('data', economy_data_key), ('text', economy_text_key),
                                ('charts', lambda key: key == 'p1-gdp_structure_treemap')]:
        for key in list(result[collection]):
            if matches(key):
                result[collection].pop(key)
        result[collection].update({key: value for key, value in fresh[collection].items() if matches(key)})
    return result


def resources_data_key(key):
    metadata = {'resources_source', 'resources_source_url', 'resources_year', 'resources_edition', 'resources_rank_scope',
                'resources_source_sheet', 'resources_source_book', 'resources_data_available', 'resources_commodity_count',
                'resources_selected_count', 'resources_source_schema'}
    return bool(re.fullmatch(r'com_(?:20|1[0-9]|[1-9])|top_com_(?:20|1[0-9]|[1-9])_(?:share|rank)|top_(?:20|1[0-9]|[1-9])_res_type', key)) or key in metadata


def resources_text_key(key):
    return re.sub(r'^p\d+-', '', key).startswith('top_com_')


def merge_resources(current, fresh):
    result = {**current, 'data': dict(current.get('data', {})),
              'text': dict(current.get('text', {})), 'charts': dict(current.get('charts', {}))}
    for collection, matches in [('data', resources_data_key), ('text', resources_text_key),
                                ('charts', lambda key: key == 'p1-top_com_chart')]:
        for key in list(result[collection]):
            if matches(key):
                result[collection].pop(key)
        result[collection].update({key: value for key, value in fresh[collection].items() if matches(key)})
    return result


def ratings_data_key(key):
    return key in {'sov_r', 'sov_sour'} or key.startswith('sov_r_')


def merge_ratings(current, fresh):
    result = {**current, 'data': dict(current.get('data', {})), 'text': dict(current.get('text', {}))}
    for collection, matches in [('data', ratings_data_key),
                                ('text', lambda key: key in {'p1-sov_r', 'p1-sov_sour'})]:
        for key in list(result[collection]):
            if matches(key):
                result[collection].pop(key)
        result[collection].update({key: value for key, value in fresh[collection].items() if matches(key)})
    return result


def merge_languages_ethnicity(current, fresh):
    result = {**current, 'data': dict(current.get('data', {})),
              'text': dict(current.get('text', {})), 'charts': dict(current.get('charts', {}))}
    for collection, matches in [('data', language_ethnicity_data_key), ('text', language_ethnicity_text_key),
                                ('charts', lambda key: key == 'p1-ethnic_groups_chart')]:
        for key in list(result[collection]):
            if matches(key):
                result[collection].pop(key)
        result[collection].update({key: value for key, value in fresh[collection].items() if matches(key)})
    return result


def run_import(legacy, only=None, gdp_only=False, energy_only=False, education_only=False, tourism_only=False, health_only=False, review_only=False, trade_only=False, trade_source=None, ru_trade_only=False, ru_trade_source=None, econ_only=False, resources_only=False, ratings_only=False, languages_ethnicity_only=False, news_only=False, water_only=False):
    if water_only:
        from water_content import run_water_import
        return run_water_import(legacy, only=only)
    full_import = not any((gdp_only, energy_only, education_only, tourism_only, health_only,
                           review_only, trade_only, ru_trade_only, econ_only, resources_only,
                           ratings_only, languages_ethnicity_only, news_only))
    direct_water = None
    if full_import:
        from water_source import read_water_for_full_import
        direct_water = read_water_for_full_import(legacy.SOURCE)
    table = {} if education_only or health_only or resources_only or ratings_only or languages_ethnicity_only or news_only else table_from_workbook(legacy.SOURCE)
    energy_mix = None
    if not gdp_only and not education_only and not tourism_only and not health_only and not review_only and not trade_only and not ru_trade_only and not econ_only and not resources_only and not ratings_only and not languages_ethnicity_only and not news_only:
        from energy_source import read_energy_mix
        energy_mix = read_energy_mix(legacy.SOURCE)
    education = None
    if not gdp_only and not energy_only and not tourism_only and not health_only and not review_only and not trade_only and not ru_trade_only and not econ_only and not resources_only and not ratings_only and not languages_ethnicity_only and not news_only:
        from education_source import read_education
        education = read_education(legacy.SOURCE)
    tourism = None
    if not gdp_only and not energy_only and not education_only and not health_only and not review_only and not trade_only and not ru_trade_only and not econ_only and not resources_only and not ratings_only and not languages_ethnicity_only and not news_only:
        from tourism_source import read_tourism
        tourism = read_tourism(legacy.SOURCE)
    health = None
    if not gdp_only and not energy_only and not education_only and not tourism_only and not review_only and not trade_only and not ru_trade_only and not econ_only and not resources_only and not ratings_only and not languages_ethnicity_only and not news_only:
        from health_source import read_health
        health = read_health(legacy.SOURCE, current_ranks=True)
    review = None
    if not gdp_only and not energy_only and not education_only and not tourism_only and not health_only and not trade_only and not ru_trade_only and not econ_only and not resources_only and not ratings_only and not languages_ethnicity_only and not news_only:
        from review_source import read_review
        review = read_review(legacy.SOURCE)
    trade = None
    if not gdp_only and not energy_only and not education_only and not tourism_only and not health_only and not review_only and not ru_trade_only and not econ_only and not resources_only and not ratings_only and not languages_ethnicity_only and not news_only:
        from trade_source import read_trade
        trade = read_trade(trade_source or legacy.SOURCE)
    ru_trade = None
    if not gdp_only and not energy_only and not education_only and not tourism_only and not health_only and not review_only and not trade_only and not econ_only and not resources_only and not ratings_only and not languages_ethnicity_only and not news_only:
        from ru_trade_source import read_ru_trade
        ru_trade = read_ru_trade(ru_trade_source or legacy.SOURCE)
    economy = None
    if not gdp_only and not energy_only and not education_only and not tourism_only and not health_only and not review_only and not trade_only and not ru_trade_only and not resources_only and not ratings_only and not languages_ethnicity_only and not news_only:
        from economy_source import read_economy
        economy = read_economy(legacy.SOURCE)
    resources = None
    if not gdp_only and not energy_only and not education_only and not tourism_only and not health_only and not review_only and not trade_only and not ru_trade_only and not econ_only and not ratings_only and not languages_ethnicity_only and not news_only:
        from resources_source import read_resources
        resources = read_resources(legacy.SOURCE)
    ratings = None
    if not any((gdp_only, energy_only, education_only, tourism_only, health_only, review_only,
                trade_only, ru_trade_only, econ_only, resources_only, languages_ethnicity_only, news_only)):
        from ratings_source import read_ratings
        ratings = read_ratings(legacy.SOURCE)
    with open(legacy.LIST, encoding='utf-8') as stream:
        countries = json.load(stream)
    languages_ethnicity = None
    if not any((gdp_only, energy_only, education_only, tourism_only, health_only, review_only,
                trade_only, ru_trade_only, econ_only, resources_only, ratings_only, news_only)):
        from languages_ethnicity_source import read_languages_ethnicity
        languages_ethnicity = read_languages_ethnicity(legacy.SOURCE, tuple(country['code'] for country in countries))
    news = None
    if not any((gdp_only, energy_only, education_only, tourism_only, health_only, review_only,
                trade_only, ru_trade_only, econ_only, resources_only, ratings_only, languages_ethnicity_only)):
        from news_source import read_news
        news = read_news(legacy.SOURCE)
    if news is not None:
        missing_news = [country['code'] for country in countries if news.get(country['code']) is None]
        if missing_news:
            raise ValueError('В источнике новостей нет строк стран: ' + ', '.join(missing_news)
                             + '. Существующие новости сохранены.')
    if languages_ethnicity is not None:
        missing_languages = [country['code'] for country in countries if languages_ethnicity.get(country['code']) is None]
        if missing_languages:
            raise ValueError('В источниках lang/eth нет строк стран: ' + ', '.join(missing_languages)
                             + '. Существующие языки и этнический состав сохранены.')
    if ratings is not None:
        missing_ratings = [country['code'] for country in countries if ratings.get(country['code']) is None]
        if missing_ratings:
            raise ValueError('В источнике нет строк суверенных рейтингов для ' + ', '.join(missing_ratings)
                             + '. Сохраните книгу с листом sov_r.')
    if resources is not None:
        missing_resources = [country['code'] for country in countries if resources.get(country['code']) is None]
        if missing_resources:
            raise ValueError('В источнике не найдены страны для графика ресурсов: ' + ', '.join(missing_resources)
                             + '. Сохраните книгу с листом com.')
    if economy is not None:
        missing_economy = [country['code'] for country in countries if economy.get(country['code']) is None]
        if missing_economy:
            raise ValueError('В источнике нет строк структуры экономики для ' + ', '.join(missing_economy)
                             + '. Сохраните книгу с листом gdp_str.')
    if ru_trade is not None:
        missing_ru = [country['code'] for country in countries
                      if not all(any(isinstance((ru_trade.get(country['code']) or {}).get(f'{side}_name_{index}'), str)
                                     and (numeric((ru_trade.get(country['code']) or {}).get(f'{side}_value_{index}')) or 0) > 0
                                     for index in range(1, 11)) for side in ('imp_ru', 'exp_ru'))]
        if missing_ru:
            raise ValueError('В источнике нет данных торговли с Россией для ' + ', '.join(missing_ru)
                             + '. Сохраните книгу или укажите --ru-trade-source.')
    if trade is not None:
        missing_trade = []
        for country in countries:
            trade_record = trade.get(country['code']) or {}
            complete = all(isinstance(trade_record.get(f'{side}_p{i}'), str)
                           and trade_record[f'{side}_p{i}'].strip()
                           for side in ('import', 'export') for i in range(1, 6))
            complete = complete and all(isinstance(trade_record.get(f'{side}_c{i}'), str)
                                        and trade_record[f'{side}_c{i}'].strip()
                                        and numeric(trade_record.get(f'{side}_c{i}_total')) is not None
                                        and all(numeric(trade_record.get(f'{side}_c{i}_{suffix}')) is not None
                                                for suffix in ('p1', 'p2', 'p3', 'p4', 'p5', 'other'))
                                        for side in ('import', 'export') for i in range(1, 11))
            if not complete:
                missing_trade.append(country['code'])
        if missing_trade:
            raise ValueError('В источнике нет полных данных торговли для ' + ', '.join(missing_trade)
                             + '. Сохраните книгу или укажите --trade-source.')
    selected = {code.strip().upper() for code in only.split(',')} if only else None
    os.makedirs(legacy.COUNTRIES_DIR, exist_ok=True)
    notes = {}
    written = []
    for country in countries:
        record = table.get(country.get('nameImf', '')) or table.get(country.get('nameIMF', ''))
        if record is None:
            record = {}
        if energy_mix is not None:
            record = {key: value for key, value in record.items() if key not in ENERGY_FUELS}
            record.update(energy_mix.get(country['code']) or {})
        if education is not None:
            record = {key: value for key, value in record.items() if not education_data_key(key)}
            record.update(education.get(country['code']) or {})
        if tourism is not None:
            record = {key: value for key, value in record.items() if not tourism_data_key(key)}
            record.update(tourism.get(country['code']) or {})
        if health is not None:
            record = {key: value for key, value in record.items() if not health_data_key(key)}
            record.update(health.get(country['code']) or {})
            record['fert'] = record.get('fert_rate')
            record['fert_year'] = record.get('fert_rate_year')
            record['fert_rank'] = record.get('fert_rate_rank')
        if review is not None:
            record = {key: value for key, value in record.items() if not review_data_key(key)}
            record.update(review.get(country['code']) or {})
        if trade is not None:
            record = {key: value for key, value in record.items() if not trade_data_key(key)}
            record.update({key: value for key, value in (trade.get(country['code']) or {}).items() if trade_data_key(key)})
        if ru_trade is not None:
            record = {key: value for key, value in record.items()
                      if not ru_trade_data_key(key) or key in RU_TRADE_CARD_FIELDS}
            record.update(ru_trade.get(country['code']) or {})
        if economy is not None:
            record = {key: value for key, value in record.items() if not economy_data_key(key)}
            record.update(economy.get(country['code']) or {})
        if resources is not None:
            record = {key: value for key, value in record.items() if not resources_data_key(key)}
            record.update(resources.get(country['code']) or {})
        if ratings is not None:
            record = {key: value for key, value in record.items() if not ratings_data_key(key)}
            record.update(ratings.get(country['code']) or {})
        if languages_ethnicity is not None:
            record = {key: value for key, value in record.items() if not language_ethnicity_data_key(key)}
            record.update(languages_ethnicity.get(country['code']) or {})
        if news is not None:
            record = {key: value for key, value in record.items() if not news_data_key(key)}
            record.update(news.get(country['code']) or {})
        country_notes = legacy.build_notes(record) if not review_only and not trade_only and not ru_trade_only and not econ_only and not resources_only and not ratings_only and not languages_ethnicity_only and not news_only else {}
        if country_notes:
            notes[country['code']] = country_notes
        if selected and country['code'] not in selected:
            continue
        if education_only and not education.get(country['code']):
            continue
        content = news_content(country, record, legacy) if news_only else languages_ethnicity_content(country, record) if languages_ethnicity_only else source_content(country, record, legacy)
        target = os.path.join(legacy.COUNTRIES_DIR, f"{country['code']}.json")
        if gdp_only and os.path.exists(target):
            with open(target, encoding='utf-8') as stream:
                content = merge_gdp(json.load(stream), content)
        elif energy_only and os.path.exists(target):
            with open(target, encoding='utf-8') as stream:
                content = merge_energy(json.load(stream), content)
        elif education_only and os.path.exists(target):
            with open(target, encoding='utf-8') as stream:
                content = merge_education(json.load(stream), content)
        elif tourism_only and os.path.exists(target):
            with open(target, encoding='utf-8') as stream:
                content = merge_tourism(json.load(stream), content)
        elif health_only and os.path.exists(target):
            with open(target, encoding='utf-8') as stream:
                content = merge_health(json.load(stream), content)
        elif review_only and os.path.exists(target):
            with open(target, encoding='utf-8') as stream:
                content = merge_review(json.load(stream), content)
        elif trade_only and os.path.exists(target):
            with open(target, encoding='utf-8') as stream:
                content = merge_trade(json.load(stream), content)
        elif ru_trade_only and os.path.exists(target):
            with open(target, encoding='utf-8') as stream:
                content = merge_ru_trade(json.load(stream), content)
        elif econ_only and os.path.exists(target):
            with open(target, encoding='utf-8') as stream:
                content = merge_economy(json.load(stream), content)
        elif resources_only and os.path.exists(target):
            with open(target, encoding='utf-8') as stream:
                content = merge_resources(json.load(stream), content)
        elif ratings_only and os.path.exists(target):
            with open(target, encoding='utf-8') as stream:
                content = merge_ratings(json.load(stream), content)
        elif languages_ethnicity_only and os.path.exists(target):
            with open(target, encoding='utf-8') as stream:
                content = merge_languages_ethnicity(json.load(stream), content)
        elif news_only and os.path.exists(target):
            with open(target, encoding='utf-8') as stream:
                content = merge_news(json.load(stream), content)
        if full_import:
            from water_content import merge_water, preserve_water
            current_water = {}
            if os.path.exists(target):
                with open(target, encoding='utf-8') as stream:
                    current_water = json.load(stream)
            water_record = (direct_water or {}).get(country['code'])
            existing_chart = current_water.get('charts', {}).get('p2-water_chart')
            if water_record is not None or existing_chart:
                content = preserve_water(content, current_water)
            if water_record is not None:
                content = merge_water(content, water_record)
        with open(target, 'w', encoding='utf-8') as stream:
            json.dump(content, stream, ensure_ascii=False, indent=1, allow_nan=False)
        written.append(country['code'])
    if not gdp_only and not energy_only and not education_only and not tourism_only and not health_only and not review_only and not trade_only and not ru_trade_only and not econ_only and not resources_only and not ratings_only and not languages_ethnicity_only and not news_only:
        with open(legacy.NOTES, 'w', encoding='utf-8') as stream:
            json.dump(notes, stream, ensure_ascii=False, indent=1)
    print(f'Записано стран: {len(written)} – ' + ', '.join(written))
