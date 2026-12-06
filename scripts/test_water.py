"""Water uses keyed country data, explicit years, and original percent units."""
from copy import deepcopy
from contextlib import ExitStack
import json
from pathlib import Path
import tempfile
import types
import unittest
from unittest import mock

import openpyxl

from selected_country_content import run_import
from water_source import INDICATOR_NAME, read_water, read_water_for_full_import
from water_content import build_water_content, merge_water, outside_water, preserve_water


class WaterTest(unittest.TestCase):
    def fixture(self, path, value=99.9999987323028):
        workbook = openpyxl.Workbook()
        sheet = workbook.active
        sheet.title = 'water'
        sheet['H1'] = 'https://data.worldbank.org/indicator/SH.H2O.BASW.ZS'
        for cell, text in {'B2': 'Africa', 'C2': 'Sub-Saharan Africa', 'D2': 'World', 'E2': 'year',
                           'G2': INDICATOR_NAME, 'H2': 'Indicator Name', 'R2': '2024'}.items():
            sheet[cell] = text
        for cell, amount in {'A3': 'Brazil', 'B3': value, 'C3': 67.5357898711901,
                             'D3': 91.4529231464627, 'E3': 2024}.items():
            sheet[cell] = amount
        for number, (country, amount) in enumerate([
                ('Brazil', value), ('Sub-Saharan Africa', 67.53578987119008), ('World', 91.45292314646265)], 3):
            sheet[f'G{number}'] = country
            sheet[f'H{number}'] = INDICATOR_NAME
            sheet[f'R{number}'] = amount
        cached = workbook.create_sheet('Sheet1')
        cached.append(['name_WB', 'water_name_ru', 'water_comment', 'water_comment_brief'])
        cached.append(['Brazil', 'ДР Конго', 0, '#REF!'])
        workbook.save(path)
        workbook.close()

    def test_raw_precision_percent_units_correct_name_and_readonly_source(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'data.xlsx'
            self.fixture(path)
            before = path.read_bytes()
            rows, audit = read_water(path, required_codes=('BRA',))
            row = rows['BRA']
            self.assertEqual(path.read_bytes(), before)
            self.assertEqual(row['water_name_ru'], 'Бразилия')
            self.assertEqual(row['water_country'], 99.9999987323028)
            self.assertEqual(row['water_world'], 91.45292314646265)
            self.assertEqual(row['water_sub_africa'], 67.53578987119008)
            self.assertEqual(row['water_year'], 2024)
            self.assertEqual(row['water_unit'], 'percent-population')
            self.assertEqual(row['water_source_book'], 'data.xlsx')
            self.assertNotIn('water_comment', row)
            self.assertEqual(audit['coverageCountries'], 1)

    def test_zero_is_valid_but_missing_or_mismatched_lookup_is_not_zero(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'data.xlsx'
            self.fixture(path, value=0)
            self.assertEqual(read_water(path, required_codes=('BRA',))[0]['BRA']['water_country'], 0)
            workbook = openpyxl.load_workbook(path)
            workbook['water']['B3'] = 1
            workbook.save(path)
            workbook.close()
            with self.assertRaisesRegex(ValueError, 'не совпадает'):
                read_water(path, required_codes=('BRA',))
            self.fixture(path, value=None)
            with self.assertRaisesRegex(ValueError, 'Недоступен исходный процент'):
                read_water(path, required_codes=('BRA',))

    def test_reformatted_summary_uses_latest_raw_year_and_matching_benchmarks(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'data.xlsx'
            self.fixture(path)
            workbook = openpyxl.load_workbook(path)
            sheet = workbook['water']
            sheet.insert_cols(7)
            sheet['I1'] = None
            sheet['B2'] = 'country'
            sheet['C2'] = 'countinent'
            sheet['H3'] = 'Germany'
            sheet['R2'] = '2016'
            sheet['R3'] = 99
            sheet['R4'] = 60
            sheet['R5'] = 88
            sheet['S3'] = None
            sheet['B3'] = 99
            workbook.save(path)
            workbook.close()

            records, _ = read_water(path, required_codes=('DEU',))
            record = records['DEU']
            self.assertEqual(record['water_year'], 2016)
            self.assertEqual(record['water_country'], 99)
            self.assertEqual(record['water_world'], 88)
            self.assertEqual(record['water_source_cells']['water_country'], 'water!R3')

    def test_missing_required_country_blocks_import(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'data.xlsx'
            self.fixture(path)
            with self.assertRaisesRegex(ValueError, 'IND'):
                read_water(path, required_codes=('BRA', 'IND'))

    def test_chart_exact_scale_dynamic_indices_and_neutral_labels(self):
        record = {'water_country': 89.008759557411, 'water_sub_africa': 67.53578987119008,
                  'water_world': 91.45292314646265, 'water_year': 2024,
                  'water_source': 'Всемирный банк', 'water_source_url': 'https://data.worldbank.org/indicator/SH.H2O.BASW.ZS'}
        chart, text = build_water_content(record, 'Индонезия')
        self.assertEqual(chart['sourceValuesPercent'], [67.53578987119008, 89.008759557411, 91.45292314646265])
        self.assertEqual(chart['series'][0]['values'], [67.53578987119008 / 100, 89.008759557411 / 100, 91.45292314646265 / 100])
        self.assertEqual(chart['countryCategoryIndex'], 1)
        self.assertEqual(chart['benchmarkCategoryIndex'], 2)
        self.assertEqual(chart['regionalBenchmarkCategoryIndex'], 0)
        self.assertEqual(chart['series'][0]['points']['1'], '#4190CB')
        self.assertEqual(chart['sourceYear'], 2024)
        self.assertEqual(text['p2-water_title'], [['Доступ к воде']])
        self.assertEqual(text['p2-water_source'], [['Источник: ', {'t': 'Всемирный банк', 'href': record['water_source_url']} ]])
        self.assertIn('2024', text['p2-water_info'][0][0])

    def test_scoped_merge_preserves_all_other_fields_and_existing_comments(self):
        current = {'name': 'ЮАР', 'data': {'top_1_res_type': 'Малотоннажное', 'gdp_n': 10,
                   'water_comment': 'Комментарий за 2025 г.', 'water_comment_brief': 'Краткий комментарий'},
                   'text': {'p2-water_comment': [['Комментарий']], 'p1-debt_caption': [['Долг']]},
                   'charts': {'p1-top_com_chart': {'sourceIndices': [2, 1]}}, 'images': {'map': 'same.png'}}
        record = {'water_country': 90.1916801364739, 'water_sub_africa': 67.53578987119008,
                  'water_world': 91.45292314646265, 'water_year': 2024}
        before = deepcopy(current)
        result = merge_water(current, record)
        self.assertEqual(current, before)
        self.assertEqual(outside_water(result), outside_water(before))
        self.assertEqual(result['data']['water_comment'], before['data']['water_comment'])
        self.assertEqual(result['text']['p2-water_comment'], before['text']['p2-water_comment'])
        self.assertEqual(result['data']['top_1_res_type'], 'Малотоннажное')

    def test_normal_water_only_entry_skips_unrelated_readers(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            source = root / 'data.xlsx'
            self.fixture(source)
            listing = root / 'list.json'
            listing.write_text(json.dumps([{'code': 'BRA', 'name': 'Бразилия'}]), encoding='utf-8')
            countries = root / 'countries'
            countries.mkdir()
            current = {'name': 'Бразилия', 'data': {'gdp_n': 123}, 'text': {}, 'charts': {}}
            (countries / 'BRA.json').write_text(json.dumps(current), encoding='utf-8')
            config = types.SimpleNamespace(SOURCE=source, LIST=listing, COUNTRIES_DIR=countries)
            with mock.patch('selected_country_content.table_from_workbook', side_effect=AssertionError('unrelated reader')):
                run_import(config, water_only=True)
            result = json.loads((countries / 'BRA.json').read_text(encoding='utf-8'))
            self.assertEqual(result['data']['gdp_n'], 123)
            self.assertEqual(result['data']['water_country'], 99.9999987323028)
            self.assertEqual(len(result['charts']['p2-water_chart']['categories']), 3)

    def test_full_import_adapter_is_narrow_and_does_not_hide_new_source_errors(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'data.xlsx'
            self.fixture(path)
            self.assertIn('BRA', read_water_for_full_import(path, required_codes=('BRA',)))
            workbook = openpyxl.load_workbook(path)
            workbook['water']['B3'] = 50
            workbook.save(path)
            workbook.close()
            with self.assertRaisesRegex(ValueError, 'не совпадает'):
                read_water_for_full_import(path, required_codes=('BRA',))
            workbook = openpyxl.load_workbook(path)
            workbook['water']['A3'] = 'South Africa'
            workbook.save(path)
            workbook.close()
            self.assertIsNone(read_water_for_full_import(path))
            workbook = openpyxl.load_workbook(path)
            workbook['water']['A3'] = 'Brazil'
            workbook['water']['E3'] = 2023
            workbook.save(path)
            workbook.close()
            self.assertIsNone(read_water_for_full_import(path))

    def test_full_rebuild_removes_foreign_water_labels_and_preserves_previous_water(self):
        fresh = {'data': {'gdp_n': 10, 'water_name_ru': 'ДР Конго', 'water_comment': 0},
                 'text': {'p1-title': [['Бразилия']], 'p2-water_title': [['Чужой образец']]}, 'charts': {}}
        current = {'data': {'water_name_ru': 'Бразилия', 'water_country': 99, 'water_world year': 2024,
                           'water_comment': 'Сохранённый комментарий'},
                   'text': {'p2-water_title': [['Доступ к воде']], 'p2-water_comment': [['Комментарий']]},
                   'charts': {'p2-water_chart': {'exact': True}}}
        result = preserve_water(fresh, current)
        self.assertEqual(result['data']['gdp_n'], 10)
        self.assertEqual({k: v for k, v in result['data'].items() if k.startswith('water_')}, current['data'])
        self.assertEqual(result['charts']['p2-water_chart'], {'exact': True})
        self.assertEqual(result['text']['p2-water_comment'], [['Комментарий']])

    def test_normal_full_import_preserves_legacy_water_or_overlays_validated_source(self):
        readers = [('energy_source', 'read_energy_mix'), ('education_source', 'read_education'),
                   ('tourism_source', 'read_tourism'), ('health_source', 'read_health'),
                   ('review_source', 'read_review'), ('trade_source', 'read_trade'),
                   ('ru_trade_source', 'read_ru_trade'), ('economy_source', 'read_economy'),
                   ('resources_source', 'read_resources'), ('ratings_source', 'read_ratings'),
                   ('languages_ethnicity_source', 'read_languages_ethnicity'), ('news_source', 'read_news')]
        for use_direct in (False, True):
            with self.subTest(direct=use_direct), tempfile.TemporaryDirectory() as folder:
                root = Path(folder)
                source = root / 'data.xlsx'
                self.fixture(source)
                record = read_water(source, required_codes=('BRA',))[0]['BRA']
                listing = root / 'list.json'
                listing.write_text(json.dumps([{'code': 'BRA', 'name': 'Бразилия', 'nameImf': 'Brazil'}]), encoding='utf-8')
                countries = root / 'countries'
                countries.mkdir()
                old = {'code': 'BRA', 'name': 'Бразилия', 'data': {'water_country': 99,
                       'water_name_ru': 'Бразилия', 'water_comment': 'Сохранённый комментарий'},
                       'text': {'p2-water_title': [['Доступ к воде']]}, 'charts': {'p2-water_chart': {'exact': True}}}
                target = countries / 'BRA.json'
                target.write_text(json.dumps(old), encoding='utf-8')
                config = types.SimpleNamespace(SOURCE=source, LIST=listing, COUNTRIES_DIR=countries,
                                               NOTES=root / 'notes.json', build_notes=lambda row: {})
                fresh = {'code': 'BRA', 'name': 'Бразилия', 'data': {'gdp_n': 10, 'water_name_ru': 'ДР Конго', 'water_country': 0},
                         'text': {}, 'charts': {}}
                with ExitStack() as stack:
                    for module, function in readers:
                        stack.enter_context(mock.patch(f'{module}.{function}', return_value=None))
                    stack.enter_context(mock.patch('water_source.read_water_for_full_import', return_value={'BRA': record} if use_direct else None))
                    stack.enter_context(mock.patch('selected_country_content.table_from_workbook', return_value={'Brazil': {}}))
                    stack.enter_context(mock.patch('selected_country_content.source_content', return_value=deepcopy(fresh)))
                    run_import(config)
                result = json.loads(target.read_text(encoding='utf-8'))
                self.assertEqual(result['data']['gdp_n'], 10)
                self.assertEqual(result['data']['water_name_ru'], 'Бразилия')
                self.assertEqual(result['data']['water_comment'], 'Сохранённый комментарий')
                self.assertEqual(result['data']['water_country'], record['water_country'] if use_direct else 99)
                if use_direct:
                    self.assertEqual(result['charts']['p2-water_chart']['sourceYear'], 2024)
                else:
                    self.assertEqual(result['charts']['p2-water_chart'], {'exact': True})


if __name__ == '__main__':
    unittest.main()
