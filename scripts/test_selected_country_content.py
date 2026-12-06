import unittest

from selected_country_content import build_current_gdp, build_current_population, population_subtitle, clean_record, normalize_wb, merge_gdp, merge_energy, build_current_education, merge_education


class SelectedCountryContentTest(unittest.TestCase):
    def test_real_zero_survives_but_excel_errors_and_false_lookup_zeros_do_not(self):
        record = clean_record({'gdp_n': 0, 'res': '#N/A', 'bad': '#REF!',
                               'тыс_км': 0, 'тыс_км_rank': 1,
                               'value_1_processed': 0, 'water_name_ru': 'Алжир'})
        self.assertEqual(record, {'gdp_n': 0})

    def test_gdp_preserves_percentage_points_and_missing_year_gaps(self):
        chart = build_current_gdp({'gdp_2021_imf': -1.6, 'gdp_2022_imf': 1.9,
                                   'gdp_2026_abr': 7, 'gdp_2021_imf_africa': 4.1}, 'Бруней')
        self.assertEqual(chart['series'][0]['values'][:3], [-1.6, 1.9, None])
        self.assertEqual(chart['series'][0]['color'], '#4190CB')
        self.assertEqual(len(chart['series']), 1)
        self.assertIn('Бруней', chart['series'][0]['name'])

    def test_benchmark_and_unconfirmed_forecast_do_not_create_country_series(self):
        self.assertIsNone(build_current_gdp({'gdp_2021_imf_africa': 4.1,
                                            'gdp_2026_abr': 7}, 'Индонезия'))

    def test_gdp_world_uses_only_explicit_world_columns_and_preserves_zero(self):
        chart = build_current_gdp({'gdp_2021_imf': 2.6, 'gdp_2021_imf_world': 6.7,
                                   'gdp_2022_imf_world': 0, 'gdp_2023_imf_africa': 3.4}, 'Вьетнам')
        self.assertEqual([series['name'] for series in chart['series']], ['Вьетнам, МВФ', 'Мир, МВФ'])
        self.assertEqual(chart['series'][1]['values'][:3], [6.7, 0, None])
        self.assertFalse(chart['valAuto'])

    def test_wb_aliases_require_real_source_and_explicit_zero_survives(self):
        self.assertNotIn('gdp_2026_wb', normalize_wb({'gdp_2026_abr': 0}, {2026: None}))
        self.assertEqual(normalize_wb({'gdp_2026_abr': 6.8}, {2026: 6.8})['gdp_2026_wb'], 6.8)
        self.assertEqual(normalize_wb({'gdp_2026_wb': 0, 'gdp_2026_abr': 6.8}, {})['gdp_2026_wb'], 0)
        chart = build_current_gdp({'gdp_2025_imf': 8, 'gdp_2026_wb': 6.8, 'gdp_2027_wb': 7.1}, 'Вьетнам')
        forecast = chart['series'][0]
        self.assertIn('ВБ, июнь 2026', forecast['name'])
        self.assertEqual(forecast['forecastProvider'], 'world-bank')
        self.assertEqual(forecast['values'][:8], [None, None, None, None, 8, 6.8, 7.1, None])

    def test_four_country_forecasts_are_asian_development_bank_september(self):
        for code in ('BRN', 'IDN', 'KOR', 'SGP'):
            forecast = build_current_gdp({'gdp_2025_imf': 1, 'gdp_2026_wb': 1.2,
                                          'gdp_2027_wb': 1.9}, code, code)['series'][0]
            self.assertEqual(forecast['forecastProvider'], 'asian-development-bank')
            self.assertEqual(forecast['forecastEdition'], '2026-09')
            self.assertIn('АБР, сентябрь 2026', forecast['name'])
            self.assertEqual(forecast['values'][5:8], [1.2, 1.9, None])
        forecast = build_current_gdp({'gdp_2026_wb': 6.8, 'gdp_2025_imf': 8}, 'Вьетнам', 'VNM')['series'][0]
        self.assertEqual(forecast['forecastProvider'], 'world-bank')

    def test_gdp_update_preserves_other_sections(self):
        current = {'data': {'pop': 101, 'tour_dir_gdp': 0.1, 'gdp_2026_wb': 2},
                   'text': {'p2-pop_subtitle': [['Население']], 'p1-gdp_note': [['Старый рост']]},
                   'charts': {'p2-pop_chart': {'series': [1]}, 'p1-gdp_chart': {'series': [2]}}}
        fresh = {'data': {'pop': 999, 'tour_dir_gdp': 0.9, 'gdp_2026_wb': 6.8},
                 'text': {'p1-gdp_note': [['Новый рост']]}, 'charts': {'p1-gdp_chart': {'series': [3]}}}
        result = merge_gdp(current, fresh)
        self.assertEqual(result['data']['pop'], 101)
        self.assertEqual(result['data']['tour_dir_gdp'], 0.1)
        self.assertEqual(result['data']['gdp_2026_wb'], 6.8)
        self.assertEqual(result['charts']['p2-pop_chart'], current['charts']['p2-pop_chart'])
        self.assertEqual(result['text']['p2-pop_subtitle'], [['Население']])

    def test_energy_update_preserves_gdp_population_and_unrelated_raw_fields(self):
        current = {'data': {'gdp_2026_wb': 6.8, 'pop': 101, 'Газ': 0.5, 'el_text': 'Старый текст'},
                   'text': {'p1-gdp_note': [['ВБ']], 'p2-pop_subtitle': [['Население']], 'p1-el_text': [['Старый']]},
                   'charts': {'p1-gdp_chart': {'series': [1]}, 'p2-pop_chart': {'series': [2]}, 'p1-generation_chart': {'series': [3]}}}
        fresh = {'data': {'gdp_2026_wb': 0, 'pop': 999, 'Газ': 0.3, 'Уголь': 0.7},
                 'text': {'p1-generation_title': [['Газ и уголь']]}, 'charts': {'p1-generation_chart': {'series': [4]}}}
        result = merge_energy(current, fresh)
        self.assertEqual(result['data']['gdp_2026_wb'], 6.8)
        self.assertEqual(result['data']['pop'], 101)
        self.assertEqual(result['data']['Газ'], 0.3)
        self.assertNotIn('el_text', result['data'])
        self.assertNotIn('p1-el_text', result['text'])
        self.assertEqual(result['charts']['p1-gdp_chart'], current['charts']['p1-gdp_chart'])
        self.assertEqual(result['charts']['p2-pop_chart'], current['charts']['p2-pop_chart'])
        self.assertEqual(result['text']['p2-pop_subtitle'], [['Население']])

    def test_education_keeps_percent_units_precise_spending_and_years(self):
        text = build_current_education({'school_enrollment_primary': 106, 'school_enrollment_primary_year': 2024,
                                       'school_enrollment_secondary': 92, 'school_enrollment_secondary_year': 2012,
                                       'gov_exp_on_edu_%_gdp': 4.4, 'gov_exp_on_edu_%_gdp_year': 2016,
                                       'education_benchmark_scope': 'world', 'primary_world': 102, 'primary_world_year': 2024,
                                       'edu_source': 'ЮНЕСКО'})
        self.assertEqual(text['p2-school_enrollment_primary'], [['106%']])
        self.assertEqual(text['p2-school_enrollment_secondary_year'], [['2012 г.']])
        self.assertEqual(text['p2-gov_exp_on_edu_%_gdp'], [['4,4% ВВП']])
        self.assertEqual(text['p2-primary_sub_saharan_africa'], [['102%']])
        self.assertEqual(text['p2-TextBox 3843'], [['Мир, 2024 г.']])
        self.assertEqual(text['p2-edu_source'], [['Источник: ЮНЕСКО']])

    def test_education_keeps_gross_enrollment_above_100_and_clears_false_zero(self):
        text = build_current_education({'school_enrollment_tertiary': 112, 'school_enrollment_tertiary_year': 2024})
        self.assertEqual(text['p2-edu_subtitle'], [['Валовой коэффициент охвата*']])
        self.assertEqual(text['p2-school_enrollment_tertiary'], [['112%']])
        text = build_current_education({'school_enrollment_tertiary': 0, 'school_enrollment_tertiary_year': 0})
        self.assertEqual(text['p2-school_enrollment_tertiary'], [['']])
        self.assertEqual(text['p2-school_enrollment_tertiary_year'], [['']])

    def test_education_scope_keeps_other_sections(self):
        current = {'data': {'Газ': 0.3, 'gdp_2026_wb': 6.8, 'school_enrollment_primary': 99},
                   'text': {'p1-gdp_note': [['ВБ']], 'p1-generation_title': [['Газ']], 'p2-school_enrollment_primary': [['99%']]},
                   'charts': {'p1-generation_chart': {'series': [1]}, 'p1-gdp_chart': {'series': [2]}}}
        fresh = {'data': {'Газ': 0.9, 'gdp_2026_wb': 0, 'school_enrollment_primary': 106, 'primary_world': 102},
                 'text': {'p2-school_enrollment_primary': [['106%']]}}
        result = merge_education(current, fresh)
        self.assertEqual(result['data']['Газ'], 0.3)
        self.assertEqual(result['data']['gdp_2026_wb'], 6.8)
        self.assertEqual(result['data']['school_enrollment_primary'], 106)
        self.assertEqual(result['charts'], current['charts'])
        self.assertEqual(result['text']['p1-gdp_note'], [['ВБ']])

    def test_population_preserves_thousands_and_keeps_age_in_years(self):
        record = {f'{group}_{year}': value for year in ('2000', '2025', '2050')
                  for group, value in [('pop_0-15', 96.185), ('pop_15-59', 317.161),
                                       ('pop_60+', 52.987), ('median', 32.71)]}
        chart = build_current_population(record)
        self.assertAlmostEqual(sum(series['values'][1] for series in chart['series'][:3]), 466.333)
        self.assertEqual(chart['series'][3]['values'], [32.71] * 3)
        self.assertEqual(chart['series'][3]['axis'], 'secondary')
        self.assertEqual(population_subtitle(chart), 'Численность и возрастная структура')
        self.assertTrue(chart['valAuto'])

    def test_population_missing_is_distinct_from_real_zero(self):
        record = {f'{group}_2025': 0 for group in ('pop_0-15', 'pop_15-59', 'pop_60+')}
        chart = build_current_population(record)
        self.assertEqual(chart['series'][0]['values'], [None, 0, None])
        self.assertEqual(chart['series'][3]['values'], [None, None, None])
        self.assertIsNone(build_current_population({}))


if __name__ == '__main__':
    unittest.main()
