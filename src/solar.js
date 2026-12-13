/* solar.js — where the sun is, computed here, not fetched.
 *
 * Low-precision solar position (Meeus, "Astronomical Algorithms" ch. 25 short form).
 * Error is under 0.02° for the years around now, which is 20x tighter than the
 * 0.833° refraction allowance already built into the sunrise convention.
 *
 * Exposed as window.Solar. */
(function () {
  const RAD = Math.PI / 180;
  const DEG = 180 / Math.PI;

  // Apparent elevation of the sun's centre at the moment of "sunrise" / "sunset".
  const HORIZON = -0.833;
  // Civil twilight: the sun is 6° below the horizon.
  const CIVIL = -6.0;

  function daysSinceJ2000(ms) {
    return ms / 86400000 - 10957.5; // JD(ms/86400000+2440587.5) - 2451545.0
  }

  /** Sun elevation (degrees) and azimuth (degrees clockwise from north). */
  function position(ms, lat, lon) {
    const n = daysSinceJ2000(ms);
    const L = (280.460 + 0.9856474 * n) % 360;
    const g = ((357.528 + 0.9856003 * n) % 360) * RAD;
    const lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
    const eps = (23.439 - 0.0000004 * n) * RAD;

    const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
    const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));

    const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
    const lst = (gmst + lon / 15 + 24) % 24;
    const ha = lst * 15 * RAD - ra;

    const latR = lat * RAD;
    const sinEl = Math.sin(latR) * Math.sin(dec) + Math.cos(latR) * Math.cos(dec) * Math.cos(ha);
    const el = Math.asin(Math.max(-1, Math.min(1, sinEl))) * DEG;
    const cosAz = (Math.sin(dec) - Math.sin(latR) * sinEl) / (Math.cos(latR) * Math.cos(el * RAD));
    let az = Math.acos(Math.max(-1, Math.min(1, cosAz))) * DEG;
    if (Math.sin(ha) > 0) az = 360 - az;
    return { elevation: el, azimuth: az };
  }

  /** Bisect the instant where the sun crosses `threshold` degrees, inside [a, b]. */
  function crossing(a, b, lat, lon, threshold) {
    let lo = a, hi = b;
    let loEl = position(lo, lat, lon).elevation - threshold;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const midEl = position(mid, lat, lon).elevation - threshold;
      if ((loEl <= 0) === (midEl <= 0)) { lo = mid; loEl = midEl; } else { hi = mid; }
    }
    return (lo + hi) / 2;
  }

  /**
   * Sun events for the local calendar day that contains `dayStartMs`.
   * dayStartMs must be local midnight expressed as an absolute instant.
   * Returns { sunrise, sunset, civilDawn, civilDusk, polar: 'day'|'night'|null }
   */
  function dayEvents(dayStartMs, lat, lon) {
    const step = 5 * 60000;
    const out = {};
    const scan = (threshold, rising) => {
      let prev = position(dayStartMs, lat, lon).elevation - threshold;
      for (let t = dayStartMs + step; t <= dayStartMs + 86400000 + step; t += step) {
        const cur = position(t, lat, lon).elevation - threshold;
        const up = rising ? (prev <= 0 && cur > 0) : (prev > 0 && cur <= 0);
        if (up) return crossing(t - step, t, lat, lon, threshold);
        prev = cur;
      }
      return null;
    };
    out.civilDawn = scan(CIVIL, true);
    out.sunrise = scan(HORIZON, true);
    out.sunset = scan(HORIZON, false);
    out.civilDusk = scan(CIVIL, false);
    out.polar = out.sunrise == null && out.sunset == null
      ? (position(dayStartMs + 43200000, lat, lon).elevation > HORIZON ? 'day' : 'night')
      : null;
    return out;
  }

  window.Solar = { position, dayEvents, HORIZON, CIVIL };
})();
