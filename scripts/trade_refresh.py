"""По кнопке дашборда: UN Comtrade → tr_ru → Sheet1. Ручные ноутбуки используют те же загрузчики."""
import argparse
from collections import Counter
from contextlib import contextmanager
from datetime import date
import hashlib
import json
import math
import os
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile

from openpyxl import Workbook, load_workbook
from openpyxl.utils import get_column_letter
from comtrade import download_trade as world
from comtrade_russia import download_trade_russia as russia
from debt.download_debt import COUNTRY_DICTIONARY, country_name, sheet_country_code

SCRIPTS = Path(__file__).resolve().parent
MODES = ('world', 'russia')
FLAT = world.flat_columns()[2:]
CARD = ('ru_trade_share_year', 'ru_trade_share', 'ru_trade_share_rank', 'ru_import_share',
        'ru_import_share_rank', 'ru_export_share', 'ru_export_share_rank', 'good_from_russia',
        'good_from_russia_share', 'good_from_russia_rank')
# Повторяющиеся заголовки сводки различаем по порядку, как в существующей книге.
SUMMARY = [
    ('Год', 'ru_trade_share_year'), ('Импорт из России, млн долл.', 'ru_import_mln'),
    ('Импорт из всех стран, млн долл.', 'world_import_mln'), ('Экспорт в Россию, млн долл.', 'ru_export_mln'),
    ('Экспорт во все страны, млн долл.', 'world_export_mln'), ('Оборот с Россией, млн долл.', 'ru_turnover_mln'),
    ('Оборот со всем миром, млн долл.', 'world_turnover_mln'), ('Стоимость товара, млн долл.', 'good_from_russia_value_mln'),
    ('Объёмы и партнёры UN Comtrade', 'source'), ('Товар UN Comtrade', 'product_source'), ('Год', 'ru_trade_share_year'),
    ('Доля в обороте', 'ru_trade_share'), ('Место по обороту', 'ru_trade_share_rank'),
    ('Доля в импорте', 'ru_import_share'), ('Место по импорту', 'ru_import_share_rank'),
    ('Доля в экспорте', 'ru_export_share'), ('Место по экспорту', 'ru_export_share_rank'),
    ('Код HS4', 'good_from_russia_code'), ('Главный товар импорта из России', 'good_from_russia'),
    ('Стоимость товара, млн долл.', 'good_from_russia_value_mln'),
    ('Доля товара в импорте из России', 'good_from_russia_share'), ('Место России в импорт товара', 'good_from_russia_rank'),
    ('Примечание', 'notes')]


def summary_columns():
    counts = Counter()
    result = {}
    for label, field in SUMMARY:
        counts[label] += 1
        result[label, counts[label]] = field
    return result


def structure_keys():
    return [key for key in russia.STRUCTURE_HEADERS if key not in ('country', 'страна')]


def links(mode):
    """Поле Sheet1 → заголовок tr_ru (с номером вхождения для сводки)."""
    if mode == 'world':
        names = [f'{side}_{key}' for side in ('import', 'export') for key in [*FLAT, 'source']]
        return {key: key for key in names} | {'date': 'export_date', 'trade_world_loaded': 'trade_world_loaded'}
    result = {key: key for key in structure_keys() if key.startswith(('imp_ru_', 'exp_ru_'))}
    result.update(tr_ru_year='год', tr_ru_country_source='по данным', trade_russia_loaded='trade_russia_loaded')
    result.update({field: col for col, field in summary_columns().items() if field in CARD})
    for side, label in [('imp', 'импорта'), ('exp', 'экспорта')]:
        result[f'{side}_ru_year'] = f'год {label}'
        result[f'{side}_ru_provider'] = f'источник {label}'
    return result


def source_values(mode, item):
    if mode == 'world':
        return {f'{side}_{key}': item[side][key] for side in ('import', 'export') for key in FLAT} | {
            'import_source': 'UN Comtrade', 'export_source': 'UN Comtrade', 'trade_world_loaded': 1}
    return ({key: item['structure'][key] for key in structure_keys()} |
            {col: item['metrics'][field] for col, field in summary_columns().items()} | {'trade_russia_loaded': 1})


def collect(mode, code, year, status):
    module = world if mode == 'world' else russia
    folder = Path(module.__file__).parent
    selected = module.resolve_countries([code])
    if mode == 'world':
        snapshots = world.download_selected(folder, selected, year, False, False, status)
        grouped = world.enrich_eu(folder, snapshots, False, status)
        table, = world.prepare_tables(folder, grouped, status)
        return {side: dict(zip(table['flat_columns'], table[side][0], strict=True)) for side in ('import', 'export')}
    snap, = russia.download_ru_selected(folder, selected, year, False, False, status)
    return {'structure': russia.structure_row(snap), 'metrics': russia.calculate_metrics(snap, aggregate_eu=False)}


def same(a, b):
    if isinstance(a, (float, int)) and isinstance(b, (float, int)):
        return math.isclose(a, b, rel_tol=1e-14, abs_tol=1e-14)
    return a == b or a in (None, '') and b in (None, '')


@contextmanager
def excel_book(path):
    import pythoncom
    import win32com.client as com
    import win32event
    # То же имя мьютекса, что у кнопки долга: запись в data.xlsx строго по очереди.
    digest = hashlib.sha256(str(path).upper().encode()).hexdigest().upper()
    lock = win32event.CreateMutex(None, False, 'Local\\AtlanticDebt-' + digest)
    if win32event.WaitForSingleObject(lock, 0) not in (0, 128):
        raise RuntimeError('Книга обновляется другой кнопкой. Повторите запуск после завершения.')
    app = book = None
    own = False
    interactive = calculation = None
    journal = []
    try:
        rot = pythoncom.GetRunningObjectTable()
        ctx = pythoncom.CreateBindCtx(0)
        for moniker in rot.EnumRunning():
            try:
                if os.path.normcase(moniker.GetDisplayName(ctx, None)) == os.path.normcase(str(path)):
                    book = com.Dispatch(rot.GetObject(moniker).QueryInterface(pythoncom.IID_IDispatch))
                    break
            except pythoncom.com_error:
                continue
        if book is None:
            if path.with_name('~$' + path.name).exists():
                raise RuntimeError('Excel занят. Сохраните и закройте книгу, затем повторите запуск.')
            app = com.DispatchEx('Excel.Application')
            own = True
            app.Visible = False
            app.DisplayAlerts = False
            app.EnableEvents = False
            app.AutomationSecurity = 3
            book = app.Workbooks.Open(str(path), 0, False)
        else:
            app = book.Application
        if book.ReadOnly or not book.Saved or not app.Ready or not app.Interactive:
            raise RuntimeError('Сохраните изменения в Excel и завершите редактирование перед обновлением.')
        interactive = app.Interactive
        app.Interactive = False
        was_saved = book.Saved
        if not was_saved:
            raise RuntimeError('В книге есть несохранённые изменения.')
        calculation = app.Calculation

        def write(area, attr, value):
            if not journal:
                app.Calculation = -4135
            if not own:
                journal.append((area, area.Formula, area.NumberFormat))
            elif not journal:
                journal.append(None)
            setattr(area, attr, value)

        try:
            yield book, write
            if journal:
                app.Calculation = calculation
                calculation = None
                book.Save()
        except BaseException:
            if not own and journal:
                for area, old, fmt in reversed(journal):
                    area.Formula = old
                    if fmt is not None:
                        area.NumberFormat = fmt
                app.Calculate()
                book.Saved = True
            raise
    finally:
        try:
            if calculation is not None and app.Calculation != calculation:
                app.Calculation = calculation
            if interactive is not None:
                app.Interactive = interactive
        finally:
            try:
                if own and app is not None:
                    try:
                        if book is not None:
                            book.Close(False)
                    finally:
                        app.Quit()
            finally:
                win32event.ReleaseMutex(lock)
                lock.Close()


class Grid:
    def __init__(self, sheet, header, write):
        self.sheet, self.header, self.write = sheet, header, write
        used = sheet.UsedRange
        area = sheet.Range('A1', used.Cells(used.Rows.Count, used.Columns.Count))
        self.values, self.formulas = area.Value2, area.Formula
        self.headers = list(self.values[header-1])
        self.changes = {}

    def get(self, row, col, formulas=False):
        grid = self.formulas if formulas else self.values
        return grid[row-1][col-1] if row <= len(grid) and col <= len(grid[0]) else None

    def column(self, key):
        label, nth = key if isinstance(key, tuple) else (key, 1)
        matches = [i for i, v in enumerate(self.headers, 1) if v == label]
        if len(matches) >= nth:
            return matches[nth-1]
        if isinstance(key, tuple):
            raise ValueError(f'В tr_ru отсутствует заголовок {label} (вхождение {nth}).')
        col = len(self.headers)+1
        self.headers.append(label)
        self.set(self.header, col, label)
        return col

    def set(self, row, col, value, formula=False):
        if not same(self.get(row, col, formula), value):
            self.changes.setdefault((row, formula), {})[col] = value

    def flush(self):
        from itertools import groupby
        for (row, formula), cells in self.changes.items():
            for _, run in groupby(enumerate(sorted(cells)), lambda pair: pair[1]-pair[0]):
                cols = [col for _, col in run]
                area = self.sheet.Range(f'{get_column_letter(cols[0])}{row}:{get_column_letter(cols[-1])}{row}')
                values = tuple(cells[col] for col in cols)
                if not formula:
                    values = tuple("'" + v if isinstance(v,str) and (v.isdigit() or v.startswith('=')) else v for v in values)
                self.write(area, 'Formula' if formula else 'Value2', values[0] if len(cols)==1 else (values,))


def country_rows(grid, columns):
    rows = {}
    for row in range(grid.header+1, len(grid.values)+1):
        code = sheet_country_code(grid.get(row, col) for col in columns)
        if code:
            if code in rows:
                raise ValueError(f'{grid.sheet.Name}: повтор страны {code}.')
            rows[code] = row
    return rows


def sync(path, records):
    if not any(records.values()):
        return False
    with excel_book(path) as (book, write):
        source = Grid(book.Worksheets('tr_ru'), 2, write)
        summary = Grid(book.Worksheets('Sheet1'), 1, write)
        if source.headers[1] != 'страна':
            raise ValueError('Не найден заголовок страны в tr_ru.')
        summary_iso = summary.column('debt_iso3')
        summary_rows = country_rows(summary, [2,3,4,5,6,summary_iso])
        iso = source.column('trade_iso3')
        source_rows = country_rows(source, [1,2,iso])
        next_row = len(source.values)+1
        lookup = summary.column('tr_ru_row')
        # В старой книге второй блок exp_ru_name_N содержит числовые значения.
        if records.get('russia'):
            for i in range(1,11):
                name, value = f'exp_ru_name_{i}', f'exp_ru_value_{i}'
                cols = [c for c,v in enumerate(summary.headers,1) if v == name]
                if len(cols)==2 and value not in summary.headers:
                    col = cols[1]
                    summary.headers[col-1] = value
                    summary.set(1,col,value)
        checks = {}
        for mode, items in records.items():
            if not items:
                continue
            fields = links(mode)
            mapping = {key:(summary.column(key),source.column(label)) for key,label in fields.items()}
            for key, (col, _) in mapping.items():
                if str(summary.get(1,col,True)).startswith('='):
                    summary.changes.setdefault((1,False),{})[col] = key
            for code, item in items.items():
                if code not in summary_rows:
                    raise ValueError(f'В Sheet1 не найдена страна {code}.')
                sr = summary_rows[code]
                if code not in source_rows:
                    source_rows[code] = next_row
                    next_row += 1
                row = source_rows[code]
                if not source.get(row,1):
                    source.set(row,1,country_name(code))
                if not source.get(row,2):
                    source.set(row,2,COUNTRY_DICTIONARY[code]['ru'])
                source.set(row,iso,code)
                summary.set(sr,summary_iso,code)
                vals = source_values(mode,item)
                for label, value in vals.items():
                    source.set(row,source.column(label),value)
                iso_col = get_column_letter(iso)
                summary.set(sr,lookup,f'=MATCH(${get_column_letter(summary_iso)}{sr},tr_ru!${iso_col}:${iso_col},0)',True)
                for key,(sc,dc) in mapping.items():
                    letter = get_column_letter(dc)
                    expr = f'INDEX(tr_ru!${letter}:${letter},${get_column_letter(lookup)}{sr})'
                    # Сохраняем единицу исходных колонок Sheet1: импорт в долях, экспорт в процентах.
                    scale = key.startswith('import_c') and key.endswith(('_p1','_p2','_p3','_p4','_p5','_other'))
                    formula = f'=IF(ISBLANK({expr}),"",{expr}{"/100" if scale else ""})'
                    summary.set(sr,sc,formula,True)
                    expected = vals[fields[key]]
                    checks.setdefault(sr,{})[sc] = expected/100 if scale and expected is not None else expected
        if not source.changes and not summary.changes:
            return False
        source.flush()
        summary.flush()
        summary.sheet.Calculate()
        for row, fields in checks.items():
            last = get_column_letter(max(fields))
            actual = summary.sheet.Range(f'A{row}:{last}{row}').Value2[0]
            for col, expected in fields.items():
                if not same(expected, actual[col-1]):
                    raise ValueError(f'Проверка Sheet1!{get_column_letter(col)}{row}: {expected!r} / {actual[col-1]!r}')
        return True


def saved_rows(path):
    wb = load_workbook(path, read_only=True, data_only=True)
    try:
        rows = wb['Sheet1'].values
        headers = next(rows)
        if not any(f'trade_{m}_loaded' in headers for m in MODES):
            return
        cols = {key:i for i,key in enumerate(headers) if key in {'debt_iso3', *links('world'), *links('russia')}}
        for row in rows:
            record = {key:(None if row[col] == '' else row[col]) for key,col in cols.items()}
            if any(record.get(f'trade_{m}_loaded') == 1 for m in MODES):
                code = record.pop('debt_iso3')
                if code not in COUNTRY_DICTIONARY:
                    raise ValueError(f'Некорректный ISO в Sheet1: {code}')
                yield code,record
    finally:
        wb.close()


def dashboard_rows(path):
    import import_gdp as legacy
    from selected_country_content import build_current_trade, build_current_ru_trade

    result = []
    for code, saved in saved_rows(path):
        data, charts, text = {}, {}, {}
        if saved.get('trade_world_loaded'):
            data.update({key:saved.get(key) for key in links('world') if key != 'date'})
            for side in ('import','export'):
                for i in range(1,11):
                    if not data.get(f'{side}_c{i}') and data.get(f'{side}_c{i}_total') == 0:
                        data[f'{side}_c{i}'] = ''
            c, t = build_current_trade(data, legacy)
            charts.update({key:c.get(key) for key in ('p1-import_chart','p1-export_chart')})
            text.update(t)
        if saved.get('trade_russia_loaded'):
            data.update({key:saved.get(key) for key in links('russia')})
            data['ru_export_rank_share'] = data['good_from_russia_share']
            for side in ('imp', 'exp'):
                record = dict(data, tr_ru_year=data.get(f'{side}_ru_year'))
                c,t = build_current_ru_trade(record,legacy)
                key = f'p2-{side}_ru_chart'
                charts[key] = c.get(key)
                caption = legacy.RU_TRADE[key]['caption']
                text[caption] = t.get(caption,[['']])
            providers = list(dict.fromkeys(str(data[k]) for k in ('imp_ru_provider','exp_ru_provider') if data.get(k)))
            text['p2-tr_ru_source'] = [['По данным ' + ', '.join(providers) if providers else '']]
        result.append({'code':code,'data':data,'charts':charts,'text':text})
    return result


def publish_excel(path, destination):
    # Экспорт из той же сохранённой книги, включая ранее обновлённое направление.
    original = load_workbook(path,read_only=True,data_only=True)
    book = Workbook(write_only=True)
    try:
        rows = original['tr_ru'].values
        next(rows)
        header = next(rows)
        by_name = {v:i for i,v in enumerate(header) if v}
        summary_cols = {}
        counts = Counter()
        for i,k in enumerate(header):
            counts[k] += 1
            summary_cols[k,counts[k]] = i
        world_sheets = {}
        for side in ('import','export'):
            ws = book.create_sheet(side)
            ws.append(world.flat_columns())
            world_sheets[side] = ws
        bilateral = book.create_sheet('tr_ru')
        bilateral.append(list(russia.STRUCTURE_HEADERS))
        metrics = book.create_sheet('Сводка')
        metrics.append(['Страна']+[label for label,_ in SUMMARY])
        for row in rows:
            def at(key):
                return row[by_name[key]] if key in by_name else None
            if at('trade_world_loaded') == 1:
                for side,ws in world_sheets.items():
                    ws.append([row[0],row[1],*[at(f'{side}_{f}') for f in FLAT]])
            if at('trade_russia_loaded') == 1:
                bilateral.append([row[0],row[1],*[at(k) for k in structure_keys()]])
                from openpyxl.cell import WriteOnlyCell
                metric_row = [row[1]]
                for col, field in summary_columns().items():
                    cell = WriteOnlyCell(metrics,value=row[summary_cols[col]])
                    if field.endswith('_share'):
                        cell.number_format = '0.00%'
                    metric_row.append(cell)
                metrics.append(metric_row)
        destination.parent.mkdir(exist_ok=True, parents=True)
        with NamedTemporaryFile(dir=destination.parent,suffix='.xlsx',delete=False) as f:
            temp = Path(f.name)
        try:
            book.save(temp)
            os.replace(temp,destination)
        finally:
            temp.unlink(missing_ok=True)
    finally:
        original.close()
        book.close()


def refresh(path, mode):
    modes = MODES if mode == 'both' else [mode]
    year = date.today().year-1
    output = SCRIPTS/'comtrade'/'outputs'/'Торговля_дашборд.xlsx'
    base = SCRIPTS/'comtrade'/'.comtrade-cache'/'dashboard'
    base.mkdir(exist_ok=True,parents=True)
    key = hashlib.sha256(f'{path}|{mode}|{year}|{list(COUNTRY_DICTIONARY)}|v1'.encode()).hexdigest()[:20]
    records = {m:{} for m in modes}
    skipped = []
    rejected = []
    with world._cache_lock(base):
        checkpoint = base/key
        checkpoint.mkdir(exist_ok=True)
        for index,code in enumerate(COUNTRY_DICTIONARY,1):
            for m in modes:
                label = 'Общая торговля' if m == 'world' else 'Торговля с Россией'
                prefix = f'{index}/{len(COUNTRY_DICTIONARY)} · {code} · {label}'
                def status(message, done=0):
                    print(f'PROGRESS {prefix} · {message}',flush=True)
                if code not in world.REPORTERS_BY_ISO or m=='russia' and code=='RUS':
                    skipped.append(f'{code} ({label})')
                    continue
                part = checkpoint/f'{code}-{m}.json'
                if part.exists():
                    item = json.loads(part.read_text(encoding='utf-8'))
                    status('получено ранее в этом запуске')
                else:
                    status('проверяю публикации')
                    try:
                        item = collect(m,code,year,status)
                    except ValueError as exc:
                        reason = str(exc)
                        if any(s in reason for s in ('ответ UN Comtrade', 'публикация изменилась', 'Запусти загрузку ещё раз')):
                            raise
                        if any(s in reason for s in ('нет года с данными и по импорту','нет отчёта с мировым импортом')):
                            skipped.append(f'{code} ({label})')
                        else:
                            rejected.append(f'{code} ({label}): {reason}')
                        status(reason)
                        continue
                    tmp = part.with_suffix('.tmp')
                    tmp.write_text(json.dumps(item,ensure_ascii=False,allow_nan=False),encoding='utf-8')
                    os.replace(tmp,part)
                if item is None:
                    skipped.append(f'{code} ({label})')
                else:
                    records[m][code] = item
        if not any(records.values()):
            raise RuntimeError('Нет проверенных данных для записи. ' + ' '.join(rejected))
        print('PROGRESS Сверяю tr_ru с UN Comtrade и пересчитываю Sheet1.',flush=True)
        changed = sync(path,records)
        publish_excel(path, output)
        for part in checkpoint.glob('*.json'):
            part.unlink()
        checkpoint.rmdir()
    counts = ', '.join(f'{name} – {len(records[k])}' for k,name in [('world','общая торговля'),('russia','с Россией')] if k in records)
    notice = '. Без данных или неприменимо: ' + ', '.join(skipped) if skipped else ''
    if rejected:
        notice += '. Сохранены прежние значения для рядов, не прошедших проверку: ' + ' | '.join(rejected)
    return ('Обновлено' if changed else 'Изменений нет') + f'. Проверено {len(COUNTRY_DICTIONARY)} стран и территорий. Строк: {counts}' + notice


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['read','refresh'])
    parser.add_argument('workbook',type=Path)
    parser.add_argument('--mode',choices=['both',*MODES],default='both')
    args = parser.parse_args()
    try:
        path = args.workbook.resolve(strict=True)
        if args.action == 'read':
            print(json.dumps(dashboard_rows(path),ensure_ascii=False,allow_nan=False))
        else:
            print(refresh(path,args.mode),flush=True)
    except Exception as exc:
        print(str(exc),file=sys.stderr)
        sys.exit(1)
