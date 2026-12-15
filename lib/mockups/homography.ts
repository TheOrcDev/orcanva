import type { Point } from "@/lib/document/geometry";

// Row-major 3×3. The last entry is the homogeneous scale.
export type Matrix3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

interface Homography {
  forward: Matrix3;
  inverse: Matrix3;
}

const UNIT = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;

// Eight unknowns, h8 fixed at 1. Partial pivoting.
const solve = (rows: number[][], right: number[]): number[] => {
  const size = 8;
  const matrix = rows.map((row, index) => [...row, right[index]]);
  for (let col = 0; col < size; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < size; row += 1) {
      if (Math.abs(matrix[row][col]) > Math.abs(matrix[pivot][col])) {
        pivot = row;
      }
    }
    const current = matrix[col];
    matrix[col] = matrix[pivot];
    matrix[pivot] = current;
    const divisor = matrix[col][col];
    if (Math.abs(divisor) < 1e-12) {
      throw new Error("Screen corners are degenerate");
    }
    for (let column = col; column <= size; column += 1) {
      matrix[col][column] /= divisor;
    }
    for (let row = 0; row < size; row += 1) {
      if (row === col) {
        continue;
      }
      const factor = matrix[row][col];
      for (let column = col; column <= size; column += 1) {
        matrix[row][column] -= factor * matrix[col][column];
      }
    }
  }
  return matrix.map((row) => row[size]);
};

const invert = (matrix: Matrix3): Matrix3 => {
  const [a, b, c, d, e, f, g, h, i] = matrix;
  const c00 = e * i - f * h;
  const c01 = f * g - d * i;
  const c02 = d * h - e * g;
  const c10 = c * h - b * i;
  const c11 = a * i - c * g;
  const c12 = b * g - a * h;
  const c20 = b * f - c * e;
  const c21 = c * d - a * f;
  const c22 = a * e - b * d;
  const det = a * c00 + b * c01 + c * c02;
  if (Math.abs(det) < 1e-12) {
    throw new Error("Screen corners are degenerate");
  }
  return [
    c00 / det,
    c10 / det,
    c20 / det,
    c01 / det,
    c11 / det,
    c21 / det,
    c02 / det,
    c12 / det,
    c22 / det,
  ];
};

// Direct linear transform from the unit square onto the four corners.
// Order is top-left, top-right, bottom-right, bottom-left.
export const screenHomography = (
  corners: readonly [Point, Point, Point, Point]
): Homography => {
  const rows: number[][] = [];
  const right: number[] = [];
  for (const [index, [x, y]] of UNIT.entries()) {
    const { x: destX, y: destY } = corners[index];
    rows.push([x, y, 1, 0, 0, 0, -destX * x, -destX * y]);
    right.push(destX);
    rows.push([0, 0, 0, x, y, 1, -destY * x, -destY * y]);
    right.push(destY);
  }
  const [h0, h1, h2, h3, h4, h5, h6, h7] = solve(rows, right);
  const forward = [h0, h1, h2, h3, h4, h5, h6, h7, 1] as const;
  return { forward, inverse: invert(forward) };
};

export const applyHomography = (
  matrix: Matrix3,
  x: number,
  y: number
): Point => {
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = matrix;
  const weight = h6 * x + h7 * y + h8;
  return {
    x: (h0 * x + h1 * y + h2) / weight,
    y: (h3 * x + h4 * y + h5) / weight,
  };
};
