import copy
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import languages_ethnicity_source as reader
import selected_country_content as content


def sample():
    result = {field: None for field in reader.FIELDS}
    result.update(off_lang_1='Official', local_lang_1='Local', eth_name_1='Group A', eth_value_1=67,
                  eth_name_6='Прочие', eth_value_6=33, eth_value_unit='percent', eth_complete_share=100,
                  eth_total_share=100, eth_partial=False, eth_incomplete_pairs=[],
                  lang_source_url='https://example.org/languages', eth_source_url='https://example.org/ethnicity')
    return result


class ContentTests(unittest.TestCase):
    def test_manual_labels_preserve_source_percent_and_slot_indices(self):
        chart, text = content.build_current_languages_ethnicity(sample())
        self.assertEqual(chart['categories'], ['Group A', 'Прочие'])
        self.assertEqual(chart['series'][0]['values'], [.67, .33])
        self.assertEqual(chart['sourceIndices'], [1, 6])
        self.assertFalse(chart['showPercent'])
        self.assertFalse(chart['showVal'])
        self.assertFalse(chart['series'][0]['labels']['showPercent'])
        self.assertFalse(chart['series'][0]['labels']['showVal'])
        self.assertEqual(text['p1-eth_value_1'], [['67%']])
        self.assertNotIn('Указанные доли', content.visible_text(text['p1-ethnic_groups_source']))
        self.assertEqual(text['p1-ethnic_groups_source'][0][1]['href'], 'https://example.org/ethnicity')
        self.assertEqual(text['p2-languages_religions_text'], [['Официальные языки: Official'], ['Местные языки: Local']])

    def test_partial_and_orphan_values_are_not_normalized_or_invented(self):
        record = sample()
        record.update(eth_value_1=62, eth_name_2='Group B', eth_value_2=21, eth_value_3=7,
                      eth_value_6=10, eth_complete_share=93,
                      eth_incomplete_pairs=[{'index': 3, 'name': None, 'value': 7}])
        chart, text = content.build_current_languages_ethnicity(record)
        self.assertEqual(chart['series'][0]['values'], [.62, .21, .1])
        self.assertEqual(chart['sourceIndices'], [1, 2, 6])
        self.assertEqual(text['p1-eth_value_3'], [['']])
        self.assertEqual(record['eth_value_3'], 7)
        self.assertIn('93%', content.visible_text(text['p1-ethnic_groups_source']))
        self.assertIn('7%', content.visible_text(text['p1-ethnic_groups_source']))
        record['eth_name_6'] = None
        chart, _ = content.build_current_languages_ethnicity(record)
        self.assertNotIn('Прочие', chart['categories'])

    def test_religions_sort_complete_pairs_by_source_share(self):
        record = dict(sample(), rel_name_1='меньшая', rel_value_1=5.21,
                      rel_value_2=99, rel_name_3='первая', rel_value_3=60,
                      rel_name_4='равная', rel_value_4=60, rel_name_6='прочие', rel_value_6=8.25)
        text = content.build_current_languages(record)
        self.assertEqual(text['p2-languages_religions_text'][-1],
                         ['Религии: первая 60%, равная 60%, прочие 8,3%, меньшая 5,2%'])

    def test_fraction_units_and_rounding_once(self):
        record = sample()
        record.update(eth_value_1=.853, eth_value_6=.0145, eth_value_unit='fraction')
        chart, text = content.build_current_languages_ethnicity(record)
        self.assertEqual(chart['series'][0]['values'], [.853, .0145])
        self.assertEqual(text['p1-eth_value_1'], [['85,3%']])
        self.assertEqual(text['p1-eth_value_6'], [['1,5%']])

    def test_scoped_merge_preserves_every_other_collection(self):
        current = {'code': 'BRN', 'name': 'Бруней', 'data': {'gdp_2025_imf': 9, 'import_c1': 'Oil', 'el_access': 100,
                   'off_lang_1': 'Old', 'eth_value_1': 999, 'religion': 'Keep'},
                   'text': {'p1-gdp_note': [['Keep']], 'p1-off_lang_1': [['Old']]},
                   'charts': {'p1-gdp_chart': {'keep': 1}, 'p1-import_chart': {'keep': 2}, 'p2-imp_ru_chart': {'keep': 3}, 'p1-ethnic_groups_chart': {'old': 1}},
                   'images': {'map': 'Keep'}, 'tables': {'test': 'Keep'}, 'boxes': {'x': [1]}, 'hidden': ['Keep']}
        before = copy.deepcopy(current)
        fresh = content.languages_ethnicity_content(current, sample())
        result = content.merge_languages_ethnicity(current, fresh)
        self.assertEqual(current, before)
        for section in ('images', 'tables', 'boxes', 'hidden'):
            self.assertEqual(result[section], before[section])
        for key in ('gdp_2025_imf', 'import_c1', 'el_access', 'religion'):
            self.assertEqual(result['data'][key], before['data'][key])
        for key in ('p1-gdp_chart', 'p1-import_chart', 'p2-imp_ru_chart'):
            self.assertEqual(result['charts'][key], before['charts'][key])

    def test_scoped_import_skips_all_other_readers_and_notes(self):
        countries = [{'code': code, 'name': code} for code in reader.COUNTRY_CODES]
        records = {code: sample() for code in reader.COUNTRY_CODES}
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            directory = root / 'countries'
            directory.mkdir()
            listing, notes = root / 'list.json', root / 'notes.json'
            listing.write_text(json.dumps(countries), encoding='utf-8')
            notes.write_text('unchanged', encoding='utf-8')
            for country in countries:
                (directory / (country['code'] + '.json')).write_text(json.dumps({'code': country['code'], 'name': country['name'],
                    'data': {'gdp_2025_imf': 5}, 'text': {'keep': [['Keep']]}, 'charts': {'keep': {'x': 1}},
                    'images': {'map': 'Keep'}}), encoding='utf-8')
            legacy = SimpleNamespace(SOURCE='fixture.xlsx', LIST=str(listing), COUNTRIES_DIR=str(directory), NOTES=str(notes))
            with (patch.object(content, 'table_from_workbook', side_effect=AssertionError('Unrelated Sheet1 reader')),
                  patch.object(content, 'source_content', side_effect=AssertionError('Unrelated builders')),
                  patch.object(reader, 'read_languages_ethnicity', return_value=records)):
                content.run_import(legacy, languages_ethnicity_only=True)
            self.assertEqual(notes.read_text(encoding='utf-8'), 'unchanged')
            for country in countries:
                updated = json.loads((directory / (country['code'] + '.json')).read_text(encoding='utf-8'))
                self.assertEqual(updated['data']['gdp_2025_imf'], 5)
                self.assertEqual(updated['charts']['keep'], {'x': 1})
                self.assertEqual(updated['data']['off_lang_1'], 'Official')
                self.assertEqual(updated['charts']['p1-ethnic_groups_chart']['sourceIndices'], [1, 6])
            before = {path: path.read_bytes() for path in directory.glob('*.json')}
            with (patch.object(reader, 'read_languages_ethnicity', return_value={key: value for key, value in records.items() if key != 'MEX'}),
                  patch.object(content, 'table_from_workbook', side_effect=AssertionError('Unrelated Sheet1 reader'))):
                with self.assertRaisesRegex(ValueError, 'нет строк стран: MEX'):
                    content.run_import(legacy, languages_ethnicity_only=True)
            self.assertEqual(before, {path: path.read_bytes() for path in directory.glob('*.json')})

            import ratings_source
            with (patch.object(reader, 'read_languages_ethnicity', side_effect=AssertionError('Language reader in another scope')),
                  patch.object(ratings_source, 'read_ratings', return_value={code: {'sov_r': 'AA'} for code in reader.COUNTRY_CODES}),
                  patch.object(content, 'source_content', return_value={'data': {'sov_r': 'AA'}, 'text': {}, 'charts': {}})):
                content.run_import(legacy, ratings_only=True)
            self.assertEqual(notes.read_text(encoding='utf-8'), 'unchanged')
            self.assertEqual(json.loads((directory / 'BRN.json').read_text(encoding='utf-8'))['data']['off_lang_1'], 'Official')


if __name__ == '__main__':
    unittest.main()
