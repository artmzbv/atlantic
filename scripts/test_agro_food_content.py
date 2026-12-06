from copy import deepcopy
import json
import math
from pathlib import Path
import unittest
from agro_food_content import agro_axis, build_agro, build_food, merge_agro_food, merge_tourism_available
from agro_food_source import AGRO_FIELDS, AGRO_NAMES, FOOD_NAMES, FOOD_VALUES, number


class AgroFoodTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        layout = json.loads((Path(__file__).resolve().parent.parent / 'src/data/templates/template_1/layout.json').read_text(encoding='utf-8'))
        cls.styles = {e['name']: e['chart'] for s in layout['sheets'] for e in s['elements'] if e['name'] in ('agro_chart', 'food_chart')}

    def test_agro_axis_has_four_to_six_ticks_and_matches_native_headroom(self):
        for maximum, minimum in [(240, -6.7025182), (1232, -4.315), (43.86, 0), (1.2, -.1)]:
            axis = agro_axis(maximum, minimum)
            step = axis['valUnit']
            span = maximum - minimum
            self.assertEqual(axis['valMin'], math.floor((minimum - .05 * span if minimum < 0 else 0) / step) * step)
            self.assertEqual(axis['valMax'], math.ceil((maximum + .05 * span) / step) * step)
            count = round((axis['valMax'] - axis['valMin']) / step) + 1
            self.assertTrue(4 <= count <= 6)
            self.assertGreater(axis['valMax'], maximum)
            self.assertLessEqual(axis['valMin'], minimum)
        self.assertEqual(agro_axis(240, -6.7025182), {'valUnit': 100, 'valMin': -100, 'valMax': 300})

    def test_signed_stocks_tonne_conversion_and_small_exports_remain_exact(self):
        record = {field: None for field in (*AGRO_FIELDS, *AGRO_NAMES)}
        record.update({'agro_data_available': True, 'agro_year': 2023, 'top_1_production_name': 'Rice',
                       'top_1_production_value': 1000000, 'top_1_processed_value': 500000,
                       'top_1_import_value': 200000, 'top_1_export_value': 517.45, 'top_1_stock_value': -100000,
                       'others_production_value': 0})
        before = deepcopy(record)
        chart, text = build_agro(record, self.styles['agro_chart'])
        self.assertEqual(record, before)
        self.assertEqual(len(chart['series']), 6)
        self.assertEqual(len(chart['categories']), 10)
        self.assertIn(-.1, chart['series'][4]['values'])
        self.assertIn(517.45 / 1000000, chart['series'][2]['values'])
        self.assertLess(chart['valMin'], -.1)
        self.assertEqual(text['p1-top_1_production_name'], [['Рис']])

    def test_food_preserves_six_products_world_and_exact_values(self):
        record = dict(zip(FOOD_NAMES, ['Рис', 'Мясо', 'Сахар', 'Овощи', 'Кукуруза', 'Прочее']))
        record.update(dict(zip(FOOD_VALUES, [1326.12, 220.76, 210.69, 135.47, 132.49, 1060.5000000000002])))
        record.update({'food_data_available': True, 'food_world_total': 3016, 'food_country_total': 3086.03, 'food_year': 2023})
        chart, text = build_food(record, 'Вьетнам', self.styles['food_chart'])
        self.assertEqual(chart['categories'], ['Мир', 'Вьетнам'])
        self.assertEqual(len(chart['series']), 7)
        self.assertEqual(chart['series'][0]['values'], [None, 1060.5000000000002])
        self.assertEqual(chart['series'][-1]['values'], [3016, None])
        self.assertAlmostEqual(sum(s['values'][1] or 0 for s in chart['series']), 3086.03)
        self.assertEqual(text['p2-food_world_total'], [['3 016']])

    def test_blank_country_section_clears_only_its_stale_chart(self):
        current = {'name': 'Бруней', 'data': {'gdp_2026_wb': 1.2, 'agro_old': 1}, 'text': {'p1-agro_info': [['Гана']], 'p1-title': [['Бруней']]},
                   'charts': {'p1-agro_chart': {'stale': True}, 'p1-gdp_chart': {'series': [1]}}}
        result = merge_agro_food(current, {'agro': {'agro_data_available': False}}, self.styles)
        self.assertNotIn('p1-agro_chart', result['charts'])
        self.assertEqual(result['charts']['p1-gdp_chart'], current['charts']['p1-gdp_chart'])
        self.assertEqual(result['data']['gdp_2026_wb'], 1.2)
        self.assertEqual(result['text']['p1-title'], [['Бруней']])

    def test_partial_tourism_keeps_arrivals_and_missing_metrics(self):
        current = {'data': {'total_visitors_mln': 18.5, 'tour_dir_empl': .031, 'gdp_2027_wb': 4},
                   'text': {'p2-total_visitors_mln': [['18,5 млн']], 'p2-tour_dir_empl': [['3,1%']]},
                   'charts': {'p2-inbound_arrivals_chart': {'exact': True}, 'p1-gdp_chart': {'exact': True}},
                   'tables': {'news': {'value': 'unchanged'}}}
        before = deepcopy(current)
        result = merge_tourism_available(current, {'total_visitors_mln': None, 'tour_dir_gdp': .019, 'tour_dir_gdp_year': 2025, 'tour_dir_empl': None})
        self.assertEqual(current, before)
        self.assertEqual(result['data']['total_visitors_mln'], 18.5)
        self.assertEqual(result['text']['p2-total_visitors_mln'], [['18,5 млн']])
        self.assertEqual(result['text']['p2-tour_dir_gdp'], [['1,9%']])
        self.assertEqual(result['text']['p2-tour_dir_empl'], [['3,1%']])
        self.assertEqual(result['charts'], current['charts'])
        self.assertEqual(result['tables'], current['tables'])

    def test_source_zero_negative_and_missing_are_distinct(self):
        self.assertEqual(number(0), 0)
        self.assertIsNone(number(None))
        self.assertEqual(number(-6702518.2, signed=True), -6702518.2)
        with self.assertRaises(ValueError):
            number(-1)


if __name__ == '__main__':
    unittest.main()
