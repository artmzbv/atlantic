"""Проверка импорта 12 стран без изменения Excel и данных приложения.

Пример:
    python scripts/check_country_data.py --source-hash source.sha256 --out qa/report.json
"""

import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import re
import sys

from import_countries import (
    build_country_list, COUNTRY_CODES, country_code, identity_columns, row_identity,
)
from workbook_source import read_workbook_table


ROOT = Path(__file__).resolve().parent.parent
YEARS = tuple(str(year) for year in range(2021, 2032))
ERROR_TEXT = re.compile(r'#(?:N/A|REF!|VALUE!|DIV/0!|NAME\?|NUM!|NULL!|SPILL!|CALC!)', re.I)
NAN_TEXT = re.compile(r'(?<![a-z0-9])NaN(?![a-z0-9])', re.I)
LEGACY_RANK = re.compile(r'(?:\d+\s*/\s*(?:54|55)|(?<![a-z0-9])/\s*(?:54|55))(?!\d)', re.I)


def sha256(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def expected_sha256(path):
    text = Path(path).read_text(encoding='utf-8-sig')
    match = re.search(r'(?<![a-f0-9])[a-f0-9]{64}(?![a-f0-9])', text, re.I)
    if not match:
        raise ValueError(f'В {path} нет SHA256')
    return match.group(0).lower()


def finite(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def json_safe(value):
    """Даже повреждённые данные дают корректный JSON-отчёт об ошибке."""
    if isinstance(value, dict):
        return {key: json_safe(item) for key, item in value.items()}
    if isinstance(value, list):
        return [json_safe(item) for item in value]
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    return value


def plain_text(value):
    if value is None or value is False:
        return ''
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return ''.join(plain_text(item) for item in value)
    if isinstance(value, dict):
        return plain_text(value.get('runs', value.get('t', '')))
    return str(value)


def forbidden_values(value, path=''):
    """Проверяет значения рекурсивно; URL не интерпретируется как место в рейтинге."""
    findings = []
    if isinstance(value, dict):
        for key, item in value.items():
            findings.extend(forbidden_values(item, f'{path}.{key}' if path else str(key)))
    elif isinstance(value, list):
        for index, item in enumerate(value):
            findings.extend(forbidden_values(item, f'{path}[{index}]'))
    elif isinstance(value, float) and not math.isfinite(value):
        findings.append({'kind': 'non_finite_number', 'path': path})
    elif isinstance(value, str):
        if ERROR_TEXT.search(value):
            findings.append({'kind': 'excel_error_text', 'path': path, 'sample': value[:100]})
        if NAN_TEXT.search(value):
            findings.append({'kind': 'nan_text', 'path': path, 'sample': value[:100]})
        if not re.search(r'(?:href|link|url)$', path, re.I) and LEGACY_RANK.search(value):
            findings.append({'kind': 'legacy_rank', 'path': path, 'sample': value[:100]})
    return findings


def source_gdp_values(headers, row):
    positions = {header: index for index, header in enumerate(headers) if header}
    values = {}
    for year in YEARS:
        column = next((positions[name] for name in (f'gdp_{year}_imf', f'gdp_{year}') if name in positions), None)
        value = row[column] if column is not None and column < len(row) else None
        # График импортирует процент с точностью до четырёх знаков.
        values[year] = round(value, 4) if finite(value) else None
    return values


def inspect_gdp(document, expected_values):
    chart = document.get('charts', {}).get('p1-gdp_chart') or {}
    categories = [str(value) for value in chart.get('categories', [])]
    series = chart.get('series') or []
    candidates = [item for item in series if not re.search(r'Африк|Africa', str(item.get('name', '')), re.I)]
    country_series = next((item for item in candidates if re.search(r'МВФ|IMF', str(item.get('name', '')), re.I)),
                          candidates[0] if candidates else {})
    values = country_series.get('values') or []
    observed = {year: values[index] if index < len(values) else None for index, year in enumerate(categories)}
    mismatches = []
    for year in YEARS:
        expected = expected_values.get(year)
        actual = observed.get(year)
        if finite(expected):
            if not finite(actual) or not math.isclose(float(actual), float(expected), rel_tol=1e-8, abs_tol=1e-8):
                mismatches.append({'year': year, 'source': expected, 'generated': actual})
        elif finite(actual):
            mismatches.append({'year': year, 'source': None, 'generated': actual})
    source_points = sum(finite(value) for value in expected_values.values())
    return {
        'categories': categories,
        'seriesCount': len(series),
        'numericPoints': sum(finite(value) for item in series for value in (item.get('values') or [])),
        'countrySeries': str(country_series.get('name', '')),
        'countryNumericPoints': sum(finite(value) for value in values),
        'sourceCountryNumericPoints': source_points,
        'has2031Category': '2031' in categories,
        'source2031': expected_values.get('2031'),
        'generated2031': observed.get('2031'),
        'sourceMismatches': mismatches,
        'needsChart': source_points > 0,
    }


def source_summary(table, countries):
    columns = identity_columns(table.headers)
    errors = {(item['row'], item['column']): item['error'] for item in table.errors}
    rows_by_country = {}
    summary = []
    all_status = Counter()
    all_errors = Counter()
    for row_number, row in zip(table.row_numbers, table.rows):
        identity = row_identity(row, columns)
        if not any(identity.values()):
            continue
        code = country_code(identity, row_number)
        if code not in {country['code'] for country in countries}:
            continue
        status = Counter()
        error_types = Counter()
        for column in range(max(len(table.headers), len(row))):
            problem = errors.get((row_number, column + 1))
            value = row[column] if column < len(row) else None
            if problem:
                status['errors'] += 1
                error_types[problem] += 1
            elif value is None or value == '':
                status['missing'] += 1
            else:
                status['valid'] += 1
        all_status.update(status)
        all_errors.update(error_types)
        rows_by_country[code] = row
        summary.append({
            'code': code, 'excelRow': row_number,
            'valid': status['valid'], 'errors': status['errors'], 'missing': status['missing'],
            'errorTypes': dict(sorted(error_types.items())),
        })
    return {
        'sheet': table.sheet_name,
        'rowCount': len(table.rows),
        'identifiedCountries': len(summary),
        'ignoredRowsWithoutCountry': len(table.rows) - len(summary),
        'columnCount': len(table.headers),
        'valid': all_status['valid'], 'errors': all_status['errors'], 'missing': all_status['missing'],
        'errorTypes': dict(sorted(all_errors.items())),
        'duplicateHeaders': table.duplicate_headers,
        'byCountry': summary,
    }, rows_by_country


def check(workbook_path, countries_directory, registry_path, source_hash_path, sheet_name='Sheet1'):
    report = {'status': 'fail', 'issues': []}
    issues = report['issues']
    expected_hash = expected_sha256(source_hash_path)
    before_hash = sha256(workbook_path)
    table = read_workbook_table(workbook_path, sheet_name)
    countries = build_country_list(table.headers, table.rows)
    summary, source_rows = source_summary(table, countries)
    report['source'] = summary
    source_order = [country['code'] for country in countries]
    with open(registry_path, encoding='utf-8-sig') as stream:
        registry = json.load(stream)
    if not isinstance(registry, list):
        raise ValueError('Справочник стран должен быть массивом')
    registry_order = [item.get('code') for item in registry]
    report['registry'] = {
        'count': len(registry), 'expectedCount': len(COUNTRY_CODES),
        'sourceOrder': source_order, 'order': registry_order, 'orderMatchesSource': registry_order == source_order,
    }
    if len(registry) != len(COUNTRY_CODES) or registry_order != source_order:
        issues.append({'severity': 'error', 'kind': 'registry_countries_or_order'})
    directory = Path(countries_directory)
    generated_codes = {file.stem for file in directory.glob('*.json') if re.fullmatch(r'[A-Z]{3}', file.stem)}
    inactive = sorted(generated_codes - set(registry_order))
    report['registry']['inactiveCountryJson'] = inactive
    if inactive:
        issues.append({'severity': 'info', 'kind': 'inactive_country_json', 'countries': inactive})
    generated = []
    for country in countries:
        code = country['code']
        file = directory / f'{code}.json'
        entry = {'code': code, 'exists': file.is_file()}
        generated.append(entry)
        if not file.is_file():
            issues.append({'severity': 'error', 'kind': 'country_json_missing', 'country': code})
            continue
        try:
            with open(file, encoding='utf-8-sig') as stream:
                document = json.load(stream)
        except (OSError, ValueError) as error:
            issues.append({'severity': 'error', 'kind': 'country_json_invalid', 'country': code, 'detail': str(error)})
            continue
        if not isinstance(document, dict):
            issues.append({'severity': 'error', 'kind': 'country_json_not_object', 'country': code})
            continue
        if document.get('code') != code:
            issues.append({'severity': 'error', 'kind': 'country_json_code', 'country': code})
        findings = []
        for section in ('data', 'text', 'charts'):
            if not isinstance(document.get(section), dict):
                findings.append({'kind': 'section_not_object', 'path': section})
                document[section] = {}
            findings.extend(forbidden_values(document.get(section, {}), section))
        for ident, paragraphs in document.get('text', {}).items():
            joined = '\n'.join(plain_text(paragraph) for paragraph in paragraphs) if isinstance(paragraphs, list) else plain_text(paragraphs)
            if LEGACY_RANK.search(joined):
                findings.append({'kind': 'legacy_rank_joined', 'path': f'text.{ident}', 'sample': joined[:100]})
        entry['forbiddenValues'] = findings
        entry['dataFields'] = len(document.get('data') or {})
        entry['textBlocks'] = len(document.get('text') or {})
        entry['populatedTextBlocks'] = sum(bool(plain_text(value).strip()) for value in document.get('text', {}).values())
        entry['chartBlocks'] = len(document.get('charts') or {})
        entry['gdp'] = inspect_gdp(document, source_gdp_values(table.headers, source_rows[code]))
        if findings:
            issues.append({'severity': 'error', 'kind': 'forbidden_generated_value', 'country': code, 'count': len(findings)})
        if entry['gdp']['sourceMismatches'] or (entry['gdp']['needsChart'] and not entry['gdp']['has2031Category']):
            issues.append({'severity': 'error', 'kind': 'gdp_source_mismatch_or_missing_2031', 'country': code})
    report['generated'] = generated
    after_hash = sha256(workbook_path)
    report['workbook'] = {
        'path': str(Path(workbook_path).resolve()), 'expectedSha256': expected_hash,
        'sha256Before': before_hash, 'sha256After': after_hash,
        'unchangedDuringCheck': before_hash == after_hash,
        'matchesOriginalSnapshot': before_hash == after_hash == expected_hash,
    }
    if before_hash != after_hash or before_hash != expected_hash:
        issues.append({'severity': 'error', 'kind': 'workbook_hash_mismatch'})
    report['status'] = 'pass' if not any(issue['severity'] == 'error' for issue in issues) else 'fail'
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--workbook', default=str(ROOT / 'data.xlsx'))
    parser.add_argument('--countries-dir', default=str(ROOT / 'src' / 'data' / 'countries'))
    parser.add_argument('--registry', help='по умолчанию list.json в каталоге стран')
    parser.add_argument('--source-hash', required=True, help='SHA256 исходной книги, сохранённый перед импортом')
    parser.add_argument('--sheet', default='Sheet1')
    parser.add_argument('--out', required=True, help='JSON-отчёт в отдельном каталоге QA')
    args = parser.parse_args(argv)
    registry = args.registry or str(Path(args.countries_dir) / 'list.json')
    output = Path(args.out).resolve()
    protected = {Path(args.workbook).resolve(), Path(registry).resolve(), Path(args.source_hash).resolve()}
    protected.update(file.resolve() for file in Path(args.countries_dir).glob('*.json'))
    if output in protected:
        parser.error('Отчёт должен быть отдельным файлом QA, а не исходной книгой или данными приложения')
    try:
        report = check(args.workbook, args.countries_dir, registry, args.source_hash, args.sheet)
    except (OSError, ValueError, KeyError, TypeError) as error:
        report = {'status': 'fail', 'issues': [{'severity': 'error', 'kind': 'validation_error', 'detail': str(error)}]}
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open('w', encoding='utf-8') as stream:
        json.dump(json_safe(report), stream, ensure_ascii=False, indent=2, allow_nan=False)
        stream.write('\n')
    print(f'Проверка импорта: {report["status"]} – {output}')
    print(f'Ошибок: {sum(issue["severity"] == "error" for issue in report["issues"])}')
    return 0 if report['status'] == 'pass' else 1


if __name__ == '__main__':
    sys.exit(main())
