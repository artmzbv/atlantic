"""Read current tourism source links and update only the three requested annotations."""
import argparse
import hashlib
import json
from pathlib import Path
from source_annotations import annotation_fields, merge_annotations, non_annotations, DATA_KEYS, TEXT_KEYS
from tourism_source import _read_tourism


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project-root', type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument('--source', type=Path)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--audit-out', type=Path, required=True)
    parser.add_argument('--backup-dir', type=Path)
    args = parser.parse_args()
    project = args.project_root.resolve()
    source = (args.source or project / 'data.xlsx').resolve()
    source_hash = hashlib.sha256(source.read_bytes()).hexdigest()
    tourism, source_audit = _read_tourism(source)
    listing = json.loads((project / 'src/data/countries/list.json').read_text(encoding='utf-8'))
    rows = []
    for country in listing:
        code = country['code']
        if tourism.get(code) is None:
            raise ValueError(f'Missing direct tourism source row for {code}; no annotation import was applied')
    for country in listing:
        code = country['code']
        path = project / f'src/data/countries/{code}.json'
        before_bytes = path.read_bytes()
        current = json.loads(before_bytes)
        fields = annotation_fields(tourism[code])
        result = merge_annotations(current, fields)
        assert non_annotations(current) == non_annotations(result), f'Unexpected non-annotation change: {code}'
        assert current.get('charts') == result.get('charts'), f'Chart changed: {code}'
        changed = {collection: sorted(key for key in current.get(collection, {}).keys() | result.get(collection, {}).keys()
                                     if current.get(collection, {}).get(key) != result.get(collection, {}).get(key))
                   for collection in ('data', 'text')}
        assert set(changed['data']) <= DATA_KEYS and set(changed['text']) <= TEXT_KEYS
        before_sha = hashlib.sha256(before_bytes).hexdigest()
        if args.apply and any(changed.values()):
            assert hashlib.sha256(path.read_bytes()).hexdigest() == before_sha, f'Concurrent JSON update for {code}; retry'
            if args.backup_dir:
                args.backup_dir.mkdir(parents=True, exist_ok=True)
                (args.backup_dir / f'{code}.json').write_bytes(before_bytes)
            path.write_text(json.dumps(result, ensure_ascii=False, indent=1, allow_nan=False) + '\n', encoding='utf-8')
        source_row = next(row for row in source_audit['rows'] if row['code'] == code)
        rows.append({'code': code, 'fields': fields, 'changed': changed, 'beforeSha256': before_sha,
                     'allOtherFieldsExact': True, 'allChartsExact': True,
                     'tourismSourceCells': source_row['cells']['tour_source_urls']})
    assert hashlib.sha256(source.read_bytes()).hexdigest() == source_hash, 'Source workbook changed'
    report = {'preview': not args.apply, 'source': str(source), 'sha256': source_hash, 'workbookUnchanged': True,
              'investorsSourceAuthority': 'Explicit user instruction: everywhere МВФ',
              'russiaNoteAuthority': 'Authored template caveat; no unprovided numerical Russia share', 'rows': rows}
    args.audit_out.parent.mkdir(parents=True, exist_ok=True)
    args.audit_out.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps({'preview': not args.apply, 'countries': len(rows), 'changedTextSlots': len(TEXT_KEYS),
                      'allOtherFieldsExact': True, 'allChartsExact': True, 'sourceUnchanged': True, 'audit': str(args.audit_out)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
