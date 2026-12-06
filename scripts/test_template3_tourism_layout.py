import copy
import importlib.util
import sys
import unittest
from pathlib import Path

ROOT = Path(r'C:\Users\artem\Desktop\atlantic')
STAGE = ROOT
sys.path.insert(0, str(ROOT / 'scripts'))
from pptx import Presentation


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


extract = load('group_extract_layout', STAGE / 'scripts/extract_layout.py')
tourism = load('group_tourism_layout', STAGE / 'scripts/template3_tourism_layout.py')


class ParkedTourismTest(unittest.TestCase):
    def test_both_native_groups_keep_six_children_and_source_styles(self):
        presentation = Presentation(str(ROOT / 'template_3.pptx'))
        slide = presentation.slides[2]
        colors, fonts = extract.parse_theme(presentation)
        ctx = {'colors': colors, 'fonts': fonts, 'seen': set(), 'sheet_w': presentation.slide_width,
               'sheet_h': presentation.slide_height, 'ids': {}, 'group_parents': {}, 'skip_images': True}
        elements = extract.walk(list(slide.shapes._spTree), slide, ctx, prefix='p3-')
        selected = [element for element in elements if element.get('group') in ('Group 19', 'Group 20')]
        self.assertEqual(len(selected), 6)
        source = {'sheets': [{'index': 3, 'elements': selected}]}
        before = copy.deepcopy(source)
        result = tourism.augmentTemplate3TourismLayout(source)
        self.assertEqual(source, before)
        actual = result['sheets'][0]['elements']
        aliases = {element.get('semanticName'): element for element in actual if element.get('semanticName')}
        self.assertEqual(set(aliases), {'tour_dir_gdp_caption', 'tour_dir_gdp_year',
                                       'tour_dir_empl_caption', 'tour_dir_empl_year'})
        for original, updated in zip(selected, actual):
            self.assertEqual(original['name'], updated['name'])
            self.assertEqual(original['box'], updated['box'])
            self.assertEqual(original['text'], updated['text'])
            self.assertGreater(updated['box'][0], presentation.slide_width / 9525)
        for name in ('tour_dir_gdp_caption', 'tour_dir_empl_caption'):
            self.assertTrue(aliases[name]['referenceStructural'])
        for name in ('tour_dir_gdp_year', 'tour_dir_empl_year'):
            self.assertEqual(aliases[name]['semanticCanonicalId'], 'p2-' + name)


if __name__ == '__main__':
    unittest.main()
