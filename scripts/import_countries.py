"""Справочник стран из листа Sheet1 книги data.xlsx.

Порядок строк Excel сохраняется. ISO3 берётся из явной колонки, если она есть,
или определяется по русскому названию и названиям МВФ/Всемирного банка.
Книга открывается только для чтения; ошибки формул не становятся названиями.
"""

import argparse
from collections import Counter
import json
import os
import re
import sys
import unicodedata

from workbook_source import clean_cell_value, read_workbook_table, SHEET_NAME


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, 'data.xlsx')
OUT = os.path.join(ROOT, 'src', 'data', 'countries', 'list.json')
COUNTRY_NAMES = {
    'BRN': ('Бруней', 'Brunei Darussalam', 'Brunei Darussalam'),
    'VNM': ('Вьетнам', 'Vietnam', 'Viet Nam'),
    'IDN': ('Индонезия', 'Indonesia', 'Indonesia'),
    'CHN': ('Китай', "China, People's Republic of", 'China'),
    'MYS': ('Малайзия', 'Malaysia', 'Malaysia'),
    'SGP': ('Сингапур', 'Singapore', 'Singapore'),
    'THA': ('Таиланд', 'Thailand', 'Thailand'),
    'PHL': ('Филиппины', 'Philippines', 'Philippines'),
    'USA': ('США', 'United States', 'United States'),
    'KOR': ('Республика Корея', 'Korea, Republic of', 'Korea, Rep.'),
    'JPN': ('Япония', 'Japan', 'Japan'),
    'MEX': ('Мексика', 'Mexico', 'Mexico'),
    'BRA': ('Бразилия', 'Brazil', 'Brazil'),
    'IND': ('Индия', 'India', 'India'),
    'SAU': ('Саудовская Аравия', 'Saudi Arabia', 'Saudi Arabia'),
    'TUR': ('Турция', 'Türkiye, Republic of', 'Turkiye'),
    'ZAF': ('ЮАР', 'South Africa', 'South Africa'),
    'DEU': ('Германия', 'Germany', 'Germany'),
    'ITA': ('Италия', 'Italy', 'Italy'),
    'GBR': ('Великобритания', 'United Kingdom', 'United Kingdom'),
    'FRA': ('Франция', 'France', 'France'),
    'CAN': ('Канада', 'Canada', 'Canada'),
    'AUS': ('Австралия', 'Australia', 'Australia'),
    'ARG': ('Аргентина', 'Argentina', 'Argentina'),
    'UZB': ('Узбекистан', 'Uzbekistan', 'Uzbekistan'),
    'KAZ': ('Казахстан', 'Kazakhstan', 'Kazakhstan'),
    'ARM': ('Армения', 'Armenia', 'Armenia'),
    'ARE': ('Объединенные Арабские Эмираты', 'United Arab Emirates', 'United Arab Emirates'),
    'KGZ': ('Кыргызстан', 'Kyrgyz Republic', 'Kyrgyz Republic'),
    'TJK': ('Таджикистан', 'Tajikistan', 'Tajikistan'),
    'TKM': ('Туркменистан', 'Turkmenistan', 'Turkmenistan'),
    'AZE': ('Азербайджан', 'Azerbaijan', 'Azerbaijan'),
    'BLR': ('Беларусь', 'Belarus', 'Belarus'),
    'CUB': ('Куба', 'Cuba', 'Cuba'),
}
COUNTRY_CODES = tuple(COUNTRY_NAMES)


def normalize(value):
    plain = unicodedata.normalize('NFKD', str(value or '')).casefold()
    plain = ''.join(character for character in plain if not unicodedata.combining(character))
    return re.sub(r'[^a-zа-яё0-9]', '', plain)


ISO3 = {
    normalize(name): code
    for code, names in COUNTRY_NAMES.items() for name in (*names, code)
}
ISO3.update({
    normalize(name): code
    for name, code in {
        'Kyrgyzstan': 'KGZ', 'Киргизия': 'KGZ', 'Белоруссия': 'BLR',
        'ОАЭ': 'ARE', 'United Arab Emirates (the)': 'ARE',
        'Turkey': 'TUR', 'Türkiye': 'TUR', 'Republic of Türkiye': 'TUR',
        'Republic of South Africa': 'ZAF', 'Южно-Африканская Республика': 'ZAF',
        'Brunei': 'BRN', 'Бруней-Даруссалам': 'BRN',
        "People's Republic of China": 'CHN', 'PR China': 'CHN',
        'Китайская Народная Республика': 'CHN',
        'United States of America': 'USA', 'US': 'USA',
        'Соединённые Штаты Америки': 'USA', 'Соединенные Штаты': 'USA',
        'Republic of Korea': 'KOR', 'South Korea': 'KOR', 'Korea, South': 'KOR',
        'Южная Корея': 'KOR', 'Корея, Республика': 'KOR',
    }.items()
})

HEADER_ALIASES = {
    'code': {'iso', 'iso3', 'isoalpha3', 'iso31661alpha3', 'countryiso3', 'countrycode', 'code', 'кодiso3', 'кодстраны'},
    'nameImf': {'nameimf', 'imfname', 'countryimf', 'названиемвф'},
    'nameWb': {'namewb', 'wbname', 'countrywb', 'названиевб'},
    'name': {'nameru', 'namеru', 'russianname', 'countryru', 'название', 'страна'},
}


def identity_columns(headers):
    found = {}
    for field, aliases in HEADER_ALIASES.items():
        matches = [index for index, header in enumerate(headers) if normalize(header) in aliases]
        if len(matches) > 1:
            raise ValueError(f'Несколько колонок задают {field}: {", ".join(str(index + 1) for index in matches)}')
        if matches:
            found[field] = matches[0]
    if not found:
        raise ValueError('Нет колонок ISO3 или названий стран: name_IMF, name_WB, name_ru')
    return found


def row_identity(row, columns):
    return {
        field: clean_cell_value(row[index]) if index < len(row) else None
        for field, index in columns.items()
    }


def country_code(identity, row_number):
    explicit = str(identity.get('code') or '').strip().upper()
    names = [identity.get(field) for field in ('nameImf', 'nameWb', 'name')]
    inferred = {ISO3[normalize(name)] for name in names if normalize(name) in ISO3}
    if explicit:
        if not re.fullmatch(r'[A-Z]{3}', explicit):
            raise ValueError(f'Строка {row_number}: некорректный ISO3 {explicit!r}')
        inferred.add(explicit)
    if len(inferred) > 1:
        raise ValueError(f'Строка {row_number}: ISO3 и названия указывают на разные страны: {", ".join(sorted(inferred))}')
    if not inferred:
        label = next((str(name) for name in names if name), explicit or 'без названия')
        raise ValueError(f'Строка {row_number}: не удалось определить ISO3 для {label!r}')
    return inferred.pop()


def build_country_list(headers, rows, expected_codes=COUNTRY_CODES, warnings=None):
    """Строит справочник в исходном порядке; неполная или дублирующаяся выборка – ошибка."""
    columns = identity_columns(headers)
    countries = []
    seen = {}
    expected = set(expected_codes) if expected_codes is not None else set(COUNTRY_CODES)
    for row_number, row in enumerate(rows, start=2):
        identity = row_identity(row, columns)
        if not any(identity.values()):
            continue
        code = country_code(identity, row_number)
        if code not in expected or code not in COUNTRY_NAMES:
            raise ValueError(f'Строка {row_number}: страна {code} не входит в текущую выборку')
        if code in seen:
            raise ValueError(f'Строки {seen[code]} и {row_number}: страна {code} указана дважды')
        seen[code] = row_number
        defaults = dict(zip(('name', 'nameImf', 'nameWb'), COUNTRY_NAMES[code]))
        record = {'code': code}
        for field in ('name', 'nameImf', 'nameWb'):
            value = identity.get(field)
            if value is not None and not isinstance(value, str):
                raise ValueError(f'Строка {row_number}: {field} должен быть текстом')
            record[field] = (value or defaults[field]).strip()
            if not value and warnings is not None:
                warnings.append(f'Строка {row_number}, {code}: {field} взято из справочника ISO3')
        countries.append(record)
    missing = expected - seen.keys()
    if missing:
        raise ValueError('В Sheet1 отсутствуют страны: ' + ', '.join(code for code in COUNTRY_CODES if code in missing))
    return countries


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', default=SOURCE, help='исходная книга Excel')
    parser.add_argument('--out', default=OUT, help='выходной справочник JSON')
    parser.add_argument('--sheet', default=SHEET_NAME, help='лист книги, по умолчанию Sheet1')
    args = parser.parse_args(argv)
    try:
        table = read_workbook_table(args.source, args.sheet)
        warnings = []
        countries = build_country_list(table.headers, table.rows, warnings=warnings)
    except (OSError, ValueError) as error:
        print(f'Ошибка импорта справочника: {error}', file=sys.stderr)
        return 1
    output = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(output), exist_ok=True)
    temporary = output + '.tmp'
    with open(temporary, 'w', encoding='utf-8') as stream:
        json.dump(countries, stream, ensure_ascii=False, indent=2)
        stream.write('\n')
    os.replace(temporary, output)
    columns = identity_columns(table.headers)
    active_rows = {number for number, row in zip(table.row_numbers, table.rows) if any(row_identity(row, columns).values())}
    errors = Counter(error['error'] for error in table.errors if error['row'] in active_rows)
    print(f'Стран: {len(countries)} – {output}')
    print('Порядок из Excel: ' + ', '.join(country['code'] for country in countries))
    if errors:
        print('Ошибки ячеек считаются пропусками: ' + ', '.join(f'{code}: {count}' for code, count in sorted(errors.items())))
    for warning in warnings:
        print('  ' + warning)
    return 0


if __name__ == '__main__':
    sys.exit(main())
