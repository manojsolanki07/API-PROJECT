/**
 * ============================================================================
 * ROAST & AURA — Free API Adapters, Safe Fetch & Timing Logs (js/api.js)
 * ============================================================================
 * Free keyless APIs:
 *   1. OpenStreetMap Nominatim : Max 1 req/sec, ~8s AbortController timeout
 *   2. OpenStreetMap Overpass  : POST [out:json][timeout:25]; 12s per server
 *      Order: primary (overpass-api.de) -> backup (overpass.private.coffee)
 *      Total wait stays under ~25s; never hammers 429s
 *   3. Datamuse API            : Non-blocking 3s timeout + fallback synonyms
 * ============================================================================
 */

(function (global) {
  'use strict';

  const RoastAura = (global.RoastAura = global.RoastAura || {});
  RoastAura.perf = RoastAura.perf || {};

  const API_ENDPOINTS = {
    nominatim: 'https://nominatim.openstreetmap.org/search',
    overpassMirrors: [
      'https://overpass-api.de/api/interpreter',
      'https://overpass.private.coffee/api/interpreter'
    ],
    datamuse: 'https://api.datamuse.com/words'
  };

  const BUSY_STATUS_CODES = new Set([429, 502, 503, 504]);
  const FRIENDLY_BUSY_MESSAGE =
    'The free map server is busy. Please try again in a moment.';

  // Built-in fallback synonyms used if Datamuse fails or times out (3 s)
  const FALLBACK_SYNONYMS = {
    coffee: ['espresso', 'latte', 'cappuccino', 'brew', 'roastery', 'cafe'],
    matcha: ['tea', 'green', 'latte', 'herbal', 'chai', 'botanical'],
    rooftop: ['terrace', 'patio', 'outdoor', 'garden', 'open', 'sky'],
    dessert: ['bakery', 'cake', 'pastry', 'sweet', 'chocolate', 'waffle'],
    work: ['study', 'quiet', 'wifi', 'laptop', 'peaceful', 'desk'],
    cozy: ['warm', 'snug', 'comfort', 'bakery', 'homey', 'soft'],
    warm: ['cozy', 'toast', 'roast', 'comfort', 'amber'],
    quiet: ['peaceful', 'calm', 'study', 'silent', 'serene'],
    aesthetic: ['art', 'studio', 'minimal', 'modern', 'artisan', 'gallery'],
    vintage: ['retro', 'classic', 'old', 'heritage', 'antique', 'house'],
    retro: ['vintage', 'classic', 'old', 'vinyl', 'nostalgic'],
    minimalist: ['modern', 'clean', 'simple', 'studio', 'espresso'],
    modern: ['minimalist', 'urban', 'contemporary', 'studio', 'lab'],
    garden: ['nature', 'outdoor', 'green', 'courtyard', 'lawn', 'trees'],
    nature: ['garden', 'outdoor', 'patio', 'botanical', 'green'],
    luxury: ['premium', 'lounge', 'bistro', 'fine', 'artisan'],
    premium: ['luxury', 'specialty', 'craft', 'artisan', 'signature'],
    study: ['work', 'quiet', 'wifi', 'books', 'library', 'peaceful'],
    peaceful: ['quiet', 'calm', 'serene', 'garden', 'relaxing'],
    romantic: ['evening', 'candle', 'terrace', 'dessert', 'relaxing'],
    relaxing: ['calm', 'chill', 'lounge', 'patio', 'tea'],
    unique: ['craft', 'specialty', 'experimental', 'fusion', 'concept'],
    experimental: ['craft', 'fusion', 'nitro', 'botanical', 'unique']
  };

  // Built-in fallback sample cafés (used ONLY when live, localStorage & snapshot miss)
  const SAMPLE_FALLBACK_CAFES = [
    {
      id: 'sample-101',
      name: 'Banyan Courtyard Brews',
      address: 'Vesu Canal Road, Surat, Gujarat',
      lat: 21.1418,
      lng: 72.7709,
      cuisine: 'coffee_shop;bakery',
      hours: 'Mo-Su 08:30-23:30',
      description: 'Shaded garden courtyard with slow pour-overs and evening patio seating.',
      tags: { internet_access: 'wlan', outdoor_seating: 'yes', dog: 'yes', 'diet:vegetarian': 'yes' },
      samplePriceLevel: 2,
      sampleRating: 4.7
    },
    {
      id: 'sample-102',
      name: 'Kanso Espresso Lab',
      address: 'Adajan Patiya, Surat, Gujarat',
      lat: 21.1964,
      lng: 72.7931,
      cuisine: 'coffee_shop;espresso',
      hours: 'Mo-Su 08:00-22:30',
      description: 'Minimalist concrete-and-oak micro-roastery built for quiet focus and study.',
      tags: { internet_access: 'wlan', indoor_seating: 'yes', outdoor_seating: 'no', 'diet:vegan': 'yes' },
      samplePriceLevel: 2,
      sampleRating: 4.8
    },
    {
      id: 'sample-103',
      name: 'Old Clockwork Roastery',
      address: 'Ghod Dod Road, Surat, Gujarat',
      lat: 21.1749,
      lng: 72.8042,
      cuisine: 'bakery;tea;coffee_shop',
      hours: 'Mo-Su 09:00-23:00',
      description: 'Vintage brass lanterns, vinyl records, and freshly baked cardamom buns.',
      tags: { indoor_seating: 'yes', outdoor_seating: 'no', 'diet:vegetarian': 'yes' },
      samplePriceLevel: 1,
      sampleRating: 4.6
    },
    {
      id: 'sample-104',
      name: 'Verandah Matcha & Botanicals',
      address: 'Piplod Main Road, Surat, Gujarat',
      lat: 21.1536,
      lng: 72.7798,
      cuisine: 'tea;matcha;dessert',
      hours: 'Tu-Su 10:00-23:00',
      description: 'Aesthetic plant-filled terrace serving ceremonial matcha and botanical tonics.',
      tags: { internet_access: 'wlan', outdoor_seating: 'yes', dog: 'yes', 'diet:vegan': 'yes' },
      samplePriceLevel: 3,
      sampleRating: 4.7
    },
    {
      id: 'sample-105',
      name: 'Amber Dusk Terrace Café',
      address: 'City Light Road, Surat, Gujarat',
      lat: 21.1631,
      lng: 72.7962,
      cuisine: 'coffee_shop;dessert;bistro',
      hours: 'Mo-Su 11:00-23:45',
      description: 'Warm candlelit rooftop lounge with acoustic evenings and artisanal desserts.',
      tags: { outdoor_seating: 'yes', 'diet:vegetarian': 'yes' },
      samplePriceLevel: 3,
      sampleRating: 4.5
    },
    {
      id: 'sample-106',
      name: 'Chapter & Cup Study House',
      address: 'Athwa Lines, Surat, Gujarat',
      lat: 21.1825,
      lng: 72.8114,
      cuisine: 'coffee_shop;bakery',
      hours: 'Mo-Su 08:00-22:00',
      description: 'Quiet timber booths, dependable Wi-Fi, and single-origin filter coffee.',
      tags: { internet_access: 'wlan', indoor_seating: 'yes', outdoor_seating: 'no', 'diet:vegetarian': 'yes' },
      samplePriceLevel: 1,
      sampleRating: 4.4
    },
    {
      id: 'sample-107',
      name: 'Dumas Breeze Patio',
      address: 'Dumas Road, Piplod, Surat, Gujarat',
      lat: 21.1489,
      lng: 72.7615,
      cuisine: 'coffee_shop;ice_cream;pastry',
      hours: 'Mo-Su 09:30-23:30',
      description: 'Open-air coastal-style courtyard welcoming dogs and late-evening conversations.',
      tags: { outdoor_seating: 'yes', dog: 'yes', 'diet:vegetarian': 'yes' },
      samplePriceLevel: 2,
      sampleRating: 4.6
    },
    {
      id: 'sample-108',
      name: 'Alchemy Nitro Bar',
      address: 'VIP Road, Vesu, Surat, Gujarat',
      lat: 21.1394,
      lng: 72.7854,
      cuisine: 'coffee_shop;dessert',
      hours: 'Mo-Su 10:00-23:00',
      description: 'Experimental cold-brew infusions, smoky espresso tonics, and modern bar seating.',
      tags: { internet_access: 'wlan', indoor_seating: 'yes', 'diet:vegan': 'yes' },
      samplePriceLevel: 3,
      sampleRating: 4.5
    }
  ];

  // In-memory session caches
  const geocodeCache = new Map();
  const overpassCache = new Map();
  const datamuseCache = new Map();

  // Nominatim 1 req/sec rate limiter
  let lastNominatimRequestAt = 0;

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Link an optional external AbortSignal with a per-request timeout AbortController.
   */
  function createLinkedController(timeoutMs, externalSignal) {
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(new Error('TIMEOUT')), timeoutMs);

    const onExternalAbort = () => {
      controller.abort(externalSignal.reason || new Error('CANCELLED'));
    };

    if (externalSignal) {
      if (externalSignal.aborted) {
        onExternalAbort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    return {
      signal: controller.signal,
      cleanup: () => {
        clearTimeout(timerId);
        if (externalSignal) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
      }
    };
  }

  /**
   * Safe fetch helper used by Overpass, Nominatim, and Datamuse:
   *  - Never calls response.json() directly
   *  - Checks response.ok, Content-Type, 429/502/503/504, and "<" XML/HTML replies
   *  - Logs HTTP status + first 200 chars of failed responses
   */
  async function fetchSafeJson(url, options = {}, timeoutMs = 12000, externalSignal = null) {
    const linked = createLinkedController(timeoutMs, externalSignal);

    try {
      const response = await fetch(url, {
        ...options,
        signal: linked.signal
      });

      const contentType =
        response.headers && typeof response.headers.get === 'function'
          ? (response.headers.get('content-type') || '').toLowerCase()
          : '';
      const rawText = await response.text();
      const trimmed = rawText.trim();
      const isBusyStatus = BUSY_STATUS_CODES.has(response.status);
      const isXmlOrHtml =
        trimmed.startsWith('<') ||
        contentType.includes('text/html') ||
        contentType.includes('application/xml') ||
        contentType.includes('text/xml');

      if (!response.ok || isBusyStatus || isXmlOrHtml) {
        console.log(
          '[RoastAura API Error]',
          url,
          'HTTP Status:',
          response.status,
          'Content-Type:',
          contentType || 'none',
          'Body (first 200 chars):',
          rawText.slice(0, 200)
        );
        const err = new Error(FRIENDLY_BUSY_MESSAGE);
        err.status = response.status;
        err.isServerBusy = isBusyStatus || isXmlOrHtml || response.status >= 500;
        throw err;
      }

      try {
        return JSON.parse(rawText);
      } catch (parseErr) {
        console.log(
          '[RoastAura JSON Parse Error]',
          url,
          'HTTP Status:',
          response.status,
          'Body (first 200 chars):',
          rawText.slice(0, 200)
        );
        const err = new Error(FRIENDLY_BUSY_MESSAGE);
        err.status = response.status;
        err.isServerBusy = true;
        throw err;
      }
    } catch (err) {
      if (externalSignal && externalSignal.aborted) {
        const cancelErr = new Error('Search cancelled');
        cancelErr.isCancelled = true;
        throw cancelErr;
      }
      if (err && err.name === 'AbortError') {
        console.log('[RoastAura API Timeout]', url, 'Timed out after', timeoutMs, 'ms');
        const timeoutErr = new Error(FRIENDLY_BUSY_MESSAGE);
        timeoutErr.isServerBusy = true;
        throw timeoutErr;
      }
      if (err && err.isServerBusy !== undefined) {
        throw err;
      }
      console.log('[RoastAura Network Error]', url, err && err.message ? err.message : err);
      const netErr = new Error(FRIENDLY_BUSY_MESSAGE);
      netErr.isServerBusy = true;
      throw netErr;
    } finally {
      linked.cleanup();
    }
  }

  /**
   * Haversine distance in kilometers between two coordinates.
   */
  function calculateDistanceKm(lat1, lng1, lat2, lng2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const earthRadiusKm = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);

    return earthRadiusKm * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  /**
   * Check real OSM price tag first; otherwise deterministic Sample tier from OSM id.
   */
  function resolvePriceInfo(numericId, tags, sampleOverride = null) {
    if (sampleOverride !== null) {
      return {
        priceLevel: sampleOverride,
        priceSymbol: '$'.repeat(sampleOverride),
        isSamplePrice: true
      };
    }

    const rawPrice = String(
      tags.price || tags.price_level || tags['price:level'] || tags.price_range || ''
    ).trim();

    if (/^\${1,3}$/.test(rawPrice)) {
      return {
        priceLevel: rawPrice.length,
        priceSymbol: rawPrice,
        isSamplePrice: false
      };
    }
    if (/^[123]$/.test(rawPrice)) {
      const lvl = Number(rawPrice);
      return {
        priceLevel: lvl,
        priceSymbol: '$'.repeat(lvl),
        isSamplePrice: false
      };
    }

    const seed = Math.abs(Number(numericId) || 17);
    const hasPremiumCue = /roast|artisan|bistro|lounge/i.test(
      `${tags.name || ''} ${tags.cuisine || ''}`
    );
    const priceLevel = hasPremiumCue ? (seed % 2) + 2 : (seed % 3) + 1;

    return {
      priceLevel,
      priceSymbol: '$'.repeat(priceLevel),
      isSamplePrice: true
    };
  }

  /**
   * Check real OSM rating tag first; otherwise deterministic Sample rating from OSM id.
   * Never invents review counts.
   */
  function resolveRatingInfo(numericId, tags, sampleOverride = null) {
    if (sampleOverride !== null) {
      return {
        rating: sampleOverride,
        isSampleRating: true
      };
    }

    const rawRating = parseFloat(tags.rating || tags.stars || '');
    if (Number.isFinite(rawRating) && rawRating >= 1 && rawRating <= 5) {
      return {
        rating: Number(rawRating.toFixed(1)),
        isSampleRating: false
      };
    }

    const seed = Math.abs(Number(numericId) || 17);
    const rating = Number(((39 + (seed % 11)) / 10).toFixed(1));
    return {
      rating,
      isSampleRating: true
    };
  }

  /**
   * Convert a raw OpenStreetMap element into the platform's standard café object.
   * Strictly respects missing tags ("no guessing").
   */
  function normalizeOsmElement(el, originLat, originLng, isSampleFallback = false) {
    const tags = el.tags || {};
    // Way & relation elements include `center` from `out center tags;`
    const lat = typeof el.lat === 'number' ? el.lat : el.center && el.center.lat;
    const lng =
      typeof el.lon === 'number'
        ? el.lon
        : typeof el.lng === 'number'
        ? el.lng
        : el.center && el.center.lon;

    if (typeof lat !== 'number' || typeof lng !== 'number') return null;

    const addressParts = [
      tags['addr:housename'],
      tags['addr:housenumber'],
      tags['addr:street'],
      tags['addr:neighbourhood'] || tags['addr:suburb'],
      tags['addr:city'],
      tags['addr:postcode']
    ].filter(Boolean);

    const address =
      el.address ||
      (addressParts.length > 0 ? addressParts.join(', ') : 'Address not listed in OpenStreetMap');
    const cuisineRaw =
      el.cuisine || (tags.cuisine ? tags.cuisine.replace(/_/g, ' ').replace(/;/g, ', ') : '');

    const internet = (tags.internet_access || '').toLowerCase();
    const internetFee = (tags['internet_access:fee'] || '').toLowerCase();
    const generalFee = (tags.fee || '').toLowerCase();
    const outdoorTag = (tags.outdoor_seating || '').toLowerCase();
    const indoorTag = (tags.indoor_seating || '').toLowerCase();
    const dogTag = (tags.dog || '').toLowerCase();
    const petsTag = (tags.pets || '').toLowerCase();
    const vegTag = (tags['diet:vegetarian'] || '').toLowerCase();
    const veganTag = (tags['diet:vegan'] || '').toLowerCase();

    // Priority 2 exact filter rules (no guessing when tags are missing)
    const hasWifi =
      (internet === 'wlan' || internet === 'yes') &&
      internetFee !== 'yes' &&
      generalFee !== 'yes';
    const hasOutdoor = outdoorTag === 'yes';
    const hasIndoor = indoorTag === 'yes';
    const isPetFriendly = dogTag === 'yes' || petsTag === 'yes';
    const isVegan = veganTag === 'yes' || veganTag === 'only';
    const isVeg = isVegan || vegTag === 'yes' || vegTag === 'only';
    const isBakery = /bakery|cake|pastry|dessert|patisserie|ice_cream|sweet/i.test(
      `${cuisineRaw} ${tags.shop || ''}`
    );

    const photos = [];
    if (tags.image && /^https?:\/\//i.test(tags.image)) {
      photos.push(tags.image);
    } else if (tags.wikimedia_commons && /^File:/i.test(tags.wikimedia_commons)) {
      const fileName = tags.wikimedia_commons.replace(/^File:/i, '').trim();
      if (fileName) {
        photos.push(
          `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(fileName)}?width=900`
        );
      }
    }

    const amenities = [];
    if (hasWifi) amenities.push('Free Wi-Fi');
    if (hasOutdoor) amenities.push('Outdoor Seating');
    if (hasIndoor) amenities.push('Indoor Seating');
    if (isPetFriendly) amenities.push('Pet-Friendly');
    if (isVegan) amenities.push('Vegan Options');
    else if (isVeg) amenities.push('Vegetarian-Friendly');
    if (tags.takeaway === 'yes') amenities.push('Takeaway');
    if (tags.wheelchair === 'yes') amenities.push('Wheelchair Accessible');
    if (tags.air_conditioning === 'yes') amenities.push('Air Conditioned');

    const priceInfo = resolvePriceInfo(
      el.id,
      tags,
      isSampleFallback ? el.samplePriceLevel : null
    );
    const ratingInfo = resolveRatingInfo(
      el.id,
      tags,
      isSampleFallback ? el.sampleRating : null
    );

    const displayName = (el.name || tags.name || '').trim();
    const displayDescription = el.description || tags.description || tags.note || null;

    const searchableParts = [
      displayName,
      address,
      cuisineRaw,
      displayDescription,
      tags.brand,
      tags.operator,
      hasWifi ? 'wifi internet work study laptop' : '',
      hasOutdoor ? 'outdoor patio terrace garden nature courtyard' : '',
      hasIndoor ? 'indoor cozy quiet warm' : '',
      isPetFriendly ? 'pet dog friendly' : '',
      isVeg ? 'vegetarian' : '',
      isVegan ? 'vegan plant botanical' : '',
      isBakery ? 'bakery dessert cake pastry sweet' : '',
      el.hours || tags.opening_hours ? `hours ${el.hours || tags.opening_hours}` : ''
    ];

    const distanceKm =
      typeof originLat === 'number' && typeof originLng === 'number'
        ? calculateDistanceKm(originLat, originLng, lat, lng)
        : null;

    return {
      id: isSampleFallback ? el.id : `${el.type}-${el.id}`,
      osmType: el.type || 'sample',
      osmId: el.id,
      isSampleData: isSampleFallback,
      name: displayName,
      address,
      lat,
      lng,
      distanceKm,
      cuisine: cuisineRaw || null,
      categories: cuisineRaw ? cuisineRaw.split(',').map((s) => s.trim()) : ['Café'],
      amenities,
      flags: {
        wifi: hasWifi,
        outdoor: hasOutdoor,
        indoor: hasIndoor,
        pets: isPetFriendly,
        veg: isVeg,
        vegan: isVegan,
        bakery: isBakery
      },
      rawTags: { ...tags },
      hours: el.hours || tags.opening_hours || null,
      description: displayDescription,
      website: tags.website || tags['contact:website'] || null,
      phone: tags.phone || tags['contact:phone'] || null,
      photos,
      priceLevel: priceInfo.priceLevel,
      priceSymbol: priceInfo.priceSymbol,
      isSamplePrice: priceInfo.isSamplePrice,
      rating: ratingInfo.rating,
      isSampleRating: ratingInfo.isSampleRating,
      searchableText: searchableParts.filter(Boolean).join(' ').toLowerCase()
    };
  }

  /**
   * Recalculate distance on cached cafés when search center changes slightly.
   */
  function refreshDistances(cafes, originLat, originLng) {
    if (!Array.isArray(cafes)) return [];
    return cafes.map((cafe) => ({
      ...cafe,
      distanceKm:
        typeof originLat === 'number' && typeof originLng === 'number'
          ? calculateDistanceKm(originLat, originLng, cafe.lat, cafe.lng)
          : cafe.distanceKm
    }));
  }

  function getSampleFallbackCafes(originLat, originLng) {
    return SAMPLE_FALLBACK_CAFES.map((item) =>
      normalizeOsmElement(
        {
          ...item,
          tags: {
            ...item.tags,
            name: item.name
          }
        },
        originLat,
        originLng,
        true
      )
    ).filter(Boolean);
  }

  /**
   * STEP 1: Geocode a typed area/city using Nominatim (max 1 request/sec, ~8s timeout).
   */
  async function geocodeArea(areaText, externalSignal = null) {
    const t0 = performance.now();
    const trimmed = areaText.trim();
    if (!trimmed) {
      throw new Error('Please enter a city or neighborhood such as Adajan, Vesu, or Surat.');
    }

    const queryText = /surat/i.test(trimmed) ? trimmed : `${trimmed}, Surat, Gujarat`;
    const cacheKey = queryText.toLowerCase();

    if (geocodeCache.has(cacheKey)) {
      RoastAura.perf.nominatimMs = Number((performance.now() - t0).toFixed(1));
      return geocodeCache.get(cacheKey);
    }

    // Enforce Nominatim's 1 request per second policy
    const elapsed = Date.now() - lastNominatimRequestAt;
    if (elapsed < 1000) {
      await delay(1000 - elapsed);
    }
    if (externalSignal && externalSignal.aborted) {
      const cancelErr = new Error('Search cancelled');
      cancelErr.isCancelled = true;
      throw cancelErr;
    }

    lastNominatimRequestAt = Date.now();
    const url = `${API_ENDPOINTS.nominatim}?q=${encodeURIComponent(queryText)}&format=json&limit=1`;
    const data = await fetchSafeJson(url, {}, 8000, externalSignal);

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error(`Could not find "${trimmed}". Try Surat, Adajan, Vesu, Piplod, or City Light.`);
    }

    const first = data[0];
    const result = {
      label: first.display_name ? first.display_name.split(',').slice(0, 2).join(', ') : queryText,
      lat: parseFloat(first.lat),
      lng: parseFloat(first.lon)
    };

    geocodeCache.set(cacheKey, result);
    RoastAura.perf.nominatimMs = Number((performance.now() - t0).toFixed(1));
    console.log(`[Perf] Nominatim (${queryText}): ${RoastAura.perf.nominatimMs} ms`);
    return result;
  }

  /**
   * STEP 2: Expand one word via Datamuse (`ml=`) with 3s non-blocking timeout.
   */
  async function getSimilarWords(word, externalSignal = null) {
    const clean = word.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!clean || clean.length < 2) return [];

    if (datamuseCache.has(clean)) {
      return datamuseCache.get(clean);
    }

    const fallback = FALLBACK_SYNONYMS[clean] || [];

    try {
      const url = `${API_ENDPOINTS.datamuse}?ml=${encodeURIComponent(clean)}&max=8`;
      const list = await fetchSafeJson(url, {}, 3000, externalSignal);
      const apiWords = Array.isArray(list)
        ? list
            .map((item) => (item.word || '').toLowerCase().trim())
            .filter((w) => w.length > 1 && w !== clean)
        : [];

      const combined = Array.from(new Set([...apiWords, ...fallback]));
      datamuseCache.set(clean, combined);
      return combined;
    } catch (err) {
      if (err && err.isCancelled) throw err;
      datamuseCache.set(clean, fallback);
      return fallback;
    }
  }

  /**
   * Try primary Overpass (12s), then backup Overpass (12s) sequentially.
   * Never hammers 429s; total wait stays under ~25s.
   */
  async function queryOverpassSequential(overpassQuery, externalSignal = null, onStatusUpdate = null) {
    const requestOptions = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
      },
      body: 'data=' + encodeURIComponent(overpassQuery)
    };

    let lastError = null;

    for (let idx = 0; idx < API_ENDPOINTS.overpassMirrors.length; idx += 1) {
      if (externalSignal && externalSignal.aborted) {
        const cancelErr = new Error('Search cancelled');
        cancelErr.isCancelled = true;
        throw cancelErr;
      }

      const endpoint = API_ENDPOINTS.overpassMirrors[idx];
      if (idx > 0 && typeof onStatusUpdate === 'function') {
        onStatusUpdate('Primary map server busy, trying backup server...');
      }

      try {
        const data = await fetchSafeJson(endpoint, requestOptions, 12000, externalSignal);

        if (data && data.error) {
          console.log(
            '[RoastAura Overpass JSON Error]',
            endpoint,
            'HTTP Status: 200',
            'Body (first 200 chars):',
            JSON.stringify(data).slice(0, 200)
          );
          lastError = new Error(FRIENDLY_BUSY_MESSAGE);
          lastError.isServerBusy = true;
          continue;
        }

        if (!data || !Array.isArray(data.elements)) {
          console.log(
            '[RoastAura Overpass Unexpected Payload]',
            endpoint,
            'Body (first 200 chars):',
            JSON.stringify(data || {}).slice(0, 200)
          );
          lastError = new Error(FRIENDLY_BUSY_MESSAGE);
          lastError.isServerBusy = true;
          continue;
        }

        return data.elements;
      } catch (err) {
        if (err && err.isCancelled) throw err;
        lastError = err;
      }
    }

    throw lastError || new Error(FRIENDLY_BUSY_MESSAGE);
  }

  /**
   * STEP 3: Fetch named cafés within radius (default 5000m) via Overpass POST.
   */
  async function fetchOverpassCafes(
    lat,
    lng,
    radiusMeters = 5000,
    onStatusUpdate = null,
    externalSignal = null
  ) {
    const t0 = performance.now();
    const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)},${radiusMeters}`;
    if (overpassCache.has(cacheKey)) {
      RoastAura.perf.overpassMs = Number((performance.now() - t0).toFixed(1));
      return overpassCache.get(cacheKey);
    }

    const overpassQuery = `[out:json][timeout:25];nwr["amenity"="cafe"](around:${radiusMeters},${lat},${lng});out center tags;`;
    const elements = await queryOverpassSequential(overpassQuery, externalSignal, onStatusUpdate);

    const normalized = elements
      .filter((el) => el.tags && typeof el.tags.name === 'string' && el.tags.name.trim().length > 0)
      .map((el) => normalizeOsmElement(el, lat, lng, false))
      .filter(Boolean);

    const seen = new Set();
    const uniqueCafes = normalized.filter((cafe) => {
      const key = `${cafe.name.toLowerCase()}|${cafe.lat.toFixed(4)}|${cafe.lng.toFixed(4)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    overpassCache.set(cacheKey, uniqueCafes);
    RoastAura.perf.overpassMs = Number((performance.now() - t0).toFixed(1));
    console.log(`[Perf] Overpass (${uniqueCafes.length} cafes): ${RoastAura.perf.overpassMs} ms`);
    return uniqueCafes;
  }

  /**
   * Fetch a single café by ID (only called on cafe.html when not in saved localStorage).
   */
  async function fetchCafeById(idParam) {
    if (idParam && idParam.startsWith('sample-')) {
      return getSampleFallbackCafes(21.1702, 72.8311).find((c) => c.id === idParam) || null;
    }

    const match = /^(node|way|relation)-(\d+)$/.exec(idParam || '');
    if (!match) return null;

    const [, osmType, numericId] = match;
    const query = `[out:json][timeout:25];${osmType}(${numericId});out center tags;`;
    const elements = await queryOverpassSequential(query, null, null);
    if (!elements.length) return null;

    return normalizeOsmElement(elements[0], null, null, false);
  }

  RoastAura.api = {
    FRIENDLY_BUSY_MESSAGE,
    geocodeArea,
    getSimilarWords,
    fetchOverpassCafes,
    fetchCafeById,
    getSampleFallbackCafes,
    refreshDistances,
    normalizeOsmElement
  };
})(window);
