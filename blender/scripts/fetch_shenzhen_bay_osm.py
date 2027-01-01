#!/usr/bin/env python3
"""Fetch and normalize real OpenStreetMap geometry for Shenzhen Bay (Nanshan).

Saves a compact, deterministic, offline-reproducible snapshot under
``blender/data/shenzhen_bay_osm.json`` used by ``formal_track_shenzhen_bay.py``.

Data attribution: © OpenStreetMap contributors (ODbL 1.0).
Origin: LAT0=22.5160, LON0=113.9440 (equirectangular projection, Blender +X=East, +Y=North).
"""

from __future__ import annotations

import argparse
import json
import math
import urllib.parse
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = REPO_ROOT / "blender" / "data" / "shenzhen_bay_osm.json"

LAT0 = 22.5160
LON0 = 113.9440
METERS_PER_DEG_LAT = 110574.0
METERS_PER_DEG_LON = 111320.0 * math.cos(math.radians(LAT0))

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
QUERY = """
[out:json][timeout:60];
(
  way["natural"="coastline"](22.482,113.928,22.530,113.972);
  way["natural"="water"](22.502,113.936,22.526,113.960);
  relation(10175109);
  relation(18459537);
  way["building"](22.506,113.932,22.526,113.952);
  way(665408865);
  way(665408866);
  way(529272473);
  way(562534109);
  way(232498909);
  way(232498906);
  way(535468313);
  way(535468314);
  way["highway"="motorway"]["bridge"="yes"](22.480,113.936,22.502,113.958);
  way["highway"~"^(primary|secondary)$"](22.506,113.936,22.526,113.954);
);
out body;
>;
out skel qt;
"""


def to_xy(lat: float, lon: float) -> list[float]:
    x = (lon - LON0) * METERS_PER_DEG_LON
    y = (lat - LAT0) * METERS_PER_DEG_LAT
    return [round(x, 2), round(y, 2)]


def parse_height(tags: dict, default_h: float = 28.0) -> float:
    raw = str(tags.get("height", "")).lower().replace("m", "").strip()
    if raw:
        try:
            return max(6.0, float(raw))
        except ValueError:
            pass
    lvl = str(tags.get("building:levels", "")).strip()
    if lvl:
        try:
            return max(6.0, float(lvl) * 3.8)
        except ValueError:
            pass
    return default_h


def simplify_polyline(pts: list[list[float]], tol: float = 3.0) -> list[list[float]]:
    if len(pts) <= 2:
        return pts
    # Iterative Ramer-Douglas-Peucker
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a <= 1:
            continue
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        seg_len_sq = dx * dx + dy * dy
        max_d = -1.0
        idx = -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if seg_len_sq < 1e-8:
                d = math.hypot(px - ax, py - ay)
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / seg_len_sq))
                d = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
            if d > max_d:
                max_d = d
                idx = i
        if max_d > tol and idx != -1:
            keep[idx] = True
            stack.append((a, idx))
            stack.append((idx, b))
    return [p for p, k in zip(pts, keep) if k]


def stitch_relation_outer(rel: dict, ways_by_id: dict, nodes: dict) -> list[list[float]]:
    segs: list[list[int]] = []
    for member in rel.get("members", []):
        if member.get("type") == "way" and member.get("role", "") in ("outer", ""):
            way = ways_by_id.get(member["ref"])
            if way and way.get("nodes"):
                segs.append(list(way["nodes"]))
    if not segs:
        return []
    ring = segs.pop(0)
    while segs:
        matched = False
        for i, seg in enumerate(segs):
            if seg[0] == ring[-1]:
                ring.extend(seg[1:])
                segs.pop(i)
                matched = True
                break
            if seg[-1] == ring[-1]:
                ring.extend(reversed(seg[:-1]))
                segs.pop(i)
                matched = True
                break
            if seg[-1] == ring[0]:
                ring = seg[:-1] + ring
                segs.pop(i)
                matched = True
                break
            if seg[0] == ring[0]:
                ring = list(reversed(seg[1:])) + ring
                segs.pop(i)
                matched = True
                break
        if not matched:
            break
    pts = [to_xy(*nodes[n]) for n in ring if n in nodes]
    if len(pts) > 2 and pts[0] == pts[-1]:
        pts = pts[:-1]
    return pts


def stitch_coastline(coast_ways: list[dict], nodes: dict) -> list[list[float]]:
    # Pick coastline segments spanning Nanshan east/south waterfront (y in [-1600, 900])
    segs = []
    for way in coast_ways:
        ids = way.get("nodes", [])
        if len(ids) < 2:
            continue
        pts = [to_xy(*nodes[i]) for i in ids if i in nodes]
        if any(-1800 <= p[1] <= 900 and -300 <= p[0] <= 1900 for p in pts):
            segs.append((ids, pts))
    # Stitch chains by shared node IDs
    chains: list[list[int]] = [list(ids) for ids, _ in segs]
    merged = True
    while merged:
        merged = False
        for i in range(len(chains)):
            for j in range(i + 1, len(chains)):
                if chains[i][-1] == chains[j][0]:
                    chains[i].extend(chains[j][1:])
                    chains.pop(j)
                    merged = True
                    break
                if chains[j][-1] == chains[i][0]:
                    chains[j].extend(chains[i][1:])
                    chains[i] = chains.pop(j)
                    merged = True
                    break
            if merged:
                break
    # Keep the longest open coastal chain
    chains.sort(key=len, reverse=True)
    if not chains:
        return []
    pts = [to_xy(*nodes[i]) for i in chains[0] if i in nodes]
    return simplify_polyline(pts, tol=5.0)


def bbox_center(pts: list[list[float]]) -> list[float]:
    return [
        round(sum(p[0] for p in pts) / len(pts), 2),
        round(sum(p[1] for p in pts) / len(pts), 2),
    ]


def poly_area(pts: list[list[float]]) -> float:
    n = len(pts)
    if n < 3:
        return 0.0
    s = 0.0
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        s += x1 * y2 - x2 * y1
    return abs(s) * 0.5


def build_snapshot(raw: dict) -> dict:
    els = raw.get("elements", [])
    nodes = {e["id"]: (e["lat"], e["lon"]) for e in els if e["type"] == "node"}
    ways_by_id = {e["id"]: e for e in els if e["type"] == "way"}
    rels_by_id = {e["id"]: e for e in els if e["type"] == "relation"}

    lake_pts = simplify_polyline(
        stitch_relation_outer(rels_by_id[10175109], ways_by_id, nodes), tol=3.5
    )
    tpark_pts = simplify_polyline(
        stitch_relation_outer(rels_by_id[18459537], ways_by_id, nodes), tol=4.0
    )

    coast_ways = [
        w for w in ways_by_id.values() if w.get("tags", {}).get("natural") == "coastline"
    ]
    coast_pts = stitch_coastline(coast_ways, nodes)

    # Named hero landmarks (exact OSM way ids)
    landmark_ids = {
        "spring_bamboo": 529272473,       # 中国华润大厦 (392.5m)
        "spring_cocoon_arena": 665408865, # 深圳湾体育馆
        "spring_cocoon_pool": 665408866,  # 深圳湾游泳馆
        "starlight_bridge": 562534109,    # 人才星光大道
        "houhai_bridge_south": 232498909, # 后海大桥
        "houhai_bridge_north": 232498906, # 后海二桥
    }
    landmarks: dict[str, dict] = {}
    for key, wid in landmark_ids.items():
        w = ways_by_id.get(wid)
        if not w:
            continue
        pts = [to_xy(*nodes[n]) for n in w.get("nodes", []) if n in nodes]
        if len(pts) >= 3 and pts[0] == pts[-1]:
            pts = pts[:-1]
        if not pts:
            continue
        t = w.get("tags", {})
        landmarks[key] = {
            "osmWayId": wid,
            "name": t.get("name", key),
            "height": round(parse_height(t, 40.0 if "cocoon" in key else 10.0), 1),
            "center": bbox_center(pts),
            "points": simplify_polyline(pts, tol=1.5),
        }

    # Shenzhen Bay Bridge corridor (distant cable-stayed bridge axis heading south-southeast)
    bridge_pts = []
    for w in ways_by_id.values():
        t = w.get("tags", {})
        if t.get("highway") == "motorway" and t.get("bridge") == "yes":
            for n in w.get("nodes", []):
                if n in nodes:
                    bridge_pts.append(to_xy(*nodes[n]))
    if bridge_pts:
        bridge_pts.sort(key=lambda p: -p[1])
        bridge_axis = [bridge_pts[0], bridge_pts[-1]]
    else:
        bridge_axis = [[50.0, -2450.0], [850.0, -3900.0]]

    # Filter real Houhai / Nanshan skyline buildings (keep meaningful silhouettes, skip tiny sheds)
    hero_exclude = {529272473, 665408865, 665408866}
    buildings = []
    for wid, w in sorted(ways_by_id.items()):
        if wid in hero_exclude:
            continue
        t = w.get("tags", {})
        if "building" not in t:
            continue
        pts = [to_xy(*nodes[n]) for n in w.get("nodes", []) if n in nodes]
        if len(pts) < 4:
            continue
        if pts[0] == pts[-1]:
            pts = pts[:-1]
        if len(pts) < 3:
            continue
        area = poly_area(pts)
        if area < 180.0:
            continue
        cx, cy = bbox_center(pts)
        # Keep the Houhai / Talent Park / Sports Center corridor visible from the track
        if not (-1350.0 <= cx <= 520.0 and -1050.0 <= cy <= 1050.0):
            continue
        h = parse_height(t, 36.0 if area > 900.0 else 22.0)
        # Categorize purely for stylized facade tinting (no brand logos used)
        btype = t.get("building", "yes")
        if h >= 180.0:
            kind = "supertall"
        elif h >= 90.0:
            kind = "highrise"
        elif btype in ("apartments", "residential"):
            kind = "residential"
        else:
            kind = "midrise"
        simple = simplify_polyline(pts, tol=2.2)
        if len(simple) < 3:
            simple = pts[: min(len(pts), 12)]
        buildings.append(
            {
                "osmWayId": wid,
                "height": round(h, 1),
                "kind": kind,
                "center": [cx, cy],
                "footprint": simple,
            }
        )

    # Sort tallest first and cap at 110 crisp towers/blocks so standard GLB stays lean
    buildings.sort(key=lambda b: (-b["height"], b["osmWayId"]))
    buildings = buildings[:110]

    # Major coastal roads & greenway references (Wanghais Rd, Keyuan S Rd, etc.)
    road_refs = {}
    for road_name in ("望海路", "科苑南路", "海德三道", "登良路", "东滨路"):
        segs = []
        for w in ways_by_id.values():
            t = w.get("tags", {})
            if t.get("name") == road_name and "highway" in t:
                pts = [to_xy(*nodes[n]) for n in w.get("nodes", []) if n in nodes]
                if len(pts) >= 2:
                    segs.append(simplify_polyline(pts, tol=4.0))
        if segs:
            road_refs[road_name] = segs

    return {
        "schemaVersion": 1,
        "attribution": "© OpenStreetMap contributors (ODbL 1.0)",
        "source": "Overpass API (overpass-api.de)",
        "origin": {"lat": LAT0, "lon": LON0, "projection": "equirectangular_m_blender_xy"},
        "coastline": coast_pts,
        "talentPark": tpark_pts,
        "innerLake": lake_pts,
        "landmarks": landmarks,
        "shenzhenBayBridgeAxis": bridge_axis,
        "roads": road_refs,
        "buildings": buildings,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch real Shenzhen Bay OSM snapshot")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()

    req = urllib.request.Request(
        OVERPASS_URL,
        data=urllib.parse.urlencode({"data": QUERY}).encode("utf-8"),
        headers={"User-Agent": "cycle-racing-track-builder/1.0"},
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        raw = json.loads(resp.read().decode("utf-8"))

    snap = build_snapshot(raw)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(snap, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(
        f"[fetch_shenzhen_bay_osm] wrote {args.out} "
        f"(coast={len(snap['coastline'])}, tpark={len(snap['talentPark'])}, "
        f"lake={len(snap['innerLake'])}, landmarks={len(snap['landmarks'])}, "
        f"buildings={len(snap['buildings'])})"
    )


if __name__ == "__main__":
    main()
