/* ============================================================================
   ROAST & AURA - Free API Adapters, Safe Fetch & Normalizer (js/api.js)
   ============================================================================
   What this file does:
   - Calls 3 free APIs (no API keys needed):
     1. Nominatim (OpenStreetMap) : turns an area name into lat/lng coordinates
     2. Overpass (OpenStreetMap)  : finds cafes within 5000 m via POST
     3. Datamuse                  : finds words similar to keywords/moods
   - Cleans raw OpenStreetMap tags into one standard cafe object format.
   - Provides built-in Sample cafes if live APIs and saved data both fail.
   ============================================================================ */

window.RoastAura = window.RoastAura || {};
window.RoastAura.perf = window.RoastAura.perf || {};

var API_NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
var API_OVERPASS_SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter'
];
var API_DATAMUSE_URL = 'https://api.datamuse.com/words';
var API_BUSY_CODES = [429, 502, 503, 504];
var FRIENDLY_BUSY_MESSAGE = 'The free map server is busy. Please try again in a moment.';

// Built-in fallback synonyms used if Datamuse is slow or offline (3s timeout)
var FALLBACK_SYNONYMS = {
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

// Built-in Sample cafes (used ONLY when live servers and saved data both fail)
var SAMPLE_FALLBACK_CAFES = [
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

// Simple in-memory caches for this tab session
var apiGeocodeCache = {};
var apiOverpassCache = {};
var apiDatamuseCache = {};
var apiLastNominatimAt = 0;

/*
 * Note on async/await and promises:
 * A Promise is a "promise to give a result later" (like waiting for a timer or
 * a server reply). Writing "async" lets us use "await" inside the function.
 */
/* Waits for a given number of milliseconds before continuing. */
function apiDelay(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

/*
 * Note on AbortController:
 * AbortController is a built-in cancel switch for fetch(). If a map server takes
 * too long or the user starts a newer search, calling controller.abort() stops
 * the slow request immediately.
 */
/* Creates a timeout controller that also cancels if externalSignal aborts. */
function apiCreateLinkedController(timeoutMs, externalSignal) {
  var controller = new AbortController();
  var timerId = setTimeout(function () {
    controller.abort();
  }, timeoutMs);

  function handleExternalAbort() {
    controller.abort();
  }

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', handleExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: function () {
      clearTimeout(timerId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', handleExternalAbort);
      }
    }
  };
}

/* Returns true when the server replied with XML or HTML instead of JSON. */
function apiIsXmlOrHtmlReply(contentType, rawText) {
  var trimmed = rawText.trim();
  if (trimmed.indexOf('<') === 0) {
    return true;
  }
  if (contentType.indexOf('text/html') !== -1) {
    return true;
  }
  if (contentType.indexOf('application/xml') !== -1) {
    return true;
  }
  return contentType.indexOf('text/xml') !== -1;
}

/* Builds a plain fetch options object without using spread syntax. */
function apiBuildFetchOptions(options, signal) {
  var fetchOptions = { signal: signal };
  if (options && options.method) {
    fetchOptions.method = options.method;
  }
  if (options && options.headers) {
    fetchOptions.headers = options.headers;
  }
  if (options && options.body) {
    fetchOptions.body = options.body;
  }
  return fetchOptions;
}

/* Builds a friendly error when fetch fails due to cancel, timeout, or offline. */
function apiHandleFetchError(err, url, timeoutMs, externalSignal) {
  if (externalSignal && externalSignal.aborted) {
    var cancelErr = new Error('Search cancelled');
    cancelErr.isCancelled = true;
    return cancelErr;
  }
  if (err && err.name === 'AbortError') {
    console.log('[RoastAura API Timeout]', url, 'Timed out after', timeoutMs, 'ms');
    var timeoutErr = new Error(FRIENDLY_BUSY_MESSAGE);
    timeoutErr.isServerBusy = true;
    return timeoutErr;
  }
  if (err && err.isServerBusy !== undefined) {
    return err;
  }
  var reasonText = err && err.message ? err.message : String(err);
  console.log('[RoastAura Network Error]', url, reasonText);
  var netErr = new Error(FRIENDLY_BUSY_MESSAGE);
  netErr.isServerBusy = true;
  return netErr;
}

/*
 * Note on try/catch:
 * try/catch runs code inside "try", and if a network failure or invalid JSON
 * happens, it jumps to "catch" so we can log it and show a friendly message.
 */
/* Reads response as text first, validates status/type, and parses JSON safely. */
async function fetchSafeJson(url, options, timeoutMs, externalSignal) {
  var linked = apiCreateLinkedController(timeoutMs || 12000, externalSignal);
  try {
    var fetchOpts = apiBuildFetchOptions(options, linked.signal);
    var response = await fetch(url, fetchOpts);
    var contentType = '';
    if (response.headers && typeof response.headers.get === 'function') {
      contentType = (response.headers.get('content-type') || '').toLowerCase();
    }
    var rawText = await response.text();
    var isBusy = API_BUSY_CODES.indexOf(response.status) !== -1;
    var isXmlOrHtml = apiIsXmlOrHtmlReply(contentType, rawText);

    if (!response.ok || isBusy || isXmlOrHtml) {
      console.log('[RoastAura API Error]', url, 'HTTP Status:', response.status, 'Content-Type:', contentType || 'none', 'Body (first 200 chars):', rawText.slice(0, 200));
      var apiErr = new Error(FRIENDLY_BUSY_MESSAGE);
      apiErr.status = response.status;
      apiErr.isServerBusy = isBusy || isXmlOrHtml || response.status >= 500;
      throw apiErr;
    }
    return JSON.parse(rawText);
  } catch (err) {
    throw apiHandleFetchError(err, url, timeoutMs, externalSignal);
  } finally {
    linked.cleanup();
  }
}

/* Converts degrees to radians for the Haversine distance formula. */
function apiToRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

/* Calculates straight-line distance in kilometers between two map points. */
function calculateDistanceKm(lat1, lng1, lat2, lng2) {
  var earthRadiusKm = 6371;
  var dLat = apiToRadians(lat2 - lat1);
  var dLng = apiToRadians(lng2 - lng1);
  var halfLat = Math.sin(dLat / 2);
  var halfLng = Math.sin(dLng / 2);
  var partA =
    halfLat * halfLat +
    Math.cos(apiToRadians(lat1)) * Math.cos(apiToRadians(lat2)) * halfLng * halfLng;
  var angle = 2 * Math.atan2(Math.sqrt(partA), Math.sqrt(1 - partA));
  return earthRadiusKm * angle;
}

/* Uses real OSM price tag if listed; otherwise picks a fixed Sample tier from ID. */
function resolvePriceInfo(numericId, tags, sampleOverride) {
  if (sampleOverride !== null && sampleOverride !== undefined) {
    return {
      priceLevel: sampleOverride,
      priceSymbol: '$'.repeat(sampleOverride),
      isSamplePrice: true
    };
  }
  var raw = String(tags.price || tags.price_level || tags['price:level'] || tags.price_range || '').trim();
  if (/^\${1,3}$/.test(raw)) {
    return { priceLevel: raw.length, priceSymbol: raw, isSamplePrice: false };
  }
  if (/^[123]$/.test(raw)) {
    var lvl = Number(raw);
    return { priceLevel: lvl, priceSymbol: '$'.repeat(lvl), isSamplePrice: false };
  }
  var seed = Math.abs(Number(numericId) || 17);
  var hasFancyWord = /roast|artisan|bistro|lounge/i.test((tags.name || '') + ' ' + (tags.cuisine || ''));
  var level = hasFancyWord ? (seed % 2) + 2 : (seed % 3) + 1;
  return { priceLevel: level, priceSymbol: '$'.repeat(level), isSamplePrice: true };
}

/* Uses real OSM rating tag if listed; otherwise picks a fixed Sample rating from ID. */
function resolveRatingInfo(numericId, tags, sampleOverride) {
  if (sampleOverride !== null && sampleOverride !== undefined) {
    return { rating: sampleOverride, isSampleRating: true };
  }
  var rawRating = parseFloat(tags.rating || tags.stars || '');
  if (Number.isFinite(rawRating) && rawRating >= 1 && rawRating <= 5) {
    return { rating: Number(rawRating.toFixed(1)), isSampleRating: false };
  }
  var seed = Math.abs(Number(numericId) || 17);
  var rating = Number(((39 + (seed % 11)) / 10).toFixed(1));
  return { rating: rating, isSampleRating: true };
}

/* Makes a simple copy of raw OpenStreetMap tags for saved-data storage. */
function apiCopyTags(tags) {
  var copy = {};
  var keys = Object.keys(tags);
  for (var i = 0; i < keys.length; i = i + 1) {
    var key = keys[i];
    copy[key] = tags[key];
  }
  return copy;
}

/* Builds a readable street address from real OpenStreetMap addr:* tags. */
function apiBuildAddress(element, tags) {
  if (element.address) {
    return element.address;
  }
  var candidates = [
    tags['addr:housename'],
    tags['addr:housenumber'],
    tags['addr:street'],
    tags['addr:neighbourhood'] || tags['addr:suburb'],
    tags['addr:city'],
    tags['addr:postcode']
  ];
  var parts = [];
  for (var i = 0; i < candidates.length; i = i + 1) {
    if (candidates[i]) {
      parts.push(candidates[i]);
    }
  }
  if (parts.length > 0) {
    return parts.join(', ');
  }
  return 'Address not listed in OpenStreetMap';
}

/* Computes strict true/false facility flags from OpenStreetMap tags (no guessing). */
function apiBuildFlags(tags, cuisineRaw) {
  var internet = (tags.internet_access || '').toLowerCase();
  var internetFee = (tags['internet_access:fee'] || '').toLowerCase();
  var generalFee = (tags.fee || '').toLowerCase();
  var outdoorTag = (tags.outdoor_seating || '').toLowerCase();
  var indoorTag = (tags.indoor_seating || '').toLowerCase();
  var dogTag = (tags.dog || '').toLowerCase();
  var petsTag = (tags.pets || '').toLowerCase();
  var vegTag = (tags['diet:vegetarian'] || '').toLowerCase();
  var veganTag = (tags['diet:vegan'] || '').toLowerCase();

  var isVegan = veganTag === 'yes' || veganTag === 'only';
  var isVeg = isVegan || vegTag === 'yes' || vegTag === 'only';
  var hasWifi = (internet === 'wlan' || internet === 'yes') && internetFee !== 'yes' && generalFee !== 'yes';

  return {
    wifi: hasWifi,
    outdoor: outdoorTag === 'yes',
    indoor: indoorTag === 'yes',
    pets: dogTag === 'yes' || petsTag === 'yes',
    veg: isVeg,
    vegan: isVegan,
    bakery: /bakery|cake|pastry|dessert|patisserie|ice_cream|sweet/i.test(cuisineRaw + ' ' + (tags.shop || ''))
  };
}

/* Extracts a real photo URL only when OSM links an image or Wikimedia file. */
function apiExtractPhotos(tags) {
  var photos = [];
  if (tags.image && /^https?:\/\//i.test(tags.image)) {
    photos.push(tags.image);
    return photos;
  }
  if (tags.wikimedia_commons && /^File:/i.test(tags.wikimedia_commons)) {
    var fileName = tags.wikimedia_commons.replace(/^File:/i, '').trim();
    if (fileName) {
      photos.push('https://commons.wikimedia.org/wiki/Special:FilePath/' + encodeURIComponent(fileName) + '?width=900');
    }
  }
  return photos;
}

/* Builds the list of confirmed facility labels shown as chips on cards. */
function apiBuildAmenities(flags, tags) {
  var list = [];
  if (flags.wifi) list.push('Free Wi-Fi');
  if (flags.outdoor) list.push('Outdoor Seating');
  if (flags.indoor) list.push('Indoor Seating');
  if (flags.pets) list.push('Pet-Friendly');
  if (flags.vegan) {
    list.push('Vegan Options');
  } else if (flags.veg) {
    list.push('Vegetarian-Friendly');
  }
  if (tags.takeaway === 'yes') list.push('Takeaway');
  if (tags.wheelchair === 'yes') list.push('Wheelchair Accessible');
  if (tags.air_conditioning === 'yes') list.push('Air Conditioned');
  return list;
}

/* Joins real café tags into one lowercase searchable string for mood scoring. */
function apiBuildSearchableText(name, address, cuisineRaw, description, tags, flags, hours) {
  var parts = [name, address, cuisineRaw, description, tags.brand, tags.operator];
  if (flags.wifi) parts.push('wifi internet work study laptop');
  if (flags.outdoor) parts.push('outdoor patio terrace garden nature courtyard');
  if (flags.indoor) parts.push('indoor cozy quiet warm');
  if (flags.pets) parts.push('pet dog friendly');
  if (flags.veg) parts.push('vegetarian');
  if (flags.vegan) parts.push('vegan plant botanical');
  if (flags.bakery) parts.push('bakery dessert cake pastry sweet');
  if (hours) parts.push('hours ' + hours);

  var cleanParts = [];
  for (var i = 0; i < parts.length; i = i + 1) {
    if (parts[i]) {
      cleanParts.push(parts[i]);
    }
  }
  return cleanParts.join(' ').toLowerCase();
}

/* Turns one raw OpenStreetMap element into our standard cafe object. */
function normalizeOsmElement(el, originLat, originLng, isSampleFallback) {
  var tags = el.tags || {};
  var lat = typeof el.lat === 'number' ? el.lat : (el.center ? el.center.lat : null);
  var lng = typeof el.lon === 'number' ? el.lon : (typeof el.lng === 'number' ? el.lng : (el.center ? el.center.lon : null));
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    return null;
  }

  var isSample = Boolean(isSampleFallback);
  var displayName = (el.name || tags.name || '').trim();
  var address = apiBuildAddress(el, tags);
  var cuisineRaw = el.cuisine || (tags.cuisine ? tags.cuisine.replace(/_/g, ' ').replace(/;/g, ', ') : '');
  var flags = apiBuildFlags(tags, cuisineRaw);
  var hours = el.hours || tags.opening_hours || null;
  var description = el.description || tags.description || tags.note || null;
  var priceInfo = resolvePriceInfo(el.id, tags, isSample ? el.samplePriceLevel : null);
  var ratingInfo = resolveRatingInfo(el.id, tags, isSample ? el.sampleRating : null);
  var distanceKm = (typeof originLat === 'number' && typeof originLng === 'number')
    ? calculateDistanceKm(originLat, originLng, lat, lng)
    : null;

  return {
    id: isSample ? el.id : el.type + '-' + el.id,
    osmType: el.type || 'sample',
    osmId: el.id,
    isSampleData: isSample,
    name: displayName,
    address: address,
    lat: lat,
    lng: lng,
    distanceKm: distanceKm,
    cuisine: cuisineRaw || null,
    categories: cuisineRaw ? cuisineRaw.split(', ') : ['Café'],
    amenities: apiBuildAmenities(flags, tags),
    flags: flags,
    rawTags: apiCopyTags(tags),
    hours: hours,
    description: description,
    website: tags.website || tags['contact:website'] || null,
    phone: tags.phone || tags['contact:phone'] || null,
    photos: apiExtractPhotos(tags),
    priceLevel: priceInfo.priceLevel,
    priceSymbol: priceInfo.priceSymbol,
    isSamplePrice: priceInfo.isSamplePrice,
    rating: ratingInfo.rating,
    isSampleRating: ratingInfo.isSampleRating,
    searchableText: apiBuildSearchableText(displayName, address, cuisineRaw, description, tags, flags, hours)
  };
}

/* Recalculates distanceKm for a list of cached cafes from a coordinate center. */
function refreshDistances(cafeList, originLat, originLng) {
  if (!Array.isArray(cafeList)) {
    return [];
  }
  var updated = [];
  for (var i = 0; i < cafeList.length; i = i + 1) {
    var cafe = cafeList[i];
    if (typeof originLat === 'number' && typeof originLng === 'number') {
      cafe.distanceKm = calculateDistanceKm(originLat, originLng, cafe.lat, cafe.lng);
    }
    updated.push(cafe);
  }
  return updated;
}

/* Returns normalized built-in Sample cafes (used only when nothing else works). */
function getSampleFallbackCafes(originLat, originLng) {
  var list = [];
  for (var i = 0; i < SAMPLE_FALLBACK_CAFES.length; i = i + 1) {
    var item = SAMPLE_FALLBACK_CAFES[i];
    var element = {
      id: item.id,
      name: item.name,
      address: item.address,
      lat: item.lat,
      lng: item.lng,
      cuisine: item.cuisine,
      hours: item.hours,
      description: item.description,
      tags: apiCopyTags(item.tags),
      samplePriceLevel: item.samplePriceLevel,
      sampleRating: item.sampleRating
    };
    element.tags.name = item.name;
    var normalized = normalizeOsmElement(element, originLat, originLng, true);
    if (normalized) {
      list.push(normalized);
    }
  }
  return list;
}

/* STEP 1: Geocodes an area name via Nominatim (enforces max 1 request/sec). */
async function geocodeArea(areaText, externalSignal) {
  var startMs = performance.now();
  var trimmed = String(areaText || '').trim();
  if (!trimmed) {
    throw new Error('Please enter a city or neighborhood such as Adajan, Vesu, or Surat.');
  }

  var queryText = /surat/i.test(trimmed) ? trimmed : trimmed + ', Surat, Gujarat';
  var cacheKey = queryText.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(apiGeocodeCache, cacheKey)) {
    window.RoastAura.perf.nominatimMs = Number((performance.now() - startMs).toFixed(1));
    return apiGeocodeCache[cacheKey];
  }

  var elapsedMs = Date.now() - apiLastNominatimAt;
  if (elapsedMs < 1000) {
    await apiDelay(1000 - elapsedMs);
  }
  if (externalSignal && externalSignal.aborted) {
    var cancelErr = new Error('Search cancelled');
    cancelErr.isCancelled = true;
    throw cancelErr;
  }

  apiLastNominatimAt = Date.now();
  var url = API_NOMINATIM_URL + '?q=' + encodeURIComponent(queryText) + '&format=json&limit=1';
  var data = await fetchSafeJson(url, {}, 8000, externalSignal);
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('Could not find "' + trimmed + '". Try Surat, Adajan, Vesu, Piplod, or City Light.');
  }

  var first = data[0];
  var label = first.display_name ? first.display_name.split(',').slice(0, 2).join(', ') : queryText;
  var result = { label: label, lat: parseFloat(first.lat), lng: parseFloat(first.lon) };

  apiGeocodeCache[cacheKey] = result;
  window.RoastAura.perf.nominatimMs = Number((performance.now() - startMs).toFixed(1));
  console.log('[Perf] Nominatim (' + queryText + '): ' + window.RoastAura.perf.nominatimMs + ' ms');
  return result;
}

/* Combines two word arrays without keeping duplicates. */
function apiMergeUniqueWords(listA, listB) {
  var merged = [];
  var i;
  for (i = 0; i < listA.length; i = i + 1) {
    if (merged.indexOf(listA[i]) === -1) {
      merged.push(listA[i]);
    }
  }
  for (i = 0; i < listB.length; i = i + 1) {
    if (merged.indexOf(listB[i]) === -1) {
      merged.push(listB[i]);
    }
  }
  return merged;
}

/* STEP 2: Gets words similar in meaning from Datamuse (3s timeout + fallback). */
async function getSimilarWords(word, externalSignal) {
  var clean = String(word || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!clean || clean.length < 2) {
    return [];
  }
  if (Object.prototype.hasOwnProperty.call(apiDatamuseCache, clean)) {
    return apiDatamuseCache[clean];
  }

  var fallback = FALLBACK_SYNONYMS[clean] || [];
  try {
    var url = API_DATAMUSE_URL + '?ml=' + encodeURIComponent(clean) + '&max=8';
    var replyList = await fetchSafeJson(url, {}, 3000, externalSignal);
    var apiWords = [];
    if (Array.isArray(replyList)) {
      for (var i = 0; i < replyList.length; i = i + 1) {
        var foundWord = (replyList[i].word || '').toLowerCase().trim();
        if (foundWord.length > 1 && foundWord !== clean) {
          apiWords.push(foundWord);
        }
      }
    }
    var combined = apiMergeUniqueWords(apiWords, fallback);
    apiDatamuseCache[clean] = combined;
    return combined;
  } catch (err) {
    if (err && err.isCancelled) {
      throw err;
    }
    apiDatamuseCache[clean] = fallback;
    return fallback;
  }
}

/* Checks that an Overpass JSON reply contains an elements array and no error. */
function apiCheckOverpassPayload(data, endpoint) {
  if (data && data.error) {
    console.log('[RoastAura Overpass JSON Error]', endpoint, 'Body:', JSON.stringify(data).slice(0, 200));
    return false;
  }
  if (!data || !Array.isArray(data.elements)) {
    console.log('[RoastAura Overpass Bad Payload]', endpoint, 'Body:', JSON.stringify(data || {}).slice(0, 200));
    return false;
  }
  return true;
}

/* Tries primary Overpass (12s) then backup Overpass (12s) sequentially. */
async function queryOverpassSequential(overpassQuery, externalSignal, onStatusUpdate) {
  var requestOptions = {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    body: 'data=' + encodeURIComponent(overpassQuery)
  };
  var lastError = null;

  for (var i = 0; i < API_OVERPASS_SERVERS.length; i = i + 1) {
    if (externalSignal && externalSignal.aborted) {
      var cancelErr = new Error('Search cancelled');
      cancelErr.isCancelled = true;
      throw cancelErr;
    }
    if (i > 0 && typeof onStatusUpdate === 'function') {
      onStatusUpdate('Primary map server busy, trying backup server...');
    }
    try {
      var data = await fetchSafeJson(API_OVERPASS_SERVERS[i], requestOptions, 12000, externalSignal);
      if (apiCheckOverpassPayload(data, API_OVERPASS_SERVERS[i])) {
        return data.elements;
      }
      lastError = new Error(FRIENDLY_BUSY_MESSAGE);
      lastError.isServerBusy = true;
    } catch (err) {
      if (err && err.isCancelled) {
        throw err;
      }
      lastError = err;
    }
  }
  throw lastError || new Error(FRIENDLY_BUSY_MESSAGE);
}

/* Removes duplicate cafes that share the same name and close coordinates. */
function apiDeduplicateCafes(cafeList) {
  var unique = [];
  var seenKeys = {};
  for (var i = 0; i < cafeList.length; i = i + 1) {
    var cafe = cafeList[i];
    var key = cafe.name.toLowerCase() + '|' + cafe.lat.toFixed(4) + '|' + cafe.lng.toFixed(4);
    if (!Object.prototype.hasOwnProperty.call(seenKeys, key)) {
      seenKeys[key] = true;
      unique.push(cafe);
    }
  }
  return unique;
}

/* STEP 3: Fetches named cafes within radiusMeters via Overpass POST. */
async function fetchOverpassCafes(lat, lng, radiusMeters, onStatusUpdate, externalSignal) {
  var startMs = performance.now();
  var radius = radiusMeters || 5000;
  var cacheKey = lat.toFixed(3) + ',' + lng.toFixed(3) + ',' + radius;
  if (Object.prototype.hasOwnProperty.call(apiOverpassCache, cacheKey)) {
    window.RoastAura.perf.overpassMs = Number((performance.now() - startMs).toFixed(1));
    return apiOverpassCache[cacheKey];
  }

  var query = '[out:json][timeout:25];nwr["amenity"="cafe"](around:' + radius + ',' + lat + ',' + lng + ');out center tags;';
  var elements = await queryOverpassSequential(query, externalSignal, onStatusUpdate);

  var normalizedList = [];
  for (var i = 0; i < elements.length; i = i + 1) {
    var el = elements[i];
    if (el.tags && typeof el.tags.name === 'string' && el.tags.name.trim().length > 0) {
      var cafe = normalizeOsmElement(el, lat, lng, false);
      if (cafe) {
        normalizedList.push(cafe);
      }
    }
  }

  var uniqueCafes = apiDeduplicateCafes(normalizedList);
  apiOverpassCache[cacheKey] = uniqueCafes;
  window.RoastAura.perf.overpassMs = Number((performance.now() - startMs).toFixed(1));
  console.log('[Perf] Overpass (' + uniqueCafes.length + ' cafes): ' + window.RoastAura.perf.overpassMs + ' ms');
  return uniqueCafes;
}

/* Fetches one cafe by ID (used on cafe.html only when not already saved). */
async function fetchCafeById(idParam) {
  if (idParam && idParam.indexOf('sample-') === 0) {
    var sampleList = getSampleFallbackCafes(21.1702, 72.8311);
    for (var i = 0; i < sampleList.length; i = i + 1) {
      if (sampleList[i].id === idParam) {
        return sampleList[i];
      }
    }
    return null;
  }

  var match = /^(node|way|relation)-(\d+)$/.exec(idParam || '');
  if (!match) {
    return null;
  }

  var query = '[out:json][timeout:25];' + match[1] + '(' + match[2] + ');out center tags;';
  var elements = await queryOverpassSequential(query, null, null);
  if (elements.length === 0) {
    return null;
  }
  return normalizeOsmElement(elements[0], null, null, false);
}

window.RoastAura.api = {
  FRIENDLY_BUSY_MESSAGE: FRIENDLY_BUSY_MESSAGE,
  geocodeArea: geocodeArea,
  getSimilarWords: getSimilarWords,
  fetchOverpassCafes: fetchOverpassCafes,
  fetchCafeById: fetchCafeById,
  getSampleFallbackCafes: getSampleFallbackCafes,
  refreshDistances: refreshDistances,
  normalizeOsmElement: normalizeOsmElement
};
