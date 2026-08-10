"""Справочник стран из data.xlsx → src/data/countries/list.json.

В таблице лежат названия в трёх вариантах: как их пишет МВФ, как Всемирный банк
и как по-русски. Первые два — ключи для стыковки с внешними датасетами,
третий показывается в интерфейсе.

Код страны (ISO 3166-1 alpha-3) в таблице не хранится, поэтому проставляется
здесь по названию. Несопоставленные страны не пропускаются молча — скрипт
о них сообщает и завершается с ошибкой.

Запуск:
    python scripts/import_countries.py
"""
import json
import os
import re
import sys
import unicodedata

import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, 'data.xlsx')
OUT = os.path.join(ROOT, 'src', 'data', 'countries', 'list.json')

# Ключ — название, приведённое к латинице без знаков препинания,
# поэтому «Côte d'Ivoire» и «Cote d'Ivoire» попадают в одну запись.
ISO3 = {
    'algeria': 'DZA', 'angola': 'AGO', 'benin': 'BEN', 'botswana': 'BWA',
    'burkinafaso': 'BFA', 'burundi': 'BDI', 'caboverde': 'CPV', 'cameroon': 'CMR',
    'centralafricanrepublic': 'CAF', 'chad': 'TCD', 'comoros': 'COM',
    'congodemrepofthe': 'COD', 'congodemrep': 'COD', 'congorepublicof': 'COG',
    'congorep': 'COG', 'cotedivoire': 'CIV', 'djibouti': 'DJI', 'egypt': 'EGY',
    'egyptarabrep': 'EGY', 'equatorialguinea': 'GNQ', 'eritrea': 'ERI',
    'eswatini': 'SWZ', 'ethiopia': 'ETH', 'gabon': 'GAB', 'gambiathe': 'GMB',
    'ghana': 'GHA', 'guinea': 'GIN', 'guineabissau': 'GNB', 'kenya': 'KEN',
    'lesotho': 'LSO', 'liberia': 'LBR', 'libya': 'LBY', 'madagascar': 'MDG',
    'malawi': 'MWI', 'mali': 'MLI', 'mauritania': 'MRT', 'mauritius': 'MUS',
    'morocco': 'MAR', 'mozambique': 'MOZ', 'namibia': 'NAM', 'niger': 'NER',
    'nigeria': 'NGA', 'rwanda': 'RWA', 'senegal': 'SEN', 'seychelles': 'SYC',
    'sierraleone': 'SLE', 'somalia': 'SOM', 'somaliafedrep': 'SOM',
    'southafrica': 'ZAF', 'southsudanrepublicof': 'SSD', 'southsudan': 'SSD',
    'sudan': 'SDN', 'saotomeandprincipe': 'STP', 'tanzania': 'TZA', 'togo': 'TGO',
    'tunisia': 'TUN', 'uganda': 'UGA', 'westernsahara': 'ESH', 'zambia': 'ZMB',
    'zimbabwe': 'ZWE',
}


def normalize(name):
    """«Congo, Dem. Rep. of the» → «congodemrepofthe»."""
    plain = unicodedata.normalize('NFKD', str(name))
    plain = ''.join(c for c in plain if not unicodedata.combining(c))
    return re.sub(r'[^a-z]', '', plain.lower())


def main():
    wb = openpyxl.load_workbook(SOURCE, read_only=True, data_only=True)
    ws = wb.worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    wb.close()

    # Колонки ищутся по заголовку, а не по позиции: в таблицу дописываются
    # новые столбцы (так появился name_ABR между name_WB и name_ru),
    # и на позициях названия начинают разъезжаться.
    header = [str(c).strip() if c is not None else '' for c in rows[0]]
    column = {name: index for index, name in enumerate(header)}
    missing = [c for c in ('name_IMF', 'name_WB', 'name_ru') if c not in column]
    if missing:
        print('В таблице нет колонок:', ', '.join(missing))
        sys.exit(1)

    def cell(row, name):
        index = column[name]
        return row[index] if index < len(row) else None

    countries = []
    unknown = []
    excluded = []

    for row in rows[1:]:
        name_imf = cell(row, 'name_IMF')
        name_wb = cell(row, 'name_WB')
        name_ru = cell(row, 'name_ru')
        if not name_imf and not name_wb:
            continue

        # Без русского названия страна не попадает в дашборд: показывать
        # её в дропдауне нечем. Так из рассмотрения вышла Западная Сахара —
        # её строку убрали из таблицы целиком.
        if not str(name_ru or '').strip():
            excluded.append(str(name_imf or name_wb).strip())
            continue

        code = ISO3.get(normalize(name_imf or '')) or ISO3.get(normalize(name_wb or ''))
        if not code:
            unknown.append(name_imf or name_wb)
            continue

        countries.append({
            'code': code,
            'name': (name_ru or name_imf or '').strip(),
            'nameImf': (name_imf or '').strip(),
            # Западной Сахары нет в базе Всемирного банка — поле остаётся пустым
            'nameWb': (name_wb or '').strip(),
        })

    if unknown:
        print('Не удалось определить код ISO3:', ', '.join(map(str, unknown)))
        sys.exit(1)

    countries.sort(key=lambda item: item['name'])
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(countries, f, ensure_ascii=False, indent=2)

    without_wb = [c['name'] for c in countries if not c['nameWb']]
    print(f'Стран: {len(countries)} → {OUT}')
    if excluded:
        print(f'  исключены (нет русского названия): {", ".join(excluded)}')
    if without_wb:
        print(f'  без названия во Всемирном банке: {", ".join(without_wb)}')


if __name__ == '__main__':
    main()
