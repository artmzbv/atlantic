"""Проверки чтения исходных показателей образования без изменения Excel."""
import hashlib
from io import BytesIO
import unittest

from openpyxl import Workbook

from education_source import METRIC_HEADERS, read_education


COUNTRIES = ('BRN', 'VNM', 'IDN', 'CHN', 'MYS', 'SGP', 'THA', 'PHL', 'USA', 'KOR', 'JPN', 'MEX', 'BRA', 'IND', 'SAU', 'TUR', 'ZAF')
HEADERS = (
    None, 'School enrollment, primary (% gross)', 'year', 'primary_world_2024',
    'School enrollment, secondary (% gross)', 'year', 'secondary_world_2024',
    'School enrollment, tertiary (% gross)', 'year', 'tertiary_sub_saharan_africa_year',
    'tertiary_world_2024', 'Government expenditure on education, total (% of GDP)',
    'year', 'gov_sub_saharan_africa_year', 'gov_world_2023', 'source:',
)


def country_row(name, primary=95, secondary=112, tertiary=45, government=4.5,
                years=(2022, 2021, 2020, 2019)):
    return [name, primary, years[0], 103.4, secondary, years[1], 78.6,
            tertiary, years[2], 'world', 42.8, government, years[3], 'world', 4.1, 'ЮНЕСКО']


def workbook_bytes(rows):
    book = Workbook()
    book.active.title = 'Sheet1'
    book.active.append(['name_ru', 'school_enrollment_primary'])
    book.active.append(['США', 0])
    sheet = book.create_sheet('edu')
    sheet.append(HEADERS)
    # Региональная строка без ключа страны не является отдельной страной.
    sheet.append(country_row(None, 999, 999, 999, 999))
    for row in rows:
        sheet.append(row)
    source_row = max(15, len(rows) + 3)
    sheet.cell(source_row, 1, 'Source:')
    for column, url in (
        (2, 'https://data.worldbank.org/indicator/SE.PRM.ENRR'),
        (7, 'https://data.worldbank.org/indicator/SE.SEC.ENRR'),
        (10, 'https://data.worldbank.org/indicator/SE.TER.ENRR'),
        (12, 'https://uis.unesco.org/'),
    ):
        sheet.cell(source_row, column, url)
    stream = BytesIO()
    book.save(stream)
    book.close()
    return stream.getvalue()


def read_fixture(rows):
    return read_education(BytesIO(workbook_bytes(rows)))


class EducationSourceTests(unittest.TestCase):
    def test_matches_country_names_instead_of_reusing_row_positions(self):
        result = read_fixture([
            country_row('Mexico', primary=80),
            country_row('France', primary=777),
            country_row('China', primary=105),
        ])
        self.assertEqual(set(result), set(COUNTRIES))
        self.assertEqual(result['MEX']['school_enrollment_primary'], 80)
        self.assertEqual(result['CHN']['school_enrollment_primary'], 105)
        self.assertIsNone(result['BRN'])
        self.assertIsNone(result['USA'])

    def test_supports_workbook_aliases_for_all_selected_countries(self):
        aliases = {
            'BRN': 'Brunei Darussalam', 'VNM': 'Viet Nam', 'IDN': 'Indonesia',
            'CHN': 'China', 'MYS': 'Malaysia', 'SGP': 'Singapore', 'THA': 'Thailand',
            'PHL': 'Philippines', 'USA': 'United States', 'KOR': 'Korea, Rep.',
            'JPN': 'Japan', 'MEX': 'Mexico',
            'BRA': 'Brazil', 'IND': 'India', 'SAU': 'Saudi Arabia',
            'TUR': 'Türkiye, Republic of', 'ZAF': 'South Africa',
        }
        rows = [country_row(name, primary=index + 90) for index, name in enumerate(aliases.values())]
        result = read_fixture(list(reversed(rows)))
        for index, code in enumerate(aliases):
            with self.subTest(code=code):
                self.assertIsNotNone(result[code])
                self.assertEqual(result[code]['school_enrollment_primary'], index + 90)

    def test_preserves_gross_percentages_above_100_and_150(self):
        result = read_fixture([
            country_row('Singapore', primary=159.9, secondary=112.3, tertiary=101.2, government=4.5),
        ])['SGP']
        self.assertEqual(result['school_enrollment_primary'], 159.9)
        self.assertEqual(result['school_enrollment_secondary'], 112.3)
        self.assertEqual(result['school_enrollment_tertiary'], 101.2)
        self.assertEqual(result['gov_exp_on_edu_%_gdp'], 4.5)

    def test_preserves_zero_and_distinguishes_source_blanks_and_errors(self):
        result = read_fixture([
            country_row('United States', primary=None, secondary='#N/A', tertiary='#REF!', government=0),
            country_row('China', primary=0, secondary=100),
        ])
        self.assertIsNone(result['USA']['school_enrollment_primary'])
        self.assertIsNone(result['USA']['school_enrollment_secondary'])
        self.assertIsNone(result['USA']['school_enrollment_tertiary'])
        self.assertEqual(result['USA']['gov_exp_on_edu_%_gdp'], 0)
        self.assertEqual(result['CHN']['school_enrollment_primary'], 0)

    def test_uses_own_year_cells_and_world_header_years(self):
        result = read_fixture([
            country_row('Japan', years=(2022, 2021, 2020, 2019)),
        ])['JPN']
        self.assertEqual(result['school_enrollment_primary_year'], 2022)
        self.assertEqual(result['school_enrollment_secondary_year'], 2021)
        self.assertEqual(result['school_enrollment_tertiary_year'], 2020)
        self.assertEqual(result['gov_exp_on_edu_%_gdp_year'], 2019)
        self.assertEqual(result['primary_world'], 103.4)
        self.assertEqual(result['secondary_world'], 78.6)
        self.assertEqual(result['tertiary_world'], 42.8)
        self.assertEqual(result['gov_world'], 4.1)
        self.assertEqual(result['primary_world_year'], 2024)
        self.assertEqual(result['secondary_world_year'], 2024)
        self.assertEqual(result['tertiary_world_year'], 2024)
        self.assertEqual(result['gov_world_year'], 2023)
        self.assertNotIn('world', [result['tertiary_world_year'], result['gov_world_year']])

    def test_keeps_confirmed_education_source(self):
        result = read_fixture([country_row('Korea, Rep.')])['KOR']
        self.assertEqual(result['edu_source'], 'ЮНЕСКО')

    def test_current_sheet1_overrides_legacy_and_matches_countries_by_name(self):
        book = Workbook()
        book.active.title = 'Sheet1'
        fields = [key for metric in METRIC_HEADERS for key in (metric, metric + '_year')]
        book.active.append(['name_WB', 'edu', *fields, 'primary_sub_saharan_africa',
                            'secondary_world', 'secondary_world_year', 'tertiary_sub_saharan_africa'])
        book.active.append(['Germany', None, 102.64, '2024', 0, 0, 76.71, 2024, 5.24, 2022,
                            102.1594, 77.2, 2025, 80])
        book.create_sheet('edu').append(['Unusable legacy data'])
        stream = BytesIO()
        book.save(stream)
        book.close()

        result = read_education(stream)['DEU']
        self.assertEqual(result['education_source_sheet'], 'Sheet1')
        self.assertEqual(result['school_enrollment_primary'], 102.64)
        self.assertEqual(result['school_enrollment_primary_year'], 2024)
        self.assertIsNone(result['school_enrollment_secondary'])
        self.assertEqual(result['primary_world'], 102.1594)
        self.assertEqual(result['primary_world_year'], 2024)
        self.assertEqual(result['secondary_world_year'], 2025)
        self.assertIsNone(result['tertiary_world'])

    def test_does_not_modify_workbook_bytes(self):
        source = workbook_bytes([country_row('Viet Nam')])
        stream = BytesIO(source)
        before = hashlib.sha256(stream.getvalue()).hexdigest()
        result = read_education(stream)
        self.assertIsNotNone(result['VNM'])
        self.assertEqual(hashlib.sha256(stream.getvalue()).hexdigest(), before)


if __name__ == '__main__':
    unittest.main()
