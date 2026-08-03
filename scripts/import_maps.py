"""Карты стран Африки → статические ресурсы дашборда.

Исходные PNG названы по-английски и лежат в папке ``africa_map_src``.
В публичную папку они копируются под устойчивыми ISO-кодами, чтобы веб,
PowerPoint-экспорт и список стран использовали одну и ту же привязку.

Запуск:
    python scripts/import_maps.py
"""
import json
import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, 'africa_map_src')
OUTPUT = os.path.join(ROOT, 'public', 'africa_map')
COUNTRIES = os.path.join(ROOT, 'src', 'data', 'countries', 'list.json')

SPECIAL_FILES = {
    'GMB': 'Gambia.png',
    'COD': 'Democratic Republic of the Congo.png',
    'COG': 'Republic of the Congo.png',
}


def source_file(country):
    candidates = [
        SPECIAL_FILES.get(country['code']),
        f"{country.get('nameImf', '')}.png",
        f"{country.get('nameWb', '')}.png",
    ]
    for name in candidates:
        if name and os.path.isfile(os.path.join(SOURCE, name)):
            return name
    return None


def main():
    with open(COUNTRIES, encoding='utf-8') as stream:
        countries = json.load(stream)

    os.makedirs(OUTPUT, exist_ok=True)
    copied = []
    missing = []

    for country in countries:
        filename = source_file(country)
        if filename is None:
            missing.append(f"{country['code']} — {country['name']}")
            continue

        destination = os.path.join(OUTPUT, f"{country['code']}.png")
        shutil.copyfile(os.path.join(SOURCE, filename), destination)
        copied.append((country['code'], filename))

    if missing:
        raise FileNotFoundError(
            'Не найдены карты:\n  ' + '\n  '.join(missing)
        )
    if len(copied) != len(countries):
        raise RuntimeError(
            f'Ожидалось {len(countries)} карт, скопировано {len(copied)}'
        )

    print(f'Карты стран: {len(copied)} → {OUTPUT}')


if __name__ == '__main__':
    main()
