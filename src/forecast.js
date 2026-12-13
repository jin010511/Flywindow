/* forecast.js — the real numbers, and an honest label when they are not fresh.
 *
 * Source: Open-Meteo forecast API (no key, CORS-enabled). Ten-minute cache in
 * localStorage, two retries with jitter, a per-host circuit breaker after five
 * failures, and a bundled capture for when the network is gone. Every load says
 * which of those it came from, and the UI prints that label rather than hiding it.
 *
 * Exposed as window.Forecast. */
(function () {
  const API = 'https://api.open-meteo.com/v1/forecast';
  const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
  const HOURLY = 'temperature_2m,relative_humidity_2m,precipitation_probability,precipitation,weather_code,cloud_cover,visibility,wind_speed_10m,wind_gusts_10m,wind_direction_10m';
  const TTL = 10 * 60 * 1000;
  const KEY = 'flywindow.forecast.v1';

  const health = { fails: 0, openUntil: 0 };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function getJSON(url, attempt = 0) {
    if (Date.now() < health.openUntil) throw new Error('circuit open');
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      health.fails = 0;
      return await res.json();
    } catch (err) {
      health.fails += 1;
      if (health.fails >= 5) health.openUntil = Date.now() + 60000;
      if (attempt < 2) { await sleep(400 + Math.random() * 700); return getJSON(url, attempt + 1); }
      throw err;
    }
  }

  function cacheRead(lat, lon) {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const o = JSON.parse(raw);
      if (Math.abs(o.lat - lat) > 0.02 || Math.abs(o.lon - lon) > 0.02) return null;
      if (Date.now() - o.at > TTL) return null;
      return o;
    } catch (e) { return null; }
  }

  function cacheWrite(lat, lon, payload) {
    try { localStorage.setItem(KEY, JSON.stringify({ lat, lon, at: Date.now(), payload })); } catch (e) {}
  }

  async function geocode(name) {
    const url = `${GEO}?name=${encodeURIComponent(name)}&count=1&language=en&format=json`;
    const d = await getJSON(url);
    if (!d.results || !d.results.length) return null;
    const r = d.results[0];
    return {
      name: [r.name, r.admin1, r.country_code].filter(Boolean).join(', '),
      lat: r.latitude, lon: r.longitude, timezone: r.timezone, elevation: r.elevation
    };
  }

  function parseLocal(iso, offsetSec) {
    // "2026-12-13T07:00" is the location's wall clock; offset makes it absolute.
    const [d, t] = iso.split('T');
    const [y, mo, da] = d.split('-').map(Number);
    const [h, mi] = t.split(':').map(Number);
    return Date.UTC(y, mo - 1, da, h, mi) - offsetSec * 1000;
  }

  async function load(lat, lon, hours = 48) {
    const url = `${API}?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      `&hourly=${HOURLY}&wind_speed_unit=ms&forecast_days=3&timezone=auto`;

    const hit = cacheRead(lat, lon);
    if (hit) return { ...hit.payload, source: 'cached', fetchedAt: hit.at };

    try {
      const d = await getJSON(url);
      const payload = shape(d);
      cacheWrite(lat, lon, payload);
      return { ...payload, source: 'live', fetchedAt: Date.now() };
    } catch (err) {
      const stale = (() => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } })();
      if (stale) return { ...stale.payload, source: 'cached', fetchedAt: stale.at, stale: true };
      const sample = await sampleForecast();
      return { ...sample, source: 'sample', fetchedAt: null, error: String(err && err.message || err) };
    }
  }

  function shape(d) {
    const off = d.utc_offset_seconds || 0;
    const h = d.hourly;
    const rows = h.time.map((iso, i) => ({
      ms: parseLocal(iso, off),
      wind: num(h.wind_speed_10m[i]),
      gust: num(h.wind_gusts_10m[i]),
      temp: num(h.temperature_2m[i]),
      precipProb: num(h.precipitation_probability[i]),
      precip: num(h.precipitation[i]),
      vis: num(h.visibility[i]),
      cloud: num(h.cloud_cover[i]),
      rh: num(h.relative_humidity_2m[i])
    }));
    return {
      timezone: d.timezone,
      timezoneAbbr: d.timezone_abbreviation,
      utcOffset: off,
      elevation: d.elevation,
      rows
    };
  }

  const num = (v) => (v === null || v === undefined || Number.isNaN(v) ? null : Number(v));

  function lerp(a, b, t) {
    if (a == null || b == null) return a == null ? b : a;
    return a + (b - a) * t;
  }

  function fmt(ms, timezone, opts) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour12: false, ...opts }).format(new Date(ms));
  }

  /**
   * 15-minute steps for the next `hours`, each with its own weather and sun.
   * Interpolating is deliberate: a pilot flies at 14:20, not at 14:00.
   */
  function buildSteps(fc, lat, lon, hours = 48, fromMs = Date.now()) {
    const rows = fc.rows;
    const quarter = 15 * 60000;
    const start = Math.ceil(fromMs / quarter) * quarter;
    const end = start + hours * 3600000;
    const steps = [];
    let i = 0;
    for (let t = start; t <= end; t += quarter) {
      while (i < rows.length - 2 && rows[i + 1].ms <= t) i++;
      const a = rows[i], b = rows[i + 1] || rows[i];
      const span = Math.max(1, b.ms - a.ms);
      const k = Math.max(0, Math.min(1, (t - a.ms) / span));
      const sun = window.Solar.position(t, lat, lon);
      steps.push({
        ms: t,
        label: fmt(t, fc.timezone, { hour: '2-digit', minute: '2-digit' }),
        day: fmt(t, fc.timezone, { weekday: 'short', day: 'numeric' }),
        wind: lerp(a.wind, b.wind, k),
        gust: lerp(a.gust, b.gust, k),
        temp: lerp(a.temp, b.temp, k),
        precipProb: lerp(a.precipProb, b.precipProb, k),
        precip: lerp(a.precip, b.precip, k),
        vis: lerp(a.vis, b.vis, k),
        cloud: lerp(a.cloud, b.cloud, k),
        sunEl: sun.elevation
      });
    }
    return steps;
  }

  let sampleCache = null;
  async function sampleForecast() {
    if (sampleCache) return sampleCache;
    const res = await fetch('data/sample-forecast.json');
    if (!res.ok) throw new Error('no sample forecast');
    const d = await res.json();
    sampleCache = shape(d);
    return sampleCache;
  }

  window.Forecast = { load, geocode, buildSteps, fmt, shape, health };
})();
