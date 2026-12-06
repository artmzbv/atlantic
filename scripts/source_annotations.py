"""The three requested investor/tourism annotations, separate from numeric chart data."""
from copy import deepcopy
from urllib.parse import urlparse

INVESTORS_SOURCE = 'МВФ'
INVESTORS_CAPTION = 'Источник: МВФ (IMF DIP), 2024 г.'
RUSSIA_NOTE = '(по российской юрисдикции, не учитываются вложения через др. страны)'
DATA_KEYS = frozenset({'investors_source', 'investors_source_url', 'investors_russia_note',
                       'tourism_source', 'tourism_source_url', 'tourism_source_urls'})
TEXT_KEYS = frozenset({'p1-investors_source', 'p1-investors_russia_note', 'p2-tourism_source'})


def valid_url(value):
    if not isinstance(value, str):
        return False
    parsed = urlparse(value)
    return parsed.scheme in ('https', 'http') and bool(parsed.netloc)


def annotation_fields(record):
    provider = record.get('tourism_source')
    provider = provider.strip() if isinstance(provider, str) else None
    urls = list(dict.fromkeys(url for url in record.get('tour_source_urls', record.get('tourism_source_urls', [])) or [] if valid_url(url)))
    explicit = record.get('tourism_source_url')
    preferred = explicit if valid_url(explicit) else next((url for url in urls if 'factsheet' in url and (urlparse(url).hostname or '').endswith('wttc.org')), urls[0] if urls else None)
    return {'investors_source': INVESTORS_SOURCE, 'investors_source_url': None,
            'investors_russia_note': RUSSIA_NOTE, 'tourism_source': provider,
            'tourism_source_url': preferred, 'tourism_source_urls': urls}


def annotation_text(record):
    data = annotation_fields(record)
    provider = data['tourism_source']
    citation = [['']]
    if provider:
        citation = [['Источник: ', {'t': provider, 'href': data['tourism_source_url']}]] \
            if data['tourism_source_url'] else [[f'Источник: {provider}']]
    return {'p1-investors_source': [[INVESTORS_CAPTION]],
            'p1-investors_russia_note': [[RUSSIA_NOTE]], 'p2-tourism_source': citation}


def merge_annotations(current, fields):
    result = deepcopy(current)
    result.setdefault('data', {}).update({key: value for key, value in fields.items() if key in DATA_KEYS})
    result.setdefault('text', {}).update(annotation_text(fields))
    return result


def non_annotations(current):
    result = deepcopy(current)
    result['data'] = {key: value for key, value in result.get('data', {}).items() if key not in DATA_KEYS}
    result['text'] = {key: value for key, value in result.get('text', {}).items() if key not in TEXT_KEYS}
    return result
