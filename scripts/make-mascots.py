#!/usr/bin/env python3
"""Generate animated pixel-art mascots for Jatin's GitHub profile:
  - data/mascots/bunny.json (42x30: day idle, idle-hop, night sleeping)
  - data/mascots/elfie.json (69x66: Elfaria Albis Serfort from Wistoria, day idle & night sleeping)

Supports two modes:
  1. Default: high-craft hand-authored chibi pixel-art matrices with smooth frame animations.
  2. --from-png: ingests custom PNGs from data/mascots/src/{elfie-day,elfie-night,bunny-day,bunny-night}.png
     using border BFS flood-fill magenta (#FF00FF) chroma-keying, median grid sampling, and palette quantization.

Usage:
  python scripts/make-mascots.py [--from-png] [--check]
"""
import argparse
import json
from collections import Counter, deque
from pathlib import Path
from PIL import Image, ImageDraw

# ==============================================================================
# BUNNY (42x30) — snow-white chibi bunny harmonized with cobalt/ice-blue theme
# ==============================================================================
BUNNY_PALETTE = {
    "K": "#142660",  # dark-navy outline & eye
    "W": "#FFFFFF",  # snow-white fur & eye glint
    "L": "#DCEEFF",  # pale ice-blue fur shading
    "S": "#A8CCF8",  # deeper ice-blue shadow
    "P": "#FF9EC0",  # inner ear & rosy blush pink
    "p": "#FFD4E5",  # soft highlight pink
    "B": "#4E6FFF",  # cobalt blue ear ribbon / nightcap
    "b": "#2E47B5",  # cobalt shadow
    "C": "#7FDBFF",  # cyan sparkle
    "c": "#34A8FF",  # deep cyan sparkle
    "Z": "#96A0BE",  # sleep Z
    "z": "#606A8C",  # sleep z
}

# 42 cols x 30 rows — plump chibi snow bunny with tall tapered ears, tiny cobalt ear ribbon, fluffy tail
BUNNY_IDLE_BASE = [
    "..........................................",  # 00
    "..........................................",  # 01
    "..........................................",  # 02
    "..........................................",  # 03
    "..........................................",  # 04
    ".................KK....KK.................",  # 05
    "................KWWK..KWWK................",  # 06
    "................KWpK..KWpK................",  # 07
    "................KWPWK.KWPWK...............",  # 08
    "................KWPWK.KWPWK...............",  # 09
    "................KWPWK.KWPWK...............",  # 10
    ".................KWWKKBBWWK...............",  # 11
    "..............KKKKWWKKbBKWK...............",  # 12
    "............KKWWWWWWWWKKWWKK..............",  # 13
    "...........KWWWWWWWWWWWWWWWWK.............",  # 14
    "..........KWWWWWWWWWWWWWWWWWWK............",  # 15
    "..........KWWWKWWWWWWWKWWWWWWWK...........",  # 16
    "..........KWWWKWWWWWWWKWWWWWWWK...........",  # 17
    "..........KWWPWWWKWWWPWWWWWWWWLK..........",  # 18
    "...........KWWWWWWWWWWWWWWWWWWLLK.........",  # 19
    "..........KWWWWWWWWWWWWWWWWWWWLLKKK.......",  # 20
    ".........KWWWWWWWWWWWWWWWWWWWWWLKWWK......",  # 21
    "........KWWWWWWWWWWWWWWWWWWWWWWLKWWWK.....",  # 22
    "........KWWLWWWWWWWWWWWWWWWWWWWLKWWWK.....",  # 23
    "........KLWWWWWWWWWWWWWWWWWWWWLLKWWK......",  # 24
    "........KLLWWWWWWWWWWWWWWWWWWLLKKKK.......",  # 25
    ".........KLLLWWWWWWWWWWWWWWWLLLK..........",  # 26
    "..........KKLLLWWWWWWWWLLLLLSSK...........",  # 27
    "............KKKKKK..KKKKKKKKKK............",  # 28
    "..........................................",  # 29
]

# Curled cozy sleeping bunny loaf with tucked-back bunny ears + little starry cobalt nightcap
BUNNY_SLEEP_BASE = [
    "..........................................",  # 00
    "..........................................",  # 01
    "..........................................",  # 02
    "..........................................",  # 03
    "..........................................",  # 04
    "..........................................",  # 05
    "..........................................",  # 06
    "..........................................",  # 07
    "..........................................",  # 08
    "..........................................",  # 09
    "..........................................",  # 10
    "..........................................",  # 11
    "...............KKKKK......................",  # 12
    ".............KKBBBBBKK....................",  # 13
    "............KBBWBBBBBBKK..................",  # 14
    "...........KBBBBBBBWBBBBK..KK.............",  # 15
    "..........KWWWWWWWWWWWWWWKKWWK............",  # 16
    ".........KWWWWWWWWWWWWWWWWKWWK............",  # 17
    "........KKWWWWWWWWWWKKKKKKKWWK............",  # 18
    ".......KWWWWWWWWWWWWKWWPPWWKK.............",  # 19
    ".......KWWWWWWWWWWWWWKKWWWWWWKK...........",  # 20
    ".......KWWKKKWWWWKKKWWWKKKKKKKKK..........",  # 21
    ".......KWWPWWWWWWWWPWWWWWWWWWWLLK.........",  # 22
    ".......KLWWWWWWWWWWWWWWWWWWWWWWLLKKK......",  # 23
    ".......KLLWWWWWWWWWWWWWWWWWWWWWLLKWWWK....",  # 24
    "........KLLLWWWWWWWWWWWWWWWWWWLLLKWWWK....",  # 25
    ".........KLLLLWWWWWWWWWWWWWWWLLLLKWWK.....",  # 26
    "..........KKLLLLLWWWWWWWLLLLLLSSKKKK......",  # 27
    "............KKKKKKKKKKKKKKKKKKKKK.........",  # 28
    "..........................................",  # 29
]

# ==============================================================================
# ELFIE (69x66) — Elfaria Albis Serfort from Wistoria: Wand and Sword
# Studio-grade chibi anime pixel sprite: feathered icy-blue hair, pointed bangs,
# expressive sapphire/ice eyes, clasped hands, white & sapphire Magia Vander robe
# ==============================================================================
ELFIE_PALETTE = {
    "K": "#142254",  # deep navy outline
    "D": "#243B82",  # dark sapphire robe / deep hair shadow
    "M": "#3D62B8",  # royal sapphire mage robe
    "B": "#5E8CE8",  # bright cobalt mage accent / ribbon
    "H": "#F0F8FF",  # icy silver-white hair highlight
    "I": "#C9E6FF",  # icy pastel sky-blue hair main
    "J": "#94C4FA",  # ice-blue hair mid shadow
    "V": "#6B9EE6",  # ice-blue hair deep shadow
    "W": "#FFFFFF",  # pure white robe / eye catchlight / crystal core
    "Q": "#E4ECF8",  # soft cool white robe shadow
    "N": "#B8CAE6",  # deeper white robe fold
    "G": "#F8D26A",  # gold mage trim highlight
    "g": "#CFA03E",  # gold trim shadow
    "S": "#FFF1E6",  # porcelain skin
    "s": "#F4D3C0",  # soft skin shadow
    "R": "#FCA0B8",  # rosy blush cheek
    "E": "#1A3380",  # upper iris deep sapphire
    "e": "#5EC2FF",  # lower iris bright ice-blue
    "C": "#8BE8FF",  # glowing ice crystal cyan
    "c": "#47B5FF",  # ice crystal outer glow
    "Z": "#96A0BE",  # sleep Z
    "z": "#606A8C",  # sleep z
}

# 69 cols x 66 rows — Elfie standing chibi with feathered hair, pointed bangs, hair ornament, clasped hands
ELFIE_IDLE_ART = [
    ".....................................................................",  # 00
    ".....................................................................",  # 01
    ".....................................................................",  # 02
    ".....................................................................",  # 03
    ".....................................................................",  # 04
    ".....................................................................",  # 05
    ".....................................................................",  # 06
    ".....................................................................",  # 07
    ".....................................................................",  # 08
    "................................KKK..................................",  # 09
    "...............................KIIHK.................................",  # 10
    ".........................KKKKKKKIIIKKKKKK............................",  # 11
    "......................KKKIIIIIIIHHHIIIIIIKKK.........................",  # 12
    "....................KKIIIIHHHHHHHHHHHHHHHIIIKK.......................",  # 13
    "..................KKIIIHHHIIIIIIIIIIIIIIIHHHIIKK.....................",  # 14
    ".................KIIIHIIIIIIIIIIIIIIIIIIIIIIIHIIK....................",  # 15
    "................KIIHIIIIJJIIHHHHHHHHHHHIIJJIIIHIIK...................",  # 16
    "...............KIIIIIJJJIIIHIIIIIIIIIIIHIIIJJJIIIIK..................",  # 17
    "..............KIIIIJJIIIIIIIIIJJIIIJJIIIIIIIIIJJIIIK.................",  # 18
    ".............KIIIJJIIKBBKIIIIJVVJIIJVVJIIIIIIJJJIIIIK................",  # 19
    "............KIIIJIIKKBWCBKIIJIIJIIJIIJIIJIIIIJJJIIIIK................",  # 20
    "...........KIIJJIIKBBKCKBBKJIIKJIIKJIIKJIIKIIIJJJIIIK................",  # 21
    "...........KIIJIIJJKKBKBKKJSSIKISSIKISSIKSSJIIIJJJIIIK...............",  # 22
    "..........KIIJJIIJVVJKKKISSSSSIKSSIKSSIKSSSSSIKIIJJIIIK..............",  # 23
    "..........KIIJJIIJVJJIIKSSSSSSSIKSSKSSISSSSSSSIKIIJJIIK..............",  # 24
    "..........KIIJIIJVVJIIKSSKKKKSSSSIKISSSSKKKKSSIKIIJJIIK..............",  # 25
    ".........KIIJJIIJVJIIKSSKWEEKKSSSSSSSSSKWEEKKSSIKIIJJIIK.............",  # 26
    ".........KIIJIIJVVJIIKSSKKEEEKSSSSSSSSSKKEEEKSSIKIIJJIIK.............",  # 27
    ".........KIIJIIJVJIIKSSSKKeeeKSSSSSSSSSKKeeeKSSSIKIIJIIK.............",  # 28
    "........KIIJJIIJVJIIKSSSKWeeeKSSSSSSSSSKWeeeKSSSIKIIJJIIK............",  # 29
    "........KIIJIIJJVJIIKSSRRKKKKSSSSSSSSSSSKKKKRRSSIKIIJJIIK............",  # 30
    "........KIIJIIJJVJIIKISSSSSSSSSSSSsSSSSSSSSSSSIIKIIJJIIK.............",  # 31
    ".......KIIJJIIJJVJIIKIISSSSSSSSSSSSSSSSSSSSSSIIKIIJJJIIK.............",  # 32
    ".......KIIJIIJJJVJIIKIIKsSSSSSSSSSSSSSSSSSSsKIIKIIJJJIIK.............",  # 33
    ".......KIIJIIJJVVJIIKIIIKKsssSSSSSSSSSSsssKKIIIKIIJJJIIK.............",  # 34
    "......KIIJJIIJJVVJIIKIIIIKKKKKGGMMMMMGGKKKKIIIIKIIJJJJIIK............",  # 35
    "......KIIJIIJJVVJJIKIIIIKWWWWKGMBCWCBMGKWWWWKIIIKIJJJJIIK............",  # 36
    "......KIIJIIJJVVJIIKIIIKWWWWWWKGMCCCMGKWWWWWWKIIIKIJJJIIK............",  # 37
    ".....KIIJJIIJVVVJIIKIIIKWWWWQQKGGMMMGGKQQWWWWKIIIKIJJJJIIK...........",  # 38
    ".....KIIJIIJJVVVJIKIIIIKWWWQQWWKKGGGKKWWQQWWWKIIIIKIJJJIIK...........",  # 39
    ".....KIIJIIJVVVVJIKIIIKWWWQQWKKSSKKKSSKKWQQWWWKIIIKIJJJIIK...........",  # 40
    ".....KIIJIIJVVVVJIKIIIKWWQQWKSSSSK KSSSSKWQQWWKIIIKIJJJIIK...........",  # 41
    ".....KIIJIIJVVVVJIKIIIKWWQQWKSSSSKKKSSSSKWQQWWKIIIKIJJJIIK...........",  # 42
    ".....KIIJIIJVVVVJIKIIIKKWQQWWKKsssssssKKWWQQWKKIIIKIJJJIIK...........",  # 43
    "......KIIJIJJVVVJIKIIIIKKQQWWWKMMBBBMMKWWWQQKKIIIIKIJJJIIK...........",  # 44
    "......KIIJIJVVVVJIKIIIIKWWWWWWKMMBBBMMKWWWWWWKIIIIKIJVJIIK...........",  # 45
    "......KIIJIJVVVVJIKIIIKWWWWQWWKMMBBBMMKWWQWWWWKIIIKIJVJIIK...........",  # 46
    "......KIIJJVVVVJJIKIIIKWWWQQWWKMMBBBMMKWWQQWWWKIIIKIJVJIIK...........",  # 47
    ".......KIIJVVVVJIKIIIIKWWWQQWWKMMBBBMMKWWQQWWWKIIIIKIVJIIK...........",  # 48
    ".......KIIJVVVVJIKIIIKWWWQQWWWKMMBBBMMKWWWQQWWKIIIKIJVJIK............",  # 49
    ".......KIIJVVVVJIKIIIKWWQQWWWWKMGGGGGMKWWWWQQWKIIIKIJVJIK............",  # 50
    "........KIIVVVVJIKIIIKWWQWWWWKMggGGGggMKWWWWQWKIIIKIJVJIK............",  # 51
    "........KIIVVVVJIKIIIKWWQWWWWKMMMMMMMMMKWWWWQWKIIIKIVVJIK............",  # 52
    "........KIIVVVJIKIIIIKQQQWWWWKDDDDDDDDDKWWWWQQKIIIIKIVJIK............",  # 53
    ".........KIIVVJIKIIIKNNQQQQQQKKKKKKKKKKKQQQQQQNKIIIKIVJIK............",  # 54
    ".........KIIVVJIKIIIKKKKNNNNKDDDDDKDDDDKNNNNKKKKIIIKIVJIK............",  # 55
    "..........KIIVIKIIII....KKKKKDDDDDKDDDDKKKKK....IIIIKIVK.............",  # 56
    "..........KKVIKIII..........KDDDDDKDDDDK..........IIIKVK.............",  # 57
    "...........KKKIK.............KKKKK.KKKKK.............KK..............",  # 58
    ".............KK..............KKKKK.KKKKK.............K...............",  # 59
    ".....................................................................",  # 60
    ".....................................................................",  # 61
    ".....................................................................",  # 62
    ".....................................................................",  # 63
    ".....................................................................",  # 64
    ".....................................................................",  # 65
]

# Fix single space at row 41 col 34 -> 'K' (clasped hands divider)
ELFIE_IDLE_ART[41] = ELFIE_IDLE_ART[41].replace(" ", "K")

# Elfie curled/sitting peacefully asleep (night), feathered hair + pointed bangs + closed curved lashes
ELFIE_SLEEP_ART = [
    ".....................................................................",  # 00
    ".....................................................................",  # 01
    ".....................................................................",  # 02
    ".....................................................................",  # 03
    ".....................................................................",  # 04
    ".....................................................................",  # 05
    ".....................................................................",  # 06
    ".....................................................................",  # 07
    ".....................................................................",  # 08
    ".....................................................................",  # 09
    ".....................................................................",  # 10
    ".....................................................................",  # 11
    ".....................................................................",  # 12
    ".....................................................................",  # 13
    ".....................................................................",  # 14
    ".....................................................................",  # 15
    ".....................................................................",  # 16
    ".....................................................................",  # 17
    ".....................................................................",  # 18
    ".................................KKK.................................",  # 19
    "................................KIIHK................................",  # 20
    "..........................KKKKKKKIIIKKKKKK...........................",  # 21
    ".......................KKKIIIIIIIHHHIIIIIIKKK........................",  # 22
    ".....................KKIIIIHHHHHHHHHHHHHHHIIIKK......................",  # 23
    "...................KKIIIHHHIIIIIIIIIIIIIIIHHHIIKK....................",  # 24
    "..................KIIIHIIIIIIIIIIIIIIIIIIIIIIIHIIK...................",  # 25
    ".................KIIIIIJJIIHHHHHHHHHHHIIJJIIIIIIIK...................",  # 26
    "................KIIIIJJIIIHIIIIIIIIIIIHIIIJJIIIIIIK..................",  # 27
    "...............KIIIJJIIKBBKIIIJJIIJJIIIIIIJJJIIIIIK..................",  # 28
    "..............KIIIJIIKKBWCBKIIJVVJJVVJIIIIJJJJIIIIK..................",  # 29
    ".............KIIJJIIKBBKCKBBKJIIKJIIKJIIKIIIJJJIIIK..................",  # 30
    ".............KIIJIIJJKKBKBKKJSSIKISSIKSSJIIIJJJIIIK..................",  # 31
    "............KIIJJIIJVVJKKKISSSSSIKSSISSSSSIKIIJJIIIK.................",  # 32
    "............KIIJIIJVVJIIKSSSKKKSSSSSSSSKKKSSIKIIJJIIK................",  # 33
    "............KIIJIIJVJIIKSSSKSSSKSSSSSSKSSSKSSIKIIJJIIK...............",  # 34
    "............KIIJIIJVJIIKSSRRSSSSSSSSSSSSSSRRSSIKIIJJIIK..............",  # 35
    "............KIIJIIJVJIIKIISSSSSSSSSsSSSSSSSSSIIKIIJJIIK..............",  # 36
    "...........KIIJJIIJVJIIKIIKsSSSSSSSSSSSSSSSsKIIKIIJJJIIK.............",  # 37
    "...........KIIJIIJJVJIIKIIIKKsssSSSSSSSsssKKIIIKIIJJJIIK.............",  # 38
    "..........KIIJJIIJJVJIIKIIIIKKKKKGGMMGGKKKKIIIIKIIJJJJIIK............",  # 39
    "..........KIIJIIJJVVJIKIIIIKWWWWKGMBBMGKWWWWKIIIKIJJJJIIK............",  # 40
    "..........KIIJIIJJVVJIKIIIKWWWWWWKGMCMGKWWWWWWKIIIKIJJJIIK...........",  # 41
    ".........KIIJJIIJVVVJIKIIIKWWWWQQKKGGKKQQWWWWWKIIIKIJJJJIIK..........",  # 42
    ".........KIIJIIJJVVVJIKIIIKWWWQQWWKMMKWWQQWWWKIIIIKIJJJIIK...........",  # 43
    ".........KIIJIIJVVVVJIKIIIKWWQQWWWKMMKWWWQQWWKIIIIKIJJJIIK...........",  # 44
    ".........KIIJIIJVVVVJIKIIIKWWQWWWWKMMKWWWWQWWKIIIIKIJJJIIK...........",  # 45
    ".........KIIJIIJVVVVJIKIIIKWWQWWWKMGGMKWWWQWWKIIIIKIJVJIIK...........",  # 46
    ".........KIIJIIJVVVVJIKIIIKWWQWWWKMBBMKWWWQWWKIIIIKIJVJIIK...........",  # 47
    "..........KIIJIJVVVVJIKIIIKWWQWWWKMGGMKWWWQWWKIIIIKIVVJIIK...........",  # 48
    "..........KIIJIJVVVVJIKIIIKWWQQWWKMggMKWWQQWWKIIIIKIVVJIK............",  # 49
    "..........KIIJJVVVVJIKIIIIKWWWQQQKMMMMKQQQWWWKIIIIKIVVJIK............",  # 50
    "...........KIIJVVVVJIKIIIKWWQQQQKDDDDDDKQQQQWWKIIIKIVJIK.............",  # 51
    "...........KIIJVVVJIKIIIIKKQQQNNKKKKKKKKNNQQQKKIIIIKIVJIK............",  # 52
    "............KIIVVVJIKIIIIKKNNNNKDDDDDDDDKNNNNKKIIIIKIVJIK............",  # 53
    "............KIIVVJIKIIIIIKKKKKKDDDDDDDDDDKKKKKKIIIIIKIVK.............",  # 54
    ".............KIIVIKIIII....KKKKDDDDDDDDDDKKKK....IIIIKVK.............",  # 55
    ".............KKVIKIII.........KKKKKKKKKKKK.........IIIKK.............",  # 56
    "..............KKKIK..................................KK..............",  # 57
    "................KK...................................K...............",  # 58
    ".....................................................................",  # 59
    ".....................................................................",  # 60
    ".....................................................................",  # 61
    ".....................................................................",  # 62
    ".....................................................................",  # 63
    ".....................................................................",  # 64
    ".....................................................................",  # 65
]


def norm_grid(rows: list[str], w: int, h: int) -> list[list[str]]:
    out = []
    for y in range(h):
        r = rows[y] if y < len(rows) else ""
        if len(r) < w:
            r = r + "." * (w - len(r))
        elif len(r) > w:
            r = r[:w]
        out.append(list(r))
    return out


def to_rows(grid: list[list[str]]) -> list[str]:
    return ["".join(r) for r in grid]


def clone(grid: list[list[str]]) -> list[list[str]]:
    return [r[:] for r in grid]


def draw_z(grid: list[list[str]], x: int, y: int, big: bool, ch: str) -> None:
    h, w = len(grid), len(grid[0])
    pat = (
        ["###", "..#", ".#.", "#..", "###"] if big else ["###", "..#", ".#.", "###"]
    )
    for dy, row in enumerate(pat):
        for dx, c in enumerate(row):
            if c == "#":
                gx, gy = x + dx, y + dy
                if 0 <= gx < w and 0 <= gy < h and grid[gy][gx] == ".":
                    grid[gy][gx] = ch


def draw_sparkle(grid: list[list[str]], cx: int, cy: int, stage: int) -> None:
    h, w = len(grid), len(grid[0])
    def put(x: int, y: int, ch: str) -> None:
        if 0 <= x < w and 0 <= y < h and grid[y][x] == ".":
            grid[y][x] = ch
    if stage == 0:
        put(cx, cy, "C")
    elif stage == 1:
        put(cx, cy, "W")
        for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
            put(cx + dx, cy + dy, "C")
    elif stage == 2:
        put(cx, cy, "W")
        for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
            put(cx + dx, cy + dy, "W")
        for dx, dy in [(-2, 0), (2, 0), (0, -2), (0, 2)]:
            put(cx + dx, cy + dy, "C")
        for dx, dy in [(-1, -1), (1, -1), (-1, 1), (1, 1)]:
            put(cx + dx, cy + dy, "c")
    elif stage == 3:
        put(cx, cy, "C")
        for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
            put(cx + dx, cy + dy, "c")


def shift_whole(grid: list[list[str]], dx: int = 0, dy: int = 0) -> list[list[str]]:
    h, w = len(grid), len(grid[0])
    out = [["."] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            ch = grid[y][x]
            if ch != ".":
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h:
                    out[ny][nx] = ch
    return out


# ==============================================================================
# BUNNY ANIMATIONS
# ==============================================================================
def build_bunny() -> dict:
    base = norm_grid(BUNNY_IDLE_BASE, 42, 30)
    sleep_base = norm_grid(BUNNY_SLEEP_BASE, 42, 30)

    def blink_frame(g: list[list[str]]) -> list[list[str]]:
        f = clone(g)
        # Eyes at rows 16..17, cols 14 and 22
        for col in (14, 22):
            f[16][col] = "W"
            f[17][col] = "K"
            if col - 1 >= 0 and f[17][col - 1] == "W":
                f[17][col - 1] = "K"
        return f

    def ear_twitch_frame(g: list[list[str]]) -> list[list[str]]:
        f = clone(g)
        # Nudge right ear tip (rows 5..10, cols 22..27) right by 1px and down by 1px
        saved = [[g[y][x] for x in range(22, 28)] for y in range(5, 11)]
        for y in range(5, 11):
            for x in range(22, 28):
                f[y][x] = "."
        for dy, row in enumerate(saved):
            for dx, ch in enumerate(row):
                if ch != ".":
                    ny, nx = 5 + dy + 1, 22 + dx + 1
                    if ny < 12 and nx < 42:
                        f[ny][nx] = ch
        return f

    def breath_frame(g: list[list[str]]) -> list[list[str]]:
        f = clone(g)
        for y in range(21, 5, -1):
            for x in range(42):
                if y == 6:
                    f[y][x] = "."
                elif y <= 20:
                    f[y][x] = g[y - 1][x]
        return f

    idle = [
        {"dur": 900, "rows": to_rows(base)},
        {"dur": 90, "rows": to_rows(blink_frame(base))},
        {"dur": 120, "rows": to_rows(base)},
        {"dur": 750, "rows": to_rows(base)},
        {"dur": 140, "rows": to_rows(ear_twitch_frame(base))},
        {"dur": 160, "rows": to_rows(ear_twitch_frame(base))},
        {"dur": 140, "rows": to_rows(base)},
        {"dur": 260, "rows": to_rows(breath_frame(base))},
        {"dur": 420, "rows": to_rows(base)},
    ]

    crouch = breath_frame(base)
    hop2 = shift_whole(base, 0, -2)
    hop4 = shift_whole(base, 0, -4)
    hop4_sp = clone(hop4)
    draw_sparkle(hop4_sp, 7, 7, 1)
    draw_sparkle(hop4_sp, 33, 9, 0)
    hop2_sp = clone(hop2)
    draw_sparkle(hop2_sp, 7, 7, 3)

    idle_hop = [
        {"dur": 520, "rows": to_rows(base)},
        {"dur": 130, "rows": to_rows(crouch)},
        {"dur": 110, "rows": to_rows(hop2)},
        {"dur": 140, "rows": to_rows(hop4)},
        {"dur": 170, "rows": to_rows(hop4_sp)},
        {"dur": 130, "rows": to_rows(hop2_sp)},
        {"dur": 120, "rows": to_rows(crouch)},
        {"dur": 140, "rows": to_rows(base)},
        {"dur": 100, "rows": to_rows(blink_frame(base))},
        {"dur": 680, "rows": to_rows(base)},
    ]

    sleep_up = clone(sleep_base)
    for y in range(11, 24):
        for x in range(42):
            sleep_up[y][x] = sleep_base[y + 1][x] if y + 1 < 25 else sleep_base[y][x]

    sleeping = []
    z_steps = [
        (sleep_base, [(29, 9, False, "z")]),
        (sleep_base, [(30, 7, False, "Z")]),
        (sleep_up, [(31, 5, True, "Z"), (27, 10, False, "z")]),
        (sleep_up, [(32, 3, True, "Z"), (28, 8, False, "Z")]),
        (sleep_base, [(33, 2, True, "z"), (29, 6, True, "Z")]),
        (sleep_base, [(30, 4, True, "z")]),
    ]
    for g, zs in z_steps:
        f = clone(g)
        for zx, zy, big, ch in zs:
            draw_z(f, zx, zy, big, ch)
        sleeping.append({"dur": 320, "rows": to_rows(f)})

    return {
        "source": "scripts/make-mascots.py (hand-crafted snow bunny)",
        "size": [42, 30],
        "palette": BUNNY_PALETTE,
        "animations": {
            "idle": idle,
            "idle-hop": idle_hop,
            "sleeping": sleeping,
        },
    }


# ==============================================================================
# ELFIE ANIMATIONS
# ==============================================================================
def build_elfie() -> dict:
    base = norm_grid(ELFIE_IDLE_ART, 69, 66)
    sleep_base = norm_grid(ELFIE_SLEEP_ART, 69, 66)

    def blink(g: list[list[str]], half: bool = False) -> list[list[str]]:
        f = clone(g)
        # Eyes at rows 25..30, left cols 22..29, right cols 37..44
        for y in range(25, 31):
            for x in range(21, 46):
                if f[y][x] in ("E", "e", "W", "K"):
                    if half:
                        if y in (25, 26):
                            f[y][x] = "S"
                        elif y == 27:
                            f[y][x] = "K"
                    else:
                        if y == 28:
                            f[y][x] = "K"
                        elif y in (25, 26, 27, 29, 30):
                            f[y][x] = "S"
        return f

    def hair_sway(g: list[list[str]], dx: int) -> list[list[str]]:
        """Gentle 1px breeze strictly on Elfie's free-hanging lower hair tips (rows 51..59), zero seam gap."""
        if dx == 0:
            return clone(g)
        f = clone(g)
        for y in range(51, 60):
            for x0, x1 in ((6, 17), (50, 62)):
                saved = [g[y][x] for x in range(x0, x1)]
                for x in range(x0, x1):
                    f[y][x] = "."
                for i, ch in enumerate(saved):
                    if ch != ".":
                        nx = x0 + i + dx
                        if 0 <= nx < 69:
                            f[y][nx] = ch
        return f

    def ahoge_bob(g: list[list[str]], dx: int) -> list[list[str]]:
        """Tiny cute 1px twitch on Elfie's top ahoge tuft (rows 9..10)."""
        f = clone(g)
        for y in (9, 10):
            saved = g[y][:]
            for x in range(28, 40):
                f[y][x] = "."
            for x in range(28, 40):
                if saved[x] != ".":
                    f[y][x + dx] = saved[x]
        return f

    def add_ice_glint(g: list[list[str]], phase: int) -> list[list[str]]:
        """Pulsing ice-crystal sparkles beside Elfie (strictly inside rows 14..42)."""
        f = clone(g)
        c1 = [(4, 28, 0), (4, 27, 1), (4, 26, 2), (4, 27, 3), (4, 28, 1)][phase % 5]
        draw_sparkle(f, *c1)
        draw_sparkle(f, 62, 22 - (phase % 3), phase % 2)
        return f

    sway_r = ahoge_bob(hair_sway(base, 1), 1)
    sway_l = hair_sway(base, -1)
    b_half = blink(base, half=True)
    b_full = blink(base, half=False)
    b_full_r = blink(sway_r, half=False)

    idle_spec = [
        (680, base, 0),
        (260, sway_r, 1),
        (260, sway_r, 2),
        (240, base, 3),
        (340, base, 4),
        (70, b_half, 0),
        (100, b_full, 0),
        (70, b_half, 1),
        (580, base, 1),
        (260, sway_l, 2),
        (260, sway_l, 3),
        (240, base, 4),
        (320, base, 0),
        (260, sway_r, 1),
        (90, b_full_r, 2),
        (110, sway_r, 2),
        (90, b_full_r, 3),
        (260, base, 3),
        (320, sway_l, 4),
        (360, base, 0),
    ]
    idle = [{"dur": dur, "rows": to_rows(add_ice_glint(g, ph))} for dur, g, ph in idle_spec]

    sleep_up = clone(sleep_base)
    for y in range(18, 44):
        for x in range(69):
            sleep_up[y][x] = sleep_base[y + 1][x] if y + 1 < 45 else sleep_base[y][x]

    sleeping = []
    sz_steps = [
        (sleep_base, [(48, 17, False, "z")]),
        (sleep_base, [(50, 15, False, "Z")]),
        (sleep_up, [(52, 13, True, "Z"), (47, 19, False, "z")]),
        (sleep_up, [(54, 11, True, "Z"), (49, 17, False, "Z")]),
        (sleep_base, [(55, 10, True, "z"), (51, 15, True, "Z")]),
        (sleep_base, [(53, 13, True, "z")]),
    ]
    for g, zs in sz_steps:
        f = clone(g)
        for zx, zy, big, ch in zs:
            draw_z(f, zx, zy, big, ch)
        sleeping.append({"dur": 330, "rows": to_rows(f)})

    return {
        "source": "scripts/make-mascots.py (hand-crafted Elfie from Wistoria)",
        "size": [69, 66],
        "palette": ELFIE_PALETTE,
        "animations": {
            "idle": idle,
            "sleeping": sleeping,
        },
    }


# ==============================================================================
# OPTIONAL --from-png INGESTION LEVER (border BFS flood-fill magenta chroma-key)
# ==============================================================================
CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"


def chroma_key_magenta(img: Image.Image, strip_enclosed: bool = False) -> Image.Image:
    rgba = img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    # If image already carries a real transparent alpha channel (e.g. PNG cutout), respect it cleanly
    if img.mode in ("RGBA", "LA") and px[0, 0][3] < 64 and px[w - 1, 0][3] < 64:
        for y in range(h):
            for x in range(w):
                r, g, b, a = px[x, y]
                if a < 110:
                    px[x, y] = (0, 0, 0, 0)
        return rgba

    visited = [[False] * w for _ in range(h)]
    q: deque[tuple[int, int]] = deque()

    def is_magenta(r: int, g: int, b: int) -> bool:
        return (r > 165 and b > 165 and g < 135) or ((r - 255) ** 2 + g ** 2 + (b - 255) ** 2) < 120 ** 2

    if strip_enclosed:
        for y in range(h):
            for x in range(w):
                r, g, b, a = px[x, y]
                if a < 128 or is_magenta(r, g, b):
                    visited[y][x] = True
                    px[x, y] = (0, 0, 0, 0)
    else:
        for x in range(w):
            for y in (0, h - 1):
                r, g, b, a = px[x, y]
                if a < 128 or is_magenta(r, g, b):
                    visited[y][x] = True
                    q.append((x, y))
        for y in range(h):
            for x in (0, w - 1):
                if not visited[y][x]:
                    r, g, b, a = px[x, y]
                    if a < 128 or is_magenta(r, g, b):
                        visited[y][x] = True
                        q.append((x, y))
        while q:
            x, y = q.popleft()
            px[x, y] = (0, 0, 0, 0)
            for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                    r, g, b, a = px[nx, ny]
                    if a < 128 or is_magenta(r, g, b):
                        visited[ny][nx] = True
                        q.append((nx, ny))

    # 2-pass JPEG magenta defringe on pixels bordering cleared background
    for _ in range(2):
        to_clear = []
        to_navy = []
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                r, g, b, a = px[x, y]
                if a < 128:
                    continue
                if any(px[nx, ny][3] == 0 for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1))):
                    if min(r, b) - g > 38 and r > 125 and b > 125:
                        to_clear.append((x, y))
                    elif r > g + 28 and b > g + 28 and (r + g + b) / 3 < 125:
                        to_navy.append((x, y))
        for x, y in to_clear:
            px[x, y] = (0, 0, 0, 0)
        for x, y in to_navy:
            px[x, y] = (20, 34, 84, 255)
    return rgba


def sample_png_to_grid(png_path: Path, grid_w: int, grid_h: int, fit_w: int, fit_h: int, bottom_row: int, strip_enclosed: bool = False) -> list[list[tuple[int, int, int] | None]]:
    rgba = chroma_key_magenta(Image.open(png_path), strip_enclosed=strip_enclosed)
    bbox = rgba.getbbox()
    if not bbox:
        raise ValueError(f"Empty sprite after chroma-key: {png_path}")
    crop = rgba.crop(bbox)
    cw, ch = crop.size
    scale = min(fit_w / cw, fit_h / ch)
    tw, th = max(1, round(cw * scale)), max(1, round(ch * scale))
    ox = (grid_w - tw) // 2
    oy = bottom_row - th + 1
    px = crop.load()
    cells: list[list[tuple[int, int, int] | None]] = [[None] * grid_w for _ in range(grid_h)]
    pitch_x = cw / tw
    pitch_y = ch / th
    for j in range(th):
        for i in range(tw):
            x0, x1 = int(i * pitch_x), max(int((i + 1) * pitch_x), int(i * pitch_x) + 1)
            y0, y1 = int(j * pitch_y), max(int((j + 1) * pitch_y), int(j * pitch_y) + 1)
            fg = []
            tot = 0
            for yy in range(y0, min(y1, ch)):
                for xx in range(x0, min(x1, cw)):
                    tot += 1
                    r, g, b, a = px[xx, yy]
                    if a >= 128:
                        fg.append((r, g, b))
            if tot and len(fg) / tot >= 0.45:
                darks = [c for c in fg if (c[0] + c[1] + c[2]) < 195]
                pick = darks if len(darks) >= max(1, int(len(fg) * 0.32)) else fg
                rs = sorted(c[0] for c in pick)
                gs = sorted(c[1] for c in pick)
                bs = sorted(c[2] for c in pick)
                m = len(pick) // 2
                gy, gx = oy + j, ox + i
                if 0 <= gy < grid_h and 0 <= gx < grid_w:
                    cells[gy][gx] = (rs[m], gs[m], bs[m])
    return cells


def quantize_cells(frames_cells: list[list[list[tuple[int, int, int] | None]]], max_colors: int, tol: float = 22.0) -> tuple[dict[str, str], list[list[str]]]:
    counts: Counter[tuple[int, int, int]] = Counter()
    for grid in frames_cells:
        for row in grid:
            for c in row:
                if c is not None:
                    counts[c] += 1
    clusters: list[tuple[int, int, int]] = []
    mapping: dict[tuple[int, int, int], int] = {}
    for col, _ in counts.most_common():
        best_i, best_d = -1, tol
        for idx, rep in enumerate(clusters):
            d = ((rep[0] - col[0]) ** 2 + (rep[1] - col[1]) ** 2 + (rep[2] - col[2]) ** 2) ** 0.5
            if d < best_d:
                best_d, best_i = d, idx
        if best_i >= 0:
            mapping[col] = best_i
        elif len(clusters) < min(max_colors, len(CHARS)):
            mapping[col] = len(clusters)
            clusters.append(col)
        else:
            best_i = min(range(len(clusters)), key=lambda i: (clusters[i][0] - col[0]) ** 2 + (clusters[i][1] - col[1]) ** 2 + (clusters[i][2] - col[2]) ** 2)
            mapping[col] = best_i

    palette = {CHARS[i]: f"#{r:02x}{g:02x}{b:02x}" for i, (r, g, b) in enumerate(clusters)}
    out_frames = []
    for grid in frames_cells:
        out_frames.append(["".join("." if c is None else CHARS[mapping[c]] for c in row) for row in grid])
    return palette, out_frames


# ==============================================================================
# VISUAL CHECK RENDERERS (.scratch/sprite-check.png & sprite-filmstrip.png)
# ==============================================================================
def render_sprite_img(palette: dict[str, str], rows: list[str], scale: int, bg: str) -> Image.Image:
    h, w = len(rows), len(rows[0])
    img = Image.new("RGB", (w * scale, h * scale), bg)
    draw = ImageDraw.Draw(img)
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch != "." and ch in palette:
                draw.rectangle([x * scale, y * scale, (x + 1) * scale - 1, (y + 1) * scale - 1], fill=palette[ch])
    return img


def build_elfie_from_pngs(root: Path) -> dict:
    """Sample high-detail Day & Night Elfaria sprites from data/mascots/src/ onto an 84x136
    crisp pixel grid (~54 rich colors) with clean double eye-blink, ice sparkles, and sleeping Zs."""
    src = root / "data/mascots/src"
    day_path = src / "elfie-day.jpg" if (src / "elfie-day.jpg").exists() else src / "elfie-day.png"
    night_path = src / "elfie-night.png" if (src / "elfie-night.png").exists() else src / "elfie-night.jpg"

    GW, GH = 84, 136
    e_day_cells = sample_png_to_grid(day_path, GW, GH, 74, 126, 134, strip_enclosed=True)
    e_night_cells = sample_png_to_grid(night_path, GW, GH, 74, 122, 134, strip_enclosed=True)

    pal, [day_rows, night_rows] = quantize_cells([e_day_cells, e_night_cells], 54, 18.0)
    used_keys = set(pal.keys())
    free_keys = [c for c in CHARS if c not in used_keys]

    def ensure_color(hex_col: str) -> str:
        for k, v in pal.items():
            if v.lower() == hex_col.lower():
                return k
        k = free_keys.pop(0)
        pal[k] = hex_col
        return k

    k_white = ensure_color("#ffffff")
    k_cyan = ensure_color("#7fdbff")
    k_cyan2 = ensure_color("#34a8ff")
    k_z1 = ensure_color("#96a0be")
    k_z2 = ensure_color("#606a8c")
    k_dark = ensure_color("#142254")

    day_base = [list(r) for r in day_rows]
    night_base = [list(r) for r in night_rows]

    # Sample actual porcelain skin tone from Elfaria's cheek/nose area
    skin_counts: Counter[str] = Counter()
    for y in range(48, 62):
        for x in range(34, 52):
            ch = day_base[y][x]
            if ch != "." and ch in pal:
                r, g, b = int(pal[ch][1:3], 16), int(pal[ch][3:5], 16), int(pal[ch][5:7], 16)
                if r > 225 and g > 195 and b > 175 and r >= b:
                    skin_counts[ch] += 1
    k_skin = skin_counts.most_common(1)[0][0] if skin_counts else ensure_color("#fff0e5")

    def is_eye_iris(ch: str) -> bool:
        if ch == "." or ch not in pal:
            return False
        r, g, b = int(pal[ch][1:3], 16), int(pal[ch][3:5], 16), int(pal[ch][5:7], 16)
        return (b > r + 55 and r < 115) or (r < 70 and g < 75 and b < 115)

    def make_blink(g: list[list[str]], half: bool) -> list[list[str]]:
        f = clone(g)
        for x0, x1 in ((24, 39), (47, 63)):
            eye_pts = [(x, y) for y in range(40, 56) for x in range(x0, x1) if is_eye_iris(g[y][x])]
            if not eye_pts:
                continue
            ey_min = min(y for _, y in eye_pts)
            ey_max = max(y for _, y in eye_pts)
            ex_min = min(x for x, _ in eye_pts)
            ex_max = max(x for x, _ in eye_pts)
            lid_y = ey_min + int((ey_max - ey_min) * (0.45 if half else 0.72))
            for y in range(ey_min, ey_max + 1):
                for x in range(ex_min, ex_max + 1):
                    ch = g[y][x]
                    if ch == "." or ch not in pal:
                        continue
                    r, g_, b = int(pal[ch][1:3], 16), int(pal[ch][3:5], 16), int(pal[ch][5:7], 16)
                    is_bang = r > 145 and b > r + 12 and g_ > 180
                    if is_bang:
                        continue
                    if is_eye_iris(ch) or (r > 235 and g_ > 235 and b > 235 and y > ey_min):
                        if half:
                            if y < lid_y:
                                f[y][x] = k_skin
                            elif y == lid_y:
                                f[y][x] = k_dark
                        else:
                            if y == lid_y:
                                f[y][x] = k_dark
                            else:
                                f[y][x] = k_skin
        return f

    def add_glint(g: list[list[str]], phase: int) -> list[list[str]]:
        f = clone(g)
        def put(x: int, y: int, ch: str) -> None:
            if 0 <= x < GW and 0 <= y < GH and f[y][x] == ".":
                f[y][x] = ch
        cx, cy = 4, 34 - (phase % 3)
        st = phase % 4
        if st == 0:
            put(cx, cy, k_cyan)
        elif st == 1:
            put(cx, cy, k_white)
            for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                put(cx + dx, cy + dy, k_cyan)
        elif st == 2:
            put(cx, cy, k_white)
            for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                put(cx + dx, cy + dy, k_white)
            for dx, dy in [(-2, 0), (2, 0), (0, -2), (0, 2)]:
                put(cx + dx, cy + dy, k_cyan)
            for dx, dy in [(-1, -1), (1, -1), (-1, 1), (1, 1)]:
                put(cx + dx, cy + dy, k_cyan2)
        else:
            put(cx, cy, k_cyan)
            for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                put(cx + dx, cy + dy, k_cyan2)
        put(79, 26 + (phase % 2), k_white if phase % 2 == 0 else k_cyan)
        return f

    b_half = make_blink(day_base, half=True)
    b_full = make_blink(day_base, half=False)

    idle_spec = [
        (780, day_base, 0), (380, day_base, 1), (380, day_base, 2), (380, day_base, 3),
        (70, b_half, 0), (110, b_full, 0), (70, b_half, 1),
        (760, day_base, 1), (380, day_base, 2), (380, day_base, 3),
        (90, b_full, 0), (120, day_base, 0), (90, b_full, 1),
        (460, day_base, 2), (420, day_base, 3),
    ]
    idle = [{"dur": dur, "rows": to_rows(add_glint(g, ph))} for dur, g, ph in idle_spec]

    sleeping = []
    sz_steps = [
        [(65, 16, False, k_z2)],
        [(67, 13, False, k_z1)],
        [(69, 10, True, k_z1), (64, 19, False, k_z2)],
        [(71, 7, True, k_z1), (66, 16, False, k_z1)],
        [(72, 6, True, k_z2), (68, 13, True, k_z1)],
        [(70, 10, True, k_z2)],
    ]
    for zs in sz_steps:
        f = clone(night_base)
        for zx, zy, big, ch in zs:
            draw_z(f, zx, zy, big, ch)
        sleeping.append({"dur": 330, "rows": to_rows(f)})

    return {
        "source": "data/mascots/src/elfie-day.jpg + elfie-night.png (user-supplied high-detail Elfaria)",
        "size": [GW, GH],
        "palette": pal,
        "animations": {
            "idle": idle,
            "sleeping": sleeping,
        },
    }


def render_checks(root: Path, bunny: dict, elfie: dict) -> None:
    scratch = root / ".scratch"
    scratch.mkdir(parents=True, exist_ok=True)

    items = [
        ("Elfaria Day", elfie["palette"], elfie["animations"]["idle"][0]["rows"], 2),
        ("Elfaria Night", elfie["palette"], elfie["animations"]["sleeping"][2]["rows"], 2),
        ("Bunny Day", bunny["palette"], bunny["animations"]["idle"][0]["rows"], 7),
        ("Bunny Night", bunny["palette"], bunny["animations"]["sleeping"][2]["rows"], 7),
    ]

    cell_w, cell_h = 300, 320
    cols = len(items)
    sheet = Image.new("RGB", (cols * cell_w, cell_h * 2), "#888888")
    draw = ImageDraw.Draw(sheet)
    for row_i, bg in enumerate(["#ffffff", "#0d1117"]):
        txt_col = "#1f2328" if bg == "#ffffff" else "#f0f6fc"
        for col_i, (label, pal, rows, sc) in enumerate(items):
            ox, oy = col_i * cell_w, row_i * cell_h
            draw.rectangle([ox, oy, ox + cell_w - 1, oy + cell_h - 1], fill=bg)
            sp = render_sprite_img(pal, rows, sc, bg)
            px = ox + (cell_w - sp.width) // 2
            py = oy + (cell_h - sp.height) // 2 + 10
            sheet.paste(sp, (px, py))
            draw.text((ox + 12, oy + 10), f"{label} ({'light' if row_i == 0 else 'dark'})", fill=txt_col)
    sheet.save(scratch / "sprite-check.png")
    print(f"wrote {scratch / 'sprite-check.png'}")

    strip_items = [
        ("Elfaria idle 0", elfie["palette"], elfie["animations"]["idle"][0]["rows"], 2),
        ("Elfaria glint", elfie["palette"], elfie["animations"]["idle"][2]["rows"], 2),
        ("Elfaria blink", elfie["palette"], elfie["animations"]["idle"][5]["rows"], 2),
        ("Elfaria sleep", elfie["palette"], elfie["animations"]["sleeping"][3]["rows"], 2),
        ("Bunny ear", bunny["palette"], bunny["animations"]["idle"][4]["rows"], 6),
        ("Bunny hop apex", bunny["palette"], bunny["animations"]["idle-hop"][4]["rows"], 6),
        ("Bunny sleep", bunny["palette"], bunny["animations"]["sleeping"][3]["rows"], 6),
    ]
    fw, fh = 250, 300
    film = Image.new("RGB", (len(strip_items) * fw, fh), "#0d1117")
    fdraw = ImageDraw.Draw(film)
    for i, (label, pal, rows, sc) in enumerate(strip_items):
        ox = i * fw
        sp = render_sprite_img(pal, rows, sc, "#0d1117")
        film.paste(sp, (ox + (fw - sp.width) // 2, (fh - sp.height) // 2 + 10))
        fdraw.text((ox + 10, 8), label, fill="#f0f6fc")
    film.save(scratch / "sprite-filmstrip.png")
    print(f"wrote {scratch / 'sprite-filmstrip.png'}")


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description="Build Elfie and Bunny pixel mascot JSONs.")
    parser.add_argument("--from-png", action="store_true", help="Sample custom PNGs for both sprites from data/mascots/src/")
    parser.add_argument("--check", action="store_true", help="Render visual inspection sheets into .scratch/")
    args = parser.parse_args()

    src = root / "data/mascots/src"
    if args.from_png and (src / "bunny-day.png").exists():
        b_day = sample_png_to_grid(src / "bunny-day.png", 42, 30, 30, 22, 28)
        b_night = sample_png_to_grid(src / "bunny-night.png", 42, 30, 30, 17, 28)
        b_pal, [b_day_rows, b_night_rows] = quantize_cells([b_day, b_night], 14, 24.0)
        bunny = {
            "source": "data/mascots/src/bunny-*.png",
            "size": [42, 30],
            "palette": b_pal,
            "animations": {
                "idle": [{"dur": 600, "rows": b_day_rows}],
                "idle-hop": [{"dur": 600, "rows": b_day_rows}],
                "sleeping": [{"dur": 600, "rows": b_night_rows}],
            },
        }
    else:
        bunny = build_bunny()

    has_day = (src / "elfie-day.jpg").exists() or (src / "elfie-day.png").exists()
    has_night = (src / "elfie-night.png").exists() or (src / "elfie-night.jpg").exists()
    if has_day and has_night:
        elfie = build_elfie_from_pngs(root)
    else:
        elfie = build_elfie()

    out_dir = root / "data/mascots"
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "bunny.json").write_text(json.dumps(bunny, indent=1) + "\n", encoding="utf-8")
    (out_dir / "elfie.json").write_text(json.dumps(elfie, indent=1) + "\n", encoding="utf-8")
    print(f"wrote data/mascots/bunny.json ({len(bunny['palette'])} colors) and elfie.json ({len(elfie['palette'])} colors)")

    if args.check:
        render_checks(root, bunny, elfie)


if __name__ == "__main__":
    main()
