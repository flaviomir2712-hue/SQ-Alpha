
"""
Batch 7X — Discover: real-world events (external providers).

Its own blueprint (registered from routes.py via record_once — app.py
isn't touched) that acts as a PROXY + NORMALISER:

  - The API keys live HERE (environment variables), never in the frontend.
  - Each provider is an adapter that translates its format into
    SideQuest's COMMON SCHEMA. Adding a new provider = one _fetch_*
    function + one entry in PROVIDERS. The frontend doesn't change.
  - In-memory cache (10 min TTL) per filter combination: a hundred
    users searching "Madrid this weekend" = a single external call.

Common schema returned by GET /api/discover/events:

    {
      "id":          "tm_Z698xZC2Z17a3qZ",   # provider prefix
      "source":      "ticketmaster",
      "title":       "...",
      "description": "...",                  # summary if available
      "date":        "2026-07-04",           # YYYY-MM-DD (Event format)
      "time":        "20:30",                # HH:MM or null
      "venue_name":  "WiZink Center",
      "location":    "Av. Felipe II s/n, Madrid, ES",
      "latitude":    40.424,                 # null if the provider doesn't give it
      "longitude":   -3.672,
      "price_min":   35.0,                   # null if unknown
      "price_max":   120.0,
      "currency":    "EUR",
      "category":    "Music",
      "url":         "https://...",          # tickets / official page
      "image":       "https://...",
    }

Active provider: Ticketmaster Discovery (free, 5000 req/day).
Needs in .env / Render:  TICKETMASTER_API_KEY=<Consumer Key>
Next candidates (same structure): TheSportsDB, Nager.Date,
OpenAgenda, Bandsintown.
"""
import datetime as dt
import os
import time

import requests
from flask import Blueprint, request, jsonify
from flask_cors import CORS
from flask_jwt_extended import jwt_required

discover_bp = Blueprint("discover", __name__)

# CORS — flask-cors is NOT inherited between blueprints: routes.py's
# CORS(api, ...) doesn't cover this blueprint, and in dev (frontend :3000 /
# API :3001) the preflight failed. MIRROR of the list in routes.py — if
# you change one, change the other.
CORS(
    discover_bp,
    supports_credentials=True,
    origins=[
        r"https://.*\.app\.github\.dev",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "https://localhost:3000",
    ],
)

# ── In-memory cache ──────────────────────────────────────────
# Enough for a single process (gunicorn -w 1, see Procfile). If there
# are ever several workers, moving to Redis is trivial.
CACHE_TTL = 600  # 10 min
_cache = {}


def _cache_get(key):
    hit = _cache.get(key)
    if not hit:
        return None
    expires, value = hit
    if time.time() > expires:
        _cache.pop(key, None)
        return None
    return value


def _cache_set(key, value):
    # Lazy pruning so the dict doesn't grow without limit.
    if len(_cache) > 256:
        now = time.time()
        for k in [k for k, (exp, _) in _cache.items() if exp < now]:
            _cache.pop(k, None)
    _cache[key] = (time.time() + CACHE_TTL, value)


# ── Adaptador: Ticketmaster Discovery ────────────────────────
TM_BASE = "https://app.ticketmaster.com/discovery/v2/events.json"

# Frontend categories → Ticketmaster segments.
TM_CATEGORIES = {
    "music":  "Music",
    "sports": "Sports",
    "arts":   "Arts & Theatre",
    "film":   "Film",
    "misc":   "Miscellaneous",
}


def _tm_pick_image(ev):
    """The largest 16:9 image available (that's what the cards want)."""
    images = ev.get("images") or []
    best = None
    for img in images:
        if img.get("ratio") == "16_9":
            if not best or (img.get("width") or 0) > (best.get("width") or 0):
                best = img
    if not best and images:
        best = images[0]
    return best.get("url") if best else None


def _join_address(parts):
    """Joins address parts WITHOUT duplicates — venues sometimes put the
    city/country inside line1 ("28022 Madrid, Spain"), and the result
    "28022 Madrid, Spain, Madrid, ES" confuses the frontend's
    geocoders (Nominatim sent it into the sea)."""
    out = []
    for p in parts:
        if not p:
            continue
        p = p.strip()
        # ya contenida en algo anterior → sobra
        if any(p.lower() in q.lower() for q in out):
            continue
        # something earlier is contained in this one → the new one replaces it
        out = [q for q in out if q.lower() not in p.lower()]
        out.append(p)
    return ", ".join(out)


def _tm_summary(ev, venue):
    """Synthesised summary when Ticketmaster has no description:
    genre · lineup · venue — much more context than an empty card."""
    classifications = (ev.get("classifications") or [{}])[0]
    chain = " · ".join(
        c.get("name")
        for c in (
            classifications.get("segment"),
            classifications.get("genre"),
            classifications.get("subGenre"),
        )
        if c and c.get("name") and c.get("name") != "Undefined"
    )
    attractions = (ev.get("_embedded") or {}).get("attractions") or []
    lineup = ", ".join(a.get("name") for a in attractions if a.get("name"))

    parts = []
    if chain:
        parts.append(chain)
    if lineup:
        parts.append("Lineup: {}".format(lineup))
    vline = ", ".join(p for p in (
        venue.get("name"), (venue.get("city") or {}).get("name")) if p)
    if vline:
        parts.append("Venue: {}".format(vline))
    return "\n".join(parts) or None


def _tm_prices(ev):
    """Best-effort price for a Ticketmaster event.

    priceRanges can hold several tiers (standard, VIP, resale, fees-only) and
    their order is NOT reliable — blindly taking [0] produced misleading
    numbers in the Discover price filter. So: prefer the 'standard' tier, drop
    non-positive / non-numeric values, and make sure min <= max.
    Returns (price_min, price_max, currency); any field may be None.
    """
    ranges = ev.get("priceRanges") or []
    if not ranges:
        return None, None, None

    def _num(x):
        try:
            v = float(x)
        except (TypeError, ValueError):
            return None
        return v if v > 0 else None  # 0 / negatives are bogus, treat as unknown

    standard = [r for r in ranges if (r.get("type") or "").lower() == "standard"]
    chosen = (standard or ranges)[0]
    pmin = _num(chosen.get("min"))
    pmax = _num(chosen.get("max"))
    if pmin and pmax and pmin > pmax:
        pmin, pmax = pmax, pmin
    currency = chosen.get("currency") if (pmin or pmax) else None
    return pmin, pmax, currency


def _tm_normalize(ev):
    venues = (ev.get("_embedded") or {}).get("venues") or [{}]
    venue = venues[0]
    loc = venue.get("location") or {}

    address = _join_address([
        (venue.get("address") or {}).get("line1"),
        (venue.get("city") or {}).get("name"),
        (venue.get("country") or {}).get("countryCode"),
    ])

    dates = (ev.get("dates") or {}).get("start") or {}
    time_s = (dates.get("localTime") or "")[:5] or None

    prices_min, prices_max, prices_cur = _tm_prices(ev)

    classifications = (ev.get("classifications") or [{}])[0]
    category = ((classifications.get("segment") or {}).get("name")) or None

    # Description with context: the real one if it exists; otherwise the
    # synthesised summary (genre/lineup/venue). pleaseNote (logistics) is
    # appended after it only when it adds something different.
    description = ev.get("info") or ev.get("description") or _tm_summary(ev, venue)
    please_note = ev.get("pleaseNote")
    if please_note and please_note != description:
        description = (
            "{}\n\nNote: {}".format(description, please_note)
            if description else "Note: {}".format(please_note)
        )

    try:
        lat = float(loc["latitude"])
        lng = float(loc["longitude"])
    except (KeyError, TypeError, ValueError):
        lat = lng = None

    return {
        "id":          "tm_{}".format(ev.get("id")),
        "source":      "ticketmaster",
        "title":       ev.get("name"),
        "description": description,
        "date":        dates.get("localDate"),
        "time":        time_s,
        "venue_name":  venue.get("name"),
        "location":    address or venue.get("name") or "",
        "latitude":    lat,
        "longitude":   lng,
        "price_min":   prices_min,
        "price_max":   prices_max,
        "currency":    prices_cur,
        "category":    category,
        "url":         ev.get("url"),
        "image":       _tm_pick_image(ev),
    }


def _fetch_ticketmaster(filters):
    """Returns (events, total). Raises on network/API errors — the caller
    decides the HTTP response."""
    params = {
        "apikey": os.getenv("TICKETMASTER_API_KEY"),
        "size":   filters["size"],
        "page":   filters["page"],
        "sort":   "date,asc",
    }
    if filters.get("q"):
        params["keyword"] = filters["q"]
    if filters.get("city"):
        params["city"] = filters["city"]
    elif filters.get("lat") is not None and filters.get("lng") is not None:
        params["latlong"] = "{},{}".format(filters["lat"], filters["lng"])
        params["radius"] = filters.get("radius") or 40
        params["unit"] = "km"
    if filters.get("start"):
        params["startDateTime"] = "{}T00:00:00Z".format(filters["start"])
    if filters.get("end"):
        params["endDateTime"] = "{}T23:59:59Z".format(filters["end"])
    if filters.get("category") in TM_CATEGORIES:
        params["classificationName"] = TM_CATEGORIES[filters["category"]]

    r = requests.get(TM_BASE, params=params, timeout=8)
    r.raise_for_status()
    data = r.json()

    raw = (data.get("_embedded") or {}).get("events") or []
    total = (data.get("page") or {}).get("totalElements") or len(raw)
    return [_tm_normalize(e) for e in raw], total


# ── Adapter: Nager.Date (official public holidays — free, no key) ────
# Adds travel context: "that day is a national holiday there". Needs
# the country (the frontend resolves it by geocoding the search).
NAGER_BASE = "https://date.nager.at/api/v3/PublicHolidays"


def _fetch_nager(filters):
    country = (filters.get("country") or "").upper()
    # No country, no holidays; and only on page 0 (they aren't paginated —
    # repeating them on every "Load more" would duplicate the cards).
    if not country or filters["page"] > 0:
        return [], 0
    if filters.get("category") not in (None, "misc"):
        return [], 0

    today = dt.date.today()
    start = filters.get("start") or today.isoformat()
    end = filters.get("end") or (today + dt.timedelta(days=60)).isoformat()

    events = []
    for year in sorted({int(start[:4]), int(end[:4])}):
        r = requests.get("{}/{}/{}".format(NAGER_BASE, year, country), timeout=8)
        r.raise_for_status()
        for h in r.json() or []:
            d = h.get("date")
            if not d or d < start or d > end:
                continue
            title = h.get("localName") or h.get("name")
            if filters.get("q") and filters["q"].lower() not in (title or "").lower():
                continue
            events.append({
                "id":          "ng_{}_{}".format(country, d),
                "source":      "nager",
                "title":       title,
                "description": "Public holiday in {} ({}).".format(
                    country, h.get("name")),
                "date":        d,
                "time":        None,
                "venue_name":  None,
                "location":    country,
                "latitude":    None,
                "longitude":   None,
                "price_min":   None,
                "price_max":   None,
                "currency":    None,
                "category":    "Holiday",
                "url":         None,
                "image":       None,
            })
    return events, len(events)


# ── Adapter: Calendarific (extended holidays — free key) ────
# Redundant with Nager for national holidays (the endpoint dedupes by
# title+date); adds local/religious holidays. Only active with
# CALENDARIFIC_API_KEY in the environment.
CALENDARIFIC_BASE = "https://calendarific.com/api/v2/holidays"


def _fetch_calendarific(filters):
    country = (filters.get("country") or "").upper()
    if not country or filters["page"] > 0:
        return [], 0
    if filters.get("category") not in (None, "misc"):
        return [], 0

    today = dt.date.today()
    start = filters.get("start") or today.isoformat()
    end = filters.get("end") or (today + dt.timedelta(days=60)).isoformat()

    events = []
    for year in sorted({int(start[:4]), int(end[:4])}):
        r = requests.get(CALENDARIFIC_BASE, params={
            "api_key": os.getenv("CALENDARIFIC_API_KEY"),
            "country": country,
            "year": year,
        }, timeout=8)
        r.raise_for_status()
        holidays = (((r.json() or {}).get("response")) or {}).get("holidays") or []
        for h in holidays:
            d = ((h.get("date") or {}).get("iso") or "")[:10]
            if not d or d < start or d > end:
                continue
            title = h.get("name")
            if filters.get("q") and filters["q"].lower() not in (title or "").lower():
                continue
            events.append({
                "id":          "cal_{}_{}_{}".format(country, d, abs(hash(title)) % 10**8),
                "source":      "calendarific",
                "title":       title,
                "description": h.get("description"),
                "date":        d,
                "time":        None,
                "venue_name":  None,
                "location":    country,
                "latitude":    None,
                "longitude":   None,
                "price_min":   None,
                "price_max":   None,
                "currency":    None,
                "category":    "Holiday",
                "url":         None,
                "image":       None,
            })
    return events, len(events)


# ── Adapter: PredictHQ (global aggregator — trial/paid token) ──
# Only active with PREDICTHQ_TOKEN. Works by coordinates (the frontend
# already sends them in city mode too, geocoded).
PHQ_BASE = "https://api.predicthq.com/v1/events/"

PHQ_CATEGORIES = {
    "music":  "concerts,festivals",
    "sports": "sports",
    "arts":   "performing-arts,expos",
    "film":   "performing-arts",
    "misc":   "community,conferences,expos",
}


def _fetch_predicthq(filters):
    if filters.get("lat") is None or filters.get("lng") is None:
        return [], 0

    params = {
        "limit":  filters["size"],
        "offset": filters["page"] * filters["size"],
        "sort":   "start",
        "within": "{}km@{},{}".format(
            filters.get("radius") or 40, filters["lat"], filters["lng"]),
    }
    if filters.get("q"):
        params["q"] = filters["q"]
    if filters.get("start"):
        params["active.gte"] = filters["start"]
    if filters.get("end"):
        params["active.lte"] = filters["end"]
    if filters.get("category") in PHQ_CATEGORIES:
        params["category"] = PHQ_CATEGORIES[filters["category"]]

    r = requests.get(PHQ_BASE, params=params, timeout=8, headers={
        "Authorization": "Bearer {}".format(os.getenv("PREDICTHQ_TOKEN")),
        "Accept": "application/json",
    })
    r.raise_for_status()
    data = r.json() or {}

    events = []
    for ev in data.get("results") or []:
        start = ev.get("start") or ""
        location = ev.get("location") or [None, None]  # [lng, lat]
        venue = next(
            (e for e in (ev.get("entities") or []) if e.get("type") == "venue"),
            {},
        )
        time_s = start[11:16] if len(start) >= 16 else None
        events.append({
            "id":          "phq_{}".format(ev.get("id")),
            "source":      "predicthq",
            "title":       ev.get("title"),
            "description": ev.get("description") or ", ".join(ev.get("labels") or []) or None,
            "date":        start[:10] or None,
            "time":        None if time_s == "00:00" else time_s,
            "venue_name":  venue.get("name"),
            "location":    venue.get("formatted_address") or "",
            "latitude":    location[1],
            "longitude":   location[0],
            "price_min":   None,
            "price_max":   None,
            "currency":    None,
            "category":    (ev.get("category") or "").replace("-", " ").title() or None,
            "url":         None,
            "image":       None,
        })
    return events, data.get("count") or len(events)


# ── Adapter: HasData Google Events (long-tail coverage) ──────
# Google Events aggregates what no direct API has: public Facebook
# events, venues, city halls, Meetup, RA/Dice/Fever when Google indexes
# them. It's the layer with the WIDEST coverage. Enabled with
# HASDATA_API_KEY.
#
# Quirks the normaliser absorbs:
#   - TEXT dates without a year ("Sat, Jul 4, 8 – 11 PM") → _parse_google_date
#     infers the (future) year and the time; if it can't, it leaves the date
#     empty (editable in the modal).
#   - NO lat/lng → the cards won't flyTo, but when the quest is created
#     EventModal geocodes the address just like a manual event.
#   - Address mixed with the venue → split apart (same rule as v18).
#   - It's TEXT-based: it needs a place name (`place`); in near-me the
#     frontend resolves it by reverse geocoding.
HASDATA_GEVENTS_URL = "https://api.hasdata.com/scrape/google/events"

_MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug",
     "sep", "oct", "nov", "dec"], 1)}

# query word per category (Google Events filters by text, not by enum)
HASDATA_CATEGORY_Q = {
    "music":  "concerts",
    "sports": "sports events",
    "arts":   "theatre",
    "film":   "film screenings",
    "misc":   "events",
}


def _roll_future(year, month, day):
    """ISO from (year?, month, day). No year: current year, and if that
    lands >30 days in the past, roll over to the next one (events look
    forward). None if the date is invalid (e.g. 31 February from junk text)."""
    today = dt.date.today()
    try:
        if year:
            return dt.date(year, month, day).isoformat()
        cand = dt.date(today.year, month, day)
        if cand < today - dt.timedelta(days=30):
            cand = dt.date(today.year + 1, month, day)
        return cand.isoformat()
    except ValueError:
        return None


def _extract_datetime(text):
    """('YYYY-MM-DD'|None, 'HH:MM'|None) by scanning free text. Covers the
    formats Google puts both in the date block and in the listing body:
    ISO, month-name+day, day+month-name (European order) and numeric
    D/M/Y. Best-effort — the field stays editable."""
    import re
    if not text:
        return None, None
    t = str(text)
    date_iso = None

    # 1. ISO  2026-07-04
    m = re.search(r"\b(20\d{2})-(\d{1,2})-(\d{1,2})\b", t)
    if m:
        try:
            date_iso = dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3))).isoformat()
        except ValueError:
            pass

    # 2. Month name + day (+ optional year): "Jul 4", "July 4, 2026"
    if not date_iso:
        m = re.search(
            r"(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\.?\s+(\d{1,2})"
            r"(?:st|nd|rd|th)?(?:,?\s*(20\d{2}))?", t, re.I)
        if m:
            date_iso = _roll_future(
                int(m.group(3)) if m.group(3) else None,
                _MONTHS[m.group(1).lower()[:3]], int(m.group(2)))

    # 3. Day + month name (European order): "4 Jul", "4 July 2026"
    if not date_iso:
        m = re.search(
            r"\b(\d{1,2})(?:st|nd|rd|th)?\s+"
            r"(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\.?"
            r"(?:,?\s*(20\d{2}))?", t, re.I)
        if m:
            date_iso = _roll_future(
                int(m.group(3)) if m.group(3) else None,
                _MONTHS[m.group(2).lower()[:3]], int(m.group(1)))

    # 4. Numeric European D/M/Y or D.M.Y
    if not date_iso:
        m = re.search(r"\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b", t)
        if m:
            try:
                date_iso = dt.date(
                    int(m.group(3)), int(m.group(2)), int(m.group(1))).isoformat()
            except ValueError:
                pass

    return date_iso, _extract_time(t)


def _hhmm(hour, minute, ap):
    """Converts (hour, min, 'a'|'p'|None) to 'HH:MM', or None if invalid."""
    if ap == "p" and hour != 12:
        hour += 12
    elif ap == "a" and hour == 12:
        hour = 0
    if 0 <= hour <= 23 and 0 <= minute <= 59:
        return "{:02d}:{:02d}".format(hour, minute)
    return None


def _extract_time(t):
    """'HH:MM'|None from text. The key is the START time: Google gives
    ranges like "5:00 – 11:59 PM" or "8 – 11 PM" where am/pm appears
    ONLY at the end → it has to be applied to the FIRST time (otherwise
    we picked 23:59 instead of 17:00)."""
    import re
    # 1. Range "H[:MM] – H[:MM] am/pm" → first time, meridiem from the end.
    rng = re.search(
        r"\b(\d{1,2})(?::(\d{2}))?\s*[–\-—]\s*\d{1,2}(?::\d{2})?\s*([ap])\.?m\.?",
        t, re.I)
    if rng:
        out = _hhmm(int(rng.group(1)), int(rng.group(2) or 0),
                    rng.group(3).lower())
        if out:
            return out
    # 2. Single time with meridiem: "8 PM", "8:30 pm".
    m = re.search(r"\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?", t, re.I)
    if m:
        out = _hhmm(int(m.group(1)), int(m.group(2) or 0), m.group(3).lower())
        if out:
            return out
    # 3. 24h: "20:30".
    m = re.search(r"\b([01]?\d|2[0-3]):([0-5]\d)\b", t)
    if m:
        return "{:02d}:{:02d}".format(int(m.group(1)), int(m.group(2)))
    return None


def _parse_google_date(date_obj):
    """Pulls the date/time out of Google Events' date block."""
    if not date_obj:
        return None, None
    if isinstance(date_obj, dict):
        text = "{} {}".format(
            date_obj.get("startDate") or date_obj.get("start_date") or "",
            date_obj.get("when") or "")
    else:
        text = str(date_obj)
    return _extract_datetime(text)


def _hd_get(d, *keys):
    """First non-null value among several keys — HasData mixes
    camelCase and snake_case depending on the endpoint."""
    for k in keys:
        if isinstance(d, dict) and d.get(k) is not None:
            return d[k]
    return None


def _hd_normalize(ev):
    venue = _hd_get(ev, "venue") or {}
    venue_name = venue.get("name") if isinstance(venue, dict) else None

    address = _hd_get(ev, "address") or []
    if isinstance(address, str):
        address = [address]
    # Strip the venue from the first segment so it doesn't break the geocoder.
    loc_parts = list(address)
    if venue_name and loc_parts and venue_name.lower() in (loc_parts[0] or "").lower():
        loc_parts[0] = (loc_parts[0].replace(venue_name, "").strip(" ,")) or None
    location = _join_address(loc_parts)

    date_iso, time_hhmm = _parse_google_date(_hd_get(ev, "date"))

    # Fallback: if Google gave no date in its block, look for it in the
    # listing text (title + description). Best-effort and editable.
    if not date_iso:
        d2, t2 = _extract_datetime(
            "{} {}".format(ev.get("title") or "", _hd_get(ev, "description") or ""))
        date_iso = d2
        time_hhmm = time_hhmm or t2

    # Default time when there's a day but no time: 09:00 ("that day").
    if date_iso and not time_hhmm:
        time_hhmm = "09:00"

    return {
        "id":          "hd_{}".format(abs(hash(
            (ev.get("title"), str(_hd_get(ev, "date")), _hd_get(ev, "link"))
        )) % 10**12),
        "source":      "google",
        "title":       ev.get("title"),
        "description": _hd_get(ev, "description"),
        "date":        date_iso,
        "time":        time_hhmm,
        "venue_name":  venue_name or (loc_parts[0] if loc_parts else None),
        "location":    location,
        "latitude":    None,
        "longitude":   None,
        "price_min":   None,
        "price_max":   None,
        "currency":    None,
        "category":    None,
        "url":         _hd_get(ev, "link", "ticketLink"),
        "image":       _hd_get(ev, "thumbnail", "image"),
    }


def _fetch_hasdata(filters):
    place = filters.get("place") or filters.get("city")
    if not place:
        # Google Events is text-based: no place name, no search.
        return [], 0

    cat_word = HASDATA_CATEGORY_Q.get(filters.get("category"), "events")
    query = "{} in {}".format(cat_word, place)
    if filters.get("q"):
        query = "{} {}".format(filters["q"], query)

    params = {
        "q": query,
        # Google paginates by offset in multiples of 10.
        "start": filters["page"] * 10,
    }
    r = requests.get(HASDATA_GEVENTS_URL, params=params, timeout=12, headers={
        "x-api-key": os.getenv("HASDATA_API_KEY"),
        "Accept": "application/json",
    })
    r.raise_for_status()
    data = r.json() or {}

    raw = (data.get("eventsResults") or data.get("events_results")
           or data.get("events") or [])
    events = [_hd_normalize(e) for e in raw if e.get("title")]
    return events, len(events)


# Provider registry: (name, fetch, is_configured).
# To add one: write its _fetch_* (same contract) and add it here.
#
# Knowingly ruled out: Eventbrite (its public search API was removed
# in 2020), Sportradar (enterprise contracts only),
# API-Football/TheSportsDB (no geographic search — they go by league or
# team, a different UX), GDELT (news, not events — a future "news" layer).
PROVIDERS = [
    ("ticketmaster", _fetch_ticketmaster,
     lambda: bool(os.getenv("TICKETMASTER_API_KEY"))),
    ("predicthq", _fetch_predicthq,
     lambda: bool(os.getenv("PREDICTHQ_TOKEN"))),
    ("google", _fetch_hasdata,
     lambda: bool(os.getenv("HASDATA_API_KEY"))),
    ("nager", _fetch_nager,
     lambda: True),  # free and keyless — always on
    ("calendarific", _fetch_calendarific,
     lambda: bool(os.getenv("CALENDARIFIC_API_KEY"))),
]


# ── Endpoint ─────────────────────────────────────────────────
def _internal_discover_events(filters):
    """Public events created by business/influencer accounts, shaped like
    provider results so they render in the same Discover list. Filtered by
    keyword, date range and (near-me) distance. Best-effort: never raises."""
    try:
        from api.models import Event, User
        from math import radians, sin, cos, asin, sqrt
    except Exception:
        return []

    def _haversine(lat1, lng1, lat2, lng2):
        r = 6371.0
        dlat = radians(lat2 - lat1)
        dlng = radians(lng2 - lng1)
        a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlng / 2) ** 2
        return 2 * r * asin(sqrt(a))

    try:
        rows = (Event.query.join(User, Event.creator_id == User.id)
                .filter(Event.is_public.is_(True))
                .filter(User.account_type.in_(("business", "influencer")))
                .all())
    except Exception:
        return []

    q = (filters.get("q") or "").strip().lower()
    start = filters.get("start")
    end = filters.get("end")
    lat = filters.get("lat")
    lng = filters.get("lng")
    radius = filters.get("radius") or 40
    place = (filters.get("place") or filters.get("city") or "").strip().lower()

    out = []
    for ev in rows:
        if q and q not in ((ev.title or "") + " " + (ev.location or "")).lower():
            continue
        if start and ev.date and ev.date < start:
            continue
        if end and ev.date and ev.date > end:
            continue
        # Geo filter: near-me uses distance; city/trip uses a location match.
        if lat is not None and lng is not None:
            if ev.latitude is None or ev.longitude is None:
                continue
            if _haversine(lat, lng, ev.latitude, ev.longitude) > radius:
                continue
        elif place:
            if place not in (ev.location or "").lower():
                continue
        out.append({
            "id":         "sq-{}".format(ev.id),
            "title":      ev.title or "(untitled)",
            "date":       ev.date,
            "time":       ev.time,
            "location":   ev.location,
            "venue_name": None,
            "latitude":   ev.latitude,
            "longitude":  ev.longitude,
            "image":      ev.image,
            "url":        None,
            "source":     "SideQuest",
            "category":   None,
            # Pro-set ticket price (Phase 3). NULL = free event → no badge.
            "price_min":  ev.price,
            "price_max":  ev.price,
            "currency":   "EUR" if ev.price is not None else None,
            "incomplete": not ev.date,
        })
    return out


@discover_bp.route("/events", methods=["GET"])
@jwt_required()
def discover_events():
    """Query params:
      city      travel mode ("Madrid", "Paris"...)
      lat, lng  "near me" mode (ignored if city is given)
      radius    km around lat/lng (default 40)
      start,end dates YYYY-MM-DD
      category  music | sports | arts | film | misc
      page      provider page (default 0)
    """
    configured = [p for p in PROVIDERS if p[2]()]

    def _f(name, cast=str):
        v = (request.args.get(name) or "").strip()
        if not v:
            return None
        try:
            return cast(v)
        except (TypeError, ValueError):
            return None

    filters = {
        "q":        _f("q"),
        "city":     _f("city"),
        "lat":      _f("lat", float),
        "lng":      _f("lng", float),
        "radius":   _f("radius", int),
        "start":    _f("start"),
        "end":      _f("end"),
        "category": _f("category"),
        # ISO-3166 alpha-2 ("ES", "FR"…) — the frontend resolves it by
        # geocoding the search; the holiday providers use it.
        "country":  _f("country"),
        # Readable place name ("Madrid", "Esch-sur-Alzette") — in city mode
        # = what was typed; in near-me = reverse-geocoded.
        # Used by HasData/Google Events (text search).
        "place":    _f("place"),
        "page":     _f("page", int) or 0,
        "size":     20,
    }
    if not filters["city"] and (filters["lat"] is None or filters["lng"] is None):
        return jsonify({"msg": "city or lat+lng is required"}), 400

    # Internal events created by businesses/influencers — always fresh,
    # shown alongside the external providers' results.
    internal = _internal_discover_events(filters)

    cache_key = tuple(sorted((k, str(v)) for k, v in filters.items()))
    cached = _cache_get(cache_key)
    if cached:
        merged = dict(cached)
        ext = cached.get("events", [])
        # Internal events are never cached (always fresh). Merge them with
        # the cached external results, drop any external duplicate of an
        # internal event, then apply the SAME ordering as the fresh path:
        # by date first, internal-before-external within the same date,
        # then by time. Incomplete (dateless) events fall to the end.
        seen_ids = {e.get("id") for e in internal}
        combined = internal + [e for e in ext if e.get("id") not in seen_ids]
        combined.sort(key=lambda e: (
            e.get("date") or "9999-12-31",
            0 if e.get("source") == "SideQuest" else 1,
            e.get("time") or "99:99"))
        merged["events"] = combined
        merged["total"] = (cached.get("total", len(ext))) + len(internal)
        return jsonify(merged), 200

    events, total, statuses = [], 0, {}
    for name, fetch, _ in configured:
        try:
            evs, tot = fetch(filters)
            events.extend(evs)
            total += tot
            statuses[name] = "ok"
        except Exception as exc:
            # One provider being down doesn't kill the whole search — but the
            # reason DOES go to the server log for diagnosis
            # (invalid key → 401, rejected parameter → 400, etc.).
            print("[discover] provider '{}' failed: {}".format(name, exc))
            statuses[name] = "error"

    # Merge internal SideQuest events (created by businesses/influencers)
    # in front of the providers' results.
    events = internal + events
    total += len(internal)

    if not events and statuses and all(s == "error" for s in statuses.values()):
        return jsonify({"msg": "Event providers are unreachable right now"}), 502

    # Dedupe across providers (e.g. Nager and Calendarific repeat the
    # national holidays): first appearance wins, by title+date.
    seen = set()
    deduped = []
    for e in events:
        key = ((e.get("title") or "").strip().lower(), e.get("date"))
        if key in seen:
            continue
        seen.add(key)
        deduped.append(e)
    events = deduped

    # Batch 7X6 — Date-range filter on the SERVER for ALL providers.
    # Essential for Google/HasData (its API doesn't accept an arbitrary
    # range, only today/week/month) and a safety net for the rest. Dates
    # are ISO ("YYYY-MM-DD") → comparing as strings is comparing
    # chronologically. Events WITHOUT a date (incomplete) are NOT filtered
    # here: they stay available through the frontend toggle.
    start = filters.get("start")
    end = filters.get("end")
    if start or end:
        def _in_range(e):
            d = e.get("date")
            if not d:
                return True  # incomplete → can't be compared, kept
            if start and d < start:
                return False
            if end and d > end:
                return False
            return True
        events = [e for e in events if _in_range(e)]

    # Batch 7X5 — "incomplete details" flag (no date after every extraction
    # attempt). The frontend hides them by default and shows them only
    # with the "Show events missing a date" toggle. Generic: covers any
    # provider, not just Google.
    for e in events:
        e["incomplete"] = not e.get("date")

    # Order: by date first; within the SAME date, SideQuest's internal
    # events (created by businesses/influencers) come BEFORE external
    # ones; then by time. Incomplete ones (no date) fall to the end
    # ("9999-12-31"). source == "SideQuest" => 0 (first).
    events.sort(key=lambda e: (
        e.get("date") or "9999-12-31",
        0 if e.get("source") == "SideQuest" else 1,
        e.get("time") or "99:99"))

    payload = {
        "events": events,
        "page": filters["page"],
        "total": total,
        "providers": statuses,
    }
    _cache_set(cache_key, payload)
    return jsonify(payload), 200
