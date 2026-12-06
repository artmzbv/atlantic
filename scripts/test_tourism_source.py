"""Tests for read-only tourism source interpretation."""
from pathlib import Path
import tempfile
import unittest

import openpyxl

from import_countries import COUNTRY_CODES
from tourism_source import audit_tourism, read_tourism


class TourismSourceTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / 'source.xlsx'
        workbook = openpyxl.Workbook()
        sheet = workbook.active
        sheet.title = 'tour'
        sheet.append(['№', 'name_WB', 'WTTC_factsheet', 'report_link',
                      *[f'inbound_arrivals_country_{item}' for item in (*range(1, 6), 'rest')],
                      *[f'inbound_arrivals_country_{item}_percent' for item in (*range(1, 6), 'rest')],
                      'total_visitors_mln', 'T&T Direct GDP Contribution, US$, nominal, % whole economy GDP 2025',
                      'T&T Employment Direct Contribution, % of whole economy employment 2025'])
        sheet.append([1, 'Malaysia', 'WTTC factsheet', None, 'Сингапур', 'Китай', 'Индонезия', 'Таиланд', 'Инидя', 'Прочие',
                      .35, .15, .14, .06, .05, .25, None, None, None])
        sheet['C2'].hyperlink = 'https://researchhub.wttc.org/product/factsheet-malaysia'
        sheet['AB2'] = 'Djibouti'
        sheet['AC2'] = .99
        sheet.append([2, 'Mexico', 'https://example.com/source', None, 'США', 'Канада', 'Великобритания', 'Колумбия', 'Арегентина', 'Прочие',
                      .85, .06, .01, .01, .01, .07, 0, 0, None])
        selected = workbook.create_sheet('Sheet1')
        selected.append(['name_WB', 'total_visitors_mln', 'tour_dir_gdp', 'tour_dir_empl'])
        selected.append(['Malaysia', 0, 0, 0])
        selected.append(['Mexico', 0, 0, 0])
        workbook.save(self.path)
        workbook.close()

    def tearDown(self):
        self.temp.cleanup()

    def test_readonly_blanks_and_valid_zero(self):
        before = self.path.read_bytes()
        records = read_tourism(self.path)
        self.assertEqual(before, self.path.read_bytes())
        self.assertIsNone(records['MYS']['total_visitors_mln'])
        self.assertIsNone(records['MYS']['tour_dir_gdp'])
        self.assertEqual(records['MEX']['total_visitors_mln'], 0)
        self.assertEqual(records['MEX']['tour_dir_gdp'], 0)
        self.assertEqual(set(records), set(COUNTRY_CODES))

    def test_original_shares_and_display_corrections(self):
        records = read_tourism(self.path)
        self.assertEqual(records['MEX']['inbound_arrivals_country_rest_percent'], .07)
        self.assertEqual(records['MYS']['inbound_arrivals_country_5'], 'Индия')
        self.assertEqual(records['MEX']['inbound_arrivals_country_5'], 'Аргентина')
        report = audit_tourism(self.path)
        self.assertEqual(report['displayCorrections'][0]['raw'], 'Инидя')
        self.assertEqual(report['shareSumDifferences'], [{'code': 'MEX', 'sumFraction': 1.01, 'sumPercent': 101.0}])

    def test_hyperlink_source_and_explicit_years(self):
        records = read_tourism(self.path)
        self.assertEqual(records['MYS']['tourism_source'], 'WTTC')
        self.assertEqual(records['MEX']['tourism_source'], 'https://example.com/source')
        self.assertEqual(records['MYS']['tour_dir_gdp_year'], 2025)
        self.assertEqual(records['MYS']['tour_dir_empl_year'], 2025)
        self.assertIsNone(records['MYS']['tourism_year'])
        self.assertIsNone(records['MYS']['total_visitors_mln_year'])

    def test_false_zeros_and_excluded_legacy_columns(self):
        report = audit_tourism(self.path)
        self.assertEqual(report['coverageCountries'], 2)
        self.assertEqual(len(report['falseLookupZeros']), 4)
        self.assertEqual(report['rows'][0]['cells']['inbound_arrivals_country_1'], 'E2')
        self.assertEqual(report['rows'][0]['cells']['tour_source_urls'], ['C2'])
        self.assertEqual(len(report['sourceUrls']), 2)


if __name__ == '__main__':
    unittest.main()
