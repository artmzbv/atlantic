"""Карты инфраструктуры стран Африки → статические ресурсы дашборда.

Исходники лежат в папке ``africa_infra`` — SVG, названные по-английски.
Каждый файл уже снят по своей стране: холст (ландшафт 3507×2480) — это
и есть готовый кадр, включая архипелаги вроде Сейшел, где страна — точки
в океане. Поэтому карта не перекраивается: она вписывается в рамку блока
целиком, без искажений, а разницу пропорций (рамка портретная, холст
ландшафтный) закрывают прозрачные поля сверху и снизу — PNG собирается
ровно в пропорциях рамки, и PowerPoint растягивает его без деформации.

Растеризует headless Chrome: он единственный на машине умеет SVG.

Запуск:
    python scripts/import_infra.py            # все страны
    python scripts/import_infra.py KEN MDG    # только эти
"""
import json
import os
import subprocess
import sys
import tempfile

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, 'africa_infra')
OUTPUT = os.path.join(ROOT, 'public', 'africa_infra')
COUNTRIES = os.path.join(ROOT, 'src', 'data', 'countries', 'list.json')
LAYOUT = os.path.join(ROOT, 'src', 'data', 'sheet', 'layout.json')

# Блок «Логистика и инфраструктура» на втором листе.
INFRA_MAP_ID = 'p2-Рисунок 57'

# Названия файлов, которые не совпадают с названием страны в data.xlsx.
SPECIAL_FILES = {
    'GMB': 'Gambia.svg',
    'COD': 'Democratic Republic of the Congo.svg',
    'COG': 'Republic of the Congo.svg',
}

CHROME_PATHS = (
    r'C:\Program Files\Google\Chrome\Application\chrome.exe',
    r'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    os.path.expandvars(r'%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe'),
)

OUTPUT_WIDTH = 1220    # итоговая ширина PNG — втрое больше рамки листа


def chrome_path():
    for path in CHROME_PATHS:
        if os.path.isfile(path):
            return path
    raise FileNotFoundError('не найден Chrome — им растеризуются SVG')


def source_file(country):
    candidates = [
        SPECIAL_FILES.get(country['code']),
        f"{country.get('nameImf', '')}.svg",
        f"{country.get('nameWb', '')}.svg",
    ]
    for name in candidates:
        if name and os.path.isfile(os.path.join(SOURCE, name)):
            return name
    return None


def frame_ratio():
    """Пропорции рамки блока — по ним кадрируется карта."""
    with open(LAYOUT, encoding='utf-8') as stream:
        layout = json.load(stream)
    for sheet in layout['sheets']:
        for element in sheet['elements']:
            if element['id'] == INFRA_MAP_ID:
                _, _, width, height = element['box']
                return width / height
    raise KeyError(f'в макете нет объекта {INFRA_MAP_ID}')


def svg_size(path):
    """Размер холста SVG из viewBox."""
    with open(path, encoding='utf-8') as stream:
        head = stream.read(2000)
    mark = head.find('viewBox="')
    if mark == -1:
        raise ValueError(f'в {path} нет viewBox')
    box = head[mark + 9:head.index('"', mark + 9)].split()
    return float(box[2]), float(box[3])


def shoot(chrome, page_html, png_path, width, height):
    """Скриншот страницы: фон прозрачный, масштаб 1:1."""
    with tempfile.TemporaryDirectory() as profile:
        page = os.path.join(profile, 'page.html')
        with open(page, 'w', encoding='utf-8') as stream:
            stream.write(page_html)
        subprocess.run([
            chrome,
            '--headless',
            '--disable-gpu',
            '--hide-scrollbars',
            '--force-device-scale-factor=1',
            '--default-background-color=00000000',
            f'--user-data-dir={profile}',
            f'--window-size={width},{height}',
            f'--screenshot={png_path}',
            'file:///' + page.replace('\\', '/'),
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def page_source(svg_path, width, height):
    """HTML-обёртка: карта целиком в заданный размер."""
    url = 'file:///' + os.path.abspath(svg_path).replace('\\', '/')
    return (
        '<!doctype html><meta charset="utf-8">'
        '<style>html,body{margin:0;padding:0;background:transparent}'
        f'img{{display:block;width:{width}px;height:{height}px}}</style>'
        f'<img src="{url}">'
    )


def pad_to_frame(png_path, frame_ratio_value):
    """Дополнить карту прозрачными полями до пропорций рамки блока.

    Холст исходников ландшафтный, рамка на листе портретная. Карта
    вписывается целиком и без искажений, а разницу закрывают равные
    прозрачные поля сверху и снизу: PNG выходит ровно в пропорциях рамки,
    и PowerPoint растягивает его в неё один к одному.
    """
    image = Image.open(png_path).convert('RGBA')
    width, height = image.size
    target_h = round(width / frame_ratio_value)
    if target_h <= height:
        return
    sheet = Image.new('RGBA', (width, target_h), (0, 0, 0, 0))
    sheet.paste(image, (0, (target_h - height) // 2))
    sheet.save(png_path)


def main():
    chrome = chrome_path()
    ratio = frame_ratio()

    with open(COUNTRIES, encoding='utf-8') as stream:
        countries = json.load(stream)

    # коды стран в аргументах — пересобрать только их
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

        svg = os.path.join(SOURCE, filename)
        canvas_w, canvas_h = svg_size(svg)
        height = round(OUTPUT_WIDTH / (canvas_w / canvas_h))

        target = os.path.join(OUTPUT, f"{country['code']}.png")
        shoot(chrome, page_source(svg, OUTPUT_WIDTH, height),
              target, OUTPUT_WIDTH, height)
        pad_to_frame(target, ratio)
        done.append(country['code'])
        print(f"{country['code']}: {filename}", flush=True)

    print(f'\nготово: {len(done)} карт → {OUTPUT}')
    if missing:
        print('нет исходника:')
        for item in missing:
            print(' ', item)
        sys.exit(1)


if __name__ == '__main__':
    main()
