const DXF_UNITS = new Set([0, 1, 4, 5, 6]);
const UNIT_TO_MM = new Map([[1, 25.4], [4, 1], [5, 10], [6, 1000]]);

export function convertUnits(value, fromUnit, toUnit) {
  const fromMillimeters = UNIT_TO_MM.get(Number(fromUnit));
  const toMillimeters = UNIT_TO_MM.get(Number(toUnit));
  if (!Number.isFinite(value) || !fromMillimeters || !toMillimeters) {
    throw new RangeError("Cannot convert the selected value or unit.");
  }
  return value * fromMillimeters / toMillimeters;
}

export function skeletonize(mask, width, height, maxIterations = 40) {
  if (!(mask instanceof Uint8Array) || mask.length !== width * height) {
    throw new TypeError("Mask dimensions do not match its data.");
  }
  const image = new Uint8Array(mask);
  const removals = [];
  let changed = true;
  let iteration = 0;

  while (changed && iteration < maxIterations) {
    changed = false;
    iteration += 1;
    for (let phase = 0; phase < 2; phase += 1) {
      removals.length = 0;
      for (let y = 1; y < height - 1; y += 1) {
        for (let x = 1; x < width - 1; x += 1) {
          const index = y * width + x;
          if (!image[index]) continue;
          const p2 = image[index - width];
          const p3 = image[index - width + 1];
          const p4 = image[index + 1];
          const p5 = image[index + width + 1];
          const p6 = image[index + width];
          const p7 = image[index + width - 1];
          const p8 = image[index - 1];
          const p9 = image[index - width - 1];
          const neighbors = [p2, p3, p4, p5, p6, p7, p8, p9];
          const count = neighbors.reduce((sum, value) => sum + value, 0);
          if (count < 2 || count > 6) continue;

          let transitions = 0;
          for (let i = 0; i < neighbors.length; i += 1) {
            if (!neighbors[i] && neighbors[(i + 1) % neighbors.length]) transitions += 1;
          }
          if (transitions !== 1) continue;
          if (phase === 0) {
            if (p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0) continue;
          } else if (p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0) {
            continue;
          }
          removals.push(index);
        }
      }

      if (removals.length) {
        changed = true;
        for (const index of removals) image[index] = 0;
      }
    }
  }
  return image;
}

function getNeighbors(mask, width, height, index) {
  const x = index % width;
  const y = Math.floor(index / width);
  const neighbors = [];
  const offsets = [
    [0, -1], [1, -1], [1, 0], [1, 1],
    [0, 1], [-1, 1], [-1, 0], [-1, -1],
  ];

  for (let direction = 0; direction < offsets.length; direction += 1) {
    const [dx, dy] = offsets[direction];
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= width || ny < 0 || ny >= height || !mask[ny * width + nx]) continue;
    if (dx && dy && (mask[y * width + nx] || mask[ny * width + x])) continue;
    neighbors.push({ index: ny * width + nx, direction });
  }
  return neighbors;
}

export function traceSkeleton(mask, width, height, minLength = 8) {
  if (!(mask instanceof Uint8Array) || mask.length !== width * height) {
    throw new TypeError("Mask dimensions do not match its data.");
  }
  const degrees = new Uint8Array(mask.length);
  const active = [];
  for (let index = 0; index < mask.length; index += 1) {
    if (!mask[index]) continue;
    active.push(index);
    degrees[index] = getNeighbors(mask, width, height, index).length;
  }

  const visited = new Uint8Array(mask.length * 8);
  const paths = [];
  const point = (index) => [index % width, Math.floor(index / width)];

  function walk(start, first) {
    const path = [point(start)];
    let previous = start;
    let current = first.index;
    visited[start * 8 + first.direction] = 1;
    visited[current * 8 + ((first.direction + 4) % 8)] = 1;
    path.push(point(current));

    while (current !== start && degrees[current] === 2) {
      const next = getNeighbors(mask, width, height, current).find(({ index: neighbor, direction }) =>
        neighbor !== previous && !visited[current * 8 + direction],
      );
      if (!next) break;
      visited[current * 8 + next.direction] = 1;
      visited[next.index * 8 + ((next.direction + 4) % 8)] = 1;
      previous = current;
      current = next.index;
      path.push(point(current));
    }
    return path;
  }

  for (const index of active) {
    if (degrees[index] === 2) continue;
    for (const neighbor of getNeighbors(mask, width, height, index)) {
      if (visited[index * 8 + neighbor.direction]) continue;
      const path = walk(index, neighbor);
      if (pathLength(path) >= minLength) paths.push(path);
    }
  }

  for (const index of active) {
    for (const neighbor of getNeighbors(mask, width, height, index)) {
      if (visited[index * 8 + neighbor.direction]) continue;
      const path = walk(index, neighbor);
      if (pathLength(path) >= minLength) paths.push(path);
    }
  }
  return paths;
}

function pathLength(points) {
  let length = 0;
  for (let i = 1; i < points.length; i += 1) {
    length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return length;
}

export function simplifyPath(points, tolerance = 1.5) {
  if (points.length <= 2) return points;
  const first = points[0];
  const last = points[points.length - 1];
  let maxDistance = 0;
  let splitIndex = 0;

  for (let i = 1; i < points.length - 1; i += 1) {
    const distance = perpendicularDistance(points[i], first, last);
    if (distance > maxDistance) {
      maxDistance = distance;
      splitIndex = i;
    }
  }
  if (maxDistance <= tolerance) return [first, last];
  const left = simplifyPath(points.slice(0, splitIndex + 1), tolerance);
  const right = simplifyPath(points.slice(splitIndex), tolerance);
  return [...left.slice(0, -1), ...right];
}

function perpendicularDistance(point, start, end) {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  if (dx === 0 && dy === 0) return Math.hypot(point[0] - start[0], point[1] - start[1]);
  return Math.abs(dy * point[0] - dx * point[1] + end[0] * start[1] - end[1] * start[0]) /
    Math.hypot(dx, dy);
}

function dxfPair(code, value) {
  return `${String(code).padStart(3, " ")}\n${value}\n`;
}

function dxfNumber(value) {
  if (!Number.isFinite(value)) throw new RangeError("DXF coordinates must be finite numbers.");
  return String(Number(value.toFixed(8)));
}

export function createDxf(entities, imageHeight, pixelsPerUnit = 1, units = 4) {
  if (!Number.isFinite(imageHeight) || imageHeight <= 0) throw new RangeError("Image height must be positive.");
  if (!Number.isFinite(pixelsPerUnit) || pixelsPerUnit <= 0) throw new RangeError("Scale must be positive.");
  if (!DXF_UNITS.has(Number(units))) throw new RangeError("Unsupported DXF unit.");

  const colors = {
    AUTO: 8,
    RECZNE: 3,
    "KONSTRUKCJA": 7,
    URZADZENIA: 5,
    "KAMERY": 30,
    "TERMOWIZJA": 4,
  };
  const layers = [...new Set(["0", ...entities.map((entity) => entity.layer ?? "RECZNE")])];
  let output = "";
  const pair = (code, value) => { output += dxfPair(code, value); };

  pair(0, "SECTION");
  pair(2, "HEADER");
  pair(9, "$ACADVER");
  pair(1, "AC1009");
  pair(9, "$DWGCODEPAGE");
  pair(3, "ANSI_1252");
  pair(9, "$MEASUREMENT");
  pair(70, Number(units) === 1 ? 0 : 1);
  pair(9, "$LUNITS");
  pair(70, 2);
  pair(9, "$LUPREC");
  pair(70, 4);
  pair(9, "$CLAYER");
  pair(8, "0");
  pair(0, "ENDSEC");

  pair(0, "SECTION");
  pair(2, "TABLES");
  pair(0, "TABLE");
  pair(2, "LTYPE");
  pair(70, 1);
  pair(0, "LTYPE");
  pair(2, "CONTINUOUS");
  pair(70, 0);
  pair(3, "Solid line");
  pair(72, 65);
  pair(73, 0);
  pair(40, "0.0");
  pair(0, "ENDTAB");
  pair(0, "TABLE");
  pair(2, "LAYER");
  pair(70, layers.length);
  for (const layer of layers) {
    pair(0, "LAYER");
    pair(2, layer);
    pair(70, 0);
    pair(62, colors[layer] ?? 7);
    pair(6, "CONTINUOUS");
  }
  pair(0, "ENDTAB");
  pair(0, "ENDSEC");

  const coordinate = ([x, y]) => [x / pixelsPerUnit, (imageHeight - y) / pixelsPerUnit];
  const writePoint = (point) => {
    const [x, y] = coordinate(point);
    pair(10, dxfNumber(x));
    pair(20, dxfNumber(y));
    pair(30, "0.0");
  };

  pair(0, "SECTION");
  pair(2, "BLOCKS");
  for (const name of ["$Model_Space", "$Paper_Space"]) {
    pair(0, "BLOCK");
    pair(8, "0");
    pair(2, name);
    pair(70, 0);
    pair(10, "0.0");
    pair(20, "0.0");
    pair(30, "0.0");
    pair(3, name);
    pair(1, "");
    pair(0, "ENDBLK");
    pair(8, "0");
  }
  pair(0, "ENDSEC");

  pair(0, "SECTION");
  pair(2, "ENTITIES");
  for (const entity of entities) {
    const layer = entity.layer ?? "RECZNE";
    if (entity.type === "line" && entity.points.length >= 2) {
      const [startX, startY] = coordinate(entity.points[0]);
      const [endX, endY] = coordinate(entity.points[1]);
      pair(0, "LINE");
      pair(8, layer);
      pair(10, dxfNumber(startX));
      pair(20, dxfNumber(startY));
      pair(30, "0.0");
      pair(11, dxfNumber(endX));
      pair(21, dxfNumber(endY));
      pair(31, "0.0");
    } else if (entity.type === "circle" && entity.points.length >= 2) {
      const [centerX, centerY] = coordinate(entity.points[0]);
      const [edgeX, edgeY] = coordinate(entity.points[1]);
      pair(0, "CIRCLE");
      pair(8, layer);
      pair(10, dxfNumber(centerX));
      pair(20, dxfNumber(centerY));
      pair(30, "0.0");
      pair(40, dxfNumber(Math.hypot(edgeX - centerX, edgeY - centerY)));
    } else if ((entity.type === "polyline" || entity.type === "rectangle") && entity.points.length >= 2) {
      pair(0, "POLYLINE");
      pair(8, layer);
      pair(66, 1);
      pair(70, entity.closed || entity.type === "rectangle" ? 1 : 0);
      pair(10, "0.0");
      pair(20, "0.0");
      pair(30, "0.0");
      for (const point of entity.points) {
        pair(0, "VERTEX");
        pair(8, layer);
        writePoint(point);
      }
      pair(0, "SEQEND");
      pair(8, layer);
    }
  }
  pair(0, "ENDSEC");
  pair(0, "EOF");
  return output;
}
