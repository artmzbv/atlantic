"""Обрезка служебных слайдов из PPTX.

С листа 4 и далее в шаблоне живут раскладки карточек листа 3 (по слайду
на каждое число проектов). В макет и в выгрузки страны они попадать
не должны: в пакете остаются только первые SHEET_SLIDES слайдов.

Правится на уровне zip: удаляются части слайдов и их связи, ссылки
из presentation.xml и [Content_Types].xml. Осиротевшие диаграммы и
картинки остаются в пакете — PowerPoint на них не жалуется.
"""
import os
import re
import shutil
import tempfile
import zipfile

from lxml import etree

SHEET_SLIDES = 3

P_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main'
R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'
CT_NS = 'http://schemas.openxmlformats.org/package/2006/content-types'


def strip_extra_slides(path, keep=SHEET_SLIDES, keep_slides=None):
    """Оставить в PPTX первые keep слайдов; файл правится на месте.

    keep_slides — явный набор номеров (например {1, 2, 7}: два листа
    и выбранный вариант листа 3); тогда keep не используется.
    """
    keep_set = set(keep_slides) if keep_slides else set(range(1, keep + 1))
    with zipfile.ZipFile(path) as src:
        names = src.namelist()
        numbers = sorted(
            int(re.search(r'slide(\d+)\.xml$', name).group(1))
            for name in names
            if re.fullmatch(r'ppt/slides/slide\d+\.xml', name)
        )
        extra = [number for number in numbers if number not in keep_set]
        if not extra:
            return 0

        drop = set()
        for number in extra:
            drop.add(f'ppt/slides/slide{number}.xml')
            drop.add(f'ppt/slides/_rels/slide{number}.xml.rels')

        # связи презентации: какие r:id ведут на удаляемые слайды
        rels_doc = etree.fromstring(src.read('ppt/_rels/presentation.xml.rels'))
        dropped_ids = set()
        for rel in list(rels_doc):
            target = rel.get('Target') or ''
            match = re.fullmatch(r'slides/slide(\d+)\.xml', target)
            if match and int(match.group(1)) not in keep_set:
                dropped_ids.add(rel.get('Id'))
                rels_doc.remove(rel)

        pres_doc = etree.fromstring(src.read('ppt/presentation.xml'))
        sld_list = pres_doc.find(f'{{{P_NS}}}sldIdLst')
        for sld in list(sld_list):
            if sld.get(f'{{{R_NS}}}id') in dropped_ids:
                sld_list.remove(sld)

        types_doc = etree.fromstring(src.read('[Content_Types].xml'))
        for override in list(types_doc):
            part = (override.get('PartName') or '').lstrip('/')
            if part in drop:
                types_doc.remove(override)

        replaced = {
            'ppt/_rels/presentation.xml.rels': rels_doc,
            'ppt/presentation.xml': pres_doc,
            '[Content_Types].xml': types_doc,
        }

        fd, tmp = tempfile.mkstemp(suffix='.pptx', dir=os.path.dirname(path))
        os.close(fd)
        with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as dst:
            for item in src.infolist():
                if item.filename in drop:
                    continue
                if item.filename in replaced:
                    data = etree.tostring(
                        replaced[item.filename], xml_declaration=True,
                        encoding='UTF-8', standalone=True,
                    )
                else:
                    data = src.read(item.filename)
                dst.writestr(item, data)
    shutil.move(tmp, path)
    return len(extra)
