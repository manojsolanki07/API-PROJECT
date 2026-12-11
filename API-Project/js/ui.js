/**
 * ============================================================================
 * ROAST & AURA — UI Rendering for Results & Details Page (js/ui.js)
 * ============================================================================
 * Handles all DOM updates for:
 *   1. Data source badges ("Live OSM Data", "Saved data (from <date>)", "Sample data")
 *   2. Location status & friendly alerts
 *   3. Loading skeletons & timing logs
 *   4. Café cards (honest Sample badges & "Not listed" labels)
 *   5. Details page (`cafe.html`) hydration
 * ============================================================================
 */

(function (global) {
  'use strict';

  const RoastAura = (global.RoastAura = global.RoastAura || {});
  RoastAura.perf = RoastAura.perf || {};

  function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function setDataModeBadge(mode, savedDateText = '') {
    let label = 'Live OSM Data';
    let title = 'Live café data from OpenStreetMap';

    if (mode === 'saved') {
      label = savedDateText ? `Saved data (from ${savedDateText})` : 'Saved data';
      title = 'Loaded from local saved OpenStreetMap data';
    } else if (mode === 'sample') {
      label = 'Sample data';
      title = 'Using built-in Sample cafés while map server is unavailable';
    }

    ['dataModeBadge', 'detailModeBadge'].forEach((id) => {
      const badge = document.getElementById(id);
      if (!badge) return;
      const labelSpan = badge.querySelector('span:last-child');
      if (labelSpan) labelSpan.textContent = label;
      badge.title = title;
    });
  }

  function setLocationStatus(message, isError = false) {
    const el = document.getElementById('locationStatus');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('text-danger', isError);
    el.classList.toggle('text-warning', !isError);
  }

  function showFeedbackAlert(message, type = 'warning') {
    const box = document.getElementById('resultsFeedback');
    if (!box) return;
    if (!message) {
      box.innerHTML = '';
      return;
    }
    box.innerHTML = `
      <div class="alert alert-${escapeHtml(type)} bg-dark text-light border-secondary mb-0" role="alert">
        ${escapeHtml(message)}
      </div>
    `;
  }

  function renderLoadingSkeletons() {
    const grid = document.getElementById('cafeResultsGrid');
    if (!grid) return;

    const skeletonCard = `
      <div class="col-md-6 col-lg-4">
        <div class="ra-skeleton-card" aria-hidden="true">
          <div class="ra-skeleton-block mb-3" style="height: 170px;"></div>
          <div class="ra-skeleton-block mb-2" style="height: 22px; width: 72%;"></div>
          <div class="ra-skeleton-block mb-3" style="height: 14px; width: 55%;"></div>
          <div class="ra-skeleton-block mb-2" style="height: 14px; width: 100%;"></div>
          <div class="ra-skeleton-block mb-3" style="height: 44px; width: 100%;"></div>
          <div class="ra-skeleton-block" style="height: 34px; width: 100%;"></div>
        </div>
      </div>
    `;
    grid.innerHTML = skeletonCard.repeat(3);
  }

  function buildFallbackSvg(name, isSample) {
    const caption = isSample ? 'Sample data illustration' : 'No photo listed in OpenStreetMap';
    return `
      <svg viewBox="0 0 400 250" role="img" aria-label="${escapeHtml(name)} — ${caption}">
        <rect width="400" height="250" fill="#261913" />
        <circle cx="315" cy="72" r="44" fill="#f3b664" opacity="0.22" />
        <rect x="38" y="136" width="324" height="78" rx="12" fill="#18100c" />
        <text x="200" y="122" text-anchor="middle" fill="#f7efe6" font-family="Georgia, serif" font-size="18">
          ${escapeHtml(name.slice(0, 28))}
        </text>
        <text x="200" y="178" text-anchor="middle" fill="#a69282" font-family="Consolas, monospace" font-size="12">
          ${escapeHtml(caption)}
        </text>
      </svg>
    `;
  }

  function renderErrorState(message) {
    const grid = document.getElementById('cafeResultsGrid');
    if (!grid) return;
    grid.innerHTML = `
      <div class="col-12">
        <div class="ra-state-box">
          <h3 class="h5 fw-bold ra-font-serif mb-2">Unable to Fetch Live Cafés</h3>
          <p class="small ra-lead mx-auto mb-0">${escapeHtml(message)}</p>
        </div>
      </div>
    `;
  }

  function renderCafeCards(
    cafes,
    { totalFetched, locationLabel, sourceMode = 'live', savedDateText = '', onSelectCafe, onResetFilters }
  ) {
    const t0 = performance.now();
    const grid = document.getElementById('cafeResultsGrid');
    const summary = document.getElementById('resultsSummary');
    if (!grid || !summary) return;

    setDataModeBadge(sourceMode, savedDateText);

    if (sourceMode === 'sample') {
      summary.textContent = `Showing ${cafes.length} of ${totalFetched} Sample data cafés near ${locationLabel}`;
    } else if (sourceMode === 'saved') {
      summary.textContent = `Showing ${cafes.length} of ${totalFetched} Saved data (from ${savedDateText}) cafés near ${locationLabel}`;
    } else {
      summary.textContent = `Showing ${cafes.length} of ${totalFetched} real OpenStreetMap cafés near ${locationLabel}`;
    }

    if (cafes.length === 0) {
      grid.innerHTML = `
        <div class="col-12">
          <div class="ra-state-box">
            <h3 class="h5 fw-bold ra-font-serif mb-2">No Cafés Matched Those Filters</h3>
            <p class="small ra-lead mx-auto mb-3">
              Many OpenStreetMap cafés don't list optional details like Wi-Fi, seating, or pet rules. Try relaxing a filter or increasing distance.
            </p>
            <button type="button" id="emptyResetBtn" class="btn btn-ra-primary btn-sm">
              Reset Filters
            </button>
          </div>
        </div>
      `;
      document.getElementById('emptyResetBtn')?.addEventListener('click', onResetFilters);
      RoastAura.perf.renderMs = Number((performance.now() - t0).toFixed(1));
      return;
    }

    grid.innerHTML = cafes
      .map((cafe) => {
        const mediaHtml =
          cafe.photos.length > 0
            ? `<img src="${escapeHtml(cafe.photos[0])}" alt="${escapeHtml(cafe.name)}" loading="lazy" />`
            : buildFallbackSvg(cafe.name, Boolean(cafe.isSampleData));

        const distanceText =
          cafe.distanceKm !== null ? `${cafe.distanceKm.toFixed(1)} km away` : 'Distance: Not listed';

        const descriptionHtml = cafe.description
          ? escapeHtml(cafe.description)
          : cafe.cuisine
          ? `Cuisine: ${escapeHtml(cafe.cuisine)}.`
          : 'Description: Not listed in OpenStreetMap.';

        const facilitiesHtml =
          cafe.amenities.length > 0
            ? cafe.amenities
                .slice(0, 4)
                .map((item) => `<span class="ra-facility-chip">${escapeHtml(item)}</span>`)
                .join('')
            : '<span class="ra-facility-chip">Facilities: Not listed</span>';

        const vibeChipsHtml = (cafe.matchedVibes || [])
          .slice(0, 2)
          .map((vibe) => `<span class="ra-vibe-chip">${escapeHtml(vibe)}</span>`)
          .join('');

        const sourceChip =
          sourceMode === 'sample' || cafe.isSampleData
            ? '<span class="ra-vibe-chip">Sample data</span>'
            : sourceMode === 'saved'
            ? `<span class="ra-facility-chip">Saved (${escapeHtml(savedDateText)})</span>`
            : '';

        const matchLabel =
          cafe.matchScore !== null && cafe.matchScore !== undefined
            ? `${cafe.matchScore}% Match`
            : cafe.distanceKm !== null
            ? `${cafe.distanceKm.toFixed(1)} km`
            : 'Nearby';

        const pricePrefix = cafe.isSamplePrice ? '<span class="ra-sample-tag">Sample</span> ' : '';
        const ratingPrefix = cafe.isSampleRating ? '<span class="ra-sample-tag">Sample</span> ' : '';
        const topReason = (cafe.matchReasons && cafe.matchReasons[0]) || 'Listed near your chosen location.';
        const hoursLabel = cafe.hours ? `Hours: ${cafe.hours}` : 'Hours: Not listed';

        const mapsUrl = `https://www.openstreetmap.org/?mlat=${cafe.lat}&mlon=${cafe.lng}#map=17/${cafe.lat}/${cafe.lng}`;
        const detailsUrl = `cafe.html?id=${encodeURIComponent(cafe.id)}`;

        return `
          <div class="col-md-6 col-lg-4">
            <article class="ra-cafe-card">
              <div class="ra-cafe-media">
                ${mediaHtml}
                <span class="ra-match-pill">${escapeHtml(matchLabel)}</span>
                <span class="ra-price-pill" title="${cafe.isSamplePrice ? 'Sample price tier (not from OpenStreetMap)' : 'Listed price tier'}">
                  ${pricePrefix}${escapeHtml(cafe.priceSymbol)}
                </span>
              </div>
              <div class="p-4 d-flex flex-column flex-grow-1 justify-content-between">
                <div>
                  <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
                    <h3 class="h5 fw-bold mb-0">${escapeHtml(cafe.name)}</h3>
                    <span class="small ra-font-mono text-warning text-nowrap" title="${cafe.isSampleRating ? 'Sample rating (no review count)' : 'Listed rating'}">
                      ${ratingPrefix}&#9733; ${cafe.rating}
                    </span>
                  </div>
                  <p class="small ra-text-muted mb-1">
                    ${escapeHtml(cafe.address)} &bull; ${escapeHtml(distanceText)}
                  </p>
                  <p class="small ra-text-muted mb-2">${escapeHtml(hoursLabel)}</p>
                  <p class="small ra-lead mb-3">${descriptionHtml}</p>
                  <div class="d-flex flex-wrap gap-1 mb-3">
                    ${sourceChip}
                    ${vibeChipsHtml}
                    ${facilitiesHtml}
                  </div>
                  <div class="ra-reason-box mb-3">
                    <strong>Why it matches:</strong> ${escapeHtml(topReason)}
                  </div>
                </div>
                <div class="d-flex gap-2">
                  <a
                    href="${detailsUrl}"
                    class="btn btn-ra-primary btn-sm flex-grow-1 js-open-details"
                    data-cafe-id="${escapeHtml(cafe.id)}"
                  >
                    View Details
                  </a>
                  <a
                    href="${mapsUrl}"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="btn btn-ra-outline btn-sm"
                  >
                    Directions
                  </a>
                </div>
              </div>
            </article>
          </div>
        `;
      })
      .join('');

    grid.querySelectorAll('.js-open-details').forEach((link) => {
      link.addEventListener('click', () => {
        onSelectCafe(link.getAttribute('data-cafe-id'));
      });
    });

    RoastAura.perf.renderMs = Number((performance.now() - t0).toFixed(1));
    console.log(`[Perf] Render (${cafes.length} cards): ${RoastAura.perf.renderMs} ms`);
  }

  /**
   * Populate `cafe.html` from a normalized café payload.
   */
  function renderDetailsPage(payload) {
    const cafe = payload.cafe;
    const savedDate = payload.savedAt ? RoastAura.storage.formatSavedDate(payload.savedAt) : '';
    const mode = cafe.isSampleData ? 'sample' : payload.savedAt ? 'saved' : 'live';
    setDataModeBadge(mode, savedDate);
    document.title = `${cafe.name} — Roast & Aura`;

    const setText = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.textContent = value;
    };

    setText('detailName', cafe.name);
    setText('detailAddress', cafe.address);
    setText(
      'detailDescription',
      cafe.description ||
        (cafe.cuisine ? `Cuisine listed in OpenStreetMap: ${cafe.cuisine}.` : 'Description: Not listed in OpenStreetMap.')
    );
    setText(
      'detailMatchBadge',
      cafe.matchScore !== null && cafe.matchScore !== undefined
        ? `${cafe.matchScore}% Vibe Match`
        : 'Proximity Match'
    );

    const priceEl = document.getElementById('detailPriceBadge');
    if (priceEl) {
      const prefix = cafe.isSamplePrice ? '<span class="ra-sample-tag">Sample</span> ' : '';
      priceEl.innerHTML = `${prefix}${escapeHtml(cafe.priceSymbol)} Tier`;
    }

    const ratingEl = document.getElementById('detailRatingBadge');
    if (ratingEl) {
      const prefix = cafe.isSampleRating ? '<span class="ra-sample-tag">Sample</span> ' : '';
      ratingEl.innerHTML = `${prefix}&#9733; ${cafe.rating}`;
    }

    const osmUrl = `https://www.openstreetmap.org/?mlat=${cafe.lat}&mlon=${cafe.lng}#map=17/${cafe.lat}/${cafe.lng}`;
    const directionsBtn = document.getElementById('detailDirectionsBtn');
    const mapLink = document.getElementById('detailMapEmbedLink');
    if (directionsBtn) directionsBtn.href = osmUrl;
    if (mapLink) mapLink.href = osmUrl;

    setText(
      'detailDistance',
      cafe.distanceKm !== null
        ? `${cafe.distanceKm.toFixed(1)} km from ${payload.locationLabel || 'search center'}`
        : `Coordinates: ${cafe.lat.toFixed(4)}, ${cafe.lng.toFixed(4)}`
    );
    setText('detailCoordsBox', `${cafe.lat.toFixed(4)}° N, ${cafe.lng.toFixed(4)}° E`);
    setText('detailHours', cafe.hours ? cafe.hours : 'Hours: Not listed in OpenStreetMap');

    const galleryEl = document.getElementById('detailGallery');
    if (galleryEl) {
      galleryEl.innerHTML =
        cafe.photos && cafe.photos.length > 0
          ? `<div class="col-12"><div class="ra-cafe-media rounded-3"><img src="${escapeHtml(cafe.photos[0])}" alt="${escapeHtml(cafe.name)}" /></div></div>`
          : `<div class="col-12"><div class="ra-cafe-media rounded-3">${buildFallbackSvg(cafe.name, Boolean(cafe.isSampleData))}</div></div>`;
    }

    const reasonsEl = document.getElementById('detailMatchReasons');
    if (reasonsEl) {
      const reasons =
        cafe.matchReasons && cafe.matchReasons.length > 0
          ? cafe.matchReasons
          : ['Listed in OpenStreetMap near your selected search area.'];
      reasonsEl.innerHTML = reasons
        .map((r) => `<div class="ra-reason-box">${escapeHtml(r)}</div>`)
        .join('');
    }

    const facilitiesEl = document.getElementById('detailFacilities');
    if (facilitiesEl) {
      const chips = [
        `Wi-Fi: ${cafe.flags && cafe.flags.wifi ? 'Free Wi-Fi' : 'Not listed'}`,
        `Outdoor Seating: ${cafe.flags && cafe.flags.outdoor ? 'Yes' : 'Not listed'}`,
        `Indoor Seating: ${cafe.flags && cafe.flags.indoor ? 'Yes' : 'Not listed'}`,
        `Pet-Friendly: ${cafe.flags && cafe.flags.pets ? 'Yes' : 'Not listed'}`
      ];
      if (cafe.cuisine) chips.push(`Cuisine: ${cafe.cuisine}`);
      if (cafe.phone) chips.push(`Phone: ${cafe.phone}`);

      facilitiesEl.innerHTML = chips
        .map((c) => `<span class="ra-facility-chip">${escapeHtml(c)}</span>`)
        .join('');
    }

    const reviewsList = document.getElementById('detailReviewsList');
    if (reviewsList) {
      const websiteNote = cafe.website
        ? `<p class="small mb-2">Official website listed: <a href="${escapeHtml(cafe.website)}" target="_blank" rel="noopener noreferrer" class="text-warning">${escapeHtml(cafe.website)}</a></p>`
        : '';
      reviewsList.innerHTML = `
        ${websiteNote}
        <p class="small ra-lead mb-0">
          Reviews and real star ratings are not provided by OpenStreetMap (any Sample badge is for demo filtering only).
        </p>
      `;
    }
  }

  RoastAura.ui = {
    setDataModeBadge,
    setLocationStatus,
    showFeedbackAlert,
    renderLoadingSkeletons,
    renderErrorState,
    renderCafeCards,
    renderDetailsPage
  };
})(window);
