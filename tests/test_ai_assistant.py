import pytest

import ai_travel
import app as travel_app


@pytest.fixture
def client():
    return travel_app.app.test_client()


def _place(label="New Delhi, Delhi, India", query="Delhi", lat=28.6139, lon=77.2090):
    return {"query": query, "label": label, "lat": lat, "lon": lon}


def _complete_state():
    return {
        "origin_query": "Delhi",
        "origin": _place(),
        "destination_query": "Jaipur",
        "destination": _place("Jaipur, Rajasthan, India", "Jaipur", 26.9124, 75.7873),
        "passengers": 2,
        "trip_type": "one_way",
        "travel_days": 1,
        "fuel": "Petrol",
        "assumptions": {},
    }


def test_ai_chat_validates_request_before_calling_gemini(client, monkeypatch):
    monkeypatch.setattr(
        travel_app,
        "extract_updates",
        lambda *_args: pytest.fail("Empty messages must be rejected before Gemini"),
    )

    response = client.post("/api/ai/chat", json={"message": " "})

    assert response.status_code == 400
    assert response.get_json() == {"error": "Type a message before sending."}


def test_local_parser_extracts_common_trip_details_without_gemini(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    updates = ai_travel.extract_updates(
        "Compare Delhi to Jaipur for 2 people, round trip, budget under ₹2,500, prefer train",
        {},
        [],
    )

    assert updates["origin_query"] == "Delhi"
    assert updates["destination_query"] == "Jaipur"
    assert updates["passengers"] == 2
    assert updates["trip_type"] == "round_trip"
    assert updates["budget_amount"] == 2500
    assert updates["budget_currency"] == "INR"
    assert updates["preferred_modes"] == ["Train"]


def test_ai_chat_uses_local_fallback_and_keeps_regular_comparison_working(client, monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(
        travel_app,
        "_search_photon",
        lambda query: [_place(query=query)] if query == "delhi" else [
            _place("Jaipur, Rajasthan, India", "Jaipur", 26.9124, 75.7873)
        ],
    )
    response = client.post("/api/ai/chat", json={
        "message": "Delhi to Jaipur for 2 people, round trip",
        "state": {},
        "history": [],
    })

    assert response.status_code == 200
    result = response.get_json()
    assert result["assistant_mode"] == "local"
    assert result["status"] == "choose_location"
    assert result["state"]["origin_query"] == "Delhi"
    assert result["state"]["destination_query"] == "Jaipur"
    assert result["state"]["passengers"] == 2
    assert result["state"]["trip_type"] == "round_trip"
    assert client.get("/compare").status_code == 200


def test_local_parser_does_not_invent_trip_details_without_a_route(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    assert ai_travel.extract_updates("Hello, can you help?", {}, []) == {}


def test_gemini_sdk_uses_configured_model_and_structured_response(monkeypatch):
    from google import genai

    captured = {}

    class FakeClient:
        def __init__(self, api_key):
            captured["api_key"] = api_key
            self.interactions = self

        def create(self, **kwargs):
            captured.update(kwargs)
            return type("Response", (), {
                "output_text": (
                    '{"origin_query":"Delhi","destination_query":"Jaipur","passengers":2,'
                    '"trip_type":"round_trip","budget_amount":2500,"budget_currency":"INR",'
                    '"preferred_modes":["Train"],"priority":"cost","departure_date":null,'
                    '"return_date":null,"departure_time":null,"max_duration_minutes":null,'
                    '"accessibility":null,"luggage":null,"live_schedule_requested":null}'
                )
            })()

    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-test-model")
    monkeypatch.setattr(genai, "Client", FakeClient)

    updates = ai_travel.extract_updates("Delhi to Jaipur, two people, round trip", {}, [])

    assert updates["origin_query"] == "Delhi"
    assert updates["trip_type"] == "round_trip"
    assert updates["budget_amount"] == 2500
    assert captured["model"] == "gemini-test-model"
    assert captured["timeout"] == 15
    assert captured["automatic_continuation"] is False
    assert captured["response_format"]["mime_type"] == "application/json"


def test_gemini_invalid_json_is_reported_as_a_safe_service_error(monkeypatch):
    from google import genai

    class FakeClient:
        def __init__(self, api_key):
            self.interactions = self

        def create(self, **kwargs):
            return type("Response", (), {"output_text": "not json"})()

    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(genai, "Client", FakeClient)

    with pytest.raises(ai_travel.AssistantError) as error:
        ai_travel.extract_updates("Hello", {}, [])

    assert error.value.status_code == 502
    assert "invalid response" in str(error.value)


def test_requirement_updates_preserve_existing_state_and_invalidate_changed_place():
    state = _complete_state()

    merged = ai_travel.merge_updates(state, {"budget_amount": 2000, "budget_currency": "INR"})
    assert merged["origin"] == state["origin"]
    assert merged["passengers"] == 2
    assert merged["budget_amount"] == 2000

    changed = ai_travel.merge_updates(state, {"origin_query": "Central Delhi"})
    assert changed["origin_query"] == "Central Delhi"
    assert changed["origin"] is None


def test_build_estimate_asks_for_missing_route_without_using_ai_or_route():
    result = ai_travel.build_estimate({}, None, None, None)

    assert result["status"] == "needs_info"
    assert "start" in result["message"].lower()
    assert "going" in result["message"].lower()


def test_build_estimate_requires_explicit_location_confirmation():
    state = {
        "origin_query": "Delhi",
        "destination_query": "Jaipur",
        "passengers": 2,
        "trip_type": "one_way",
    }
    search_calls = []

    def locations(query):
        search_calls.append(query)
        return [_place(query=query)] if query == "delhi" else [
            _place("Jaipur, Rajasthan, India", "Jaipur", 26.9124, 75.7873)
        ]

    result = ai_travel.build_estimate(state, locations, None, None)

    assert result["status"] == "choose_location"
    assert set(result["location_choices"]) == {"origin", "destination"}
    assert search_calls == ["delhi", "jaipur"]


def test_location_confirmation_rejects_forged_coordinates():
    state = {"origin_query": "Delhi"}

    with pytest.raises(ai_travel.AssistantError) as error:
        ai_travel.confirm_location(
            state,
            "origin",
            _place("Delhi, India", "Delhi", 12.0, 80.0),
            lambda _query: [_place()],
        )

    assert error.value.status_code == 400


def test_recommendation_uses_server_route_and_calculator_estimates_only():
    state = _complete_state()
    route_calls = []
    calculator_calls = []

    def route_lookup(origin, destination):
        route_calls.append((origin, destination))
        return {"distance_km": 300.0, "duration_seconds": 12000}

    def calculator(values):
        calculator_calls.append(values)
        return {
            "M": [
                {"name": "Bus", "cost": 30, "pp": 15, "pk": 0.1, "items": [["Fare", 30]]},
                {"name": "Cab", "cost": 100, "pp": 50, "pk": 1, "items": [["Fare", 100]],
                 "vehicles": 1, "fq": None, "fu": None},
            ],
            "U": [{"name": "Metro", "reason": "Not practical"}],
        }

    result = ai_travel.build_estimate(state, lambda _query: [], route_lookup, calculator)

    assert result["status"] == "recommendations"
    assert result["cheapest_mode"] == "Bus"
    assert result["recommendations"][0]["estimated"] is True
    assert result["recommendations"][0]["total"] == 30
    assert result["route"]["duration_source"].startswith("OSRM driving-route estimate")
    assert result["unavailable"] == [{"name": "Metro", "reason": "Not practical"}]
    assert route_calls and calculator_calls[0]["dist"] == 300.0
    assert "live ticket quotes" in result["message"]


def test_non_inr_budget_is_not_compared_to_rupee_estimates():
    state = _complete_state()
    state["budget_amount"] = 50
    state["budget_currency"] = "USD"
    result = ai_travel.build_estimate(
        state,
        lambda _query: [],
        lambda *_args: {"distance_km": 5.0, "duration_seconds": 500},
        lambda _values: {
            "M": [{"name": "Bus", "cost": 30, "pp": 15, "pk": 6, "items": [["Fare", 30]]}],
            "U": [],
        },
    )

    assert result["recommendations"][0]["within_budget"] is None
    assert "non-INR currency" in result["message"]


def test_confirm_location_endpoint_runs_estimate_without_another_gemini_call(client, monkeypatch):
    monkeypatch.setattr(
        travel_app,
        "_search_photon",
        lambda _query: [_place()],
    )
    monkeypatch.setattr(
        travel_app,
        "lookup_road_route",
        lambda *_args: {"distance_km": 8.4, "duration_seconds": 1200},
    )
    monkeypatch.setattr(
        travel_app,
        "calc",
        lambda _values: {"M": [], "U": []},
    )

    response = client.post("/api/ai/confirm-location", json={
        "field": "origin",
        "state": {
            "origin_query": "Delhi",
            "destination_query": "Jaipur",
            "passengers": 2,
            "trip_type": "one_way",
        },
        "candidate": _place(),
    })

    assert response.status_code == 200
    assert response.get_json()["status"] == "choose_location"
    assert set(response.get_json()["location_choices"]) == {"destination"}


def test_both_pages_expose_assistant_entry_points(client):
    home = client.get("/")
    compare = client.get("/compare")
    assert b'mode=assistant' in home.data
    assert b'data-v="assistant"' in compare.data
    assert b"js/ai-assistant.js" in compare.data
