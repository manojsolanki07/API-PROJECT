/**
 * ============================================================================
 * ROAST & AURA — Saved Data Cache & Snapshot Loader (js/storage.js)
 * ============================================================================
 * Stores real fetched cafés in localStorage safely (try/catch):
 *   - Per-area key : "ra_cafes_<normalized area name>_<radius>"
 *   - Value shape  : { savedAt, area, lat, lon, cafes }
 *   - Index key    : "ra_index"
 *   - Max size     : ~4 MB across all ra_* keys (evicts oldest area first)
 *   - Refresh TTL  : 6 hours (background refresh replaces only on success)
 *   - Optional     : js/saved-cafes.json snapshot on demand when live & cache miss
 *   - Helpers      : window.RA_showSaved(), window.RA_exportSaved()
 * ============================================================================
 */

(function (global) {
  'use strict';

  const RoastAura = (global.RoastAura = global.RoastAura || {});

  const INDEX_KEY = 'ra_index';
  const KEY_PREFIX = 'ra_cafes_';
  const MAX_STORAGE_BYTES = 4 * 1024 * 1024; // ~4 MB safety limit
  const STALE_AFTER_MS = 6 * 60 * 60 * 1000; // 6 hours

  function normalizeAreaKey(areaText) {
    return String(areaText || 'surat')
      .toLowerCase()
      .replace(/,\s*surat,\s*gujarat/gi, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'surat';
  }

  function makeAreaKey(areaText, radiusMeters = 5000) {
    return `${KEY_PREFIX}${normalizeAreaKey(areaText)}_${radiusMeters}`;
  }

  function getByteSize(str) {
    return (str || '').length * 2; // UTF-16 code units estimate for localStorage
  }

  function safeGetStorage() {
    try {
      const testKey = '__ra_test__';
      global.localStorage.setItem(testKey, '1');
      global.localStorage.removeItem(testKey);
      return global.localStorage;
    } catch (err) {
      return null;
    }
  }

  function readIndex(storage) {
    if (!storage) return [];
    try {
      const raw = storage.getItem(INDEX_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      return [];
    }
  }

  function writeIndex(storage, entries) {
    if (!storage) return;
    try {
      storage.setItem(INDEX_KEY, JSON.stringify(entries));
    } catch (err) {
      // Ignore quota/privacy errors
    }
  }

  function getTotalRaBytes(storage) {
    if (!storage) return 0;
    let total = 0;
    try {
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && (key === INDEX_KEY || key.startsWith(KEY_PREFIX))) {
          total += getByteSize(key) + getByteSize(storage.getItem(key) || '');
        }
      }
    } catch (err) {
      return total;
    }
    return total;
  }

  /**
   * Delete oldest saved area entry from localStorage and ra_index.
   */
  function evictOldestArea(storage, excludeKey = null) {
    const entries = readIndex(storage)
      .filter((e) => e && e.key !== excludeKey)
      .sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));

    if (entries.length === 0) return false;

    const oldest = entries[0];
    try {
      storage.removeItem(oldest.key);
    } catch (err) {
      // Ignore
    }
    const remaining = readIndex(storage).filter((e) => e && e.key !== oldest.key);
    writeIndex(storage, remaining);
    return true;
  }

  /**
   * Retrieve saved area payload from localStorage (supports normalized key or area match).
   */
  function getSavedArea(areaText, radiusMeters = 5000) {
    const storage = safeGetStorage();
    if (!storage) return null;

    const exactKey = makeAreaKey(areaText, radiusMeters);
    const tryKeys = [exactKey];

    // Also check if areaText matches a stored entry's area label
    const index = readIndex(storage);
    const normInput = normalizeAreaKey(areaText);
    index.forEach((entry) => {
      if (entry && entry.key && !tryKeys.includes(entry.key)) {
        const entryNorm = normalizeAreaKey(entry.area);
        if (entryNorm === normInput || entryNorm.includes(normInput) || normInput.includes(entryNorm)) {
          tryKeys.push(entry.key);
        }
      }
    });

    for (const key of tryKeys) {
      try {
        const raw = storage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.cafes) && parsed.cafes.length > 0) {
          return {
            key,
            ...parsed
          };
        }
      } catch (err) {
        // Ignore corrupt JSON entry
      }
    }

    return null;
  }

  function isSavedDataStale(savedEntry) {
    if (!savedEntry || !savedEntry.savedAt) return true;
    return Date.now() - savedEntry.savedAt > STALE_AFTER_MS;
  }

  /**
   * Save valid live cafés to localStorage under ra_cafes_<area>_<radius> + update ra_index.
   * Never saves empty results, errors, or sample fallback data.
   */
  function saveAreaCafes({ area, lat, lon, radius = 5000, cafes }) {
    if (!Array.isArray(cafes) || cafes.length === 0) return false;
    if (cafes.some((c) => c && c.isSampleData)) return false;

    const storage = safeGetStorage();
    if (!storage) return false;

    const key = makeAreaKey(area, radius);
    const payload = {
      savedAt: Date.now(),
      area,
      lat,
      lon,
      cafes
    };

    const serialized = JSON.stringify(payload);
    const entryBytes = getByteSize(key) + getByteSize(serialized);

    if (entryBytes > MAX_STORAGE_BYTES) {
      return false;
    }

    // Evict oldest entries if adding this exceeds ~4 MB
    let guard = 0;
    while (getTotalRaBytes(storage) + entryBytes > MAX_STORAGE_BYTES && guard < 25) {
      if (!evictOldestArea(storage, key)) break;
      guard += 1;
    }

    // Attempt write, evicting oldest on QuotaExceededError
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        storage.setItem(key, serialized);
        const nextIndex = readIndex(storage).filter((e) => e && e.key !== key);
        nextIndex.push({
          key,
          area,
          radius,
          savedAt: payload.savedAt,
          count: cafes.length
        });
        writeIndex(storage, nextIndex);
        return true;
      } catch (err) {
        if (!evictOldestArea(storage, key)) {
          return false;
        }
      }
    }

    return false;
  }

  /**
   * Look up a single café by ID across all localStorage saved areas (for cafe.html).
   */
  function findSavedCafeById(cafeId) {
    if (!cafeId) return null;
    const storage = safeGetStorage();
    if (!storage) return null;

    const entries = readIndex(storage);
    for (const entry of entries) {
      if (!entry || !entry.key) continue;
      try {
        const raw = storage.getItem(entry.key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.cafes)) continue;
        const found = parsed.cafes.find((c) => c && c.id === cafeId);
        if (found) {
          return {
            cafe: found,
            locationLabel: parsed.area || entry.area || 'Saved area',
            savedAt: parsed.savedAt || entry.savedAt
          };
        }
      } catch (err) {
        // Continue scanning
      }
    }

    return null;
  }

  /**
   * Optional bundled snapshot loader:
   * Fetches js/saved-cafes.json ONLY on demand when live Overpass & localStorage both miss.
   * Silently returns null if missing, invalid, or blocked (e.g., file:// protocol).
   */
  async function loadBundledSnapshotForArea(areaText) {
    if (global.location && global.location.protocol === 'file:') {
      return null;
    }

    try {
      const response = await fetch('js/saved-cafes.json');
      if (!response.ok) return null;
      const rawText = await response.text();
      if (rawText.trim().startsWith('<')) return null;

      const snapshot = JSON.parse(rawText);
      const areasObj = snapshot && snapshot.areas ? snapshot.areas : {};
      const normTarget = normalizeAreaKey(areaText);

      for (const [key, value] of Object.entries(areasObj)) {
        const normArea = normalizeAreaKey((value && value.area) || key);
        if (
          value &&
          Array.isArray(value.cafes) &&
          value.cafes.length > 0 &&
          (normArea === normTarget || normArea.includes(normTarget) || normTarget.includes(normArea))
        ) {
          return {
            key,
            ...value
          };
        }
      }
    } catch (err) {
      // Missing file or offline: ignore silently per spec
    }

    return null;
  }

  function formatSavedDate(timestampMs) {
    if (!timestampMs) return 'earlier';
    try {
      return new Date(timestampMs).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
    } catch (err) {
      return 'earlier';
    }
  }

  /**
   * Console helper 1: Prints a table of all saved areas and the café names in each.
   */
  function RA_showSaved() {
    const storage = safeGetStorage();
    if (!storage) {
      console.log('localStorage is unavailable.');
      return [];
    }

    const entries = readIndex(storage);
    const rows = entries.map((entry) => {
      let cafeNames = '';
      try {
        const parsed = JSON.parse(storage.getItem(entry.key) || '{}');
        cafeNames = Array.isArray(parsed.cafes)
          ? parsed.cafes.map((c) => c.name).join(', ')
          : '';
      } catch (err) {
        cafeNames = '(unreadable)';
      }

      return {
        key: entry.key,
        area: entry.area,
        savedAt: new Date(entry.savedAt).toLocaleString(),
        cafesCount: entry.count,
        cafeNames
      };
    });

    console.table(rows);
    return rows;
  }

  /**
   * Console helper 2: Downloads all saved data as js/saved-cafes.json / ra-saved-cafes.json.
   */
  function RA_exportSaved() {
    const storage = safeGetStorage();
    if (!storage) {
      console.log('localStorage is unavailable.');
      return null;
    }

    const entries = readIndex(storage);
    const areas = {};

    entries.forEach((entry) => {
      if (!entry || !entry.key) return;
      try {
        const raw = storage.getItem(entry.key);
        if (raw) {
          areas[entry.key] = JSON.parse(raw);
        }
      } catch (err) {
        // Skip unreadable entry
      }
    });

    const bundle = {
      exportedAt: Date.now(),
      index: entries,
      areas
    };

    try {
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: 'application/json'
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ra-saved-cafes.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.log('Export failed:', err);
    }

    return bundle;
  }

  global.RA_showSaved = RA_showSaved;
  global.RA_exportSaved = RA_exportSaved;

  RoastAura.storage = {
    makeAreaKey,
    normalizeAreaKey,
    getSavedArea,
    isSavedDataStale,
    saveAreaCafes,
    findSavedCafeById,
    loadBundledSnapshotForArea,
    formatSavedDate
  };
})(window);
