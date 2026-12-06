import unittest

from selected_country_content import build_current_health, merge_health


class HealthContentTest(unittest.TestCase):
    def test_decimals_years_units_and_real_zero_are_preserved(self):
        text = build_current_health({'h_spend_sh_gdp': 12.3, 'h_spend_year': '2023',
                                     'h_spend_sh_gdp_rank': 1, 'h_spend_sh_gdp_rank_scope': 17, 'inf_mort': 1.8, 'inf_mort_year': '2010',
                                     'fert_rate': .7, 'fert_rate_year': '2024', 'beds_per_10000': 131.6,
                                     'beds_per_10000_year': '2022', 'basic_sanit': 0, 'basic_sanit_year': 2024})
        self.assertEqual(text['p2-h_spend_sh_gdp'], [['12,3%']])
        self.assertEqual(text['p2-h_spend_sh_gdp_rank'], [['1/17']])
        self.assertEqual(text['p2-inf_mort'], [['1,8']])
        self.assertEqual(text['p2-inf_mort_year'], [['2010 г.']])
        self.assertEqual(text['p2-beds_per_10000'], [['131,6']])
        self.assertEqual(text['p2-basic_sanit'], [['0%']])
        self.assertEqual(text['p1-fert'], [['0,7']])
        self.assertEqual(text['p2-out_pocket_exp'], [['']])
        self.assertEqual(build_current_health({'fert_rate': 1.15})['p2-fert_rate'], [['1,2']])

    def test_scope_preserves_all_other_sections(self):
        current = {'data': {'inf_mort': 47, 'inf_mort_year': 2024, 'pop': 10, 'tourism_source': 'WTTC'},
                   'text': {'p2-inf_mort': [['47 / 54']], 'p2-tourism_note': [['WTTC']]},
                   'charts': {'p2-pop_chart': {'series': [1]}}}
        fresh = {'data': {'inf_mort': 1.8, 'inf_mort_year': 2010, 'health_source_sheet': 'health'},
                 'text': {'p2-inf_mort': [['1,8']]}}
        result = merge_health(current, fresh)
        self.assertEqual(result['data']['pop'], 10)
        self.assertEqual(result['data']['inf_mort_year'], 2010)
        self.assertEqual(result['charts'], current['charts'])
        self.assertEqual(result['text']['p2-tourism_note'], [['WTTC']])
        self.assertEqual(current['data']['inf_mort'], 47)


if __name__ == '__main__':
    unittest.main()
