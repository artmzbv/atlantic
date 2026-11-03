"""Regression checks for standalone shapefile parsing and African selection."""
import json
from pathlib import Path
import struct
import tempfile
import unittest

from import_atlas_rivers import ContinentMask, bounds, convert, read_polylines


def shapefile(records):
    all_points = [point for parts in records for part in parts for point in part]
    box = bounds(all_points)
    body = b''
    for index, parts in enumerate(records, 1):
        if not parts:
            content = struct.pack('<i', 0)
        else:
            points = [point for part in parts for point in part]
            starts = []
            total = 0
            for part in parts:
                starts.append(total)
                total += len(part)
            content = struct.pack('<i4d2i', 3, *bounds(points), len(parts), len(points))
            content += struct.pack(f'<{len(starts)}i', *starts)
            content += b''.join(struct.pack('<2d', *point) for point in points)
        body += struct.pack('>2i', index, len(content) // 2) + content
    return struct.pack('>7i', 9994, 0, 0, 0, 0, 0, (100 + len(body)) // 2) + struct.pack('<2i8d', 1000, 3, *box, 0, 0, 0, 0) + body


def polygon(x=0, hole=False):
    rings = [[[x, 0], [x + 10, 0], [x + 10, 10], [x, 10], [x, 0]]]
    if hole:
        rings.append([[4, 4], [4, 6], [6, 6], [6, 4], [4, 4]])
    return {'geometry': {'type': 'Polygon', 'coordinates': rings}}


class ShapefileTests(unittest.TestCase):
    def test_multipart_and_null_records_keep_every_original_vertex(self):
        parts = [[(1.123456789, 2), (2, 3), (2, 3), (4, 5)], [(6, 7), (8, 9)]]
        records = list(read_polylines(shapefile([parts, []])))
        self.assertEqual(records, [(1, parts), (2, [])])

    def test_projected_or_nonfinite_coordinates_are_rejected(self):
        with self.assertRaisesRegex(ValueError, 'WGS84'):
            list(read_polylines(shapefile([[[(1000, 2000), (1200, 2200)]]])))
        invalid = bytearray(shapefile([[[(1, 1), (2, 2)]]]))
        struct.pack_into('<d', invalid, 100 + 8 + 44 + 4, float('nan'))
        with self.assertRaisesRegex(ValueError, 'WGS84'):
            list(read_polylines(invalid))

    def test_corrupt_lengths_and_part_offsets_are_rejected(self):
        source = shapefile([[[(1, 1), (2, 2)], [(3, 3), (4, 4)]]])
        with self.assertRaisesRegex(ValueError, 'length'):
            list(read_polylines(source[:-2]))
        invalid = bytearray(source)
        struct.pack_into('<i', invalid, 100 + 8 + 44, 1)
        with self.assertRaisesRegex(ValueError, 'offsets'):
            list(read_polylines(invalid))


class SelectionTests(unittest.TestCase):
    def setUp(self):
        self.geography = {'crs': 'EPSG:4326', 'features': [polygon(hole=True)], 'context': [polygon(20)]}
        self.mask = ContinentMask(self.geography)

    def test_inside_lake_holes_and_context_areas_are_retained(self):
        self.assertTrue(self.mask.selects([(4.5, 4.5), (5.5, 5.5)]))
        self.assertTrue(self.mask.selects([(21, 1), (22, 2)]))

    def test_crossing_and_boundary_touch_work_with_both_endpoints_outside(self):
        self.assertTrue(self.mask.selects([(-1, 5), (11, 5)]))
        self.assertTrue(self.mask.selects([(-1, 0), (0, 0)]))
        self.assertFalse(self.mask.selects([(14, 4), (16, 5)]))
        self.assertFalse(self.mask.selects([(100, 40), (101, 41)]))

    def test_multipart_selection_removes_foreign_parts_without_clipping_or_simplifying(self):
        local = [(-1, 5), (1.123456789, 5), (11, 5)]
        foreign = [(14, 4), (16, 5)]
        with tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parents[1] / 'tmp', prefix='atlas-rivers-') as directory:
            source = Path(directory) / 'rivers.shp'
            source.write_bytes(shapefile([[local, foreign]]))
            geography = Path(directory) / 'geography.json'
            geography.write_text(json.dumps(self.geography), encoding='utf-8')
            result = convert(source, geography)
        self.assertEqual(result['sourceFeatureCount'], 1)
        self.assertEqual(result['sourcePartCount'], 2)
        self.assertEqual(result['sourcePointCount'], 5)
        self.assertEqual(result['featureCount'], 1)
        self.assertEqual(result['partCount'], 1)
        self.assertEqual(result['pointCount'], 3)
        self.assertEqual(result['features'][0]['geometry'], {
            'type': 'LineString', 'coordinates': [[-1, 5], [1.123457, 5], [11, 5]]})
        self.assertEqual(len(result['sourceSha256']), 64)
        self.assertIn('No .prj', result['crsAssumption'])

    def test_multiple_selected_parts_remain_a_multiline(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parents[1] / 'tmp', prefix='atlas-rivers-') as directory:
            source = Path(directory) / 'rivers.shp'
            source.write_bytes(shapefile([[[(1, 1), (2, 2)], [(21, 1), (22, 2)]]]))
            geography = Path(directory) / 'geography.json'
            geography.write_text(json.dumps(self.geography), encoding='utf-8')
            result = convert(source, geography)
        self.assertEqual(result['features'][0]['geometry']['type'], 'MultiLineString')
        self.assertEqual(result['partCount'], 2)
        self.assertEqual(result['pointCount'], 4)


if __name__ == '__main__':
    unittest.main()
