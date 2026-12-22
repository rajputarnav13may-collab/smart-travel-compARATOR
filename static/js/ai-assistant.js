(() => {
  const $ = selector => document.querySelector(selector);
  const form = $('#aiForm');
  if (!form) return;

  const messagesNode = $('#aiMessages');
  const input = $('#aiInput');
  const sendButton = $('#aiSend');
  const busy = $('#aiBusy');
  const replies = $('#aiQuickReplies');
  const MODES = {Bus:'🚌', Metro:'🚇', Train:'🚆', Auto:'🛺', Cab:'🚕', Bike:'🏍️', Car:'🚗'};
  let state;
  let history = [];
  let initialized = false;
  let busyNow = false;
  let localModeAnnounced = false;

  const text = value => String(value == null ? '' : value);
  const money = value => '₹' + Number(value || 0).toLocaleString('en-IN', {maximumFractionDigits:2});
  const placeFromInput = field => {
    const element = document.querySelector(`[data-k="${field}"]`);
    const query = element.value.trim();
    if (!query) return {query:null, place:null};
    const lat = Number(element.dataset.lat), lon = Number(element.dataset.lon);
    const place = Number.isFinite(lat) && Number.isFinite(lon)
      ? {query, label:query, lat, lon}
      : null;
    return {query, place};
  };
  const getFormState = () => {
    const origin = placeFromInput('from'), destination = placeFromInput('to');
    const value = key => document.querySelector(`[data-k="${key}"]`);
    const assumptions = {};
    document.querySelectorAll('[data-k]').forEach(element => {
      if (element.dataset.k === 'from' || element.dataset.k === 'to') return;
      assumptions[element.dataset.k] = element.type === 'number'
        ? Math.max(0, Number.parseFloat(element.value) || 0)
        : element.value;
    });
    return {
      origin_query: origin.query,
      origin: origin.place,
      destination_query: destination.query,
      destination: destination.place,
      passengers: Math.max(1, Math.round(Number(value('pax').value) || 2)),
      trip_type: value('trip').value === 'round' ? 'round_trip' : 'one_way',
      travel_days: Math.max(1, Math.round(Number(value('days').value) || 1)),
      fuel: value('fuel').value,
      budget_amount: null,
      budget_currency: 'INR',
      preferred_modes: null,
      priority: null,
      departure_date: null,
      return_date: null,
      departure_time: null,
      max_duration_minutes: null,
      accessibility: null,
      luggage: null,
      live_schedule_requested: false,
      assumptions,
    };
  };

  function appendMessage(role, message) {
    const bubble = document.createElement('div');
    bubble.className = `assistant-message ${role}`;
    const label = document.createElement('span');
    label.className = 'assistant-message-label';
    label.textContent = role === 'user' ? 'You' : 'Travel assistant';
    const body = document.createElement('div');
    body.textContent = text(message);
    bubble.append(label, body);
    messagesNode.appendChild(bubble);
    messagesNode.scrollTop = messagesNode.scrollHeight;
    return bubble;
  }

  function addHistory(role, content) {
    history.push({role, content});
    history = history.slice(-8);
  }

  function showReplies(choices) {
    replies.replaceChildren();
    if (!Array.isArray(choices) || !choices.length) {
      replies.hidden = true;
      return;
    }
    choices.forEach(choice => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn sm';
      button.textContent = choice;
      button.addEventListener('click', () => {
        input.value = choice;
        form.requestSubmit();
      });
      replies.appendChild(button);
    });
    replies.hidden = false;
  }

  function duration(seconds) {
    const minutes = Math.max(0, Math.round(Number(seconds || 0) / 60));
    const hours = Math.floor(minutes / 60), rest = minutes % 60;
    return hours ? `${hours} hr ${rest} min` : `${rest} min`;
  }

  function renderRecommendations(result, bubble) {
    const route = document.createElement('div');
    route.className = 'assistant-result-meta';
    route.textContent = `${result.route.distance_km} km by road · about ${duration(result.route.road_duration_seconds)} driving time (OSRM estimate; not transit duration).`;
    bubble.appendChild(route);

    const cards = document.createElement('div');
    cards.className = 'assistant-results';
    result.recommendations.forEach(option => {
      const card = document.createElement('article');
      card.className = `assistant-option${option.mode === result.cheapest_mode ? ' recommended' : ''}`;
      const heading = document.createElement('h4');
      heading.textContent = `${MODES[option.mode] || ''} ${option.mode}${option.mode === result.cheapest_mode ? ' · Lowest estimate' : ''}`;
      const price = document.createElement('div');
      price.className = 'assistant-price';
      price.textContent = money(option.total);
      const perPerson = document.createElement('small');
      perPerson.textContent = `${money(option.per_person)} per person${option.vehicle_count ? ` · ${option.vehicle_count} vehicle(s)` : ''}`;
      card.append(heading, price, perPerson);
      if (option.fuel_quantity !== null) {
        const fuel = document.createElement('small');
        fuel.textContent = `${option.fuel_quantity} ${option.fuel_unit} estimated`;
        card.appendChild(fuel);
      }
      if (option.within_budget !== null) {
        const budget = document.createElement('small');
        budget.textContent = option.within_budget ? 'Within your total trip budget' : 'Over your total trip budget';
        card.appendChild(budget);
      }
      if (option.preferred_by_user) {
        const preference = document.createElement('small');
        preference.textContent = 'Matches your selected transport preference';
        card.appendChild(preference);
      }
      const breakdown = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Fare estimate breakdown';
      const list = document.createElement('ul');
      option.breakdown.forEach(item => {
        const line = document.createElement('li');
        line.textContent = `${item.label}: ${money(item.amount)}`;
        list.appendChild(line);
      });
      breakdown.append(summary, list);
      card.appendChild(breakdown);
      cards.appendChild(card);
    });
    bubble.appendChild(cards);

    if (Array.isArray(result.unavailable) && result.unavailable.length) {
      const note = document.createElement('small');
      note.className = 'assistant-result-meta';
      note.textContent = 'Not practical on this route: ' + result.unavailable
        .map(item => `${item.name} — ${item.reason}`).join(' · ');
      bubble.appendChild(note);
    }
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = 'btn sm assistant-apply';
    apply.textContent = 'Use these trip details in the comparator';
    apply.addEventListener('click', () => applyTrip(result.apply_trip));
    bubble.appendChild(apply);

    const source = document.createElement('small');
    source.textContent = `Sources: ${result.data_source}. Retrieved ${new Date(result.retrieved_at).toLocaleString()}. Fare figures are estimates, not live ticket prices.`;
    bubble.appendChild(source);
  }

  async function post(url, body) {
    const response = await fetch(url, {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'The assistant could not complete that request.');
    return payload;
  }

  function renderChoices(result, bubble) {
    const labels = {origin:'Starting location', destination:'Destination'};
    Object.entries(result.location_choices || {}).forEach(([field, choices]) => {
      const group = document.createElement('div');
      group.className = 'assistant-location-group';
      const title = document.createElement('strong');
      title.textContent = `Choose ${labels[field] || field}:`;
      group.appendChild(title);
      choices.forEach(candidate => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn alt sm';
        button.textContent = candidate.label;
        button.addEventListener('click', async () => {
          button.disabled = true;
          const selectionText = `Selected ${labels[field] || field}: ${candidate.label}`;
          appendMessage('user', selectionText);
          addHistory('user', selectionText);
          await withBusy(async () => {
            try {
              const next = await post('/api/ai/confirm-location', {state, field, candidate});
              state = next.state;
              showResult(next);
            } catch (error) {
              appendError(error);
              button.disabled = false;
            }
          });
        });
        group.appendChild(button);
      });
      bubble.appendChild(group);
    });
  }

  function showResult(result) {
    state = result.state || state;
    if (result.assistant_mode === 'local' && !localModeAnnounced) {
      appendMessage(
        'assistant',
        'Gemini is not configured, so I’m using a basic local parser. Try “Delhi to Jaipur for 2 people, round trip”. I can extract common trip details, but I’m not a general-purpose chat assistant in this mode.',
      );
      localModeAnnounced = true;
    }
    const bubble = appendMessage('assistant', result.message || 'I’ve updated your travel details.');
    addHistory('assistant', result.message || '');
    if (result.status === 'choose_location') renderChoices(result, bubble);
    if (result.status === 'recommendations') renderRecommendations(result, bubble);
    showReplies(result.quick_replies);
  }

  function appendError(error) {
    const bubble = appendMessage('assistant', error instanceof Error ? error.message : 'The assistant is temporarily unavailable.');
    bubble.classList.add('assistant-error');
  }

  async function withBusy(callback) {
    if (busyNow) return;
    busyNow = true;
    busy.hidden = false;
    sendButton.disabled = true;
    input.disabled = true;
    try {
      await callback();
    } finally {
      busyNow = false;
      busy.hidden = true;
      sendButton.disabled = false;
      input.disabled = false;
      input.focus();
    }
  }

  function applyTrip(trip) {
    const set = (key, value) => {
      const element = document.querySelector(`[data-k="${key}"]`);
      if (element && value !== undefined && value !== null) element.value = value;
    };
    const origin = document.querySelector('[data-k="from"]');
    const destination = document.querySelector('[data-k="to"]');
    origin.value = trip.origin.label;
    origin.dataset.lat = String(trip.origin.lat);
    origin.dataset.lon = String(trip.origin.lon);
    destination.value = trip.destination.label;
    destination.dataset.lat = String(trip.destination.lat);
    destination.dataset.lon = String(trip.destination.lon);
    set('dist', trip.distance_km);
    set('pax', trip.passengers);
    set('trip', trip.trip_type === 'round_trip' ? 'round' : 'one');
    set('days', trip.travel_days);
    set('fuel', trip.fuel);
    Object.entries(trip.assumptions || {}).forEach(([key, value]) => set(key, value));
    document.querySelector('[data-k="pax"]').dispatchEvent(new Event('input', {bubbles:true}));
    document.querySelector('[data-k="trip"]').dispatchEvent(new Event('change', {bubbles:true}));
    destination.dispatchEvent(new CustomEvent('location:selected', {
      bubbles:true,
      detail:{input:destination, place:trip.destination},
    }));
    document.querySelector('[data-v="dash"]').click();
  }

  function initialize() {
    if (initialized) return;
    initialized = true;
    state = getFormState();
    const welcome = 'Hi! Tell me your start and destination, and any preferences such as traveller count, one-way/round trip, or budget. I’ll compare estimated fares and confirm your locations. With Gemini configured I can understand broader requests; otherwise I can still extract common trip details locally. I can’t check live tickets, schedules, or seat availability.';
    appendMessage('assistant', welcome);
    addHistory('assistant', welcome);
    const starters = [
      'Compare Delhi to Jaipur for 2 people, one way.',
      'Plan a budget-friendly trip for two people.',
      'Help me find the fastest option.',
      'Compare bus, train, cab, bike and car costs.',
    ];
    showReplies(starters);
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message || busyNow) return;
    input.value = '';
    showReplies([]);
    appendMessage('user', message);
    addHistory('user', message);
    await withBusy(async () => {
      try {
        const result = await post('/api/ai/chat', {message, state, history});
        showResult(result);
      } catch (error) {
        appendError(error);
      }
    });
  });

  $('#aiMode').addEventListener('click', initialize);
  document.querySelectorAll('[data-v="assistant"]').forEach(button => button.addEventListener('click', initialize));
  $('#aiClear').addEventListener('click', () => {
    messagesNode.replaceChildren();
    history = [];
    initialized = false;
    localModeAnnounced = false;
    state = null;
    showReplies([]);
    initialize();
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  if (!$('#assistant').hidden) initialize();
})();
