import importlib.util
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest

from lxml import etree

sys.path.insert(0, 'C:/Users/artem/Desktop/atlantic/scripts')
spec = importlib.util.spec_from_file_location('theme_override_extract_layout', Path(__file__).with_name('extract_layout.py'))
layout = importlib.util.module_from_spec(spec)
spec.loader.exec_module(layout)
A, C, CX = layout.A, layout.C, layout.CX
OVERRIDE = f'''<a:themeOverride xmlns:a="{A}"><a:clrScheme name="Source"><a:dk1><a:srgbClr val="102030"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FAFBFC"/></a:lt1><a:accent1><a:srgbClr val="123456"/></a:accent1></a:clrScheme><a:fontScheme name="Source"><a:majorFont><a:latin typeface="Arial"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/></a:minorFont></a:fontScheme></a:themeOverride>'''.encode()


def part(xml, override=True):
    relation = SimpleNamespace(reltype='http://schemas.openxmlformats.org/officeDocument/2006/relationships/themeOverride',
                               is_external=False, target_part=SimpleNamespace(blob=OVERRIDE))
    return SimpleNamespace(_element=etree.fromstring(xml.encode()), rels={'rId1': relation} if override else {})


class ChartThemeOverrideTest(unittest.TestCase):
    def test_local_palette_fonts_and_aliases_do_not_mutate_global_theme(self):
        colors, fonts = {'accent1': '#ABCDEF', 'dk1': '#000000', 'lt1': '#FFFFFF', 'tx1': '#000000'}, {'major': 'Aptos', 'minor': 'Aptos'}
        effective_colors, effective_fonts = layout.theme_for_chart(part('<root/>'), colors, fonts)
        self.assertEqual(effective_colors['accent1'], '#123456')
        self.assertEqual(effective_colors['tx1'], '#102030')
        self.assertEqual(effective_colors['bg1'], '#FAFBFC')
        self.assertEqual(effective_fonts, {'major': 'Arial', 'minor': 'Arial'})
        self.assertEqual(colors['accent1'], '#ABCDEF')
        self.assertEqual(fonts['minor'], 'Aptos')
        self.assertEqual(layout.theme_for_chart(part('<root/>', False), colors, fonts), (colors, fonts))

    def test_classic_series_uses_local_theme_color(self):
        xml = f'<c:chartSpace xmlns:c="{C}" xmlns:a="{A}"><c:chart><c:plotArea><c:barChart><c:barDir val="bar"/><c:ser><c:spPr><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></c:spPr></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>'
        chart = layout.chart_of(part(xml), {'accent1': '#ABCDEF'}, {'minor': 'Aptos'})
        self.assertEqual(chart['series'][0]['color'], '#123456')
        plain = layout.chart_of(part(xml, False), {'accent1': '#ABCDEF'}, {'minor': 'Aptos'})
        self.assertEqual(plain['series'][0]['color'], '#ABCDEF')

    def test_chartex_points_use_local_theme_color(self):
        xml = f'<cx:chartSpace xmlns:cx="{CX}" xmlns:a="{A}"><cx:chartData><cx:data><cx:strDim><cx:lvl><cx:pt idx="0">Sector</cx:pt></cx:lvl></cx:strDim><cx:numDim><cx:lvl><cx:pt idx="0">0.5</cx:pt></cx:lvl></cx:numDim></cx:data></cx:chartData><cx:chart><cx:series><cx:layoutId val="treemap"/><cx:dataPt idx="0"><cx:spPr><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></cx:spPr></cx:dataPt></cx:series></cx:chart></cx:chartSpace>'
        chart = layout.chartex_of(part(xml), {'accent1': '#ABCDEF'})
        self.assertEqual(chart['nodes'][0]['color'], '#123456')


if __name__ == '__main__':
    unittest.main()
