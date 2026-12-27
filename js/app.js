// SyncWindow — Meeting Timezone Overlap Finder
// Uses browser Intl.DateTimeFormat and GeoNames city data (no external libraries).

const STORAGE_KEY = "syncwindow-v2";
const THEME_KEY = "syncwindow-theme";
const MAX_CITIES = 6;
const VALID_DURATIONS = [15, 30, 45, 60, 75, 90, 105, 120];

// DOM elements
const addForm = document.getElementById("add-city-form");
const cityInput = document.getElementById("city-input");
const cityListbox = document.getElementById("city-listbox");
const cityError = document.getElementById("city-error");
const cityCount = document.getElementById("city-count");
const dateInput = document.getElementById("meeting-date");
const durationDropdown = document.getElementById("duration-dropdown");
const durationBtn = document.getElementById("duration-btn");
const durationText = document.getElementById("duration-text");
const durationMenu = document.getElementById("duration-menu");
const formatToggle = document.getElementById("format-toggle");
const dstNotice = document.getElementById("dst-notice");
const citiesList = document.getElementById("cities-list");
const timelineSub = document.getElementById("timeline-subtitle");
const timelineLegend = document.getElementById("timeline-legend");
const scrollHint = document.getElementById("scroll-hint");
const timelineArea = document.getElementById("timeline-area");
const resultsArea = document.getElementById("results-area");
const copyBtn = document.getElementById("copy-btn");
const shareBtn = document.getElementById("share-btn");
const resetBtn = document.getElementById("reset-btn");
const themeBtn = document.getElementById("theme-btn");
const statusLive = document.getElementById("status-live");

// App state (clockOffsetMs declared before loadState calls getNow)
let clockOffsetMs = 0;
let userPickedDate = false;
let state = loadState();
let nextId = Math.max(...state.cities.map((c) => Number(c.id.replace("city-", "")) + 1 || 1), 1);
let lastAnalysis = null;
let summaryText = "";
let suggestions = [];
let activeIdx = -1;
let clockTimer = null;

// Current real-world time (uses internet UTC offset when available, else system clock)
function getNow() {
  return new Date(Date.now() + clockOffsetMs);
}

function addDays(dateStr, days) {
  const p = TimezoneUtils.parseDateString(dateStr);
  if (!p) return dateStr;
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  const y = String(d.getUTCFullYear()).padStart(4, "0");
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function prettyShortDate(dateStr, tz) {
  const p = TimezoneUtils.parseDateString(dateStr);
  if (!p) return dateStr;
  const ms = TimezoneUtils.zonedDateTimeToUtcMs(p.year, p.month, p.day, 12, 0, tz);
  return TimezoneUtils.formatDayMonth(new Date(ms), tz);
}

async function syncInternetClock() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const t0 = Date.now();
    const res = await fetch("https://timeapi.io/api/Time/current/zone?timeZone=UTC", {
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return;
    const data = await res.json();
    const t1 = Date.now();
    const serverMs = Date.UTC(
      data.year,
      data.month - 1,
      data.day,
      data.hour,
      data.minute,
      data.seconds,
      data.milliSeconds || 0
    );
    if (!Number.isFinite(serverMs)) return;

    clockOffsetMs = serverMs - (t0 + t1) / 2;

    if (Math.abs(clockOffsetMs) > 10000) {
      const realToday = TimezoneUtils.formatDateInputValue(getNow(), state.referenceTz);
      const urlHasDate = new URLSearchParams(window.location.search).has("d");
      if (!userPickedDate && !urlHasDate && state.meetingDate !== realToday) {
        state.meetingDate = realToday;
        renderAll();
      } else {
        updateClocks();
        refreshResults();
      }
    }
  } catch {
    // Offline or blocked — keep using device clock silently.
  } finally {
    clearTimeout(timer);
  }
}

function defaultState() {
  const browserTz = TimezoneUtils.getBrowserTimeZone();
  return {
    cities: [],
    referenceTz: browserTz,
    meetingDate: TimezoneUtils.formatDateInputValue(getNow(), browserTz),
    meetingDuration: 30,
    use24Hour: false,
  };
}

function cleanState(raw, fallback) {
  if (!raw || !Array.isArray(raw.cities)) return fallback;

  const cities = raw.cities
    .filter((c) => c && c.label && TimezoneUtils.isValidTimeZone(c.timeZone))
    .slice(0, MAX_CITIES)
    .map((c, i) => ({
      id: `city-${i + 1}`,
      label: String(c.label).trim().slice(0, 60),
      region: typeof c.region === "string" ? c.region.trim() : "",
      country: typeof c.country === "string" ? c.country.trim() : "",
      timeZone: c.timeZone,
      workStart: typeof c.workStart === "string" ? c.workStart : "09:00",
      workEnd: typeof c.workEnd === "string" ? c.workEnd : "17:00",
    }));

  const dur = Number(raw.meetingDuration);
  const validDate = TimezoneUtils.parseDateString(raw.meetingDate) ? raw.meetingDate : fallback.meetingDate;
  return {
    cities,
    referenceTz: cities.length > 0
      ? (cities.some((c) => c.timeZone === raw.referenceTz) ? raw.referenceTz : cities[0].timeZone)
      : TimezoneUtils.getBrowserTimeZone(),
    meetingDate: validDate < fallback.meetingDate ? fallback.meetingDate : validDate,
    meetingDuration: VALID_DURATIONS.includes(dur) ? dur : 30,
    use24Hour: Boolean(raw.use24Hour),
  };
}

function loadFromUrl(fallback) {
  const params = new URLSearchParams(window.location.search);
  const rawCities = params.getAll("c");
  if (rawCities.length === 0) return null;

  const cities = rawCities
    .map((entry) => {
      const [tz = "", start = "09:00", end = "17:00", label = "", region = "", country = ""] = entry.split("|");
      return {
        timeZone: tz.trim(),
        workStart: start,
        workEnd: end,
        label: label || TimezoneUtils.formatCityLabel(tz),
        region,
        country,
      };
    })
    .filter((c) => TimezoneUtils.isValidTimeZone(c.timeZone));

  if (cities.length === 0) return null;

  return cleanState(
    {
      cities,
      referenceTz: params.get("ref"),
      meetingDate: params.get("d"),
      meetingDuration: params.get("dur"),
      use24Hour: params.get("fmt") === "24",
    },
    fallback
  );
}

function loadState() {
  const fallback = defaultState();
  const urlState = loadFromUrl(fallback);
  if (urlState) return urlState;

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return cleanState(saved, fallback);
  } catch {
    return fallback;
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function getRefNoon() {
  const p = TimezoneUtils.parseDateString(state.meetingDate);
  if (!p) return new Date();
  return new Date(TimezoneUtils.zonedDateTimeToUtcMs(p.year, p.month, p.day, 12, 0, state.referenceTz));
}

function formatTimeRange(startMs, endMs, tz) {
  const a = TimezoneUtils.formatTime(new Date(startMs), tz, state.use24Hour);
  const b = TimezoneUtils.formatTime(new Date(endMs), tz, state.use24Hour);
  return `${a}–${b}`;
}

function formatWorkTime(hhmm) {
  if (state.use24Hour) return hhmm;
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || "");
  if (!m) return hhmm;
  const h = Number(m[1]);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, "0")}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

function citySubline(city) {
  const parts = [];
  if (city.region && city.region.toLowerCase() !== city.label.toLowerCase()) parts.push(city.region);
  if (city.country && city.country !== "IANA Time Zone") parts.push(city.country);
  return parts.length ? `${parts.join(", ")} · ${city.timeZone}` : city.timeZone;
}

function isDuplicate(item) {
  return state.cities.some(
    (c) =>
      c.timeZone === item.timeZone &&
      c.label.toLowerCase() === item.label.toLowerCase() &&
      (c.region || "").toLowerCase() === (item.region || "").toLowerCase() &&
      (c.country || "").toLowerCase() === (item.country || "").toLowerCase()
  );
}

// ---------- Autocomplete dropdown ----------

function setCityError(msg) {
  cityError.textContent = msg;
  cityInput.classList.toggle("invalid", Boolean(msg));
}

function closeDropdown() {
  cityListbox.hidden = true;
  cityInput.setAttribute("aria-expanded", "false");
  cityInput.removeAttribute("aria-activedescendant");
  activeIdx = -1;
}

function highlightOption(index) {
  const items = cityListbox.querySelectorAll('[role="option"]');
  if (items.length === 0) return;
  activeIdx = Math.max(0, Math.min(index, items.length - 1));
  items.forEach((el, i) => {
    const active = i === activeIdx;
    el.classList.toggle("active", active);
    el.setAttribute("aria-selected", String(active));
    if (active) {
      cityInput.setAttribute("aria-activedescendant", el.id);
      el.scrollIntoView({ block: "nearest" });
    }
  });
}

function showDropdown(query) {
  suggestions = TimezoneUtils.searchCitiesAndZones(query, 12);
  activeIdx = -1;
  cityListbox.replaceChildren();

  if (suggestions.length === 0) {
    cityListbox.appendChild(makeEl("div", "drop-empty", `No matches for "${query.trim()}".`));
    cityListbox.hidden = false;
    cityInput.setAttribute("aria-expanded", "true");
    return;
  }

  const refNoon = getRefNoon();
  suggestions.forEach((item, i) => {
    const added = isDuplicate(item);
    const row = makeEl("div", `drop-item${added ? " added" : ""}`);
    row.id = `opt-${i}`;
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", "false");

    const left = makeEl("div");
    const name = item.region && item.region.toLowerCase() !== item.label.toLowerCase()
      ? `${item.label}, ${item.region}`
      : item.label;
    left.appendChild(makeEl("div", "drop-city", added ? `${name} (added)` : name));
    left.appendChild(makeEl("div", "drop-sub", item.kind === "zone" ? "IANA Time Zone" : item.country));

    const right = makeEl("div", "drop-tz", item.timeZone);
    right.appendChild(makeEl("span", "drop-off", TimezoneUtils.getOffsetLabel(refNoon, item.timeZone)));

    row.append(left, right);
    row.addEventListener("mouseenter", () => highlightOption(i));
    row.addEventListener("mousedown", (e) => {
      e.preventDefault();
      addCity(item);
    });
    cityListbox.appendChild(row);
  });

  cityListbox.hidden = false;
  cityInput.setAttribute("aria-expanded", "true");
}

function addCity(item) {
  setCityError("");
  if (!item || !TimezoneUtils.isValidTimeZone(item.timeZone)) {
    setCityError("Please select a valid city or IANA time zone.");
    return;
  }
  if (state.cities.length >= MAX_CITIES) {
    setCityError(`Maximum ${MAX_CITIES} cities allowed. Remove one first.`);
    closeDropdown();
    return;
  }
  if (isDuplicate(item)) {
    setCityError(`${item.displayName || item.label} is already added.`);
    return;
  }

  state.cities.push({
    id: `city-${nextId++}`,
    label: item.label,
    region: item.region || "",
    country: item.country && item.country !== "IANA Time Zone" ? item.country : "",
    timeZone: item.timeZone,
    workStart: "09:00",
    workEnd: "17:00",
  });
  cityInput.value = "";
  closeDropdown();
  renderAll();
}

// ---------- Rendering ----------

function renderControls() {
  dateInput.value = state.meetingDate;
  formatToggle.setAttribute("aria-pressed", String(state.use24Hour));
  cityCount.textContent = `${state.cities.length} of ${MAX_CITIES} cities`;

  // Use the first selected city's timezone as the timeline anchor automatically
  state.referenceTz = state.cities.length > 0
    ? state.cities[0].timeZone
    : TimezoneUtils.getBrowserTimeZone();

  // Sync custom duration dropdown label and selected option
  durationText.textContent = TimezoneUtils.formatDuration(state.meetingDuration);
  durationMenu.querySelectorAll("li").forEach((li) => {
    li.setAttribute("aria-selected", String(Number(li.dataset.value) === state.meetingDuration));
  });
}

function renderCities() {
  citiesList.replaceChildren();
  if (state.cities.length === 0) {
    citiesList.appendChild(makeEl("div", "empty-msg", "No cities added yet — add at least 2 cities above."));
    return;
  }

  const now = getNow();
  for (const city of state.cities) {
    const check = TimezoneUtils.validateWorkingHours(city.workStart, city.workEnd);
    const card = makeEl("div", `city-card${check.valid ? "" : " invalid"}`);
    card.dataset.id = city.id;

    // Header
    const head = makeEl("div", "city-head");
    const info = makeEl("div");
    const title = makeEl("h3", "city-title", city.label);
    const offSpan = makeEl("span", "city-offset", TimezoneUtils.getOffsetLabel(now, city.timeZone));
    offSpan.dataset.offFor = city.id;
    title.appendChild(offSpan);
    info.append(title, makeEl("p", "city-meta", citySubline(city)));

    const removeBtn = makeEl("button", "remove-btn", "×");
    removeBtn.type = "button";
    removeBtn.setAttribute("aria-label", `Remove ${city.label}`);
    removeBtn.addEventListener("click", () => {
      state.cities = state.cities.filter((c) => c.id !== city.id);
      renderAll();
    });
    head.append(info, removeBtn);

    // Live clock
    const clockRow = makeEl("div", "city-clock");
    const timeVal = makeEl("span", "clock-val", TimezoneUtils.formatTime(now, city.timeZone, state.use24Hour, true));
    timeVal.dataset.timeFor = city.id;
    const dateVal = makeEl("span", "clock-date", TimezoneUtils.formatShortDate(now, city.timeZone));
    dateVal.dataset.dateFor = city.id;
    clockRow.append(timeVal, dateVal);

    // Working hours inputs
    const hours = makeEl("div", "hours-pair");
    ["workStart", "workEnd"].forEach((field) => {
      const wrap = makeEl("div");
      const lbl = makeEl("label", "", field === "workStart" ? "Start" : "End");
      lbl.htmlFor = `${city.id}-${field}`;
      const inp = document.createElement("input");
      inp.type = "time";
      inp.id = lbl.htmlFor;
      inp.value = city[field];
      inp.className = check.valid ? "" : "invalid";
      inp.addEventListener("input", () => {
        city[field] = inp.value;
        updateCardValidation(city);
        refreshResults();
        saveState();
      });
      wrap.append(lbl, inp);
      hours.appendChild(wrap);
    });

    card.append(head, clockRow, hours);
    if (!check.valid) {
      const err = makeEl("p", "error-text", check.error);
      err.setAttribute("role", "alert");
      card.appendChild(err);
    }
    citiesList.appendChild(card);
  }
}

function updateCardValidation(city) {
  const card = citiesList.querySelector(`[data-id="${city.id}"]`);
  if (!card) return;
  const check = TimezoneUtils.validateWorkingHours(city.workStart, city.workEnd);
  card.classList.toggle("invalid", !check.valid);
  card.querySelectorAll('input[type="time"]').forEach((inp) => inp.classList.toggle("invalid", !check.valid));

  let err = card.querySelector(".error-text");
  if (check.valid && err) {
    err.remove();
  } else if (!check.valid) {
    if (!err) {
      err = makeEl("p", "error-text");
      err.setAttribute("role", "alert");
      card.appendChild(err);
    }
    err.textContent = check.error;
  }
}

function renderTimeline(analysis) {
  timelineArea.replaceChildren();

  if (analysis.error) {
    timelineSub.textContent = analysis.error;
    timelineLegend.hidden = true;
    scrollHint.hidden = true;
    dstNotice.hidden = true;
    return;
  }
  if (state.cities.length === 0) {
    timelineSub.textContent = "";
    timelineLegend.hidden = true;
    scrollHint.hidden = true;
    dstNotice.hidden = true;
    timelineArea.appendChild(makeEl("div", "empty-msg", "Timeline will appear once you add a city."));
    return;
  }

  timelineLegend.hidden = false;
  scrollHint.hidden = false;

  const refNoon = getRefNoon();
  const refOff = TimezoneUtils.getOffsetLabel(refNoon, state.referenceTz);
  timelineSub.textContent = `${state.referenceTz} (${refOff}) · ${state.meetingDate}`;

  if (analysis.isDstTransitionDay) {
    const hrs = (analysis.totalMinutes / 60).toFixed(analysis.totalMinutes % 60 === 0 ? 0 : 1);
    dstNotice.textContent = `DST transition on ${state.meetingDate}: ${hrs}-hour day in ${state.referenceTz}.`;
    dstNotice.hidden = false;
  } else {
    dstNotice.hidden = true;
  }

  // Group 15-min slots into 1-hour columns (23/24/25 on DST days)
  const cols = [];
  for (let i = 0; i < analysis.slotCount; i += 4) {
    const endIdx = Math.min(i + 4, analysis.slotCount);
    cols.push({ startIdx: i, endIdx, startMs: analysis.slots[i].startMs, endMs: analysis.slots[endIdx - 1].endMs });
  }

  const now = getNow();
  const nowCol = cols.findIndex((b) => now.getTime() >= b.startMs && now.getTime() < b.endMs);

  const table = makeEl("table", "tz-table");
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  const cityTh = makeEl("th", "col-city", "City");
  cityTh.scope = "col";
  headRow.appendChild(cityTh);

  cols.forEach((col, i) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.dataset.col = String(i);
    if (i === nowCol) th.appendChild(makeEl("span", "now-tag", "NOW"));
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  state.cities.forEach((city, rowIdx) => {
    const tr = document.createElement("tr");
    const rowHead = makeEl("th", "tz-city");
    rowHead.scope = "row";
    rowHead.appendChild(makeEl("div", "tz-city-name", city.label));
    rowHead.appendChild(makeEl("div", "tz-city-gmt", TimezoneUtils.getOffsetLabel(refNoon, city.timeZone)));
    tr.appendChild(rowHead);

    const mask = analysis.cityMasks.get(city.id);
    cols.forEach((col, i) => {
      const startDate = new Date(col.startMs);
      const endDate = new Date(col.endMs);
      const lp = TimezoneUtils.getZonedParts(startDate, city.timeZone);
      const isMid = lp.hour === 0 && lp.minute === 0;

      const states = [];
      for (let s = col.startIdx; s < col.endIdx; s++) {
        states.push(analysis.overlapMask[s] ? "overlap" : mask[s] ? "work" : "off");
      }
      const allSame = states.every((st) => st === states[0]);
      const td = makeEl("td", "tz-cell");
      td.dataset.col = String(i);

      if (allSame && states[0] !== "off") td.classList.add(states[0]);
      if (!allSame) {
        td.classList.add("mixed");
        const color = (st) => (st === "overlap" ? "var(--purple)" : st === "work" ? "var(--purple-light)" : "var(--panel)");
        const step = 100 / states.length;
        td.style.background = `linear-gradient(to right, ${states.map((st, k) => `${color(st)} ${k * step}% ${(k + 1) * step}%`).join(", ")})`;
      }
      if (isMid && i > 0) td.classList.add("midnight");
      if (i === nowCol) td.classList.add("now-col");

      // Local hour content
      const box = makeEl("div", "cell-box");
      if (isMid || (i === 0 && rowIdx === 0)) {
        box.appendChild(makeEl("span", "c-date", TimezoneUtils.formatDayMonth(startDate, city.timeZone)));
      }
      const hSpan = makeEl("span", "c-hour", state.use24Hour ? String(lp.hour).padStart(2, "0") : String(lp.hour % 12 || 12));
      if (lp.minute !== 0) hSpan.appendChild(makeEl("span", "c-min", String(lp.minute).padStart(2, "0")));
      box.appendChild(hSpan);
      if (!state.use24Hour) box.appendChild(makeEl("span", "c-ampm", lp.hour < 12 ? "am" : "pm"));
      td.appendChild(box);

      const label = allSame
        ? (states[0] === "overlap" ? "Overlap" : states[0] === "work" ? "Working" : "Off")
        : (states.includes("overlap") ? "Partial overlap" : "Partial working");
      td.title = `${city.label}: ${TimezoneUtils.formatTime(startDate, city.timeZone, state.use24Hour)}–${TimezoneUtils.formatTime(endDate, city.timeZone, state.use24Hour)} · ${label}`;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  timelineArea.appendChild(table);

  // Keep the NOW column visible on narrow screens where the timeline scrolls horizontally
  const wrap = timelineArea.parentElement;
  if (nowCol >= 0 && wrap && wrap.scrollWidth > wrap.clientWidth) {
    const nowTh = table.querySelector(`thead th[data-col="${nowCol}"]`);
    const cityThEl = table.querySelector("thead th.col-city");
    if (nowTh) {
      const stickyW = cityThEl ? cityThEl.offsetWidth : 0;
      const visibleW = wrap.clientWidth - stickyW;
      const target = nowTh.offsetLeft - stickyW - (visibleW - nowTh.offsetWidth) / 2;
      wrap.scrollLeft = Math.max(0, target);
    }
  }
}

function buildSummary(analysis) {
  const refNoon = getRefNoon();
  const refOff = TimezoneUtils.getOffsetLabel(refNoon, state.referenceTz);
  const dateLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: state.referenceTz,
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(refNoon);
  const durLabel = TimezoneUtils.formatDuration(state.meetingDuration);
  const padLen = Math.max(...state.cities.map((c) => c.label.length), 0) + 1;

  const lines = [
    "SyncWindow — Meeting Time Summary",
    `Date: ${dateLabel}`,
    `Duration: ${durLabel}`,
  ];

  const workLines = state.cities.map((c) => {
    const off = TimezoneUtils.getOffsetLabel(refNoon, c.timeZone);
    const place = c.country ? `${c.country}, ${off}` : `${c.timeZone}, ${off}`;
    return `  • ${c.label} (${place}): ${formatWorkTime(c.workStart)}–${formatWorkTime(c.workEnd)}`;
  });

  if (analysis.overlapRanges.length === 0) {
    lines.push("Shared Overlap: None found", "", "Working Hours", ...workLines);
    return lines.join("\n");
  }

  const totalMins = analysis.overlapRanges.reduce((sum, r) => sum + r.durationMinutes, 0);
  const rangeStr = analysis.overlapRanges.map((r) => formatTimeRange(r.startMs, r.endMs, state.referenceTz)).join(", ");
  lines.push(`Shared Overlap: ${TimezoneUtils.formatDuration(totalMins)} (${rangeStr}, ${refOff})`);

  if (analysis.suggestedSlots.length === 0) {
    const msg = analysis.allPassed
      ? "Today's meeting time has passed. Please schedule for the next day."
      : `No overlap fits a ${durLabel} meeting.`;
    lines.push("", msg, "", "Working Hours", ...workLines);
    return lines.join("\n");
  }

  const slotBlock = (heading, slot) => [
    heading,
    ...state.cities.map((c) => {
      const day = TimezoneUtils.formatDayMonth(new Date(slot.startMs), c.timeZone);
      return `  • ${`${c.label}:`.padEnd(padLen, " ")} ${formatTimeRange(slot.startMs, slot.endMs, c.timeZone)} (${day})`;
    }),
  ];

  const best = analysis.suggestedSlots.find((s) => s.recommended) || analysis.suggestedSlots[0];
  const others = analysis.suggestedSlots.filter((s) => s !== best);

  lines.push("", ...slotBlock("Best Match", best));
  if (others.length > 0) {
    lines.push("", "Other Options");
    others.forEach((slot, i) => {
      if (i > 0) lines.push("");
      lines.push(...slotBlock(`Option ${i + 2}`, slot));
    });
  }

  lines.push("", "Working Hours", ...workLines);
  return lines.join("\n");
}

function renderResults(analysis) {
  resultsArea.replaceChildren();
  copyBtn.disabled = true;
  summaryText = "";

  if (analysis.error) {
    resultsArea.appendChild(makeEl("div", "summary-note err", analysis.error));
    return;
  }
  if (state.cities.length < 2) {
    resultsArea.appendChild(makeEl("div", "summary-note", "Add at least 2 cities to find overlapping working hours."));
    return;
  }
  if (analysis.hasInvalidHours) {
    resultsArea.appendChild(makeEl("div", "summary-note err", "Fix the invalid working hours above to recalculate."));
    return;
  }
  if (analysis.overlapRanges.length === 0) {
    const note = makeEl("div", "summary-note warn");
    note.append(
      makeEl("span", "overlap-big", "No overlap"),
      makeEl("span", "overlap-label", `on ${state.meetingDate}`)
    );
    resultsArea.appendChild(note);
    summaryText = buildSummary(analysis);
    copyBtn.disabled = false;
    return;
  }

  const totalMins = analysis.overlapRanges.reduce((sum, r) => sum + r.durationMinutes, 0);
  const durLabel = TimezoneUtils.formatDuration(state.meetingDuration);
  const hasSlots = analysis.suggestedSlots.length > 0;
  const todayStr = TimezoneUtils.formatDateInputValue(getNow(), state.referenceTz);
  const isPastDate = state.meetingDate < todayStr;

  if (isPastDate) {
    const note = makeEl("div", "summary-note stack");
    note.append(
      makeEl("span", "overlap-big", "Date has passed"),
      makeEl("span", "overlap-label", `Pick today (${prettyShortDate(todayStr, state.referenceTz)}) or a future date to schedule.`)
    );
    const btn = makeEl("button", "btn btn-purple next-day-btn", `Switch to today (${prettyShortDate(todayStr, state.referenceTz)})`);
    btn.type = "button";
    btn.addEventListener("click", () => {
      state.meetingDate = todayStr;
      userPickedDate = true;
      renderAll();
    });
    note.appendChild(btn);
    resultsArea.appendChild(note);
    return;
  }

  if (analysis.allPassed) {
    const tomorrowStr = addDays(todayStr, 1);
    const tomorrowLabel = prettyShortDate(tomorrowStr, state.referenceTz);
    const note = makeEl("div", "summary-note stack");
    note.append(
      makeEl("span", "overlap-big", "Today's time has passed"),
      makeEl("span", "overlap-label", `Shared working hours for today have ended. Schedule this meeting for ${tomorrowLabel}.`)
    );
    const btn = makeEl("button", "btn btn-purple next-day-btn", `Schedule for ${tomorrowLabel}`);
    btn.type = "button";
    btn.addEventListener("click", () => {
      state.meetingDate = tomorrowStr;
      userPickedDate = true;
      renderAll();
    });
    note.appendChild(btn);
    resultsArea.appendChild(note);
    summaryText = buildSummary(analysis);
    copyBtn.disabled = false;
    return;
  }

  const note = makeEl("div", `summary-note${hasSlots ? "" : " warn"}`);
  note.append(
    makeEl("span", "overlap-big", TimezoneUtils.formatDuration(totalMins)),
    makeEl("span", "overlap-label", hasSlots ? "shared overlap" : `overlap (too short for ${durLabel})`)
  );
  resultsArea.appendChild(note);

  if (hasSlots) {
    const grid = makeEl("div", "slots-grid");
    const refDay = TimezoneUtils.formatDayMonth(getRefNoon(), state.referenceTz);

    analysis.suggestedSlots.forEach((slot, i) => {
      const box = makeEl("div", `slot-box${slot.recommended ? " best" : ""}`);
      const head = makeEl("h3", "slot-title");
      const nameWrap = makeEl("span", "slot-name-wrap");
      nameWrap.append(
        makeEl("strong", "slot-num", `Option ${i + 1}`),
        makeEl("span", "slot-dur", durLabel)
      );
      head.appendChild(nameWrap);
      if (slot.recommended) head.appendChild(makeEl("span", "best-label", "Best match"));
      box.appendChild(head);

      const ul = makeEl("ul", "slot-list");
      for (const c of state.cities) {
        const li = document.createElement("li");
        const day = TimezoneUtils.formatDayMonth(new Date(slot.startMs), c.timeZone);
        const timeSpan = makeEl("span", "", `${formatTimeRange(slot.startMs, slot.endMs, c.timeZone)} `);
        const daySpan = makeEl("span", day !== refDay ? "diff-day" : "muted", `(${day})`);
        timeSpan.appendChild(daySpan);
        li.append(makeEl("span", "", c.label), timeSpan);
        ul.appendChild(li);
      }
      box.appendChild(ul);
      grid.appendChild(box);
    });
    resultsArea.appendChild(grid);
  }

  summaryText = buildSummary(analysis);
  copyBtn.disabled = false;
}

function refreshResults() {
  const now = getNow();
  const todayStr = TimezoneUtils.formatDateInputValue(now, state.referenceTz);
  const minStartMs = state.meetingDate === todayStr ? now.getTime() : null;

  lastAnalysis = TimezoneUtils.buildTimelineAnalysis(
    state.cities,
    state.meetingDate,
    state.referenceTz,
    state.meetingDuration,
    minStartMs
  );
  renderTimeline(lastAnalysis);
  renderResults(lastAnalysis);
}

function renderAll() {
  renderControls();
  renderCities();
  refreshResults();
  saveState();
}

// ---------- Live clock ----------

function updateClocks() {
  const now = getNow();
  for (const city of state.cities) {
    const t = citiesList.querySelector(`[data-time-for="${city.id}"]`);
    const d = citiesList.querySelector(`[data-date-for="${city.id}"]`);
    const o = citiesList.querySelector(`[data-off-for="${city.id}"]`);
    if (t) t.textContent = TimezoneUtils.formatTime(now, city.timeZone, state.use24Hour, true);
    if (d) d.textContent = TimezoneUtils.formatShortDate(now, city.timeZone);
    if (o) o.textContent = TimezoneUtils.getOffsetLabel(now, city.timeZone);
  }

  if (lastAnalysis && !lastAnalysis.error && lastAnalysis.slotCount > 0) {
    const totalCols = Math.ceil(lastAnalysis.slotCount / 4);
    const ms = now.getTime();
    const nowCol = ms >= lastAnalysis.dayStartMs && ms < lastAnalysis.dayEndMs
      ? Math.min(totalCols - 1, Math.floor((ms - lastAnalysis.dayStartMs) / 3600000))
      : -1;

    timelineArea.querySelectorAll(".tz-cell").forEach((td) => {
      td.classList.toggle("now-col", Number(td.dataset.col) === nowCol);
    });
    timelineArea.querySelectorAll("thead th[data-col]").forEach((th) => {
      const isNow = Number(th.dataset.col) === nowCol;
      const tag = th.querySelector(".now-tag");
      if (isNow && !tag) th.appendChild(makeEl("span", "now-tag", "NOW"));
      if (!isNow && tag) tag.remove();
    });
  }
}

function startClock() {
  clearTimeout(clockTimer);
  clockTimer = setTimeout(() => {
    updateClocks();
    startClock();
  }, Math.max(50, 1000 - (Date.now() % 1000)));
}

// ---------- Clipboard, Share URL & Theme ----------

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch {}
  ta.remove();
  return ok;
}

function buildShareUrl() {
  const params = new URLSearchParams();
  for (const c of state.cities) {
    const clean = (s) => (s || "").replace(/\|/g, " ").trim();
    params.append("c", [c.timeZone, c.workStart, c.workEnd, clean(c.label), clean(c.region), clean(c.country)].join("|"));
  }
  params.set("ref", state.referenceTz);
  params.set("d", state.meetingDate);
  params.set("dur", String(state.meetingDuration));
  params.set("fmt", state.use24Hour ? "24" : "12");
  return `${window.location.href.split("?")[0].split("#")[0]}?${params.toString()}`;
}

function applyTheme(theme) {
  const isDark = theme === "dark";
  if (isDark) document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
  themeBtn.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
}

// ---------- Event listeners ----------

addForm.addEventListener("submit", (e) => {
  e.preventDefault();
  setCityError("");
  if (!cityListbox.hidden && activeIdx >= 0 && suggestions[activeIdx]) {
    addCity(suggestions[activeIdx]);
    return;
  }
  const raw = cityInput.value.trim();
  if (!raw) {
    setCityError("Enter a city name or IANA time zone.");
    showDropdown("");
    cityInput.focus();
    return;
  }
  const res = TimezoneUtils.resolveCitySelection(raw);
  if (res.match) addCity(res.match);
  else if (res.ambiguous) {
    showDropdown(raw);
    setCityError("Multiple matches — pick the exact city from the list.");
  } else {
    showDropdown(raw);
    setCityError("City or time zone not found.");
  }
});

cityInput.addEventListener("focus", () => showDropdown(cityInput.value));
cityInput.addEventListener("input", () => {
  if (cityError.textContent) setCityError("");
  showDropdown(cityInput.value);
});
cityInput.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    if (cityListbox.hidden) showDropdown(cityInput.value);
    highlightOption(activeIdx + 1);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    if (!cityListbox.hidden) highlightOption(activeIdx - 1);
  } else if (e.key === "Escape") {
    closeDropdown();
  }
});
cityInput.addEventListener("blur", () => setTimeout(closeDropdown, 120));
function closeDurationMenu() {
  durationMenu.hidden = true;
  durationBtn.setAttribute("aria-expanded", "false");
}

document.addEventListener("click", (e) => {
  if (!e.target.closest(".search-box")) closeDropdown();
  if (!e.target.closest("#duration-dropdown")) closeDurationMenu();
});

durationBtn.addEventListener("click", () => {
  const open = durationMenu.hidden;
  durationMenu.hidden = !open;
  durationBtn.setAttribute("aria-expanded", String(open));
});

durationMenu.addEventListener("click", (e) => {
  const li = e.target.closest("li[data-value]");
  if (!li) return;
  state.meetingDuration = Number(li.dataset.value);
  closeDurationMenu();
  renderControls();
  refreshResults();
  saveState();
});

durationBtn.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeDurationMenu();
});

dateInput.addEventListener("change", () => {
  userPickedDate = true;
  state.meetingDate = dateInput.value;
  renderAll();
});
formatToggle.addEventListener("click", () => { state.use24Hour = !state.use24Hour; renderAll(); });

copyBtn.addEventListener("click", async () => {
  if (!summaryText) return;
  const ok = await copyText(summaryText);
  copyBtn.textContent = ok ? "Copied!" : "Failed";
  statusLive.textContent = ok ? "Meeting summary copied." : "Could not copy.";
  setTimeout(() => { copyBtn.textContent = "Copy summary"; }, 1800);
});

shareBtn.addEventListener("click", async () => {
  const url = buildShareUrl();
  try { window.history.replaceState(null, "", url); } catch {}
  const ok = await copyText(url);
  shareBtn.textContent = ok ? "Copied!" : "Updated";
  statusLive.textContent = ok ? "Share link copied." : "Share link updated.";
  setTimeout(() => { shareBtn.textContent = "Share"; }, 1800);
});

themeBtn.addEventListener("click", () => {
  const root = document.documentElement;
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  root.classList.add("theme-fade");
  applyTheme(next);
  setTimeout(() => root.classList.remove("theme-fade"), 300);
  try { localStorage.setItem(THEME_KEY, next); } catch {}
});

resetBtn.addEventListener("click", () => {
  try { localStorage.removeItem(STORAGE_KEY); } catch {}
  try { window.history.replaceState(null, "", window.location.href.split("?")[0].split("#")[0]); } catch {}
  state = defaultState();
  userPickedDate = false;
  nextId = state.cities.length + 1;
  cityInput.value = "";
  setCityError("");
  closeDropdown();
  renderAll();
});

// Start app
applyTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
renderAll();
startClock();
syncInternetClock();
setTimeout(() => TimezoneUtils.warmSearchIndex(), 0);
window.addEventListener("beforeunload", () => clearTimeout(clockTimer));
