import unittest
from types import SimpleNamespace

from fdi_stock_source import percentage_columns


class FdiStockSourceTest(unittest.TestCase):
    def test_reads_inward_percent_of_gdp_with_legacy_headers(self):
        headings = (
            'Economy_Label',
            '2023_Percentage_of_Gross_Domestic_Product_Value',
            'FDI_stock_GDP_%_2024',
            'inward_FDI_stock_GDP_%_2025',
            'outward_FDI_stock_GDP_%_2026',
            'inward_FDI_stock_world_%_2026',
        )
        columns = percentage_columns([SimpleNamespace(value=value) for value in headings])
        self.assertEqual(columns, [(year, index, headings[index]) for index, year in enumerate(range(2023, 2026), 1)])

