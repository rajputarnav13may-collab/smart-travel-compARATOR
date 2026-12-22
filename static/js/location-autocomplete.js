(() => {
  const cache = new Map();
  let nextId = 0;

  document.querySelectorAll('[data-autocomplete]').forEach(input => {
    const key = input.dataset.autocomplete;
    const form = input.closest('form');
    const wrapper = document.createElement('span');
    wrapper.className = 'location-control';
    input.parentNode.insertBefore(wrapper, input);
    wrapper.appendChild(input);

    const list = document.createElement('ul');
    list.className = 'location-suggestions';
    list.id = `location-suggestions-${nextId++}`;
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    wrapper.appendChild(list);

    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', list.id);

    let timer;
    let controller;
    let requestId = 0;
    let activeIndex = -1;
    let places = [];

    const close = () => {
      window.clearTimeout(timer);
      if (controller) controller.abort();
      requestId++;
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      activeIndex = -1;
    };

    const showMessage = message => {
      list.replaceChildren();
      places = [];
      activeIndex = -1;
      input.removeAttribute('aria-activedescendant');
      const item = document.createElement('li');
      item.className = 'location-status';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-disabled', 'true');
      item.textContent = message;
      list.appendChild(item);
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    };

    const setActive = index => {
      const options = [...list.querySelectorAll('[role="option"]:not([aria-disabled="true"])')];
      if (!options.length) return;
      activeIndex = (index + options.length) % options.length;
      options.forEach((option, i) => option.setAttribute('aria-selected', String(i === activeIndex)));
      input.setAttribute('aria-activedescendant', options[activeIndex].id);
    };

    const selectPlace = place => {
      input.value = place.label;
      input.dataset.lat = String(place.lat);
      input.dataset.lon = String(place.lon);
      if (form) {
        const lat = form.elements.namedItem(`${key}Lat`);
        const lon = form.elements.namedItem(`${key}Lon`);
        if (lat) lat.value = String(place.lat);
        if (lon) lon.value = String(place.lon);
      }
      close();
      input.dispatchEvent(new CustomEvent('location:selected', {
        bubbles: true,
        detail: {input, place},
      }));
    };

    const showPlaces = results => {
      places = results;
      list.replaceChildren();
      if (!results.length) {
        showMessage('No matching locations found. Try a nearby area or a fuller name.');
        return;
      }
      results.forEach((place, index) => {
        const option = document.createElement('li');
        option.id = `${list.id}-option-${index}`;
        option.className = 'location-option';
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.textContent = place.label;
        option.addEventListener('pointerdown', event => event.preventDefault());
        option.addEventListener('click', () => selectPlace(place));
        list.appendChild(option);
      });
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      activeIndex = -1;
    };

    const search = async query => {
      const id = ++requestId;
      if (controller) controller.abort();
      const cached = cache.get(query.toLocaleLowerCase());
      if (cached) {
        showPlaces(cached);
        return;
      }

      controller = new AbortController();
      showMessage('Searching locations…');
      try {
        const response = await fetch(`/api/locations?q=${encodeURIComponent(query)}`, {signal: controller.signal});
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Location search is temporarily unavailable.');
        if (id !== requestId) return;
        const results = Array.isArray(payload.results) ? payload.results : [];
        cache.set(query.toLocaleLowerCase(), results);
        showPlaces(results);
      } catch (error) {
        if ((error && error.name === 'AbortError') || id !== requestId) return;
        showMessage(error instanceof Error ? error.message : 'Location search is unavailable. Please try again.');
      }
    };

    const scheduleSearch = value => {
      window.clearTimeout(timer);
      if (controller) controller.abort();
      requestId++;
      const query = value.trim();
      if (query.length < 2) {
        close();
        return;
      }
      const cached = cache.get(query.toLocaleLowerCase());
      if (cached) {
        showPlaces(cached);
        return;
      }
      showMessage('Searching locations…');
      timer = window.setTimeout(() => search(query), 350);
    };

    input.addEventListener('input', () => {
      delete input.dataset.lat;
      delete input.dataset.lon;
      if (form) {
        const lat = form.elements.namedItem(`${key}Lat`);
        const lon = form.elements.namedItem(`${key}Lon`);
        if (lat) lat.value = '';
        if (lon) lon.value = '';
      }
      input.dispatchEvent(new CustomEvent('location:changed', {bubbles: true, detail: {input}}));
      scheduleSearch(input.value);
    });

    input.addEventListener('focus', () => {
      if (!input.dataset.lat && input.value.trim().length >= 2) scheduleSearch(input.value);
    });

    input.addEventListener('keydown', event => {
      if (list.hidden) return;
      const options = list.querySelectorAll('[role="option"]:not([aria-disabled="true"])');
      if (event.key === 'ArrowDown' && options.length) {
        event.preventDefault();
        setActive(activeIndex + 1);
      } else if (event.key === 'ArrowUp' && options.length) {
        event.preventDefault();
        setActive(activeIndex < 0 ? options.length - 1 : activeIndex - 1);
      } else if (event.key === 'Enter' && activeIndex >= 0 && places[activeIndex]) {
        event.preventDefault();
        selectPlace(places[activeIndex]);
      } else if (event.key === 'Escape') {
        close();
      }
    });

    input.addEventListener('blur', () => window.setTimeout(close, 120));
    document.addEventListener('pointerdown', event => {
      if (!wrapper.contains(event.target)) close();
    });
  });
})();
