/**
 * Timezone & overlap utilities powered by native Intl.DateTimeFormat.
 * Uses IANA timezone identifiers exclusively (no hard-coded UTC offsets).
 */
const TimezoneUtils = (() => {
  const SLOT_MINUTES = 15;
  const MS_PER_MINUTE = 60 * 1000;
  const MS_PER_SLOT = SLOT_MINUTES * MS_PER_MINUTE;

  const FALLBACK_TIMEZONES = [
    "UTC",
    "Asia/Karachi",
    "Asia/Dubai",
    "Asia/Kolkata",
    "Asia/Dhaka",
    "Asia/Kathmandu",
    "Asia/Riyadh",
    "Asia/Singapore",
    "Asia/Tokyo",
    "Asia/Shanghai",
    "Australia/Sydney",
    "Europe/London",
    "Europe/Berlin",
    "Europe/Paris",
    "Europe/Istanbul",
    "Africa/Cairo",
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "America/Toronto",
    "America/Sao_Paulo",
    "Pacific/Auckland",
  ];

  const FALLBACK_COUNTRY_NAMES = {
    XK: "Kosovo",
  };

  // Common informal abbreviations/aliases that differ from GeoNames names.
  const SEARCH_ALIASES = {
    nyc: "New York",
    la: "Los Angeles",
    sf: "San Francisco",
    dc: "Washington",
    bengaluru: "Bengaluru",
    bangalore: "Bengaluru",
    bombay: "Mumbai",
    calcutta: "Kolkata",
    uk: "United Kingdom",
    usa: "United States",
    uae: "United Arab Emirates",
    ksa: "Saudi Arabia",
  };

  const DEFAULT_QUICK_CITIES = [
    ["London", "GB", "Europe/London"],
    ["New York", "US", "America/New_York"],
    ["Karachi", "PK", "Asia/Karachi"],
    ["Dubai", "AE", "Asia/Dubai"],
    ["Mumbai", "IN", "Asia/Kolkata"],
    ["Tokyo", "JP", "Asia/Tokyo"],
    ["Sydney", "AU", "Australia/Sydney"],
    ["Berlin", "DE", "Europe/Berlin"],
  ];

  let cachedZones = null;
  let cachedRegionDisplay = null;
  let cachedCountryNames = null;
  let cachedCityIndex = null;

  function getSupportedTimeZones() {
    if (cachedZones) return cachedZones;
    if (typeof Intl.supportedValuesOf === "function") {
      try {
        cachedZones = Intl.supportedValuesOf("timeZone");
        if (!cachedZones.includes("UTC")) cachedZones = ["UTC", ...cachedZones];
        return cachedZones;
      } catch {
        // Fallback below if browser throws.
      }
    }
    cachedZones = [...FALLBACK_TIMEZONES];
    return cachedZones;
  }

  function isValidTimeZone(timeZone) {
    if (!timeZone || typeof timeZone !== "string") return false;
    try {
      new Intl.DateTimeFormat("en-US", { timeZone });
      return true;
    } catch {
      return false;
    }
  }

  function getBrowserTimeZone() {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimeZone(detected) ? detected : "UTC";
  }

  function formatCityLabel(timeZone) {
    if (timeZone === "UTC") return "UTC";
    const lastSegment = timeZone.split("/").pop() || timeZone;
    return lastSegment.replace(/_/g, " ");
  }

  function foldText(value) {
    return (value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function getCountryName(countryCode) {
    if (!countryCode) return "";
    const upper = countryCode.toUpperCase();
    if (!cachedCountryNames) cachedCountryNames = new Map();
    if (cachedCountryNames.has(upper)) return cachedCountryNames.get(upper);

    let resolved = FALLBACK_COUNTRY_NAMES[upper] || upper;
    if (!cachedRegionDisplay && typeof Intl.DisplayNames === "function") {
      try {
        cachedRegionDisplay = new Intl.DisplayNames(["en"], { type: "region" });
      } catch {
        cachedRegionDisplay = null;
      }
    }
    if (cachedRegionDisplay) {
      try {
        const display = cachedRegionDisplay.of(upper);
        if (display && display !== upper) resolved = display;
      } catch {
        // Keep fallback.
      }
    }

    cachedCountryNames.set(upper, resolved);
    return resolved;
  }

  function formatCityLocation(city) {
    const parts = [city.label];
    if (city.region && foldText(city.region) !== foldText(city.label)) {
      parts.push(city.region);
    }
    if (city.country && foldText(city.country) !== foldText(city.label)) {
      parts.push(city.country);
    } else if (city.country && parts.length === 1) {
      parts.push(city.country);
    }
    return parts.join(", ");
  }

  let cachedDefaultSuggestions = null;

  function getCityIndex() {
    if (cachedCityIndex) return cachedCityIndex;

    const entries = [];
    const countriesSet = new Set();
    const zonesSet = new Set(getSupportedTimeZones());

    if (
      typeof WORLD_CITIES !== "undefined" &&
      typeof WORLD_REGIONS !== "undefined" &&
      typeof WORLD_TIMEZONES !== "undefined" &&
      Array.isArray(WORLD_CITIES)
    ) {
      // Validate each unique IANA zone ONCE (356 checks instead of 34,190!).
      const validZones = WORLD_TIMEZONES.map((tz) => Boolean(tz && isValidTimeZone(tz)));
      const zoneLower = WORLD_TIMEZONES.map((tz) => (tz || "").toLowerCase());
      const zoneSpaced = zoneLower.map((z) => z.replace(/[/_]/g, " "));
      const regionFolded = WORLD_REGIONS.map((r) => foldText(r));
      const countryFoldCache = new Map();

      for (let i = 0; i < WORLD_CITIES.length; i += 1) {
        const tuple = WORLD_CITIES[i];
        const label = tuple[0];
        const regionIdx = tuple[1];
        const countryCode = tuple[2];
        const tzIdx = tuple[3];
        if (!label || !validZones[tzIdx]) continue;

        const timeZone = WORLD_TIMEZONES[tzIdx];
        const region = regionIdx >= 0 ? WORLD_REGIONS[regionIdx] || "" : "";
        const country = getCountryName(countryCode);
        countriesSet.add(countryCode);
        zonesSet.add(timeZone);

        let countryFold = countryFoldCache.get(countryCode);
        if (countryFold === undefined) {
          countryFold = foldText(country);
          countryFoldCache.set(countryCode, countryFold);
        }

        const labelFold = foldText(label);
        const regionFold = regionIdx >= 0 ? regionFolded[regionIdx] : "";
        const tzFold = zoneLower[tzIdx];
        const searchBlob = `${labelFold} ${regionFold} ${countryFold} ${countryCode.toLowerCase()} ${zoneSpaced[tzIdx]} ${tzFold}`;

        entries.push({
          kind: "city",
          label,
          region,
          countryCode,
          country,
          timeZone,
          labelFold,
          regionFold,
          countryFold,
          tzFold,
          searchBlob,
          rankOrder: i,
        });
      }
    }

    cachedCityIndex = {
      entries,
      cityCount: entries.length,
      countryCount: countriesSet.size,
      zoneCount: zonesSet.size,
    };
    return cachedCityIndex;
  }

  function warmSearchIndex() {
    getCityIndex();
    getDefaultSuggestions();
  }

  function getGlobalDatasetStats() {
    const idx = getCityIndex();
    return {
      cityCount: idx.cityCount,
      countryCount: idx.countryCount,
      zoneCount: idx.zoneCount,
    };
  }

  function getDefaultSuggestions() {
    if (cachedDefaultSuggestions) return cachedDefaultSuggestions;
    const { entries } = getCityIndex();
    if (entries.length === 0) {
      cachedDefaultSuggestions = getSupportedTimeZones().slice(0, 8).map((tz) => ({
        kind: "zone",
        label: formatCityLabel(tz),
        region: "",
        countryCode: "",
        country: "IANA Time Zone",
        displayName: formatCityLabel(tz),
        timeZone: tz,
      }));
      return cachedDefaultSuggestions;
    }

    const wanted = new Map();
    DEFAULT_QUICK_CITIES.forEach(([name, cc, tz], idx) => {
      wanted.set(`${foldText(name)}|${cc}|${tz}`, idx);
    });
    const found = new Array(DEFAULT_QUICK_CITIES.length).fill(null);
    let remaining = DEFAULT_QUICK_CITIES.length;

    // Single pass through entries instead of 8 separate scans.
    for (let i = 0; i < entries.length && remaining > 0; i += 1) {
      const e = entries[i];
      const slot = wanted.get(`${e.labelFold}|${e.countryCode}|${e.timeZone}`);
      if (slot !== undefined && found[slot] === null) {
        found[slot] = {
          kind: "city",
          label: e.label,
          region: e.region,
          countryCode: e.countryCode,
          country: e.country,
          displayName: formatCityLocation(e),
          timeZone: e.timeZone,
        };
        remaining -= 1;
      }
    }
    cachedDefaultSuggestions = found.filter(Boolean);
    return cachedDefaultSuggestions;
  }

  function searchCitiesAndZones(rawQuery, limit = 12) {
    const trimmed = (rawQuery || "").trim();
    if (!trimmed) return getDefaultSuggestions();

    const expanded = SEARCH_ALIASES[foldText(trimmed)] || trimmed;
    const queryFold = foldText(expanded);
    const tokens = queryFold.split(/[\s,]+/).filter(Boolean);
    if (tokens.length === 0) return getDefaultSuggestions();

    const { entries } = getCityIndex();
    const isZoneLike = trimmed.includes("/") || queryFold === "utc" || queryFold.startsWith("etc/");
    const ranked = [];

    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      let tier = -1;

      if (entry.labelFold === queryFold) {
        tier = 0;
      } else if (entry.labelFold.startsWith(queryFold)) {
        tier = 1;
      } else if (tokens.length > 1) {
        let allMatch = true;
        for (let t = 0; t < tokens.length; t += 1) {
          if (!entry.searchBlob.includes(tokens[t])) {
            allMatch = false;
            break;
          }
        }
        if (allMatch) {
          if (entry.labelFold.startsWith(tokens[0])) {
            tier = 2;
          } else if (entry.labelFold.includes(tokens[0])) {
            tier = 3;
          } else {
            tier = 4;
          }
        }
      } else if (entry.labelFold.includes(queryFold)) {
        tier = 3;
      } else if (
        entry.countryFold.startsWith(queryFold) ||
        entry.regionFold.startsWith(queryFold) ||
        entry.tzFold.includes(queryFold)
      ) {
        tier = 4;
      } else if (entry.searchBlob.includes(queryFold)) {
        tier = 5;
      }

      if (tier >= 0) {
        ranked.push({ tier, order: entry.rankOrder, entry });
      }
    }

    ranked.sort((a, b) => a.tier - b.tier || a.order - b.order);

    const results = [];
    const seenKeys = new Set();

    // If user typed an explicit IANA zone identifier, surface it right at the top.
    const zones = getSupportedTimeZones();
    const exactZone = zones.find((z) => z.toLowerCase() === trimmed.toLowerCase());
    const directZone = exactZone || (isZoneLike && isValidTimeZone(trimmed) ? trimmed : null);
    if (directZone) {
      const zObj = {
        kind: "zone",
        label: formatCityLabel(directZone),
        region: "",
        countryCode: "",
        country: "IANA Time Zone",
        displayName: directZone,
        timeZone: directZone,
      };
      results.push(zObj);
      seenKeys.add(`zone|${directZone}`);
    }

    for (let i = 0; i < ranked.length && results.length < limit; i += 1) {
      const e = ranked[i].entry;
      const displayName = formatCityLocation(e);
      const key = `${displayName}|${e.timeZone}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      results.push({
        kind: "city",
        label: e.label,
        region: e.region,
        countryCode: e.countryCode,
        country: e.country,
        displayName,
        timeZone: e.timeZone,
      });
    }

    // Add matching raw IANA time zones if query looks like a zone or few city results matched.
    if (isZoneLike || results.length < limit) {
      for (const tz of zones) {
        if (results.length >= limit) break;
        const tzLow = tz.toLowerCase();
        if (tzLow.includes(queryFold) || tokens.every((tok) => tzLow.replace(/[/_]/g, " ").includes(tok))) {
          const key = `zone|${tz}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          if (isZoneLike || results.length < 4 || tzLow.includes("/" + queryFold)) {
            results.push({
              kind: "zone",
              label: formatCityLabel(tz),
              region: "",
              countryCode: "",
              country: "IANA Time Zone",
              displayName: tz,
              timeZone: tz,
            });
          }
        }
      }
    }

    return results;
  }

  function resolveCitySelection(rawInput) {
    const trimmed = (rawInput || "").trim();
    if (!trimmed) return { match: null, ambiguous: false, matches: [] };

    // 1. Direct IANA identifier (e.g. "America/New_York", "europe/london", "UTC")
    const zones = getSupportedTimeZones();
    const exactZone = zones.find((z) => z.toLowerCase() === trimmed.toLowerCase());
    if (exactZone) {
      return {
        match: {
          kind: "zone",
          label: formatCityLabel(exactZone),
          region: "",
          countryCode: "",
          country: "IANA Time Zone",
          displayName: exactZone,
          timeZone: exactZone,
        },
        ambiguous: false,
        matches: [],
      };
    }

    if (trimmed.includes("/") && isValidTimeZone(trimmed)) {
      return {
        match: {
          kind: "zone",
          label: formatCityLabel(trimmed),
          region: "",
          countryCode: "",
          country: "IANA Time Zone",
          displayName: trimmed,
          timeZone: trimmed,
        },
        ambiguous: false,
        matches: [],
      };
    }

    // 2. Formatted suggestion string with "(Region/City)" or "— Region/City"
    const dashMatch = trimmed.match(/\s[—-]\s([A-Za-z0-9_+\-/]+)\s*$/);
    const parenMatch = trimmed.match(/\(([A-Za-z0-9_+\-/]+)\)\s*$/);
    const tzHintMatch = dashMatch || parenMatch;
    if (tzHintMatch && isValidTimeZone(tzHintMatch[1])) {
      const tz = tzHintMatch[1];
      const prefix = trimmed.slice(0, tzHintMatch.index).trim();
      const commaParts = prefix.split(",").map((s) => s.trim()).filter(Boolean);
      const label = commaParts[0] || formatCityLabel(tz);
      const country = commaParts.length >= 2 ? commaParts[commaParts.length - 1] : "";
      const region = commaParts.length >= 3 ? commaParts.slice(1, -1).join(", ") : "";
      return {
        match: {
          kind: "city",
          label,
          region,
          countryCode: "",
          country,
          displayName: prefix || tz,
          timeZone: tz,
        },
        ambiguous: false,
        matches: [],
      };
    }

    // 3. Search global dataset
    const matches = searchCitiesAndZones(trimmed, 10);
    if (matches.length === 0) {
      return { match: null, ambiguous: false, matches: [] };
    }

    const qFold = foldText(SEARCH_ALIASES[foldText(trimmed)] || trimmed);
    const exactCityMatches = matches.filter(
      (m) => m.kind === "city" && foldText(m.label) === qFold
    );

    // If multiple distinct cities share the exact same name (e.g. "Hyderabad"),
    // ask the user to choose the right country/state from the dropdown.
    if (exactCityMatches.length > 1) {
      return { match: null, ambiguous: true, matches: exactCityMatches };
    }
    if (exactCityMatches.length === 1) {
      return { match: exactCityMatches[0], ambiguous: false, matches };
    }

    if (matches.length === 1) {
      return { match: matches[0], ambiguous: false, matches };
    }

    return { match: null, ambiguous: true, matches };
  }

  function resolveCityInput(rawInput) {
    const res = resolveCitySelection(rawInput);
    if (res.match) return res.match;
    if (res.matches && res.matches.length > 0) return res.matches[0];
    return null;
  }

  function getZonedParts(date, timeZone) {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });

    const parts = formatter.formatToParts(date);
    const map = {};
    for (const part of parts) {
      if (part.type !== "literal") map[part.type] = Number(part.value);
    }

    // Normalize rare runtimes that return 24 for midnight.
    if (map.hour === 24) map.hour = 0;

    return {
      year: map.year,
      month: map.month,
      day: map.day,
      hour: map.hour,
      minute: map.minute,
      second: map.second,
    };
  }

  function formatDateInputValue(date, timeZone) {
    const p = getZonedParts(date, timeZone);
    return `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
  }

  function parseDateString(dateStr) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || "");
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    return { year, month, day };
  }

  function addDaysToDateParts(dateParts, days) {
    const d = new Date(Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day + days));
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
    };
  }

  /**
   * Convert a wall-clock date/time in `timeZone` into a UTC timestamp (ms).
   * Performs two refinement passes to accurately cross DST boundaries.
   */
  function zonedDateTimeToUtcMs(year, month, day, hour, minute, timeZone) {
    const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
    let candidate = targetAsUtc;

    for (let i = 0; i < 2; i += 1) {
      const p = getZonedParts(new Date(candidate), timeZone);
      const actualAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0, 0);
      const diff = actualAsUtc - targetAsUtc;
      if (diff === 0) break;
      candidate -= diff;
    }

    return candidate;
  }

  function getOffsetLabel(date, timeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        timeZoneName: "shortOffset",
      }).formatToParts(date);
      const tzPart = parts.find((p) => p.type === "timeZoneName");
      if (tzPart) return tzPart.value;
    } catch {
      // Fall back to manual offset computed from Intl parts below.
    }

    const p = getZonedParts(date, timeZone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const diffMin = Math.round((asUtc - date.getTime()) / MS_PER_MINUTE);
    const sign = diffMin >= 0 ? "+" : "-";
    const abs = Math.abs(diffMin);
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    return m === 0 ? `GMT${sign}${h}` : `GMT${sign}${h}:${String(m).padStart(2, "0")}`;
  }

  function formatTime(date, timeZone, use24Hour, includeSeconds = false) {
    const options = {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: use24Hour ? "h23" : "h12",
    };
    if (includeSeconds) options.second = "2-digit";
    return new Intl.DateTimeFormat("en-US", options).format(date);
  }

  function formatShortDate(date, timeZone) {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(date);
  }

  function formatDayMonth(date, timeZone) {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
    }).format(date);
  }

  function formatDuration(minutes) {
    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hrs === 0) return `${mins} min`;
    if (mins === 0) return hrs === 1 ? "1 hr" : `${hrs} hrs`;
    return `${hrs} hr ${mins} min`;
  }

  function parseTimeToMinutes(timeStr) {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec((timeStr || "").trim());
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
  }

  function validateWorkingHours(startStr, endStr) {
    if (!startStr || !endStr) {
      return { valid: false, error: "Enter both start and end working times." };
    }
    const startMins = parseTimeToMinutes(startStr);
    const endMins = parseTimeToMinutes(endStr);
    if (startMins === null || endMins === null) {
      return { valid: false, error: "Use valid 24-hour times (HH:MM)." };
    }
    if (startMins === endMins) {
      return { valid: false, error: "Start and end times cannot be the same." };
    }
    if (startMins > endMins) {
      return {
        valid: false,
        error: "End time must be later than start time (same-day range).",
      };
    }
    return { valid: true, startMins, endMins, error: "" };
  }

  /**
   * Build the timeline, working-hour masks, overlap ranges, and best meeting slots.
   * Optional `minStartMs` excludes slots that have already started (e.g. earlier today).
   */
  function buildTimelineAnalysis(cities, dateStr, referenceTz, meetingDurationMinutes, minStartMs = null) {
    const dateParts = parseDateString(dateStr);
    if (!dateParts) {
      return { error: "Please choose a valid reference date." };
    }

    const nextDateParts = addDaysToDateParts(dateParts, 1);
    const dayStartMs = zonedDateTimeToUtcMs(
      dateParts.year,
      dateParts.month,
      dateParts.day,
      0,
      0,
      referenceTz
    );
    const dayEndMs = zonedDateTimeToUtcMs(
      nextDateParts.year,
      nextDateParts.month,
      nextDateParts.day,
      0,
      0,
      referenceTz
    );

    const totalMinutes = Math.round((dayEndMs - dayStartMs) / MS_PER_MINUTE);
    const slotCount = Math.round(totalMinutes / SLOT_MINUTES);

    const slots = [];
    for (let i = 0; i < slotCount; i += 1) {
      slots.push({
        index: i,
        startMs: dayStartMs + i * MS_PER_SLOT,
        endMs: dayStartMs + (i + 1) * MS_PER_SLOT,
      });
    }

    const validatedCities = cities.map((city) => ({
      city,
      validation: validateWorkingHours(city.workStart, city.workEnd),
    }));

    const cityMasks = new Map();
    for (const item of validatedCities) {
      const { city, validation } = item;
      const mask = new Array(slotCount).fill(false);

      if (validation.valid) {
        for (let i = 0; i < slotCount; i += 1) {
          const p = getZonedParts(new Date(slots[i].startMs), city.timeZone);
          const localMins = p.hour * 60 + p.minute;
          mask[i] = localMins >= validation.startMins && localMins + SLOT_MINUTES <= validation.endMins;
        }
      }

      cityMasks.set(city.id, mask);
    }

    const hasInvalidHours = validatedCities.some((item) => !item.validation.valid);
    const canCalculateOverlap = cities.length >= 2 && !hasInvalidHours;

    const overlapMask = new Array(slotCount).fill(false);
    const overlapRanges = [];
    const suggestedSlots = [];

    if (canCalculateOverlap) {
      let rangeStart = null;

      for (let i = 0; i < slotCount; i += 1) {
        const allWorking = cities.every((city) => cityMasks.get(city.id)[i]);
        overlapMask[i] = allWorking;

        if (allWorking && rangeStart === null) {
          rangeStart = i;
        } else if (!allWorking && rangeStart !== null) {
          overlapRanges.push({
            startMs: slots[rangeStart].startMs,
            endMs: slots[i - 1].endMs,
            durationMinutes: (i - rangeStart) * SLOT_MINUTES,
          });
          rangeStart = null;
        }
      }

      if (rangeStart !== null) {
        overlapRanges.push({
          startMs: slots[rangeStart].startMs,
          endMs: slots[slotCount - 1].endMs,
          durationMinutes: (slotCount - rangeStart) * SLOT_MINUTES,
        });
      }

      const slotsNeeded = meetingDurationMinutes / SLOT_MINUTES;
      const candidates = [];

      for (let i = 0; i <= slotCount - slotsNeeded; i += 1) {
        let fits = true;
        for (let j = 0; j < slotsNeeded; j += 1) {
          if (!overlapMask[i + j]) {
            fits = false;
            break;
          }
        }
        if (!fits) continue;

        const startMs = slots[i].startMs;
        if (minStartMs !== null && startMs < minStartMs) continue;
        const endMs = startMs + meetingDurationMinutes * MS_PER_MINUTE;
        const midMs = startMs + (meetingDurationMinutes / 2) * MS_PER_MINUTE;

        // Rank slots closest to 13:00 local time for the most-stretched participant.
        let maxDistanceFromMidday = 0;
        let totalDistanceFromMidday = 0;
        for (const city of cities) {
          const p = getZonedParts(new Date(midMs), city.timeZone);
          const dist = Math.abs(p.hour * 60 + p.minute - 13 * 60);
          if (dist > maxDistanceFromMidday) maxDistanceFromMidday = dist;
          totalDistanceFromMidday += dist;
        }

        const refParts = getZonedParts(new Date(startMs), referenceTz);
        const minuteAlignPenalty = refParts.minute === 0 ? 0 : refParts.minute === 30 ? 5 : 15;

        candidates.push({
          startMs,
          endMs,
          score: maxDistanceFromMidday + minuteAlignPenalty + totalDistanceFromMidday * 0.01,
        });
      }

      candidates.sort((a, b) => a.score - b.score || a.startMs - b.startMs);

      const minGapMs = meetingDurationMinutes * MS_PER_MINUTE;
      for (const candidate of candidates) {
        const collides = suggestedSlots.some(
          (picked) => Math.abs(picked.startMs - candidate.startMs) < minGapMs
        );
        if (!collides) {
          suggestedSlots.push(candidate);
        }
        if (suggestedSlots.length >= 3) break;
      }

      const allPassed =
        minStartMs !== null &&
        overlapRanges.length > 0 &&
        suggestedSlots.length === 0 &&
        overlapRanges.every((r) => r.endMs - meetingDurationMinutes * MS_PER_MINUTE < minStartMs);

      // Always keep the top-ranked Best Match first (Option 1),
      // and show remaining options in chronological order.
      if (suggestedSlots.length > 0) {
        suggestedSlots[0].recommended = true;
        const rest = suggestedSlots.slice(1).sort((a, b) => a.startMs - b.startMs);
        suggestedSlots.splice(1, rest.length, ...rest);
      }

      return {
        dayStartMs,
        dayEndMs,
        totalMinutes,
        slotCount,
        slots,
        cityMasks,
        overlapMask,
        overlapRanges,
        suggestedSlots,
        hasInvalidHours,
        canCalculateOverlap,
        allPassed,
        isDstTransitionDay: totalMinutes !== 24 * 60,
      };
    }

    return {
      dayStartMs,
      dayEndMs,
      totalMinutes,
      slotCount,
      slots,
      cityMasks,
      overlapMask,
      overlapRanges,
      suggestedSlots,
      hasInvalidHours,
      canCalculateOverlap,
      allPassed: false,
      isDstTransitionDay: totalMinutes !== 24 * 60,
    };
  }

  return {
    getSupportedTimeZones,
    isValidTimeZone,
    getBrowserTimeZone,
    formatCityLabel,
    getCountryName,
    formatCityLocation,
    warmSearchIndex,
    getGlobalDatasetStats,
    searchCitiesAndZones,
    resolveCitySelection,
    resolveCityInput,
    getZonedParts,
    formatDateInputValue,
    parseDateString,
    zonedDateTimeToUtcMs,
    getOffsetLabel,
    formatTime,
    formatShortDate,
    formatDayMonth,
    formatDuration,
    validateWorkingHours,
    buildTimelineAnalysis,
  };
})();
