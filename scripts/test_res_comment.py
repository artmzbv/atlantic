import unittest

from import_gdp import build_res_comment, RES_COMMENT_ID, RES_STAR_ID


class ResCommentTest(unittest.TestCase):
    def test_empty_comment_hides_both_elements(self):
        for value in (None, '', '   ', '#N/A'):
            text, hidden = build_res_comment({'res_comment': value})
            self.assertEqual(set(hidden), {RES_COMMENT_ID, RES_STAR_ID})
            self.assertEqual(text[RES_COMMENT_ID], [['']])
            self.assertEqual(text[RES_STAR_ID], [['']])

    def test_comment_shows_template_star_and_exact_text(self):
        text, hidden = build_res_comment({'res_comment': '* Примечание\nВторая строка'})
        self.assertEqual(hidden, [])
        self.assertEqual(text[RES_STAR_ID], [['*']])
        self.assertEqual(text[RES_COMMENT_ID], [['* Примечание'], ['Вторая строка']])


if __name__ == '__main__':
    unittest.main()
