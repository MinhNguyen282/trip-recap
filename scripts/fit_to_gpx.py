# /// script
# requires-python = ">=3.11"
# dependencies = ["fitdecode"]
# ///
"""Convert Garmin FIT activities to GPX, keeping only position, elevation and time.

usage: uv run scripts/fit_to_gpx.py ACTIVITY.fit ...
"""
import json, sys
from pathlib import Path
import fitdecode

out = Path(__file__).parent.parent / "tracks"
summary = []
for n, src in enumerate(sorted(sys.argv[1:]), 1):
    points = []
    with fitdecode.FitReader(src) as reader:
        for m in reader:
            if m.frame_type != fitdecode.FIT_FRAME_DATA or m.name not in ("record", "session"):
                continue
            v = {f.name: f.value for f in m.fields}
            if m.name == "session":
                summary.append({"km": round(v["total_distance"] / 1000, 3), "up": v["total_ascent"], "down": v["total_descent"]})
            elif v.get("position_lat") is not None:
                lat, lon = v["position_lat"] * 180 / 2**31, v["position_long"] * 180 / 2**31
                points.append(f'<trkpt lat="{lat:.6f}" lon="{lon:.6f}"><ele>{v["enhanced_altitude"]:.1f}</ele>'
                              f'<time>{v["timestamp"].strftime("%Y-%m-%dT%H:%M:%SZ")}</time></trkpt>')
    (out / f"ta-nang-phan-dung-{n}.gpx").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="trip-recap" xmlns="http://www.topografix.com/GPX/1/1">\n'
        f"<trk><name>Tà Năng – Phan Dũng, part {n}</name><trkseg>\n" + "\n".join(points) + "\n</trkseg></trk>\n</gpx>\n",
        encoding="utf-8")
    print(src, len(points), "points")
(out / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
