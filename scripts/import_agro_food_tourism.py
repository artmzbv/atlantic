"""Scoped agro/food and available-only tourism import; source Excel is read-only."""
import argparse
import hashlib
import json
from pathlib import Path
from agro_food_source import read_agro_food
from agro_food_content import merge_agro_food, merge_tourism_available
from tourism_source import _read_tourism


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path)
    parser.add_argument('--project-root', type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument('--only', help='ISO3 codes separated by commas')
    scope = parser.add_mutually_exclusive_group()
    scope.add_argument('--agro-food-only', action='store_true')
    scope.add_argument('--tourism-partial-only', action='store_true')
    parser.add_argument('--preview', action='store_true', help='write audit only, leave country JSON unchanged')
    parser.add_argument('--audit-out', type=Path, required=True)
    args = parser.parse_args()
    project = args.project_root.resolve()
    source = (args.source or project / 'data.xlsx').resolve()
    before_source = hashlib.sha256(source.read_bytes()).hexdigest()
    records, source_audit = ({}, {}) if args.tourism_partial_only else read_agro_food(source)
    tourism, tourism_audit = ({}, {}) if args.agro_food_only else _read_tourism(source)
    layout = json.loads((project / 'src/data/templates/template_1/layout.json').read_text(encoding='utf-8'))
    styles = {element['name']: element['chart'] for sheet in layout['sheets'] for element in sheet['elements']
              if element['name'] in ('agro_chart', 'food_chart')}
    countries = json.loads((project / 'src/data/countries/list.json').read_text(encoding='utf-8'))
    only = set(args.only.upper().split(',')) if args.only else None
    changes = []
    for country in countries:
        code = country['code']
        if only and code not in only:
            continue
        path = project / f'src/data/countries/{code}.json'
        current = json.loads(path.read_text(encoding='utf-8'))
        result = current
        if not args.tourism_partial_only:
            result = merge_agro_food(result, {section: values.get(code) for section, values in records.items()}, styles)
        if not args.agro_food_only:
            result = merge_tourism_available(result, tourism.get(code))
        changed = {collection: sorted(key for key in current.get(collection, {}).keys() | result.get(collection, {}).keys()
                                      if current.get(collection, {}).get(key) != result.get(collection, {}).get(key))
                   for collection in ('data', 'text', 'charts', 'images', 'tables', 'boxes', 'hidden')
                   if isinstance(current.get(collection, {}), dict) and isinstance(result.get(collection, {}), dict)}
        assert all(not changed.get(key) for key in ('images', 'tables', 'boxes'))
        preserved_forecast = {key: value for key, value in current['data'].items() if key.startswith('gdp_forecast_') or key.startswith(('gdp_2026', 'gdp_2027'))}
        assert all(result['data'].get(key) == value for key, value in preserved_forecast.items())
        row = {'code': code, 'changed': changed, 'tourismBlankFieldsPreserved': [key for key, value in (tourism.get(code) or {}).items() if value is None and key in current['data']],
               'canonicalAgro': result.get('charts', {}).get('p1-agro_chart'), 'canonicalFood': result.get('charts', {}).get('p2-food_chart'),
               'preservedForecastFields': preserved_forecast}
        changes.append(row)
        if not args.preview:
            path.write_text(json.dumps(result, ensure_ascii=False, indent=1, allow_nan=False) + '\n', encoding='utf-8')
    after_source = hashlib.sha256(source.read_bytes()).hexdigest()
    assert before_source == after_source, 'Source workbook changed during scoped import'
    audit = {'source': str(source), 'sha256': before_source, 'workbookUnchanged': True, 'preview': args.preview,
             'agroFoodSource': source_audit, 'tourismSource': tourism_audit, 'countries': changes}
    args.audit_out.parent.mkdir(parents=True, exist_ok=True)
    args.audit_out.write_text(json.dumps(audit, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps({'countries': len(changes), 'preview': args.preview, 'agroCountries': sum(bool(row['canonicalAgro']) for row in changes),
                      'foodCountries': sum(bool(row['canonicalFood']) for row in changes), 'sourceUnchanged': True, 'audit': str(args.audit_out)}))


if __name__ == '__main__':
    main()
