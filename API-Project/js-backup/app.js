/**
 * ============================================================================
 * ROAST & AURA — Section Coordinator, Cache Flow & Filters (js/app.js)
 * ============================================================================
 * Connects index.html & cafe.html to:
 *   - js/storage.js : localStorage cache ("ra_cafes_*", "ra_index"), 6h TTL, snapshot
 *   - js/api.js     : Nominatim (1 req/s), Overpass POST (12s primary -> 12s backup), Datamuse (3s)
 *   - js/scoring.js : Mood/keyword scoring & single applyFilters() pipeline
 *   - js/ui.js      : Skeletons, cards, badges & details hydration
 * ============================================================================
 */

(function (global) {
  'use strict';

  const RoastAura = (global.RoastAura = global.RoastAura || {});

  const SEARCH_RADIUS_M = 5000;
  const DEFAULT_LOCATION = {
    label: 'Surat, Gujarat',
    areaKey: 'Surat',
    lat: 21.1702,
    lng: 72.8311
  };

  // Single unified filter state (never reset when changing another filter or mood)
  const filterState = {
    budget: 'all',
    minRating: 0,
    maxDistance: 999,
    food: 'all',
    seating: 'all',
    wifiOnly: false,
    petsOnly: false,
    sortBy: 'score'
  };

  const state = {
    locationLabel: DEFAULT_LOCATION.label,
    areaKey: DEFAULT_LOCATION.areaKey,
    lat: DEFAULT_LOCATION.lat,
    lng: DEFAULT_LOCATION.lng,
    selectedVibes: new Set(),
    lastKeyword: '',
    rawCafes: [],
    scoredCafes: [],
    sourceMode: 'live', // 'live' | 'saved' | 'sample'
    savedDateText: '',
    searchGenerationId: 0,
    activeSearchKey: null,
    activeSearchPromise: null,
    activeAbortController: null
  };

  function readFiltersFromDom() {
    filterState.budget = document.getElementById('filterBudget')?.value || 'all';
    filterState.minRating = parseFloat(document.getElementById('filterRating')?.value || '0') || 0;
    filterState.maxDistance = parseFloat(document.getElementById('filterDistance')?.value || '999') || 999;
    filterState.food = document.getElementById('filterFood')?.value || 'all';
    filterState.seating = document.getElementById('filterSeating')?.value || 'all';
    filterState.wifiOnly = Boolean(document.getElementById('filterWifi')?.checked);
    filterState.petsOnly = Boolean(document.getElementById('filterPets')?.checked);
    filterState.sortBy = document.getElementById('sortSelect')?.value || 'score';
  }

  function renderCurrentList() {
    readFiltersFromDom();
    const filtered = RoastAura.scoring.applyFilters(state.scoredCafes, filterState);

    RoastAura.ui.renderCafeCards(filtered, {
      totalFetched: state.scoredCafes.length,
      locationLabel: state.locationLabel,
      sourceMode: state.sourceMode,
      savedDateText: state.savedDateText,
      onSelectCafe: saveSelectedCafe,
      onResetFilters: resetAllFilters
    });
  }

  /**
   * Re-score already-loaded rawCafes whenever moods change without re-calling Overpass.
   */
  async function rescoreLoadedCafes() {
    if (!state.rawCafes.length) return;
    const selectedVibes = Array.from(state.selectedVibes);
    const expansions = await RoastAura.scoring.buildSearchExpansions(
      state.lastKeyword,
      selectedVibes
    );
    state.scoredCafes = state.rawCafes.map((cafe) =>
      RoastAura.scoring.scoreCafe(cafe, expansions)
    );
    renderCurrentList();
  }

  function saveSelectedCafe(cafeId) {
    const selected = state.scoredCafes.find((c) => c.id === cafeId);
    if (!selected) return;
    try {
      sessionStorage.setItem(
        'roastAuraSelectedCafe',
        JSON.stringify({
          cafe: selected,
          locationLabel: state.locationLabel,
          savedAt: state.sourceMode === 'saved' ? Date.now() : null
        })
      );
    } catch (err) {
      // Ignore storage errors; cafe.html checks localStorage and Overpass next
    }
  }

  /**
   * Resets ONLY filter controls and sort to defaults (keeps location & selected moods).
   */
  function resetAllFilters() {
    const defaults = {
      filterBudget: 'all',
      filterRating: '0',
      filterDistance: '999',
      filterFood: 'all',
      filterSeating: 'all',
      sortSelect: 'score'
    };

    Object.entries(defaults).forEach(([id, value]) => {
      const el = document.getElementById(id);
      if (el) el.value = value;
    });

    ['filterWifi', 'filterPets'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    });

    renderCurrentList();
  }

  /**
   * Background refresh for stale (>6h) saved localStorage entries.
   * Replaces saved data ONLY when fresh live cafés arrive cleanly.
   */
  async function refreshAreaInBackground(areaText, lat, lng, generationId) {
    try {
      const freshCafes = await RoastAura.api.fetchOverpassCafes(lat, lng, SEARCH_RADIUS_M);
      if (!freshCafes || freshCafes.length === 0) return;

      RoastAura.storage.saveAreaCafes({
        area: areaText,
        lat,
        lon: lng,
        radius: SEARCH_RADIUS_M,
        cafes: freshCafes
      });

      // Only update UI if the user is still viewing the same search generation
      if (state.searchGenerationId !== generationId) return;

      state.rawCafes = freshCafes;
      state.sourceMode = 'live';
      state.savedDateText = '';
      const expansions = await RoastAura.scoring.buildSearchExpansions(
        state.lastKeyword,
        Array.from(state.selectedVibes)
      );
      state.scoredCafes = freshCafes.map((cafe) =>
        RoastAura.scoring.scoreCafe(cafe, expansions)
      );
      renderCurrentList();
      RoastAura.ui.setLocationStatus(
        `Refreshed ${freshCafes.length} live cafés near ${state.locationLabel}`
      );
    } catch (err) {
      // Failed background refresh NEVER deletes or overwrites good saved data
      console.log('[RoastAura Background Refresh] Kept saved data:', err && err.message);
    }
  }

  /**
   * Apply fallback chain when live Overpass/Nominatim cannot return cafés:
   *   1. localStorage saved data for this area (or Surat)
   *   2. Optional bundled js/saved-cafes.json snapshot
   *   3. Built-in Sample data (only when nothing is saved)
   */
  async function applyOfflineOrBusyFallback(areaText, keyword, friendlyMsg) {
    const expansions = await RoastAura.scoring.buildSearchExpansions(
      keyword,
      Array.from(state.selectedVibes)
    );

    // 1. Check localStorage saved data first
    const saved =
      RoastAura.storage.getSavedArea(areaText, SEARCH_RADIUS_M) ||
      RoastAura.storage.getSavedArea('Surat', SEARCH_RADIUS_M);

    if (saved && Array.isArray(saved.cafes) && saved.cafes.length > 0) {
      const dateText = RoastAura.storage.formatSavedDate(saved.savedAt);
      const cafesWithDist = RoastAura.api.refreshDistances(saved.cafes, saved.lat, saved.lon);
      state.rawCafes = cafesWithDist;
      state.locationLabel = saved.area || areaText;
      state.sourceMode = 'saved';
      state.savedDateText = dateText;
      state.scoredCafes = cafesWithDist.map((c) => RoastAura.scoring.scoreCafe(c, expansions));

      RoastAura.ui.setLocationStatus(`Showing Saved data (from ${dateText})`, true);
      RoastAura.ui.showFeedbackAlert(
        `${friendlyMsg} Showing Saved data (from ${dateText}).`,
        'warning'
      );
      renderCurrentList();
      return;
    }

    // 2. Check optional bundled snapshot js/saved-cafes.json
    const snapshot = await RoastAura.storage.loadBundledSnapshotForArea(areaText);
    if (snapshot && Array.isArray(snapshot.cafes) && snapshot.cafes.length > 0) {
      const dateText = RoastAura.storage.formatSavedDate(snapshot.savedAt);
      const cafesWithDist = RoastAura.api.refreshDistances(
        snapshot.cafes,
        snapshot.lat,
        snapshot.lon
      );
      state.rawCafes = cafesWithDist;
      state.locationLabel = snapshot.area || areaText;
      state.sourceMode = 'saved';
      state.savedDateText = dateText;
      state.scoredCafes = cafesWithDist.map((c) => RoastAura.scoring.scoreCafe(c, expansions));

      RoastAura.ui.setLocationStatus(`Showing Saved data (from ${dateText})`, true);
      RoastAura.ui.showFeedbackAlert(
        `${friendlyMsg} Showing Saved data (from ${dateText}).`,
        'warning'
      );
      renderCurrentList();
      return;
    }

    // 3. Last resort: built-in Sample cafés
    const sampleCafes = RoastAura.api.getSampleFallbackCafes(state.lat, state.lng);
    state.rawCafes = sampleCafes;
    state.sourceMode = 'sample';
    state.savedDateText = '';
    state.scoredCafes = sampleCafes.map((c) => RoastAura.scoring.scoreCafe(c, expansions));

    RoastAura.ui.setLocationStatus(friendlyMsg, true);
    RoastAura.ui.showFeedbackAlert(
      `${friendlyMsg} Showing Sample data below.`,
      'warning'
    );
    renderCurrentList();
  }

  /**
   * Main search pipeline:
   *   - Deduplicates identical in-flight requests
   *   - Cancels older in-flight search if a new search starts
   *   - Instant localStorage hit if saved (<6h fresh, or >6h background refresh)
   *   - Otherwise: Nominatim -> Datamuse -> Overpass primary (12s) -> backup (12s) -> saved/snapshot/sample
   */
  async function runCafeSearch({ skipGeocode = false, areaText = null } = {}) {
    const locationInput = document.getElementById('locationInput');
    const keywordInput = document.getElementById('keywordInput');

    const rawArea = areaText !== null ? areaText : locationInput?.value || 'Surat';
    const cleanArea = rawArea.trim() || 'Surat';
    const keyword = (keywordInput?.value || '').trim();
    const requestKey = `${skipGeocode ? `gps:${state.lat.toFixed(3)},${state.lng.toFixed(3)}` : cleanArea.toLowerCase()}|${SEARCH_RADIUS_M}|${keyword.toLowerCase()}`;

    // Reuse identical in-flight search instead of sending duplicate requests
    if (state.activeSearchPromise && state.activeSearchKey === requestKey) {
      return state.activeSearchPromise;
    }

    // Cancel any older in-flight search so late results are ignored
    if (state.activeAbortController) {
      state.activeAbortController.abort(new Error('Superseded by newer search'));
    }

    const generationId = (state.searchGenerationId += 1);
    const controller = new AbortController();
    state.activeAbortController = controller;
    state.activeSearchKey = requestKey;
    state.lastKeyword = keyword;
    state.areaKey = cleanArea;

    const executeSearch = async () => {
      const searchBtn = document.getElementById('searchBtn');
      RoastAura.ui.showFeedbackAlert('');

      // Check localStorage immediately for typed/chip area searches
      if (!skipGeocode) {
        const saved = RoastAura.storage.getSavedArea(cleanArea, SEARCH_RADIUS_M);
        if (saved && Array.isArray(saved.cafes) && saved.cafes.length > 0) {
          const dateText = RoastAura.storage.formatSavedDate(saved.savedAt);
          state.lat = saved.lat || state.lat;
          state.lng = saved.lon || state.lng;
          state.locationLabel = saved.area || cleanArea;
          state.rawCafes = RoastAura.api.refreshDistances(saved.cafes, state.lat, state.lng);
          state.sourceMode = 'saved';
          state.savedDateText = dateText;

          const expansions = await RoastAura.scoring.buildSearchExpansions(
            keyword,
            Array.from(state.selectedVibes),
            controller.signal
          );
          if (state.searchGenerationId !== generationId) return;

          state.scoredCafes = state.rawCafes.map((cafe) =>
            RoastAura.scoring.scoreCafe(cafe, expansions)
          );
          renderCurrentList();
          RoastAura.ui.setLocationStatus(
            `Instant match: ${state.scoredCafes.length} Saved data (from ${dateText}) cafés near ${state.locationLabel}`
          );

          // If saved data is older than 6 hours, refresh quietly in the background
          if (RoastAura.storage.isSavedDataStale(saved)) {
            refreshAreaInBackground(state.locationLabel, state.lat, state.lng, generationId);
          }
          return;
        }
      }

      // Live search path: show loading skeleton, disable search button only (never block mood cards!)
      RoastAura.ui.renderLoadingSkeletons();
      if (searchBtn) searchBtn.disabled = true;

      try {
        if (!skipGeocode) {
          RoastAura.ui.setLocationStatus(`Locating "${cleanArea}" via OpenStreetMap...`);
          const geo = await RoastAura.api.geocodeArea(cleanArea, controller.signal);
          if (state.searchGenerationId !== generationId) return;
          state.lat = geo.lat;
          state.lng = geo.lng;
          state.locationLabel = geo.label;
        }

        const expansions = await RoastAura.scoring.buildSearchExpansions(
          keyword,
          Array.from(state.selectedVibes),
          controller.signal
        );
        if (state.searchGenerationId !== generationId) return;

        RoastAura.ui.setLocationStatus(`Fetching cafés within 5 km of ${state.locationLabel}...`);
        const rawCafes = await RoastAura.api.fetchOverpassCafes(
          state.lat,
          state.lng,
          SEARCH_RADIUS_M,
          (msg) => {
            if (state.searchGenerationId === generationId) {
              RoastAura.ui.setLocationStatus(msg, true);
            }
          },
          controller.signal
        );
        if (state.searchGenerationId !== generationId) return;

        // Re-read latest selectedVibes in case user toggled moods while Overpass loaded
        const latestExpansions = await RoastAura.scoring.buildSearchExpansions(
          keyword,
          Array.from(state.selectedVibes),
          controller.signal
        );
        if (state.searchGenerationId !== generationId) return;

        state.rawCafes = rawCafes;
        state.sourceMode = 'live';
        state.savedDateText = '';
        state.scoredCafes = rawCafes.map((cafe) =>
          RoastAura.scoring.scoreCafe(cafe, latestExpansions)
        );

        // Save valid non-empty live results to localStorage
        if (rawCafes.length > 0) {
          RoastAura.storage.saveAreaCafes({
            area: cleanArea,
            lat: state.lat,
            lon: state.lng,
            radius: SEARCH_RADIUS_M,
            cafes: rawCafes
          });
        } else {
          RoastAura.ui.showFeedbackAlert(
            `No named cafés were found in OpenStreetMap within 5 km of ${state.locationLabel}. Try "Surat" or "Adajan".`,
            'info'
          );
        }

        renderCurrentList();
        RoastAura.ui.setLocationStatus(
          `Loaded ${state.scoredCafes.length} OpenStreetMap cafés near ${state.locationLabel}`
        );
      } catch (err) {
        if (err && err.isCancelled) return;
        if (state.searchGenerationId !== generationId) return;

        const isAreaNotFound =
          err && !err.isServerBusy && /Could not find|Please enter/i.test(err.message || '');

        if (isAreaNotFound) {
          RoastAura.ui.setLocationStatus(err.message, true);
          RoastAura.ui.showFeedbackAlert(err.message, 'warning');
          RoastAura.ui.renderErrorState(err.message);
          return;
        }

        await applyOfflineOrBusyFallback(
          cleanArea,
          keyword,
          RoastAura.api.FRIENDLY_BUSY_MESSAGE
        );
      } finally {
        if (state.searchGenerationId === generationId) {
          if (searchBtn) searchBtn.disabled = false;
          state.activeSearchKey = null;
          state.activeSearchPromise = null;
        }
      }
    };

    state.activeSearchPromise = executeSearch();
    return state.activeSearchPromise;
  }

  function handleUseGps() {
    if (!('geolocation' in navigator)) {
      const msg = 'Geolocation is unavailable in this browser. Enter an area like Adajan or Vesu.';
      RoastAura.ui.setLocationStatus(msg, true);
      RoastAura.ui.showFeedbackAlert(msg, 'warning');
      return;
    }

    const gpsBtn = document.getElementById('useLocationBtn');
    if (gpsBtn) gpsBtn.disabled = true;
    RoastAura.ui.setLocationStatus('Requesting GPS coordinates...');

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (gpsBtn) gpsBtn.disabled = false;
        state.lat = pos.coords.latitude;
        state.lng = pos.coords.longitude;
        state.locationLabel = `Your GPS (${state.lat.toFixed(3)}, ${state.lng.toFixed(3)})`;
        const locationInput = document.getElementById('locationInput');
        if (locationInput) locationInput.value = 'Current GPS Location';
        runCafeSearch({ skipGeocode: true, areaText: 'Current GPS Location' });
      },
      (geoErr) => {
        if (gpsBtn) gpsBtn.disabled = false;
        let reason = 'Could not read your GPS location.';
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          reason = 'Location permission was denied. Type a neighborhood like Surat, Adajan, or Vesu.';
        } else if (geoErr.code === geoErr.TIMEOUT) {
          reason = 'GPS request timed out. Try searching by city or area name.';
        }
        RoastAura.ui.setLocationStatus(reason, true);
        RoastAura.ui.showFeedbackAlert(reason, 'warning');
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  }

  function initHomePage() {
    const form = document.getElementById('cafeSearchForm');
    const locationInput = document.getElementById('locationInput');

    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      runCafeSearch({ skipGeocode: false });
    });

    document.querySelectorAll('.ra-quick-city').forEach((chip) => {
      chip.addEventListener('click', () => {
        const area = chip.getAttribute('data-area') || 'Surat';
        if (locationInput) locationInput.value = area;
        runCafeSearch({ skipGeocode: false, areaText: area });
      });
    });

    document.getElementById('useLocationBtn')?.addEventListener('click', handleUseGps);

    // Mood cards are NEVER blocked during loading; toggling updates loaded cafés immediately
    document.querySelectorAll('.ra-vibe-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vibe = btn.getAttribute('data-vibe');
        if (!vibe) return;
        if (state.selectedVibes.has(vibe)) {
          state.selectedVibes.delete(vibe);
          btn.classList.remove('is-selected');
          btn.setAttribute('aria-pressed', 'false');
        } else {
          state.selectedVibes.add(vibe);
          btn.classList.add('is-selected');
          btn.setAttribute('aria-pressed', 'true');
        }
        rescoreLoadedCafes();
      });
    });

    document.getElementById('clearVibesBtn')?.addEventListener('click', () => {
      state.selectedVibes.clear();
      document.querySelectorAll('.ra-vibe-card').forEach((btn) => {
        btn.classList.remove('is-selected');
        btn.setAttribute('aria-pressed', 'false');
      });
      rescoreLoadedCafes();
    });

    [
      'filterBudget',
      'filterRating',
      'filterDistance',
      'filterFood',
      'filterSeating',
      'filterWifi',
      'filterPets',
      'sortSelect'
    ].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', renderCurrentList);
    });

    document.getElementById('resetFiltersBtn')?.addEventListener('click', resetAllFilters);

    runCafeSearch({ skipGeocode: false, areaText: 'Surat' });
  }

  /**
   * cafe.html hydration order:
   *   1. sessionStorage (passed from clicked card)
   *   2. localStorage saved data (via RoastAura.storage.findSavedCafeById)
   *   3. Overpass API only if not saved
   */
  async function initDetailsPage() {
    const params = new URLSearchParams(window.location.search);
    const idParam = params.get('id');
    const statusEl = document.getElementById('detailStatus');

    let payload = null;
    try {
      const raw = sessionStorage.getItem('roastAuraSelectedCafe');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (!idParam || (parsed.cafe && parsed.cafe.id === idParam)) {
          payload = parsed;
        }
      }
    } catch (err) {
      payload = null;
    }

    if ((!payload || !payload.cafe) && idParam) {
      const savedMatch = RoastAura.storage.findSavedCafeById(idParam);
      if (savedMatch && savedMatch.cafe) {
        payload = {
          cafe: {
            ...savedMatch.cafe,
            matchScore: savedMatch.cafe.matchScore ?? null,
            matchReasons: ['Loaded from Saved data in localStorage.']
          },
          locationLabel: savedMatch.locationLabel,
          savedAt: savedMatch.savedAt
        };
      }
    }

    if ((!payload || !payload.cafe) && idParam) {
      try {
        const cafe = await RoastAura.api.fetchCafeById(idParam);
        if (cafe) {
          payload = {
            cafe: {
              ...cafe,
              matchScore: null,
              matchReasons: cafe.isSampleData
                ? ['Loaded from Sample data fallback.']
                : ['Loaded directly from OpenStreetMap by venue ID.']
            },
            locationLabel: 'Surat'
          };
        }
      } catch (err) {
        // Show clean fallback message below
      }
    }

    if (!payload || !payload.cafe) {
      if (statusEl) {
        statusEl.innerHTML =
          '<div class="alert alert-warning bg-dark text-light border-secondary" role="alert">Could not load that café right now. Please return to the search page and pick a café.</div>';
      }
      return;
    }

    RoastAura.ui.renderDetailsPage(payload);
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('cafeSearchForm')) {
      initHomePage();
    } else if (document.getElementById('detailMain')) {
      initDetailsPage();
    }
  });
})(window);
