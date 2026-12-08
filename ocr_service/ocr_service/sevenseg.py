"""
Seven-segment display decoder (LED weighing displays).

General OCR is trained on printed text. On a 7-segment display it drops the narrow "1" (112.2 -> 12.2) and is slow.
A 7-segment digit is just 7 bars, so it is read the way the display draws it:
  1. the lit bars only. The centre of a lit LED bar is over-exposed (almost white) while its glow is the display colour, so the
     "whiteness" (lowest of R, G, B) separates the bar cores from the glow. A few extraction methods are used; the caller votes.
  2. only marks inside the display's glow count (printed "kg", stickers and panel labels around the display are dropped)
  3. the italic slant of the digits is straightened (the shear that gives the sharpest column profile)
  4. columns -> digits; a narrow full-height column is a "1"; a small blob on the baseline is the decimal point
  5. each digit box is sampled at the 7 bar positions (a..g) -> digit from the standard table
"""
from typing import Optional
import cv2
import numpy as np

#   a
# f   b
#   g
# e   c
#   d
TABLE = {
    "abcdef": "0", "bc": "1", "abdeg": "2", "abcdg": "3", "bcfg": "4", "acdfg": "5", "acdefg": "6", "abc": "7",
    "abcdefg": "8", "abcdfg": "9",
    # usual display variants
    "cdefg": "6", "abcfg": "9", "abcf": "7", "ef": "1",
}
CUT = "CUT"   # clean(): a digit of the row touches the edge of the crop (the display goes on outside it)
# a bar counts as lit when at least BAR_ON of its area is lit, as dark when at most BAR_OFF is; anything in between is unclear
BAR_ON, BAR_OFF = 0.22, 0.07
# where each bar is, as a share of the digit box (x0, x1, y0, y1)
BARS = {
    "a": (0.25, 0.75, 0.00, 0.17),
    "b": (0.62, 1.00, 0.12, 0.42),
    "c": (0.62, 1.00, 0.58, 0.88),
    "d": (0.25, 0.75, 0.83, 1.00),
    "e": (0.00, 0.38, 0.58, 0.88),
    "f": (0.00, 0.38, 0.12, 0.42),
    "g": (0.25, 0.75, 0.42, 0.58),
}


def otsu(ch: np.ndarray, k: float = 1.0) -> np.ndarray:
    t, _ = cv2.threshold(ch, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    return (ch > min(254, t * k)).astype(np.uint8) * 255


def stroke_maps(crop: np.ndarray, blob_h: int, g: Optional[np.ndarray] = None):
    """Different ways to pick the lit bars out of the display crop: (name, binary)."""
    mn = crop.min(axis=2)                                    # whiteness: bar cores are over-exposed
    v = crop.max(axis=2)                                     # brightness: for displays that are not over-exposed
    k = max(5, int(blob_h * 0.22)) | 1
    ell = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    yield "white", otsu(mn)
    yield "white-tophat", otsu(cv2.morphologyEx(mn, cv2.MORPH_TOPHAT, ell))
    yield "white-high", otsu(mn, 1.3)
    yield "bright-tophat", otsu(cv2.morphologyEx(v, cv2.MORPH_TOPHAT, ell), 1.2)
    if g is not None and (g > 0).sum() > 50:
        # dim photo: the bar cores are not white, only the brightest part of the glow. Threshold on the display area alone.
        inside = v[g > 0]
        for pct in (82, 88):
            t = float(np.percentile(inside, pct))
            yield f"glow-top{pct}", ((v > t) & (g > 0)).astype(np.uint8) * 255


def drop_thick(b: np.ndarray, blob_h: int) -> np.ndarray:
    """Remove solid patches that are much thicker than an LED bar (white tape / sticker, a reflection) - they can touch a digit and
    join it into one shape. Bars are thin and vanish in an opening wider than a bar; a decimal point is thick but small and is kept."""
    k = max(5, int(0.17 * blob_h)) | 1
    thick = cv2.morphologyEx(b, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    n, lab, st, _ = cv2.connectedComponentsWithStats((thick > 0).astype(np.uint8))
    if n <= 1:
        return b
    big = np.zeros_like(b)
    for i in range(1, n):
        if st[i][4] > 0.05 * blob_h * blob_h:
            big[lab == i] = 255
    if not big.any():
        return b
    big = cv2.dilate(big, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k // 2 | 1, k // 2 | 1)))
    return cv2.bitwise_and(b, cv2.bitwise_not(big))


def shear(b: np.ndarray, s: float) -> np.ndarray:
    h, w = b.shape
    pad = int(abs(s) * h) + 2
    m = np.float32([[1, s, pad if s < 0 else 0], [0, 1, 0]])
    return cv2.warpAffine(b, m, (w + pad, h), flags=cv2.INTER_NEAREST)


def slant_of(b: np.ndarray) -> float:
    """Italic digits lean right; the shear that makes the column profile sharpest makes them upright."""
    best, best_s = -1.0, 0.0
    for s in np.arange(-0.40, 0.41, 0.02):
        p = shear(b, float(s)).sum(axis=0).astype(np.float64)
        score = float((p ** 2).sum())
        if score > best:
            best, best_s = score, float(s)
    return best_s


def deslant(b: np.ndarray) -> np.ndarray:
    return shear(b, slant_of(b))


def shear_gray(g: np.ndarray, s: float) -> np.ndarray:
    h, w = g.shape
    pad = int(abs(s) * h) + 2
    m = np.float32([[1, s, pad if s < 0 else 0], [0, 1, 0]])
    return cv2.warpAffine(g, m, (w + pad, h), flags=cv2.INTER_LINEAR)


def clean(b: np.ndarray, glow: np.ndarray, area: Optional[tuple] = None) -> Optional[np.ndarray]:
    """Keep the marks that belong to the digits: inside the lit display (its glow, or its box) and on the digit row.
    area = (x0, y0, x1, y1) of the lit display in this image; a thin "1" or the dot has little glow of its own."""
    n, lab, st, _ = cv2.connectedComponentsWithStats((b > 0).astype(np.uint8), connectivity=8)
    if n <= 1:
        return None
    H, W = b.shape
    g = glow > 0
    keep, small, outside = [], [], []
    min_area = max(6, 0.00025 * H * W)
    for i in range(1, n):
        x, y, w, h, a = st[i]
        if a < 3:
            continue
        inside = g[lab == i].mean()
        in_box = area is not None and area[0] <= x + w / 2 <= area[2] and area[1] <= y + h / 2 <= area[3]
        if inside < 0.6 and not in_box:       # printed text / sticker outside the lit display (looked at again below)
            if a >= min_area:
                outside.append((i, x, y, w, h, a))
            continue
        (keep if a >= min_area else small).append((i, x, y, w, h, a))   # small ones may be the decimal point
    if not keep:
        return None
    # the digit row: vertical bars (taller than wide) set its top and bottom
    vert = [k for k in keep if k[4] >= 1.6 * k[3]]
    if not vert:
        return None
    tallest = max(k[4] for k in vert)
    vert = [k for k in vert if k[4] >= 0.35 * tallest]
    top = min(k[2] for k in vert)
    bot = max(k[2] + k[4] for k in vert)
    rowh = bot - top
    # A digit whose glow was too faint for the colour test (a thin "1", a dim end digit) must not be silently dropped - that turns
    # 141.8 into 41.8. Marks outside the glow that stand on the digit row next to the digits and, together, are as tall as a digit
    # are taken back. Smaller print ("kg", labels) stays out.
    rescued = set()
    if outside:
        row = [k for k in keep if top - 0.1 * rowh <= k[2] + k[4] / 2 <= bot + 0.1 * rowh]
        if row:
            left = min(k[1] for k in row); right = max(k[1] + k[3] for k in row)
            cand = sorted([k for k in outside if top - 0.12 * rowh <= k[2] and k[2] + k[4] <= bot + 0.12 * rowh], key=lambda k: k[1])
            groups = []
            for k in cand:   # marks that overlap or almost touch horizontally form one column / digit
                if groups and k[1] <= groups[-1]["x1"] + 0.12 * rowh:
                    gr = groups[-1]; gr["x1"] = max(gr["x1"], k[1] + k[3]); gr["y0"] = min(gr["y0"], k[2]); gr["y1"] = max(gr["y1"], k[2] + k[4]); gr["m"].append(k)
                else:
                    groups.append({"x0": k[1], "x1": k[1] + k[3], "y0": k[2], "y1": k[2] + k[4], "m": [k]})
            for gr in groups:
                near = gr["x1"] >= left - 1.5 * rowh and gr["x0"] <= right + 1.5 * rowh
                if near and gr["y1"] - gr["y0"] >= 0.72 * rowh:
                    keep.extend(gr["m"])
                    rescued.update(k[0] for k in gr["m"])
    out = np.zeros_like(b)
    for i, x, y, w, h, a in keep:
        cy = y + h / 2
        if cy < top - 0.1 * rowh or cy > bot + 0.1 * rowh or h > 1.25 * rowh:
            continue                          # above / below the digit row (labels, tape, reflections)
        if h < 0.3 * rowh and w > 0.8 * rowh:
            continue                          # flat and longer than any LED bar can be (a bar is at most one digit wide): tape, a scratch
        if x <= 1 or x + w >= W - 1 or y <= 1 or y + h >= H - 1:
            if i in rescued and h < 0.6 * rowh:
                continue                      # a small unlit mark at the edge (panel frame, tape): not a digit
            # (a digit-sized mark at the edge counts even without glow: a dim last digit must never be dropped quietly)
            # a digit is cut by the edge of this crop: part of the display is outside, never guess. The side is passed on so the
            # caller can check that a wider crop really reads past it.
            return CUT + ":" + ("L" if x <= 1 else "") + ("R" if x + w >= W - 1 else "") + ("T" if y <= 1 else "") + ("B" if y + h >= H - 1 else "")
        out[lab == i] = 255
    # decimal point: a small dot on the baseline of the digit row
    for i, x, y, w, h, a in small:
        cy = y + h / 2
        if bot - 0.28 * rowh <= cy <= bot + 0.08 * rowh and w < 0.22 * rowh and h < 0.22 * rowh and a >= 0.002 * rowh * rowh:
            out[lab == i] = 255
    # only the digit row itself: anything glued to a digit from above / below (tape, a label edge) is cut off at the row
    # (generous margins: the top bar of a "7" or the bottom bar of a digit sits a little outside the vertical bars)
    out[: max(0, int(top - 0.3 * rowh))] = 0
    out[int(bot + 0.3 * rowh) + 1:] = 0
    return out


def text_band(b: np.ndarray):
    rows = (b > 0).sum(axis=1)
    on = rows > 0
    ys = np.nonzero(on)[0]
    if not len(ys):
        return None
    return int(ys.min()), int(ys.max()) + 1


def decode(b: np.ndarray) -> Optional[dict]:
    """Upright, cleaned display -> {'text': '112.2', 'dot': True, 'y0', 'y1', 'cols': [(x0, x1) per digit]},
    or None when any part is not a clean 7-segment shape."""
    band = text_band(b)
    if not band:
        return None
    y0, y1 = band
    H = y1 - y0
    if H < 12:
        return None
    strip = b[y0:y1].copy()
    # decimal points first: a small round blob on the baseline. It is lifted out before the columns are cut, because it can
    # fill the narrow gap between two digits and join them into one wide shape ("4.8" read as one digit).
    dots = []
    n, lab, st, _ = cv2.connectedComponentsWithStats((strip > 0).astype(np.uint8))
    for i in range(1, n):
        bx, by, bw, bh, area = st[i]
        if by + bh >= 0.78 * H and bh < 0.28 * H and bw < 0.28 * H and area < 0.06 * H * H and 0.35 <= bw / max(1, bh) <= 2.8:
            dots.append(bx + bw / 2)
            strip[lab == i] = 0
    # digits are cut on the upper 3/4 of the row only: a decimal point (even one glued to a digit) sits at the very bottom and
    # would otherwise bridge the gap between two digits
    col = (strip[: int(0.74 * H)] > 0).sum(axis=0)
    on = col > 0
    runs, start = [], None
    for x, o in enumerate(list(on) + [False]):
        if o and start is None:
            start = x
        elif not o and start is not None:
            runs.append([start, x])
            start = None
    merged = []                               # join pieces of one digit split by a tiny gap (broken stroke)
    for r in runs:
        if merged and r[0] - merged[-1][1] <= max(1, int(0.04 * H)):
            merged[-1][1] = r[1]
        else:
            merged.append(r)
    items = []
    for x0, x1 in merged:
        piece = strip[:, x0:x1]
        ys = np.nonzero(piece.sum(axis=1))[0]
        top, bot = int(ys.min()), int(ys.max()) + 1
        w, hh = x1 - x0, bot - top
        if hh < 0.3 * H and top > 0.6 * H and w < 0.3 * H:
            items.append(("dot", x0, x1))     # decimal point: small, on the baseline
            continue
        if hh < 0.25 * H and w < 0.2 * H:
            continue                          # a speck between digits
        if hh < 0.6 * H:
            return None                       # a part of something that is not a full digit -> unclear
        items.append(("digit", x0, x1))
    digits = [i for i in items if i[0] == "digit"]
    if not digits:
        return None
    wide = [x1 - x0 for _, x0, x1 in digits if x1 - x0 > 0.3 * H]
    ref = float(np.median(wide)) if wide else 0.5 * H
    if any((x1 - x0 > 1.45 * ref and x1 - x0 > 0.75 * H) or x1 - x0 > 0.9 * H for _, x0, x1 in digits):
        return None                           # two digits joined into one shape (a 7-segment digit is narrower than tall): refuse
    # the lifted-out decimal point goes after the digits left of it (only one point, only between digits)
    if dots:
        xs = sorted(dots)
        if len(xs) == 1:
            before = sum(1 for _, x0, x1 in digits if (x0 + x1) / 2 < xs[0])
            if 0 < before < len(digits):
                items.append(("dot", xs[0], xs[0]))
                items.sort(key=lambda it: (it[1] + it[2]) / 2)
            else:
                return None                   # a point with no digit after it (or before it): a digit is missing from the photo
        else:
            return None                       # two points on one display: not a weight
    out, dot_after, cols = [], None, []
    for kind, x0, x1 in items:
        if kind == "dot":
            if out and dot_after is None:
                dot_after = len(out)
            continue
        cols.append((x0, x1))
        w = x1 - x0
        if w < 0.55 * ref and w < 0.3 * H:   # narrow full-height column = "1"
            out.append("1")
            continue
        box = strip[:, x0:x1].copy()
        # a decimal point touching the bottom-right of this digit: cut it off
        n, lab, st, _ = cv2.connectedComponentsWithStats((box > 0).astype(np.uint8))
        for i in range(1, n):
            bx, by, bw, bh, area = st[i]
            if by > 0.72 * H and bh < 0.25 * H and bw < 0.25 * H and bx > 0.55 * w and area < 0.04 * H * H:
                box[lab == i] = 0
                if dot_after is None:
                    dot_after = len(out) + 1
        xs = np.nonzero(box.sum(axis=0))[0]
        if len(xs):
            box = box[:, xs.min():xs.max() + 1]
            w = box.shape[1]
        lit = ""
        for name, (fx0, fx1, fy0, fy1) in BARS.items():
            reg = box[int(fy0 * H):max(int(fy0 * H) + 1, int(fy1 * H)), int(fx0 * w):max(int(fx0 * w) + 1, int(fx1 * w))]
            frac = float((reg > 0).mean()) if reg.size else 0.0
            if frac >= BAR_ON:
                lit += name
            elif frac > BAR_OFF:
                return None                   # a half-lit bar position (glare, a glued dot, a smudge): refuse, never guess
        d = TABLE.get(lit)
        if d is None:
            return None
        out.append(d)
    text = "".join(out)
    has_dot = dot_after is not None and 0 < dot_after < len(out)
    if has_dot:
        text = text[:dot_after] + "." + text[dot_after:]
    return {"text": text, "dot": has_dot, "y0": y0, "y1": y1, "cols": cols}


def find_dot(gray: np.ndarray, r: dict) -> Optional[int]:
    """No dot in the binary image (small / soft photo): look for one small bright spot on the baseline in the gaps between digits.
    gray = brightness of the bar cores, upright like the binary image. Returns the digit count before the dot, or None."""
    y0, y1, cols = r["y0"], r["y1"], r["cols"]
    H = y1 - y0
    if len(cols) < 2 or H < 8:
        return None
    strokes = gray[y0:y1][gray[y0:y1] > 0]
    if not strokes.size:
        return None
    ref = float(np.percentile(strokes, 90))         # brightness of a lit bar
    scores = []
    for i in range(len(cols) - 1):
        a, b = cols[i][1], cols[i + 1][0]
        m = int((b - a) / 8)                        # stay off the digits' own edges
        a, b = a + m, b - m
        if b - a < 2:
            scores.append(0.0)
            continue
        ya, yb = int(y1 - 0.3 * H), min(gray.shape[0], int(y1 + 0.08 * H))
        win = gray[ya:yb, a:b]
        if not win.size:
            scores.append(0.0)
            continue
        scores.append(float(win.max()))
    best = int(np.argmax(scores))
    top = scores[best]
    rest = sorted(scores)[:-1]
    second = rest[-1] if rest else 0.0
    if top >= 0.45 * ref and top >= 1.6 * max(second, 1.0):
        return best + 1
    return None


def rotate(img: np.ndarray, deg: float, nearest: bool = False) -> np.ndarray:
    h, w = img.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2, h / 2), deg, 1.0)
    return cv2.warpAffine(img, m, (w, h), flags=cv2.INTER_NEAREST if nearest else cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def tilt_of(b: np.ndarray) -> float:
    """Angle (degrees, for rotate()) that makes the digit row level: the smallest rectangle around all lit bars of the row
    lies along the row (the row is much wider than tall)."""
    pts = cv2.findNonZero((b > 0).astype(np.uint8))
    if pts is None or len(pts) < 30:
        return 0.0
    (_, _), (rw, rh), ang = cv2.minAreaRect(pts)
    if rw < rh:
        ang -= 90
    while ang <= -45:
        ang += 180
    while ang > 135:
        ang -= 180
    if ang > 45:
        ang -= 180
    return float(ang) if abs(ang) <= 30 else 0.0


def level(crop: np.ndarray, g: np.ndarray, blob_h: int):
    """A tilted photo: level the digit row. The angle is measured on the CLEANED digit row only (tape, labels and scratches
    removed) - a sticker next to the display would otherwise skew it."""
    first = otsu(crop.min(axis=2)) & g
    if (first > 0).sum() <= 30:
        return crop, g
    gy, gx = np.nonzero(g)
    area = (int(gx.min()), int(gy.min()), int(gx.max()), int(gy.max())) if len(gx) else None
    row = clean(drop_thick(first, blob_h), g, area)
    if row is None or isinstance(row, str) or (row > 0).sum() <= 30:
        row = first
    a = tilt_of(row)
    if abs(a) >= 1.5:
        return rotate(crop, a), rotate(g, a, nearest=True)
    return crop, g


def glow_area(glow: np.ndarray, blob_h: int) -> np.ndarray:
    # the glow mask has holes where the bar cores are white: close + dilate so the whole lit area counts
    kk = max(9, int(0.15 * blob_h)) | 1
    ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (kk, kk))
    return cv2.dilate(cv2.morphologyEx(glow.astype(np.uint8) * 255, cv2.MORPH_CLOSE, ker), ker)


def row_extent(crop: np.ndarray, glow: np.ndarray, blob_h: int):
    """Left / right end (x0, x1, row height) of the digit row in this crop, from the cleanest stroke map - used on the WIDEST crop to
    check that a narrower crop holds the whole number. Returns CUT when the row touches the crop edge, None when no row is found."""
    g = glow_area(glow, blob_h)
    crop, g = level(crop, g, blob_h)   # exactly like read(), so the row is measured on the same picture that is read
    gy, gx = np.nonzero(g)
    area = (int(gx.min()), int(gy.min()), int(gx.max()), int(gy.max())) if len(gx) else None
    extents, cuts = [], 0
    for b in (otsu(crop.min(axis=2)), otsu(cv2.morphologyEx(crop.min(axis=2), cv2.MORPH_TOPHAT,
                                                          cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (max(5, int(blob_h * 0.22)) | 1,) * 2)))):
        c = clean(drop_thick(b, blob_h), g, area)
        if isinstance(c, str):
            cuts += 1                 # counted: only when both maps agree is the row really cut (one map can be a panel edge)
            continue
        if c is None:
            continue
        # only digit-height marks (bars, whole digits) mark the ends of the row - a scratch or reflection line on the glass does not
        n, _, st, _ = cv2.connectedComponentsWithStats((c > 0).astype(np.uint8))
        if n <= 1:
            continue
        hs = st[1:, cv2.CC_STAT_HEIGHT]
        tall = [st[i] for i in range(1, n) if st[i][3] >= 0.3 * hs.max() and st[i][3] >= 1.2 * st[i][2] or st[i][3] >= 0.6 * hs.max()]
        if tall:
            x0 = min(t[0] for t in tall); x1 = max(t[0] + t[2] for t in tall)
            y0 = min(t[1] for t in tall); y1 = max(t[1] + t[3] for t in tall)
            extents.append((int(x0), int(x1), int(y1 - y0)))
    if cuts >= 2:
        return CUT
    if not extents:
        return None
    return (min(e[0] for e in extents), max(e[1] for e in extents), max(e[2] for e in extents))


MIN_BLOB_H = 140   # small displays are enlarged to about this height first (thin bars and the dot survive the threshold)


def read(crop: np.ndarray, glow: np.ndarray, blob_h: int, debug: Optional[list] = None) -> list[tuple[str, str]]:
    """Every reading of one display crop: [(method, '112.2'), ...]. The caller votes.
    A reading of CUT means a digit touches the edge of this crop: the display goes on outside it, so the caller must not trust
    a narrower crop of the same display either."""
    found = []
    if blob_h < MIN_BLOB_H:
        k = MIN_BLOB_H / max(1, blob_h)
        crop = cv2.resize(crop, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC)
        glow = cv2.resize(glow.astype(np.uint8), (crop.shape[1], crop.shape[0]), interpolation=cv2.INTER_NEAREST) > 0
        blob_h = int(blob_h * k)
    g = glow_area(glow, blob_h)
    crop, g = level(crop, g, blob_h)
    # brightness of the bar cores (for the decimal point search), only inside the display
    kk = max(5, int(blob_h * 0.22)) | 1
    core = cv2.morphologyEx(crop.min(axis=2), cv2.MORPH_TOPHAT, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (kk, kk)))
    core = (core.astype(np.float32) * (g > 0))
    gy, gx = np.nonzero(g)
    area = (int(gx.min()), int(gy.min()), int(gx.max()), int(gy.max())) if len(gx) else None   # the lit display's box
    # (joining broken bars with a closing step was tried: it made dim photos read more often but merged narrow "1"s into the
    #  next digit - a lost digit is far worse than "retake the photo", so it is not used)
    for name, b in stroke_maps(crop, blob_h, g):
        if (b > 0).mean() < 0.002:
            continue
        b = drop_thick(b, blob_h)
        c = clean(b, g, area)
        if isinstance(c, str):        # CUT:<sides>: the display goes on outside this crop
            found.append((name, c))
            continue
        if c is None:
            continue
        s = slant_of(c)
        up = shear(c, s)
        r = decode(up)
        if r and not r["dot"]:
            at = find_dot(shear_gray(core, s), r)
            if at is not None:
                t = r["text"]
                r = {**r, "text": t[:at] + "." + t[at:], "dot": True}
        if debug is not None:
            debug.append((name, up, r["text"] if r else None))
        if r:
            found.append((name, r["text"]))
    return found
