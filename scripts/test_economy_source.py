"""Source percentages must retain their explicit sector hierarchy and coverage."""
import json
from pathlib import Path
import tempfile
import types
import unittest
from unittest import mock

import openpyxl

from economy_source import SECTORS, SERVICE_FIELDS, audit_economy, read_economy
from selected_country_content import build_current_economy, merge_economy, run_import


class EconomySourceTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.path = self.root / 'source.xlsx'
        workbook = openpyxl.Workbook()
        sheet = workbook.active
        sheet.title = 'gdp_str'
        header = [None, *SECTORS, *SERVICE_FIELDS, 'Ссылка', 'Ссылка']
        sheet.append([None] * len(header))
        sheet.append(header)
        def row(country, sectors, services, source):
            values = {**{field: None for field in (*SECTORS, *SERVICE_FIELDS)}, **sectors}
            for index, (name, value) in enumerate(services, 1):
                values[f'name_service_{index}'] = name
                values[f'value_service_{index}'] = value
            return [country, *[values[field] for field in SECTORS], *[values[field] for field in SERVICE_FIELDS], source, None]
        sheet.append(row('Бруней', {SECTORS[0]: 1, 'Промышленность': 20, 'Добыча': 39, 'Сфера услуг': 40},
                         [('Финансы', 9), ('Госуслуги', 12), ('Прочие услуги', 19)], 'Исходное ведомство'))
        sheet.append(row('Вьетнам', {SECTORS[0]: 12, 'Добыча': 2, 'Обрабатывающая промышленность': 25,
                                   'Строительство': 6, 'Сфера услуг': 43}, [('Торговля', 10.2), ('Прочие услуги', 32.8)], None))
        sheet.append(row('Республика Корея', {}, [], None))
        sheet.append(row('Германия', dict(zip(SECTORS, (1, 20, 2, 15, 3, 5, 9, 64))),
                         [('Торговля', 25), ('Прочие услуги', 39)], 'Eurostat · 2025 · предварительно'))
        selected = workbook.create_sheet('Sheet1')
        selected.append(['name_WB', 'structure', 'econ_str_source', 'gdp_str_source', 'gdp_str_year'])
        selected.append(['Brunei Darussalam', 100, 'Официальное ведомство Брунея', 'Старый источник', 2022])
        selected.append(['Viet Nam', 88, 'Официальное ведомство Вьетнама', None, None])
        selected.append(['Korea, Rep.', 0, 0, 'Африканский банк развития', 2022])
        workbook.save(self.path)
        workbook.close()

    def tearDown(self):
        self.temp.cleanup()

    def test_raw_fields_source_and_missing_year_are_read_only(self):
        before = self.path.read_bytes()
        records = read_economy(self.path)
        self.assertEqual(before, self.path.read_bytes())
        self.assertEqual(records['BRN'][SECTORS[0]], 1)
        self.assertEqual(records['BRN']['Промышленность'], 20)
        self.assertEqual(records['BRN']['value_service_1'], 9)
        self.assertEqual(records['BRN']['name_service_1'], 'Финансы')
        self.assertEqual(records['BRN']['econ_str_source'], 'Официальное ведомство Брунея')
        self.assertEqual(records['BRN']['econ_source_name_raw'], 'Исходное ведомство')
        self.assertIsNone(records['BRN']['econ_str_year'])
        self.assertEqual(records['VNM']['structure'], 88)
        self.assertTrue(records['VNM']['econ_partial'])
        self.assertEqual(records['VNM']['value_service_1'], 10.2)
        self.assertIsNone(records['KOR']['structure'])
        self.assertIsNone(records['KOR']['econ_str_source'])
        self.assertIsNone(records['KOR']['econ_partial'])
        report = audit_economy(self.path)
        self.assertEqual(report['coverageCountries'], 4)
        self.assertEqual(report['emptyCountries'], ['KOR'])
        self.assertEqual(len(report['falseLookupZeros']), 2)

    def test_service_leaves_replace_aggregate_and_industry_is_independent(self):
        chart, _ = build_current_economy(read_economy(self.path)['BRN'])
        nodes = {tuple(node['path']): node['value'] for node in chart['nodes']}
        self.assertEqual(nodes[('Промышленность',)], .2)
        self.assertEqual(nodes[('Добыча',)], .39)
        self.assertNotIn(('Промышленность', 'Добыча'), nodes)
        self.assertNotIn(('Сфера услуг',), nodes)
        self.assertEqual(sum(value for path, value in nodes.items() if path[0] == 'Сфера услуг'), .4)
        self.assertAlmostEqual(sum(nodes.values()), 1)
        self.assertEqual(chart['econSharePrecision'], 1)
        self.assertEqual(chart['totalShare'], 100)

    def test_industry_aggregate_is_counted_once_for_a_matching_breakdown(self):
        record = read_economy(self.path)['DEU']
        chart, _ = build_current_economy(record)
        nodes = {tuple(node['path']): node['value'] for node in chart['nodes']}
        self.assertEqual(record['structure'], 99)
        self.assertEqual(record['econ_str_year'], 2025)
        self.assertTrue(record['econ_partial'])
        self.assertNotIn(('Промышленность',), nodes)
        self.assertEqual(nodes[('Промышленность', 'Добыча')], .02)
        self.assertAlmostEqual(sum(nodes.values()), .99)

    def test_partial_structure_keeps_shares_without_invented_residual(self):
        record = read_economy(self.path)['VNM']
        chart, text = build_current_economy(record)
        self.assertAlmostEqual(sum(node['value'] for node in chart['nodes']), .88)
        self.assertEqual(next(node['value'] for node in chart['nodes'] if node['path'] == ['Сфера услуг', 'Торговля']), .102)
        self.assertTrue(chart['partial'])
        self.assertFalse(any(node['path'] == ['Прочие'] for node in chart['nodes']))
        self.assertIn('Указанные доли – 88% ВВП.', str(text['p1-gdp_str_source']))
        self.assertNotIn('2022', str(text))
        self.assertEqual(text['p1-gdp_str_year'], [['Структура экономики, % ВВП']])

    def test_empty_korea_removes_old_chart_and_legacy_metadata_without_affecting_trade(self):
        record = read_economy(self.path)['KOR']
        chart, text = build_current_economy(record)
        self.assertIsNone(chart)
        current = {'data': {'gdp_str_source': 'Африканский банк', 'gdp_str_year': 2022, 'Добыча': 10,
                            'import_c1': 'Электроника', 'imp_ru_value_1': 123},
                   'text': {'p1-gdp_str_source': [['старый']], 'p1-import_info': [['Импорт']]},
                   'charts': {'p1-gdp_structure_treemap': {'nodes': [1]}, 'p2-imp_ru_chart': {'series': [1]}}}
        result = merge_economy(current, {'data': record, 'text': text, 'charts': {}})
        self.assertNotIn('p1-gdp_structure_treemap', result['charts'])
        self.assertNotIn('gdp_str_source', result['data'])
        self.assertEqual(result['data']['import_c1'], 'Электроника')
        self.assertEqual(result['data']['imp_ru_value_1'], 123)
        self.assertEqual(result['charts']['p2-imp_ru_chart'], {'series': [1]})

    def test_econ_only_skips_other_readers_and_allows_present_blank_country(self):
        listing, notes = self.root / 'list.json', self.root / 'notes.json'
        listing.write_text(json.dumps([{'code': 'BRN', 'name': 'Бруней'}, {'code': 'KOR', 'name': 'Корея'}]), encoding='utf-8')
        notes.write_text('keep notes', encoding='utf-8')
        directory = self.root / 'countries'
        directory.mkdir()
        for code in ('BRN', 'KOR'):
            (directory / f'{code}.json').write_text(json.dumps({'data': {'import_c1': 'keep'}, 'text': {},
                                                               'charts': {'p2-imp_ru_chart': {'series': [1]}}}), encoding='utf-8')
        config = types.SimpleNamespace(SOURCE=self.path, LIST=listing, COUNTRIES_DIR=directory, NOTES=notes,
                                       build_notes=mock.Mock(side_effect=AssertionError('notes')))
        def content(country, record, legacy):
            chart, text = build_current_economy(record)
            return {'data': record, 'text': text, 'charts': {'p1-gdp_structure_treemap': chart} if chart else {}}
        with mock.patch('selected_country_content.table_from_workbook', return_value={}), \
                mock.patch('selected_country_content.source_content', side_effect=content), \
                mock.patch('energy_source.read_energy_mix', side_effect=AssertionError('energy')), \
                mock.patch('education_source.read_education', side_effect=AssertionError('education')), \
                mock.patch('tourism_source.read_tourism', side_effect=AssertionError('tourism')), \
                mock.patch('health_source.read_health', side_effect=AssertionError('health')), \
                mock.patch('review_source.read_review', side_effect=AssertionError('review')), \
                mock.patch('trade_source.read_trade', side_effect=AssertionError('trade')), \
                mock.patch('ru_trade_source.read_ru_trade', side_effect=AssertionError('RU')):
            run_import(config, econ_only=True)
        korea = json.loads((directory / 'KOR.json').read_text(encoding='utf-8'))
        self.assertNotIn('p1-gdp_structure_treemap', korea['charts'])
        self.assertEqual(korea['data']['import_c1'], 'keep')
        self.assertEqual(notes.read_text(encoding='utf-8'), 'keep notes')


if __name__ == '__main__':
    unittest.main()
