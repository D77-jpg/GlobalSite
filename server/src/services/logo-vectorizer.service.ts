import sharp from "sharp";

/**
 * S68-A: Pure-Node monochrome logo raster -> crisp transparent adaptive vector SVG path.
 *
 * Pipeline:
 * 1. Normalize to greyscale, gently denoise JPEG ringing, trim solid borders,
 *    and fit cleanly into a square 256x256 viewBox with optical clearspace margin.
 * 2. Separate ink from background via Otsu automatic thresholding.
 * 3. Trace closed pixel-boundary contours via Marching Squares directed edges
 *    (handles outer rings and inner negative-space holes via `fill-rule="evenodd"`).
 * 4. Remove collinear runs, smooth pixel staircases while preserving straight segments,
 *    simplify with Ramer-Douglas-Peucker, and emit corner-preserving `M/L/Q/Z` commands.
 */

export type VectorizedEmblemResult = {
  viewBox: "0 0 256 256";
  pathD: string;
  loopCount: number;
  bytes: number;
};

type Point = [number, number];

function removeCollinear(pts: Point[]): Point[] {
  const out: Point[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n];
    const b = pts[i];
    const c = pts[(i + 1) % n];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (cross !== 0) out.push(b);
  }
  return out;
}

function chaikinClosed(pts: Point[], passes = 3): Point[] {
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    const next: Point[] = [];
    const n = cur.length;
    for (let i = 0; i < n; i++) {
      const a = cur[i];
      const b = cur[(i + 1) % n];
      const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // Keep long straight edges sharp; smooth short pixel staircases
      if (dist > 6) {
        next.push(a);
      } else {
        next.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]]);
        next.push([0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
      }
    }
    cur = next;
  }
  return cur;
}

function rdpOpen(pts: Point[], eps: number): Point[] {
  if (pts.length <= 2) return pts;
  const [x1, y1] = pts[0];
  const [x2, y2] = pts[pts.length - 1];
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1e-9;
  let maxD = -1;
  let idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i];
    const d = Math.abs(dy * px - dx * py + x2 * y1 - y2 * x1) / len;
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > eps) {
    const left = rdpOpen(pts.slice(0, idx + 1), eps);
    const right = rdpOpen(pts.slice(idx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [pts[0], pts[pts.length - 1]];
}

function rdpClosed(pts: Point[], eps: number): Point[] {
  if (pts.length <= 4) return pts;
  let idxA = 0;
  let maxDist = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > maxDist) {
      maxDist = d;
      idxA = i;
    }
  }
  let idxB = 0;
  maxDist = -1;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[idxA][0], pts[i][1] - pts[idxA][1]);
    if (d > maxDist) {
      maxDist = d;
      idxB = i;
    }
  }
  const [s, e] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
  const arc1 = pts.slice(s, e + 1);
  const arc2 = [...pts.slice(e), ...pts.slice(0, s + 1)];
  const r1 = rdpOpen(arc1, eps);
  const r2 = rdpOpen(arc2, eps);
  return [...r1.slice(0, -1), ...r2.slice(0, -1)];
}

const fmt = (n: number) => Number(n.toFixed(1));

function loopToPath(rawPts: Point[], epsilon: number): string {
  const clean = removeCollinear(rawPts);
  const smoothed = chaikinClosed(clean, 3);
  const simplified = rdpClosed(smoothed, epsilon);
  const n = simplified.length;
  if (n < 3) return "";

  const isSharp = simplified.map((p, i) => {
    const prev = simplified[(i - 1 + n) % n];
    const next = simplified[(i + 1) % n];
    const v1x = p[0] - prev[0];
    const v1y = p[1] - prev[1];
    const v2x = next[0] - p[0];
    const v2y = next[1] - p[1];
    const l1 = Math.hypot(v1x, v1y) || 1;
    const l2 = Math.hypot(v2x, v2y) || 1;
    const cos = (v1x * v2x + v1y * v2y) / (l1 * l2);
    return cos < 0.69;
  });

  const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const startPt = isSharp[0] ? simplified[0] : mid(simplified[n - 1], simplified[0]);
  const cmds = [`M${fmt(startPt[0])} ${fmt(startPt[1])}`];

  for (let i = 0; i < n; i++) {
    const curr = simplified[i];
    const next = simplified[(i + 1) % n];
    if (isSharp[i]) {
      if (i > 0) cmds.push(`L${fmt(curr[0])} ${fmt(curr[1])}`);
      if (!isSharp[(i + 1) % n]) {
        const m = mid(curr, next);
        cmds.push(`L${fmt(m[0])} ${fmt(m[1])}`);
      }
    } else {
      const end = isSharp[(i + 1) % n] ? next : mid(curr, next);
      cmds.push(`Q${fmt(curr[0])} ${fmt(curr[1])} ${fmt(end[0])} ${fmt(end[1])}`);
    }
  }
  cmds.push("Z");
  return cmds.join(" ");
}

export async function vectorizeMonochromeLogo(
  input: Buffer | string,
  options: { epsilon?: number; maxPathChars?: number } = {},
): Promise<VectorizedEmblemResult | null> {
  const size = 224;
  const pad = 16; // 224 + 32 = 256
  const maxPathChars = options.maxPathChars ?? 15000;

  let trimmedBuf: Buffer;
  try {
    const flat = sharp(input).flatten({ background: "#ffffff" }).greyscale().blur(0.8);
    trimmedBuf = await flat.trim({ threshold: 25 }).toBuffer();
  } catch {
    // Fallback if trim collapses a solid image
    trimmedBuf = await sharp(input).flatten({ background: "#ffffff" }).greyscale().toBuffer();
  }

  const { data, info } = await sharp(trimmedBuf)
    .resize(size, size, { fit: "contain", background: "#ffffff" })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: "#ffffff" })
    .blur(0.6)
    .toColourspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });

  const W = info.width;
  const H = info.height;
  const CH = info.channels;
  const pxAt = (x: number, y: number) => data[(y * W + x) * CH];

  // Otsu automatic threshold
  const hist = new Uint32Array(256);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) hist[pxAt(x, y)]++;
  }
  const total = W * H;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 140;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > maxVar) {
      maxVar = v;
      threshold = t;
    }
  }
  const cutoff = Math.min(210, Math.max(80, threshold));

  // If image is inverted (dark background with white mark), auto-invert based on corner pixels
  const cornerSum =
    pxAt(1, 1) + pxAt(W - 2, 1) + pxAt(1, H - 2) + pxAt(W - 2, H - 2);
  const darkBackground = cornerSum / 4 < cutoff;

  const grid = new Uint8Array(W * H);
  let inkPixels = 0;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const isInk = darkBackground ? pxAt(x, y) >= cutoff : pxAt(x, y) < cutoff;
      if (isInk) {
        grid[y * W + x] = 1;
        inkPixels++;
      }
    }
  }

  // Reject blank or solid-filled non-marks
  const inkRatio = inkPixels / total;
  if (inkRatio < 0.015 || inkRatio > 0.82) return null;

  const nextEdges = new Map<number, Point[]>();
  const key = (x: number, y: number) => (x << 12) | y;
  const addEdge = (x1: number, y1: number, x2: number, y2: number) => {
    const k = key(x1, y1);
    let list = nextEdges.get(k);
    if (!list) {
      list = [];
      nextEdges.set(k, list);
    }
    list.push([x2, y2]);
  };

  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (!grid[y * W + x]) continue;
      if (!grid[(y - 1) * W + x]) addEdge(x, y, x + 1, y);
      if (!grid[y * W + (x + 1)]) addEdge(x + 1, y, x + 1, y + 1);
      if (!grid[(y + 1) * W + x]) addEdge(x + 1, y + 1, x, y + 1);
      if (!grid[y * W + (x - 1)]) addEdge(x, y + 1, x, y);
    }
  }

  const loops: Point[][] = [];
  for (const [startK, list] of nextEdges.entries()) {
    while (list.length > 0) {
      const sx = startK >> 12;
      const sy = startK & 0xfff;
      const [nx, ny] = list.pop()!;
      const pts: Point[] = [[sx, sy], [nx, ny]];
      let cx = nx;
      let cy = ny;
      let px = sx;
      let py = sy;
      let guard = 0;
      while ((cx !== sx || cy !== sy) && guard++ < 50000) {
        const curList = nextEdges.get(key(cx, cy));
        if (!curList || curList.length === 0) break;
        let pickIdx = 0;
        if (curList.length > 1) {
          const dx = cx - px;
          const dy = cy - py;
          let bestScore = -999;
          for (let i = 0; i < curList.length; i++) {
            const [tx, ty] = curList[i];
            const ndx = tx - cx;
            const ndy = ty - cy;
            const cross = dx * ndy - dy * ndx;
            const dot = dx * ndx + dy * ndy;
            const score = cross > 0 ? 3 : dot > 0 ? 2 : 1;
            if (score > bestScore) {
              bestScore = score;
              pickIdx = i;
            }
          }
        }
        const [tx, ty] = curList.splice(pickIdx, 1)[0];
        px = cx;
        py = cy;
        cx = tx;
        cy = ty;
        pts.push([cx, cy]);
      }
      if (pts.length >= 4 && cx === sx && cy === sy) {
        pts.pop();
        let area2 = 0;
        for (let i = 0; i < pts.length; i++) {
          const [x1, y1] = pts[i];
          const [x2, y2] = pts[(i + 1) % pts.length];
          area2 += x1 * y2 - x2 * y1;
        }
        if (Math.abs(area2) >= 48) {
          loops.push(pts);
        }
      }
    }
  }

  if (!loops.length || loops.length > 48) return null;

  // Retry with progressively coarser epsilon if path exceeds maxPathChars
  const epsSteps = [options.epsilon ?? 0.65, 1.05, 1.6, 2.4];
  for (const eps of epsSteps) {
    const paths = loops.map((l) => loopToPath(l, eps)).filter(Boolean);
    const combinedD = paths.join(" ");
    if (combinedD.length > 10 && combinedD.length <= maxPathChars) {
      return {
        viewBox: "0 0 256 256",
        pathD: combinedD,
        loopCount: paths.length,
        bytes: Buffer.byteLength(combinedD, "utf8"),
      };
    }
  }
  return null;
}
