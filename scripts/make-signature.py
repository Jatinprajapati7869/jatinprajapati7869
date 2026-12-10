#!/usr/bin/env python3
"""True single-nib pen-trajectory calligraphic signature generator for "Jatin".

Instead of wiping a font silhouette left-to-right, simulates a real fountain pen nib
tracing human writing order (J sweep -> bottom loop -> a -> t stem -> i stem -> n ->
brief pen lift -> t-crossbar -> i-dot) with real flex-nib pressure modulation
(thicker downstrokes, hairline upstrokes, tapered entry/exit).

Generates:
  - data/signature.json (default active style, 90 progressive frames, end=2.75s)
  - .scratch/signatures/style-{a,b,c,d}.json
  - .scratch/signatures/sig-{a,b,c,d}-{light,dark}.svg (live-animated preview cards)
  - .scratch/sig-styles-compare.png (4-style bakeoff + 6-stage pen-order proof)

Usage:
  python scripts/make-signature.py [--style a|b|c|d]
"""
import argparse
import json
import math
from pathlib import Path
from PIL import Image, ImageDraw


def catmull_rom_chain(pts: list[tuple[float, float, float]], seg_samples: int = 18) -> list[tuple[float, float, float]]:
    """Centripetal Catmull-Rom spline through (x, y, pressure) control points."""
    if len(pts) < 2:
        return pts[:]
    # Pad endpoints with phantom points for smooth natural tangent at start/end
    p0 = (2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1], pts[0][2])
    pn = (2 * pts[-1][0] - pts[-2][0], 2 * pts[-1][1] - pts[-2][1], pts[-1][2])
    ext = [p0] + pts + [pn]
    out: list[tuple[float, float, float]] = []
    for i in range(1, len(ext) - 2):
        a, b, c, d = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        # Arc-length adaptive sample count so long sweeps stay silky smooth
        dist = math.hypot(c[0] - b[0], c[1] - b[1])
        n = max(6, min(36, int(round(dist / 12.0)) + 4, seg_samples * 2))
        for j in range(n):
            t = j / n
            t2 = t * t
            t3 = t2 * t
            x = 0.5 * ((2 * b[0]) + (-a[0] + c[0]) * t + (2 * a[0] - 5 * b[0] + 4 * c[0] - d[0]) * t2 + (-a[0] + 3 * b[0] - 3 * c[0] + d[0]) * t3)
            y = 0.5 * ((2 * b[1]) + (-a[1] + c[1]) * t + (2 * a[1] - 5 * b[1] + 4 * c[1] - d[1]) * t2 + (-a[1] + 3 * b[1] - 3 * c[1] + d[1]) * t3)
            pr = b[2] * (1 - t) + c[2] * t
            out.append((x, y, pr))
    out.append(pts[-1])
    return out


def resample_uniform(pts: list[tuple[float, float, float]], step: float = 4.5) -> list[tuple[float, float, float]]:
    if len(pts) < 2:
        return pts[:]
    cum = [0.0]
    for i in range(1, len(pts)):
        cum.append(cum[-1] + math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
    total = cum[-1]
    if total < 1e-3:
        return pts[:]
    n = max(4, int(round(total / step)))
    out = []
    idx = 0
    for k in range(n + 1):
        target = (k / n) * total
        while idx < len(cum) - 2 and cum[idx + 1] < target:
            idx += 1
        span = cum[idx + 1] - cum[idx]
        u = (target - cum[idx]) / span if span > 1e-6 else 0.0
        a, b = pts[idx], pts[idx + 1]
        out.append((a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u))
    return out


def compute_ribbon_sides(
    pts: list[tuple[float, float, float]],
    base_w: float,
    contrast: float,
    nib_angle: float = 0.55,
) -> tuple[list[tuple[float, float]], list[tuple[float, float]]]:
    """Compute left and right outline rails for a calligraphic nib along pts."""
    n = len(pts)
    left: list[tuple[float, float]] = []
    right: list[tuple[float, float]] = []
    # Precompute smooth widths
    raw_w = []
    for i in range(n):
        p_prev = pts[max(0, i - 1)]
        p_next = pts[min(n - 1, i + 1)]
        tx, ty = p_next[0] - p_prev[0], p_next[1] - p_prev[1]
        tl = math.hypot(tx, ty) or 1.0
        tx, ty = tx / tl, ty / tl
        # Flex nib: downstrokes (ty > 0) swell thick, upstrokes (ty < 0) stay hairline
        down = max(0.0, ty)
        # Slight nib-angle modulation for authentic oblique fountain pen feel
        ang_mod = abs(math.sin(math.atan2(ty, tx) - nib_angle))
        w = base_w * pts[i][2] * (1.0 - contrast * 0.52 + contrast * (0.62 * down + 0.38 * ang_mod))
        # Taper start and end softly
        t = i / max(1, n - 1)
        taper = min(1.0, t / 0.035) * min(1.0, (1.0 - t) / 0.045)
        raw_w.append(max(1.4, w * (0.28 + 0.72 * taper)))

    # Moving average on width to prevent sharp pinches at tight turns
    widths = []
    for i in range(n):
        a, b = max(0, i - 2), min(n, i + 3)
        widths.append(sum(raw_w[a:b]) / (b - a))

    # Clamp half-width by local radius of curvature so the ribbon NEVER self-intersects under fill-rule="evenodd"!
    for i in range(n):
        p0 = pts[max(0, i - 1)]
        p1 = pts[i]
        p2 = pts[min(n - 1, i + 1)]
        v1x, v1y = p1[0] - p0[0], p1[1] - p0[1]
        v2x, v2y = p2[0] - p1[0], p2[1] - p1[1]
        l1, l2 = math.hypot(v1x, v1y) or 1.0, math.hypot(v2x, v2y) or 1.0
        cross = abs(v1x * v2y - v1y * v2x)
        dot = v1x * v2x + v1y * v2y
        # Angle turn; sharp hairpins smoothly pinch to hairline nib edge
        cos_a = max(-1.0, min(1.0, dot / (l1 * l2)))
        if cos_a < 0.85:
            turn_factor = max(0.22, (cos_a + 1.0) * 0.5)
            widths[i] *= turn_factor
        tx, ty = p2[0] - p0[0], p2[1] - p0[1]
        tl = math.hypot(tx, ty) or 1.0
        nx, ny = -ty / tl, tx / tl
        hw = widths[i] * 0.5
        left.append((p1[0] + nx * hw, p1[1] + ny * hw))
        right.append((p1[0] - nx * hw, p1[1] - ny * hw))
    return left, right


def ribbon_segment_path(left: list[tuple[float, float]], right: list[tuple[float, float]], i0: int, i1: int, stride: int = 1) -> str:
    """Emit closed SVG polygon path for ribbon slice [i0..i1]."""
    if i1 <= i0:
        return ""
    idxs = list(range(i0, i1, stride))
    if idxs[-1] != i1:
        idxs.append(i1)
    poly = [left[i] for i in idxs] + [right[i] for i in reversed(idxs)]
    parts = [f"M{round(poly[0][0], 1)} {round(poly[0][1], 1)}"]
    for x, y in poly[1:]:
        parts.append(f"L{round(x, 1)} {round(y, 1)}")
    parts.append("Z")
    return "".join(parts)


# ==============================================================================
# 4 DISTINCT HAND-CRAFTED "Jatin" PEN TRAJECTORIES (TRUE HUMAN WRITING ORDER)
# Coordinates in ~1500 x 540 space; each stroke is a list of (x, y, pressure)
# ==============================================================================
def style_a_wide_sweep() -> tuple[str, float, float, list[list[tuple[float, float, float]]]]:
    """Style A — Chimney-inspired wide sweeping signature: dramatic sweeping J, sleek connected atin, long sweeping t-bar."""
    # Stroke 1: continuous J -> a -> t -> i -> n
    main = [
        # Capital J: upper left hook -> wide sweeping top arch -> bold diagonal down -> sweeping belly loop -> crossing up into 'a'
        (215, 192, 0.55), (155, 152, 0.70), (225, 82, 0.85), (385, 50, 0.90), (500, 62, 1.00),
        (465, 145, 1.15), (392, 265, 1.20), (312, 390, 1.15), (222, 476, 1.00),
        (132, 494, 0.85), (96, 442, 0.72), (146, 368, 0.72), (275, 314, 0.78), (430, 286, 0.80),
        # Entry into 'a': up over crown -> loop back left -> bottom oval -> close up -> down stem -> exit
        (560, 272, 0.78), (640, 250, 0.82), (610, 232, 0.72), (542, 256, 0.92),
        (518, 316, 1.05), (566, 344, 0.90), (636, 304, 0.72), (664, 254, 0.70),
        (652, 314, 1.05), (674, 342, 0.88), (748, 318, 0.72),
        # 't': sweep up tall ascender with tiny graceful cursive loop -> straight down shaded stem -> curve out
        (820, 235, 0.65), (866, 134, 0.58), (892, 108, 0.62), (898, 128, 0.78),
        (864, 214, 1.12), (832, 312, 1.10), (856, 344, 0.88), (930, 318, 0.72),
        # 'i': short up -> gentle top turn -> down stem -> glide into 'n'
        (980, 258, 0.62), (996, 242, 0.68), (998, 260, 0.82), (976, 314, 1.05), (998, 342, 0.88), (1064, 310, 0.72),
        # 'n': first arch -> valley -> second arch -> sweeping graceful exit tail
        (1112, 256, 0.76), (1134, 244, 0.82), (1136, 266, 0.96), (1114, 322, 1.05), (1120, 336, 0.76),
        (1158, 282, 0.70), (1216, 246, 0.85), (1236, 266, 1.02), (1218, 322, 1.05),
        (1248, 344, 0.88), (1338, 326, 0.72), (1446, 288, 0.50),
    ]
    # Stroke 2: long confident sweeping t-crossbar (drawn AFTER the word, like Chimney!)
    t_bar = [
        (760, 184, 0.70), (860, 174, 0.95), (985, 165, 0.90), (1105, 158, 0.65), (1185, 155, 0.40),
    ]
    # Stroke 3: crisp i-dot
    i_dot = [
        (1010, 198, 0.95), (1022, 190, 1.15), (1030, 196, 0.80),
    ]
    return ("Wide Sweep (Chimney Rhythm)", 22.0, 0.52, [main, t_bar, i_dot])


def style_b_copperplate() -> tuple[str, float, float, list[list[tuple[float, float, float]]]]:
    """Style B — Classic Copperplate Flex-Nib: pronounced thick downstrokes, hairline upstrokes, graceful verticality."""
    main = [
        # Regal capital J
        (275, 146, 0.45), (345, 76, 0.65), (460, 48, 0.80), (508, 72, 1.05),
        (460, 175, 1.30), (390, 300, 1.35), (318, 424, 1.25), (242, 492, 0.95),
        (178, 488, 0.70), (176, 428, 0.55), (254, 354, 0.55), (398, 294, 0.58),
        # 'a'
        (536, 266, 0.58), (618, 232, 0.65), (582, 214, 0.58), (510, 248, 1.00),
        (488, 322, 1.25), (540, 356, 0.85), (614, 304, 0.55), (654, 236, 0.52),
        (632, 316, 1.25), (656, 354, 0.80), (734, 312, 0.55),
        # 't'
        (802, 220, 0.50), (866, 102, 0.48), (882, 86, 0.70),
        (842, 206, 1.30), (808, 320, 1.25), (838, 356, 0.80), (916, 312, 0.55),
        # 'i'
        (968, 244, 0.50), (976, 232, 0.72), (950, 318, 1.25), (980, 354, 0.80), (1050, 306, 0.55),
        # 'n'
        (1098, 246, 0.68), (1114, 236, 0.85), (1088, 324, 1.25), (1086, 344, 0.70),
        (1134, 276, 0.55), (1198, 234, 0.78), (1216, 260, 1.18), (1192, 328, 1.25),
        (1224, 356, 0.82), (1304, 326, 0.58), (1388, 274, 0.40),
    ]
    t_bar = [
        (784, 168, 0.55), (868, 158, 0.85), (964, 150, 0.70), (1032, 146, 0.42),
    ]
    i_dot = [
        (992, 182, 0.90), (1006, 174, 1.25), (1012, 182, 0.75),
    ]
    return ("Copperplate Flex-Nib", 25.0, 0.86, [main, t_bar, i_dot])


def style_c_ink_brush() -> tuple[str, float, float, list[list[tuple[float, float, float]]]]:
    """Style C — Minimalist Japanese Ink Brush: clean, airy, understated modern monoline-tapered strokes."""
    # Stroke 1: clean architectural J
    j_stroke = [
        (180, 134, 0.70), (310, 114, 0.85), (440, 108, 0.90), (470, 114, 0.95),
        (434, 206, 1.05), (376, 320, 1.08), (308, 412, 1.00), (222, 458, 0.88),
        (146, 444, 0.74), (132, 392, 0.55),
    ]
    # Stroke 2: clean connected 'atin'
    atin = [
        (586, 266, 0.80), (540, 248, 0.82), (484, 282, 0.95), (484, 342, 0.98),
        (542, 352, 0.85), (602, 304, 0.75), (618, 262, 0.78), (610, 332, 1.00),
        (634, 352, 0.82), (710, 322, 0.70),
        # 't'
        (776, 224, 0.68), (812, 136, 0.68), (818, 126, 0.82),
        (796, 236, 1.02), (784, 330, 1.00), (812, 352, 0.82), (890, 324, 0.70),
        # 'i'
        (938, 268, 0.70), (944, 258, 0.82), (932, 328, 1.00), (956, 350, 0.82), (1026, 318, 0.70),
        # 'n'
        (1070, 268, 0.82), (1080, 260, 0.90), (1064, 336, 1.02), (1066, 346, 0.75),
        (1108, 290, 0.72), (1168, 260, 0.88), (1186, 286, 0.98), (1176, 336, 1.00),
        (1208, 352, 0.82), (1296, 336, 0.66), (1388, 312, 0.42),
    ]
    t_bar = [
        (736, 198, 0.72), (818, 190, 0.92), (904, 184, 0.75), (954, 182, 0.48),
    ]
    i_dot = [
        (954, 206, 0.92), (964, 198, 1.08), (970, 205, 0.78),
    ]
    return ("Minimalist Ink Brush", 18.0, 0.34, [j_stroke, atin, t_bar, i_dot])


def style_d_flourish() -> tuple[str, float, float, list[list[tuple[float, float, float]]]]:
    """Style D — Editorial Underline Flourish: expressive cursive Jatin whose exit sweeps back underneath."""
    main = [
        # Sweeping capital J
        (200, 170, 0.55), (272, 92, 0.78), (412, 54, 0.92), (484, 72, 1.05),
        (444, 166, 1.18), (376, 276, 1.22), (304, 382, 1.14), (222, 444, 0.95),
        (146, 438, 0.78), (144, 376, 0.68), (234, 314, 0.72), (410, 278, 0.75),
        # 'a'
        (542, 260, 0.75), (618, 236, 0.80), (586, 218, 0.70), (522, 246, 0.95),
        (500, 306, 1.10), (548, 332, 0.90), (614, 290, 0.70), (644, 240, 0.68),
        (630, 302, 1.10), (654, 330, 0.85), (728, 304, 0.70),
        # 't'
        (796, 220, 0.62), (852, 118, 0.60), (866, 102, 0.78),
        (834, 204, 1.16), (806, 302, 1.12), (832, 332, 0.86), (906, 304, 0.70),
        # 'i'
        (958, 246, 0.64), (966, 234, 0.78), (944, 302, 1.10), (968, 330, 0.86), (1036, 298, 0.70),
        # 'n' -> sweeping exit loop curving gracefully back under 'atin' as a light underline!
        (1086, 246, 0.78), (1102, 238, 0.88), (1080, 308, 1.10), (1080, 326, 0.78),
        (1122, 272, 0.70), (1182, 236, 0.84), (1202, 258, 1.06), (1182, 312, 1.10),
        (1214, 334, 0.88), (1320, 318, 0.72), (1412, 344, 0.68), (1374, 394, 0.66),
        (1190, 424, 0.64), (930, 434, 0.60), (670, 432, 0.50), (470, 422, 0.35),
    ]
    t_bar = [
        (762, 174, 0.68), (856, 164, 0.94), (968, 156, 0.84), (1052, 152, 0.52),
    ]
    i_dot = [
        (984, 186, 0.92), (996, 178, 1.15), (1002, 185, 0.78),
    ]
    return ("Editorial Flourish", 22.0, 0.58, [main, t_bar, i_dot])


STYLES = {
    "a": style_a_wide_sweep,
    "b": style_b_copperplate,
    "c": style_c_ink_brush,
    "d": style_d_flourish,
}


def build_signature_json(style_key: str) -> tuple[dict, str]:
    label, base_w, contrast, raw_strokes = STYLES[style_key]()

    # Interpolate and uniformly resample every stroke
    sampled_strokes = [resample_uniform(catmull_rom_chain(st), step=4.5) for st in raw_strokes]
    ribbons = [compute_ribbon_sides(st, base_w, contrast) for st in sampled_strokes]

    # Normalize bounding box cleanly to (0, 0) .. (width, height) with width = 1500
    all_pts = [p for left, right in ribbons for p in (left + right)]
    min_x = min(p[0] for p in all_pts)
    max_x = max(p[0] for p in all_pts)
    min_y = min(p[1] for p in all_pts)
    max_y = max(p[1] for p in all_pts)
    scale = 1500.0 / (max_x - min_x)
    width = round((max_x - min_x) * scale, 1)
    height = round((max_y - min_y) * scale, 1)

    norm_ribbons = [
        (
            [((x - min_x) * scale, (y - min_y) * scale) for x, y in left],
            [((x - min_x) * scale, (y - min_y) * scale) for x, y in right],
        )
        for left, right in ribbons
    ]

    # Full crisp unified outline
    full_d = " ".join(ribbon_segment_path(l, r, 0, len(l) - 1, stride=2) for l, r in norm_ribbons)

    # Distribute 90 frames across strokes proportionally to length, with realistic pen-lift pauses!
    N_FRAMES = 90
    END_SEC = 2.75
    stroke_lens = [max(1, len(l) - 1) for l, _ in norm_ribbons]
    total_len = sum(stroke_lens)
    lift_pause = 0.11  # seconds between pen lifts
    draw_time = END_SEC - lift_pause * (len(norm_ribbons) - 1)

    # Allocate frames per stroke (at least 2 frames for dot, 6+ for crossbar)
    counts = []
    for idx, sl in enumerate(stroke_lens):
        if sl < 12:
            counts.append(2)
        else:
            counts.append(max(5, round(N_FRAMES * sl / total_len)))
    # Adjust largest stroke so total == N_FRAMES
    diff = N_FRAMES - sum(counts)
    biggest = max(range(len(counts)), key=lambda i: counts[i])
    counts[biggest] += diff

    frames = []
    t_cursor = 0.0
    for s_idx, ((left, right), n_fr) in enumerate(zip(norm_ribbons, counts)):
        sl = len(left) - 1
        s_dur = draw_time * (n_fr / N_FRAMES)
        for k in range(n_fr):
            i0 = int(round((k / n_fr) * sl))
            i1 = int(round(((k + 1) / n_fr) * sl))
            # Slight overlap with previous/next slice guarantees zero hairline gaps!
            a0 = max(0, i0 - 1)
            a1 = min(sl, i1 + 1)
            d_seg = ribbon_segment_path(left, right, a0, a1, stride=1)
            if d_seg:
                frames.append({
                    "at": round(t_cursor + (k / n_fr) * s_dur, 3),
                    "d": d_seg,
                })
        t_cursor += s_dur + lift_pause

    sig = {
        "source": f"Jatin pen-trajectory signature ({label}) generated by scripts/make-signature.py",
        "width": width,
        "height": height,
        "d": full_d,
        "end": END_SEC,
        "frames": frames,
    }
    return sig, label


def build_preview_svg(sig: dict, dark: bool) -> str:
    """Standalone live-animated SVG matching scripts/render.mjs footer signature timing."""
    w, h = 320, round(320 * sig["height"] / sig["width"]) + 28
    sign_w = 270
    k = sign_w / sig["width"]
    sign_h = sig["height"] * k
    sign_x = (w - sign_w) / 2
    sign_y = 14
    fg = "#f0f6fc" if dark else "#1f2328"
    bg = "#0d1117" if dark else "#ffffff"
    cycle, lead = 7.0, 0.35
    at = lambda s: f"{round(((s + lead) / cycle) * 1e4) / 100}%"
    css = (
        "".join(f"@keyframes f{i}{{0%{{opacity:0}}{at(fr['at'])},100%{{opacity:1}}}}" for i, fr in enumerate(sig["frames"]))
        + f".fr{{animation-duration:{cycle}s;animation-timing-function:step-end;animation-iteration-count:infinite}}"
        + f"@keyframes fin{{0%{{opacity:0}}{at(sig['end'] + 0.06)},100%{{opacity:1}}}}.fin{{animation:fin {cycle}s step-end infinite}}"
        + f"@keyframes fd{{0%,90%{{opacity:1}}96%,100%{{opacity:0}}}}.fd{{animation:fd {cycle}s linear infinite}}"
    )
    paths = "".join(f'<path class="fr" style="animation-name:f{i}" d="{fr["d"]}"/>' for i, fr in enumerate(sig["frames"]))
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">'
        f'<style>{css}</style><rect width="{w}" height="{h}" fill="{bg}"/>'
        f'<g class="fd" fill="{fg}" fill-rule="nonzero" transform="translate({sign_x:.1f} {sign_y:.1f}) scale({k:.4f})">'
        f'{paths}<path class="fin" d="{sig["d"]}"/></g></svg>\n'
    )


def draw_svg_paths_pil(draw: ImageDraw.ImageDraw, d_str: str, ox: float, oy: float, sc: float, fill: str) -> None:
    """Minimal M/L/Z polygon renderer for visual comparison sheets."""
    import re
    for sub in d_str.split("Z"):
        sub = sub.strip()
        if not sub:
            continue
        nums = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", sub)]
        if len(nums) >= 6:
            pts = [(ox + nums[i] * sc, oy + nums[i + 1] * sc) for i in range(0, len(nums) - 1, 2)]
            draw.polygon(pts, fill=fill)


def render_comparison_sheet(root: Path, built: dict[str, tuple[dict, str]]) -> None:
    cw, ch = 560, 210
    sheet = Image.new("RGB", (cw * 2, ch * 4), "#ffffff")
    draw = ImageDraw.Draw(sheet)

    # Top 2 rows: all 4 signature styles full static
    for idx, key in enumerate(["a", "b", "c", "d"]):
        sig, label = built[key]
        ox = (idx % 2) * cw
        oy = (idx // 2) * ch
        draw.rectangle([ox, oy, ox + cw - 1, oy + ch - 1], outline="#e2e6ec")
        draw.text((ox + 16, oy + 10), f"Style {key.upper()}: {label} ({len(sig['frames'])} frames)", fill="#4b6fff")
        sc = min((cw - 60) / sig["width"], (ch - 52) / sig["height"])
        px = ox + (cw - sig["width"] * sc) / 2
        py = oy + 32 + (ch - 40 - sig["height"] * sc) / 2
        draw_svg_paths_pil(draw, sig["d"], px, py, sc, "#1f2328")

    # Bottom 2 rows: 6-step pen-writing progression of Style A (proving true nib order!)
    sig_a, _ = built["a"]
    pw, ph = 373, 210
    times = [0.35, 0.80, 1.25, 1.75, 2.25, 2.75]
    for idx, tm in enumerate(times):
        ox = (idx % 3) * pw
        oy = ch * 2 + (idx // 3) * ph
        draw.rectangle([ox, oy, ox + pw - 1, oy + ph - 1], outline="#e2e6ec")
        draw.text((ox + 12, oy + 10), f"Style A pen progress: t = {tm:.2f}s", fill="#4b6fff")
        sc = min((pw - 36) / sig_a["width"], (ph - 48) / sig_a["height"])
        px = ox + (pw - sig_a["width"] * sc) / 2
        py = oy + 30 + (ph - 38 - sig_a["height"] * sc) / 2
        for fr in sig_a["frames"]:
            if fr["at"] <= tm + 1e-6:
                draw_svg_paths_pil(draw, fr["d"], px, py, sc, "#1f2328")

    out = root / ".scratch/sig-styles-compare.png"
    sheet.save(out)
    print(f"wrote {out}")


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description="Generate pen-trajectory animated Jatin signatures.")
    parser.add_argument("--style", choices=["a", "b", "c", "d"], default="a", help="Active style written to data/signature.json")
    args = parser.parse_args()

    sig_dir = root / ".scratch/signatures"
    sig_dir.mkdir(parents=True, exist_ok=True)
    built = {}
    for key in ["a", "b", "c", "d"]:
        sig, label = build_signature_json(key)
        built[key] = (sig, label)
        (sig_dir / f"style-{key}.json").write_text(json.dumps(sig, indent=1) + "\n", encoding="utf-8")
        (sig_dir / f"sig-{key}-light.svg").write_text(build_preview_svg(sig, False), encoding="utf-8")
        (sig_dir / f"sig-{key}-dark.svg").write_text(build_preview_svg(sig, True), encoding="utf-8")

    active_sig, active_label = built[args.style]
    out_path = root / "data/signature.json"
    out_path.write_text(json.dumps(active_sig, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {out_path} (Style {args.style.upper()}: {active_label}, {len(active_sig['frames'])} frames, {out_path.stat().st_size} bytes)")
    render_comparison_sheet(root, built)


if __name__ == "__main__":
    main()
