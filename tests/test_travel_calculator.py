import pytest

from travel_calculator import availability_reason, calc


@pytest.mark.parametrize(
    ("distance", "available"),
    [(0, True), (60, True), (60.1, False), (675.3, False)],
)
def test_metro_availability_uses_practical_distance_limit(distance, available):
    reason = availability_reason("Metro", distance)
    assert (reason is None) is available


@pytest.mark.parametrize(
    ("distance", "available"),
    [(0, True), (50, True), (50.1, False), (675.3, False)],
)
def test_auto_availability_uses_practical_distance_limit(distance, available):
    reason = availability_reason("Auto", distance)
    assert (reason is None) is available


def test_675_point_3_km_fares_match_the_new_indian_rate_defaults():
    result = calc({"dist": 675.3, "pax": 2, "trip": "one", "days": 1, "fuel": "Petrol"})
    modes = {mode["name"]: mode for mode in result["M"]}
    unavailable = {mode["name"]: mode["reason"] for mode in result["U"]}

    assert modes["Bus"]["cost"] == 30
    assert modes["Train"]["cost"] == 40
    assert modes["Cab"]["cost"] == pytest.approx(10832.8)
    assert modes["Bike"]["cost"] == pytest.approx(1575.7)
    assert modes["Bike"]["fq"] == pytest.approx(15.0066666667)
    assert modes["Car"]["cost"] == pytest.approx(4727.1)
    assert modes["Car"]["fq"] == pytest.approx(45.02)
    assert unavailable == {
        "Metro": "Not practical beyond 60 km",
        "Auto": "Not practical beyond 50 km",
    }


@pytest.mark.parametrize(
    ("distance", "fare"),
    [(4, 5), (4.01, 10), (12, 10), (12.01, 15)],
)
def test_bus_fare_slabs(distance, fare):
    result = calc({"dist": distance, "pax": 1, "trip": "one"})
    modes = {mode["name"]: mode for mode in result["M"]}
    assert modes["Bus"]["cost"] == fare


def test_ac_bus_and_custom_assumptions_take_precedence():
    result = calc({
        "dist": 20,
        "pax": 2,
        "busType": "AC",
        "busFareAC": 13,
        "localTrainLongFare": 27,
        "localTrainSlabKm": 15,
    })
    modes = {mode["name"]: mode for mode in result["M"]}
    assert modes["Bus"]["cost"] == 26
    assert modes["Train"]["cost"] == 54


@pytest.mark.parametrize(
    ("distance", "fare"),
    [(2, 10), (2.01, 20), (5, 20), (5.01, 30), (12, 30),
     (12.01, 40), (21, 40), (21.01, 50), (32, 50), (32.01, 60), (60, 60)],
)
def test_metro_distance_slabs(distance, fare):
    result = calc({"dist": distance, "pax": 1, "trip": "one"})
    modes = {mode["name"]: mode for mode in result["M"]}
    assert modes["Metro"]["cost"] == fare


def test_local_train_uses_flat_suburban_slabs_per_person():
    short = calc({"dist": 25, "pax": 3})
    long = calc({"dist": 25.01, "pax": 3})
    assert next(m["cost"] for m in short["M"] if m["name"] == "Train") == 30
    assert next(m["cost"] for m in long["M"] if m["name"] == "Train") == 60


def test_auto_and_cab_vehicle_counts_and_per_person_display():
    result = calc({"dist": 10, "pax": 5, "trip": "one"})
    modes = {mode["name"]: mode for mode in result["M"]}
    assert modes["Auto"]["vehicles"] == 2
    assert modes["Auto"]["cost"] == pytest.approx(247)
    assert modes["Auto"]["pp"] == pytest.approx(49.4)
    assert modes["Cab"]["vehicles"] == 2
    assert modes["Cab"]["cost"] == pytest.approx(376)
    assert modes["Cab"]["pp"] == pytest.approx(75.2)


def test_unavailable_modes_are_excluded_from_comparison_and_savings():
    result = calc({"dist": 260, "pax": 2, "trip": "one"})
    unavailable = {mode["name"]: mode["reason"] for mode in result["U"]}
    available = {mode["name"] for mode in result["M"]}
    assert unavailable == {
        "Metro": "Not practical beyond 60 km",
        "Auto": "Not practical beyond 50 km",
    }
    assert "Metro" not in available
    assert "Auto" not in available
    assert result["savings"] == result["M"][-1]["cost"] - result["M"][0]["cost"]


def test_round_trip_scales_fares_and_fuel_once_per_leg():
    result = calc({"dist": 675.3, "pax": 2, "trip": "round", "days": 1, "fuel": "Petrol"})
    modes = {mode["name"]: mode for mode in result["M"]}
    assert result["km"] == pytest.approx(1350.6)
    assert modes["Bus"]["cost"] == 60
    assert modes["Train"]["cost"] == 80
    assert modes["Cab"]["cost"] == pytest.approx(21665.6)
    assert modes["Bike"]["cost"] == pytest.approx(3151.4)
    assert modes["Car"]["cost"] == pytest.approx(9454.2)


def test_custom_mileage_and_fuel_prices_change_only_self_drive_fuel_cost():
    result = calc({
        "dist": 100,
        "pax": 1,
        "fuel": "Diesel",
        "carFuel": 100,
        "carMil": 20,
        "bikeFuel": 90,
        "bikeMil": 30,
    })
    modes = {mode["name"]: mode for mode in result["M"]}
    assert modes["Car"]["cost"] == 500
    assert modes["Bike"]["cost"] == 300
    assert modes["Car"]["items"] == [["Fuel used (5.00 L)", 500]]
    assert modes["Bike"]["items"] == [["Fuel used (3.33 L)", pytest.approx(300)]]


def test_zero_distance_is_finite_and_per_kilometer_cost_is_zero():
    result = calc({"dist": 0, "pax": 2, "trip": "one", "days": 1})
    assert result["M"]
    assert result["U"] == []
    assert all(mode["pk"] == 0 for mode in result["M"])
    assert all(mode["cost"] >= 0 for mode in result["M"])


def test_zero_mileage_excludes_invalid_self_drive_mode_instead_of_making_it_free():
    result = calc({"dist": 100, "pax": 1, "bikeMil": 0, "carMil": 0})
    modes = {mode["name"] for mode in result["M"]}
    assert "Bike" not in modes
    assert "Car" not in modes


def test_electric_vehicle_costs_use_configured_energy_mileage_and_price():
    result = calc({"dist": 100, "pax": 2, "fuel": "Electric"})
    modes = {mode["name"]: mode for mode in result["M"]}
    assert modes["Bike"]["cost"] == pytest.approx(30)
    assert modes["Car"]["cost"] == pytest.approx(150)
    assert modes["Bike"]["fq"] == pytest.approx(2.5)
    assert modes["Bike"]["fu"] == "kWh"


def test_custom_fares_and_vehicle_capacity_are_reflected_in_breakdowns():
    result = calc({
        "dist": 675.3,
        "pax": 5,
        "trip": "one",
        "busFareNonAC": 19,
        "cabBase": 70,
        "cabRate": 17,
    })
    modes = {mode["name"]: mode for mode in result["M"]}
    assert modes["Bus"]["cost"] == 95
    assert modes["Cab"]["vehicles"] == 2
    assert modes["Cab"]["cost"] == pytest.approx(2 * (70 + 17 * (675.3 - 2)))
