"""Clip the main site's basemap lines and country labels to Southeast Asia.

risk.klimatikal.com draws only coastlines, country borders and country names over a
flat background, like klimatikal.com. The source files are the main site's
web/geo/*.json (Natural Earth, public domain, already simplified); this script cuts
them to the box the data covers so the new site ships ~0.4 MB of geometry instead of
~4.5 MB. It also copies the self-hosted glyph fonts the labels use.

    python build_geo.py            # writes ../web/geo/{coast,borders,labels}.json and fonts/

A line that leaves the padded box is split there, so no segment is drawn across the
cut. Coordinates are rounded to 3 decimals (about 100 m).
"""
import json
import os
import shutil

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.normpath(os.path.join(HERE, "..", "..", "web", "geo"))
DST = os.path.normpath(os.path.join(HERE, "..", "web", "geo"))
PAD = 4.0
DATA_BOX = (90.0, -15.0, 145.0, 27.0)    # west, south, east, north of the grid the page shows

# Country names are an allow-list, not "everything inside the box": the Natural Earth label
# file also carries disputed or tiny features (and puts "Wake Island" in the South China
# Sea), which a public map of Southeast Asia should not repeat. The ten ASEAN states plus
# Timor-Leste and Papua New Guinea. Value = the name shown.
LABELS = {
    "Indonesia": "Indonesia", "Malaysia": "Malaysia", "Singapore": "Singapore", "Brunei": "Brunei",
    "Thailand": "Thailand", "Vietnam": "Vietnam", "Cambodia": "Cambodia", "Laos": "Laos",
    "Myanmar": "Myanmar", "Philippines": "Philippines", "East Timor": "Timor-Leste",
    "Papua New Guinea": "Papua New Guinea",
}


def inside(pt, box):
    return box[0] <= pt[0] <= box[2] and box[1] <= pt[1] <= box[3]


def clip_multiline(coords, box):
    out = []
    for line in coords:
        run = []
        for pt in line:
            if inside(pt, box):
                run.append([round(pt[0], 3), round(pt[1], 3)])
            else:
                if len(run) >= 2:
                    out.append(run)
                run = []
        if len(run) >= 2:
            out.append(run)
    return out


def main():
    import argparse
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--bbox", type=float, nargs=4, metavar=("W", "S", "E", "N"), default=DATA_BOX,
                    help="edges of the data grid (manifest.json grid.west/south/east/north); default is the test grid")
    w, s, e, n = ap.parse_args().bbox
    box = (w - PAD, s - PAD, e + PAD, n + PAD)
    os.makedirs(DST, exist_ok=True)
    for src, dst in (("coast.json", "coast.json"), ("admin0.json", "borders.json")):
        with open(os.path.join(SRC, src)) as f:
            feat = json.load(f)
        lines = clip_multiline(feat["geometry"]["coordinates"], box)
        feat["geometry"]["coordinates"] = lines
        with open(os.path.join(DST, dst), "w") as f:
            json.dump(feat, f, separators=(",", ":"))
        print(f"{dst}: {len(lines)} lines, {os.path.getsize(os.path.join(DST, dst)) / 1e3:.0f} kB")
    with open(os.path.join(SRC, "labels-countries.json")) as f:
        lab = json.load(f)
    keep = [x for x in lab["features"] if x["properties"]["n"] in LABELS]
    for x in keep:
        x["properties"]["n"] = LABELS[x["properties"]["n"]]
    lab["features"] = keep
    with open(os.path.join(DST, "labels.json"), "w") as f:
        json.dump(lab, f, ensure_ascii=False, separators=(",", ":"))
    print(f"labels.json: {len(keep)} countries: {', '.join(x['properties']['n'] for x in keep)}")
    fonts = os.path.join(DST, "fonts")
    if os.path.exists(fonts):
        shutil.rmtree(fonts)
    shutil.copytree(os.path.join(SRC, "fonts"), fonts)
    print("fonts copied")


if __name__ == "__main__":
    main()
