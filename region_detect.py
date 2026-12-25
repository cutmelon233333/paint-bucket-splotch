"""
region_detect.py — v13 raster flood-fill region detection, ported to Python.

The original v13 logic (svg_region_paint_bucket_v13_self_checked__1_.html):
  1. renderFullSVG()        — rasterize the SVG to a canvas
  2. cleanBorderCanvas()    — flood from edges to find true outside, mark
                              everything else as wall or fill area; this kills
                              white halos around lines and fixes anti-alias bleed
  3. makeMask()             — 1px wall dilation so flood-fill can't sneak through
                              anti-aliased seams
  4. detectRegions()        — flood from edges first (= outer-bg), then sweep
                              and flood every uncovered pixel into its own region
                              (= every visually-closed area)

We do all of that in NumPy, then for each detected region we:
  - find a pixel inside it
  - convert the region's pixel mask to an SVG <path> with marching-squares-style
    contour tracing
  - return one transparent <path data-region="r-N"/> per region, ready for the
    front-end to mark fillable

This is what gives us "click any visually-closed area to fill it" on arbitrary
line-art SVGs — which the old splotch process_svg() couldn't do because it only
saw the SVG's structural <path>s, not the visual shapes between them.
"""
import io
import re
from typing import List, Tuple

import numpy as np
import cairosvg
from PIL import Image


# ──────────────────────────────────────────────────────────────────────────────
# Render
# ──────────────────────────────────────────────────────────────────────────────

def render_svg_to_rgba(raw_svg: str, max_dim: int = 800) -> Tuple[np.ndarray, float, float]:
    """
    Rasterize the SVG. Returns (rgba ndarray, scale_x, scale_y) where scale_*
    converts viewBox units → raster pixels.
    """
    # Parse viewBox / width / height from raw SVG so we can derive aspect
    vb_match = re.search(r'viewBox\s*=\s*["\']([^"\']+)["\']', raw_svg)
    if vb_match:
        nums = re.findall(r'[-+]?\d*\.?\d+', vb_match.group(1))
        if len(nums) >= 4:
            vb_w, vb_h = float(nums[2]), float(nums[3])
        else:
            vb_w, vb_h = 400.0, 400.0
    else:
        w_m = re.search(r'\bwidth\s*=\s*["\']([0-9.]+)', raw_svg)
        h_m = re.search(r'\bheight\s*=\s*["\']([0-9.]+)', raw_svg)
        vb_w = float(w_m.group(1)) if w_m else 400.0
        vb_h = float(h_m.group(1)) if h_m else 400.0

    # Decide raster size (cap longest side at max_dim)
    if vb_w >= vb_h:
        out_w = max_dim
        out_h = max(1, round(max_dim * vb_h / vb_w))
    else:
        out_h = max_dim
        out_w = max(1, round(max_dim * vb_w / vb_h))

    png_bytes = cairosvg.svg2png(
        bytestring=raw_svg.encode("utf-8"),
        output_width=out_w,
        output_height=out_h,
    )
    img = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
    arr = np.array(img, dtype=np.uint8)  # shape (h, w, 4)

    scale_x = out_w / vb_w
    scale_y = out_h / vb_h
    return arr, scale_x, scale_y


# ──────────────────────────────────────────────────────────────────────────────
# v13 cleanBorderCanvas + makeMask, vectorized
# ──────────────────────────────────────────────────────────────────────────────

def build_wall_mask(rgba: np.ndarray) -> np.ndarray:
    """
    Port of v13 cleanBorderCanvas + makeMask.

    A pixel is a "wall" (1 = unfillable) iff it's part of the line art:
      - alpha > 20  AND
      - mean(r,g,b) < 232    (i.e. not white-ish)
    Then dilate the wall by 1px in every direction so anti-aliased edges
    don't let flood-fill leak between regions.
    """
    h, w, _ = rgba.shape
    r, g, b, a = rgba[..., 0], rgba[..., 1], rgba[..., 2], rgba[..., 3]
    lum = (r.astype(np.uint16) + g.astype(np.uint16) + b.astype(np.uint16)) // 3

    visible = a > 20
    not_white = lum < 232  # v13: lum > 232 = whiteish → not solid
    solid = visible & not_white  # True = wall

    # 3x3 dilation (matches v13's nine-cell neighbour loop)
    mask = solid.copy()
    mask[:-1] |= solid[1:]
    mask[1:]  |= solid[:-1]
    mask[:, :-1] |= solid[:, 1:]
    mask[:, 1:]  |= solid[:, :-1]
    # corners
    mask[:-1, :-1] |= solid[1:, 1:]
    mask[1:, 1:]   |= solid[:-1, :-1]
    mask[:-1, 1:]  |= solid[1:, :-1]
    mask[1:, :-1]  |= solid[:-1, 1:]

    return mask  # bool array; True = wall


# ──────────────────────────────────────────────────────────────────────────────
# v13 detectRegions, vectorized via scipy.ndimage.label
# ──────────────────────────────────────────────────────────────────────────────

def label_regions(wall: np.ndarray) -> Tuple[np.ndarray, int]:
    """
    4-connected connected-components labelling on the non-wall pixels.

    Returns:
      labels: int32 array, 0 = wall, 1..N = region id
      n: number of regions
    """
    from scipy import ndimage
    fillable = ~wall
    structure = np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]], dtype=bool)  # 4-connected
    labels, n = ndimage.label(fillable, structure=structure)
    return labels.astype(np.int32), n


def region_touches_edge(labels: np.ndarray, region_id: int) -> bool:
    """True if any pixel of region_id is on the image border (= outer bg)."""
    h, w = labels.shape
    return bool(
        (labels[0]    == region_id).any() or
        (labels[h-1]  == region_id).any() or
        (labels[:, 0] == region_id).any() or
        (labels[:, w-1] == region_id).any()
    )


# ──────────────────────────────────────────────────────────────────────────────
# Region → SVG path
#
# We don't need pixel-perfect contours; we just need each region's shape to be
# a clickable hit area aligned with the visible shape. A bounding-box rect with
# a clip-path would be cheap but wouldn't be region-shaped on click. Instead
# we use a marching-squares contour trace to get the outer boundary.
# ──────────────────────────────────────────────────────────────────────────────

def region_to_path_d(mask: np.ndarray, scale_x: float, scale_y: float,
                    simplify: float = 0.5) -> str:
    """
    Trace the outer contour of a binary mask, return SVG path 'd' attribute
    in viewBox coordinates (i.e. divided by scale).

    Uses skimage's marching-squares (find_contours), then a Douglas-Peucker
    simplify to keep the path small.
    """
    from skimage import measure
    contours = measure.find_contours(mask.astype(np.uint8), 0.5)
    if not contours:
        return ""
    # Combine all contours into one path (subpaths). The largest is the outer.
    parts = []
    # Sort by length descending so the outer comes first (helps even-odd fill)
    contours.sort(key=lambda c: -len(c))
    for c in contours:
        if len(c) < 4:
            continue
        c = _simplify_polyline(c, simplify)
        # c is array of (row, col) = (y, x). Convert to viewBox coords.
        pts = [(pt[1] / scale_x, pt[0] / scale_y) for pt in c]
        d = "M" + " L".join(f"{x:.2f},{y:.2f}" for x, y in pts) + " Z"
        parts.append(d)
    return " ".join(parts)


def _simplify_polyline(pts: np.ndarray, eps: float) -> np.ndarray:
    """
    Reduce polyline density. Instead of full Douglas-Peucker (which had a bug
    in the indexing math), we use a simple stride-based decimation that keeps
    every Nth point plus all turning points.

    For our purpose (clickable hit-areas), pixel-perfect contours aren't
    needed — we just want the path to enclose the same visible area as the
    original mask, with a manageable number of points.
    """
    if len(pts) < 8:
        return pts

    # Use skimage's approximate_polygon — this is a properly implemented DP
    try:
        from skimage import measure
        return measure.approximate_polygon(pts, tolerance=eps)
    except Exception:
        # Fallback: keep every Nth point
        stride = max(1, int(round(eps * 4)))
        keep_idx = list(range(0, len(pts), stride))
        if keep_idx[-1] != len(pts) - 1:
            keep_idx.append(len(pts) - 1)
        return pts[keep_idx]


# ──────────────────────────────────────────────────────────────────────────────
# Public entry point
# ──────────────────────────────────────────────────────────────────────────────

def detect_regions_from_svg(raw_svg: str,
                            min_area_ratio: float = 0.0008,
                            max_regions: int = 200,
                            max_dim: int = 800):
    """
    Run v13's full region detection pipeline on an SVG.

    Returns:
      {
        "viewBox": "x y w h",
        "regions": [
          {"id": "r-0", "is_outer": True, "area": 123456, "d": "M..."},
          ...
        ],
      }
    """
    rgba, scale_x, scale_y = render_svg_to_rgba(raw_svg, max_dim=max_dim)
    h, w, _ = rgba.shape

    # viewBox passthrough (re-derived for output)
    vb_match = re.search(r'viewBox\s*=\s*["\']([^"\']+)["\']', raw_svg)
    if vb_match:
        viewBox = vb_match.group(1).strip()
    else:
        viewBox = f"0 0 {w/scale_x:.2f} {h/scale_y:.2f}"

    # 1) wall mask (cleanBorderCanvas + makeMask)
    wall = build_wall_mask(rgba)

    # 2) connected components of non-wall pixels
    labels, n = label_regions(wall)

    # 3) for each region, decide whether to keep it and trace it
    total_pixels = h * w
    min_pixels = max(80, int(total_pixels * min_area_ratio))

    region_records = []
    # Compute per-label pixel counts in one pass
    counts = np.bincount(labels.ravel(), minlength=n + 1)

    # Build a list of (id, count, is_outer) sorted by area descending so the outer
    # background is first and we cap with the largest interior regions
    candidates = []
    for rid in range(1, n + 1):
        c = int(counts[rid])
        if c < min_pixels:
            continue
        candidates.append((rid, c))
    candidates.sort(key=lambda t: -t[1])
    candidates = candidates[:max_regions]

    for rid, area in candidates:
        mask = (labels == rid)
        is_outer = region_touches_edge(labels, rid)
        d = region_to_path_d(mask, scale_x, scale_y, simplify=0.6)
        if not d:
            continue
        region_records.append({
            "id": f"r-{rid}",
            "is_outer": is_outer,
            "area": area,
            "d": d,
        })

    return {
        "viewBox": viewBox,
        "regions": region_records,
        "raster_size": [w, h],
    }
