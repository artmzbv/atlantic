"""Карты блока «Цифровая экономика» → статические ресурсы дашборда.

Исходники лежат в папке ``africa_digit`` — SVG, названные по-английски,
те же имена, что в ``africa_infra``. Каждый файл уже снят по своей стране,
поэтому PNG — это холст (3507×2480) как есть, а объект на листе ужимается
под его пропорции (см. aspect в src/data/bindings.js): картинка стоит
в верхнем левом углу слота, рамка-прямоугольник обнимает её без пустоты.

Растеризует headless Chrome — тем же способом, что scripts/import_infra.py.

Карта на языке — исходник с суффиксом: «Seychelles_ru.svg» — русская
(вместо «Seychelles.svg»), «Seychelles_en_fr.svg» — английская и
французская («_en», «_fr» — только своя). Русская → public/africa_digit,
остальные → public/africa_digit_<язык>; список стран с картой на языке и
пропорции каждой карты — src/data/digit_maps.json (холсты бывают не
3507×2480: у Сейшел 711×514). Нет карты на языке — на листе русская.

Запуск:
    python scripts/import_digit.py            # все страны
    python scripts/import_digit.py KEN MDG    # только эти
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
# язык → суффиксы исходника по порядку и папка PNG; у русской последний
# суффикс пустой — общий исходник без языка
LANGUAGES = {
    'ru': (('_ru', ''), OUTPUT),
    'en': (('_en', '_en_fr'), os.path.join(ROOT, 'public', 'africa_digit_en')),
    'fr': (('_fr', '_en_fr'), os.path.join(ROOT, 'public', 'africa_digit_fr')),
}
COUNTRIES = os.path.join(ROOT, 'src', 'data', 'countries', 'list.json')
LAYOUT = os.path.join(ROOT, 'src', 'data', 'sheet', 'layout.json')

# Карта блока «Цифровая экономика» на втором листе (в шаблоне —
# digit_map, раньше безымянный «Рисунок 3634»).
DIGITAL_MAP_ID = 'p2-digit_map'

# Ширина PNG — втрое больше рамки листа, как у карт инфраструктуры:
# на печати лист уходит в 300 dpi, и однократного размера не хватает.
SCALE = 3


def source_file(country, suffixes=('',)):
    """Файл исходника для страны: имена те же, что у карт инфраструктуры,
    с суффиксом языка (первый найденный по порядку суффиксов)."""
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
    """Страны с картой на языке и пропорции каждой карты — по готовым PNG:
    пересборка одной страны не стирает остальные."""
    manifest, aspect = {}, {}
    for lang, (_, output) in LANGUAGES.items():
        codes = sorted(
            name[:-4] for name in (os.listdir(output) if os.path.isdir(output) else [])
            if re.fullmatch(r'[A-Z]{3}\.png', name))
        aspect[lang] = {code: png_aspect(os.path.join(output, f'{code}.png')) for code in codes}
        if lang != 'ru':
            manifest[lang] = codes
    with open(MANIFEST, 'w', encoding='utf-8') as stream:
        json.dump({'_comment': ('Карты «Цифровой экономики» на языке (scripts/import_digit.py): '
                                'коды стран с public/africa_digit_<язык>/<КОД>.png. Нет кода — '
                                'на листе русская карта. aspect — ширина/высота каждой '
                                'карты по языкам.'), **manifest, 'aspect': aspect},
                  stream, ensure_ascii=False, indent=1)
    return manifest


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

    for lang, (suffixes, output) in LANGUAGES.items():
        os.makedirs(output, exist_ok=True)
        for country in countries:
            filename = source_file(country, suffixes)
            if filename is None:
                if lang == 'ru':
                    missing.append(f"{country['code']} — {country['name']}")
                continue

            svg = os.path.join(SOURCE, filename)
            canvas_w, canvas_h = svg_size(svg)
            height = round(width / (canvas_w / canvas_h))

            target = os.path.join(output, f"{country['code']}.png")
            shoot(chrome, page_source(svg, width, height), target, width, height)
            done.append(f"{lang} {country['code']}")
            print(f"{lang} {country['code']}: {filename}", flush=True)

    manifest = write_manifest()
    print(f'\nготово: {len(done)} карт шириной {width}; на языках: '
          + ', '.join(f'{lang} — {len(codes)}' for lang, codes in manifest.items()))
    if missing:
        print('нет исходника:')
        for item in missing:
            print(' ', item)
        sys.exit(1)


if __name__ == '__main__':
    main()
