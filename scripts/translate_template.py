"""Шаблон на другом языке: копия русского шаблона с переведёнными текстами.

    python scripts/translate_template.py [template_ru.pptx] [template_eng.pptx] [translation.json]
    python scripts/translate_template.py template_ru.pptx template_fra.pptx src/data/sheet_fr/translation.json
    python scripts/translate_template.py slide_1.pptx slide_1_fra.pptx src/data/sheet_fr/translation.json

Русский шаблон только читается — пишется отдельный файл. По умолчанию —
английский (src/data/sheet_en/translation.json). Перевод на языке — один
файл на оба шаблона, дашборд и слайд (его же берёт веб, чтобы перевести
шаблонные подписи в контенте стран); _lang в нём — язык прогонов для
проверки орфографии PowerPoint:
  paragraphs — абзацы фигур, таблиц и заголовков диаграмм;
  charts     — подписи внутри диаграмм (категории, названия рядов).

Абзац переводится целиком. Прогоны с одинаковым оформлением идут одной
меткой <n>…</n>, перенос строки — <br/>. Перевод метки ложится в первый
прогон её группы, остальные прогоны группы пустеют: число прогонов то же,
что в русском шаблоне, поэтому контент стран (он адресует прогоны по
номеру) встаёт на те же места и с тем же оформлением.

Геометрия, имена фигур, картинки — без изменений: макет английского листа
(extract_layout.py sheet_en) совпадает с русским всем, кроме текста.
"""
import io
import json
import os
import re
import sys
import zipfile

from lxml import etree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import template_fixes  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, 'template_ru.pptx')
TARGET = os.path.join(ROOT, 'template_eng.pptx')
TRANSLATION = os.path.join(ROOT, 'src', 'data', 'sheet_en', 'translation.json')

A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
C = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
CX = 'http://schemas.microsoft.com/office/drawing/2014/chartex'
S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
CYR = re.compile('[А-Яа-яЁё]')
# атрибуты прогона, которые не меняют вид (язык, проверка орфографии)
NOISE = {'lang', 'altLang', 'dirty', 'err', 'smtClean', 'noProof', 'bmk'}
# drawings — надписи поверх диаграмм (c:userShapes): так набрана подпись
# «Все ж/д по текущему статусу» на слайде
PARTS = re.compile(r'ppt/(slides/slide\d+|charts/chart[^/]*|drawings/drawing\d+'
                   r'|slideLayouts/slideLayout\d+|slideMasters/slideMaster\d+)\.xml$')
WORKBOOKS = re.compile(r'ppt/embeddings/[^/]+\.xlsx$')
TAG = re.compile(r'<(\d+)>(.*?)</\1>|<br/>', re.S)
# язык прогонов (проверка орфографии в PowerPoint) — из файла перевода, _lang
LANG = 'en-US'


def style_key(run):
    rpr = run.find('{%s}rPr' % A)
    if rpr is None:
        return ''
    clone = etree.fromstring(etree.tostring(rpr))
    for name in list(clone.attrib):
        if name in NOISE:
            del clone.attrib[name]
    return etree.tostring(clone, method='c14n').decode()


def paragraph_groups(p):
    """Прогоны абзаца по оформлению: [ключ, [прогоны], текст]; a:br — 'BR'."""
    groups = []
    for child in p:
        tag = etree.QName(child).localname
        if tag in ('r', 'fld'):
            t = child.find('{%s}t' % A)
            text = (t.text or '') if t is not None else ''
            key = style_key(child)
            if groups and groups[-1][0] == key and groups[-1][0] != 'BR':
                groups[-1][1].append(child)
                groups[-1][2] += text
            else:
                groups.append([key, [child], text])
        elif tag == 'br':
            groups.append(['BR', [child], '\n'])
    return groups


def tagged(groups):
    """Ключ абзаца в переводе — так же его строит выборка строк."""
    texts = [g for g in groups if g[0] != 'BR']
    if len(texts) <= 1:
        return ''.join(g[2] for g in groups).replace('\n', '<br/>')
    out, n = [], 0
    for g in groups:
        if g[0] == 'BR':
            out.append('<br/>')
        else:
            n += 1
            out.append(f'<{n}>{g[2]}</{n}>')
    return ''.join(out)


def flat(en):
    """Перевод без переносов строки (они остаются элементами шаблона)."""
    return re.sub(r'\s*<br/>\s*', ' ', en).strip()


def english_texts(groups, en):
    """Текст перевода для каждой текстовой группы абзаца (или None)."""
    texts = [g for g in groups if g[0] != 'BR']
    if len(texts) <= 1:
        # одна группа — весь текст её; переносы шаблона остаются на местах
        return [flat(en)]
    tokens = [('BR', None) if m.group(0) == '<br/>' else (int(m.group(1)), m.group(2))
              for m in TAG.finditer(en)]
    shape = ['BR' if g[0] == 'BR' else 'T' for g in groups]
    if ['BR' if kind == 'BR' else 'T' for kind, _ in tokens] != shape:
        return None
    numbers = [kind for kind, _ in tokens if kind != 'BR']
    if numbers != list(range(1, len(numbers) + 1)):
        return None
    return [text for kind, text in tokens if kind != 'BR']


def set_lang(run):
    rpr = run.find('{%s}rPr' % A)
    if rpr is not None and rpr.get('lang'):
        rpr.set('lang', LANG)


def translate_paragraph(p, paragraphs, report):
    groups = paragraph_groups(p)
    plain = ''.join(g[2] for g in groups)
    if not plain.strip() or not CYR.search(plain):
        return False
    key = tagged(groups)
    en = paragraphs.get(key)
    if en is None:
        report['missing'].append(key)
        return False
    texts = english_texts(groups, en)
    if texts is None:
        # метки перевода не сошлись с русскими: весь абзац — в первый прогон
        report['mismatch'].append(key)
        texts = [flat(TAG.sub(lambda m: '<br/>' if m.group(0) == '<br/>' else m.group(2), en))]
        texts += [''] * (sum(1 for g in groups if g[0] != 'BR') - 1)
    for group, text in zip((g for g in groups if g[0] != 'BR'), texts):
        for index, run in enumerate(group[1]):
            t = run.find('{%s}t' % A)
            if t is not None:
                t.text = text if index == 0 else ''
            set_lang(run)
    end = p.find('{%s}endParaRPr' % A)
    if end is not None and end.get('lang'):
        end.set('lang', LANG)
    return True


# Подписи, которые в переводе остаются в одну строку: рамка на слайде узкая
# (97 px), и «La population va encore croître» иначе переносилась. Справа
# от подписи пусто — строка уходит туда.
NO_WRAP = {'pop_subtitle'}
# правило только для шаблона слайда (slide_1.pptx), дашборд не трогается
ONE_LINE = False


def keep_one_line(root):
    for shape in root.iter('{%s}sp' % P):
        props = shape.find('{%s}nvSpPr/{%s}cNvPr' % (P, P))
        body = shape.find('{%s}txBody/{%s}bodyPr' % (P, A))
        if props is not None and body is not None and props.get('name') in NO_WRAP:
            body.set('wrap', 'none')


def keep_single_words(root, translated):
    """Фигура, где после перевода одно слово («Tourisme», «Échanges»), — без
    переноса: рамка рассчитана на русское слово, и длинное слово PowerPoint
    рвал посередине («Commerc-e»). Слово выходит за рамку на пару пикселей,
    но читается целым."""
    for shape in root.iter('{%s}sp' % P):
        body = shape.find('{%s}txBody' % P)
        if body is None or not any(p in translated for p in body.iter('{%s}p' % A)):
            continue
        # рамка комментария страны: в шаблоне одно слово-заглушка
        # («Комментарий»), а у страны абзац — без переноса он уходил
        # одной строкой за край слайда (порты Эфиопии в EN/FR)
        props_name = shape.find('{%s}nvSpPr/{%s}cNvPr' % (P, P))
        if props_name is not None and 'comment' in (props_name.get('name') or ''):
            continue
        text = ''.join(t.text or '' for t in body.iter('{%s}t' % A)).strip()
        if text and not re.search(r'\s', text):
            props = body.find('{%s}bodyPr' % A)
            if props is not None:
                props.set('wrap', 'none')


def translate_part(xml, table, report, chart):
    root = etree.fromstring(xml)
    changed = 0
    translated = set()
    for p in root.iter('{%s}p' % A):
        if translate_paragraph(p, table['paragraphs'], report):
            changed += 1
            translated.add(p)
    keep_single_words(root, translated)
    if ONE_LINE:
        keep_one_line(root)
    if chart:
        # подписи диаграмм: кэш строк обычных (c:v) и treemap (cx:pt, cx:v)
        labels = [*root.iter('{%s}v' % C), *root.iter('{%s}v' % CX), *root.iter('{%s}pt' % CX)]
        for v in labels:
            if v.text and CYR.search(v.text):
                en = table['charts'].get(v.text, table['paragraphs'].get(v.text))
                if en is None:
                    report['missing'].append(v.text)
                    continue
                v.text = en
                changed += 1
        # Внешний уровень многоуровневых категорий из одних номеров (баланс
        # культур: группы 1–5) — служебный. В русском его прячут длинные
        # «Использование/Ресурсы», короткие «Use/Supply» его открывают:
        # номера заменяются пробелом (пустую группу PowerPoint не рисует,
        # и пропали бы линии между культурами).
        for cache in root.iter('{%s}multiLvlStrCache' % C):
            for level in cache.findall('{%s}lvl' % C)[1:]:
                values = level.findall('{%s}pt/{%s}v' % (C, C))
                if values and all(re.fullmatch(r'\d+', v.text or '') for v in values):
                    for v in values:
                        v.text = ' '
                    changed += 1
    if not changed:
        return None
    return etree.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True)


def translate_workbook(data, table, report):
    """Встроенная книга диаграммы: PowerPoint берёт подписи из неё, когда
    открывают «Изменить данные», — иначе там вернулся бы русский."""
    source = zipfile.ZipFile(io.BytesIO(data))
    if 'xl/sharedStrings.xml' not in source.namelist():
        return None
    root = etree.fromstring(source.read('xl/sharedStrings.xml'))
    changed = 0
    for si in root.iter('{%s}si' % S):
        ts = si.findall('.//{%s}t' % S)
        text = ''.join(t.text or '' for t in ts)
        if not CYR.search(text):
            continue
        en = table['charts'].get(text, table['paragraphs'].get(text))
        if en is None:
            report['workbook'].append(text)
            continue
        ts[0].text = en
        for t in ts[1:]:
            t.text = ''
        changed += 1
    if not changed:
        return None
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as target:
        for item in source.infolist():
            body = (etree.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True)
                    if item.filename == 'xl/sharedStrings.xml' else source.read(item.filename))
            target.writestr(item, body)
    return out.getvalue()


def main(source=SOURCE, target=TARGET, translation=TRANSLATION):
    if os.path.abspath(source) == os.path.abspath(target):
        raise SystemExit('шаблон не переписывается: укажите другой файл для результата')
    with open(translation, encoding='utf-8') as f:
        table = json.load(f)
    global LANG, ONE_LINE
    LANG = table.get('_lang', 'en-US')
    ONE_LINE = 'slide' in os.path.basename(source).lower()
    report = {'missing': [], 'mismatch': [], 'workbook': []}
    # подписи, исправленные без правки шаблона, переводятся уже новыми
    fixes = template_fixes.fixes_for(source)
    parts = 0
    with zipfile.ZipFile(source) as src, zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as out:
        for item in src.infolist():
            data = src.read(item.filename)
            data = template_fixes.fix_part(fixes, item.filename, data) or data
            new = None
            if PARTS.match(item.filename):
                new = translate_part(data, table, report, '/charts/' in item.filename)
            elif WORKBOOKS.match(item.filename):
                new = translate_workbook(data, table, report)
            if new is not None:
                parts += 1
            out.writestr(item, new if new is not None else data)
    print(f'{os.path.basename(target)}: переведено частей {parts}')
    for name, title in (('missing', 'нет перевода'), ('mismatch', 'метки не сошлись'),
                        ('workbook', 'нет перевода во встроенной книге')):
        unique = sorted(set(report[name]))
        if unique:
            print(f'  {title}: {len(unique)}')
            for text in unique[:20]:
                print(f'    {text[:120]!r}')
    return report


if __name__ == '__main__':
    main(*sys.argv[1:4])
