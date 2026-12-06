"""Tests for named trade table selection, units, and invalid Excel values."""
import json
from pathlib import Path
import tempfile
import unittest

import openpyxl

from trade_source import FLOW_FIELDS, audit_trade, read_trade


class TradeSourceTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.path = self.root / 'open-workbooks.json'
        header = ['country', *FLOW_FIELDS, 'date', 'source']
        values = {field: (20 if '_' in field else field) for field in FLOW_FIELDS}
        for number in range(1, 11):
            values[f'c{number}_other'] = 0
            values[f'c{number}_total'] = 1234.5
        values['c1'] = 'Авторское название'
        row = ['Brunei Darussalam', *[values[field] for field in FLOW_FIELDS], 2025, 'Source label']
        self.book = {'name': 'data.xlsx', 'path': 'C:/Users/artem/Desktop/atlantic/data.xlsx', 'savedBefore': False,
                     'savedAfter': False, 'sheets': [{'name': side, 'rows': [[None] * len(header), header, row.copy()],
                                                     'columns': len(header)} for side in ('import', 'export')]}
        other = {'name': 'comtrade_12_countries_latest.xlsx', 'path': 'C:/other/comtrade_12_countries_latest.xlsx',
                 'sheets': [{'name': side, 'rows': [header, ['Brunei Darussalam', *['wrong'] * len(FLOW_FIELDS), 2023, None]]}
                            for side in ('import', 'export')]}
        self.other = other
        self.path.write_text(json.dumps([other, self.book]), encoding='utf-8')

    def tearDown(self):
        self.temp.cleanup()

    def test_primary_book_names_raw_units_and_readonly_json(self):
        before = self.path.read_bytes()
        record = read_trade(self.path)['BRN']
        self.assertEqual(before, self.path.read_bytes())
        self.assertEqual(record['import_c1'], 'Авторское название')
        self.assertEqual(record['export_c1_p1'], 20)
        self.assertEqual(record['export_c1_total'], 1234.5)
        self.assertEqual(record['import_c1_other'], 0)
        self.assertEqual(record['date'], 2025)
        self.assertEqual(record['import_source'], 'Source label')
        self.assertEqual(audit_trade(self.path)['coverageByFlow'], {'import': 1, 'export': 1})

    def test_additional_countries_use_the_dashboard_registry(self):
        for sheet in self.book['sheets']:
            row = sheet['rows'][2].copy()
            row[0] = 'Argentina'
            sheet['rows'].append(row)
        self.path.write_text(json.dumps([self.book]), encoding='utf-8')
        records = read_trade(self.path)
        self.assertEqual(records['ARG']['export_date'], 2025)
        self.assertEqual(records['ARG']['import_c1_total'], 1234.5)
        self.assertEqual(audit_trade(self.path)['coverageByFlow'], {'import': 2, 'export': 2})

    def test_com_errors_missing_dates_and_partial_country_data(self):
        self.book['sheets'][0]['rows'][2][1 + FLOW_FIELDS.index('c1_p1')] = -2146826246
        self.book['sheets'][0]['rows'][1][-2] = None
        self.path.write_text(json.dumps([self.book]), encoding='utf-8')
        records = read_trade(self.path)
        self.assertIsNone(records['BRN']['import_c1_p1'])
        self.assertIsNone(records['BRN']['import_date'])
        self.assertIsNone(records['BRN']['date'])
        self.assertIsNone(records['VNM'])
        report = audit_trade(self.path)
        self.assertEqual(report['invalidCells'][0]['rawValue'], -2146826246)
        self.assertEqual(report['sheets']['import']['yearColumn'], None)

    def test_xlsx_tables_have_the_same_contract(self):
        path = self.root / 'source.xlsx'
        workbook = openpyxl.Workbook()
        workbook.remove(workbook.active)
        for table in self.book['sheets']:
            sheet = workbook.create_sheet(table['name'])
            for row in table['rows']:
                sheet.append(row)
        workbook.save(path)
        workbook.close()
        before = path.read_bytes()
        record = read_trade(path)['BRN']
        self.assertEqual(before, path.read_bytes())
        self.assertEqual(record['import_c1'], 'Авторское название')
        self.assertEqual(record['export_date'], 2025)
        self.assertEqual(audit_trade(path)['sheets']['import']['headerRow'], 2)

    def test_short_sheet_names_and_unlabelled_import_year(self):
        self.book['sheets'][0]['name'] = 'imp'
        self.book['sheets'][1]['name'] = 'exp'
        self.book['sheets'][0]['rows'][1] = self.book['sheets'][0]['rows'][1].copy()
        self.book['sheets'][0]['rows'][1][-2] = None
        self.path.write_text(json.dumps([self.book]), encoding='utf-8')
        record = read_trade(self.path)['BRN']
        self.assertEqual(record['trade_source_sheet'], 'imp, exp')
        self.assertEqual(record['date'], 2025)
        report = audit_trade(self.path)
        self.assertEqual(report['sheets']['import']['sheet'], 'imp')
        self.assertTrue(report['rows'][0]['cells']['import_date'].startswith('imp!'))

    def test_missing_export_sheet(self):
        self.book['sheets'] = self.book['sheets'][:1]
        self.path.write_text(json.dumps([self.book]), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'export/exp'):
            read_trade(self.path)

    def test_companion_confirms_year_and_methodology_without_changing_primary_names(self):
        source_path = self.root / 'companion.xlsx'
        workbook = openpyxl.Workbook()
        workbook.active.title = 'Методика'
        workbook.active.append(['Источник', 'UN Comtrade, прямая годовая товарная статистика'])
        workbook.save(source_path)
        workbook.close()
        self.other['path'] = str(source_path)
        self.other['sheets'] = []
        for table in self.book['sheets']:
            header, row = table['rows'][1].copy(), table['rows'][2].copy()
            row[1 + FLOW_FIELDS.index('c1')] = '8542 Код исходного товара'
            self.other['sheets'].append({'name': table['name'], 'rows': [header, row]})
        self.book['sheets'][0]['rows'][1][-2] = None
        self.book['sheets'][0]['rows'][1][-1] = None
        self.book['sheets'][1]['rows'][1][-1] = None
        self.path.write_text(json.dumps([self.other, self.book]), encoding='utf-8')
        record = read_trade(self.path)['BRN']
        self.assertEqual(record['import_date'], 2025)
        self.assertEqual(record['date'], 2025)
        self.assertEqual(record['import_c1'], 'Авторское название')
        self.assertEqual(record['import_source'], 'UN Comtrade')
        report = audit_trade(self.path)
        self.assertEqual(len(report['companionConfirmations']), 2)
        self.assertEqual(report['companionConfirmations'][0]['matchedNumericFields'], 70)
        self.assertTrue(report['companionConfirmations'][0]['yearFallback'])


if __name__ == '__main__':
    unittest.main()
