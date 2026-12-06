"""Build web/fun/air-mass/world.js: the small world map on the Just for Fun air mass quiz.

Land comes from web/geo/coast.json (Natural Earth 10m coastlines, public domain, already bundled for
the weather map), stitched into rings, simplified and drawn in the Robinson projection. The six air
mass source regions below are hand-placed, simplified outlines of where each type typically forms;
they are an illustration, not analysis (the page says so). Run once, commit the output.

    python3 pipeline/build_airmass_world.py          # from klimatikal/

Needs: shapely. Output is a few tens of KB of plain path data, so the page never loads coast.json.
"""
import json
import math
from pathlib import Path

from shapely.geometry import Polygon

ROOT = Path(__file__).resolve().parent.parent
W = 1000.0
R = W / (2 * 0.8487 * math.pi)           # so the map is 1000 wide
H = 2 * 1.3523 * R

# Robinson projection table (every 5 degrees of latitude): (X, Y)
ROB = [(1.0000, 0.0000), (0.9986, 0.0620), (0.9954, 0.1240), (0.9900, 0.1860), (0.9822, 0.2480), (0.9730, 0.3100),
       (0.9600, 0.3720), (0.9427, 0.4340), (0.9216, 0.4958), (0.8962, 0.5571), (0.8679, 0.6176), (0.8350, 0.6769),
       (0.7986, 0.7346), (0.7597, 0.7903), (0.7186, 0.8435), (0.6732, 0.8936), (0.6213, 0.9394), (0.5722, 0.9761),
       (0.5322, 1.0000)]


def project(lon, lat):
    a = min(abs(lat), 90.0) / 5.0
    i = min(int(a), 17)
    f = a - i
    X = ROB[i][0] + (ROB[i + 1][0] - ROB[i][0]) * f
    Y = ROB[i][1] + (ROB[i + 1][1] - ROB[i][1]) * f
    x = 0.8487 * R * X * math.radians(lon)
    y = 1.3523 * R * Y * (1 if lat >= 0 else -1)
    return W / 2 + x, H / 2 - y


def d_of(points, close=True):
    """Compact SVG path data: 'M x y x y ...Z' (implicit lineto), one decimal."""
    pts = [project(*p) for p in points]
    s = "M" + " ".join("%.1f %.1f" % p for p in pts)
    return s + ("Z" if close else "")


def densify(ring, step=4.0):
    out = []
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        n = max(1, int(max(abs(x2 - x1), abs(y2 - y1)) // step))
        for k in range(n):
            out.append((x1 + (x2 - x1) * k / n, y1 + (y2 - y1) * k / n))
    return out


def chaikin(ring, rounds=3):
    for _ in range(rounds):
        out = []
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            out.append((0.75 * x1 + 0.25 * x2, 0.75 * y1 + 0.25 * y2))
            out.append((0.25 * x1 + 0.75 * x2, 0.25 * y1 + 0.75 * y2))
        ring = out
    return ring


# ---- land ----
def land_paths():
    d = json.load(open(ROOT / "web/geo/coast.json"))
    lines = [[tuple(p) for p in l] for l in d["geometry"]["coordinates"]]
    rings = [l for l in lines if l[0] == l[-1]]
    chains = [l for l in lines if l[0] != l[-1]]
    merged = True
    while merged:                                   # stitch the pieces of the big continents
        merged = False
        for i, a in enumerate(chains):
            for j, b in enumerate(chains):
                if i == j:
                    continue
                if a[-1] == b[0]:
                    chains[i] = a + b[1:]
                elif a[-1] == b[-1]:
                    chains[i] = a + b[::-1][1:]
                elif a[0] == b[0]:
                    chains[i] = a[::-1] + b[1:]
                else:
                    continue
                del chains[j]
                merged = True
                break
            if merged:
                break
    for c in chains:
        if c[0] == c[-1]:
            rings.append(c)
        elif abs(c[0][1] - c[-1][1]) < 1e-6 and c[0][1] < -80:   # Antarctica: close along the pole
            rings.append(c + [(-180.0, -90.0), (180.0, -90.0)])
        else:                                                    # cut at the date line: close straight
            rings.append(c)
    out = []
    for r in rings:
        xs, ys = [p[0] for p in r], [p[1] for p in r]
        if max(max(xs) - min(xs), max(ys) - min(ys)) < 1.1:      # specks of islands
            continue
        g = Polygon(r).simplify(0.28, preserve_topology=False) if len(r) > 3 else None
        if g is None or g.is_empty:
            continue
        for poly in (g.geoms if g.geom_type == "MultiPolygon" else [g]):
            pts = list(poly.exterior.coords)[:-1]
            if len(pts) >= 3:
                out.append(d_of(pts))
    return "".join(out)


# ---- source regions: (type, [lon, lat] outline, smooth?) ----
RECT = lambda w, s, e, n: [(w, s), (e, s), (e, n), (w, n)]
REGIONS = [
    ("cA", RECT(-180, 77, 180, 90), False),
    ("cA", [(-58, 61), (-44, 59), (-30, 66), (-20, 76), (-32, 80), (-60, 78)], True),
    ("cA", RECT(-180, -90, 180, -68), False),
    ("cP", [(-128, 52), (-98, 49), (-72, 51), (-62, 58), (-76, 66), (-108, 70), (-130, 63)], True),
    ("cP", [(52, 56), (90, 51), (126, 49), (152, 55), (166, 63), (140, 72), (100, 74), (70, 70), (52, 64)], True),
    ("mP", [(146, 38), (180, 40), (180, 57), (160, 59), (145, 50)], True),
    ("mP", [(-180, 40), (-150, 38), (-128, 44), (-134, 57), (-180, 57)], True),
    ("mP", [(-62, 42), (-32, 42), (-8, 50), (-16, 62), (-44, 64), (-60, 55)], True),
    ("mP", [(-168, -62), (-90, -60), (0, -60), (90, -60), (168, -62), (166, -44), (90, -40), (0, -40), (-90, -40), (-166, -44)], True),
    ("cT", [(-16, 18), (0, 16), (26, 15), (42, 16), (58, 20), (62, 30), (46, 35), (30, 32), (10, 32), (-10, 28)], True),
    ("cT", [(-116, 31), (-106, 33), (-98, 28), (-103, 22), (-113, 24)], True),
    ("cT", [(14, -17), (27, -17), (29, -26), (19, -30), (14, -24)], True),
    ("cT", [(120, -23), (135, -19), (147, -24), (143, -33), (127, -32)], True),
    ("mT", [(-165, 18), (-130, 22), (-124, 32), (-150, 34), (-170, 28)], True),
    ("mT", [(135, 22), (160, 20), (178, 26), (172, 35), (140, 34)], True),
    ("mT", [(-98, 20), (-72, 21), (-58, 28), (-72, 35), (-88, 30)], True),
    ("mT", [(-42, 24), (-18, 27), (-20, 36), (-42, 34)], True),
    ("mT", [(-42, -20), (2, -22), (6, -33), (-30, -37)], True),
    ("mT", [(58, -20), (100, -23), (112, -34), (70, -38)], True),
    ("mT", [(-176, -18), (-112, -22), (-100, -34), (-150, -37)], True),
    ("mT", [(160, -20), (180, -22), (180, -34), (162, -32)], True),
    ("mE", [(92, -4), (112, -10), (150, -10), (178, -4), (176, 8), (140, 11), (100, 7)], True),
    ("mE", [(-178, -4), (-120, -5), (-84, 2), (-94, 10), (-150, 10), (-178, 6)], True),
    ("mE", [(48, -6), (80, -9), (92, -2), (88, 6), (60, 7)], True),
    ("mE", [(-34, -2), (0, -4), (11, 2), (-4, 9), (-34, 9)], True),
    ("mE", [(-76, -6), (-52, -8), (-47, 2), (-63, 6), (-77, 2)], True),
    ("mE", [(10, -6), (30, -6), (32, 2), (14, 5)], True),
]
INDONESIA = (118.0, -2.0)


def region_data():
    out = {}
    for t, pts, smooth in REGIONS:
        if smooth:
            ring = chaikin(pts, 4)
            ring = list(Polygon(ring).simplify(0.3).exterior.coords)[:-1]
        else:
            ring = densify(pts)
        d = d_of(ring)
        # label point: centroid of the projected outline
        proj = [project(*p) for p in ring]
        poly = Polygon(proj)
        c = poly.representative_point() if not poly.is_valid or poly.area == 0 else poly.centroid
        area = abs(poly.area)
        out.setdefault(t, []).append({"d": d, "x": round(c.x, 1), "y": round(c.y, 1), "a": round(area)})
    return out


def graticule():
    s = ""
    for lat in range(-60, 61, 30):
        s += d_of([(-180, lat), (180, lat)], close=False)
    for lon in range(-120, 121, 60):
        s += d_of([(lon, la) for la in range(-90, 91, 10)], close=False)
    return s


def outline():
    pts = [(-180, la) for la in range(-90, 91, 5)] + [(180, la) for la in range(90, -91, -5)]
    return d_of(pts)


def main():
    data = {
        "w": int(W), "h": int(round(H)),
        "outline": outline(), "graticule": graticule(), "land": land_paths(),
        "regions": region_data(), "indonesia": [round(v, 1) for v in project(*INDONESIA)],
    }
    out = ROOT / "web/fun/air-mass/world.js"
    out.write_text(
        "/* Generated by pipeline/build_airmass_world.py. Coastlines: Natural Earth (public domain).\n"
        " * Source regions are simplified, hand-placed illustrations of where each air mass type typically forms. */\n"
        "window.QUIZ_WORLD = " + json.dumps(data, separators=(",", ":")) + ";\n", "utf-8")
    print("wrote", out.relative_to(ROOT), out.stat().st_size // 1024, "KB; land", len(data["land"]) // 1024, "KB")


if __name__ == "__main__":
    main()
