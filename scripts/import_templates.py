import argparse
import copy
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

parser = argparse.ArgumentParser(description='Обновление активных шаблонов брифа и их макетов.')
parser.add_argument('--project-root', type=Path, default=Path(__file__).resolve().parents[1])
parser.add_argument('--staging-dir', type=Path)
parser.add_argument('--templates', type=int, nargs='+', choices=(1, 2, 3), default=[1, 3],
                    help='номера шаблонов для импорта (по умолчанию 1 3)')
args = parser.parse_args()
PROJECT = args.project_root.resolve()
STAGE = args.staging_dir.resolve() if args.staging_dir else None
sys.path.insert(0, str(PROJECT / 'scripts'))
import extract_layout
sys.path.insert(0, str(Path(__file__).resolve().parent))
from template3_master import augmentTemplate3Layout
from template3_ethnic_layout import augmentTemplate3EthnicLayout
from template3_tourism_layout import augmentTemplate3TourismLayout


def plain(element):
    return ' '.join(run.get('t', '') for paragraph in (element.get('text') or {}).get('paragraphs', [])
                    for run in paragraph.get('runs', [])).strip()


def normalize(value):
    return re.sub(r'[^a-zа-яё0-9]+', ' ', value.lower()).strip()


def on_sheet(element, layout):
    x, y, w, h = element.get('box', [0, 0, 0, 0])
    return 0 <= x + w / 2 <= layout['w'] and 0 <= y + h / 2 <= layout['h']


def reference_catalog():
    reference = json.loads((PROJECT / 'src/data/sheet/layout.json').read_text(encoding='utf-8'))
    by_name = defaultdict(list)
    for page in reference['sheets']:
        for element in page['elements']:
            entry = copy.deepcopy(element)
            entry['_base'] = True
            by_name[entry['name']].append(entry)
    for key in ('sheet1Variants', 'sheet2Variants', 'sheet3Variants'):
        for page in reference.get(key, {}).values():
            for element in page['elements']:
                if not any(item['id'] == element['id'] for item in by_name[element['name']]):
                    entry = copy.deepcopy(element)
                    entry['_base'] = False
                    by_name[entry['name']].append(entry)

    # Дополнительные канонические имена хранятся отдельно от оформления.
    names_file = PROJECT / 'src' / 'data' / 'template-source-names.json'
    if not names_file.exists():
        names_file = Path(__file__).with_name('template-source-names.json')
    if names_file.exists():
        for entry in json.loads(names_file.read_text(encoding='utf-8')):
            if entry['name'] not in by_name:
                by_name[entry['name']].append(entry)
    return reference, by_name


def choose(element, candidates):
    if len(candidates) == 1:
        return candidates[0], 'name'
    target_plain = normalize(plain(element))
    target_groups = set(element.get('groupPath', []))

    def score(candidate):
        value = 20 if candidate.get('_base') else 0
        if candidate.get('kind') == element.get('kind'):
            value += 10
        if element.get('nameIndex') == candidate.get('nameIndex'):
            value += 2
        source_plain = normalize(plain(candidate))
        if target_plain and source_plain and target_plain == source_plain:
            value += 120
        elif target_plain and source_plain:
            target_words, source_words = set(target_plain.split()), set(source_plain.split())
            value += 30 * len(target_words & source_words) / max(len(target_words | source_words), 1)
        value += 15 * len(target_groups & set(candidate.get('groupPath', [])))
        if candidate['id'].startswith(element['id'].split('-')[0] + '-'):
            value += 1
        return value

    ranked = sorted(candidates, key=score, reverse=True)
    return ranked[0], 'name_context'


def union_box(elements):
    left = min(element['box'][0] for element in elements)
    top = min(element['box'][1] for element in elements)
    right = max(element['box'][0] + element['box'][2] for element in elements)
    bottom = max(element['box'][1] + element['box'][3] for element in elements)
    return [round(value, 2) for value in (left, top, right - left, bottom - top)]


def process(index, reference, by_name):
    folder = (STAGE / f'template_{index}' if STAGE
              else PROJECT / 'src' / 'data' / 'templates' / f'template_{index}')
    data = folder / 'data' if STAGE else folder
    assets = folder / 'assets' if STAGE else PROJECT / 'public' / 'templates' / f'template_{index}'
    data.mkdir(parents=True, exist_ok=True)
    # В новых шаблонах нет старых исправлений template_ru.
    original_fixes = extract_layout.template_fixes.write_fixed
    extract_layout.template_fixes.write_fixed = lambda source, target: False
    try:
        extract_layout.main(str(PROJECT / f'template_{index}.pptx'),
                            out_data=str(data), out_img=str(assets), template_name='template.pptx')
    finally:
        extract_layout.template_fixes.write_fixed = original_fixes
    raw_layout = (data / 'layout.json').read_text(encoding='utf-8')
    layout = json.loads(raw_layout)
    if index == 3:
        layout = augmentTemplate3Layout(layout, PROJECT / 'template_3.pptx', assets)
        layout = augmentTemplate3EthnicLayout(layout, PROJECT / 'template_3.pptx')
        layout = augmentTemplate3TourismLayout(layout)
        raw_layout = json.dumps(layout, ensure_ascii=False, indent=1)
    if not STAGE:
        (data / 'source-layout.json').write_text(raw_layout, encoding='utf-8')
    layout['templateId'] = f'template_{index}'
    layout['templateCountry'] = 'GHA'
    layout['assetBase'] = f'/templates/template_{index}'
    layout['templateUrl'] = f'/templates/template_{index}/template.pptx'
    layout['manualTreemaps'] = []
    layout['canonicalModel'] = 'country-content-v1'
    unmatched = []
    matches = []
    duplicates = []
    for page in layout['sheets']:
        seen = defaultdict(list)
        for element in page['elements']:
            element['targetPage'] = page['index']
            element['targetId'] = element['id']
            candidates = [] if element.get('keepAuthoredLabel') else by_name.get(element.get('semanticName', element['name']), [])
            semantic_id = element.get('semanticCanonicalId')
            if semantic_id:
                candidates = [next((candidate for candidate in candidates if candidate['id'] == semantic_id),
                                   {'id': semantic_id, 'structural': False})]
            if candidates:
                chosen, method = choose(element, candidates)
                if semantic_id:
                    method = 'semantic_native'
                element['id'] = chosen['id']
                element['canonicalId'] = chosen['id']
                element['sourceId'] = chosen['id']
                element['referenceMatched'] = True
                element['referenceMatchMethod'] = method
                element['referenceStructural'] = bool(chosen.get('structural'))
                if chosen.get('chart') and not element.get('chart'):
                    # Только справочная модель – геометрия и оформление остаются целевыми.
                    element['referenceChart'] = copy.deepcopy(chosen['chart'])
                matches.append({'targetPage': page['index'], 'targetId': element['targetId'],
                                'id': element['id'], 'name': element['name'], 'method': method})
            else:
                element['canonicalId'] = None
                element['sourceId'] = None
                element['referenceMatched'] = False
                unmatched.append({'page': page['index'], 'id': element['id'], 'name': element['name'],
                                  'kind': element['kind'], 'structural': bool(element.get('structural')),
                                  'text': plain(element)[:180]})
            if element.get('image'):
                image = element['image']
                asset = image.get('svg') or image.get('src')
                if asset:
                    image['url'] = f"{layout['assetBase']}/{asset}"
            seen[element['id']].append(element['targetId'])
        duplicates += [{'page': page['index'], 'id': ident, 'targetIds': ids}
                       for ident, ids in seen.items() if len(ids) > 1]
        for prefix, ident in [('gdp_structure_treemap', 'p1-gdp_structure_treemap'),
                              ('debt_treemap', 'p1-debt_treemap')]:
                cells = [element for element in page['elements']
                         if re.fullmatch(re.escape(prefix) + r'[ _]cell[ _]\d+', element['name'])]
                labels = [element for element in page['elements']
                          if re.fullmatch(re.escape(prefix) + r'[ _]label[ _]\d+', element['name'])]
                if not cells:
                    continue
                box = union_box(cells)
                overflow = [element['targetId'] for element in labels
                            if not (box[0] - 1 <= element['box'][0]
                                    and box[1] - 1 <= element['box'][1]
                                    and element['box'][0] + element['box'][2] <= box[0] + box[2] + 1
                                    and element['box'][1] + element['box'][3] <= box[1] + box[3] + 1)]
                layout['manualTreemaps'].append({'id': ident, 'page': page['index'], 'box': box,
                                                 'namePrefix': prefix,
                                                 'cellNames': [element['name'] for element in cells],
                                                 'labelNames': [element['name'] for element in labels],
                                                 'targetIds': [element['targetId'] for element in cells + labels],
                                                 'labelOverflow': overflow})
    # У целевых трёх листов нет вариантов карточек старого третьего листа.
    for key in ('sheet1Variants', 'sheet2Variants', 'sheet3Variants'):
        layout[key] = {}
    output = folder / 'target-layout.json' if STAGE else data / 'layout.json'
    output.write_text(json.dumps(layout, ensure_ascii=False, indent=1), encoding='utf-8')
    report = {'template': f'template_{index}', 'slides': len(layout['sheets']),
              'objects': sum(len(page['elements']) for page in layout['sheets']),
              'matched': len(matches), 'unmatched': unmatched, 'duplicates': duplicates,
              'manualTreemaps': layout['manualTreemaps'], 'matches': matches,
              'assets': [item.name for item in assets.iterdir()]}
    (folder / 'mapping-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding='utf-8')
    print(json.dumps({key: report[key] for key in ('template', 'slides', 'objects', 'matched', 'duplicates', 'manualTreemaps')}, ensure_ascii=False))


if __name__ == '__main__':
    reference, by_name = reference_catalog()
    for index in args.templates:
        process(index, reference, by_name)
