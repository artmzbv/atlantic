"""Sovereign ratings retain the workbook agencies, dates and explicit gaps."""
import copy
import datetime
import json
from pathlib import Path
import tempfile
import types
import unittest
from unittest import mock

import openpyxl

from education_source import COUNTRY_CODES, COUNTRY_NAMES
from ratings_source import audit_ratings, read_ratings
from selected_country_content import build_current_ratings, merge_ratings, run_import


class RatingsSourceTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.path = self.root / 'source.xlsx'
        book = openpyxl.Workbook()
        sheet = book.active
        sheet.title = 'sov_r'
        sheet.append(['В начало'])
        sheet.append(['Страна', 'S&P', 'Moody’s', 'Fitch', 'Число агентств', 'Статус',
                      'Источник S&P', 'Источник Moody’s', 'Источник Fitch', 'Дата проверки',
                      'Rating', 'Source', 'Fitch Outlook'])
        for code in COUNTRY_CODES:
            sheet.append([COUNTRY_NAMES[code][0], 'AA+', 'Aa1', 'AA-', 3, 'Рейтинг есть',
                          'Source S&P', 'Source Moody’s', 'Source Fitch', datetime.datetime(2026, 11, 5),
                          'AA-', 'Fitch', 'Stable' if code == 'KOR' else None])
        for column in (2, 3, 4, 11, 12):
            sheet.cell(3, column, 'NR')
        sheet.cell(3, 5, 0)
        sheet.cell(3, 6, 'Нет публичного рейтинга Big Three')
        # Пропуск выбранного рейтинга не подставляет рейтинг другого агентства.
        sheet.cell(4, 11, '#N/A')
        book.save(self.path)
        book.close()

    def tearDown(self):
        self.temp.cleanup()

    def test_all_twelve_aliases_readonly_dates_agencies_sources_and_optional_outlook(self):
        before = self.path.read_bytes()
        records = read_ratings(self.path)
        self.assertEqual(before, self.path.read_bytes())
        self.assertEqual([code for code in COUNTRY_CODES if records[code] is not None], list(COUNTRY_CODES))
        korea = records['KOR']
        self.assertEqual(korea['sov_r'], 'AA-')
        self.assertEqual(korea['sov_sour'], 'Fitch')
        self.assertEqual(korea['sov_r_checked_at'], '2026-11-05')
        self.assertEqual(korea['sov_r_moodys'], 'Aa1')
        self.assertEqual(korea['sov_r_fitch_source'], 'Source Fitch')
        self.assertEqual(korea['sov_r_fitch_outlook'], 'Stable')
        self.assertIsNone(records['JPN']['sov_r_fitch_outlook'])
        report = audit_ratings(self.path)
        self.assertEqual(report['missingCountries'], [])
        self.assertEqual(next(row for row in report['rows'] if row['code'] == 'KOR')['cells']['sov_r'], 'sov_r!K12')

    def test_nr_and_missing_are_not_country_samples_or_an_invented_agency(self):
        records = read_ratings(self.path)
        self.assertEqual(build_current_ratings(records['BRN']), {'p1-sov_r': [['NR']], 'p1-sov_sour': [['']]})
        self.assertEqual(records['BRN']['sov_r_display_source'], 'NR')
        self.assertIsNone(records['VNM']['sov_r'])
        self.assertEqual(build_current_ratings(records['VNM']), {'p1-sov_r': [['']], 'p1-sov_sour': [['']]})
        self.assertEqual(build_current_ratings({}), {'p1-sov_r': [['']], 'p1-sov_sour': [['']]})

    def test_duplicate_country_guard(self):
        book = openpyxl.load_workbook(self.path)
        book['sov_r'].append(['Korea, Republic of', None, None, None, None, None, None, None, None, None, 'BBB', 'Fitch'])
        book.save(self.path)
        book.close()
        with self.assertRaisesRegex(ValueError, 'Повторная.*KOR'):
            read_ratings(self.path)

    def test_merge_replaces_only_rating_fields_and_clears_stale_missing_values(self):
        current = {'data': {'sov_r': 'BBB', 'sov_sour': 'Old agency', 'sov_r_old_outlook': 'old', 'gdp_2025_imf': 2.3},
                   'text': {'p1-sov_r': [['BBB']], 'p1-sov_sour': [['Old agency']], 'p1-other': [['Keep']]},
                   'charts': {'gdp': [1]}, 'tables': {'table': [2]}, 'images': {'image': [3]}, 'boxes': {'box': [4]}}
        before = copy.deepcopy(current)
        fresh = {'data': {'sov_r_checked_at': '2026-11-05'}, 'text': build_current_ratings({})}
        result = merge_ratings(current, fresh)
        self.assertEqual(current, before)
        self.assertNotIn('sov_r', result['data'])
        self.assertNotIn('sov_r_old_outlook', result['data'])
        self.assertEqual(result['text']['p1-sov_r'], [['']])
        for collection in ('charts', 'tables', 'images', 'boxes'):
            self.assertEqual(result[collection], current[collection])
        self.assertEqual(result['data']['gdp_2025_imf'], 2.3)
        self.assertEqual(result['text']['p1-other'], [['Keep']])

    def test_ratings_only_skips_every_other_reader_notes_and_covers_all_before_writes(self):
        directory = self.root / 'countries'
        directory.mkdir()
        listing, notes = self.root / 'list.json', self.root / 'notes.json'
        listing.write_text(json.dumps([{'code': code, 'name': code} for code in COUNTRY_CODES]), encoding='utf-8')
        notes.write_text('keep notes', encoding='utf-8')
        current = {'data': {'sov_r': 'old', 'keep': 99}, 'text': {}, 'charts': {'keep': 1}, 'tables': {'keep': 2}}
        for code in COUNTRY_CODES:
            (directory / f'{code}.json').write_text(json.dumps(current), encoding='utf-8')
        config = types.SimpleNamespace(SOURCE=self.path, LIST=listing, COUNTRIES_DIR=directory, NOTES=notes,
                                       build_notes=mock.Mock(side_effect=AssertionError('notes')))
        def content(country, record, legacy):
            return {'data': record, 'text': build_current_ratings(record), 'charts': {}}
        readers = ('selected_country_content.table_from_workbook', 'energy_source.read_energy_mix',
                   'education_source.read_education', 'tourism_source.read_tourism', 'health_source.read_health',
                   'review_source.read_review', 'trade_source.read_trade', 'ru_trade_source.read_ru_trade',
                   'economy_source.read_economy', 'resources_source.read_resources')
        from contextlib import ExitStack
        with ExitStack() as stack:
            for reader in readers:
                stack.enter_context(mock.patch(reader, side_effect=AssertionError(reader)))
            stack.enter_context(mock.patch('selected_country_content.source_content', side_effect=content))
            run_import(config, ratings_only=True)
        result = json.loads((directory / 'KOR.json').read_text(encoding='utf-8'))
        self.assertEqual(result['data']['sov_r'], 'AA-')
        self.assertEqual(result['data']['keep'], 99)
        self.assertEqual(result['charts'], current['charts'])
        self.assertEqual(result['tables'], current['tables'])
        self.assertEqual(notes.read_text(encoding='utf-8'), 'keep notes')
        before = (directory / 'KOR.json').read_bytes()
        records = read_ratings(self.path)
        records['KOR'] = None
        with mock.patch('ratings_source.read_ratings', return_value=records), \
                mock.patch('selected_country_content.source_content') as builder:
            with self.assertRaisesRegex(ValueError, 'KOR'):
                run_import(config, ratings_only=True)
            builder.assert_not_called()
        self.assertEqual((directory / 'KOR.json').read_bytes(), before)


if __name__ == '__main__':
    unittest.main()
