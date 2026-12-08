"""Prepare the dashboard asset from a WGS84 GeoJSON export of Map_world_named.gpkg."""

import argparse
import csv
import json
import math
from pathlib import Path
import unicodedata

ROOT = Path(__file__).resolve().parents[1]
NAME_CODES = {
    'Brunei': 'BRN', 'Czechia': 'CZE', 'Democratic Republic of the Congo': 'COD',
    'Federated States of Micronesia': 'FSM', 'Gambia': 'GMB', 'Iran': 'IRN',
    'Kyrgyzstan': 'KGZ', 'Laos': 'LAO', 'Nauru': 'NRU', 'North Korea': 'PRK', 'Palestine': 'PSE',
    'Republic of the Congo': 'COG', 'Russia': 'RUS', 'South Korea': 'KOR',
    'Syria': 'SYR', 'Turkey': 'TUR', 'Tanzania': 'TZA', 'Vatican City': 'VAT',
    'Venezuela': 'VEN', 'Vietnam': 'VNM',
}


def key(name):
    return ''.join(char for char in unicodedata.normalize('NFKD', name).casefold() if char.isalnum())


def country_names(path):
    names, codes = {}, {}
    with path.open(encoding='utf-8-sig', newline='') as stream:
        for row in csv.DictReader(stream, delimiter='\t'):
            code = row['ISO-3']
            codes[code] = row['Страна или территория']
            for column in ('Страна или территория', 'Всемирный банк', 'МВФ DataMapper', 'ООН (англ.)'):
                if row[column]:
                    names[key(row[column])] = code
    names.update({key(name): code for name, code in NAME_CODES.items()})
    return names, codes


def project(point):
    longitude, latitude = point[:2]
    latitude = max(-85.05112878, min(85.05112878, latitude))
    y = -math.degrees(math.asinh(math.tan(math.radians(latitude))))
    return round(longitude, 4), round(y, 4)


def ring_area(ring):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:]))) / 2


def bounds(points):
    xs, ys = zip(*points)
    return [min(xs), min(ys), max(xs), max(ys)]


def path_string(rings):
    def point(pair):
        return ','.join(f'{value:g}' for value in pair)
    return ''.join('M' + ' '.join(map(point, ring[:-1])) + 'Z' for ring in rings)


def map_part(rings):
    rings = [[project(point) for point in ring] for ring in rings if len(ring) >= 4]
    if not rings or len(set(rings[0])) < 3:
        return None
    outer = rings[0]
    return bounds(outer), path_string(rings), ring_area(outer)


def focus_bounds(parts):
    # Tiny offshore components stay on the map while the initial view fits
    # the main parts. Longitude is periodic for countries spanning ±180°.
    largest = max(part[2] for part in parts)
    significant = [part[0] for part in parts if part[2] >= largest * .015]
    centers = [(box[0] + box[2]) / 2 for box in significant]
    candidates = []
    for center in centers:
        shifted = []
        for box, origin in zip(significant, centers):
            shift = 360 * round((center - origin) / 360)
            shifted.extend([(box[0] + shift, box[1]), (box[2] + shift, box[3])])
        candidates.append(bounds(shifted))
    return min(candidates, key=lambda box: box[2] - box[0])


def generate(input_path, dictionary, output):
    names, codes = country_names(dictionary)
    features = {}
    for feature in json.loads(input_path.read_bytes())['features']:
        name = feature['properties']['NAME']
        geometry = feature['geometry']
        if not geometry:
            continue
        polygons = geometry['coordinates']
        if geometry['type'] == 'Polygon':
            polygons = [polygons]
        parts = [part for rings in polygons if (part := map_part(rings))]
        if not parts:
            continue
        code = names.get(key(name))
        feature_key = code or name
        record = features.setdefault(feature_key, {'name': codes.get(code, name), 'code': code, 'parts': []})
        record['parts'].extend(parts)

    result, missing = [], set(codes)
    for record in features.values():
        parts = record['parts']
        if record['code']:
            missing.remove(record['code'])
            record['focus'] = focus_bounds(parts)
        main = max(parts, key=lambda part: part[2])[0]
        record['label'] = [round((main[0] + main[2]) / 2, 4), round((main[1] + main[3]) / 2, 4)]
        record['parts'] = [[*box, path] for box, path, _ in parts]
        result.append(record)
    output.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'{len(result)} features, {len(codes) - len(missing)}/{len(codes)} countries.')
    if missing:
        print('Missing geometries:', ', '.join(sorted(missing)))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('geojson', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--dictionary', type=Path, default=ROOT / 'scripts/debt/debt_countries.tsv')
    args = parser.parse_args()
    generate(args.geojson, args.dictionary, args.output)