"""Keep the authored off-slide tourism KPI captions and bind their real years."""
import copy
import re


def plain(element):
    return ''.join(run.get('t', '') for paragraph in element.get('text', {}).get('paragraphs', [])
                   for run in paragraph.get('runs', []))


def augmentTemplate3TourismLayout(layout):
    result = copy.deepcopy(layout)
    for page in result.get('sheets', []):
        elements = page.get('elements', [])
        for metric in ('tour_dir_gdp', 'tour_dir_empl'):
            fields = [element for element in elements if element.get('name') == metric and element.get('groupPath')]
            for field in fields:
                path = field['groupPath']
                siblings = [element for element in elements if element.get('groupPath') == path and element.get('text')]
                for element in siblings:
                    if element is field:
                        continue
                    text = plain(element)
                    if re.fullmatch(r'\s*20\s*\d\s*\d\s*г\.?\s*', text):
                        element.update(semanticName=metric + '_year', semanticCanonicalId='p2-' + metric + '_year')
                    elif text.strip():
                        element.update(semanticName=metric + '_caption', keepAuthoredLabel=True,
                                       referenceStructural=True, structural=True)
    return result
