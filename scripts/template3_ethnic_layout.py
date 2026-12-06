"""Bind template 3's authored ethnic and language objects without editing the deck."""
import copy
import hashlib
import re
from pathlib import Path

from lxml import etree
from pptx import Presentation

import extract_layout

P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
A = 'http://schemas.openxmlformats.org/drawingml/2006/main'


def plain(element):
    return '\n'.join(''.join(run.get('t', '') for run in paragraph.get('runs', []))
                     for paragraph in element.get('text', {}).get('paragraphs', [])).strip()


def nearby(element, heading):
    x, y, w, h = element['box']
    hx, hy, hw, hh = heading['box']
    return abs(x - hx) < 50 and hy <= y <= hy + hh + 35


def empty_source_field(slide, presentation, layout):
    tree = copy.deepcopy(slide.shapes._spTree)
    found = False
    for node in tree.iter(f'{{{P}}}sp'):
        props = node.find(f'{{{P}}}nvSpPr/{{{P}}}cNvPr')
        if props is None or props.get('name') != 'ethnic_groups_source':
            continue
        body = node.find(f'{{{P}}}txBody')
        if body is None or any((part.text or '').strip() for part in body.iter(f'{{{A}}}t')):
            continue
        paragraph = body.find(f'{{{A}}}p')
        if paragraph is None:
            paragraph = etree.SubElement(body, f'{{{A}}}p')
        run = etree.Element(f'{{{A}}}r')
        etree.SubElement(run, f'{{{A}}}t').text = '_'
        end = paragraph.find(f'{{{A}}}endParaRPr')
        paragraph.insert(list(paragraph).index(end) if end is not None else len(paragraph), run)
        found = True
    if not found:
        return None
    context = {'colors': layout['theme']['colors'], 'fonts': layout['theme']['fonts'],
               'seen': set(), 'sheet_w': presentation.slide_width, 'sheet_h': presentation.slide_height,
               'ids': {}, 'group_parents': {}, 'skip_images': True}
    elements = extract_layout.walk(list(tree), slide, context, prefix='p1-')
    field = next((element for element in elements if element['name'] == 'ethnic_groups_source'), None)
    if field:
        for paragraph in field['text']['paragraphs']:
            for run in paragraph['runs']:
                run['t'] = ''
    return field


def augmentTemplate3EthnicLayout(layout, pptx):
    """Return metadata aliases for existing objects; retain every native name and box."""
    path = Path(pptx)
    source_hash = hashlib.sha256(path.read_bytes()).hexdigest()
    result = copy.deepcopy(layout)
    page = next((sheet for sheet in result.get('sheets', []) if sheet.get('index') == 1), None)
    if page is None:
        return result
    elements = page['elements']
    ethnic_heads = [element for element in elements if plain(element).startswith('Этнический состав')]
    language_heads = [element for element in elements if re.fullmatch(r'Языки(?: и религии)?', plain(element))]
    ethnic_heading = next((element for element in ethnic_heads if element['name'] == 'TextBox 6'), None)
    language_heading = next((element for element in language_heads if element['name'] == 'TextBox 17'), None)

    for heading, old_name in ((ethnic_heading, 'ethnic_groups_title'), (language_heading, 'languages_title')):
        if not heading:
            continue
        heading.update(keepAuthoredLabel=True, referenceStructural=True, structural=True,
                       referenceLabel=plain(heading))
        for old in elements:
            if old['name'] == old_name and max(abs(a - b) for a, b in zip(old['box'], heading['box'])) < 1:
                old.update(hiddenDuplicate=True, duplicateOf=heading.get('targetId', heading['id']))

    ethnic_anchor = ethnic_heading or (ethnic_heads[0] if ethnic_heads else None)
    if ethnic_anchor:
        candidates = [element for element in elements if element.get('kind') == 'chart'
                      and element.get('chart', {}).get('kind') == 'doughnut' and nearby(element, ethnic_anchor)]
        if len(candidates) == 1:
            chart = candidates[0]
            chart.update(semanticName='ethnic_groups_chart', semanticCanonicalId='p1-ethnic_groups_chart')
            chart['chart']['extraPointColor'] = result.get('theme', {}).get('colors', {}).get('accent2')

    language_anchor = language_heading or (language_heads[0] if language_heads else None)
    if language_anchor:
        bodies = [element for element in elements if element.get('text') and nearby(element, language_anchor)
                  and element['box'][3] > 40 and element['name'] == 'TextBox 21'
                  and re.search(r'Официальн|Местные|Религии', plain(element))]
        if len(bodies) == 1:
            bodies[0].update(semanticName='languages_religions_text',
                             semanticCanonicalId='p2-languages_religions_text')

    if not any(element['name'] == 'ethnic_groups_source' for element in elements):
        presentation = Presentation(str(path))
        field = empty_source_field(presentation.slides[(page.get('slide') or 1) - 1], presentation, result)
        if field:
            field.update(semanticName='ethnic_groups_source', semanticCanonicalId='p1-ethnic_groups_source',
                         nativeEmptyField=True)
            elements.append(field)
    assert hashlib.sha256(path.read_bytes()).hexdigest() == source_hash, 'Source PPTX changed during ethnic metadata extraction'
    return result
