import types
import unittest

from selected_country_content import build_current_tourism, merge_tourism


class TourismContentTest(unittest.TestCase):
    def test_source_shares_and_unknown_year_survive_without_sample_kpis(self):
        legacy = types.SimpleNamespace(TOURISM_KPI={
            field: {'value': field, 'year': field + '_year', 'average': field + '_average',
                    'caption': field + '_caption'} for field in ('tour_dir_gdp', 'tour_dir_empl')})
        record = {'inbound_arrivals_country_1': 'Китай', 'inbound_arrivals_country_1_percent': .52,
                  'inbound_arrivals_country_rest': 'Прочие', 'inbound_arrivals_country_rest_percent': .5,
                  'tourism_source': 'WTTC'}
        chart, text = build_current_tourism(record, legacy)
        self.assertEqual(chart['series'][0]['values'], [.52, .5])
        self.assertEqual(chart['nativeTitle'], 'Въездные прибытия, доля в %')
        self.assertNotIn('2025', str(text))
        self.assertEqual(text['tour_dir_gdp'], [['']])
        self.assertEqual(text['p2-total_visitors_mln'], [['']])
        self.assertIn('округления', str(text['p2-tourism_note']))

    def test_scoped_update_replaces_stale_tourism_and_preserves_other_sections(self):
        current = {'data': {'tour_dir_gdp': 0, 'total_visitors_mln': 0, 'gdp_2026_wb': 5,
                            'tourism_ru_arrivals': 1300000},
                   'text': {'p2-tour_dir_gdp': [['0%']], 'p1-gdp_note': [['Рост']]},
                   'charts': {'p2-pop_chart': {'series': [1]}, 'p2-inbound_arrivals_chart': {'old': True}}}
        fresh = {'data': {'tourism_source': 'WTTC'}, 'text': {'p2-tourism_note': [['Источник: WTTC.']]},
                 'charts': {'p2-inbound_arrivals_chart': {'categories': ['Китай']}}}
        result = merge_tourism(current, fresh)
        self.assertEqual(result['data'], {'gdp_2026_wb': 5, 'tourism_source': 'WTTC',
                                          'tourism_ru_arrivals': 1300000})
        self.assertEqual(result['text']['p1-gdp_note'], [['Рост']])
        self.assertNotIn('p2-tour_dir_gdp', result['text'])
        self.assertEqual(result['charts']['p2-pop_chart'], {'series': [1]})
        self.assertEqual(current['data']['tour_dir_gdp'], 0)


if __name__ == '__main__':
    unittest.main()
