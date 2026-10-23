"""Карты инфраструктуры стран Африки → статические ресурсы дашборда и слайда.

Исходники лежат в папке ``africa_infra``: с 2026-10-22 два набора — для
дашборда (``africa_infra/dashboard``) и для слайда (``africa_infra/slide``),
у каждой рамки свои пропорции. В наборе по папке на язык подписей карты:
``africa_infra_ru``, ``africa_infra_eng``, ``africa_infra_fr`` — SVG,
названные по-английски. Карты дашборда: русские → ``public/africa_infra``,
английские и французские → ``public/africa_infra_en`` и
``public/africa_infra_fr``; карты слайда — так же в
``public/africa_infra_slide`` (``_en``, ``_fr``). Список стран, у которых
карта на языке есть, — ``src/data/infra_maps.json`` (по нему веб берёт
карту языка, а без неё — русскую; набор слайда — в ключе ``slide``). Каждый файл уже снят по своей стране атласом QGIS на холст
2468×2952 (в именах пробелы или подчёркивания) — это и есть готовый кадр, включая архипелаги
вроде Сейшел, где страна — точки в океане. Карта не перекраивается и не
дополняется полями: PNG — это холст как есть, а под его пропорции
вписывается сам объект на листе (см. infraAspect в src/data/bindings.js) —
картинка стоит в верхнем левом углу рамки блока, и обводка обнимает её
без пустого пространства.

Растеризует headless Chrome: он единственный на машине умеет SVG.

Перерисовывается только то, что изменилось: карта, у которой PNG новее
SVG, пропускается (--force — заново все). Chrome рисуют параллельно, по
несколько штук сразу: одна карта — это отдельный запуск Chrome на несколько
секунд, и 54 страны × 3 языка по одной шли бы минут пятнадцать.

Запуск:
    python scripts/import_infra.py                 # все страны, все языки
    python scripts/import_infra.py KEN MDG         # только эти
    python scripts/import_infra.py --lang en KEN   # только английские
    python scripts/import_infra.py --force         # перерисовать все
    python scripts/import_infra.py --set slide     # только карты слайда
"""
import json
import os
import re
import struct
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# набор → язык → (папка исходников, папка PNG); русская карта —
# обязательная, английской и французской может не быть: тогда на листе
# русская. У слайда своя рамка карты, поэтому и свой атлас (2026-10-22).
def _languages(subset, output):
    return {
        'ru': (os.path.join(ROOT, 'africa_infra', subset, 'africa_infra_ru'),
               os.path.join(ROOT, 'public', output)),
        'en': (os.path.join(ROOT, 'africa_infra', subset, 'africa_infra_eng'),
               os.path.join(ROOT, 'public', f'{output}_en')),
        'fr': (os.path.join(ROOT, 'africa_infra', subset, 'africa_infra_fr'),
               os.path.join(ROOT, 'public', f'{output}_fr')),
    }


SETS = {
    'dashboard': _languages('dashboard', 'africa_infra'),
    'slide': _languages('slide', 'africa_infra_slide'),
}
LANGUAGES = SETS['dashboard']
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
# Chrome рисуют по одному: несколько сразу иногда выходят без ошибки, но
# и без картинки (так не обновились 42 русские карты из 54)
WORKERS = 1
# Chrome изредка не выходит после снимка (так висела ETH): через две минуты
# он снимается, и карта рисуется ещё раз
SHOT_TIMEOUT = 120
SHOT_TRIES = 2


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
    # выгрузка QGIS называет файлы то с пробелами, то с подчёркиваниями
    for name in candidates:
        for variant in (name, name and name.replace(' ', '_')):
            if variant and os.path.isfile(os.path.join(source, variant)):
                return variant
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
    """Скриншот страницы: фон прозрачный, масштаб 1:1.

    Chrome иногда ещё держит файл кэша, когда профиль удаляется, — Windows
    не даёт его стереть; на снимок это не влияет, поэтому сборка не падает."""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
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
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            timeout=SHOT_TIMEOUT)


def page_source(svg_path, width, height):
    """HTML-обёртка: карта целиком в заданный размер."""
    url = 'file:///' + os.path.abspath(svg_path).replace('\\', '/')
    return (
        '<!doctype html><meta charset="utf-8">'
        '<style>html,body{margin:0;padding:0;background:transparent}'
        f'img{{display:block;width:{width}px;height:{height}px}}</style>'
        f'<img src="{url}">'
    )


def png_aspect(path):
    """Ширина / высота PNG по заголовку (IHDR)."""
    with open(path, 'rb') as stream:
        head = stream.read(24)
    width, height = struct.unpack('>II', head[16:24])
    return round(width / height, 5) if height else None


def _set_manifest(languages, with_ru):
    manifest, aspect = {}, {}
    for lang, (_, output) in languages.items():
        codes = sorted(
            name[:-4] for name in (os.listdir(output) if os.path.isdir(output) else [])
            if re.fullmatch(r'[A-Z]{3}\.png', name))
        aspect[lang] = {code: png_aspect(os.path.join(output, f'{code}.png')) for code in codes}
        if lang != 'ru' or with_ru:
            manifest[lang] = codes
    return {**manifest, 'aspect': aspect}


def write_manifest():
    """Страны, у которых есть карта на языке, — по готовым PNG, а не по
    прогону: пересборка одной страны не стирает остальные. aspect —
    пропорции каждой карты: холсты атласа у языков бывают разные
    (английские с 2026-10-19 — под рамку слайда, 2258×3191), и веб с
    выгрузкой вписывают карту по её собственным пропорциям. Набор слайда
    — в ключе slide, со списком и русских карт: без своей карты слайд
    берёт карту дашборда."""
    dashboard = _set_manifest(SETS['dashboard'], with_ru=False)
    slide = _set_manifest(SETS['slide'], with_ru=True)
    with open(MANIFEST, 'w', encoding='utf-8') as stream:
        json.dump({'_comment': ('Карты инфраструктуры на языке (scripts/import_infra.py): коды '
                                'стран с public/africa_infra_<язык>/<КОД>.png. Нет кода — '
                                'на листе русская карта. aspect — ширина/высота каждой '
                                'карты по языкам. slide — то же для карт слайда '
                                '(public/africa_infra_slide_<язык>), с русскими.'),
                   **dashboard, 'slide': slide},
                  stream, ensure_ascii=False, indent=1)
    return {f'{name} {lang}': codes
            for name, manifest in (('дашборд', dashboard), ('слайд', slide))
            for lang, codes in manifest.items() if lang != 'aspect'}


def render(chrome, svg, target):
    """Карта → PNG; None — получилось, иначе — почему нет (после повтора)."""
    canvas_w, canvas_h = svg_size(svg)
    height = round(OUTPUT_WIDTH / (canvas_w / canvas_h))
    problem = None
    for _ in range(SHOT_TRIES):
        start = time.time()
        try:
            shoot(chrome, page_source(svg, OUTPUT_WIDTH, height), target, OUTPUT_WIDTH, height)
        except subprocess.TimeoutExpired:
            problem = f'Chrome не ответил за {SHOT_TIMEOUT} с'
            continue
        except subprocess.CalledProcessError as error:
            problem = f'Chrome завершился с кодом {error.returncode}'
            continue
        # Chrome может выйти без ошибки, но и без картинки — проверяем файл
        if os.path.exists(target) and os.path.getmtime(target) >= start - 1:
            return None
        problem = 'Chrome не записал картинку'
    return problem


def main():
    args = sys.argv[1:]
    langs = list(LANGUAGES)
    if '--lang' in args:
        index = args.index('--lang')
        langs = [args[index + 1]]
        del args[index:index + 2]
    sets = list(SETS)
    if '--set' in args:
        index = args.index('--set')
        sets = [args[index + 1]]
        del args[index:index + 2]
    force = '--force' in args
    args = [arg for arg in args if arg != '--force']

    with open(COUNTRIES, encoding='utf-8') as stream:
        countries = json.load(stream)

    # коды стран в аргументах — пересобрать только их
    only = {code.upper() for code in args}
    if only:
        countries = [item for item in countries if item['code'] in only]

    # что рисовать: карта без PNG или с SVG новее PNG
    jobs, missing_ru = [], []
    for subset in sets:
        for lang in langs:
            source, output = SETS[subset][lang]
            os.makedirs(output, exist_ok=True)
            missing, fresh = [], 0
            label = f'{subset} {lang}'
            for country in countries:
                filename = source_file(country, source) if os.path.isdir(source) else None
                if filename is None:
                    missing.append(f"{subset}: {country['code']} — {country['name']}")
                    continue
                svg = os.path.join(source, filename)
                target = os.path.join(output, f"{country['code']}.png")
                if not force and os.path.exists(target) \
                        and os.path.getmtime(target) >= os.path.getmtime(svg):
                    fresh += 1
                    continue
                jobs.append((label, country['code'], filename, svg, target))
            print(f'{label}: перерисовать {sum(1 for job in jobs if job[0] == label)}, '
                  f'без изменений {fresh}', flush=True)
            if missing and lang == 'ru':
                missing_ru += missing
            elif missing:
                print(f'  без своей карты (на листе русская): {len(missing)}')

    failed = []
    if jobs:
        chrome = chrome_path()
        print(f'рисую {len(jobs)} карт, по {WORKERS} сразу…', flush=True)
        with ThreadPoolExecutor(max_workers=WORKERS) as pool:
            running = {pool.submit(render, chrome, svg, target): (lang, code, filename)
                       for lang, code, filename, svg, target in jobs}
            for done, future in enumerate(as_completed(running), 1):
                lang, code, filename = running[future]
                problem = future.result()
                if problem:
                    failed.append(f'{lang} {code}: {problem}')
                print(f'  {done}/{len(jobs)} {lang} {code}: {filename}'
                      + (f' – НЕ НАРИСОВАНА ({problem})' if problem else ''), flush=True)

    manifest = write_manifest()
    print('карты языков: ' + ', '.join(f'{lang} — {len(codes)}' for lang, codes in manifest.items()))
    if failed:
        # старый PNG остаётся (если был), а SVG новее — следующий запуск
        # попробует эти карты снова
        print('не нарисованы, запустите ещё раз:')
        for item in failed:
            print(' ', item)
    if missing_ru:
        print('нет русского исходника:')
        for item in missing_ru:
            print(' ', item)
        sys.exit(1)


if __name__ == '__main__':
    main()
