"""Подписи шаблона, исправленные при сборке, без правки самого файла.

template_ru.pptx автор правит сам, скрипты его только читают. Когда
подпись надо поменять, а шаблон не трогаем (решение автора), она меняется
в копиях: в той, из которой снимается макет и собирается выгрузка
(extract_layout.py, fill_template.py), и в переводных шаблонах
(translate_template.py переводит уже новый текст).

Правка — (имя фигуры, прежний текст, новый): весь абзац или кусок текста
внутри прогона (опечатка). Меняется, только пока прежний текст на месте:
поправит автор шаблон сам — правка ничего не делает.
"""
import os
import re
import zipfile

from lxml import etree

A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
SLIDE = re.compile(r'ppt/slides/slide\d+\.xml$')

FIXES = {
    'template_ru.pptx': [
        # 2026-10-21: подпись как в slide_1.pptx (TextBox 3587 блока
        # «Здравоохранение»): в данных текущие расходы, а не госрасходы.
        # С переделки блока 2026-10-22 подпись — TextBox 3828 (была 99)
        ('TextBox 3828', 'Госрасходы на здравоохранение, % ВВП',
         'Текущие расходы на здравоохранение, % ВВП'),
        # 2026-10-21: опечатка в подписи «Сельского хозяйства» Экв. Гвинеи
        ('agro_alt_equatorial_guinea_info', 'Произовдство', 'Производство'),
    ],
}


def fixes_for(path):
    return FIXES.get(os.path.basename(path), [])


def fix_part(fixes, name, data):
    """Часть пакета с исправленными подписями; None — править нечего."""
    if not fixes or not SLIDE.match(name):
        return None
    text = data.decode('utf-8')
    if not any(old in text for _, old, _ in fixes):
        return None
    root = etree.fromstring(data)
    changed = 0
    for shape in root.iter('{%s}sp' % P):
        props = shape.find('.//{%s}cNvPr' % P)
        if props is None:
            continue
        for shape_name, old, new in fixes:
            if props.get('name') != shape_name:
                continue
            for paragraph in shape.iter('{%s}p' % A):
                runs = paragraph.findall('.//{%s}t' % A)
                if runs and ''.join(t.text or '' for t in runs) == old:
                    runs[0].text = new
                    for t in runs[1:]:
                        t.text = ''
                    changed += 1
                    continue
                # кусок текста внутри прогона (опечатка) — только он
                for t in runs:
                    if t.text and old in t.text:
                        t.text = t.text.replace(old, new)
                        changed += 1
    if not changed:
        return None
    return etree.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True)


def write_fixed(source, target):
    """Копия шаблона source в target с исправленными подписями.

    False — для этого шаблона правок нет, копия не писалась.
    """
    fixes = fixes_for(source)
    if not fixes:
        return False
    with zipfile.ZipFile(source) as src, zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as out:
        for item in src.infolist():
            data = src.read(item.filename)
            new = fix_part(fixes, item.filename, data)
            out.writestr(item, new if new is not None else data)
    return True
