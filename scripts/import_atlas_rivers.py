"""Select African Natural Earth river lines from a standalone WGS84 .shp file.

No .dbf or .shx is required. The source has no .prj, so its CRS is an explicit
assumption based on Natural Earth's documentation, backed by coordinate checks.
Retain every vertex of each intersecting part; round only to six decimals.
"""
import argparse
from collections import defaultdict
import hashlib
import json
import math
from pathlib import Path
import struct

ROOT = Path(__file__).resolve().parents[1]
GEOGRAPHY = ROOT / 'src/data/atlas/geography.json'
OUTPUT = ROOT / 'src/data/atlas/rivers.json'
SOURCE_URL = 'https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-rivers-lake-centerlines/'
EPSILON = 1e-10


def bounds(points):
    return (min(p[0] for p in points), min(p[1] for p in points),
            max(p[0] for p in points), max(p[1] for p in points))


def valid_point(point):
    return (len(point) >= 2 and all(math.isfinite(value) for value in point[:2])
            and -180 <= point[0] <= 180 and -90 <= point[1] <= 90)


def validate_bounds(box):
    if (not all(math.isfinite(value) for value in box)
            or not -180 <= box[0] <= box[2] <= 180
            or not -90 <= box[1] <= box[3] <= 90):
        raise ValueError('Expected WGS84 longitude/latitude bounds')


def overlaps(a, b):
    return (a[0] <= b[2] + EPSILON and a[2] + EPSILON >= b[0]
            and a[1] <= b[3] + EPSILON and a[3] + EPSILON >= b[1])


def contains(box, point):
    return (box[0] - EPSILON <= point[0] <= box[2] + EPSILON
            and box[1] - EPSILON <= point[1] <= box[3] + EPSILON)


def read_polylines(blob):
    """Yield (source record number, original multipart coordinates)."""
    if len(blob) < 100:
        raise ValueError('Truncated shapefile header')
    code, *unused, words = struct.unpack_from('>7i', blob)
    version, kind = struct.unpack_from('<2i', blob, 28)
    if code != 9994 or any(unused) or version != 1000 or kind != 3:
        raise ValueError('Expected a standard PolyLine shapefile (shape type 3)')
    if words * 2 != len(blob):
        raise ValueError('Shapefile length does not match its header')
    file_box = struct.unpack_from('<4d', blob, 36)
    validate_bounds(file_box)
    offset = 100
    expected_number = 1
    while offset < len(blob):
        if offset + 8 > len(blob):
            raise ValueError('Truncated shapefile record header')
        number, record_words = struct.unpack_from('>2i', blob, offset)
        size = record_words * 2
        offset += 8
        if number != expected_number or size < 4 or offset + size > len(blob):
            raise ValueError('Invalid shapefile record number or length')
        expected_number += 1
        record_kind, = struct.unpack_from('<i', blob, offset)
        if record_kind == 0:
            if size != 4:
                raise ValueError('Invalid null shape record')
            yield number, []
            offset += size
            continue
        if record_kind != 3 or size < 44:
            raise ValueError('Expected a PolyLine record')
        box = struct.unpack_from('<4d', blob, offset + 4)
        validate_bounds(box)
        part_count, point_count = struct.unpack_from('<2i', blob, offset + 36)
        if (part_count < 1 or point_count < 2
                or size != 44 + part_count * 4 + point_count * 16):
            raise ValueError('Invalid PolyLine part or point count')
        starts = list(struct.unpack_from(f'<{part_count}i', blob, offset + 44))
        if (starts[0] != 0 or any(a >= b for a, b in zip(starts, starts[1:]))
                or starts[-1] >= point_count):
            raise ValueError('Invalid PolyLine part offsets')
        points_start = offset + 44 + part_count * 4
        points = [struct.unpack_from('<2d', blob, points_start + index * 16)
                  for index in range(point_count)]
        if any(not valid_point(point) for point in points):
            raise ValueError('Expected finite WGS84 longitude/latitude coordinates')
        if (any(not contains(box, point) for point in points)
                or not contains(file_box, box[:2]) or not contains(file_box, box[2:])):
            raise ValueError('Polyline coordinates fall outside the declared bounds')
        ends = starts[1:] + [point_count]
        parts = [points[start:end] for start, end in zip(starts, ends)]
        if any(len(part) < 2 for part in parts):
            raise ValueError('Each PolyLine part needs at least two points')
        yield number, parts
        offset += size


def orientation(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def on_segment(point, a, b):
    return (abs(orientation(a, b, point)) <= EPSILON
            and min(a[0], b[0]) - EPSILON <= point[0] <= max(a[0], b[0]) + EPSILON
            and min(a[1], b[1]) - EPSILON <= point[1] <= max(a[1], b[1]) + EPSILON)


def intersects(a, b, c, d):
    if not overlaps(bounds((a, b)), bounds((c, d))):
        return False
    ab_c, ab_d = orientation(a, b, c), orientation(a, b, d)
    cd_a, cd_b = orientation(c, d, a), orientation(c, d, b)
    if ((ab_c > EPSILON and ab_d < -EPSILON or ab_c < -EPSILON and ab_d > EPSILON)
            and (cd_a > EPSILON and cd_b < -EPSILON or cd_a < -EPSILON and cd_b > EPSILON)):
        return True
    return (on_segment(c, a, b) or on_segment(d, a, b)
            or on_segment(a, c, d) or on_segment(b, c, d))


def inside_ring(point, ring):
    inside = False
    x, y = point
    for a, b in zip(ring, ring[1:]):
        if on_segment(point, a, b):
            return True
        if (a[1] > y) != (b[1] > y):
            crossing = a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
            if x < crossing:
                inside = not inside
    return inside


class ContinentMask:
    """Union of outer rings; lake holes deliberately remain selectable.

    A coarse edge index avoids comparing each river segment to every country
    edge. Intersection includes crossing segments with both endpoints outside.
    """
    CELL = 2

    def __init__(self, geography):
        if geography.get('crs') != 'EPSG:4326':
            raise ValueError('The continent mask must use EPSG:4326')
        self.rings = []
        self.edges = []
        self.edge_cells = defaultdict(list)
        for feature in geography.get('features', []) + geography.get('context', []):
            geometry = feature['geometry']
            if geometry['type'] == 'Polygon':
                polygons = [geometry['coordinates']]
            elif geometry['type'] == 'MultiPolygon':
                polygons = geometry['coordinates']
            else:
                raise ValueError('Expected Polygon or MultiPolygon continent geometry')
            for polygon in polygons:
                ring = polygon[0]
                if (len(ring) < 4 or ring[0] != ring[-1]
                        or any(not valid_point(point) for point in ring)):
                    raise ValueError('Invalid outer ring in continent geometry')
                self.rings.append((bounds(ring), ring))
                for a, b in zip(ring, ring[1:]):
                    edge = len(self.edges)
                    self.edges.append((a, b))
                    for cell in self.cells(bounds((a, b))):
                        self.edge_cells[cell].append(edge)
        if not self.rings:
            raise ValueError('The continent mask is empty')
        self.box = (min(box[0] for box, _ in self.rings), min(box[1] for box, _ in self.rings),
                    max(box[2] for box, _ in self.rings), max(box[3] for box, _ in self.rings))

    def cells(self, box):
        for x in range(math.floor((box[0] - EPSILON) / self.CELL), math.floor((box[2] + EPSILON) / self.CELL) + 1):
            for y in range(math.floor((box[1] - EPSILON) / self.CELL), math.floor((box[3] + EPSILON) / self.CELL) + 1):
                yield x, y

    def selects(self, line):
        box = bounds(line)
        if not overlaps(self.box, box):
            return False
        candidates = [(ring_box, ring) for ring_box, ring in self.rings if overlaps(ring_box, box)]
        if not candidates:
            return False
        if any(contains(ring_box, line[0]) and inside_ring(line[0], ring)
               for ring_box, ring in candidates):
            return True
        for a, b in zip(line, line[1:]):
            checked = set()
            for cell in self.cells(bounds((a, b))):
                for edge in self.edge_cells.get(cell, ()):
                    if edge in checked:
                        continue
                    checked.add(edge)
                    c, d = self.edges[edge]
                    if intersects(a, b, c, d):
                        return True
        return False


def convert(source, geography=GEOGRAPHY):
    blob = Path(source).read_bytes()
    geography_blob = Path(geography).read_bytes()
    mask = ContinentMask(json.loads(geography_blob))
    features = []
    source_count = source_parts = source_points = part_count = point_count = 0
    for number, parts in read_polylines(blob):
        source_count += 1
        source_parts += len(parts)
        source_points += sum(len(part) for part in parts)
        selected = [[[round(x, 6), round(y, 6)] for x, y in part]
                    for part in parts if mask.selects(part)]
        if not selected:
            continue
        part_count += len(selected)
        point_count += sum(len(part) for part in selected)
        geometry = {'type': 'LineString' if len(selected) == 1 else 'MultiLineString',
                    'coordinates': selected[0] if len(selected) == 1 else selected}
        features.append({'type': 'Feature', 'id': number, 'properties': {}, 'geometry': geometry})
    all_points = [point for feature in features
                  for part in ([feature['geometry']['coordinates']] if feature['geometry']['type'] == 'LineString'
                               else feature['geometry']['coordinates']) for point in part]
    if not all_points:
        raise ValueError('No river parts intersect the supplied African geography')
    return {'type': 'FeatureCollection', 'source': Path(source).name,
            'sourceSha256': hashlib.sha256(blob).hexdigest(), 'sourceUrl': SOURCE_URL,
            'crs': 'EPSG:4326',
            'crsAssumption': 'No .prj supplied; Natural Earth documents geographic WGS84. Coordinate bounds checked.',
            'maskSource': Path(geography).name, 'maskSha256': hashlib.sha256(geography_blob).hexdigest(),
            'selection': 'Country and context outer rings, inner holes ignored; complete intersecting line parts retained.',
            'sourceFeatureCount': source_count, 'sourcePartCount': source_parts, 'sourcePointCount': source_points,
            'featureCount': len(features), 'partCount': part_count, 'pointCount': point_count,
            'bbox': list(bounds(all_points)), 'features': features}


def main(source, output=OUTPUT, geography=GEOGRAPHY):
    result = convert(source, geography)
    Path(output).write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f"Selected {result['featureCount']} river features, {result['partCount']} parts, "
          f"{result['pointCount']} points from {result['sourceFeatureCount']} source features")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--output', type=Path, default=OUTPUT)
    parser.add_argument('--geography', type=Path, default=GEOGRAPHY)
    args = parser.parse_args()
    main(args.source, args.output, args.geography)
