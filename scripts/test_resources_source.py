"""Global resource shares must retain their source units, world ranks, and scope."""
import json
from pathlib import Path
import tempfile
import types
import unittest
from unittest import mock

import openpyxl

import import_gdp as legacy
from resources_source import audit_resources, read_resources
from selected_country_content import build_current_resources, merge_resources, run_import


class ResourcesSourceTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.path = self.root / 'source.xlsx'
        workbook = openpyxl.Workbook()
        sheet = workbook.active
        sheet.title = 'com'
        sheet.append(['Source:', 'https://www.bmf.gv.at/en/topics/mining/mineral-resources-policy/wmd.html',
                      'WMD 2026 production figures'])
        sheet.append([None, None, 'Country', 'Commodity', 'comm_ru', 'Rank 2024', 'unit', 'Production 2024', 'Share in %'])
        sheet.append(['Singapore', 'Singapore', 'Brunei', 'Natural Gas', 'Природный газ', 41, 'million m3', 10005, .2386761240142533])
        sheet.append([None, None, 'Brunei', 'Petroleum', 'Нефть', 42, 'metric t', 4938850, .1072921575133701])
        sheet.append([None, None, 'Korea, South', 'Cadmium', 'Кадмий', 3, 'metric t', 100, 18.577724012788388])
        sheet.append([None, None, 'Korea, North', 'Other', 'Нельзя подменять Южную Корею', 1, 'metric t', 1000, 99])
        sheet.append([None, None, 'United States', 'Beryllium', 'Бериллий', 1, 'metric t', 100, 95])
        sheet.append([None, None, 'United States', 'Diatomite', 'Диатомит', 1, 'metric t', 100, 80])
        for index in range(1, 13):
            sheet.append([None, None, 'China', f'Mineral {index}', f'Минерал {index}', index, 'metric t', index, index])
        workbook.save(self.path)
        workbook.close()

    def tearDown(self):
        self.temp.cleanup()

    def test_readonly_fraction_conversion_global_rank_and_explicit_source_year(self):
        before = self.path.read_bytes()
        records = read_resources(self.path)
        self.assertEqual(before, self.path.read_bytes())
        self.assertEqual(records['BRN']['top_com_1_share'], .2386761240142533 / 100)
        self.assertEqual(records['BRN']['top_com_1_rank'], 41)
        self.assertEqual(records['BRN']['top_com_2_rank'], 42)
        self.assertEqual(records['BRN']['resources_rank_scope'], 'world')
        self.assertEqual(records['BRN']['resources_year'], 2024)
        self.assertEqual(records['BRN']['resources_edition'], 2026)
        self.assertEqual(records['BRN']['resources_source'], 'World Mining Data')

    def test_country_aliases_empty_country_and_available_rows_are_not_foreign_samples(self):
        records = read_resources(self.path)
        self.assertEqual(records['KOR']['com_1'], 'Кадмий')
        self.assertAlmostEqual(records['KOR']['top_com_1_share'], 18.577724012788388 / 100, places=15)
        self.assertFalse(records['SGP']['resources_data_available'])
        self.assertIsNone(records['SGP']['com_1'])
        self.assertIsNone(records['SGP']['top_com_1_share'])
        self.assertIsNone(records['MEX'])
        self.assertEqual(records['CHN']['com_1'], 'Минерал 12')
        self.assertEqual(records['CHN']['com_10'], 'Минерал 3')
        self.assertEqual(records['CHN']['resources_commodity_count'], 12)
        self.assertEqual(records['CHN']['com_12'], 'Минерал 1')
        self.assertIsNone(records['CHN']['com_13'])

    def test_compiled_rows_support_twenty_resources_and_duplicate_prefix(self):
        names = [f'Ресурс {number}' for number in range(1, 21)]
        shares = list(range(20, 0, -1))
        ranks = list(range(1, 21))
        workbook = openpyxl.Workbook()
        sheet = workbook.active
        sheet.title = 'com'
        sheet.append([None, None] + [f'top_{index}_{kind}' for kind in ('res', 'share', 'rank')
                                    for index in range(1, 21)])
        sheet.append(['Brazil', None] + names[:3] + names + shares + ranks)
        sheet.append(['India', None] + names + shares + ranks)
        workbook.save(self.path)
        workbook.close()

        records = read_resources(self.path, required_codes=('BRA', 'IND'))
        for code in ('BRA', 'IND'):
            for index in range(1, 21):
                self.assertEqual(records[code][f'com_{index}'], names[index - 1])
                self.assertEqual(records[code][f'top_com_{index}_share'], shares[index - 1] / 100)
                self.assertEqual(records[code][f'top_com_{index}_rank'], ranks[index - 1])

    def test_sheet1_resolves_typoed_headings_by_the_contiguous_commodity_block(self):
        workbook = openpyxl.load_workbook(self.path)
        sheet = workbook.create_sheet('Sheet1')
        names = [key for i in range(1, 21) for key in (f'top_{i}_res', f'top_{i}_res_type')]
        shares = ['top__share' if i == 4 else f'top_{i}_share' for i in range(1, 21)]
        ranks = ['top_9_share' if i == 9 else f'top_{i}_rank' for i in range(1, 21)]
        sheet.append(['name_WB', 'com', *names, *shares, *ranks])
        row = [val for i in range(1, 21) for val in (f'Ресурс {i}', 'Малотоннажное' if i == 9 else 'Крупнотоннажное')]
        sheet.append(['Germany', None, *row, *range(20, 0, -1), *range(41, 61)])
        workbook.save(self.path)
        workbook.close()

        record = read_resources(self.path, required_codes=('DEU',))['DEU']
        self.assertEqual(record['resources_source_sheet'], 'Sheet1')
        self.assertEqual(record['top_com_4_share'], .17)
        self.assertEqual(record['top_com_9_share'], .12)
        self.assertEqual(record['top_com_9_rank'], 49)
        self.assertEqual(record['top_9_res_type'], 'Малотоннажное')

    def test_native_chart_uses_exact_fraction_percent_axis_and_world_labels(self):
        records = read_resources(self.path)
        chart, text = build_current_resources(records['BRN'], legacy)
        self.assertEqual(chart['series'][0]['values'], [.1072921575133701 / 100, .2386761240142533 / 100])
        self.assertTrue(chart['valAuto'])
        self.assertIn('%', chart['valNumFmt'])
        self.assertEqual(text['p1-top_com_1_rank'], [['41-е']])
        self.assertEqual(text['p1-top_com_2_rank'], [['42-е']])
        self.assertNotIn('/12', str(text))
        self.assertEqual(text['p1-top_com_text'], [['Место в мире']])
        self.assertIn('2024', str(text['p1-top_com_info']))
        self.assertIn('World Mining Data 2026', str(text['p1-top_com_source']))
        usa, _ = build_current_resources(records['USA'], legacy)
        self.assertEqual(usa['series'][0]['values'], [.8, .95])
        self.assertGreater(sum(usa['series'][0]['values']), 1)
        empty, message = build_current_resources(records['SGP'], legacy)
        self.assertIsNone(empty)
        self.assertIn('Нет исходных данных', str(message['p1-top_com_source']))

    def test_merge_preserves_reserves_maps_economy_and_both_trades(self):
        current = {'data': {'com_1': 'old', 'top_com_1_share': .1, 'res': 8, 'res_year': 2025,
                            'resources_map': 'keep map', 'import_c1': 'Товар', 'imp_ru_value_1': 123, 'econ_total_share': 88},
                   'text': {'p1-top_com_info': [['old']], 'p1-res': [['8 мес.']]},
                   'charts': {'p1-top_com_chart': {'series': [1]}, 'p1-gdp_structure_treemap': {'nodes': [2]}},
                   'images': {'resource_map': {'url': 'keep.png'}}}
        record = read_resources(self.path)['SGP']
        _, text = build_current_resources(record, legacy)
        result = merge_resources(current, {'data': record, 'text': text, 'charts': {}})
        self.assertNotIn('p1-top_com_chart', result['charts'])
        for field in ('res', 'res_year', 'resources_map', 'import_c1', 'imp_ru_value_1', 'econ_total_share'):
            self.assertEqual(result['data'][field], current['data'][field])
        self.assertEqual(result['images'], current['images'])

    def test_resources_only_skips_other_readers_notes_and_missing_guard_prevents_writes(self):
        directory = self.root / 'countries'
        directory.mkdir()
        listing, notes = self.root / 'list.json', self.root / 'notes.json'
        listing.write_text(json.dumps([{'code': 'BRN', 'name': 'Бруней'}, {'code': 'SGP', 'name': 'Сингапур'}]), encoding='utf-8')
        notes.write_text('keep notes', encoding='utf-8')
        for code in ('BRN', 'SGP'):
            (directory / f'{code}.json').write_text(json.dumps({'data': {'res': 8}, 'text': {}, 'charts': {}}), encoding='utf-8')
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
                mock.patch('trade_source.read_trade', side_effect=AssertionError('trade')), \
                mock.patch('ru_trade_source.read_ru_trade', side_effect=AssertionError('RU')), \
                mock.patch('economy_source.read_economy', side_effect=AssertionError('economy')):
            run_import(config, resources_only=True)
        self.assertEqual(json.loads((directory / 'BRN.json').read_text(encoding='utf-8'))['data']['res'], 8)
        before = (directory / 'BRN.json').read_bytes()
        with mock.patch('selected_country_content.table_from_workbook', return_value={}), \
                mock.patch('resources_source.read_resources', return_value={'BRN': None, 'SGP': None}), \
                mock.patch('selected_country_content.source_content') as builder:
            with self.assertRaisesRegex(ValueError, 'BRN.*SGP'):
                run_import(config, resources_only=True)
            builder.assert_not_called()
        self.assertEqual((directory / 'BRN.json').read_bytes(), before)
        self.assertEqual(notes.read_text(encoding='utf-8'), 'keep notes')


if __name__ == '__main__':
    unittest.main()
