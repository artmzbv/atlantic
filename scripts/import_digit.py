"""Карты блока «Цифровая экономика» → статические ресурсы дашборда.

Исходники лежат в папке ``africa_digit`` — SVG, названные по-английски,
те же имена, что в ``africa_infra``. В отличие от карт инфраструктуры
кадрировать их не нужно: каждый файл уже снят по своей стране, а холст
(3507×2480, отношение 1,414) совпадает с рамкой блока на листе
(208,72×147,71 — 1,413). Поэтому карта просто растеризуется целиком
и ложится в тот же слот, где на листе лежит карта Мадагаскара.

Растеризует headless Chrome — тем же способом, что scripts/import_infra.py.

Запуск:
    python scripts/import_digit.py            # все страны
    python scripts/import_digit.py KEN MDG    # только эти
"""
import json
import os
import sys

from import_infra import (
    ROOT,
    SPECIAL_FILES,
    chrome_path,
    page_source,
    shoot,
)

SOURCE = os.path.join(ROOT, 'africa_digit')
OUTPUT = os.path.join(ROOT, 'public', 'africa_digit')
COUNTRIES = os.path.join(ROOT, 'src', 'data', 'countries', 'list.json')
LAYOUT = os.path.join(ROOT, 'src', 'data', 'sheet', 'layout.json')

# Карта блока «Цифровая экономика» на втором листе.
DIGITAL_MAP_ID = 'p2-Рисунок 58'

# Ширина PNG — втрое больше рамки листа, как у карт инфраструктуры:
# на печати лист уходит в 300 dpi, и однократного размера не хватает.
SCALE = 3


def source_file(country):
    """Файл исходника для страны: имена те же, что у карт инфраструктуры."""
    candidates = [
        SPECIAL_FILES.get(country['code']),
        f"{country.get('nameImf', '')}.svg",
        f"{country.get('nameWb', '')}.svg",
    ]
    for name in candidates:
        if name and os.path.isfile(os.path.join(SOURCE, name)):
            return name
    return None


def frame_box():
    """Рамка блока в px листа — по ней считается размер PNG."""
    with open(LAYOUT, encoding='utf-8') as stream:
        layout = json.load(stream)
    for sheet in layout['sheets']:
        for element in sheet['elements']:
            if element['id'] == DIGITAL_MAP_ID:
                _, _, width, height = element['box']
                return width, height
    raise KeyError(f'в макете нет объекта {DIGITAL_MAP_ID}')


def main():
    chrome = chrome_path()
    frame_w, frame_h = frame_box()
    width = round(frame_w * SCALE)
    height = round(frame_h * SCALE)

    with open(COUNTRIES, encoding='utf-8') as stream:
        countries = json.load(stream)

    only = {code.upper() for code in sys.argv[1:]}
    if only:
        countries = [item for item in countries if item['code'] in only]

    os.makedirs(OUTPUT, exist_ok=True)
    done = []
    missing = []

    for country in countries:
        filename = source_file(country)
        if filename is None:
            missing.append(f"{country['code']} — {country['name']}")
            continue

        target = os.path.join(OUTPUT, f"{country['code']}.png")
        shoot(
            chrome,
            page_source(os.path.join(SOURCE, filename), width, height),
            target, width, height,
        )
        done.append(country['code'])
        print(f"{country['code']}: {filename}", flush=True)

    print(f'\nготово: {len(done)} карт {width}×{height} → {OUTPUT}')
    if missing:
        print('нет исходника:')
        for item in missing:
            print(' ', item)
        sys.exit(1)


if __name__ == '__main__':
    main()
