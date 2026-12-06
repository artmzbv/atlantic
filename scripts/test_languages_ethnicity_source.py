import copy
from pathlib import Path
import unittest
from unittest.mock import patch

import openpyxl

import languages_ethnicity_source as source


def workbook(values=(67, 33), percent_format=False):
    book = openpyxl.Workbook()
    lang = book.active
    lang.title = 'lang'
    lang.append([None, 'Официальные языки', *source.LANG_FIELDS[:4], 'Местные языки', *source.LANG_FIELDS[4:]])
    eth = book.create_sheet('eth')
    eth.append(['Этнический состав населения'])
    eth.append([None, *[f'name_{i}' for i in range(1, 7)], *[f'value_{i}' for i in range(1, 7)]])
    for code in source.COUNTRY_CODES:
        lang.append([code, None, 'Official', None, None, None, None, 'Local'])
        eth.append([code, 'Group A', 'Group B', None, None, None, None, *values])
        if percent_format:
            for cell in eth[eth.max_row][7:13]:
                cell.number_format = '0.0%'
    return book


class SourceTests(unittest.TestCase):
    def read(self, book):
        with patch.object(source.openpyxl, 'load_workbook', return_value=book) as loader:
            result = source._read('fixture.xlsx')
        loader.assert_called_once_with('fixture.xlsx', read_only=True, data_only=True)
        return result

    def test_reads_direct_rows_and_preserves_raw_percent(self):
        result = self.read(workbook())
        self.assertEqual(result['coverage'], dict.fromkeys(('countries', 'languages', 'ethnicity'), len(source.COUNTRY_CODES)))
        record = result['records']['BRN']
        self.assertEqual(record['eth_value_1'], 67)
        self.assertEqual(record['eth_value_unit'], 'percent')
        self.assertIsNone(record['off_lang_2'])
        self.assertEqual(record['eth_complete_share'], 100)
        self.assertEqual(result['rows'][0]['cells']['eth_value_1']['cell'], 'H3')

    def test_excel_percent_and_unformatted_fraction_are_not_divided_twice(self):
        for formatted in (False, True):
            with self.subTest(formatted=formatted):
                record = self.read(workbook((.67, .33), formatted))['records']['BRN']
                self.assertEqual(record['eth_value_1'], .67)
                self.assertEqual(record['eth_value_unit'], 'fraction')
                self.assertEqual(record['eth_complete_share'], 100)

    def test_reads_new_ethnicity_rows_independently_of_language_and_religion(self):
        book = workbook()
        del book['lang']
        eth = book['eth']
        for code in source.DASHBOARD_COUNTRY_CODES:
            if code not in source.COUNTRY_CODES:
                eth.append(['Germany' if code == 'DEU' else code, 'Group A', None, None, None, None, 'Other',
                            71.036222, None, None, None, None, 8.260414])
        with patch.object(source.openpyxl, 'load_workbook', return_value=book) as loader:
            result = source.read_ethnicity('fixture.xlsx')
        loader.assert_called_once_with('fixture.xlsx', read_only=True, data_only=True)
        self.assertEqual(set(result), set(source.DASHBOARD_COUNTRY_CODES))
        self.assertEqual(result['DEU']['eth_value_unit'], 'percent')
        self.assertAlmostEqual(result['DEU']['eth_complete_share'], 79.296636)
        self.assertTrue(result['DEU']['eth_partial'])


    def test_language_and_religion_import_does_not_depend_on_ethnicity(self):
        book = workbook()
        del book['eth']
        rel = book.create_sheet('rel')
        rel.append(['Country', *source.REL_FIELDS])
        for code in source.COUNTRY_CODES:
            rel.append([code, 'Group A', None, None, None, None, 'Other', 93.5, None, None, None, None, 6.5])
        with patch.object(source.openpyxl, 'load_workbook', return_value=book) as loader:
            records = source.read_languages_religions('fixture.xlsx')
        loader.assert_called_once_with('fixture.xlsx', read_only=True, data_only=True)
        self.assertEqual(records['BRN']['off_lang_1'], 'Official')
        self.assertIsNone(records['BRN']['rel_value_2'])
        self.assertEqual(records['BRN']['rel_name_6'], 'Other')
        self.assertEqual(records['BRN']['rel_value_1'], 93.5)


    def test_missing_source_does_not_fall_back_to_lookup_zero(self):
        book = workbook()
        del book['eth']
        with self.assertRaisesRegex(ValueError, 'отсутствует исходный лист eth'):
            self.read(book)

    def test_missing_country_and_duplicate_country_are_rejected(self):
        for duplicate in (False, True):
            book = workbook()
            if duplicate:
                book['eth'].append(['BRN', 'Duplicate', None, None, None, None, None, 100])
            else:
                book['eth'].delete_rows(book['eth'].max_row)
            with self.subTest(duplicate=duplicate), self.assertRaises(ValueError):
                self.read(book)

    def test_errors_and_orphan_share_do_not_create_a_named_group(self):
        book = workbook()
        book['eth']['B3'] = '#N/A'
        book['eth']['B3'].data_type = 'e'
        result = self.read(book)
        record = result['records']['BRN']
        self.assertIsNone(record['eth_name_1'])
        self.assertEqual(record['eth_value_1'], 67)
        self.assertEqual(record['eth_complete_share'], 33)
        self.assertTrue(record['eth_partial'])
        self.assertEqual(record['eth_incomplete_pairs'], [{'index': 1, 'name': None, 'value': 67}])
        self.assertEqual(len(result['errors']), 1)

    def test_real_snapshot_coverage_and_source_anomalies(self):
        path = Path(__file__).resolve().parents[2] / 'input.xlsx'
        if not path.exists():
            self.skipTest('Private input snapshot not bundled with project')
        result = source._read(path)
        self.assertEqual(result['shareUnit'], 'percent')
        self.assertEqual(result['coverage']['countries'], 12)
        self.assertEqual(result['records']['MYS']['eth_complete_share'], 102)
        self.assertEqual(result['records']['MEX']['eth_complete_share'], 93)
        self.assertEqual(result['records']['MEX']['eth_value_3'], 7)
        self.assertIsNone(result['records']['MEX']['eth_name_3'])
        self.assertEqual(result['errors'], [])
        self.assertGreater(len(result['falseLookupZeros']), 0)


if __name__ == '__main__':
    unittest.main()
