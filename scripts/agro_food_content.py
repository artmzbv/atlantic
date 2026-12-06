"""Build exact source-data agro/food charts and merge partial tourism updates."""
from copy import deepcopy
from decimal import Decimal, ROUND_HALF_UP
import math
import re
from urllib.parse import urlparse
from agro_food_source import AGRO_FIELDS, AGRO_NAMES, FOOD_NAMES, FOOD_VALUES

CROPS = {'Rice': 'Рис', 'Other vegetables, fresh n.e.c.': 'Прочие овощи', 'Sugar cane': 'Сахарный тростник',
         'Cassava, fresh': 'Маниок', 'Oil palm fruit': 'Масличная пальма', 'Maize (corn)': 'Кукуруза', 'Wheat': 'Пшеница',
         'Other tropical fruits, n.e.c.': 'Прочие тропические фрукты', 'Coconuts, in shell': 'Кокосы',
         'Soya beans': 'Соя', 'Sugar beet': 'Сахарная свёкла', 'Cabbages': 'Капуста',
         'Onions and shallots, dry (excluding dehydrated)': 'Лук', 'Oranges': 'Апельсины', 'Sorghum': 'Сорго',
         'Potatoes': 'Картофель', 'Carrots and turnips': 'Морковь и репа', 'Dates': 'Финики', 'Tomatoes': 'Томаты', 'Barley': 'Ячмень',
         'Grapes': 'Виноград', 'Rape or colza seed': 'Рапс'}
AGRO_ID, FOOD_ID = 'p1-agro_chart', 'p2-food_chart'


def finite(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def para(value):
    return [[str(value)]]


def display(value, digits=0):
    amount = Decimal(str(value)).quantize(Decimal(1).scaleb(-digits), rounding=ROUND_HALF_UP)
    return f'{amount:,.{digits}f}'.replace(',', ' ').replace('.', ',')


def agro_key(key):
    return key in (*AGRO_FIELDS, *AGRO_NAMES) or key.startswith('agro_')


def food_key(key):
    return key in (*FOOD_NAMES, *FOOD_VALUES) or key.startswith('food_')


def agro_text_key(key):
    name = re.sub(r'^p\d+-', '', key)
    return name in AGRO_NAMES or name.startswith('agro_')


def food_text_key(key):
    return re.sub(r'^p\d+-', '', key).startswith('food_')


def agro_axis(maximum, minimum):
    """Use matching web/native bounds with five-percent data-span headroom."""
    span = maximum - minimum
    if span <= 0:
        return {'valUnit': 1, 'valMin': 0, 'valMax': 1}
    magnitude = math.floor(math.log10(span / 4))
    candidates = sorted({factor * 10 ** exponent
                         for exponent in range(magnitude - 2, magnitude + 3)
                         for factor in (1, 2, 2.5, 5, 10)})
    choices = []
    for step in candidates:
        lower = math.floor((minimum - .05 * span if minimum < 0 else 0) / step) * step
        upper = math.ceil((maximum + .05 * span) / step) * step
        tick_count = round((upper - lower) / step) + 1
        choices.append((step, lower, upper, tick_count))
    fitting = [choice for choice in choices if 4 <= choice[3] <= 6]
    step, lower, upper, _ = min(fitting or choices,
                              key=lambda choice: (abs(choice[3] - 5), (choice[2] - choice[1]) / span, choice[0]))
    return {'valUnit': step, 'valMin': lower, 'valMax': upper}


def build_agro(record, style):
    labels = {f'p1-{name}': para('') for name in (*AGRO_NAMES, 'agro_others')}
    if not record.get('agro_data_available'):
        match = re.search(r'\b20\d{2}\b', record.get('agro_source_note', ''))
        labels['p1-agro_info'] = para(f'Данные ФАО{f" за {match.group()} г." if match else ""} отсутствуют.' if record.get('agro_source_note') else '')
        return None, labels
    rows = []
    divisor = 1 if record.get('agro_source_unit') == 'million-tonnes' else 1000000
    for prefix in ('top_1', 'top_2', 'top_3', 'top_4', 'others'):
        source_name = record.get(prefix + '_production_name') if prefix != 'others' else 'Остальные'
        if not source_name or not finite(record.get(prefix + '_production_value')):
            continue
        get = lambda field: (record.get(prefix + '_' + field) or 0) / divisor
        prod, imp, proc, exp, stock = (get(field) for field in ('production_value', 'import_value', 'processed_value', 'export_value', 'stock_value'))
        residual = prod + imp + stock - proc - exp
        rows.append({'prefix': prefix, 'sourceName': source_name, 'name': CROPS.get(source_name, source_name),
                     'prod': prod, 'imp': imp, 'proc': proc, 'exp': exp, 'stockSupply': stock,
                     'stockUse': 0, 'rest': max(residual, 0), 'rawStock': stock,
                     'residual': residual, 'supply': prod + imp + stock,
                     'positiveSupply': prod + imp + max(stock, 0),
                     'use': proc + exp + max(residual, 0)})
    rows = sorted([row for row in rows if row['prefix'] != 'others'], key=lambda row: -max(row['supply'], row['use'])) + [row for row in rows if row['prefix'] == 'others']
    for index, name in enumerate(AGRO_NAMES):
        labels[f'p1-{name}'] = para(rows[index]['name'] if index < len(rows) and rows[index]['prefix'] != 'others' else '')
    labels['p1-agro_others'] = para('Остальные')
    year = record.get('agro_year')
    labels['p1-agro_info'] = para(f'Топ-4 культуры{f", {int(year)} г." if finite(year) else ""}, млн тонн')
    labels['p1-agro_source'] = para('Источник: ФАО, FAOSTAT SCL.')
    values = {name: [None] * 10 for name in ('rest', 'proc', 'exp', 'prod', 'stock', 'imp')}
    for pair, row in enumerate(reversed(rows)):
        even, odd = pair * 2, pair * 2 + 1
        for name in ('prod', 'imp'):
            values[name][even] = row[name] or None
        for name in ('rest', 'proc', 'exp'):
            values[name][odd] = row[name] or None
        values['stock'][even], values['stock'][odd] = row['stockSupply'] or None, row['stockUse'] or None
    maximum = max(max(row['positiveSupply'], row['use']) for row in rows)
    axis = agro_axis(maximum, min(0, *(row['rawStock'] for row in rows)))
    threshold = maximum * .07
    series = []
    for index, name in enumerate(('rest', 'proc', 'exp', 'prod', 'stock', 'imp')):
        template = style['series'][index]
        series.append({'name': template.get('name', name), 'color': template.get('color'), 'values': values[name],
                       'labels': {'points': {str(i): {'delete': True} for i, value in enumerate(values[name]) if value is not None and abs(value) < threshold}}})
    chart = {'categories': ['Ресурсы', 'Использование'] * 5, 'series': series, 'valAuto': True,
             'labelNumFmt': '0.0' if maximum < 10 else '0',
             'sourceUnit': record.get('agro_source_unit', 'tonnes'), 'valueScale': 1 / divisor,
             **axis, 'stockLayout': 'signed-resource-adjustment',
             'valueUnit': 'млн тонн', 'sourceYear': year, 'cropGroups': [row['name'] for row in rows],
             'sourceGroups': rows, 'nativeTitle': f'Сельское хозяйство, млн тонн{f", {int(year)} г." if finite(year) else ""}'}
    return chart, labels


def build_food(record, country_name, style):
    text = {f'p2-{name}': para('') for name in ('food_title', 'food_info', 'food_world_total', 'food_africa_total', 'food_country_total', 'food_source')}
    brief = record.get('food_comment_brief') or record.get('food_comment') or ''
    provider = record.get('food_comment_source') or ''
    url = record.get('food_comment_source_url') or ''
    parsed = urlparse(url)
    valid_url = parsed.scheme in ('https', 'http') and bool(parsed.netloc)
    comment = para(brief)
    if valid_url and brief:
        from import_gdp import linked_first_verb
        comment = [linked_first_verb(brief, url)]
    attribution = [['Источник: ', {'t': provider, 'href': url}]] if valid_url and provider else para(f'Источник: {provider}' if provider else '')
    text.update({'p2-food_comment': comment, 'p2-food_comment_brief': comment,
                 'p2-food_comment_full': para(record.get('food_comment') or ''),
                 'p2-food_comment_source': attribution})
    if not record.get('food_data_available') or not finite(record.get('food_country_total')) or not finite(record.get('food_world_total')):
        return None, text
    series = []
    for index, (name, value) in enumerate(reversed(list(zip(FOOD_NAMES, FOOD_VALUES)))):
        template = style['series'][index]
        valid = record.get(name) and finite(record.get(value))
        series.append({'name': record[name] if valid else '', 'color': template.get('color'),
                       'values': [None, record[value] if valid else None]})
    world, total, year = record['food_world_total'], record['food_country_total'], record.get('food_year')
    series.append({'name': '', 'color': style['series'][-1].get('color'), 'values': [world, None]})
    chart = {'categories': ['Мир', country_name], 'series': series, 'benchmarkScope': 'world',
             'benchmarkCategoryIndex': 0, 'countryCategoryIndex': 1, 'totals': [world, total],
             'sourceUnit': 'kcal/capita/day', 'sourceYear': year, 'valAuto': True,
             'nativeTitle': f'Калорийность рациона, ккал на человека в сутки{f", {int(year)} г." if finite(year) else ""}'}
    text.update({'p2-food_title': para('Основа потребления – ' + str(record[FOOD_NAMES[0]]).lower()),
                 'p2-food_info': para(f'Калорийность рациона, ккал на человека в сутки{f", {int(year)} г." if finite(year) else ""}'),
                 'p2-food_world_total': para(display(world)), 'p2-food_africa_total': para(display(world)),
                 'p2-food_country_total': para(display(total)), 'p2-food_source': para('Источник: ФАО, FAOSTAT.')})
    return chart, text


def merge_agro_food(current, records, styles):
    result = deepcopy(current)
    for section, data_predicate, text_predicate, chart_id, builder in (
            ('agro', agro_key, agro_text_key, AGRO_ID, lambda row: build_agro(row, styles['agro_chart'])),
            ('food', food_key, food_text_key, FOOD_ID, lambda row: build_food(row, current['name'], styles['food_chart']))):
        record = records.get(section)
        if record is None:
            continue
        for collection, predicate in (('data', data_predicate), ('text', text_predicate)):
            result[collection] = {key: value for key, value in result.get(collection, {}).items() if not predicate(key)}
        if section == 'food':
            previous = current.get('data', {})
            comment_keys = ('food_comment', 'food_comment_brief')
            if (record.get('food_comment_brief') or record.get('food_comment')) \
                    and all(record.get(key) == previous.get(key) for key in comment_keys):
                record = {**{key: previous[key] for key in ('food_comment_source', 'food_comment_source_url')
                             if key in previous}, **record}
        result['data'].update(record)
        chart, text = builder(record)
        result['text'].update(text)
        result.setdefault('charts', {}).pop(chart_id, None)
        if chart:
            result['charts'][chart_id] = chart
    return result


def fraction_text(value):
    amount = (Decimal(str(value)) * 100).quantize(Decimal('.1'), rounding=ROUND_HALF_UP)
    return (format(amount, 'f').rstrip('0').rstrip('.') or '0').replace('.', ',') + '%'


def build_outbound_tourism(record):
    """Build departure shares without normalizing rounded source fractions."""
    if record is None:
        return None, {}
    pairs = []
    for index in (*range(1, 6), 'rest'):
        key = f'outbound_departures_country_{index}'
        name, value = record.get(key), record.get(key + '_percent')
        if value is not None and (not finite(value) or not 0 <= value <= 1):
            raise ValueError(f'Tourism departure share must be an unscaled source fraction: {key}={value}')
        if isinstance(name, str) and name.strip() and finite(value) and value > 0:
            pairs.append((index, name.strip(), value))
    if not pairs:
        return None, {}
    year = record.get('outbound_departures_year')
    year = int(year) if finite(year) and year == int(year) and 1900 <= year <= 2100 else None
    title = f'Выездные поездки, доля в %{f", {year} г." if year else ""}'
    total = float(sum((Decimal(str(value)) for _, _, value in pairs), Decimal(0)))
    provider = record.get('tourism_source')
    provider = provider.strip() if isinstance(provider, str) else ''
    notes = [f'Источник: {provider}.'] if provider else []
    share_note = None
    if abs(total - 1) > len(pairs) * .005 + 1e-8:
        share_note = f'Сумма указанных долей выездных поездок – {fraction_text(total)}.'
        notes.append(share_note)
    elif abs(total - 1) > 1e-8:
        notes.append(f'Сумма долей – {fraction_text(total)} (округление в источнике).')
    chart = {'categories': [name for _, name, _ in pairs],
             'series': [{'name': 'Выездные туристические поездки', 'format': '0%',
                         'values': [value for _, _, value in pairs],
                         'labels': {'showVal': True, 'showPercent': False, 'numFmt': '0%'}}],
             'sourceUnit': 'fraction', 'valueScale': 1, 'sourceYear': year,
             'sourceBook': record.get('outbound_departures_source_book'),
             'sourceSheet': record.get('outbound_departures_source_sheet'),
             'sourceSumFraction': total, 'preserveSourceFractions': True,
             'sourceIndices': [index for index, _, _ in pairs], 'labelNumFmt': '0%',
             'nativeTitle': title}
    if share_note:
        chart['sourceShareNote'] = share_note
    text = {'p2-outbound_arrivals_info': para(title),
            'p2-outbound_arrivals_text': [
                [f'{name} – {fraction_text(value)}'] for _, name, value in pairs] + [[note] for note in notes],
            'p2-outbound_arrivals_note': para(' '.join(notes))}
    return chart, text


def merge_tourism_available(current, record):
    result = deepcopy(current)
    if record is None:
        return result
    data, text, charts = result.setdefault('data', {}), result.setdefault('text', {}), result.setdefault('charts', {})
    names = [f'inbound_arrivals_country_{index}' for index in (*range(1, 6), 'rest')]
    incoming = {key: value for key, value in record.items() if value is not None and value != '' and value != []}
    arrival_changed = any(key in incoming and incoming[key] != data.get(key) for key in [*names, *(name + '_percent' for name in names)])
    data.update(incoming)
    if arrival_changed:
        pairs = [(data.get(name), data.get(name + '_percent')) for name in names]
        pairs = [(name, value) for name, value in pairs if isinstance(name, str) and finite(value) and 0 < value <= 1]
        if pairs:
            charts['p2-inbound_arrivals_chart'] = {'categories': [name for name, _ in pairs],
                'series': [{'name': 'Въездные туристические прибытия', 'format': '0%', 'values': [value for _, value in pairs]}],
                'nativeTitle': 'Въездные прибытия, доля в %'}
            text['p2-inbound_arrivals_title'] = para('Откуда приезжают туристы')
            text['p2-tourism_info'] = para('Въездные прибытия, доля в %')
    outbound_fields = [f'outbound_departures_country_{index}{suffix}'
                       for index in (*range(1, 6), 'rest') for suffix in ('', '_percent')]
    if any(key in incoming for key in outbound_fields):
        outbound_chart, outbound_text = build_outbound_tourism(data)
        if outbound_chart:
            charts['p2-outbound_arrivals_chart'] = outbound_chart
            text.update(outbound_text)
    for field, year_slot, average_slot, caption_slot in (
            ('tour_dir_gdp', 'TextBox 3994', 'TextBox 3992', 'TextBox 3993'),
            ('tour_dir_empl', 'TextBox 3997', 'TextBox 3998', 'TextBox 3999')):
        if field not in incoming:
            continue
        value = incoming[field]
        if not finite(value) or not 0 <= value <= 1:
            raise ValueError(f'Tourism KPI must be an unscaled source fraction: {field}={value}')
        text[f'p2-{field}'] = para(fraction_text(value))
        year = data.get(field + '_year')
        text[f'p2-{year_slot}'] = para(f'{int(year)} г.' if finite(year) else '')
        text[f'p2-{field}_year'] = text[f'p2-{year_slot}']
        text[f'p2-{average_slot}'] = para('')
        text[f'p2-{caption_slot}'] = para('')
    if 'tour_dir_empl' in incoming:
        text['p2-TextBox 3996'] = para('Прямой вклад туризма в занятость, % общей занятости')
    if 'total_visitors_mln' in incoming:
        value = incoming['total_visitors_mln']
        text['p2-total_visitors_mln'] = para(f'{display(value * 1000)} тыс. чел.' if 0 < value < 1 else f'{display(value, 1)} млн чел.')
    return result
