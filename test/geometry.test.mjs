import test from "node:test";
import assert from "node:assert/strict";
import { convertUnits, createDxf, simplifyPath, skeletonize, traceSkeleton } from "../src/geometry.mjs";

test("skeletonize reduces a thick line while keeping it connected", () => {
  const width = 9;
  const height = 7;
  const mask = new Uint8Array(width * height);
  for (let y = 2; y <= 4; y += 1) {
    for (let x = 1; x <= 7; x += 1) mask[y * width + x] = 1;
  }
  const result = skeletonize(mask, width, height);
  assert.ok(result.reduce((sum, value) => sum + value, 0) < mask.reduce((sum, value) => sum + value, 0));
  assert.ok(result.some((value) => value === 1));
});

test("traceSkeleton returns an open line as one path", () => {
  const width = 7;
  const height = 5;
  const mask = new Uint8Array(width * height);
  for (let x = 1; x <= 5; x += 1) mask[2 * width + x] = 1;
  const paths = traceSkeleton(mask, width, height, 1);
  assert.equal(paths.length, 1);
  assert.equal(paths[0].length, 5);
  assert.deepEqual(paths[0][0], [1, 2]);
  assert.deepEqual(paths[0].at(-1), [5, 2]);
});

test("simplifyPath removes redundant points without changing endpoints", () => {
  const result = simplifyPath([[0, 0], [1, 0.1], [2, 0], [3, 0]], 0.5);
  assert.deepEqual(result, [[0, 0], [3, 0]]);
});

test("createDxf exports calibrated CAD coordinates and layers", () => {
  const dxf = createDxf([
    { type: "line", points: [[10, 20], [30, 40]], layer: "KONSTRUKCJA" },
  ], 100, 10, 4);
  assert.match(dxf, /\$ACADVER\n\s+1\nAC1009\n/);
  assert.match(dxf, /\$MEASUREMENT\n\s+70\n1\n/);
  assert.match(dxf, /\s+2\nKONSTRUKCJA\n/);
  assert.match(dxf, /\s+10\n1\n\s+20\n8\n\s+30\n0\.0\n\s+11\n3\n\s+21\n6\n/);
  assert.match(dxf, /\s+2\nBLOCKS\n/);
  assert.match(dxf, /\s+2\nENTITIES\n/);
  assert.match(dxf, /\s+0\nEOF\n$/);
});

test("createDxf supports unitless pixel coordinates", () => {
  const dxf = createDxf([{ type: "line", points: [[0, 0], [10, 0]] }], 100, 1, 0);
  assert.match(dxf, /\$ACADVER\n\s+1\nAC1009\n/);
});

test("createDxf writes R12-compatible polylines and circles", () => {
  const dxf = createDxf([
    { type: "polyline", points: [[1, 2], [3, 4], [5, 6]], closed: true, layer: "RECZNE" },
    { type: "circle", points: [[10, 20], [13, 24]], layer: "KAMERY" },
  ], 100, 1, 4);
  assert.match(dxf, /\s+0\nPOLYLINE\n\s+8\nRECZNE\n\s+66\n1\n\s+70\n1\n/);
  assert.equal((dxf.match(/\s+0\nVERTEX\n/g) ?? []).length, 3);
  assert.match(dxf, /\s+0\nSEQEND\n\s+8\nRECZNE\n/);
  assert.match(dxf, /\s+0\nCIRCLE\n\s+8\nKAMERY\n/);
  assert.doesNotMatch(dxf, /LWPOLYLINE|AC1015/);
});

test("scale conversion preserves physical dimensions when CAD units change", () => {
  assert.equal(convertUnits(1000, 4, 5), 100);
  assert.equal(convertUnits(100, 5, 4), 1000);
  assert.equal(convertUnits(25.4, 4, 1), 1);
});

test("createDxf rejects invalid scale and unit", () => {
  assert.throws(() => createDxf([], 100, 0, 4), /Scale must be positive/);
  assert.throws(() => createDxf([], 100, 1, 99), /Unsupported DXF unit/);
});
