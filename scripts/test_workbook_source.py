import hashlib
from io import BytesIO
import unittest

from openpyxl import Workbook

from import_countries import build_country_list, COUNTRY_CODES, COUNTRY_NAMES
from workbook_source import clean_cell_value, read_workbook_table


class CountrySourceTests(unittest.TestCase):
    def test_excel_order_and_blank_formula_tail(self):
        order = tuple(reversed(COUNTRY_CODES))
        rows = [[COUNTRY_NAMES[code][1], COUNTRY_NAMES[code][2], COUNTRY_NAMES[code][0]] for code in order]
        rows.extend([[None, None, '#N/A'], [None, None, None]])
        countries = build_country_list(['name_IMF', 'name_WB', 'name_ru'], rows)
        self.assertEqual([country['code'] for country in countries], list(order))

    def test_explicit_iso3_supports_missing_formula_names(self):
        warnings = []
        countries = build_country_list(
            ['ISO3', 'name_IMF', 'name_WB', 'name_ru'],
            [['BRN', '#N/A', '#REF!', 'Бруней']],
            expected_codes=('BRN',), warnings=warnings,
        )
        self.assertEqual(countries[0]['nameImf'], 'Brunei Darussalam')
        self.assertEqual(countries[0]['nameWb'], 'Brunei Darussalam')
        self.assertEqual(len(warnings), 2)

    def test_conflicting_names_and_duplicate_countries_fail(self):
        with self.assertRaisesRegex(ValueError, 'разные страны'):
            build_country_list(['ISO3', 'name_ru'], [['BRN', 'Китай']], expected_codes=('BRN',))
        with self.assertRaisesRegex(ValueError, 'дважды'):
            build_country_list(['ISO3'], [['BRN'], ['BRN']], expected_codes=('BRN',))

    def test_missing_selected_country_is_reported(self):
        with self.assertRaisesRegex(ValueError, 'VNM'):
            build_country_list(['ISO3'], [['BRN']], expected_codes=('BRN', 'VNM'))

    def test_errors_are_not_text_values(self):
        for value in ['#N/A', ' #REF! ', '#VALUE!', '#DIV/0!', '#SPILL!']:
            self.assertIsNone(clean_cell_value(value))
        self.assertEqual(clean_cell_value(0), 0)
        self.assertEqual(clean_cell_value(' Republic of Korea '), 'Republic of Korea')

    def test_reads_named_sheet_and_preserves_workbook(self):
        book = Workbook()
        book.active.title = 'Old'
        book.active.append(['name_ru'])
        book.active.append(['Гана'])
        sheet = book.create_sheet('Sheet1')
        sheet.append(['ISO3', 'name_ru', 'note', 'year', 'year'])
        sheet.append(['BRN', 'Бруней', '#N/A', 2024, 2025])
        buffer = BytesIO()
        book.save(buffer)
        book.close()
        source = buffer.getvalue()
        before = hashlib.sha256(source).hexdigest()
        table = read_workbook_table(BytesIO(source))
        self.assertEqual(table.sheet_name, 'Sheet1')
        self.assertIsNone(table.rows[0][2])
        self.assertEqual(table.errors[0]['row'], 2)
        self.assertEqual(table.errors[0]['column'], 3)
        self.assertEqual(table.duplicate_headers, {'year': [4, 5]})
        self.assertEqual(hashlib.sha256(source).hexdigest(), before)
        with self.assertRaisesRegex(ValueError, 'нет листа'):
            read_workbook_table(BytesIO(source), 'Missing')


if __name__ == '__main__':
    unittest.main()
