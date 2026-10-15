"""Карты инфраструктуры стран Африки → статические ресурсы дашборда.

Исходники лежат в папке ``africa_infra``, по папке на язык подписей карты:
``africa_infra_ru``, ``africa_infra_eng``, ``africa_infra_fr`` — SVG,
названные по-английски. Русские карты → ``public/africa_infra``, английские
и французские → ``public/africa_infra_en`` и ``public/africa_infra_fr``;
список стран, у которых карта на языке есть, — ``src/data/infra_maps.json``
(по нему веб берёт карту языка, а без неё — русскую). Каждый файл уже снят по своей стране атласом QGIS на холст под рамку блока
(1263×1346, ≈107×114 мм) — это и есть готовый кадр, включая архипелаги
вроде Сейшел, где страна — точки в океане. Карта не перекраивается и не
дополняется полями: PNG — это холст как есть, а под его пропорции
вписывается сам объект на листе (см. infraAspect в src/data/bindings.js) —
картинка стоит в верхнем левом углу рамки блока, и обводка обнимает её
без пустого пространства.

Растеризует headless Chrome: он единственный на машине умеет SVG.

Запуск:
    python scripts/import_infra.py                 # все страны, все языки
    python scripts/import_infra.py KEN MDG         # только эти
    python scripts/import_infra.py --lang en KEN   # только английские
"""
import json
import os
import re
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# язык → (папка исходников, папка PNG); русская карта — обязательная,
# английской и французской может не быть: тогда на листе русская
LANGUAGES = {
    'ru': (os.path.join(ROOT, 'africa_infra', 'africa_infra_ru'),
           os.path.join(ROOT, 'public', 'africa_infra')),
    'en': (os.path.join(ROOT, 'africa_infra', 'africa_infra_eng'),
           os.path.join(ROOT, 'public', 'africa_infra_en')),
    'fr': (os.path.join(ROOT, 'africa_infra', 'africa_infra_fr'),
           os.path.join(ROOT, 'public', 'africa_infra_fr')),
}
MANIFEST = os.path.join(ROOT, 'src', 'data', 'infra_maps.json')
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


def source_file(country, source):
    candidates = [
        SPECIAL_FILES.get(country['code']),
        f"{country.get('nameImf', '')}.svg",
        f"{country.get('nameWb', '')}.svg",
    ]
    for name in candidates:
        if name and os.path.isfile(os.path.join(source, name)):
            return name
    return None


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


def write_manifest():
    """Страны, у которых есть карта на языке, — по готовым PNG, а не по
    прогону: пересборка одной страны не стирает остальные."""
    manifest = {}
    for lang, (_, output) in LANGUAGES.items():
        if lang == 'ru':
            continue
        manifest[lang] = sorted(
            name[:-4] for name in (os.listdir(output) if os.path.isdir(output) else [])
            if re.fullmatch(r'[A-Z]{3}\.png', name))
    with open(MANIFEST, 'w', encoding='utf-8') as stream:
        json.dump({'_comment': ('Карты инфраструктуры на языке (scripts/import_infra.py): коды '
                                'стран с public/africa_infra_<язык>/<КОД>.png. Нет кода — '
                                'на листе русская карта.'), **manifest},
                  stream, ensure_ascii=False, indent=1)
    return manifest


def main():
    args = sys.argv[1:]
    langs = list(LANGUAGES)
    if '--lang' in args:
        index = args.index('--lang')
        langs = [args[index + 1]]
        del args[index:index + 2]

    with open(COUNTRIES, encoding='utf-8') as stream:
        countries = json.load(stream)

    # коды стран в аргументах — пересобрать только их
    only = {code.upper() for code in args}
    if only:
        countries = [item for item in countries if item['code'] in only]

    chrome = None
    missing_ru = []
    for lang in langs:
        source, output = LANGUAGES[lang]
        os.makedirs(output, exist_ok=True)
        done, missing = [], []
        for country in countries:
            filename = source_file(country, source) if os.path.isdir(source) else None
            if filename is None:
                missing.append(f"{country['code']} — {country['name']}")
                continue

            chrome = chrome or chrome_path()
            svg = os.path.join(source, filename)
            canvas_w, canvas_h = svg_size(svg)
            height = round(OUTPUT_WIDTH / (canvas_w / canvas_h))

            target = os.path.join(output, f"{country['code']}.png")
            shoot(chrome, page_source(svg, OUTPUT_WIDTH, height),
                  target, OUTPUT_WIDTH, height)
            done.append(country['code'])
            print(f"{lang} {country['code']}: {filename}", flush=True)

        print(f'{lang}: готово {len(done)} карт → {output}')
        if missing and lang == 'ru':
            missing_ru = missing
        elif missing:
            print(f'  без своей карты (на листе русская): {len(missing)}')

    manifest = write_manifest()
    print('карты языков: ' + ', '.join(f'{lang} — {len(codes)}' for lang, codes in manifest.items()))
    if missing_ru:
        print('нет русского исходника:')
        for item in missing_ru:
            print(' ', item)
        sys.exit(1)


if __name__ == '__main__':
    main()
