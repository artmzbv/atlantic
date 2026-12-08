"""Build only debt text and the exact debt treemap from source percentage points."""
from copy import deepcopy
from decimal import Decimal, ROUND_HALF_UP
import re

CHART_ID = 'p1-debt_treemap'
RAW_KEYS = frozenset({'ppg_debt_to_gdp_pct', 'multilateral_gdp', 'bonds_gdp',
                      'top1_debt_country', 'top1_debt_value', 'top2_debt_country', 'top2_debt_value'})
CREDITORS = {'Japan': 'Япония', 'Russian Federation': 'Россия', 'Germany, Fed. Rep. of': 'Германия',
             'France': 'Франция', 'Kuwait': 'Кувейт', 'China': 'Китай', 'Sweden': 'Швеция',
             'United Arab Emirates': 'ОАЭ'}


def debt_data_key(key):
    return key in RAW_KEYS or (key.startswith('debt_') and key not in {'debt_av', 'debt_$_mln', 'debt_$_bln'})


def debt_text_key(key):
    return bool(re.match(r'^p\d+-debt_(?:title|caption|source|note)(?:#\d+)?$', key))


def build_debt_chart(record):
    if record['debt_status'] != 'reported':
        return None
    nodes = []
    for path, key, color in [(['Международные организации', 'Международные организации'], 'multilateral_gdp', '#80B5DC'),
                             (['Облигации', 'Облигации'], 'bonds_gdp', '#C0DAEE')]:
        if record[key] > 0:
            nodes.append({'path': path, 'value': record[key] / 100, 'color': color})
    for index in (1, 2):
        value = record[f'top{index}_debt_value']
        if value > 0:
            raw = record[f'top{index}_debt_country']
            nodes.append({'path': ['Двусторонние кредиты', CREDITORS.get(raw, raw)],
                          'value': value / 100, 'color': '#112C3F'})
    if record['debt_others'] > 0:
        nodes.append({'path': ['Двусторонние кредиты', 'Другие'], 'value': record['debt_others'] / 100, 'color': '#112C3F'})
    return {'kind': 'treemap', 'nodes': nodes, 'empty': False,
            'sourceYear': record['debt_year'], 'sourceUnit': 'percent-gdp', 'valueScale': .01,
            'totalShare': record['ppg_debt_to_gdp_pct'] / 100,
            'nativeTitle': f'Внешний публичный и гарантированный долг, {record["debt_year"]} г., % ВВП'}


def build_debt_text(record):
    year = record['debt_year']
    total = record['ppg_debt_to_gdp_pct']
    level = 'нет данных' if total is None else f'{Decimal(str(total)).quantize(Decimal("1"), rounding=ROUND_HALF_UP)}% ВВП'
    caption = [[f'Внешний публичный и гарантированный долг в {year} г. – {level}']]
    if record.get('debt_level'):
        caption.append(['Риск невыплаты – ', record['debt_level']])
    source = record.get('debt_source') or ''
    urls = record.get('debt_source_urls') or []
    source_text = [['Источник: ', {'t': source, 'href': urls[0]}]] if source and urls else [[f'Источник: {source}' if source else '']]
    note = [[record.get('debt_alt_comment') or '']]
    gg_value = record.get('debt_gg_external_debt_gdp_pct')
    gg_year = record.get('debt_gg_year')
    if record['debt_status'] == 'unavailable' and gg_value is not None and gg_year is not None:
        amount = Decimal(str(gg_value)).quantize(Decimal('1'), rounding=ROUND_HALF_UP)
        note = [[f'Внешний долг сектора госуправления – {amount}% ВВП, {gg_year} г.']]
        comment = record.get('debt_alt_comment') or ''
        note.extend([[part] for part in re.split(r'(?<=\.)\s+(?=[А-ЯA-Z])', comment, maxsplit=1) if part])
        if record.get('debt_gg_source'):
            period = record.get('debt_gg_period') or f'{gg_year} г.'
            source_text = [[f'Источник: {record["debt_gg_source"]}, {period}, сектор госуправления. PPG – нет данных.']]
    return {'p1-debt_title': [['Финансы']], 'p1-debt_caption': caption,
            'p1-debt_source': source_text, 'p1-debt_note': note}


def merge_debt(current, record):
    result = deepcopy(current)
    result.setdefault('data', {}).update(record)
    result.setdefault('text', {}).update(build_debt_text(record))
    chart = build_debt_chart(record)
    result.setdefault('charts', {}).pop(CHART_ID, None)
    if chart is not None:
        result['charts'][CHART_ID] = chart
    return result


def non_debt(current):
    result = deepcopy(current)
    result['data'] = {k: v for k, v in result.get('data', {}).items() if not debt_data_key(k)}
    result['text'] = {k: v for k, v in result.get('text', {}).items() if not debt_text_key(k)}
    result['charts'] = {k: v for k, v in result.get('charts', {}).items() if k != CHART_ID}
    return result
