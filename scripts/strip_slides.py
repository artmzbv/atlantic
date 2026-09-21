"""Обрезка служебных слайдов из PPTX.

Кроме листов страны в шаблоне живут раскладки карточек листа 3 (по слайду
на каждое число проектов) и свои листы 1 отдельных стран (метка
sheet1_<ISO>). В выгрузку страны попадают только её три листа.

Правится на уровне zip: удаляются части слайдов и их связи, ссылки
из presentation.xml и [Content_Types].xml. Осиротевшие диаграммы и
картинки остаются в пакете — PowerPoint на них не жалуется.
"""
import os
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

    keep_slides — явные номера слайдов в порядке показа (например [1, 3, 7]:
    лист 1, лист 2 и выбранный вариант листа 3); тогда keep не используется.
    Список задаёт и порядок листов в файле: свой лист 1 страны может стоять
    в шаблоне где угодно, а в выгрузке он первый. Набор (set) — по возрастанию.
    """
    if not keep_slides:
        wanted = list(range(1, keep + 1))
    elif isinstance(keep_slides, (set, frozenset)):
        wanted = sorted(keep_slides)
    else:
        wanted = list(keep_slides)
    with zipfile.ZipFile(path) as src:
        # слайды в порядке показа: sldIdLst → связь → часть слайда
        rels_doc = etree.fromstring(src.read('ppt/_rels/presentation.xml.rels'))
        targets = {rel.get('Id'): rel.get('Target') or '' for rel in rels_doc}
        pres_doc = etree.fromstring(src.read('ppt/presentation.xml'))
        sld_list = pres_doc.find(f'{{{P_NS}}}sldIdLst')
        shown = list(sld_list)
        kept = [shown[number - 1] for number in wanted if 0 < number <= len(shown)]
        dropped = [sld for sld in shown if sld not in kept]
        if not dropped and kept == shown:
            return 0

        drop = set()
        dropped_ids = set()
        for sld in dropped:
            rel_id = sld.get(f'{{{R_NS}}}id')
            dropped_ids.add(rel_id)
            target = targets.get(rel_id, '')
            part = target.lstrip('/') if target.startswith('/') else f'ppt/{target}'
            folder, name = part.rsplit('/', 1)
            drop.add(part)
            drop.add(f'{folder}/_rels/{name}.rels')

        # связи презентации на удаляемые слайды
        for rel in list(rels_doc):
            if rel.get('Id') in dropped_ids:
                rels_doc.remove(rel)

        # оставшиеся слайды — в заданном порядке
        for sld in shown:
            sld_list.remove(sld)
        for sld in kept:
            sld_list.append(sld)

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
    return len(dropped)
