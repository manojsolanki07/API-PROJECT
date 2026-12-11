/**
 * ============================================================================
 * ROAST & AURA — Mood Scoring, Keyword Expansion & Filter Engine (js/scoring.js)
 * ============================================================================
 * Priority 2 Rules:
 *   - One filterState + one applyFilters() pipeline running locally in JS
 *   - AND logic across all active filters; unknown tags excluded when active
 *   - Best Vibe Match scores against ALL selected moods combined; falls back to
 *     nearest when no moods/keywords are selected
 *   - Supports sorting by: Best Vibe Match, Nearest, Name A-Z, Highest Sample Rating
 * ============================================================================
 */

(function (global) {
  'use strict';

  const RoastAura = (global.RoastAura = global.RoastAura || {});
  RoastAura.perf = RoastAura.perf || {};

  const VIBE_CONFIG = {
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

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * Expand typed keywords + selected vibes via Datamuse sequentially (3s timeout).
   */
  async function buildSearchExpansions(keywordText, selectedVibeKeys, externalSignal = null) {
    const t0 = performance.now();
    const typedWords = String(keywordText || '')
      .toLowerCase()
      .split(/[\s,]+/)
      .map((w) => w.replace(/[^a-z0-9]/g, ''))
      .filter((w) => w.length >= 2);

    const keywordGroups = [];
    for (const word of typedWords) {
      const related = await RoastAura.api.getSimilarWords(word, externalSignal);
      keywordGroups.push({
        base: word,
        related
      });
    }

    const vibeGroups = [];
    for (const vibeKey of selectedVibeKeys) {
      const cfg = VIBE_CONFIG[vibeKey];
      if (!cfg) continue;

      const relatedSet = new Set();
      for (const seed of cfg.seeds) {
        const words = await RoastAura.api.getSimilarWords(seed, externalSignal);
        words.forEach((w) => relatedSet.add(w));
      }

      vibeGroups.push({
        key: vibeKey,
        label: cfg.label,
        seeds: cfg.seeds,
        related: Array.from(relatedSet),
        preferredFacilities: cfg.preferredFacilities
      });
    }

    RoastAura.perf.datamuseMs = Number((performance.now() - t0).toFixed(1));
    if (typedWords.length > 0 || selectedVibeKeys.length > 0) {
      console.log(`[Perf] Datamuse expansion: ${RoastAura.perf.datamuseMs} ms`);
    }

    return {
      keywordGroups,
      vibeGroups
    };
  }

  /**
   * Score one café against ALL selected moods + typed keywords.
   * matchScore comes directly from the real accumulated score (no fake base).
   */
  function scoreCafe(cafe, expansions) {
    const text = cafe.searchableText || '';
    let rawScore = 0;
    let maxPossible = 0;
    const reasons = [];
    const matchedVibeLabels = [];

    // 1. Score typed keywords & similar Datamuse terms
    expansions.keywordGroups.forEach((group) => {
      maxPossible += 30;
      const exactRegex = new RegExp(`\\b${escapeRegExp(group.base)}`, 'i');
      if (exactRegex.test(text)) {
        rawScore += 30;
        reasons.push(`Keyword match: "${group.base}" found in café tags/details.`);
        return;
      }

      const matchedRelated = group.related.find((syn) =>
        new RegExp(`\\b${escapeRegExp(syn)}`, 'i').test(text)
      );
      if (matchedRelated) {
        rawScore += 16;
        reasons.push(`Similar keyword: "${group.base}" matched via "${matchedRelated}".`);
      }
    });

    // 2. Score ALL selected vibes combined
    expansions.vibeGroups.forEach((vibe) => {
      let vibeMax = 20;
      let vibePts = 0;
      const vibeNotes = [];

      const matchedSeed = vibe.seeds.find((seed) =>
        new RegExp(`\\b${escapeRegExp(seed)}`, 'i').test(text)
      );
      if (matchedSeed) {
        vibePts += 20;
        vibeNotes.push(`matches "${matchedSeed}"`);
      } else {
        const matchedRel = vibe.related.find((rel) =>
          new RegExp(`\\b${escapeRegExp(rel)}`, 'i').test(text)
        );
        if (matchedRel) {
          vibePts += 12;
          vibeNotes.push(`related term "${matchedRel}"`);
        }
      }

      if (vibe.preferredFacilities.includes('outdoor')) {
        vibeMax += 20;
        if (cafe.flags.outdoor) {
          vibePts += 20;
          vibeNotes.push('outdoor seating');
        }
      }
      if (vibe.preferredFacilities.includes('wifi')) {
        vibeMax += 20;
        if (cafe.flags.wifi) {
          vibePts += 20;
          vibeNotes.push('free Wi-Fi');
        }
      }
      if (vibe.preferredFacilities.includes('pets')) {
        vibeMax += 18;
        if (cafe.flags.pets) {
          vibePts += 18;
          vibeNotes.push('pet-friendly');
        }
      }
      if (vibe.preferredFacilities.includes('bakery')) {
        vibeMax += 16;
        if (cafe.flags.bakery) {
          vibePts += 16;
          vibeNotes.push('bakery/dessert tags');
        }
      }
      if (vibe.preferredFacilities.includes('vegan')) {
        vibeMax += 16;
        if (cafe.flags.vegan) {
          vibePts += 16;
          vibeNotes.push('vegan options');
        }
      }
      if (vibe.preferredFacilities.includes('indoor')) {
        vibeMax += 14;
        if (cafe.flags.indoor) {
          vibePts += 14;
          vibeNotes.push('indoor seating');
        }
      }

      maxPossible += vibeMax;
      if (vibePts > 0) {
        rawScore += vibePts;
        matchedVibeLabels.push(vibe.label);
        reasons.push(`${vibe.label} (+${vibePts} pts): ${vibeNotes.join(', ')}.`);
      }
    });

    const hasSearchIntent =
      expansions.keywordGroups.length > 0 || expansions.vibeGroups.length > 0;

    let matchScore = null;
    if (hasSearchIntent && maxPossible > 0) {
      matchScore = Math.min(100, Math.round((rawScore / maxPossible) * 100));
      if (reasons.length === 0) {
        reasons.push('No direct mood or keyword tags found in OpenStreetMap for this café.');
      }
    } else {
      reasons.push(
        cafe.distanceKm !== null
          ? `Nearest OpenStreetMap café (${cafe.distanceKm.toFixed(1)} km away). Select a mood to score.`
          : 'OpenStreetMap café near your search area. Select a mood to score.'
      );
    }

    return {
      ...cafe,
      hasSearchIntent,
      rawMatchScore: rawScore,
      matchScore,
      matchedVibes: matchedVibeLabels,
      matchReasons: reasons
    };
  }

  /**
   * Single unified filter & sort pipeline running purely locally over loaded cafés.
   * Applies strict AND across all active filters; unlisted data never passes an active filter.
   */
  function applyFilters(cafes, filterState) {
    const filtered = cafes.filter((cafe) => {
      // 1. Budget (real price tag if available, else deterministic Sample tier)
      if (filterState.budget !== 'all' && cafe.priceLevel !== Number(filterState.budget)) {
        return false;
      }

      // 2. Min Rating (real rating if available, else deterministic Sample rating)
      if (filterState.minRating > 0 && cafe.rating < filterState.minRating) {
        return false;
      }

      // 3. Max Distance (Haversine from chosen location; excludes unknown distance)
      if (filterState.maxDistance < 999) {
        if (cafe.distanceKm === null || cafe.distanceKm > filterState.maxDistance) {
          return false;
        }
      }

      // 4. Food Preference (cuisine + diet:* tags)
      if (filterState.food === 'veg' && !cafe.flags.veg) return false;
      if (filterState.food === 'vegan' && !cafe.flags.vegan) return false;
      if (filterState.food === 'bakery' && !cafe.flags.bakery) return false;

      // 5. Seating (Outdoor = outdoor_seating=yes; Indoor = indoor_seating=yes; no guessing)
      if (filterState.seating === 'outdoor' && !cafe.flags.outdoor) return false;
      if (filterState.seating === 'indoor' && !cafe.flags.indoor) return false;

      // 6. Free Wi-Fi (internet_access wlan|yes and fee != yes)
      if (filterState.wifiOnly && !cafe.flags.wifi) return false;

      // 7. Pet-Friendly (dog=yes or pets=yes)
      if (filterState.petsOnly && !cafe.flags.pets) return false;

      return true;
    });

    filtered.sort((a, b) => {
      if (filterState.sortBy === 'distance') {
        return (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999);
      }
      if (filterState.sortBy === 'name') {
        return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
      }
      if (filterState.sortBy === 'rating') {
        if (b.rating !== a.rating) return b.rating - a.rating;
        return (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999);
      }

      // 'score' (Best Vibe Match): rank by real score then distance;
      // if no moods/keywords are selected, fall back to nearest.
      const aHasIntent = Boolean(a.hasSearchIntent);
      const bHasIntent = Boolean(b.hasSearchIntent);
      if (aHasIntent || bHasIntent) {
        const diff = (b.rawMatchScore || 0) - (a.rawMatchScore || 0);
        if (diff !== 0) return diff;
      }
      return (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999);
    });

    return filtered;
  }

  RoastAura.scoring = {
    VIBE_CONFIG,
    buildSearchExpansions,
    scoreCafe,
    applyFilters
  };
})(window);
