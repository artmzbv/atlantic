"""Русские карты цифровой экономики из africa_digit в public/africa_digit.

Запуск: python scripts/import_digit.py [КОДЫ]
"""
import json
import os
import re
import sys

from import_infra import (
    ROOT,
    SPECIAL_FILES,
    chrome_path,
    page_source,
    png_aspect,
    shoot,
    svg_size,
)

SOURCE = os.path.join(ROOT, 'africa_digit')
OUTPUT = os.path.join(ROOT, 'public', 'africa_digit')
MANIFEST = os.path.join(ROOT, 'src', 'data', 'digit_maps.json')
COUNTRIES = os.path.join(ROOT, 'src', 'data', 'countries', 'list.json')
LAYOUT = os.path.join(ROOT, 'src', 'data', 'sheet', 'layout.json')

# Карта блока «Цифровая экономика» на втором листе (в шаблоне —
# digit_map, раньше безымянный «Рисунок 3634»).
DIGITAL_MAP_ID = 'p2-digit_map'

# Ширина PNG — втрое больше рамки листа, как у карт инфраструктуры:
# на печати лист уходит в 300 dpi, и однократного размера не хватает.
SCALE = 3


def source_file(country, suffixes=('_ru', '')):
    """Файл исходника для страны: имена те же, что у карт инфраструктуры,
    с русскими подписями."""
    stems = [
        (SPECIAL_FILES.get(country['code']) or '')[:-4],
        country.get('nameImf', ''),
        country.get('nameWb', ''),
    ]
    for suffix in suffixes:
        for stem in stems:
            name = f'{stem}{suffix}.svg'
            if stem and os.path.isfile(os.path.join(SOURCE, name)):
                return name
    return None


def write_manifest():
    codes = sorted(name[:-4] for name in (os.listdir(OUTPUT) if os.path.isdir(OUTPUT) else [])
                   if re.fullmatch(r'[A-Z]{3}\.png', name))
    aspect = {code: png_aspect(os.path.join(OUTPUT, f'{code}.png')) for code in codes}
    with open(MANIFEST, 'w', encoding='utf-8') as stream:
        json.dump({'_comment': 'Пропорции русских карт цифровой экономики.',
                   'aspect': {'ru': aspect}}, stream, ensure_ascii=False, indent=1)
    return codes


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
    frame_w, _ = frame_box()
    width = round(frame_w * SCALE)

    with open(COUNTRIES, encoding='utf-8') as stream:
        countries = json.load(stream)

    only = {code.upper() for code in sys.argv[1:]}
    if only:
        countries = [item for item in countries if item['code'] in only]

    done = []
    missing = []

    os.makedirs(OUTPUT, exist_ok=True)
    for country in countries:
        filename = source_file(country)
        if filename is None:
            missing.append(f"{country['code']} — {country['name']}")
            continue

        svg = os.path.join(SOURCE, filename)
        canvas_w, canvas_h = svg_size(svg)
        height = round(width / (canvas_w / canvas_h))

        target = os.path.join(OUTPUT, f"{country['code']}.png")
        shoot(chrome, page_source(svg, width, height), target, width, height)
        done.append(country['code'])
        print(f"{country['code']}: {filename}", flush=True)

    write_manifest()
    print(f'Готово: {len(done)} карт шириной {width}')
    if missing:
        print('нет исходника:')
        for item in missing:
            print(' ', item)
        sys.exit(1)


if __name__ == '__main__':
    main()
