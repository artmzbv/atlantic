"""Import only requested internet/data-center metrics; Excel is read-only, preview is default."""
import argparse
import hashlib
import json
from pathlib import Path
from digital_metrics_source import read_sheet1_digital_metrics
from digital_metrics_content import merge_digital_metrics, non_digital_metrics


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path)
    parser.add_argument('--project-root', type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--audit-out', type=Path, required=True)
    parser.add_argument('--backup-dir', type=Path)
    parser.add_argument('--skip-price', action='store_true', help='сохранить ранее опубликованные цены')
    args = parser.parse_args()
    root = args.project_root.resolve()
    source = (args.source or root / 'data.xlsx').resolve()
    records, audit = read_sheet1_digital_metrics(source, include_price=not args.skip_price)
    listing = json.loads((root / 'src/data/countries/list.json').read_text(encoding='utf-8'))
    missing = {entry['code'] for entry in listing} - records.keys()
    if missing:
        raise ValueError('В Sheet1 отсутствуют страны: ' + ', '.join(sorted(missing)))
    rows = []
    for entry in listing:
        code = entry['code']
        path = root / f'src/data/countries/{code}.json'
        before_bytes = path.read_bytes()
        current = json.loads(before_bytes)
        result = merge_digital_metrics(current, records[code])
        assert non_digital_metrics(current) == non_digital_metrics(result), f'Unexpected other-metric change: {code}'
        assert current['charts'] == result['charts'], f'Unexpected chart change: {code}'
        before_hash = hashlib.sha256(before_bytes).hexdigest()
        if args.apply:
            assert hashlib.sha256(path.read_bytes()).hexdigest() == before_hash, f'Concurrent JSON edit: {code}'
            if args.backup_dir:
                args.backup_dir.mkdir(parents=True, exist_ok=True)
                (args.backup_dir / f'{code}.json').write_bytes(before_bytes)
            path.write_text(json.dumps(result, ensure_ascii=False, indent=1, allow_nan=False) + '\n', encoding='utf-8')
        rows.append({'code': code, 'internet': records[code]['ind_internet'], 'year': records[code]['ind_internet_year'],
                     'dataCenters': records[code]['data_centers'], 'otherSectionsExact': True, 'allChartsExact': True})
    assert hashlib.sha256(source.read_bytes()).hexdigest() == audit['sha256'], 'Source workbook changed'
    audit.update({'preview': not args.apply, 'countries': rows})
    args.audit_out.parent.mkdir(parents=True, exist_ok=True)
    args.audit_out.write_text(json.dumps(audit, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps({'preview': not args.apply, 'countries': len(rows), 'sourceUnchanged': True,
                      'otherSectionsExact': True, 'allChartsExact': True, 'audit': str(args.audit_out)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
