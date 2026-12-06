"""Source units, precise caches, legacy headers, and RU-only isolation."""
import json
from pathlib import Path
import tempfile
import types
import unittest
from unittest import mock

import openpyxl

import import_gdp as legacy
from ru_trade_source import FLOW_FIELDS, PROJECT_FIELDS, audit_ru_trade, read_ru_trade
from selected_country_content import build_current_ru_trade, merge_ru_trade, run_import


class RuTradeSourceTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.path = self.root / 'source.xlsx'
        self.header = ['country', 'страна', 'по данным', 'год', 'имп_всего_млн', 'эксп_всего_млн',
                       *FLOW_FIELDS, *PROJECT_FIELDS]
        fields = {field: None for field in (*FLOW_FIELDS, *PROJECT_FIELDS)}
        fields.update({'imp_ru_name_1': 'Нефть сырая', 'imp_ru_value_1': 531.95363443,
                       'imp_ru_name_10': 'Прочее', 'imp_ru_value_10': 0,
                       'exp_ru_name_1': 'Механическое оборудование', 'exp_ru_value_1': .00286695,
                       'exp_ru_name_2': 'Изделия', 'exp_ru_value_2': .0000016,
                       'exp_ru_name_10': 'Прочее', 'exp_ru_value_10': .0025,
                       'pr_ru_1': 'Компания запустила проект.', 'pr_ru_1_link': 'https://example.com/project',
                       'pr_ru_2': 'Университет подписал меморандум.'})
        self.fields = fields
        workbook = openpyxl.Workbook()
        sheet = workbook.active
        sheet.title = 'tr_ru'
        sheet.append(self.header)
        sheet.append(['Brunei Darussalam', 'Бруней', None, None, 531.95363443, .00536855,
                      *[fields[field] for field in FLOW_FIELDS], *[fields[field] for field in PROJECT_FIELDS]])
        selected = workbook.create_sheet('Sheet1')
        selected.append(['name_WB', 'tr_ru_country_source', 'tr_ru_year', 'imp_ru_name_6',
                         'exp_ru_name_1', 'exp_ru_name_1'])
        selected.append(['Brunei Darussalam', 0, 0, 0, fields['exp_ru_name_1'], fields['exp_ru_value_1']])
        workbook.save(self.path)
        workbook.close()

    def tearDown(self):
        self.temp.cleanup()

    def test_raw_precision_unknown_year_zero_and_false_lookup_zeros(self):
        before = self.path.read_bytes()
        records = read_ru_trade(self.path)
        self.assertEqual(before, self.path.read_bytes())
        record = records['BRN']
        self.assertEqual(record['imp_ru_value_1'], 531.95363443)
        self.assertEqual(record['exp_ru_value_2'], .0000016)
        self.assertEqual(record['imp_ru_value_10'], 0)
        self.assertIsNone(record['tr_ru_year'])
        self.assertIsNone(record['tr_ru_country_source'])
        self.assertIsNone(records['VNM'])
        report = audit_ru_trade(self.path)
        self.assertEqual(len(report['falseLookupZeros']), 3)
        self.assertEqual(report['cachedValueMismatches'], [])
        self.assertEqual(report['rows'][0]['cells']['imp_ru_name_1'], 'tr_ru!G2')
        self.assertEqual(record['pr_ru_1_link'], 'https://example.com/project')

    def test_reads_new_country_and_checks_sheet1_cache_beyond_first_twelve(self):
        workbook = openpyxl.load_workbook(self.path)
        country_row = [cell.value for cell in workbook['tr_ru'][2]]
        country_row[:2] = ['Germany', 'Германия']
        workbook['tr_ru'].append(country_row)
        sheet = workbook['Sheet1']
        for _ in range(13):
            sheet.append(['unused'])
        sheet.append(['Germany', None, None, None, 'Другой товар', 1])
        workbook.save(self.path)
        workbook.close()

        record = read_ru_trade(self.path)['DEU']
        self.assertEqual(record['imp_ru_total_mln'], 531.95363443)
        report = audit_ru_trade(self.path)
        self.assertTrue(any(row['code'] == 'DEU' for row in report['cachedValueMismatches']))

    def test_can_read_country_from_russian_header(self):
        book = openpyxl.load_workbook(self.path)
        book['tr_ru'].delete_cols(1)
        book.save(self.path)
        book.close()
        record = read_ru_trade(self.path)['BRN']
        self.assertEqual(record['pr_ru_1'], self.fields['pr_ru_1'])
        self.assertEqual(record['pr_ru_1_link'], self.fields['pr_ru_1_link'])

    def test_duplicate_legacy_value_headers_and_errors(self):
        workbook = openpyxl.load_workbook(self.path)
        sheet = workbook['tr_ru']
        for number in range(1, 11):
            sheet.cell(1, 1 + self.header.index(f'exp_ru_value_{number}')).value = f'exp_ru_name_{number}'
        sheet.cell(2, 1 + self.header.index('exp_ru_value_2')).value = '#REF!'
        workbook.save(self.path)
        workbook.close()
        record = read_ru_trade(self.path)['BRN']
        self.assertEqual(record['exp_ru_name_1'], 'Механическое оборудование')
        self.assertEqual(record['exp_ru_value_1'], .00286695)
        self.assertIsNone(record['exp_ru_value_2'])
        self.assertEqual(len(audit_ru_trade(self.path)['invalidCells']), 1)

    def test_exact_scaled_caches_others_bottom_and_all_projects(self):
        record = read_ru_trade(self.path)['BRN']
        charts, text = build_current_ru_trade(record, legacy)
        exported = charts['p2-exp_ru_chart']
        self.assertEqual(exported['valueScale'], 1e6)
        self.assertEqual(exported['valueUnit'], 'долл. США')
        self.assertEqual(exported['categories'], ['Прочее', 'Изделия', 'Механическое оборудование'])
        self.assertEqual(exported['series'][0]['values'], [.0025 * 1e6, .0000016 * 1e6, .00286695 * 1e6])
        self.assertEqual(charts['p2-imp_ru_chart']['series'][0]['values'], [531.95363443])
        self.assertTrue(exported['valAuto'])
        self.assertNotIn('2025', str(text['p2-exp_ru_title']))
        self.assertEqual(text['p2-tr_ru_source'], [['']])
        self.assertEqual(len(text['p2-pr_ru_list']), 2)
        self.assertTrue(any(isinstance(part, dict) and part.get('href') == 'https://example.com/project'
                            for parts in text['p2-pr_ru_list'] for part in parts))
        record['exp_ru_value_1'] = .003123456789
        charts, _ = build_current_ru_trade(record, legacy)
        self.assertEqual(charts['p2-exp_ru_chart']['valueScale'], 1000)
        self.assertIn(.003123456789 * 1000, charts['p2-exp_ru_chart']['series'][0]['values'])

    def test_merge_preserves_product_trade_health_and_forecasts(self):
        current = {'data': {'import_c1': 'Электроника', 'h_spend_sh_gdp': 4, 'gdp_2026_wb': 3, 'imp_ru_value_1': 2},
                   'text': {'p1-import_info': [['Импорт']], 'p2-imp_ru_title': [['Старый']]},
                   'charts': {'p1-import_chart': {'series': [1]}, 'p2-imp_ru_chart': {'series': [2]}}}
        fresh = {'data': {'imp_ru_value_1': 5, 'import_c1': 'bad'},
                 'text': {'p2-imp_ru_title': [['Экспорт России']], 'p1-import_info': [['bad']]},
                 'charts': {'p2-imp_ru_chart': {'series': [5]}, 'p1-import_chart': {'series': [0]}}}
        result = merge_ru_trade(current, fresh)
        self.assertEqual(result['data']['import_c1'], 'Электроника')
        self.assertEqual(result['data']['h_spend_sh_gdp'], 4)
        self.assertEqual(result['data']['gdp_2026_wb'], 3)
        self.assertEqual(result['charts']['p1-import_chart'], {'series': [1]})
        self.assertEqual(result['text']['p1-import_info'], [['Импорт']])

    def test_ru_only_skips_other_readers_and_missing_guard_stops_writes(self):
        listing, notes = self.root / 'list.json', self.root / 'notes.json'
        listing.write_text(json.dumps([{'code': 'BRN', 'name': 'Бруней', 'nameImf': 'Brunei Darussalam'}]), encoding='utf-8')
        notes.write_text('keep notes', encoding='utf-8')
        directory = self.root / 'countries'
        directory.mkdir()
        target = directory / 'BRN.json'
        before = {'data': {'import_c1': 'keep'}, 'text': {}, 'charts': {'p1-import_chart': {'series': [1]}}}
        target.write_text(json.dumps(before), encoding='utf-8')
        config = types.SimpleNamespace(SOURCE=self.path, LIST=listing, COUNTRIES_DIR=directory, NOTES=notes,
                                       build_notes=mock.Mock(side_effect=AssertionError('notes')))
        def content(country, record, legacy):
            return {'data': record, 'text': {}, 'charts': {}}
        with mock.patch('selected_country_content.table_from_workbook', return_value={}), \
                mock.patch('selected_country_content.source_content', side_effect=content), \
                mock.patch('energy_source.read_energy_mix', side_effect=AssertionError('energy')), \
                mock.patch('education_source.read_education', side_effect=AssertionError('education')), \
                mock.patch('tourism_source.read_tourism', side_effect=AssertionError('tourism')), \
                mock.patch('health_source.read_health', side_effect=AssertionError('health')), \
                mock.patch('review_source.read_review', side_effect=AssertionError('review')), \
                mock.patch('trade_source.read_trade', side_effect=AssertionError('trade')):
            run_import(config, ru_trade_only=True)
        self.assertEqual(json.loads(target.read_text(encoding='utf-8'))['data']['import_c1'], 'keep')
        preserved = target.read_bytes()
        with mock.patch('selected_country_content.table_from_workbook', return_value={}), \
                mock.patch('ru_trade_source.read_ru_trade', return_value={'BRN': None}), \
                mock.patch('selected_country_content.source_content') as builder:
            with self.assertRaisesRegex(ValueError, 'BRN.*--ru-trade-source'):
                run_import(config, ru_trade_only=True)
            builder.assert_not_called()
        self.assertEqual(target.read_bytes(), preserved)
        self.assertEqual(notes.read_text(encoding='utf-8'), 'keep notes')


if __name__ == '__main__':
    unittest.main()
