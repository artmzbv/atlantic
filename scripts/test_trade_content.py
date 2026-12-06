"""Product trade imports must preserve other country sections and source units."""
import json
from pathlib import Path
import tempfile
import types
import unittest
from unittest import mock

import import_gdp as legacy
from selected_country_content import build_current_trade, merge_trade, run_import


def trade_record():
    record = {'import_date': 2025, 'export_date': 2025,
              'import_source': 'UN Comtrade', 'export_source': 'UN Comtrade'}
    for side in ('import', 'export'):
        for index in range(1, 6):
            record[f'{side}_p{index}'] = f'Страна {index}'
        for index in range(1, 11):
            record[f'{side}_c{index}'] = 'Электрооборудование без телефонов' if index == 1 else f'Группа {index}'
            record[f'{side}_c{index}_total'] = 1234.5
            for suffix in ('p1', 'p2', 'p3', 'p4', 'p5'):
                record[f'{side}_c{index}_{suffix}'] = 20
            record[f'{side}_c{index}_other'] = 0
    return record


class TradeContentTest(unittest.TestCase):
    def test_incomplete_source_stops_before_any_country_or_notes_write(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            listing, notes = root / 'list.json', root / 'notes.json'
            listing.write_text(json.dumps([{'code': 'BRN', 'name': 'Бруней'}]), encoding='utf-8')
            notes.write_text('keep notes', encoding='utf-8')
            country_dir = root / 'countries'
            country_dir.mkdir()
            target = country_dir / 'BRN.json'
            target.write_text('keep ready trade', encoding='utf-8')
            config = types.SimpleNamespace(SOURCE='old.xlsx', LIST=listing, COUNTRIES_DIR=country_dir,
                                           NOTES=notes, build_notes=mock.Mock())
            for incomplete in (None, {'import_c1': 'Товар'}):
                with mock.patch('selected_country_content.table_from_workbook', return_value={}), \
                        mock.patch('trade_source.read_trade', return_value={'BRN': incomplete}), \
                        mock.patch('selected_country_content.source_content') as builder:
                    with self.assertRaisesRegex(ValueError, 'BRN.*--trade-source'):
                        run_import(config, trade_only=True)
                    builder.assert_not_called()
                self.assertEqual(target.read_text(encoding='utf-8'), 'keep ready trade')
                self.assertEqual(notes.read_text(encoding='utf-8'), 'keep notes')

    def test_raw_percent_units_keep_five_partners_and_ten_totals_in_each_flow(self):
        palette = ['#112C3F', '#4190CB', '#80B5DC', '#C0DAEE', '#B3C5CE', '#D9D9D9']
        with mock.patch.object(legacy, 'chart_series_colors', return_value=palette), \
                mock.patch.object(legacy, 'build_trade_subtitles', return_value={'p1-TextBox 3613': [['Главная группа экспорта']]}):
            charts, text = build_current_trade(trade_record(), legacy)
        self.assertEqual(len(charts['p1-import_chart']['series']), 6)
        self.assertEqual(len(charts['p1-export_chart']['series']), 6)
        self.assertEqual(charts['p1-import_chart']['series'][0]['values'], [.2] * 10)
        self.assertEqual(charts['p1-export_chart']['series'][-2]['name'], 'Страна 5')
        self.assertEqual(charts['p1-export_chart']['series'][-2]['values'], [.2] * 10)
        self.assertEqual(charts['p1-export_chart']['series'][-1]['values'], [0] * 10)
        self.assertEqual(len(text['p1-import_total']), 10)
        self.assertEqual(text['p1-import_total'][0], ['1235'])
        self.assertEqual(text['p1-export_subtitle'], text['p1-TextBox 3613'])
        self.assertIn('Из групп исключены товары, показанные отдельно.', str(text['p1-TextBox 3671']))
        self.assertIn('2025', str(text['p1-import_info']))

    def test_merge_preserves_russia_maritime_health_and_other_charts(self):
        current = {'data': {'import_c1': 'старое', 'trade_ru_source': 'Россия', 'import_maritime_1': 'Груз',
                            'date': 2020, 'h_spend_sh_gdp': 4},
                   'text': {'p1-import_info': [['старое']], 'p2-tr_ru_source': [['Россия']], 'p2-health_source': [['Источник']]},
                   'charts': {'p1-import_chart': {}, 'p2-pop_chart': {'series': [1]}}}
        fresh = {'data': {'import_c1': 'новое', 'date': 2025, 'h_spend_sh_gdp': 0},
                 'text': {'p1-import_info': [['Импорт, 2025 г.']]}, 'charts': {'p1-import_chart': {'series': [2]}}}
        result = merge_trade(current, fresh)
        self.assertEqual(result['data']['date'], 2020)
        self.assertEqual(result['data']['trade_ru_source'], 'Россия')
        self.assertEqual(result['data']['import_maritime_1'], 'Груз')
        self.assertEqual(result['data']['h_spend_sh_gdp'], 4)
        self.assertEqual(result['text']['p2-tr_ru_source'], [['Россия']])
        self.assertEqual(result['charts']['p2-pop_chart'], {'series': [1]})

    def test_scoped_import_uses_explicit_source_skips_other_readers_and_preserves_notes(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            listing, notes = root / 'list.json', root / 'notes.json'
            listing.write_text(json.dumps([{'code': 'BRN', 'name': 'Бруней', 'nameImf': 'Brunei Darussalam'}]), encoding='utf-8')
            notes.write_text('notes retained', encoding='utf-8')
            country_dir = root / 'countries'
            country_dir.mkdir()
            target = country_dir / 'BRN.json'
            target.write_text(json.dumps({'data': {'h_spend_sh_gdp': 4}, 'text': {}, 'charts': {}}), encoding='utf-8')
            config = types.SimpleNamespace(SOURCE='base.xlsx', LIST=listing, COUNTRIES_DIR=country_dir, NOTES=notes,
                                           build_notes=mock.Mock(side_effect=AssertionError('notes')))
            def content(country, record, legacy):
                return {'data': record, 'text': {'p1-import_info': [['Импорт']]}, 'charts': {}}
            with mock.patch('selected_country_content.table_from_workbook', return_value={}), \
                    mock.patch('selected_country_content.source_content', side_effect=content), \
                    mock.patch('trade_source.read_trade', return_value={'BRN': trade_record()}) as reader, \
                    mock.patch('energy_source.read_energy_mix', side_effect=AssertionError('energy')), \
                    mock.patch('education_source.read_education', side_effect=AssertionError('education')), \
                    mock.patch('tourism_source.read_tourism', side_effect=AssertionError('tourism')), \
                    mock.patch('health_source.read_health', side_effect=AssertionError('health')), \
                    mock.patch('review_source.read_review', side_effect=AssertionError('review')):
                run_import(config, trade_only=True, trade_source='open-workbooks.json')
            reader.assert_called_once_with('open-workbooks.json')
            self.assertEqual(notes.read_text(encoding='utf-8'), 'notes retained')
            result = json.loads(target.read_text(encoding='utf-8'))
            self.assertEqual(result['data']['h_spend_sh_gdp'], 4)
            self.assertEqual(result['data']['import_date'], 2025)


if __name__ == '__main__':
    unittest.main()
