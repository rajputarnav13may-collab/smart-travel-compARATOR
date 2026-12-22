import json, os, sqlite3
import re
from functools import lru_cache
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from flask import Flask, g, jsonify, render_template, request
from ai_travel import (
    AssistantError,
    RouteLookupError,
    build_estimate,
    confirm_location,
    extract_updates,
    lookup_road_route,
    merge_updates,
    sanitize_history,
    sanitize_state,
)
from travel_calculator import calc

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024
DB = os.environ.get("DB_PATH", os.path.join(os.path.dirname(os.path.abspath(__file__)), "travel.db"))
PHOTON_URL = "https://photon.komoot.io/api/"


class LocationSearchError(Exception):
    pass


def _format_photon_results(payload, query=""):
    results = []
    seen = set()
    for feature in payload.get("features", []):
        if not isinstance(feature, dict):
            continue
        properties = feature.get("properties")
        if not isinstance(properties, dict):
            continue
        country = str(properties.get("country") or "")
        country_code = str(properties.get("countrycode", "")).casefold()
        if country and country.casefold() != "india" and country_code != "in":
            continue

        geometry = feature.get("geometry")
        coordinates = geometry.get("coordinates") if isinstance(geometry, dict) else None
        if not isinstance(coordinates, (list, tuple)) or len(coordinates) < 2:
            continue
        try:
            lon, lat = float(coordinates[0]), float(coordinates[1])
        except (TypeError, ValueError):
            continue
        if not (-180 <= lon <= 180 and -90 <= lat <= 90):
            continue

        parts = []
        for key in ("name", "street", "locality", "suburb", "district", "city", "county", "state", "country"):
            part = properties.get(key)
            if part and str(part).casefold() not in {item.casefold() for item in parts}:
                parts.append(str(part))
        if not parts:
            continue
        if not country and parts[-1].casefold() != "india":
            parts.append("India")

        label = ", ".join(parts)
        place_key = (label.casefold(), round(lat, 6), round(lon, 6))
        if place_key in seen:
            continue
        seen.add(place_key)
        normalize = lambda value: " ".join(re.sub(r"[^a-z0-9]+", " ", value.casefold()).split())
        normalized_query = normalize(query)
        name = normalize(str(properties.get("name") or ""))
        context = normalize(" ".join(parts))
        query_tokens = normalized_query.split()
        score = 0
        if normalized_query and name == normalized_query:
            score += 100
        elif normalized_query and normalized_query in name:
            score += 60
        if query_tokens and all(token in context.split() for token in query_tokens):
            score += 15
        score += {"house": 8, "street": 6, "city": -5, "district": -15,
                  "county": -20, "state": -30, "country": -40}.get(
                      str(properties.get("type") or "").casefold(), 0)
        if properties.get("osm_key") in {"amenity", "building", "railway", "shop", "tourism"}:
            score += 2
        results.append((score, {"label": label, "lat": lat, "lon": lon}))
    results.sort(key=lambda result: result[0], reverse=True)
    return [result for _, result in results]


@lru_cache(maxsize=256)
def _search_photon(query):
    params = urlencode({"q": query + ", India", "limit": 8, "lang": "en"})
    req = Request(
        PHOTON_URL + "?" + params,
        headers={"User-Agent": "SmartTravelComparator/1.0 (location suggestions)"},
    )
    try:
        with urlopen(req, timeout=5) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        if exc.code == 429:
            raise LocationSearchError("Location search is busy. Please wait a moment and try again.") from exc
        raise LocationSearchError("Location search is temporarily unavailable. Please try again.") from exc
    except (URLError, TimeoutError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise LocationSearchError("Location search is temporarily unavailable. Please try again.") from exc
    if not isinstance(payload, dict) or not isinstance(payload.get("features"), list):
        raise LocationSearchError("Location search returned an unexpected response. Please try again.")
    return _format_photon_results(payload, query)


def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(_):
    d = g.pop("db", None)
    if d:
        d.close()


def cid():
    """Each browser sends its own random id, so visitors only see their own history."""
    return (request.headers.get("X-Client-Id") or "anon")[:64]


def init_db():
    with sqlite3.connect(DB) as c:
        c.execute("""CREATE TABLE IF NOT EXISTS history(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created TEXT DEFAULT CURRENT_TIMESTAMP,
            title TEXT, inputs TEXT, summary TEXT)""")
        if "client" not in [r[1] for r in c.execute("PRAGMA table_info(history)")]:
            c.execute("ALTER TABLE history ADD COLUMN client TEXT DEFAULT 'anon'")


@app.route("/")
def home():
    return render_template("home.html")


@app.route("/compare")
def compare():
    return render_template("index.html")


@app.get("/api/locations")
def search_locations():
    query = request.args.get("q", "").strip()
    if len(query) < 2:
        return jsonify(results=[])
    if len(query) > 120:
        return jsonify(error="Please enter a shorter location name."), 400
    try:
        results = _search_photon(query.casefold())
    except LocationSearchError as exc:
        app.logger.warning("Location search failed: %s", exc)
        return jsonify(error=str(exc)), 503
    return jsonify(results=results)


@app.post("/api/ai/chat")
def ai_chat():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify(error="Send a valid JSON request."), 400
    message = payload.get("message")
    if not isinstance(message, str) or not message.strip():
        return jsonify(error="Type a message before sending."), 400
    if len(message) > 1200:
        return jsonify(error="Please keep each message under 1,200 characters."), 400

    state = sanitize_state(payload.get("state"))
    try:
        updates = extract_updates(message.strip(), state, sanitize_history(payload.get("history")))
        state = merge_updates(state, updates)
        result = build_estimate(state, _search_photon, lookup_road_route, calc)
        if not os.environ.get("GEMINI_API_KEY", "").strip():
            result["assistant_mode"] = "local"
    except AssistantError as exc:
        return jsonify(error=str(exc)), exc.status_code
    except LocationSearchError as exc:
        app.logger.warning("AI assistant location lookup failed: %s", exc)
        return jsonify(error=str(exc)), 503
    except RouteLookupError as exc:
        return jsonify(error=str(exc)), 503
    return jsonify(result)


@app.post("/api/ai/confirm-location")
def ai_confirm_location():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify(error="Send a valid JSON request."), 400
    state = sanitize_state(payload.get("state"))
    try:
        state = confirm_location(
            state,
            payload.get("field"),
            payload.get("candidate"),
            _search_photon,
        )
        result = build_estimate(state, _search_photon, lookup_road_route, calc)
    except AssistantError as exc:
        return jsonify(error=str(exc)), exc.status_code
    except LocationSearchError as exc:
        app.logger.warning("AI assistant location confirmation failed: %s", exc)
        return jsonify(error=str(exc)), 503
    except RouteLookupError as exc:
        return jsonify(error=str(exc)), 503
    return jsonify(result)


@app.get("/api/history")
def list_history():
    rows = db().execute("SELECT * FROM history WHERE client=? ORDER BY id DESC LIMIT 200", (cid(),)).fetchall()
    return jsonify([{"id": r["id"], "created": r["created"], "title": r["title"],
                     "inputs": json.loads(r["inputs"]), "summary": json.loads(r["summary"])} for r in rows])


@app.post("/api/history")
def save_history():
    d = request.get_json(silent=True) or {}
    if not isinstance(d.get("inputs"), dict) or not isinstance(d.get("summary"), dict):
        return jsonify(error="Invalid data"), 400
    db().execute("INSERT INTO history(title,inputs,summary,client) VALUES(?,?,?,?)",
                 (str(d.get("title", "Trip"))[:200], json.dumps(d["inputs"]), json.dumps(d["summary"]), cid()))
    db().commit()
    return jsonify(ok=True), 201


@app.delete("/api/history/<int:i>")
def delete_one(i):
    db().execute("DELETE FROM history WHERE id=? AND client=?", (i, cid()))
    db().commit()
    return jsonify(ok=True)


@app.delete("/api/history")
def delete_all():
    db().execute("DELETE FROM history WHERE client=?", (cid(),))
    db().commit()
    return jsonify(ok=True)


init_db()
if __name__ == "__main__":
    app.run(host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", 5000)),
            debug=os.environ.get("FLASK_DEBUG") == "1")
