"""Review text reads and scoped import must preserve unrelated country content."""
import json
from pathlib import Path
import tempfile
import types
import unittest
from unittest import mock

import openpyxl

from review_source import audit_review, read_review
from selected_country_content import merge_review, run_import


class ReviewSourceTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.path = self.root / 'source.xlsx'
        workbook = openpyxl.Workbook()
        sheet = workbook.active
        sheet.title = 'review'
        sheet.append(['country', 'title', 'description'])
        sheet.append(['Brunei Darussalam', '  Экономика ' + chr(0x2014) + ' обзор  ', '  Текст. МВФ  '])
        sheet.append(['Mexico', 0, '#N/A'])
        selected = workbook.create_sheet('Sheet1')
        selected.append(['name_WB', 'title', 'description'])
        selected.append(['Brunei Darussalam', 'Экономика – обзор', 'Текст. МВФ'])
        selected.append(['Mexico', 0, 0])
        workbook.save(self.path)
        workbook.close()

    def tearDown(self):
        self.temp.cleanup()

    def test_readonly_names_trim_and_dash_normalization(self):
        before = self.path.read_bytes()
        records = read_review(self.path)
        self.assertEqual(before, self.path.read_bytes())
        self.assertEqual(records['BRN'], {'title': 'Экономика – обзор', 'description': 'Текст. МВФ',
                                          'review_source_sheet': 'review'})
        self.assertIsNone(records['MEX']['title'])
        self.assertIsNone(records['MEX']['description'])
        self.assertIsNone(records['USA'])
        report = audit_review(self.path)
        self.assertEqual(report['coverageCountries'], 2)
        self.assertEqual(report['rows'][0]['cells']['description'], 'C2')
        self.assertEqual(report['cachedValueMismatches'], [])
        self.assertEqual(len(report['falseLookupZeros']), 2)
        self.assertEqual(len(report['normalizedDashes']), 1)

    def test_reads_new_country_review_from_brief(self):
        workbook = openpyxl.load_workbook(self.path)
        workbook['review'].title = 'brief'
        workbook['brief'].append(['Germany', 'Экспортная экономика', 'Текст для введения.'])
        workbook['Sheet1'].append(['Germany', 'Экспортная экономика', 'Текст для введения.'])
        workbook.save(self.path)
        workbook.close()
        record = read_review(self.path)['DEU']
        self.assertEqual(record['review_source_sheet'], 'brief')
        self.assertEqual(record['title'], 'Экспортная экономика')
        self.assertEqual(record['description'], 'Текст для введения.')
        self.assertEqual(audit_review(self.path)['cachedValueMismatches'], [])

    def test_merge_limits_changes_to_review_fields(self):
        current = {'data': {'title': 'Старый', 'h_spend_sh_gdp': 4},
                   'text': {'p1-title': [['Старый']], 'p2-h_spend_sh_gdp': [['4%']]},
                   'charts': {'p1-gdp_chart': {'series': [1]}}, 'hidden': ['shape']}
        fresh = {'data': {'title': 'Новый', 'description': 'Обзор', 'h_spend_sh_gdp': 0},
                 'text': {'p1-title': [['Новый']], 'p1-description': [['Обзор']], 'p2-h_spend_sh_gdp': [['0%']]}}
        result = merge_review(current, fresh)
        self.assertEqual(result['data'], {'title': 'Новый', 'description': 'Обзор', 'h_spend_sh_gdp': 4})
        self.assertEqual(result['text']['p2-h_spend_sh_gdp'], [['4%']])
        self.assertEqual(result['charts'], current['charts'])
        self.assertEqual(current['data']['title'], 'Старый')

    def test_review_only_skips_other_readers_and_preserves_notes(self):
        country_dir = self.root / 'countries'
        country_dir.mkdir()
        target = country_dir / 'BRN.json'
        target.write_text(json.dumps({'data': {'h_spend_sh_gdp': 4}, 'text': {'p2-h_spend_sh_gdp': [['4%']]},
                                      'charts': {'p1-gdp_chart': {'series': [1]}}}), encoding='utf-8')
        listing, notes = self.root / 'list.json', self.root / 'notes.json'
        listing.write_text(json.dumps([{'code': 'BRN', 'name': 'Бруней', 'nameImf': 'Brunei Darussalam'}]), encoding='utf-8')
        notes.write_text('preserved notes', encoding='utf-8')
        legacy = types.SimpleNamespace(SOURCE=self.path, LIST=listing, COUNTRIES_DIR=country_dir, NOTES=notes,
                                       build_notes=mock.Mock(side_effect=AssertionError('notes should be untouched')))
        def content(country, record, legacy):
            return {'data': record, 'text': {'p1-title': [[record['title']]], 'p1-description': [[record['description']]]}}
        with mock.patch('selected_country_content.table_from_workbook', return_value={'Brunei Darussalam': {'title': 'stale'}}), \
                mock.patch('selected_country_content.source_content', side_effect=content), \
                mock.patch('energy_source.read_energy_mix', side_effect=AssertionError('energy reader')), \
                mock.patch('education_source.read_education', side_effect=AssertionError('education reader')), \
                mock.patch('tourism_source.read_tourism', side_effect=AssertionError('tourism reader')), \
                mock.patch('health_source.read_health', side_effect=AssertionError('health reader')):
            run_import(legacy, review_only=True)
        result = json.loads(target.read_text(encoding='utf-8'))
        self.assertEqual(result['data']['title'], 'Экономика – обзор')
        self.assertEqual(result['data']['h_spend_sh_gdp'], 4)
        self.assertEqual(result['charts'], {'p1-gdp_chart': {'series': [1]}})
        self.assertEqual(notes.read_text(encoding='utf-8'), 'preserved notes')


if __name__ == '__main__':
    unittest.main()
