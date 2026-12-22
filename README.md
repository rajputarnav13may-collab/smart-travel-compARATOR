# Smart Travel Cost Comparator

Flask + SQLite backend, vanilla JS frontend, Chart.js charts, jsPDF reports.

## Run in VS Code
1. Install Python 3.9+ and open this folder in VS Code (File > Open Folder).
2. Open a terminal (Ctrl+`) and create a virtual environment:
   - Windows: `python -m venv venv` then `venv\Scripts\activate`
   - macOS/Linux: `python3 -m venv venv` then `source venv/bin/activate`
3. `pip install -r requirements.txt`
4. `python app.py`
5. Open http://127.0.0.1:5000

Chart.js and jsPDF load from cdnjs, so the first load needs internet. The Gemini AI mode is optional; the regular comparator works when no Gemini key is configured.

## AI Travel Assistant
AI Mode works without a key using a limited local parser. To enable broader Gemini-powered request understanding:
1. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey).
2. Copy `.env.example` to `.env` and put the key in `GEMINI_API_KEY`. Do not commit `.env`; it is excluded by `.gitignore`.
3. Optionally set `GEMINI_MODEL` to another model available to your Google AI Studio project. The default is `gemini-4-neon`.
4. Restart `python app.py`, then open Compare and choose **AI Mode**.

Without a Gemini key, AI Mode uses a limited local parser for common English trip details (for example, `Delhi to Jaipur for 2 people, round trip`) and still works with the normal location-confirmation and fare-estimate flow. It is not a general-purpose chatbot. When Gemini is configured, the current message and short, temporary conversation context are sent to Gemini to extract trip requirements. Conversations are not stored permanently. Place results must be confirmed before route lookup. Fare totals come from the existing `travel_calculator.py` formulas; Gemini does not generate prices. Photon supplies location matches, and OSRM supplies a driving-route distance and estimated driving duration. The app does not have live public-transport ticket prices, timetables, seat availability, or per-mode durations, so it cannot verify those details or rank modes by speed/comfort. Do not use the estimates as live quotes.

For Render, configure `GEMINI_API_KEY` and optionally `GEMINI_MODEL` in the web service's Environment settings. Never place the real key in frontend files or a public repository.

## Structure
- `app.py` – Flask server and history API (SQLite file `travel.db` is created automatically)
- `templates/index.html` – page
- `static/css/style.css` – the existing light/dark theme and responsive layout
- `static/js/location-autocomplete.js` – shared location suggestions for both route forms
- `static/js/app.js` – calculations, charts, PDF, history
- `static/js/ai-assistant.js` – temporary AI conversation, location confirmation and estimate cards
- `ai_travel.py` – Gemini requirement extraction, request validation and route-based estimates

## Calculation rules
- Total route KM = one-way road distance × one-way/round-trip legs × travel days.
- Bus uses configurable fare slabs (default: ₹5 up to 4 km, ₹10 up to 12 km, then ₹15 Non-AC / ₹25 AC per passenger and journey). Local train uses ₹10 up to 25 km and ₹20 beyond, per passenger and journey.
- Metro uses ₹10/₹20/₹30/₹40/₹50/₹60 distance slabs and is excluded above 60 km. Auto uses ₹30 for the first 1.5 km plus ₹11/km afterward and is excluded above 50 km. Both capacities and practical limits are configurable.
- Cab uses ₹60 for the first 2 km plus ₹16/km afterward. An auto carries up to 3 passengers and a cab up to 4; additional passengers add vehicles.
- Bike and car costs are fuel-only: (total distance ÷ configured mileage) × configured fuel/energy price. Electric vehicles use kWh per km-based mileage and a price per kWh. Fuel quantity is shown in the breakdown; no maintenance, parking, toll, or other charges are silently added.
- Rate assumptions can be changed in Advanced cost assumptions; values are estimates, not live fares. Public-transport fares are per passenger, vehicle-mode fares are per vehicle, and per-person totals are shown separately.
- Savings, charts, comparison tables, history, and PDF reports use only modes practical for the selected route. All amounts are in Indian rupees (₹).
- AI mode uses these same fare formulas for its estimates and clearly separates those estimates from the OSRM road-driving duration.

## Map and distance
Location suggestions and manually entered stops use Photon through the Flask `/api/locations` endpoint. The app uses the public OSRM router for road distance, estimated duration, and turn-by-turn directions. These services need an internet connection and are subject to their public-use limits. No API key is required. Stops are used for distance only; they are not saved in history.
