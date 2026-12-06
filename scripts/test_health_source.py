"""Tests for source health values, years, and cached-rank validation."""
from pathlib import Path
import tempfile
import unittest

import openpyxl

from health_source import HEALTH_FIELDS, audit_health, read_health


class HealthSourceTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / 'source.xlsx'
        workbook = openpyxl.Workbook()
        sheet = workbook.active
        sheet.title = 'health'
        sheet.append([None, *[field for metric, year in HEALTH_FIELDS.items() for field in (metric, year)]])
        sheet.append(['Brunei Darussalam', 2.2286067, '2023', 1.731, '2024', 8.6, '2012', 100, '2023', 7.41, '2023', 35.8, '2023'])
        sheet.append(['Singapore', 4.49163246, '2023', .97, '2023', 2.2, '2010', 100, '2010', None, None, 0, '2022'])
        selected = workbook.create_sheet('Sheet1')
        selected.append(['name_WB', 'h_spend_sh_gdp', 'h_spend_sh_gdp_rank', 'basic_sanit_rank', 'out_pocket_exp',
                         'fert', 'fert_rate_rank'])
        selected.append(['Brunei Darussalam', 2.2286067, 2, 1, 7.41, 1.731, 1])
        selected.append(['Singapore', 4.49163246, 1, 1, 0, 1.0, 13])
        workbook.save(self.path)
        workbook.close()

    def tearDown(self):
        self.temp.cleanup()

    def test_values_years_and_readonly_source(self):
        before = self.path.read_bytes()
        records = read_health(self.path)
        self.assertEqual(before, self.path.read_bytes())
        self.assertEqual(records['BRN']['h_spend_sh_gdp'], 2.2286067)
        self.assertEqual(records['BRN']['basic_sanit'], 100)
        self.assertEqual(records['BRN']['inf_mort_year'], 2012)
        self.assertEqual(records['SGP']['basic_sanit_year'], 2010)
        self.assertEqual(records['SGP']['beds_per_10000'], 0)
        self.assertIsNone(records['SGP']['out_pocket_exp'])
        self.assertIsNone(records['BRN']['health_source'])
        self.assertEqual(records['BRN']['health_source_sheet'], 'health')
        self.assertIsNone(records['USA'])

    def test_complete_sheet1_health_overrides_legacy_and_includes_new_countries(self):
        workbook = openpyxl.load_workbook(self.path)
        del workbook['Sheet1']
        sheet = workbook.create_sheet('Sheet1')
        fields = [field for metric, year in HEALTH_FIELDS.items() for field in (metric, year)]
        sheet.append(['name_WB', 'health', *fields, 'inf_mort_world', 'inf_mort_world_year', 'fert_rate_rank'])
        sheet.append(['Brunei Darussalam', None, 3, 2024, 1.7, 2024, 4, 2024, 100, 2024, 0, 0, 0, 2024, 27.7, 2024, None])
        sheet.append(['Germany', None, 12, 2024, 1.4, 2024, 3, 2024, 99, 2024, 15, 2024, 50, 2024, 27.7, 2024, None])
        workbook.save(self.path)
        workbook.close()

        records = read_health(self.path, current_ranks=True)
        self.assertEqual(records['BRN']['health_source_sheet'], 'Sheet1')
        self.assertEqual(records['BRN']['h_spend_sh_gdp'], 3)
        self.assertIsNone(records['BRN']['out_pocket_exp'])
        self.assertEqual(records['BRN']['beds_per_10000'], 0)
        self.assertEqual(records['DEU']['fert_rate_rank_scope'], 2)
        self.assertEqual(records['DEU']['inf_mort_world'], 27.7)

    def test_cached_ranks_must_match_source_values_and_ties(self):
        records = read_health(self.path)
        self.assertEqual(records['BRN']['h_spend_sh_gdp_rank'], 2)
        self.assertEqual(records['SGP']['h_spend_sh_gdp_rank'], 1)
        self.assertEqual(records['BRN']['basic_sanit_rank'], 1)
        self.assertEqual(records['SGP']['basic_sanit_rank'], 1)
        self.assertNotIn('fert_rate_rank', records['SGP'])
        self.assertEqual(audit_health(self.path)['invalidRanks'][0]['cachedValue'], 13)

    def test_current_ranks_cover_available_countries_and_override_stale_cache(self):
        records = read_health(self.path, current_ranks=True)
        self.assertEqual(records['BRN']['basic_sanit_rank'], 1)
        self.assertEqual(records['SGP']['basic_sanit_rank_scope'], 2)
        self.assertEqual(records['SGP']['fert_rate_rank'], 2)
        self.assertEqual(records['SGP']['fert_rate_rank_scope'], 2)
        self.assertIsNone(records['USA'])

    def test_false_zeros_fertility_counterpart_and_cells(self):
        report = audit_health(self.path)
        self.assertEqual(report['coverageCountries'], 2)
        self.assertEqual(len(report['falseLookupZeros']), 1)
        self.assertEqual(report['falseLookupZeros'][0]['field'], 'out_pocket_exp')
        self.assertEqual(report['rows'][0]['cells']['inf_mort_year'], 'G2')
        self.assertEqual(report['sourceYears']['inf_mort'], [2010, 2012])
        self.assertEqual([row['same'] for row in report['fertilityCounterpart']], [True, False])


if __name__ == '__main__':
    unittest.main()
