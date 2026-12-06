"""Scoped debt import; Excel is read-only and preview is the default."""
import argparse
import hashlib
import json
from pathlib import Path
from debt_source import read_debt
from debt_content import merge_debt, non_debt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path)
    parser.add_argument('--project-root', type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--audit-out', type=Path, required=True)
    parser.add_argument('--backup-dir', type=Path)
    parser.add_argument('--only', help='Comma-separated ISO3 codes to refresh')
    args = parser.parse_args()
    root = args.project_root.resolve()
    source = (args.source or root / 'data.xlsx').resolve()
    listing = json.loads((root / 'src/data/countries/list.json').read_text(encoding='utf-8'))
    available = {entry['code'] for entry in listing}
    selected = {code.strip().upper() for code in args.only.split(',')} if args.only is not None else available
    if selected - available:
        parser.error('Countries absent from the dashboard: ' + ', '.join(sorted(selected - available)))
    records, audit = read_debt(source, only=[entry['code'] for entry in listing if entry['code'] in selected])
    rows = []
    for entry in listing:
        code = entry['code']
        if code not in selected:
            continue
        path = root / f'src/data/countries/{code}.json'
        before_bytes = path.read_bytes()
        current = json.loads(before_bytes)
        result = merge_debt(current, records[code])
        assert non_debt(current) == non_debt(result), f'Unexpected non-debt change: {code}'
        before_hash = hashlib.sha256(before_bytes).hexdigest()
        if args.apply:
            assert hashlib.sha256(path.read_bytes()).hexdigest() == before_hash, f'Concurrent JSON edit: {code}'
            if args.backup_dir:
                args.backup_dir.mkdir(parents=True, exist_ok=True)
                (args.backup_dir / f'{code}.json').write_bytes(before_bytes)
            path.write_text(json.dumps(result, ensure_ascii=False, indent=1, allow_nan=False) + '\n', encoding='utf-8')
        rows.append({'code': code, 'status': records[code]['debt_status'],
                     'totalPercentGDP': records[code]['ppg_debt_to_gdp_pct'],
                     'chartNodes': len(result.get('charts', {}).get('p1-debt_treemap', {}).get('nodes', [])),
                     'caption': result['text']['p1-debt_caption'], 'otherSectionsExact': True,
                     'beforeSha256': before_hash})
    assert hashlib.sha256(source.read_bytes()).hexdigest() == audit['sha256'], 'Source workbook changed'
    audit.update({'preview': not args.apply, 'countries': rows})
    args.audit_out.parent.mkdir(parents=True, exist_ok=True)
    args.audit_out.write_text(json.dumps(audit, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps({'preview': not args.apply, 'countries': len(rows),
                      'positiveCharts': sum(row['chartNodes'] > 0 for row in rows),
                      'sourceUnchanged': True, 'otherSectionsExact': True, 'audit': str(args.audit_out)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
