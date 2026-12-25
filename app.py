"""
SVG Region Paint Bucket — Flask backend (Splotch-style).
Adopts splotch's structure: Flask + SQLite-backed gallery, plus an optional
/api/process-svg endpoint that uses region_detect.py (raster flood-fill,
ported from the v13 client engine) as a server-side fallback.
"""
import os
import re
import sqlite3
from datetime import datetime
from io import BytesIO
from xml.etree import ElementTree as ET

from flask import Flask, render_template, request, jsonify, g, send_file, abort

APP_ROOT = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(APP_ROOT, "paint_bucket.db")

app = Flask(__name__, static_folder="static", template_folder="templates")


# ---------- Database ----------
SCHEMA = """
CREATE TABLE IF NOT EXISTS creations (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    title         TEXT    NOT NULL DEFAULT 'Untitled',
    template_id   TEXT    NOT NULL DEFAULT 'paint-bucket',
    svg           TEXT    NOT NULL,
    thumbnail     TEXT,
    palette_id    TEXT,
    region_count  INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT    NOT NULL,
    updated_at    TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_creations_created ON creations(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_creations_updated ON creations(updated_at DESC);
"""


def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(_):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    conn = sqlite3.connect(DB_PATH)
    conn.executescript(SCHEMA)
    conn.commit()
    conn.close()


# ---------- Routes: HTML ----------
@app.route("/")
def index():
    return render_template("index.html")


# ---------- Routes: Gallery CRUD ----------
@app.route("/api/creations", methods=["GET"])
def list_creations():
    db = get_db()
    rows = db.execute(
        "SELECT id, title, template_id, thumbnail, palette_id, region_count, created_at, updated_at "
        "FROM creations ORDER BY updated_at DESC LIMIT 200"
    ).fetchall()
    return jsonify([dict(r) for r in rows])


@app.route("/api/creations", methods=["POST"])
def save_creation():
    data = request.get_json(silent=True) or {}
    title = (data.get("title") or "Untitled").strip()[:120]
    template_id = (data.get("template_id") or "paint-bucket").strip()[:60]
    svg = data.get("svg") or ""
    thumbnail = data.get("thumbnail")  # data:image/svg+xml;base64,... or data:image/png;base64,...
    palette_id = (data.get("palette_id") or "v13").strip()[:40]
    region_count = int(data.get("region_count") or 0)

    if not svg or len(svg) > 4_000_000:
        return jsonify({"error": "invalid svg"}), 400

    now = datetime.utcnow().isoformat(timespec="seconds") + "Z"
    db = get_db()
    cur = db.execute(
        "INSERT INTO creations (title, template_id, svg, thumbnail, palette_id, region_count, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (title, template_id, svg, thumbnail, palette_id, region_count, now, now),
    )
    db.commit()
    return jsonify({"id": cur.lastrowid, "title": title, "created_at": now}), 201


@app.route("/api/creations/<int:cid>", methods=["GET"])
def get_creation(cid):
    db = get_db()
    row = db.execute("SELECT * FROM creations WHERE id = ?", (cid,)).fetchone()
    if row is None:
        abort(404)
    return jsonify(dict(row))


@app.route("/api/creations/<int:cid>", methods=["PATCH"])
def rename_creation(cid):
    data = request.get_json(silent=True) or {}
    title = (data.get("title") or "").strip()[:120]
    if not title:
        return jsonify({"error": "title required"}), 400
    now = datetime.utcnow().isoformat(timespec="seconds") + "Z"
    db = get_db()
    db.execute("UPDATE creations SET title = ?, updated_at = ? WHERE id = ?", (title, now, cid))
    db.commit()
    return jsonify({"ok": True})


@app.route("/api/creations/<int:cid>", methods=["DELETE"])
def delete_creation(cid):
    db = get_db()
    db.execute("DELETE FROM creations WHERE id = ?", (cid,))
    db.commit()
    return jsonify({"ok": True})


@app.route("/api/creations/<int:cid>/download")
def download_creation(cid):
    db = get_db()
    row = db.execute("SELECT title, svg FROM creations WHERE id = ?", (cid,)).fetchone()
    if row is None:
        abort(404)
    buf = BytesIO()
    buf.write(b'<?xml version="1.0" encoding="UTF-8"?>\n')
    buf.write(row["svg"].encode("utf-8"))
    buf.seek(0)
    safe = "".join(c for c in row["title"] if c.isalnum() or c in "-_") or "paint-bucket"
    return send_file(buf, mimetype="image/svg+xml", as_attachment=True, download_name=f"{safe}.svg")


@app.route("/api/creations/export-all")
def export_all():
    """Bundle every saved creation into a single .zip of .svg files."""
    import zipfile
    db = get_db()
    rows = db.execute("SELECT id, title, svg FROM creations ORDER BY created_at").fetchall()
    if not rows:
        abort(404)
    buf = BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        seen = {}
        for r in rows:
            safe = "".join(c for c in (r["title"] or "untitled") if c.isalnum() or c in "-_ ").strip() or "untitled"
            n = seen.get(safe, 0) + 1
            seen[safe] = n
            name = f"{safe}.svg" if n == 1 else f"{safe} ({n}).svg"
            content = '<?xml version="1.0" encoding="UTF-8"?>\n' + (r["svg"] or "")
            zf.writestr(name, content)
    buf.seek(0)
    return send_file(
        buf,
        mimetype="application/zip",
        as_attachment=True,
        download_name=f"paint-bucket-gallery-{datetime.utcnow():%Y%m%d}.zip",
    )


# ---------- Routes: optional server-side SVG preprocessing ----------
# The v13 engine runs fully in the browser (canvas flood-fill), so this is
# only used if you want to pre-process / sanitize SVGs server-side, or test
# region_detect.py against an uploaded file. Returns sanitized + region-
# tagged SVG, same shape as splotch's /api/process-svg.

SVG_NS = "http://www.w3.org/2000/svg"
XLINK_NS = "http://www.w3.org/1999/xlink"
ET.register_namespace("", SVG_NS)
ET.register_namespace("xlink", XLINK_NS)

DROP_TAGS = {
    "script", "foreignObject", "iframe", "embed", "object",
    "style", "defs", "clipPath", "mask", "filter",
    "pattern", "linearGradient", "radialGradient",
    "metadata", "title", "desc",
}
DANGEROUS_ATTR_RE = re.compile(r"^on", re.IGNORECASE)


def _local(tag: str) -> str:
    if tag.startswith("{"):
        return tag.split("}", 1)[1]
    return tag


_region_detector = None


def _get_region_detector():
    global _region_detector
    if _region_detector is None:
        try:
            import region_detect  # noqa: F401
            _region_detector = region_detect
        except Exception as e:
            app.logger.warning(f"region_detect unavailable: {e}")
            _region_detector = False
    return _region_detector or None


def sanitize_svg(raw_svg: str) -> str:
    """Strip event handlers and drop dangerous subtrees from an SVG string."""
    try:
        root = ET.fromstring(raw_svg)
    except ET.ParseError as e:
        raise ValueError(f"Invalid SVG: {e}")
    if _local(root.tag) != "svg":
        raise ValueError("Root element is not <svg>.")
    for el in root.iter():
        for attr_name in list(el.attrib):
            if DANGEROUS_ATTR_RE.match(_local(attr_name)):
                del el.attrib[attr_name]
    # walk and drop dangerous-tag subtrees in-place
    def prune(parent):
        for child in list(parent):
            if _local(child.tag) in DROP_TAGS:
                parent.remove(child)
            else:
                prune(child)
    prune(root)
    return ET.tostring(root, encoding="unicode")


@app.route("/api/process-svg", methods=["POST"])
def api_process_svg():
    """
    Server-side fallback: sanitize and (optionally) run region_detect.py
    against the uploaded SVG. The v13 client engine doesn't need this — it
    does its own flood-fill in the browser — but it's exposed for parity
    with splotch and for testing the Python region detector.
    """
    data = request.get_json(silent=True) or {}
    raw = data.get("svg", "")
    if not raw:
        return jsonify({"error": "No SVG provided."}), 400
    if len(raw) > 2_000_000:
        return jsonify({"error": "SVG too large (max 2MB)."}), 400

    try:
        clean = sanitize_svg(raw)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400

    out = {"svg": clean}

    detector = _get_region_detector()
    if detector is not None:
        try:
            visual = detector.detect_regions_from_svg(
                raw, max_dim=600, min_area_ratio=0.0008, max_regions=120
            )
            out["regions"] = [
                {"id": r["id"], "is_outer": r["is_outer"], "area": r["area"]}
                for r in visual.get("regions", [])
            ]
        except Exception as e:
            app.logger.warning(f"visual region detection failed: {e}")
            out["regions_error"] = str(e)
    return jsonify(out)


# ---------- Bootstrap ----------
init_db()


if __name__ == "__main__":
    app.run(debug=True, host="0.0.0.0", port=2333)
