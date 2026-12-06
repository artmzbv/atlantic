"""Проверки чтения исходной структуры генерации без изменения книги."""
import hashlib
from io import BytesIO
import unittest

from openpyxl import Workbook

from energy_source import read_energy_mix
from import_countries import COUNTRY_CODES
FUELS = (
    'Газ', 'Уголь', 'Нефтепродукты и прочее ископаемое топливо',
    'Ветроэнергетика', 'Биоэнергетика', 'Солнечная энергетика',
    'Гидроэнергетика', 'Атомная энергетика', 'Прочие возобновляемые источники',
)
HEADERS = ('Row Labels', 'Gas', 'Coal', 'Other fossil', 'Wind', 'Bioenergy', 'Solar', 'Hydro', 'Nuclear', 'Other renewables')
SOURCE_URL = 'https://ember-energy.org/data/electricity-data-explorer/'


def workbook_bytes(raw_rows, *, header_row=17):
    book = Workbook()
    book.active.title = 'Sheet1'
    sheet = book.create_sheet('el')
    sheet['H1'] = 'Sum of Share of generation (%)'
    sheet['I1'] = SOURCE_URL
    # Заголовок соседней таблицы не относится к девяти столбцам топлива.
    sheet['Z2'] = 'Country Name'
    for column, value in enumerate(HEADERS[1:], 8):
        sheet.cell(2, column, value)
    # Ложная верхняя таблица не должна заменять строки исходных стран.
    sheet['G3'] = 'Brunei Darussalam'
    sheet['H3'] = 999
    sheet['I3'] = 1
    sheet['G4'] = 'China'
    sheet['H4'] = '=H18/SUM($H18:$P18)'
    for column, value in enumerate(HEADERS, 7):
        sheet.cell(header_row, column, value)
    for row_index, row in enumerate(raw_rows, header_row + 1):
        for column, value in enumerate(row, 7):
            sheet.cell(row_index, column, value)
    stream = BytesIO()
    book.save(stream)
    book.close()
    return stream.getvalue()


def read_fixture(raw_rows, **options):
    source = workbook_bytes(raw_rows, **options)
    return read_energy_mix(BytesIO(source))


class EnergySourceTests(unittest.TestCase):
    def test_joins_country_names_instead_of_using_legacy_row_positions(self):
        result = read_fixture([
            ['United States', 80, 20, 0, 0, 0, 0, 0, 0, 0],
            ['China', 30, 20, 0, 10, 0, 20, 10, 10, 0],
            ['Grand Total', 999, 999, 999, 999, 999, 999, 999, 999, 999],
            ['France', 1, 2, 3, 4, 5, 6, 7, 8, 9],
        ])
        self.assertEqual(set(result), set(COUNTRY_CODES))
        self.assertIsNone(result['BRN'])
        self.assertIsNone(result['MEX'])
        self.assertAlmostEqual(result['USA']['Газ'], 0.8)
        self.assertAlmostEqual(result['CHN']['Газ'], 0.3)
        self.assertAlmostEqual(result['CHN']['Атомная энергетика'], 0.1)

    def test_uses_dated_share_table_for_new_countries_and_finds_its_source(self):
        book = Workbook()
        sheet = book.active
        sheet.title = 'el'
        sheet.append([2025, *HEADERS[1:], 'check'])
        sheet.append(['Germany', 0.3, 0.7, *([0] * 7), 0])
        sheet.append(['Argentina', 0.2, 0.8, *([0] * 7), 0])
        sheet.append([])
        sheet.append([*HEADERS, 'Total'])
        sheet.append(['Germany', 70, 30, *([0] * 7), 100])
        sheet.append(['Sum of Share of generation (%)', SOURCE_URL])
        with BytesIO() as output:
            book.save(output)
            result = read_energy_mix(output)
        book.close()
        self.assertEqual(result['DEU']['Газ'], 0.3)
        self.assertEqual(result['ARG']['Уголь'], 0.8)
        self.assertEqual(result['DEU']['generation_year'], 2025)
        self.assertEqual(result['ARG']['generation_source_url'], SOURCE_URL)

    def test_normalizes_all_nine_fuels_and_preserves_zero_versus_missing(self):
        result = read_fixture([
            ['Singapore', 90, 0, None, None, None, 10, 0, 0, None],
        ])['SGP']
        self.assertIsNotNone(result)
        self.assertTrue(all(fuel in result for fuel in FUELS))
        self.assertAlmostEqual(sum(result[fuel] for fuel in FUELS if result[fuel] is not None), 1)
        self.assertEqual(result['Уголь'], 0)
        self.assertEqual(result['Атомная энергетика'], 0)
        self.assertIsNone(result['Нефтепродукты и прочее ископаемое топливо'])
        self.assertIsNone(result['Прочие возобновляемые источники'])

    def test_resolves_source_aliases_for_all_eleven_present_countries(self):
        aliases = {
            'VNM': 'Viet Nam', 'IDN': 'Indonesia', 'CHN': 'China', 'MYS': 'Malaysia',
            'SGP': 'Singapore', 'THA': 'Thailand', 'PHL': 'The Philippines',
            'USA': 'United States', 'KOR': 'South Korea', 'JPN': 'Japan', 'MEX': 'Mexico',
        }
        rows = [[name, index + 1, 1, 0, 0, 0, 0, 0, 0, 0] for index, name in enumerate(aliases.values())]
        result = read_fixture(list(reversed(rows)))
        for code in aliases:
            with self.subTest(code=code):
                self.assertIsNotNone(result[code])
                self.assertAlmostEqual(sum(result[code][fuel] for fuel in FUELS), 1)
        self.assertIsNone(result['BRN'])

    def test_converts_formula_errors_to_missing_without_false_zero(self):
        result = read_fixture([
            ['China', 30, '#N/A', '#REF!', 10, 0, None, None, None, None],
        ])['CHN']
        self.assertIsNotNone(result)
        self.assertAlmostEqual(result['Газ'], 0.75)
        self.assertAlmostEqual(result['Ветроэнергетика'], 0.25)
        self.assertIsNone(result['Уголь'])
        self.assertIsNone(result['Нефтепродукты и прочее ископаемое топливо'])
        self.assertEqual(result['Биоэнергетика'], 0)

    def test_retains_confirmed_source_and_does_not_invent_generation_year(self):
        result = read_fixture([
            ['Japan', 10, 10, 0, 0, 0, 0, 0, 0, 0],
        ])['JPN']
        self.assertEqual(result['generation_source'], 'Ember')
        self.assertEqual(result['generation_source_url'], SOURCE_URL)
        self.assertIsNone(result['generation_year'])

    def test_uses_entered_shares_when_raw_country_row_is_blank(self):
        source = BytesIO(workbook_bytes([
            ['Brazil', *([None] * 9)],
            ['China', 30, 70, 0, 0, 0, 0, 0, 0, 0],
            ['India', *([None] * 9)],
        ]))
        from openpyxl import load_workbook
        with BytesIO() as edited:
            book = load_workbook(source)
            sheet = book['el']
            for row, country, gas in [(5, 'Brazil', .2), (6, 'India', '=1/5'), (7, 'China', .9)]:
                sheet.cell(row, 7, country)
                for column, value in enumerate([gas, .8 if row != 7 else .1, *([0] * 7)], 8):
                    sheet.cell(row, column, value)
            book.save(edited)
            book.close()
            result = read_energy_mix(edited)
        self.assertAlmostEqual(result['BRA']['Газ'], .2)
        self.assertAlmostEqual(result['BRA']['Уголь'], .8)
        self.assertAlmostEqual(result['CHN']['Газ'], .3)
        self.assertIsNone(result['IND'])
        self.assertIsNone(result['BRN'])

    def test_does_not_modify_source_workbook_bytes(self):
        source = workbook_bytes([
            ['Mexico', 2, 1, 0, 0, 0, 0, 0, 0, 0],
        ])
        stream = BytesIO(source)
        before = hashlib.sha256(stream.getvalue()).hexdigest()
        result = read_energy_mix(stream)
        self.assertIsNotNone(result['MEX'])
        self.assertEqual(hashlib.sha256(stream.getvalue()).hexdigest(), before)


if __name__ == '__main__':
    unittest.main()
