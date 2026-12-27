# SyncWindow — Find the Perfect Time to Meet 

A clean, responsive, browser-based meeting time zone overlap finder. Search cities across every country, compare live local clocks side by side, configure working hours per city, visualize a 24-hour schedule, and spot DST-accurate shared meeting slots — with zero external libraries or API keys.    

## Features

- **Worldwide city & IANA search:** Offline GeoNames dataset (**34,190 cities across 244 countries**, merged with **435 IANA time zones**).
- **Accessible autocomplete:** Shows **City, Region/State, Country**, **IANA Time Zone**, and **GMT offset** (e.g. typing `Hyderabad` shows both `Hyderabad, Telangana, India — Asia/Kolkata` and `Hyderabad, Sindh, Pakistan — Asia/Karachi`). Supports accent-insensitive and multi-word queries (`Sao Paulo`, `London Canada`, `Hyderabad Pakistan`).
- **Live clocks & day/night indicators:** Synced to the real second via native `Intl.DateTimeFormat`, with a **12h / 24h** segmented toggle and live GMT offset badges.
- **Individual working hours:** Configurable `Start → End` times per city with inline validation.
- **24-hour connected table timeline:** Seamless zero-gap table showing each city's own local hour in every column, midnight date labels, quarter-hour splits for `UTC+5:30` / `UTC+5:45` zones, and a high-contrast `NOW` column.
- **Automatic DST support:** Detects summer/winter offset shifts and DST transition days (23-hour spring-forward / 25-hour fall-back).
- **Meeting slot suggestions:** Up to 3 distinct slots (`15 min` to `2 hrs` in 15-min steps) with a **Best Match** badge, purple cross-midnight day indicators, and a clear **No overlap** state.
- **Shareable URL:** One-click **Share** link encodes your selected cities, working hours, meeting date, duration, and clock format using **IANA time zone IDs** (DST-safe).
- **Real-world clock sync & past-slot handling:** Syncs UTC time via `timeapi.io` when online (falls back cleanly to the device clock offline) and automatically skips passed meeting slots today, offering a one-click button to schedule for tomorrow.
- **Light / Dark mode:** Navbar theme toggle saved via `LocalStorage`.
- **Copy summary & LocalStorage persistence:** One-click clipboard copy with fallback, plus saved preferences and **Reset**.

## Structure

```text
timezone-overlap-finder/
├── index.html          # SyncWindow purple navbar, clean controls & workspace
├── css/
│   └── styles.css      # Purple light/dark UI, table timeline & responsive grid
├── js/
│   ├── cities-data.js  # GeoNames global city-to-IANA dataset (CC BY 4.0)
│   ├── timezone.js     # Search index, Intl helpers & DST-safe overlap engine
│   └── app.js          # ARIA combobox, live wall-clock sync, timeline & summary
└── README.md
```

## Run Locally

No build step or server required — open `index.html` directly in Chrome, Edge, Firefox, or Safari.

## Known Limitations

- Covers GeoNames cities/towns with population ≥ 15,000 plus national and primary regional capitals (smaller towns can be added via their IANA zone identifier).
- Supports same-day working hours only (overnight shifts like `22:00 → 06:00` are rejected by validation).
- Compares up to 6 cities at a time.

## Attribution

Global city dataset derived from [GeoNames](https://www.geonames.org/) (`cities15000` and `admin1CodesASCII`), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
