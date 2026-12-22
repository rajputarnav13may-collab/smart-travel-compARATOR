from urllib.error import HTTPError

import pytest

import app as travel_app


@pytest.fixture
def client():
    return travel_app.app.test_client()


def test_location_search_returns_formatted_suggestions(client, monkeypatch):
    results = [{"label": "New Delhi, Delhi, India", "lat": 28.6139, "lon": 77.2090}]
    monkeypatch.setattr(travel_app, "_search_photon", lambda query: results)

    response = client.get("/api/locations?q=New%20Delhi")

    assert response.status_code == 200
    assert response.get_json() == {"results": results}


def test_location_search_skips_provider_for_short_queries(client, monkeypatch):
    def unexpected_search(_query):
        pytest.fail("Short queries should not call Photon")

    monkeypatch.setattr(travel_app, "_search_photon", unexpected_search)

    response = client.get("/api/locations?q=D")

    assert response.status_code == 200
    assert response.get_json() == {"results": []}


def test_location_search_rejects_oversized_queries(client, monkeypatch):
    monkeypatch.setattr(travel_app, "_search_photon", lambda _query: pytest.fail("Query should be rejected"))

    response = client.get("/api/locations?q=" + ("a" * 121))

    assert response.status_code == 400
    assert response.get_json() == {"error": "Please enter a shorter location name."}


def test_location_search_reports_upstream_failure(client, monkeypatch):
    def unavailable(_query):
        raise travel_app.LocationSearchError("Location search is temporarily unavailable.")

    monkeypatch.setattr(travel_app, "_search_photon", unavailable)

    response = client.get("/api/locations?q=Delhi")

    assert response.status_code == 503
    assert response.get_json() == {"error": "Location search is temporarily unavailable."}


def test_location_search_reports_photon_rate_limit(client, monkeypatch):
    def rate_limited(_request, timeout):
        assert timeout == 5
        raise HTTPError("https://photon.komoot.io/api/", 429, "Too Many Requests", {}, None)

    travel_app._search_photon.cache_clear()
    monkeypatch.setattr(travel_app, "urlopen", rate_limited)

    response = client.get("/api/locations?q=rate-limited-place")

    assert response.status_code == 503
    assert response.get_json() == {
        "error": "Location search is busy. Please wait a moment and try again."
    }


def test_both_existing_pages_load_the_shared_autocomplete(client):
    home = client.get("/")
    compare = client.get("/compare")

    assert home.status_code == compare.status_code == 200
    assert b'data-autocomplete="from"' in home.data
    assert b'data-autocomplete="to"' in home.data
    assert b'data-autocomplete="from"' in compare.data
    assert b'data-autocomplete="to"' in compare.data
    assert b"js/location-autocomplete.js" in home.data
    assert b"js/location-autocomplete.js" in compare.data
    assert b"advanced-settings" in compare.data
    assert b'class="route-options"' in compare.data


def test_photon_results_include_location_context_and_exclude_other_countries():
    payload = {
        "features": [
            {
                "geometry": {"coordinates": [77.2090, 28.6139]},
                "properties": {
                    "name": "New Delhi",
                    "city": "New Delhi",
                    "state": "Delhi",
                    "country": "India",
                    "countrycode": "IN",
                },
            },
            {
                "geometry": {"coordinates": [-74.0060, 40.7128]},
                "properties": {"name": "Delhi", "country": "United States", "countrycode": "US"},
            },
        ]
    }

    results = travel_app._format_photon_results(payload)

    assert results == [{"label": "New Delhi, Delhi, India", "lat": 28.6139, "lon": 77.2090}]


def test_photon_ranks_specific_sector_before_broad_administrative_result():
    payload = {
        "features": [
            {
                "geometry": {"coordinates": [77.3600, 28.6100]},
                "properties": {
                    "name": "Sector 62",
                    "city": "Noida",
                    "state": "Uttar Pradesh",
                    "country": "India",
                    "type": "district",
                },
            },
            {
                "geometry": {"coordinates": [77.3650, 28.6200]},
                "properties": {
                    "name": "Sector 62",
                    "locality": "Sector 62",
                    "city": "Noida",
                    "state": "Uttar Pradesh",
                    "country": "India",
                    "type": "house",
                    "osm_key": "amenity",
                },
            },
        ]
    }

    results = travel_app._format_photon_results(payload, "Sector 62")

    assert results[0]["lat"] == 28.62
    assert results[0]["label"].startswith("Sector 62, Noida")
