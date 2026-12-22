"""Estimated India-only travel costs and route-based mode availability."""

import math


# Planning estimates, not live tariff quotes. Rates are defaults and may be
# overridden by values passed to calc().
RATES = {
    "bus_max_city_4_km": 4,
    "bus_max_city_12_km": 12,
    "bus_fare_4_km": 5,
    "bus_fare_12_km": 10,
    "bus_fare_intercity_non_ac": 15,
    "bus_fare_intercity_ac": 25,
    "local_train_slab_km": 25,
    "local_train_short_fare": 10,
    "local_train_long_fare": 20,
    "metro_max_km": 60,
    "metro_slabs": [(2, 10), (5, 20), (12, 30), (21, 40), (32, 50), (math.inf, 60)],
    "auto_base": 30,
    "auto_base_km": 1.5,
    "auto_per_km": 11,
    "auto_max_km": 50,
    "cab_base": 60,
    "cab_base_km": 2,
    "cab_per_km": 16,
    "default_fuel": "Petrol",
    "fuel_prices": {"Petrol": 105, "Diesel": 92, "CNG": 76},
    "bike_fuel_price": 105,
    "bike_mileage": 45,
    "car_mileage": 15,
    "bike_electric_mileage": 40,
    "bike_electric_price": 12,
    "car_electric_mileage": 5,
    "car_electric_price": 7.5,
}

# Approximate circular metro service areas; edit these centres and radii as needed.
METRO_NETWORKS = [
    {"name": "Delhi NCR", "lat": 28.6139, "lon": 77.2090, "radius_km": 45},
    {"name": "Mumbai", "lat": 19.0760, "lon": 72.8777, "radius_km": 45},
    {"name": "Kolkata", "lat": 22.5726, "lon": 88.3639, "radius_km": 30},
    {"name": "Chennai", "lat": 13.0827, "lon": 80.2707, "radius_km": 35},
    {"name": "Bengaluru", "lat": 12.9716, "lon": 77.5946, "radius_km": 32},
    {"name": "Hyderabad", "lat": 17.3850, "lon": 78.4867, "radius_km": 35},
    {"name": "Kochi", "lat": 9.9312, "lon": 76.2673, "radius_km": 30},
    {"name": "Jaipur", "lat": 26.9124, "lon": 75.7873, "radius_km": 22},
    {"name": "Lucknow", "lat": 26.8467, "lon": 80.9462, "radius_km": 22},
    {"name": "Pune", "lat": 18.5204, "lon": 73.8567, "radius_km": 25},
    {"name": "Ahmedabad", "lat": 23.0225, "lon": 72.5714, "radius_km": 25},
    {"name": "Nagpur", "lat": 21.1458, "lon": 79.0882, "radius_km": 20},
    {"name": "Kanpur", "lat": 26.4499, "lon": 80.3319, "radius_km": 20},
    {"name": "Bhopal", "lat": 23.2599, "lon": 77.4126, "radius_km": 18},
    {"name": "Indore", "lat": 22.7196, "lon": 75.8577, "radius_km": 18},
]

AVAILABILITY = {"metro_max_km": 60, "auto_max_km": 50}


def _haversine_km(a, b):
    lat1, lon1 = math.radians(a["lat"]), math.radians(a["lon"])
    lat2, lon2 = math.radians(b["lat"]), math.radians(b["lon"])
    dlat, dlon = lat2 - lat1, lon2 - lon1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def metro_network(start, end):
    if not start or not end:
        return None
    for network in METRO_NETWORKS:
        center = {"lat": network["lat"], "lon": network["lon"]}
        if (_haversine_km(center, start) <= network["radius_km"]
                and _haversine_km(center, end) <= network["radius_km"]):
            return network["name"]
    return None


def availability_reason(mode, distance_km, start=None, end=None, metro_max_km=None, auto_max_km=None):
    if mode == "Metro":
        limit = AVAILABILITY["metro_max_km"] if metro_max_km is None else metro_max_km
        if distance_km > limit:
            return f"Not practical beyond {limit:g} km"
    if mode == "Auto":
        limit = AVAILABILITY["auto_max_km"] if auto_max_km is None else auto_max_km
        if distance_km > limit:
            return f"Not practical beyond {limit:g} km"
    return None


def _number(values, key, default, minimum=0):
    value = values.get(key)
    if value is None or value == "":
        value = default
    return max(minimum, float(value))


def _metro_fare(distance_km, values):
    defaults = RATES["metro_slabs"]
    slabs = [
        (_number(values, "metroSlab2Km", defaults[0][0]), _number(values, "metroFare2", defaults[0][1])),
        (_number(values, "metroSlab5Km", defaults[1][0]), _number(values, "metroFare5", defaults[1][1])),
        (_number(values, "metroSlab12Km", defaults[2][0]), _number(values, "metroFare12", defaults[2][1])),
        (_number(values, "metroSlab21Km", defaults[3][0]), _number(values, "metroFare21", defaults[3][1])),
        (_number(values, "metroSlab32Km", defaults[4][0]), _number(values, "metroFare32", defaults[4][1])),
        (math.inf, _number(values, "metroFare60", defaults[5][1])),
    ]
    for max_km, fare in slabs:
        if distance_km <= max_km:
            return fare
    return slabs[-1][1]


def calc(values):
    distance = _number(values, "dist", 0)
    passengers = max(1, int(round(_number(values, "pax", 1, 1))))
    days = max(1, int(round(_number(values, "days", 1, 1))))
    legs = (2 if values.get("trip") == "round" else 1) * days
    total_km = distance * legs
    start, end = values.get("startCoords"), values.get("endCoords")
    fuel = values.get("fuel") or RATES["default_fuel"]
    if fuel not in RATES["fuel_prices"] and fuel != "Electric":
        fuel = RATES["default_fuel"]

    extra = _number(values, "extra", 0) * days
    fuel_price = _number(values, "carFuel", RATES["fuel_prices"].get(fuel, 0))

    vehicle_counts = {
        "auto": math.ceil(passengers / 3),
        "cab": math.ceil(passengers / 4),
        "bike": math.ceil(passengers / 2),
        "car": math.ceil(passengers / 4),
    }
    available, unavailable = [], []

    def add(mode, items, fuel_quantity=None, fuel_unit=None, vehicles=None):
        cost = sum(item[1] for item in items)
        available.append({
            "name": mode, "cost": cost, "items": items,
            "fq": fuel_quantity, "fu": fuel_unit, "vehicles": vehicles,
            "pp": cost / passengers,
            "pk": cost / total_km if total_km else 0,
        })

    bus_class = values.get("busType", "Non-AC")
    if distance <= _number(values, "busSlab4Km", RATES["bus_max_city_4_km"]):
        bus_fare = _number(values, "busFare4", RATES["bus_fare_4_km"])
    elif distance <= _number(values, "busSlab12Km", RATES["bus_max_city_12_km"]):
        bus_fare = _number(values, "busFare12", RATES["bus_fare_12_km"])
    else:
        key = "busFareAC" if bus_class == "AC" else "busFareNonAC"
        default = RATES["bus_fare_intercity_ac" if bus_class == "AC" else "bus_fare_intercity_non_ac"]
        bus_fare = _number(values, key, default)
    add("Bus", [
        [f"{bus_class} slab fare: ₹{bus_fare} × {passengers} passengers × {legs} journeys",
         bus_fare * passengers * legs],
        ["Other transport charges", extra],
    ])

    metro_max_km = _number(values, "metroMaxKm", RATES["metro_max_km"])
    metro_reason = availability_reason("Metro", distance, start, end, metro_max_km=metro_max_km)
    if metro_reason:
        unavailable.append({"name": "Metro", "reason": metro_reason})
    else:
        fare = _metro_fare(distance, values)
        add("Metro", [
            [f"Distance-slab fare: ₹{fare} × {passengers} passengers × {legs} journeys",
             fare * passengers * legs],
            ["Other transport charges", extra],
        ])

    local_train_slab = _number(values, "localTrainSlabKm", RATES["local_train_slab_km"])
    train_fare = _number(
        values,
        "localTrainShortFare" if distance <= local_train_slab else "localTrainLongFare",
        RATES["local_train_short_fare"] if distance <= local_train_slab else RATES["local_train_long_fare"],
    )
    add("Train", [
        [f"Local train slab fare: ₹{train_fare} × {passengers} passengers × {legs} journeys",
         train_fare * passengers * legs],
        ["Other transport charges", extra],
    ])

    auto_max_km = _number(values, "autoMaxKm", RATES["auto_max_km"])
    auto_reason = availability_reason("Auto", distance, auto_max_km=auto_max_km)
    if auto_reason:
        unavailable.append({"name": "Auto", "reason": auto_reason})
    else:
        auto_fare = _number(values, "autoBase", RATES["auto_base"]) + _number(
            values, "autoRate", RATES["auto_per_km"]
        ) * max(0, distance - _number(values, "autoBaseKm", RATES["auto_base_km"]))
        auto_count = vehicle_counts["auto"]
        add("Auto", [
            [f"Fare: ₹{auto_fare} × {auto_count} auto(s) × {legs} journeys",
             auto_fare * auto_count * legs],
            ["Other transport charges", extra],
        ], vehicles=auto_count)

    cab_count = vehicle_counts["cab"]
    cab_fare = _number(values, "cabBase", RATES["cab_base"]) + _number(
        values, "cabRate", RATES["cab_per_km"]
    ) * max(0, distance - _number(values, "cabBaseKm", RATES["cab_base_km"]))
    add("Cab", [
        [f"Fare: ₹{cab_fare} × {cab_count} cab(s) × {legs} journeys", cab_fare * cab_count * legs],
        ["Other transport charges", extra],
    ], vehicles=cab_count)

    bike_count = vehicle_counts["bike"]
    if fuel == "Electric":
        bike_mileage = _number(values, "bikeElectricMil", RATES["bike_electric_mileage"])
        bike_price = _number(values, "bikeElectricPrice", RATES["bike_electric_price"])
        bike_unit = "kWh"
    else:
        bike_mileage = _number(values, "bikeMil", RATES["bike_mileage"])
        bike_price = _number(values, "bikeFuel", RATES["bike_fuel_price"])
        bike_unit = "L"
    if bike_mileage > 0:
        bike_fuel = total_km / bike_mileage * bike_count
        add("Bike", [[f"Fuel used ({bike_fuel:.2f} {bike_unit})", bike_fuel * bike_price]],
            fuel_quantity=bike_fuel, fuel_unit=bike_unit, vehicles=bike_count)

    car_count = vehicle_counts["car"]
    if fuel == "Electric":
        car_mileage = _number(values, "carElectricMil", RATES["car_electric_mileage"])
        car_price = _number(values, "carElectricPrice", RATES["car_electric_price"])
        fuel_unit = "kWh"
    else:
        car_mileage = _number(values, "carMil", RATES["car_mileage"])
        car_price = fuel_price
        fuel_unit = "kg" if fuel == "CNG" else "L"
    if car_mileage > 0:
        car_fuel = total_km / car_mileage * car_count
        add("Car", [[f"Fuel used ({car_fuel:.2f} {fuel_unit})", car_fuel * car_price]],
            fuel_quantity=car_fuel, fuel_unit=fuel_unit, vehicles=car_count)

    available.sort(key=lambda mode: mode["cost"])
    savings = available[-1]["cost"] - available[0]["cost"] if available else 0
    return {
        "M": available,
        "U": unavailable,
        "km": total_km,
        "legs": legs,
        "savings": savings,
        "vehicle_counts": vehicle_counts,
        "metro_network": metro_network(start, end),
    }
