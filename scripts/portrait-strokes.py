#!/usr/bin/env python3
"""Generate 7-pass oil-paint brush strokes JSON from a portrait photo.

Matches the exact schema expected by scripts/render.mjs:
  {"w": 1000, "h": <int>, "ground": "<rgb3>", "passes": [
    {"width": 100, "soft": 8, "strokes": [[x, y, dx, dy, "rgb3"], ...]},
    ...
  ]}

Usage:
  python scripts/portrait-strokes.py [input_image] [--out data/portrait-strokes.json] [--update-config] [--preview path.png]
"""
import argparse
import json
import math
import random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

PASSES = [
    # (width, soft, count, len_min, len_max, mode)
    (100, 8, 45, 150, 250, "grid"),
    (40, 4.5, 120, 75, 130, "grid_err"),
    (23, 2, 170, 45, 85, "err"),
    (12.5, 0, 285, 28, 55, "err_edge"),
    (6.5, 0, 540, 16, 30, "err_edge"),
    (3.7, 0, 1140, 9, 17, "edge_err"),
    (2.5, 0, 520, 6, 12, "edge"),
]


def rgb_to_hex3(r: float, g: float, b: float) -> str:
    ri = max(0, min(15, round(r / 17.0)))
    gi = max(0, min(15, round(g / 17.0)))
    bi = max(0, min(15, round(b / 17.0)))
    return f"{ri:x}{gi:x}{bi:x}"


def hex3_to_rgb(h: str) -> tuple[int, int, int]:
    return (int(h[0], 16) * 17, int(h[1], 16) * 17, int(h[2], 16) * 17)


def compute_sobel(gray_img: Image.Image) -> tuple[list[float], list[float]]:
    w, h = gray_img.size
    px = list(gray_img.getdata())
    mags = [0.0] * (w * h)
    thetas = [0.0] * (w * h)
    for y in range(1, h - 1):
        row_up = (y - 1) * w
        row_mid = y * w
        row_dn = (y + 1) * w
        for x in range(1, w - 1):
            tl, tc, tr = px[row_up + x - 1], px[row_up + x], px[row_up + x + 1]
            ml, mr = px[row_mid + x - 1], px[row_mid + x + 1]
            bl, bc, br = px[row_dn + x - 1], px[row_dn + x], px[row_dn + x + 1]
            gx = (-tl + tr - 2 * ml + 2 * mr - bl + br)
            gy = (-tl - 2 * tc - tr + bl + 2 * bc + br)
            mag = math.hypot(gx, gy)
            idx = row_mid + x
            mags[idx] = mag
            # Tangent runs perpendicular to gradient
            thetas[idx] = math.atan2(gx, -gy)
    return mags, thetas


def build_strokes(img_path: Path) -> tuple[dict, tuple[int, int]]:
    orig = Image.open(img_path).convert("RGB")
    orig_w, orig_h = orig.size
    out_w = 1000
    out_h = round(out_w * orig_h / orig_w)

    aw = 250
    ah = max(60, round(aw * orig_h / orig_w))
    scale_x = out_w / aw
    scale_y = out_h / ah

    small = orig.resize((aw, ah), Image.Resampling.LANCZOS)
    small_px = list(small.getdata())

    # Mean color for toned canvas ground
    n_px = aw * ah
    mr = sum(p[0] for p in small_px) / n_px
    mg = sum(p[1] for p in small_px) / n_px
    mb = sum(p[2] for p in small_px) / n_px
    ground = rgb_to_hex3(mr, mg, mb)

    # Smoothed luminance for Sobel tangents
    gray = small.convert("L").filter(ImageFilter.GaussianBlur(radius=1.2))
    mags, thetas = compute_sobel(gray)
    max_mag = max(mags) or 1.0

    # Simulated painted canvas on the analysis grid
    canvas = Image.new("RGB", (aw, ah), hex3_to_rgb(ground))
    draw = ImageDraw.Draw(canvas)
    rng = random.Random(42)

    passes_out = []
    for width, soft, count, lmin, lmax, mode in PASSES:
        blur_r = max(0.0, width / 40.0)
        ref_img = small.filter(ImageFilter.GaussianBlur(radius=blur_r)) if blur_r >= 0.6 else small
        ref_px = list(ref_img.getdata())
        can_px = list(canvas.getdata())

        # Compute sampling weights per pixel
        candidates = []
        if mode == "grid":
            cols = max(5, round(math.sqrt(count * aw / ah)))
            rows = max(3, math.ceil(count / cols))
            step_x = aw / cols
            step_y = ah / rows
            pts = []
            for r in range(rows):
                for c in range(cols):
                    gx = int(max(0, min(aw - 1, (c + 0.5 + rng.uniform(-0.42, 0.42)) * step_x)))
                    gy = int(max(0, min(ah - 1, (r + 0.5 + rng.uniform(-0.42, 0.42)) * step_y)))
                    pts.append((gx, gy))
            rng.shuffle(pts)
            chosen = pts[:count]
        else:
            # Score every second pixel for speed, then weighted sample
            weights = []
            coords = []
            stride = 1 if count > 400 else 2
            for y in range(1, ah - 1, stride):
                row_off = y * aw
                for x in range(1, aw - 1, stride):
                    idx = row_off + x
                    rr, rg, rb = ref_px[idx]
                    cr, cg, cb = can_px[idx]
                    err = (abs(rr - cr) + abs(rg - cg) + abs(rb - cb)) / 765.0
                    edge = mags[idx] / max_mag
                    if mode == "grid_err":
                        w_val = 0.25 + err * 2.2
                    elif mode == "err":
                        w_val = 0.08 + (err ** 1.5) * 4.0
                    elif mode == "err_edge":
                        w_val = 0.03 + (err ** 1.4) * 3.0 + (edge ** 1.2) * 1.4
                    elif mode == "edge_err":
                        w_val = 0.01 + (err ** 1.3) * 2.2 + (edge ** 1.4) * 3.0
                    else:  # "edge"
                        w_val = (edge ** 2.2) * 5.0 + (err ** 1.6) * 0.6
                    coords.append((x, y))
                    weights.append(w_val)

            # Sample `count` positions with small jitter
            chosen = rng.choices(coords, weights=weights, k=count)

        strokes = []
        draw_w = max(1, round(width / scale_x))
        for cx, cy in chosen:
            jx = max(0, min(aw - 1, cx + rng.randint(-1, 1)))
            jy = max(0, min(ah - 1, cy + rng.randint(-1, 1)))
            idx = jy * aw + jx
            mag = mags[idx]
            if mag > max_mag * 0.04:
                angle = thetas[idx] + rng.uniform(-0.22, 0.22)
            else:
                angle = rng.uniform(-0.35, 0.35)
            if rng.random() < 0.5:
                angle += math.pi

            length = rng.uniform(lmin, lmax)
            dx = round(math.cos(angle) * length)
            dy = round(math.sin(angle) * length)

            # Start point so stroke centers around (jx, jy)
            ox = round(jx * scale_x - dx * 0.5)
            oy = round(jy * scale_y - dy * 0.5)

            pr, pg, pb = ref_px[idx]
            col3 = rgb_to_hex3(pr, pg, pb)
            strokes.append([ox, oy, dx, dy, col3])

            # Paint onto simulated analysis canvas
            x0 = ox / scale_x
            y0 = oy / scale_y
            x1 = (ox + dx) / scale_x
            y1 = (oy + dy) / scale_y
            draw.line([(x0, y0), (x1, y1)], fill=hex3_to_rgb(col3), width=draw_w)

        if soft >= 2:
            canvas = canvas.filter(ImageFilter.GaussianBlur(radius=max(0.5, soft / 6.0)))
            draw = ImageDraw.Draw(canvas)

        passes_out.append({"width": width, "soft": soft, "strokes": strokes})

    data = {"w": out_w, "h": out_h, "ground": ground, "passes": passes_out}
    return data, (orig_w, orig_h)


def render_preview(data: dict, preview_path: Path) -> None:
    w, h = data["w"], data["h"]
    img = Image.new("RGB", (w, h), hex3_to_rgb(data["ground"]))
    draw = ImageDraw.Draw(img)
    for p in data["passes"]:
        sw = max(1, round(p["width"]))
        for x, y, dx, dy, col3 in p["strokes"]:
            col = hex3_to_rgb(col3)
            draw.line([(x, y), (x + dx, y + dy)], fill=col, width=sw)
            r = sw // 2
            if r >= 2:
                draw.ellipse([x - r, y - r, x + r, y + r], fill=col)
                draw.ellipse([x + dx - r, y + dy - r, x + dx + r, y + dy + r], fill=col)
        if p["soft"] >= 2:
            img = img.filter(ImageFilter.GaussianBlur(radius=p["soft"] * 0.5))
            draw = ImageDraw.Draw(img)
    preview_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(preview_path)


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description="Generate 7-pass oil-paint strokes from a portrait photo.")
    parser.add_argument("image", nargs="?", default=str(root / "data/photos/portrait.jpg"), help="Path to portrait photo")
    parser.add_argument("--out", default=str(root / "data/portrait-strokes.json"), help="Output JSON path")
    parser.add_argument("--update-config", action="store_true", help="Update portrait w/h in data/config.json")
    parser.add_argument("--preview", default="", help="Optional PNG preview path")
    args = parser.parse_args()

    img_path = Path(args.image)
    if not img_path.exists():
        raise SystemExit(f"Portrait photo not found: {img_path}")

    data, (orig_w, orig_h) = build_strokes(img_path)
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")

    total = sum(len(p["strokes"]) for p in data["passes"])
    print(f"portrait-strokes: {orig_w}x{orig_h} -> {data['w']}x{data['h']}, ground #{data['ground']}, {total} strokes -> {out_path} ({out_path.stat().st_size} bytes)")

    if args.preview:
        render_preview(data, Path(args.preview))
        print(f"portrait-strokes: wrote preview -> {args.preview}")

    if args.update_config:
        cfg_path = root / "data/config.json"
        cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
        if not cfg.get("portrait"):
            cfg["portrait"] = {
                "file": img_path.name,
                "w": orig_w,
                "h": orig_h,
                "alt": f"{cfg.get('name', 'Author')} portrait",
                "caption": "the author, at dusk",
            }
        else:
            cfg["portrait"]["file"] = img_path.name
            cfg["portrait"]["w"] = orig_w
            cfg["portrait"]["h"] = orig_h
        cfg_path.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"portrait-strokes: updated data/config.json portrait ({orig_w}x{orig_h})")


if __name__ == "__main__":
    main()
