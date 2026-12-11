/* ============================================================================
   ROAST & AURA - Mood Scoring, Keyword Expansion & Filters (js/scoring.js)
   ============================================================================
   What this file does:
   - Defines the 9 cafe moods and their seed keywords + preferred facilities.
   - Expands typed keywords and selected moods once per search using Datamuse.
   - Scores every cafe transparently against ALL selected moods and keywords.
   - Filters and sorts the loaded cafe list locally with zero extra API calls.
   ============================================================================ */

window.RoastAura = window.RoastAura || {};
window.RoastAura.perf = window.RoastAura.perf || {};

var VIBE_CONFIG = {
  cozy: {
    label: 'Cozy & Warm',
    seeds: ['cozy', 'warm', 'bakery', 'comfort'],
    preferredFacilities: ['bakery', 'indoor']
  },
  aesthetic: {
    label: 'Aesthetic & Instagrammable',
    seeds: ['aesthetic', 'artisan', 'latte', 'design'],
    preferredFacilities: ['outdoor']
  },
  vintage: {
    label: 'Vintage & Retro',
    seeds: ['vintage', 'retro', 'classic', 'heritage'],
    preferredFacilities: ['indoor']
  },
  minimalist: {
    label: 'Modern & Minimalist',
    seeds: ['minimalist', 'modern', 'espresso', 'specialty'],
    preferredFacilities: ['wifi']
  },
  nature: {
    label: 'Nature & Garden',
    seeds: ['garden', 'nature', 'courtyard', 'patio'],
    preferredFacilities: ['outdoor', 'pets']
  },
  luxury: {
    label: 'Luxury & Premium',
    seeds: ['luxury', 'premium', 'lounge', 'roastery'],
    preferredFacilities: ['outdoor']
  },
  study: {
    label: 'Peaceful & Study-Friendly',
    seeds: ['study', 'quiet', 'peaceful', 'work'],
    preferredFacilities: ['wifi', 'indoor']
  },
  romantic: {
    label: 'Romantic & Relaxing',
    seeds: ['romantic', 'relaxing', 'evening', 'dessert'],
    preferredFacilities: ['outdoor', 'bakery']
  },
  unique: {
    label: 'Unique & Experimental',
    seeds: ['unique', 'experimental', 'craft', 'botanical'],
    preferredFacilities: ['vegan']
  }
};

// Points awarded when a cafe has a real OSM tag that fits a mood
var SCORING_FACILITY_RULES = {
  outdoor: { points: 20, note: 'outdoor seating' },
  wifi: { points: 20, note: 'free Wi-Fi' },
  pets: { points: 18, note: 'pet-friendly' },
  bakery: { points: 16, note: 'bakery/dessert tags' },
  vegan: { points: 16, note: 'vegan options' },
  indoor: { points: 14, note: 'indoor seating' }
};

/* Protects special characters before putting a word inside a RegExp search. */
function scoringEscapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/* Returns true if text contains word starting at a word boundary. */
function scoringContainsWord(text, word) {
  var pattern = new RegExp('\\b' + scoringEscapeRegExp(word), 'i');
  return pattern.test(text);
}

/* Returns the first word from wordList found in text, or null if none match. */
function scoringFindMatchingWord(text, wordList) {
  for (var i = 0; i < wordList.length; i = i + 1) {
    if (scoringContainsWord(text, wordList[i])) {
      return wordList[i];
    }
  }
  return null;
}

/* Splits a typed keyword string into clean lowercase words (2+ chars each). */
function scoringParseKeywordWords(keywordText) {
  var rawParts = String(keywordText || '').toLowerCase().split(/[\s,]+/);
  var cleanWords = [];
  for (var i = 0; i < rawParts.length; i = i + 1) {
    var word = rawParts[i].replace(/[^a-z0-9]/g, '');
    if (word.length >= 2) {
      cleanWords.push(word);
    }
  }
  return cleanWords;
}

/* Expands one mood's seed words using Datamuse (or fallback synonyms). */
async function scoringExpandSingleVibe(vibeKey, externalSignal) {
  var cfg = VIBE_CONFIG[vibeKey];
  if (!cfg) {
    return null;
  }
  var relatedWords = [];
  for (var i = 0; i < cfg.seeds.length; i = i + 1) {
    var words = await window.RoastAura.api.getSimilarWords(cfg.seeds[i], externalSignal);
    for (var j = 0; j < words.length; j = j + 1) {
      if (relatedWords.indexOf(words[j]) === -1) {
        relatedWords.push(words[j]);
      }
    }
  }
  return {
    key: vibeKey,
    label: cfg.label,
    seeds: cfg.seeds,
    related: relatedWords,
    preferredFacilities: cfg.preferredFacilities
  };
}

/*
 * Note on async/await and promises:
 * A Promise is a "promise to give a result later" (while waiting for Datamuse).
 * Marking this function "async" lets us use "await" cleanly in our loops.
 */
/* Expands typed keywords and selected moods once per search via Datamuse. */
async function buildSearchExpansions(keywordText, selectedVibeKeys, externalSignal) {
  var startMs = performance.now();
  var typedWords = scoringParseKeywordWords(keywordText);
  var keywordGroups = [];

  for (var i = 0; i < typedWords.length; i = i + 1) {
    var word = typedWords[i];
    var related = await window.RoastAura.api.getSimilarWords(word, externalSignal);
    keywordGroups.push({ base: word, related: related });
  }

  var vibeGroups = [];
  for (var j = 0; j < selectedVibeKeys.length; j = j + 1) {
    var expandedVibe = await scoringExpandSingleVibe(selectedVibeKeys[j], externalSignal);
    if (expandedVibe) {
      vibeGroups.push(expandedVibe);
    }
  }

  window.RoastAura.perf.datamuseMs = Number((performance.now() - startMs).toFixed(1));
  if (typedWords.length > 0 || selectedVibeKeys.length > 0) {
    console.log('[Perf] Datamuse expansion: ' + window.RoastAura.perf.datamuseMs + ' ms');
  }
  return { keywordGroups: keywordGroups, vibeGroups: vibeGroups };
}

/* Scores typed keywords and Datamuse synonyms against one cafe's text. */
function scoringEvaluateKeywords(text, keywordGroups, reasons) {
  var earned = 0;
  var maxPossible = 0;

  for (var i = 0; i < keywordGroups.length; i = i + 1) {
    var group = keywordGroups[i];
    maxPossible = maxPossible + 30;
    if (scoringContainsWord(text, group.base)) {
      earned = earned + 30;
      reasons.push('Keyword match: "' + group.base + '" found in cafe tags/details.');
    } else {
      var matchedRelated = scoringFindMatchingWord(text, group.related);
      if (matchedRelated) {
        earned = earned + 16;
        reasons.push('Similar keyword: "' + group.base + '" matched via "' + matchedRelated + '".');
      }
    }
  }
  return { earned: earned, maxPossible: maxPossible };
}

/* Adds facility bonus points for one mood using real OSM flags. */
function scoringScoreVibeFacilities(cafe, preferredFacilities, vibeNotes) {
  var earned = 0;
  var maxPossible = 0;

  for (var i = 0; i < preferredFacilities.length; i = i + 1) {
    var key = preferredFacilities[i];
    var rule = SCORING_FACILITY_RULES[key];
    if (!rule) {
      continue;
    }
    maxPossible = maxPossible + rule.points;
    if (cafe.flags && cafe.flags[key]) {
      earned = earned + rule.points;
      vibeNotes.push(rule.note);
    }
  }
  return { earned: earned, maxPossible: maxPossible };
}

/* Scores one selected mood against cafe text and real OSM facilities. */
function scoringEvaluateSingleVibe(cafe, text, vibe, reasons, matchedVibeLabels) {
  var vibePts = 0;
  var vibeMax = 20;
  var vibeNotes = [];

  var matchedSeed = scoringFindMatchingWord(text, vibe.seeds);
  if (matchedSeed) {
    vibePts = vibePts + 20;
    vibeNotes.push('matches "' + matchedSeed + '"');
  } else {
    var matchedRel = scoringFindMatchingWord(text, vibe.related);
    if (matchedRel) {
      vibePts = vibePts + 12;
      vibeNotes.push('related term "' + matchedRel + '"');
    }
  }

  var facilityScore = scoringScoreVibeFacilities(cafe, vibe.preferredFacilities, vibeNotes);
  vibePts = vibePts + facilityScore.earned;
  vibeMax = vibeMax + facilityScore.maxPossible;

  if (vibePts > 0) {
    matchedVibeLabels.push(vibe.label);
    reasons.push(vibe.label + ' (+' + vibePts + ' pts): ' + vibeNotes.join(', ') + '.');
  }
  return { earned: vibePts, maxPossible: vibeMax };
}

/* Copies one cafe object and attaches score fields without using spread syntax. */
function scoringCopyCafeWithResult(cafe, hasSearchIntent, rawScore, matchScore, matchedVibes, reasons) {
  var copy = {};
  var keys = Object.keys(cafe);
  for (var i = 0; i < keys.length; i = i + 1) {
    copy[keys[i]] = cafe[keys[i]];
  }
  copy.hasSearchIntent = hasSearchIntent;
  copy.rawMatchScore = rawScore;
  copy.matchScore = matchScore;
  copy.matchedVibes = matchedVibes;
  copy.matchReasons = reasons;
  return copy;
}

/* Scores one cafe against ALL selected moods and optional typed keywords. */
function scoreCafe(cafe, expansions) {
  var text = cafe.searchableText || '';
  var reasons = [];
  var matchedVibeLabels = [];
  var kwResult = scoringEvaluateKeywords(text, expansions.keywordGroups, reasons);
  var rawScore = kwResult.earned;
  var maxPossible = kwResult.maxPossible;

  for (var i = 0; i < expansions.vibeGroups.length; i = i + 1) {
    var vibeRes = scoringEvaluateSingleVibe(cafe, text, expansions.vibeGroups[i], reasons, matchedVibeLabels);
    rawScore = rawScore + vibeRes.earned;
    maxPossible = maxPossible + vibeRes.maxPossible;
  }

  var hasSearchIntent = expansions.keywordGroups.length > 0 || expansions.vibeGroups.length > 0;
  var matchScore = null;
  if (hasSearchIntent && maxPossible > 0) {
    matchScore = Math.min(100, Math.round((rawScore / maxPossible) * 100));
    if (reasons.length === 0) {
      reasons.push('No direct mood or keyword tags found in OpenStreetMap for this cafe.');
    }
  } else {
    var distNote = cafe.distanceKm !== null
      ? 'Nearest OpenStreetMap cafe (' + cafe.distanceKm.toFixed(1) + ' km away). Select a mood to score.'
      : 'OpenStreetMap cafe near your search area. Select a mood to score.';
    reasons.push(distNote);
  }

  return scoringCopyCafeWithResult(cafe, hasSearchIntent, rawScore, matchScore, matchedVibeLabels, reasons);
}

/* Checks food preference and seating filters strictly (no guessing). */
function scoringMatchesFoodAndSeating(cafe, filterState) {
  if (filterState.food === 'veg' && !cafe.flags.veg) return false;
  if (filterState.food === 'vegan' && !cafe.flags.vegan) return false;
  if (filterState.food === 'bakery' && !cafe.flags.bakery) return false;
  if (filterState.seating === 'outdoor' && !cafe.flags.outdoor) return false;
  if (filterState.seating === 'indoor' && !cafe.flags.indoor) return false;
  return true;
}

/* Returns true only if cafe passes ALL active filters (AND logic). */
function scoringMatchesAllFilters(cafe, filterState) {
  if (filterState.budget !== 'all' && cafe.priceLevel !== Number(filterState.budget)) {
    return false;
  }
  if (filterState.minRating > 0 && cafe.rating < filterState.minRating) {
    return false;
  }
  if (filterState.maxDistance < 999) {
    if (cafe.distanceKm === null || cafe.distanceKm > filterState.maxDistance) {
      return false;
    }
  }
  if (!scoringMatchesFoodAndSeating(cafe, filterState)) {
    return false;
  }
  if (filterState.wifiOnly && !cafe.flags.wifi) {
    return false;
  }
  if (filterState.petsOnly && !cafe.flags.pets) {
    return false;
  }
  return true;
}

/* Named sort helper: nearest distance comes first. */
function scoringCompareByDistance(cafeA, cafeB) {
  var distA = cafeA.distanceKm !== null && cafeA.distanceKm !== undefined ? cafeA.distanceKm : 99999;
  var distB = cafeB.distanceKm !== null && cafeB.distanceKm !== undefined ? cafeB.distanceKm : 99999;
  return distA - distB;
}

/* Named sort helper: alphabetical Name A-Z. */
function scoringCompareByName(cafeA, cafeB) {
  var nameA = cafeA.name || '';
  var nameB = cafeB.name || '';
  return nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
}

/* Named sort helper: highest rating first, then nearest. */
function scoringCompareByRating(cafeA, cafeB) {
  if (cafeB.rating !== cafeA.rating) {
    return cafeB.rating - cafeA.rating;
  }
  return scoringCompareByDistance(cafeA, cafeB);
}

/* Named sort helper: best mood score first, or nearest when no mood selected. */
function scoringCompareByScore(cafeA, cafeB) {
  if (cafeA.hasSearchIntent || cafeB.hasSearchIntent) {
    var diff = (cafeB.rawMatchScore || 0) - (cafeA.rawMatchScore || 0);
    if (diff !== 0) {
      return diff;
    }
  }
  return scoringCompareByDistance(cafeA, cafeB);
}

/* Runs all filters and chosen sort order locally over already-loaded cafes. */
function applyFilters(cafeList, filterState) {
  var filtered = [];
  for (var i = 0; i < cafeList.length; i = i + 1) {
    if (scoringMatchesAllFilters(cafeList[i], filterState)) {
      filtered.push(cafeList[i]);
    }
  }

  if (filterState.sortBy === 'distance') {
    filtered.sort(scoringCompareByDistance);
  } else if (filterState.sortBy === 'name') {
    filtered.sort(scoringCompareByName);
  } else if (filterState.sortBy === 'rating') {
    filtered.sort(scoringCompareByRating);
  } else {
    filtered.sort(scoringCompareByScore);
  }

  return filtered;
}

window.RoastAura.scoring = {
  VIBE_CONFIG: VIBE_CONFIG,
  buildSearchExpansions: buildSearchExpansions,
  scoreCafe: scoreCafe,
  applyFilters: applyFilters
};
