import copy
import datetime
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import openpyxl

import import_gdp as legacy
import news_source
import selected_country_content as content


def record():
    result = {field: None for field in news_source.FIELDS}
    result.update(news_internal_1='Правительство утвердило бюджет на следующий год.',
                  date_internal_1='2026-11-06T00:00:00', source_internal_1='https://example.org/news')
    return result


def workbook():
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.title = 'news'
    sheet.append(['Топ новостей'])
    sheet.append([None, *news_source.FIELDS])
    for code in news_source.COUNTRY_CODES:
        sheet.append([code, *[None for _ in news_source.FIELDS]])
    return book


class NewsTests(unittest.TestCase):
    def test_actual_snapshot_has_120_news_dates_and_urls(self):
        snapshot = Path(__file__).resolve().parents[2] / 'input.xlsx'
        if not snapshot.exists():
            self.skipTest('Private source snapshot is not shipped with the project')
        result = news_source._read(snapshot)
        self.assertEqual(len(result['records']), 12)
        self.assertEqual(result['errors'], [])
        self.assertEqual(result['invalidUrls'], [])
        for row in result['records'].values():
            self.assertEqual(sum(bool(row[field]) for field in news_source.FIELDS), 30)
            self.assertIsInstance(datetime.datetime.fromisoformat(row['date_internal_1']), datetime.datetime)
            self.assertTrue(row['source_internal_1'].startswith('https://'))

    def test_source_guard_rejects_missing_country_but_allows_blank_slots(self):
        book = workbook()
        with patch.object(news_source.openpyxl, 'load_workbook', return_value=book) as loader:
            records = news_source.read_news('fixture.xlsx')
        loader.assert_called_once_with('fixture.xlsx', read_only=True, data_only=True)
        self.assertTrue(all(records['BRN'][field] is None for field in news_source.FIELDS))
        book = workbook()
        book['news'].delete_rows(book['news'].max_row)
        missing = news_source.COUNTRY_CODES[-1]
        with patch.object(news_source.openpyxl, 'load_workbook', return_value=book), self.assertRaisesRegex(ValueError, f'нет строк стран: {missing}'):
            news_source.read_news('fixture.xlsx')

    def test_sheet1_selection_includes_new_countries_and_cached_date_serials(self):
        book = workbook()
        sheet = book.create_sheet('Sheet1')
        sheet.append(['ISO3', *news_source.FIELDS])
        serial = openpyxl.utils.datetime.to_excel(datetime.datetime(2026, 11, 6), book.epoch)
        for code in news_source.SHEET1_COUNTRIES:
            row = record() if code == 'DEU' else {}
            if row:
                row['date_internal_1'] = serial
            sheet.append([code, *(row.get(field) for field in news_source.FIELDS)])
        with patch.object(news_source.openpyxl, 'load_workbook', return_value=book):
            records = news_source.read_news('fixture.xlsx')
        self.assertEqual(records['DEU']['news_source_sheet'], 'Sheet1')
        self.assertEqual(records['DEU']['date_internal_1'], '2026-11-06T00:00:00')
        self.assertEqual(records['DEU']['source_internal_1'], record()['source_internal_1'])

    def test_exactly_first_verb_receives_the_source_url(self):
        text, tables = content.build_current_news(record(), legacy)
        parts = text['p1-news_internal_1'][0]
        links = [run for run in parts if isinstance(run, dict) and run.get('href')]
        self.assertEqual(len(links), 1)
        self.assertEqual(links[0]['t'], 'утвердило')
        self.assertEqual(links[0]['href'], record()['source_internal_1'])
        self.assertEqual(content.visible_text(parts), record()['news_internal_1'])
        self.assertFalse(any('source_internal' in key for key in text))
        self.assertEqual(tables['p2-domestic_agenda_table']['cellRuns'][1][1], parts)
        self.assertEqual(tables['p2-domestic_agenda_table']['cells'][1][1], record()['news_internal_1'])

    def test_links_future_verbs_and_passive_predicates(self):
        cases = (
            ('Фонд выделит средства на проект, который предусматривает новые мощности.', 'выделит'),
            ('Управление капитала объявило о новых инвестициях.', 'объявило'),
            ('Турция направит средства на развитие промышленности.', 'направит'),
            ('Компания построит завод, где планируется производить оборудование.', 'построит'),
            ('Турция намерена расширить сотрудничество с партнёрами.', 'расширить'),
            ('Кейптаун выбран для проведения форума.', 'выбран'),
            ('Компания вошла в проект. Оператор оценивал затраты.', 'вошла'),
            ('Компания имела заводы и продала их позже.', 'имела'),
            ('Инвестор приобрёл долю.', 'приобрёл'),
            ('Компания начала строительство и приостановила работы.', 'начала'),
            ('Компания начала выпуск продукции. Партия составила тысячу единиц.', 'начала'),
            ('Делегация ВТО начала визит в Ташкент.', 'начала'),
        )
        for text, verb in cases:
            with self.subTest(verb=verb):
                parts = legacy.linked_first_verb(text, 'https://example.org/news')
                self.assertEqual(parts[1]['t'], verb)
                self.assertEqual(parts[1]['href'], 'https://example.org/news')


    def test_dates_and_empty_news_never_copy_a_sample(self):
        self.assertEqual(content.format_news_date(datetime.datetime(2026, 11, 6)), '06.11.2026')
        self.assertEqual(content.format_news_date('2026-11-06T00:00:00'), '06.11.2026')
        self.assertEqual(content.format_news_date('06–07.2026'), '06–07.2026')
        text, tables = content.build_current_news(record(), legacy)
        self.assertEqual(text['p1-date_internal_1'], [['06.11.2026']])
        self.assertEqual(text['p1-news_internal_2'], [['']])
        self.assertEqual(text['p1-date_internal_2'], [['']])
        self.assertEqual(len(tables['p3-international_agenda_table']['cells']), 6)
        self.assertEqual(tables['p3-international_agenda_table']['cells'][1:], [['', '']] * 5)

    def test_scope_preserves_languages_ru_trade_all_charts_and_other_tables(self):
        current = {'code': 'BRN', 'name': 'Бруней', 'data': {'off_lang_1': 'Keep', 'eth_value_1': 67, 'pr_ru_8': 'Keep',
                   'gdp_2025_imf': 3, 'news_internal_1': 'Old'}, 'text': {'p1-pol_text': [['Keep']], 'p1-news_internal_1': [['Old']]},
                   'charts': {'p1-ethnic_groups_chart': {'keep': 1}, 'p2-imp_ru_chart': {'keep': 2}},
                   'tables': {'p2-public_finances_table': {'keep': 3}, 'p2-domestic_agenda_table': {'old': 1}},
                   'images': {'map': 'Keep'}, 'boxes': {'x': [1]}, 'hidden': ['Keep']}
        before = copy.deepcopy(current)
        fresh = content.news_content(current, record(), legacy)
        result = content.merge_news(current, fresh)
        self.assertEqual(current, before)
        for section in ('charts', 'images', 'boxes', 'hidden'):
            self.assertEqual(result[section], before[section])
        for key in ('off_lang_1', 'eth_value_1', 'pr_ru_8', 'gdp_2025_imf'):
            self.assertEqual(result['data'][key], before['data'][key])
        self.assertEqual(result['text']['p1-pol_text'], [['Keep']])
        self.assertEqual(result['tables']['p2-public_finances_table'], {'keep': 3})

    def test_scoped_import_skips_other_readers_and_stops_before_writes_when_missing(self):
        countries = [{'code': code, 'name': code} for code in news_source.COUNTRY_CODES]
        records = {code: record() for code in news_source.COUNTRY_CODES}
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            target = root / 'countries'
            target.mkdir()
            listing, notes = root / 'list.json', root / 'notes.json'
            listing.write_text(json.dumps(countries), encoding='utf-8')
            notes.write_text('Keep notes', encoding='utf-8')
            for country in countries:
                (target / f'{country["code"]}.json').write_text(json.dumps({'code': country['code'], 'name': country['name'],
                    'data': {'off_lang_1': 'Keep'}, 'text': {}, 'tables': {}, 'charts': {'keep': 1}}), encoding='utf-8')
            config = SimpleNamespace(SOURCE='fixture.xlsx', LIST=str(listing), COUNTRIES_DIR=str(target), NOTES=str(notes), linked_first_verb=legacy.linked_first_verb)
            with (patch.object(content, 'table_from_workbook', side_effect=AssertionError('Unrelated Sheet1 reader')),
                  patch.object(content, 'source_content', side_effect=AssertionError('Unrelated builders')),
                  patch.object(news_source, 'read_news', return_value=records)):
                content.run_import(config, news_only=True)
            self.assertEqual(notes.read_text(encoding='utf-8'), 'Keep notes')
            written = json.loads((target / 'BRN.json').read_text(encoding='utf-8'))
            self.assertEqual(written['data']['off_lang_1'], 'Keep')
            self.assertEqual(written['charts'], {'keep': 1})
            before = {path: path.read_bytes() for path in target.glob('*.json')}
            with (patch.object(content, 'table_from_workbook', side_effect=AssertionError('Unrelated Sheet1 reader')),
                  patch.object(news_source, 'read_news', return_value={code: value for code, value in records.items() if code != 'MEX'})):
                with self.assertRaisesRegex(ValueError, 'нет строк стран: MEX'):
                    content.run_import(config, news_only=True)
            self.assertEqual(before, {path: path.read_bytes() for path in target.glob('*.json')})


if __name__ == '__main__':
    unittest.main()
