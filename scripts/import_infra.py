"""Карты инфраструктуры стран Африки → статические ресурсы дашборда.

Исходники лежат в папке ``africa_infra`` — SVG, названные по-английски.
Холст у них общий (ландшафт 3507×2480), страна на нём нарисована белым,
соседи серым, море голубым. Рамка блока «Логистика и инфраструктура»
на листе портретная, поэтому карту нельзя просто вписать: у Мадагаскара
остров стал бы вдвое мельче, чем в шаблоне.

Поэтому кадр считается по стране: находим её силуэт (самые крупные белые
области), добавляем поле и расширяем кадр до пропорций рамки. Кадр, который
не помещается на холст (широкие страны вроде Алжира), дополняется
прозрачными полями — страна всегда видна целиком и всегда крупно.

Растеризует headless Chrome: он единственный на машине умеет SVG.

Запуск:
    python scripts/import_infra.py
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np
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

PREVIEW_WIDTH = 700    # рендер для поиска силуэта страны
OUTPUT_WIDTH = 1220    # итоговая ширина PNG — втрое больше рамки листа
MARGIN = 0.06          # поле вокруг страны, доля большей стороны кадра
MIN_PART = 0.08        # часть страны меньше этой доли силуэта — не остров, а иконка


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


def page_source(svg_path, width, height, crop=None):
    """HTML-обёртка: без кадра — карта целиком, с кадром — его кусок."""
    url = 'file:///' + os.path.abspath(svg_path).replace('\\', '/')
    if crop is None:
        return (
            '<!doctype html><meta charset="utf-8">'
            '<style>html,body{margin:0;padding:0;background:transparent}'
            f'img{{display:block;width:{width}px;height:{height}px}}</style>'
            f'<img src="{url}">'
        )

    x, y, w, h = crop
    scale_w = width / w
    scale_h = height / h
    return (
        '<!doctype html><meta charset="utf-8">'
        '<style>html,body{margin:0;padding:0;background:transparent}'
        f'.v{{position:relative;width:{width}px;height:{height}px;overflow:hidden}}'
        'img{position:absolute}</style>'
        f'<div class="v"><img src="{url}" style="width:{scale_w:.3f}px;'
        f'height:{scale_h:.3f}px;left:{-x * scale_w:.3f}px;'
        f'top:{-y * scale_h:.3f}px"></div>'
    )


def clear_outside(png_path, crop):
    """Поля за краем холста — прозрачные, а не белые.

    Кадр широкой страны (Алжир, Мали) выше холста, и Chrome дорисовывает
    недостающее белым: на сером листе получилась бы заметная плашка.
    """
    if crop is None:
        return
    x, y, w, h = crop
    image = Image.open(png_path).convert('RGBA')
    width, height = image.size
    left = round(max(0.0, -x) / w * width)
    right = width - round(max(0.0, (x + w) - 1) / w * width)
    top = round(max(0.0, -y) / h * height)
    bottom = height - round(max(0.0, (y + h) - 1) / h * height)
    if (left, top, right, bottom) == (0, 0, width, height):
        return

    pixels = np.asarray(image).copy()
    mask = np.zeros((height, width), dtype=bool)
    mask[top:bottom, left:right] = True
    pixels[..., 3] = np.where(mask, pixels[..., 3], 0)
    Image.fromarray(pixels).save(png_path)


def country_bounds(png_path):
    """Силуэт страны на превью: белые области, кроме мелких значков.

    Возвращает рамку в долях холста. Крупные острова считаются страной,
    белые кружки портов и аэропортов — нет.
    """
    image = np.asarray(Image.open(png_path).convert('RGB')).astype(np.int16)
    white = (image > 250).all(axis=2)
    if not white.any():
        return None

    # разметка связных областей: обход в ширину по маске
    height, width = white.shape
    labels = np.zeros(white.shape, dtype=np.int32)
    areas = []
    boxes = []
    stack = []
    current = 0
    for start_y in range(height):
        row = white[start_y]
        for start_x in range(width):
            if not row[start_x] or labels[start_y, start_x]:
                continue
            current += 1
            area = 0
            min_x = max_x = start_x
            min_y = max_y = start_y
            labels[start_y, start_x] = current
            stack.append((start_y, start_x))
            while stack:
                py, px = stack.pop()
                area += 1
                if px < min_x:
                    min_x = px
                if px > max_x:
                    max_x = px
                if py < min_y:
                    min_y = py
                if py > max_y:
                    max_y = py
                for ny, nx in ((py - 1, px), (py + 1, px), (py, px - 1), (py, px + 1)):
                    if 0 <= ny < height and 0 <= nx < width \
                            and white[ny, nx] and not labels[ny, nx]:
                        labels[ny, nx] = current
                        stack.append((ny, nx))
            areas.append(area)
            boxes.append((min_x, min_y, max_x, max_y))

    if not areas:
        return None

    limit = max(areas) * MIN_PART
    parts = [box for box, area in zip(boxes, areas) if area >= limit]
    min_x = min(box[0] for box in parts)
    min_y = min(box[1] for box in parts)
    max_x = max(box[2] for box in parts)
    max_y = max(box[3] for box in parts)
    return (
        min_x / width,
        min_y / height,
        (max_x + 1 - min_x) / width,
        (max_y + 1 - min_y) / height,
    )


def crop_box(bounds, canvas_ratio, target_ratio):
    """Кадр вокруг страны с пропорциями рамки блока (в долях холста)."""
    x, y, w, h = bounds
    # доли переводим в единицы, где холст квадратный, — иначе пропорции врут
    w *= canvas_ratio
    x *= canvas_ratio

    side_w = max(w, h * target_ratio) * (1 + MARGIN)
    side_h = side_w / target_ratio
    center_x = x + w / 2
    center_y = y + h / 2

    left = center_x - side_w / 2
    top = center_y - side_h / 2
    # кадр не выходит за холст, пока помещается: иначе — прозрачные поля
    if side_w <= canvas_ratio:
        left = min(max(left, 0), canvas_ratio - side_w)
    if side_h <= 1:
        top = min(max(top, 0), 1 - side_h)

    return left / canvas_ratio, top, side_w / canvas_ratio, side_h


def main():
    chrome = chrome_path()
    ratio = frame_ratio()
    height = round(OUTPUT_WIDTH / ratio)

    with open(COUNTRIES, encoding='utf-8') as stream:
        countries = json.load(stream)

    # коды стран в аргументах — пересобрать только их (удобно при отладке кадра)
    only = {code.upper() for code in sys.argv[1:]}
    if only:
        countries = [item for item in countries if item['code'] in only]

    os.makedirs(OUTPUT, exist_ok=True)
    work = tempfile.mkdtemp(prefix='infra-')
    done = []
    missing = []

    try:
        for country in countries:
            filename = source_file(country)
            if filename is None:
                missing.append(f"{country['code']} — {country['name']}")
                continue

            svg = os.path.join(SOURCE, filename)
            canvas_w, canvas_h = svg_size(svg)
            canvas_ratio = canvas_w / canvas_h

            preview = os.path.join(work, f"{country['code']}-preview.png")
            preview_h = round(PREVIEW_WIDTH / canvas_ratio)
            shoot(chrome, page_source(svg, PREVIEW_WIDTH, preview_h),
                  preview, PREVIEW_WIDTH, preview_h)

            bounds = country_bounds(preview)
            crop = crop_box(bounds, canvas_ratio, ratio) if bounds else None

            target = os.path.join(OUTPUT, f"{country['code']}.png")
            shoot(chrome, page_source(svg, OUTPUT_WIDTH, height, crop),
                  target, OUTPUT_WIDTH, height)
            clear_outside(target, crop)
            done.append((country['code'], filename))
            note = ''
            if crop and (crop[1] < -0.001 or crop[1] + crop[3] > 1.001):
                note = ' — страна шире кадра, сверху и снизу поля'
            print(f"{country['code']}: {filename}{note}", flush=True)
    finally:
        shutil.rmtree(work, ignore_errors=True)

    print(f'\nготово: {len(done)} карт → {OUTPUT}')
    if missing:
        print('нет исходника:')
        for item in missing:
            print(' ', item)
        sys.exit(1)


if __name__ == '__main__':
    main()
