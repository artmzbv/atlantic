"""Совместная запись в Excel с проверкой листа и откатом при ошибке."""
from contextlib import contextmanager
import hashlib
import math
import os
import time


def same(a, b):
    if isinstance(a, (float, int)) and isinstance(b, (float, int)):
        return math.isclose(a, b, rel_tol=1e-14, abs_tol=1e-14)
    return a == b or a in (None, '') and b in (None, '')


class WorkbookBusy(RuntimeError):
    pass


@contextmanager
def excel_book(path, sheet_name):
    if sheet_name not in ("tr_ru", "fdi"):
        raise ValueError("Лист не разрешён для обновления.")
    import pythoncom
    import win32com.client as com
    import win32event
    # То же имя мьютекса, что у кнопки долга: запись в data.xlsx строго по очереди.
    digest = hashlib.sha256(str(path).upper().encode()).hexdigest().upper()
    lock = win32event.CreateMutex(None, False, 'Local\\AtlanticDebt-' + digest)
    if win32event.WaitForSingleObject(lock, 0) not in (0, 128):
        raise WorkbookBusy('Книгу обновляет другая кнопка.')
    app = book = None
    own = False
    input_locked = False
    calculation = None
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
        if book is None and path.with_name('~$' + path.name).exists():
            try:
                active = com.GetActiveObject('Excel.Application')
                book = next((b for b in active.Workbooks if os.path.normcase(b.FullName) == os.path.normcase(str(path))),None)
            except pythoncom.com_error:
                pass
        if book is None:
            if path.with_name('~$' + path.name).exists():
                raise WorkbookBusy('Excel занят. Сохраните книгу. Если она открыта в другом экземпляре Excel, закройте её.')
            app = com.DispatchEx('Excel.Application')
            own = True
            app.Visible = False
            app.DisplayAlerts = False
            app.EnableEvents = False
            app.AutomationSecurity = 3
            book = app.Workbooks.Open(str(path), 0, False)
        try:
            if not own:
                app = book.Application
            if book.ReadOnly:
                raise WorkbookBusy('Книга доступна только для чтения. Закройте её или освободите файл для записи.')
            if not own:
                if not book.Saved or not app.Ready or not app.Interactive:
                    raise WorkbookBusy('Завершите редактирование и сохраните data.xlsx (Ctrl+S).')
                app.Interactive = False
                input_locked = True
                if not book.Saved:
                    raise WorkbookBusy('В книге есть несохранённые изменения. Нажмите Ctrl+S.')
            calculation = app.Calculation
        except pythoncom.com_error as exc:
            raise WorkbookBusy('Excel занят. Завершите редактирование или закройте окно диалога. Если ожидание сохраняется, сохраните и закройте data.xlsx.') from exc

        def write(area, attr, value):
            if area.Worksheet.Name != sheet_name:
                raise ValueError(f'Загрузчик может писать только в {sheet_name}.')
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
                book.Saved = True
            raise
    finally:
        try:
            try:
                if calculation is not None and app.Calculation != calculation:
                    app.Calculation = calculation
            finally:
                if input_locked:
                    # Excel иногда отклоняет вызов сразу после сохранения книги.
                    for attempt in range(6):
                        try:
                            app.Interactive = True
                            break
                        except pythoncom.com_error as exc:
                            if attempt == 5:
                                raise RuntimeError('Excel не вернул управление окну после обновления. Переоткройте Excel и продолжите выгрузку из кэша.') from exc
                            time.sleep(0.25 * (attempt + 1))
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
