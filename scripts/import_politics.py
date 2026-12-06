"""Scoped policy-only import; preview is the default and Excel is never changed."""
import argparse
from copy import deepcopy
import hashlib
import json
from pathlib import Path
from politics_source import read_sheet1_politics
from politics_content import merge_politics, policy_key, policy_text_key


def non_policy(current):
    result = deepcopy(current)
    result['data'] = {key: value for key, value in result.get('data', {}).items() if not policy_key(key)}
    result['text'] = {key: value for key, value in result.get('text', {}).items() if not policy_text_key(key)}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path)
    parser.add_argument('--project-root', type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--only', help='comma-separated ISO3 codes')
    parser.add_argument('--audit-out', type=Path, required=True)
    parser.add_argument('--backup-dir', type=Path)
    args = parser.parse_args()
    project = args.project_root.resolve()
    source = (args.source or project / 'data.xlsx').resolve()
    records, audit = read_sheet1_politics(source)
    only = set(args.only.upper().split(',')) if args.only else None
    listing = json.loads((project / 'src/data/countries/list.json').read_text(encoding='utf-8'))
    changes = []
    for entry in listing:
        code = entry['code']
        if (only and code not in only) or code not in records:
            continue
        path = project / f'src/data/countries/{code}.json'
        before_bytes = path.read_bytes()
        current = json.loads(before_bytes)
        result = merge_politics(current, records[code])
        assert non_policy(current) == non_policy(result), f'Unexpected change outside policy: {code}'
        assert current.get('charts') == result.get('charts'), f'Chart changed during policy-only import: {code}'
        changed = {collection: sorted(key for key in current.get(collection, {}).keys() | result.get(collection, {}).keys()
                                     if current.get(collection, {}).get(key) != result.get(collection, {}).get(key))
                   for collection in ('data', 'text')}
        assert all(policy_key(key) for key in changed['data'])
        assert all(policy_text_key(key) for key in changed['text'])
        before_hash = hashlib.sha256(before_bytes).hexdigest()
        if args.apply and any(changed.values()):
            assert hashlib.sha256(path.read_bytes()).hexdigest() == before_hash, f'Concurrent country edit: {code}; retry'
            if args.backup_dir:
                args.backup_dir.mkdir(parents=True, exist_ok=True)
                (args.backup_dir / f'{code}.json').write_bytes(before_bytes)
            path.write_text(json.dumps(result, ensure_ascii=False, indent=1, allow_nan=False) + '\n', encoding='utf-8')
        changes.append({'code': code, 'leader': records[code].get('pol_leader'), 'post': records[code].get('pol_post'),
                        'date': records[code].get('pol_post_date'), 'changed': changed,
                        'beforeSha256': before_hash, 'otherSectionsExact': True, 'allChartsExact': True})
    assert hashlib.sha256(source.read_bytes()).hexdigest() == audit['sha256'], 'Workbook changed during import'
    missing = [entry['code'] for entry in listing if entry['code'] not in records
               and (only is None or entry['code'] in only)]
    audit.update({'preview': not args.apply, 'scope': 'policy only', 'changes': changes, 'missing': missing})
    args.audit_out.parent.mkdir(parents=True, exist_ok=True)
    args.audit_out.write_text(json.dumps(audit, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps({'preview': not args.apply, 'countries': len(changes), 'sourceUnchanged': True,
                      'otherSectionsExact': True, 'allChartsExact': True, 'audit': str(args.audit_out)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
