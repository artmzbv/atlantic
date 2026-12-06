"""Build only the named politics block from source fields."""
from copy import deepcopy
import datetime
import json
from pathlib import Path
import re


def para(value):
    return [str(value)]


def date_text(value):
    if not value:
        return ''
    return datetime.datetime.fromisoformat(str(value)).strftime('%d.%m.%Y')


def years_text(value):
    if value is None:
        return ''
    count = int(value)
    word = 'лет' if 11 <= count % 100 <= 14 else 'год' if count % 10 == 1 else 'года' if count % 10 in (2, 3, 4) else 'лет'
    return f'{count} {word}' if count > 0 else 'менее года'


def policy_key(key):
    return key.startswith('pol_') or key == 'politics'


def policy_text_key(key):
    return re.sub(r'^p\d+-', '', key) in ('pol_text', 'pol_text_brief', 'pol_source', 'pol_territory', 'pol_note')


def linked(value, url):
    if not value or not url:
        return para(value)
    from import_gdp import first_verb, linked_first_verb, PREDICATE_PARTICIPLE
    return linked_first_verb(value, url) if first_verb(value) or PREDICATE_PARTICIPLE.search(value) else para(value)


def build_politics(record, country_code=None):
    post = record.get('pol_post') or ''
    leader = record.get('pol_leader') or ''
    who = ' '.join(part for part in (post[:1].upper()+post[1:] if post else '', leader) if part)
    date = date_text(record.get('pol_post_date'))
    office_since = f'На посту с {date} г.' if date else ''
    if date and post.casefold() == 'президент':
        presidency = re.search(r'\bПрезидент с (\d{2}\.\d{2}\.\d{4})\b', str(record.get('pol_entry_details') or ''), re.I)
        if presidency and presidency[1] != date:
            office_since = f'На посту с {presidency[1]} г. У власти с {date} г.'
    if date and post.casefold() == 'наследный принц и премьер-министр':
        office_since = f'Премьер-министр с {date} г.'
    office_since = office_since.replace(' г.', '\u00a0г.')
    years = years_text(record.get('pol_post_years'))
    tenure = f'{office_since} ({years})' if office_since and years else office_since
    entry = record.get('pol_post_entry') or ''
    female = country_code in {'JPN', 'MEX'} or leader in {'Санаэ Такаити', 'Клаудия Шейнбаум', 'Джорджа Мелони'}
    verb = 'Пришла' if female else 'Пришел'
    method = 'внутрипартийное собрание' if entry.lower() == 'внутрипартийное избрание' else entry[:1].lower() + entry[1:]
    came = f'{verb} к власти как политический преемник' if entry.lower() == 'политический преемник' \
        else f'{verb} к власти через {method}' if method else ''
    if re.match(r'^избран(?:а)?\b', entry, re.I):
        came = entry[:1].upper() + entry[1:]
    elections = record.get('pol_post_elections') or ''
    url = record.get('pol_source_url')
    full = [para('Фактический лидер'), para(who), para(tenure), linked(came, url), [],
            para('Следующие выборы'), linked(elections, url), [], [], []]
    election_note = elections
    if elections and not re.match(r'^Следующие выборы\b', elections, re.I):
        election_note = f'Следующие выборы: {elections}'
    brief = [para(' '.join(part for part in (who+'.' if who else '', office_since) if part)),
             linked(' '.join(part for part in (came+'.' if came else '', election_note) if part), url)]
    caption = Path(__file__).with_name('politics_source_caption.json')
    citation = json.loads(caption.read_text(encoding='utf-8-sig'))['paragraphs']
    text = {'p1-pol_text': full, 'p1-pol_text_brief': brief, 'p1-pol_source': citation}
    if record.get('pol_territory') is not None:
        from import_gdp import build_territory, TERRITORY_NOTE
        territory = build_territory(record)
        if territory:
            text.update(territory)
            text.update(TERRITORY_NOTE)
    return text


def merge_politics(current, record):
    result = deepcopy(current)
    data = result.setdefault('data', {})
    data.update(record)
    result.setdefault('text', {}).update(build_politics(data, current.get('code')))
    return result
