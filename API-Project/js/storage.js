/* ============================================================================
   ROAST & AURA - Saved Data Cache & Snapshot Loader (js/storage.js)
   ============================================================================
   What this file does:
   - Saves real OpenStreetMap cafes in the browser's localStorage so repeat
     searches load instantly and still work if the map server is busy.
   - Tracks all saved areas in one index key ("ra_index") and keeps total
     storage under about 4 MB by deleting the oldest saved area first.
   - Provides RA_showSaved() and RA_exportSaved() for the browser console.

   Note on localStorage:
   localStorage is small storage inside the browser that stays saved even
   after you close the tab. It can only store plain text strings, so we use
   JSON.stringify(object) when saving and JSON.parse(text) when reading back.
   ============================================================================ */

window.RoastAura = window.RoastAura || {};

var STORAGE_INDEX_KEY = 'ra_index';
var STORAGE_KEY_PREFIX = 'ra_cafes_';
var STORAGE_MAX_BYTES = 4 * 1024 * 1024; // About 4 MB limit
var STORAGE_STALE_MS = 6 * 60 * 60 * 1000; // 6 hours in milliseconds

/* Turns an area name like "Adajan, Surat" into a clean key part like "adajan". */
function normalizeAreaKey(areaText) {
  var text = String(areaText || 'surat').toLowerCase();
  text = text.replace(/,\s*surat,\s*gujarat/gi, '');
  text = text.replace(/[^a-z0-9]+/g, '_');
  text = text.replace(/^_+|_+$/g, '');
  if (!text) {
    return 'surat';
  }
  return text;
}

/* Builds the full localStorage key, for example "ra_cafes_adajan_5000". */
function makeAreaKey(areaText, radiusMeters) {
  var radius = radiusMeters || 5000;
  return STORAGE_KEY_PREFIX + normalizeAreaKey(areaText) + '_' + radius;
}

/* Estimates how many bytes a text string takes inside localStorage. */
function storageGetByteSize(text) {
  if (!text) {
    return 0;
  }
  return text.length * 2;
}

/*
 * Note on try/catch:
 * try/catch runs code inside "try", and if something breaks (for example when
 * a browser blocks storage in private mode), it jumps to "catch" instead of
 * crashing the whole page.
 */
/* Safely returns window.localStorage, or null if the browser blocks it. */
function storageGetBrowserStore() {
  try {
    var testKey = '__ra_test__';
    window.localStorage.setItem(testKey, '1');
    window.localStorage.removeItem(testKey);
    return window.localStorage;
  } catch (error) {
    return null;
  }
}

/* Reads the ra_index array of saved areas from localStorage. */
function storageReadIndex(storage) {
  if (!storage) {
    return [];
  }
  try {
    var rawText = storage.getItem(STORAGE_INDEX_KEY);
    if (!rawText) {
      return [];
    }
    var parsed = JSON.parse(rawText);
    if (Array.isArray(parsed)) {
      return parsed;
    }
    return [];
  } catch (error) {
    return [];
  }
}

/* Writes the updated ra_index array back into localStorage. */
function storageWriteIndex(storage, entries) {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(STORAGE_INDEX_KEY, JSON.stringify(entries));
  } catch (error) {
    // Ignore storage quota or privacy errors
  }
}

/* Adds up the byte size of all Roast & Aura keys stored in localStorage. */
function storageGetTotalBytes(storage) {
  if (!storage) {
    return 0;
  }
  var totalBytes = 0;
  try {
    for (var i = 0; i < storage.length; i = i + 1) {
      var key = storage.key(i);
      if (key === STORAGE_INDEX_KEY || (key && key.indexOf(STORAGE_KEY_PREFIX) === 0)) {
        var value = storage.getItem(key) || '';
        totalBytes = totalBytes + storageGetByteSize(key) + storageGetByteSize(value);
      }
    }
  } catch (error) {
    return totalBytes;
  }
  return totalBytes;
}

/* Named sort helper: puts the oldest savedAt timestamp first. */
function storageCompareByOldest(entryA, entryB) {
  var timeA = entryA && entryA.savedAt ? entryA.savedAt : 0;
  var timeB = entryB && entryB.savedAt ? entryB.savedAt : 0;
  return timeA - timeB;
}

/* Deletes the oldest saved area (except excludeKey) to free up space. */
function storageEvictOldestArea(storage, excludeKey) {
  var allEntries = storageReadIndex(storage);
  var candidates = [];

  for (var i = 0; i < allEntries.length; i = i + 1) {
    var item = allEntries[i];
    if (item && item.key !== excludeKey) {
      candidates.push(item);
    }
  }

  if (candidates.length === 0) {
    return false;
  }

  candidates.sort(storageCompareByOldest);
  var oldestKey = candidates[0].key;

  try {
    storage.removeItem(oldestKey);
  } catch (error) {
    // Ignore remove errors
  }

  var remaining = [];
  for (var j = 0; j < allEntries.length; j = j + 1) {
    if (allEntries[j] && allEntries[j].key !== oldestKey) {
      remaining.push(allEntries[j]);
    }
  }
  storageWriteIndex(storage, remaining);
  return true;
}

/* Reads and parses one saved area record from localStorage safely. */
function storageReadEntry(storage, key) {
  try {
    var rawText = storage.getItem(key);
    if (!rawText) {
      return null;
    }
    var parsed = JSON.parse(rawText);
    if (parsed && Array.isArray(parsed.cafes) && parsed.cafes.length > 0) {
      parsed.key = key;
      return parsed;
    }
    return null;
  } catch (error) {
    return null;
  }
}

/* Checks whether two normalized area names match each other. */
function storageAreasMatch(normA, normB) {
  if (!normA || !normB) {
    return false;
  }
  if (normA === normB) {
    return true;
  }
  return normA.indexOf(normB) !== -1 || normB.indexOf(normA) !== -1;
}

/* Finds and returns saved cafe data for an area from localStorage, or null. */
function getSavedArea(areaText, radiusMeters) {
  var storage = storageGetBrowserStore();
  if (!storage) {
    return null;
  }

  var radius = radiusMeters || 5000;
  var exactKey = makeAreaKey(areaText, radius);
  var keysToTry = [exactKey];
  var normInput = normalizeAreaKey(areaText);
  var indexEntries = storageReadIndex(storage);

  for (var i = 0; i < indexEntries.length; i = i + 1) {
    var entry = indexEntries[i];
    if (!entry || !entry.key) {
      continue;
    }
    var entryNorm = normalizeAreaKey(entry.area);
    if (storageAreasMatch(entryNorm, normInput) && keysToTry.indexOf(entry.key) === -1) {
      keysToTry.push(entry.key);
    }
  }

  for (var j = 0; j < keysToTry.length; j = j + 1) {
    var found = storageReadEntry(storage, keysToTry[j]);
    if (found) {
      return found;
    }
  }
  return null;
}

/* Returns true if saved data is missing or older than 6 hours. */
function isSavedDataStale(savedEntry) {
  if (!savedEntry || !savedEntry.savedAt) {
    return true;
  }
  var ageMs = Date.now() - savedEntry.savedAt;
  return ageMs > STORAGE_STALE_MS;
}

/* Returns true if any cafe in cafeList is built-in sample fallback data. */
function storageHasSampleCafe(cafeList) {
  for (var i = 0; i < cafeList.length; i = i + 1) {
    if (cafeList[i] && cafeList[i].isSampleData) {
      return true;
    }
  }
  return false;
}

/* Deletes oldest areas until adding newBytes fits inside the ~4 MB cap. */
function storageMakeSpaceForBytes(storage, newBytes, excludeKey) {
  var guard = 0;
  while (storageGetTotalBytes(storage) + newBytes > STORAGE_MAX_BYTES && guard < 25) {
    var removed = storageEvictOldestArea(storage, excludeKey);
    if (!removed) {
      break;
    }
    guard = guard + 1;
  }
}

/* Adds or replaces one summary item inside ra_index. */
function storageUpdateIndexEntry(storage, newEntry) {
  var oldEntries = storageReadIndex(storage);
  var nextEntries = [];

  for (var i = 0; i < oldEntries.length; i = i + 1) {
    if (oldEntries[i] && oldEntries[i].key !== newEntry.key) {
      nextEntries.push(oldEntries[i]);
    }
  }
  nextEntries.push(newEntry);
  storageWriteIndex(storage, nextEntries);
}

/* Saves real cafes for an area into localStorage; never saves empty or sample data. */
function saveAreaCafes(saveInput) {
  if (!saveInput || !Array.isArray(saveInput.cafes) || saveInput.cafes.length === 0) {
    return false;
  }
  if (storageHasSampleCafe(saveInput.cafes)) {
    return false;
  }

  var storage = storageGetBrowserStore();
  if (!storage) {
    return false;
  }

  var radius = saveInput.radius || 5000;
  var key = makeAreaKey(saveInput.area, radius);
  var savedObject = {
    savedAt: Date.now(),
    area: saveInput.area,
    lat: saveInput.lat,
    lon: saveInput.lon,
    cafes: saveInput.cafes
  };

  var serialized = JSON.stringify(savedObject);
  var entryBytes = storageGetByteSize(key) + storageGetByteSize(serialized);
  if (entryBytes > STORAGE_MAX_BYTES) {
    return false;
  }

  storageMakeSpaceForBytes(storage, entryBytes, key);

  for (var attempt = 0; attempt < 6; attempt = attempt + 1) {
    try {
      storage.setItem(key, serialized);
      storageUpdateIndexEntry(storage, {
        key: key,
        area: saveInput.area,
        radius: radius,
        savedAt: savedObject.savedAt,
        count: saveInput.cafes.length
      });
      return true;
    } catch (error) {
      if (!storageEvictOldestArea(storage, key)) {
        return false;
      }
    }
  }
  return false;
}

/* Searches all saved areas in localStorage to find one cafe by its id (used on cafe.html). */
function findSavedCafeById(cafeId) {
  if (!cafeId) {
    return null;
  }
  var storage = storageGetBrowserStore();
  if (!storage) {
    return null;
  }

  var entries = storageReadIndex(storage);
  for (var i = 0; i < entries.length; i = i + 1) {
    var entry = entries[i];
    if (!entry || !entry.key) {
      continue;
    }
    var savedArea = storageReadEntry(storage, entry.key);
    if (!savedArea) {
      continue;
    }
    for (var j = 0; j < savedArea.cafes.length; j = j + 1) {
      var cafe = savedArea.cafes[j];
      if (cafe && cafe.id === cafeId) {
        return {
          cafe: cafe,
          locationLabel: savedArea.area || entry.area || 'Saved area',
          savedAt: savedArea.savedAt || entry.savedAt
        };
      }
    }
  }
  return null;
}

/* Searches a parsed snapshot object for a matching area name. */
function storageFindSnapshotMatch(areasObj, areaText) {
  var normTarget = normalizeAreaKey(areaText);
  var keys = Object.keys(areasObj);

  for (var i = 0; i < keys.length; i = i + 1) {
    var key = keys[i];
    var value = areasObj[key];
    if (!value || !Array.isArray(value.cafes) || value.cafes.length === 0) {
      continue;
    }
    var normArea = normalizeAreaKey(value.area || key);
    if (storageAreasMatch(normArea, normTarget)) {
      return {
        key: key,
        savedAt: value.savedAt,
        area: value.area,
        lat: value.lat,
        lon: value.lon,
        cafes: value.cafes
      };
    }
  }
  return null;
}

/*
 * Note on async/await and promises:
 * A Promise is a "promise to give a result later" (for example when loading a file
 * over the network). Marking a function "async" lets us write "await" so JavaScript
 * pauses that function cleanly until the Promise finishes.
 */
/* Loads js/saved-cafes.json only when live API and localStorage both have nothing. */
async function loadBundledSnapshotForArea(areaText) {
  if (window.location && window.location.protocol === 'file:') {
    return null;
  }

  try {
    var response = await fetch('js/saved-cafes.json');
    if (!response.ok) {
      return null;
    }
    var rawText = await response.text();
    if (rawText.trim().indexOf('<') === 0) {
      return null;
    }
    var snapshot = JSON.parse(rawText);
    var areasObj = snapshot && snapshot.areas ? snapshot.areas : {};
    return storageFindSnapshotMatch(areasObj, areaText);
  } catch (error) {
    // Missing snapshot file or offline: ignore silently
    return null;
  }
}

/* Converts a timestamp in milliseconds into a short readable date string. */
function formatSavedDate(timestampMs) {
  if (!timestampMs) {
    return 'earlier';
  }
  try {
    return new Date(timestampMs).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  } catch (error) {
    return 'earlier';
  }
}

/* Helper: reads cafe names inside one saved area as a comma-separated string. */
function storageGetCafeNamesText(storage, key) {
  var savedArea = storageReadEntry(storage, key);
  if (!savedArea) {
    return '';
  }
  var names = [];
  for (var i = 0; i < savedArea.cafes.length; i = i + 1) {
    names.push(savedArea.cafes[i].name);
  }
  return names.join(', ');
}

/* Console helper: prints a table of all saved areas and the cafe names inside each. */
function RA_showSaved() {
  var storage = storageGetBrowserStore();
  if (!storage) {
    console.log('localStorage is unavailable.');
    return [];
  }

  var entries = storageReadIndex(storage);
  var rows = [];

  for (var i = 0; i < entries.length; i = i + 1) {
    var entry = entries[i];
    rows.push({
      key: entry.key,
      area: entry.area,
      savedAt: new Date(entry.savedAt).toLocaleString(),
      cafesCount: entry.count,
      cafeNames: storageGetCafeNamesText(storage, entry.key)
    });
  }

  console.table(rows);
  return rows;
}

/* Helper: builds one combined object of all saved areas for JSON export. */
function storageBuildExportBundle(storage, entries) {
  var areas = {};
  for (var i = 0; i < entries.length; i = i + 1) {
    var entry = entries[i];
    if (!entry || !entry.key) {
      continue;
    }
    try {
      var rawText = storage.getItem(entry.key);
      if (rawText) {
        areas[entry.key] = JSON.parse(rawText);
      }
    } catch (error) {
      // Skip unreadable entry
    }
  }

  return {
    exportedAt: Date.now(),
    index: entries,
    areas: areas
  };
}

/* Console helper: downloads all saved cafe data as ra-saved-cafes.json. */
function RA_exportSaved() {
  var storage = storageGetBrowserStore();
  if (!storage) {
    console.log('localStorage is unavailable.');
    return null;
  }

  var entries = storageReadIndex(storage);
  var bundle = storageBuildExportBundle(storage, entries);

  try {
    var blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    var downloadUrl = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = downloadUrl;
    link.download = 'ra-saved-cafes.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(downloadUrl);
  } catch (error) {
    console.log('Export failed:', error);
  }

  return bundle;
}

window.RA_showSaved = RA_showSaved;
window.RA_exportSaved = RA_exportSaved;

window.RoastAura.storage = {
  makeAreaKey: makeAreaKey,
  normalizeAreaKey: normalizeAreaKey,
  getSavedArea: getSavedArea,
  isSavedDataStale: isSavedDataStale,
  saveAreaCafes: saveAreaCafes,
  findSavedCafeById: findSavedCafeById,
  loadBundledSnapshotForArea: loadBundledSnapshotForArea,
  formatSavedDate: formatSavedDate
};
