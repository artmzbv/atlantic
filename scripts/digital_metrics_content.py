"""Merge only internet use, its rank/year, and the count of data centers."""
from copy import deepcopy
from decimal import Decimal, ROUND_HALF_UP

TEXT_KEYS = frozenset({'p2-ind_internet', 'p2-ind_internet_year', 'p2-ind_internet_rank',
                       'p2-ind_internet_caption', 'p2-ind_internet_source', 'p2-datacenters', 'p2-datacenters_caption', 'p2-datacenters_rank',
                       'p2-median_speed_fixed_internet_ookla', 'p2-median_speed_fixed_internet_ookla_caption',
                       'p2-median_speed_fixed_internet_ookla_source', 'p2-price_mob_internet',
                       'p2-price_mob_internet_caption', 'p2-price_mob_internet_year', 'p2-price_mob_internet_rank',
                       'p2-price_mob_internet_source', 'p2-made_rec_paym', 'p2-made_rec_paym_year',
                       'p2-made_rec_paym_caption', 'p2-made_rec_paym_source', 'p2-benchmark_made_rec_paym_value',
                       'p2-benchmark_made_rec_paym_name', 'p2-benchmark_made_rec_paym_year',
                       'p2-benchmark_made_rec_paym_caption', 'p2-digit_source'})


def digital_metric_data_key(key):
    prefixes = ('ind_internet_', 'data_centers_', 'datacenters_', 'median_speed_fixed_internet_ookla_',
                'price_mob_internet_', 'made_rec_paym_', 'benchmark_made_rec_paym_', 'fixed_speed_average_ispreview_')
    return key in {'datacenters_year', 'datacenters_source_sheet', 'ind_internet', 'data_centers',
                   'median_speed_fixed_internet_ookla', 'price_mob_internet', 'made_rec_paym', 'fixed_speed_average_ispreview',
                   'digital_metrics_source_sheet', 'digital_metrics_profile', 'digital_metric_sources_template_sha256'} \
        or key.startswith(prefixes)


def formatted(value, digits=0, suffix=''):
    if value is None:
        return ''
    amount = Decimal(str(value)).quantize(Decimal('1').scaleb(-digits), rounding=ROUND_HALF_UP)
    return format(amount, f'.{digits}f').replace('.', ',') + suffix


def build_extended_digital(record):
    if 'made_rec_paym' not in record:
        return {}
    payment = record['made_rec_paym']
    payment_year = record['made_rec_paym_year'] if payment is not None else None
    benchmark = record['benchmark_made_rec_paym_value']
    benchmark_year = record['benchmark_made_rec_paym_year']
    benchmark_name = record['benchmark_made_rec_paym_name'] or ''
    benchmark_caption = benchmark_name.replace('\n', ' ') + (f', {benchmark_year} г.' if benchmark_year else '')
    text = {
        'p2-median_speed_fixed_internet_ookla': [[formatted(record['median_speed_fixed_internet_ookla'])]],
        'p2-median_speed_fixed_internet_ookla_caption': [['Медианная скорость загрузки по ШПД, Мбит/с']],
        'p2-median_speed_fixed_internet_ookla_source': [['Источник: Ookla']],
        'p2-made_rec_paym': [[formatted(Decimal(str(payment))*100, suffix='%') if payment is not None else '']],
        'p2-made_rec_paym_year': [[f'{payment_year} г.' if payment_year else '']],
        'p2-made_rec_paym_caption': [[f'Доля населения 15+, получавшего цифровые платежи{", "+str(payment_year)+" г." if payment_year else ""}']],
        'p2-made_rec_paym_source': [['Источник: Global Findex']],
        'p2-benchmark_made_rec_paym_value': [[formatted(Decimal(str(benchmark))*100, suffix='%') if benchmark is not None else '']],
        'p2-benchmark_made_rec_paym_name': [[line] for line in benchmark_name.split('\n')],
        'p2-benchmark_made_rec_paym_year': [[f'{benchmark_year} г.' if benchmark_year else '']],
        'p2-benchmark_made_rec_paym_caption': [[benchmark_caption]],
        'p2-digit_source': [
            ['Источник: пользователи Интернета – ', {'t':'World Bank', 'href':record['ind_internet_source_url']},
             ', цифровые платежи – Global Findex, ЦОДы – Data Center Map,'],
            ['Цены – Bestbroadbanddeals, медианная скорость – Ookla'],
        ],
    }
    if 'price_mob_internet' in record:
        price_digits = 1 if '.0' in record.get('price_mob_internet_number_format', '') else 0
        rank, scope = record['price_mob_internet_rank'], record['price_mob_internet_rank_scope']
        year = record['price_mob_internet_year']
        text.update({
            'p2-price_mob_internet': [[formatted(record['price_mob_internet'], price_digits)]],
            'p2-price_mob_internet_caption': [['мобильные данные, 1 ГБ']],
            'p2-price_mob_internet_year': [[f'{year} г.' if year else '']],
            'p2-price_mob_internet_rank': [[f'{rank}/{scope}' if rank is not None else '']],
            'p2-price_mob_internet_source': [['Источник: Bestbroadbanddeals']],
        })
    return text


def build_digital_metrics(record):
    year, rank = record['ind_internet_year'], record['ind_internet_rank']
    amount = formatted(record['ind_internet'], suffix='%')
    text = {'p2-ind_internet': [[amount]],
            'p2-ind_internet_year': [[f'{year} г.' if year else '']],
            'p2-ind_internet_rank': [[f'{rank}/{record["ind_internet_rank_scope"]}' if rank is not None else '']],
            'p2-ind_internet_caption': [[f'Интернет, {year} г.' if year else 'Интернет']],
            'p2-ind_internet_source': [['Источник: ', {'t': record['ind_internet_source'], 'href': record['ind_internet_source_url']}]],
            'p2-datacenters': [[formatted(record['data_centers'])]],
            'p2-datacenters_caption': [['ЦОДы в каталоге']]}
    if 'datacenters_rank' in record:
        rank = record['datacenters_rank']
        text['p2-datacenters_rank'] = [[f'{rank}-е' if rank is not None else '']]
    text.update(build_extended_digital(record))
    return text


def merge_digital_metrics(current, record):
    result = deepcopy(current)
    result.setdefault('data', {}).update(record)
    result.setdefault('text', {}).update(build_digital_metrics(record))
    return result


def non_digital_metrics(current):
    result = deepcopy(current)
    result['data'] = {key: value for key, value in result.get('data', {}).items() if not digital_metric_data_key(key)}
    result['text'] = {key: value for key, value in result.get('text', {}).items() if key not in TEXT_KEYS}
    return result
