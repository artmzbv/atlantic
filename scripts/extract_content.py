"""Контент страны из её PPTX → файл переопределений для дашборда.

Сравнивает лист страны с базовым макетом (src/data/sheet/layout.json) и
записывает только отличия: тексты и данные диаграмм. Стили и геометрия
берутся из макета, поэтому лист остаётся точной копией шаблона.

Запуск:
    python scripts/extract_content.py "путь/к/Сейшелы_лист_v3.pptx" SYC "Сейшелы"
"""
import json
import os
import sys

from pptx import Presentation

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from extract_layout import ROOT, parse_theme, walk  # noqa: E402

OUT_DIR = os.path.join(ROOT, 'src', 'data', 'countries')


def texts_of(element):
    """Текст элемента как список абзацев, каждый — список прогонов."""
    text = element.get('text')
    if not text:
        return None
    return [[run['t'] for run in p['runs']] for p in text['paragraphs']]


def chart_of(element):
    chart = element.get('chart')
    if not chart:
        return None
    if chart.get('kind') == 'treemap':
        return {'nodes': chart['nodes']}
    return {
        'categories': chart.get('categories'),
        'series': [{'name': s['name'], 'values': s['values']} for s in chart.get('series', [])],
    }


def js_value(value, indent=2):
    """JSON → литерал JS с отступами (файл читают и правят руками)."""
    dumped = json.dumps(value, ensure_ascii=False, indent=indent)
    return dumped.replace('": ', '\': ').replace('"', "'").replace("\\'", "\\'")


def main(path, code, title):
    with open(os.path.join(ROOT, 'src', 'data', 'sheet', 'layout.json'), encoding='utf-8') as f:
        layout = json.load(f)

    base = {}
    for sheet in layout['sheets']:
        for element in sheet['elements']:
            base[element['id']] = element

    prs = Presentation(path)
    colors, fonts = parse_theme(prs)
    ctx = {
        'colors': colors,
        'fonts': fonts,
        'seen': set(),
        'sheet_w': prs.slide_width,
        'sheet_h': prs.slide_height,
        'skip_images': True,
    }

    text_diff = {}
    chart_diff = {}
    missing = 0

    for index, slide in enumerate(prs.slides):
        if index > 1:
            break
        sp_tree = slide.shapes._spTree
        children = [c for c in sp_tree if c.tag.split('}')[1] not in ('nvGrpSpPr', 'grpSpPr')]
        for element in walk(children, slide, ctx, prefix=f'p{index + 1}-'):
            template = base.get(element['id'])
            if template is None:
                missing += 1
                continue

            own_text = texts_of(element)
            if own_text is not None and own_text != texts_of(template):
                text_diff[element['id']] = own_text

            own_chart = chart_of(element)
            if own_chart is not None and own_chart != chart_of(template):
                chart_diff[element['id']] = own_chart

    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, f'{code}.json')
    payload = {
        '_comment': (
            'Контент страны — только отличия от макета листа. '
            'Ключ: id объекта в src/data/sheet/layout.json. '
            'text: абзацы, каждый — список прогонов. '
            'charts: категории и значения рядов. '
            'data: показатели для расчётных полей (src/data/bindings.js).'
        ),
        'code': code,
        'name': title,
        'text': text_diff,
        'charts': chart_diff,
        'data': {},
    }
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)

    print(f'{title}: текстов {len(text_diff)}, диаграмм {len(chart_diff)}, '
          f'не найдено в макете {missing}')
    print(f'  {out_path}')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3])
