"""По кнопке дашборда: UN Comtrade → tr_ru. Ручные ноутбуки используют те же загрузчики."""
import argparse
from collections import Counter
from datetime import date, timezone
from email.utils import parsedate_to_datetime
import hashlib
import json
import math
import os
import re
import time
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile
from urllib.error import HTTPError
from urllib.request import urlopen

from openpyxl import Workbook, load_workbook
from openpyxl.utils import get_column_letter
from workbook_update import WorkbookBusy, excel_book, same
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
    """Поле карточки → заголовок tr_ru (с номером вхождения для сводки)."""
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
    with excel_book(path, "tr_ru") as (book, write):
        source = Grid(book.Worksheets('tr_ru'), 2, write)
        if source.headers[1] != 'страна':
            raise ValueError('Не найден заголовок страны в tr_ru.')
        iso = source.column('trade_iso3')
        source_rows = country_rows(source, [1,2,iso])
        next_row = len(source.values)+1
        for mode, items in records.items():
            if not items:
                continue
            for code, item in items.items():
                if code not in source_rows:
                    source_rows[code] = next_row
                    next_row += 1
                row = source_rows[code]
                if not source.get(row,1):
                    source.set(row,1,country_name(code))
                if not source.get(row,2):
                    source.set(row,2,COUNTRY_DICTIONARY[code]['ru'])
                source.set(row,iso,code)
                vals = source_values(mode,item)
                for label, value in vals.items():
                    source.set(row,source.column(label),value)
        if not source.changes:
            return False
        source.flush()
        for (row, _), cells in source.changes.items():
            last = get_column_letter(max(cells))
            actual = source.sheet.Range(f'A{row}:{last}{row}').Value2
            for col, expected in cells.items():
                value = actual[0][col-1] if isinstance(actual, tuple) else actual
                if not same(value, expected):
                    raise ValueError(f'Проверка tr_ru!{get_column_letter(col)}{row}: {expected!r} / {value!r}')
        return True


def saved_rows(path):
    wb = load_workbook(path, read_only=True, data_only=True)
    try:
        rows = iter(wb['tr_ru'].values)
        next(rows)
        counts = Counter()
        columns = {}
        for i, label in enumerate(next(rows)):
            counts[label] += 1
            columns.setdefault(label, i)
            columns[label, counts[label]] = i
        for row in rows:
            def at(label):
                return row[columns[label]] if label in columns else None
            modes = [mode for mode in MODES if at(f'trade_{mode}_loaded') == 1]
            if not modes:
                continue
            code = sheet_country_code((at('trade_iso3'), row[0], row[1]))
            if code not in COUNTRY_DICTIONARY:
                raise ValueError(f'Неизвестная страна в tr_ru: {row[:2]}')
            record = {}
            for mode in modes:
                for key, label in links(mode).items():
                    value = at(label)
                    if value is not None and key.startswith('import_c') and key.endswith(('_p1','_p2','_p3','_p4','_p5','_other')):
                        value /= 100
                    record[key] = value
            yield code, record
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


class DownloadStopped(Exception):
    pass


def retry_delay(headers, detail, now):
    """Retry-After бывает числом секунд или датой. Azure также указывает интервал в тексте."""
    header = str(headers.get('Retry-After', '')).strip()
    if header.isdecimal():
        return int(header)
    if header:
        try:
            dt = parsedate_to_datetime(header)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return max(0, math.ceil(dt.timestamp() - now))
        except (ValueError, TypeError, OverflowError):
            pass
    clock = re.search(r'(?:replenished in|try again in|retry (?:in|after))\s+(?:(\d+)\.)?(\d+):(\d{2}):(\d{2})',detail,re.I)
    if clock:
        days,hours,minutes,seconds = (int(v or 0) for v in clock.groups())
        return days*86400 + hours*3600 + minutes*60 + seconds
    interval = re.search(r'(?:replenished in|try again in|retry (?:in|after))\s+(\d+)\s*(second|minute|hour|day)',detail,re.I)
    if interval:
        return int(interval[1])*{'second':1,'minute':60,'hour':3600,'day':86400}[interval[2].lower()]
    return None


class DownloadControl:
    def __init__(self, path, resume_at=0):
        self.path = path
        self.stop = path.with_suffix('.stop') if path else None
        self.resume_at = resume_at
        self.country = ''
        self.book_notice = ''
        self.flush_pending = None

    def report(self, state, message):
        if self.book_notice and state in ('running','waiting'):
            message = f'{message} · {self.book_notice}'
        if self.path:
            tmp = self.path.with_suffix('.tmp')
            tmp.write_text(json.dumps({'state':state,'message':message,'resumeAt':self.resume_at},ensure_ascii=False),encoding='utf-8')
            os.replace(tmp,self.path)

    def check(self):
        if self.stop and self.stop.exists():
            raise DownloadStopped()

    def wait(self, message):
        self.report('waiting',message)
        while True:
            self.check()
            if self.flush_pending and self.flush_pending():
                self.report('waiting',message)
            remaining = self.resume_at/1000 - time.time()
            if remaining <= 0:
                break
            time.sleep(min(remaining,0.5))
        self.resume_at = 0
        self.report('running',f'{self.country} · Продолжаю запрос к Comtrade.'.strip(' ·'))

    def open(self, request, **kwargs):
        if self.resume_at > time.time()*1000:
            self.wait(f'{self.country} · Ожидаю разрешённого времени следующего запроса')
        self.resume_at = 0
        attempt = 0
        while True:
            self.check()
            try:
                return urlopen(request,**kwargs)
            except HTTPError as exc:
                if exc.code not in (403,408,429,500,502,503,504):
                    raise
                detail = str(exc.reason) + ' ' + exc.read(16384).decode('utf-8','replace')
                if exc.code == 403 and not re.search(r'quota|rate.?limit|too many requests|replenished',detail,re.I):
                    raise
                delay = retry_delay(exc.headers,detail,time.time())
                exc.close()
                if delay is None:
                    initial = 900 if exc.code == 403 else 60
                    delay = min(3600,initial * 2**min(attempt,6))
                    note = 'Comtrade не указал срок. Следующая проверка'
                else:
                    note = 'Повтор по времени Comtrade'
                self.resume_at = math.ceil((time.time()+max(delay,1))*1000)
                self.wait(f'{self.country} · HTTP {exc.code}. {note}')
                attempt += 1


def refresh(path, mode, control=None, year=None, country=None):
    control = control or DownloadControl(None)
    modes = MODES if mode == 'both' else [mode]
    year = year or date.today().year-1
    output = SCRIPTS/'comtrade'/'outputs'/'Торговля_дашборд.xlsx'
    base = SCRIPTS/'comtrade'/'.comtrade-cache'/'dashboard'
    base.mkdir(exist_ok=True,parents=True)
    if country is not None and country not in COUNTRY_DICTIONARY:
        raise ValueError(f'В словаре нет страны с ISO-3 {country}.')
    countries = [country] if country else list(COUNTRY_DICTIONARY)
    key = hashlib.sha256(f'{path}|{mode}|{year}|{countries}|v1'.encode()).hexdigest()[:20]
    ready = {m:set() for m in modes}
    pending = {m:{} for m in modes}
    changed = False
    retry_at = 0
    skipped = []
    rejected = []
    with world._cache_lock(base):
        checkpoint = base/key
        checkpoint.mkdir(exist_ok=True)
        def flush():
            nonlocal changed, retry_at
            if not any(pending.values()) or time.monotonic() < retry_at:
                return False
            try:
                written = sync(path,pending)
            except WorkbookBusy as exc:
                retry_at = time.monotonic()+15
                control.book_notice = f'{exc} Полученные данные в кэше. Запись повторится автоматически.'
                return True
            changed = changed or written
            for kind, items in pending.items():
                for iso in items:
                    (checkpoint/f'{iso}-{kind}.applied').touch()
                items.clear()
            control.book_notice = ''
            return True

        # При продолжении сначала записываем уже полученные блоки, в том числе во время квоты API.
        for m in modes:
            for code in countries:
                part = checkpoint/f'{code}-{m}.json'
                if part.exists():
                    if not part.with_suffix('.applied').exists():
                        item = json.loads(part.read_text(encoding='utf-8'))
                        if item is None:
                            continue
                        pending[m][code] = item
                    ready[m].add(code)
        control.flush_pending = flush
        control.check()
        if any(pending.values()):
            control.report('running','Сверяю сохранённые результаты по странам с листом tr_ru.')
            flush()
        for index,code in enumerate(countries,1):
            for m in modes:
                control.check()
                label = 'Общая торговля' if m == 'world' else 'Торговля с Россией'
                prefix = f'{index}/{len(countries)} · {code} · {label}'
                control.country = prefix
                def status(message, done=0):
                    control.check()
                    control.report('running',f'{prefix} · {message}')
                    print(f'PROGRESS {prefix} · {message}',flush=True)
                if code not in world.REPORTERS_BY_ISO or m=='russia' and code=='RUS':
                    skipped.append(f'{code} ({label})')
                    continue
                part = checkpoint/f'{code}-{m}.json'
                if code in ready[m]:
                    status('получено ранее в этом запуске')
                    continue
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
                    ready[m].add(code)
                    pending[m][code] = item
                    status('сверяю строку страны с tr_ru')
                    flush()
        if not any(ready.values()):
            if skipped and not rejected:
                if not any(checkpoint.iterdir()):
                    checkpoint.rmdir()
                return 'Данные не опубликованы или неприменимы: ' + ', '.join(skipped)
            raise RuntimeError('Нет проверенных данных для записи. ' + ' '.join(rejected))
        while any(pending.values()):
            control.check()
            flush()
            if any(pending.values()):
                control.report('running','Ожидаю записи полученных стран в tr_ru.')
                time.sleep(1)
        control.report('finishing','Готовлю Excel для скачивания.')
        control.check()
        publish_excel(path, output)
        for part in checkpoint.glob('*.json'):
            part.unlink()
            part.with_suffix('.applied').unlink(missing_ok=True)
        checkpoint.rmdir()
    counts = ', '.join(f'{name} – {len(ready[k])}' for k,name in [('world','общая торговля'),('russia','с Россией')] if k in ready)
    notice = '. Без данных или неприменимо: ' + ', '.join(skipped) if skipped else ''
    if rejected:
        notice += '. Сохранены прежние значения для рядов, не прошедших проверку: ' + ' | '.join(rejected)
    target = COUNTRY_DICTIONARY[country]['ru'] if country else f'Стран и территорий: {len(countries)}'
    return ('Обновлено' if changed else 'Изменений нет') + f'. {target}. Строк: {counts}' + notice


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['read','refresh'])
    parser.add_argument('workbook',type=Path)
    parser.add_argument('--mode',choices=['both',*MODES],default='both')
    parser.add_argument('--control',type=Path)
    parser.add_argument('--resume-at',type=int,default=0,help='Момент следующего запроса, Unix-время в миллисекундах.')
    parser.add_argument('--year',type=int)
    parser.add_argument('--country',type=str.upper,choices=COUNTRY_DICTIONARY,help='Обновить только страну с указанным ISO-3.')
    args = parser.parse_args()
    control = DownloadControl(args.control,args.resume_at)
    try:
        path = args.workbook.resolve(strict=True)
        if args.action == 'read':
            print(json.dumps(dashboard_rows(path),ensure_ascii=False,allow_nan=False))
        else:
            # У обоих существующих загрузчиков один транспорт в процессе дашборда.
            world.urlopen = russia.urlopen = control.open
            result = refresh(path,args.mode,control,args.year,args.country)
            control.report('success',result)
            print(result,flush=True)
    except DownloadStopped:
        control.report('paused',f'{control.country} · Загрузка остановлена. Выполненные страны сохранены.'.strip(' ·'))
    except Exception as exc:
        control.report('error',str(exc))
        print(str(exc),file=sys.stderr)
        sys.exit(1)
