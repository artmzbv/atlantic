"""Expose visible, non-placeholder template 3 master artwork in its HTML layout."""
from collections import defaultdict, deque
import copy
import hashlib
from pathlib import Path
import re
from types import SimpleNamespace

from pptx import Presentation

import extract_layout

P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
NS = {'p': P, 'a': A}
SHAPES = {'sp', 'pic', 'graphicFrame', 'grpSp', 'cxnSp'}
FALSE = {'0', 'false', 'off'}


def local(node):
    return node.tag.rsplit('}', 1)[-1]


def properties(node):
    for tag in ('nvSpPr', 'nvPicPr', 'nvGraphicFramePr', 'nvGrpSpPr', 'nvCxnSpPr'):
        result = node.find(f'{{{P}}}{tag}/{{{P}}}cNvPr')
        if result is not None:
            return result
    return None


def visible_nodes(owner):
    counts = {'placeholdersSkipped': 0, 'hiddenSkipped': 0}

    def prune(node):
        if local(node) in SHAPES:
            prop = properties(node)
            if prop is not None and prop.get('hidden', '').lower() in {'1', 'true', 'on'}:
                counts['hiddenSkipped'] += 1
                return None
            if local(node) != 'grpSp' and node.find('.//p:ph', NS) is not None:
                counts['placeholdersSkipped'] += 1
                return None
        result = copy.deepcopy(node)
        if local(node) in {'grpSp', 'AlternateContent', 'Choice', 'Fallback'}:
            for child in list(result):
                filtered = prune(child)
                if filtered is None:
                    result.remove(child)
                else:
                    result.replace(child, filtered)
        return result

    nodes = []
    for source in owner.shapes._spTree:
        if local(source) not in SHAPES | {'AlternateContent'}:
            continue
        node = prune(source)
        if node is not None:
            nodes.append(node)
    return nodes, counts


def role(element, height, ordinal):
    x, y, w, h = element['box']
    if y >= height - 120:
        if element['kind'] == 'image':
            return 'footer_master_logo'
        text = ''.join(run.get('t', '') for paragraph in element.get('text', {}).get('paragraphs', [])
                       for run in paragraph.get('runs', []))
        if text.strip():
            return 'footer_master_year' if re.search(r'\b20\d{2}\b', text) else f'footer_master_text_{ordinal}'
        return 'master_bottom_line' if w > height / 3 else f'footer_master_shape_{ordinal}'
    if y < 140 and w > height / 3:
        return 'master_top_line'
    return f'master_static_{ordinal}'


def already_visible(element, existing):
    for prior in existing:
        if prior.get('kind') != element.get('kind') or len(prior.get('box', [])) != 4:
            continue
        if max(abs(a - b) for a, b in zip(prior['box'], element['box'])) > .1:
            continue
        if any(prior.get(key) != element.get(key) for key in ('fill', 'fillCss', 'line', 'geom', 'rot')):
            continue
        if element.get('image'):
            a = element['image'].get('svg') or element['image'].get('src')
            b = prior.get('image', {}).get('svg') or prior.get('image', {}).get('src')
            if a != b:
                continue
            if element['image'].get('crop') != prior.get('image', {}).get('crop'):
                continue
        elif element.get('text') != prior.get('text'):
            continue
        return True
    return False


def augmentTemplate3Layout(layout, pptx, assetsdir):
    """Return a new layout; the authored PPTX and existing slide objects stay intact."""
    path, assets = Path(pptx), Path(assetsdir)
    source_hash = hashlib.sha256(path.read_bytes()).hexdigest()
    assets.mkdir(parents=True, exist_ok=True)
    presentation = Presentation(str(path))
    result = copy.deepcopy(layout)
    report = []
    for page in result.get('sheets', []):
        slide = presentation.slides[page.get('slide', page['index']) - 1]
        master, slide_layout = slide.slide_layout.slide_master, slide.slide_layout
        show_master = slide.element.get('showMasterSp', '1').lower() not in FALSE \
            and slide_layout.element.get('showMasterSp', '1').lower() not in FALSE
        owners = ([('master', master)] if show_master else []) + [('layout', slide_layout)]
        added = []
        for owner_kind, owner in owners:
            nodes, skipped = visible_nodes(owner)
            colors, fonts = extract_layout.parse_theme(SimpleNamespace(slide_masters=[master]))
            context = {'colors': colors, 'fonts': fonts, 'seen': {item.name for item in assets.iterdir()},
                       'out_img': str(assets), 'sheet_w': presentation.slide_width,
                       'sheet_h': presentation.slide_height, 'ids': {}, 'group_parents': {}}
            source_part = str(owner.part.partname)
            owner_slug = Path(source_part).stem
            native_ids = defaultdict(deque)
            for source in nodes:
                for node in source.iter():
                    if local(node) in SHAPES - {'grpSp'}:
                        prop = properties(node)
                        if prop is not None:
                            native_ids[prop.get('name')].append(prop.get('id'))
            inherited = extract_layout.walk(nodes, owner, context,
                                             prefix=f'p{page["index"]}-master_{owner_slug}_')
            emitted = []
            for ordinal, element in enumerate(inherited, 1):
                source_name = element.get('name')
                native_id = native_ids[source_name].popleft() if native_ids[source_name] else str(ordinal)
                ident = f'p{page["index"]}-master_{owner_slug}_{native_id}'
                if any(prior.get('id') == ident for prior in page['elements']) or already_visible(element, page['elements'] + added):
                    continue
                element.update(id=ident, name=role(element, result['h'], ordinal),
                               targetId=ident, targetPage=page['index'], structural=True,
                               referenceStructural=True, referenceMatched=False, canonicalId=None, sourceId=None,
                               inheritedMaster=True, masterSourcePart=source_part, masterSourceShapeId=native_id,
                               masterSourceShapeName=source_name, inheritedFrom=owner_kind)
                if element.get('text'):
                    element['referenceLabel'] = '\n'.join(''.join(run.get('t', '') for run in paragraph.get('runs', []))
                                                           for paragraph in element['text']['paragraphs'])
                if element.get('image'):
                    asset = element['image'].get('svg') or element['image'].get('src')
                    if asset:
                        element['image']['url'] = f'/templates/template_3/{asset}'
                        assert (assets / asset).is_file(), f'Missing master asset: {asset}'
                added.append(element)
                emitted.append({'id': ident, 'name': element['name'], 'nativeId': native_id,
                                'nativeName': source_name, 'kind': element['kind'], 'box': element['box'],
                                'text': element.get('referenceLabel'), 'image': element.get('image')})
            report.append({'page': page['index'], 'ownerKind': owner_kind, 'sourcePart': source_part,
                           'showMasterShapes': show_master, **skipped, 'objects': emitted})
        page['elements'] = added + page['elements']
    result['masterShapeAudit'] = report
    assert hashlib.sha256(path.read_bytes()).hexdigest() == source_hash, 'Source PPTX changed during master extraction'
    return result
