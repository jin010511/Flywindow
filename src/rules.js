/* rules.js — the part of FlyWindow that is allowed to say no.
 *
 * A rule pack is data plus small predicates. Every finding carries the clause it
 * came from, so a pilot can read the limit rather than trust the desk. Nothing in
 * here reads the model output: the verdict is closed before any language model runs.
 *
 * Exposed as window.Rules. */
(function () {
  const MS = 1 / 3.6;            // km/h -> m/s
  const SM = 1609.344;           // statute mile in metres
  const M_PER_FT = 0.3048;

  const order = { BLOCK: 3, CAUTION: 2, READ: 1, PASS: 0 };

  // ---------------------------------------------------------------- helpers
  function f(sev, id, title, detail, cite, value) {
    return { kind: sev, id, title, detail, cite: cite || '', value: value == null ? '' : value };
  }

  /** Wind and gust against the airframe's own published limit. */
  function airframeWind(ctx, s) {
    const limit = ctx.windLimit;
    const out = [];
    if (s.wind != null && s.wind >= limit) {
      out.push(f('BLOCK', 'WIND_EXCEED', `Sustained wind ${s.wind.toFixed(1)} m/s is at or over the airframe limit`,
        `The manual for this class states ${limit.toFixed(1)} m/s. Flying at the limit leaves no margin to recover.`,
        'Airframe manual', `${s.wind.toFixed(1)} / ${limit.toFixed(1)} m/s`));
    }
    if (s.gust != null && s.gust >= limit) {
      out.push(f('BLOCK', 'GUST_EXCEED', `Gusts ${s.gust.toFixed(1)} m/s are past the airframe limit`,
        `Forecast gust peak today reaches the ${limit.toFixed(1)} m/s ceiling in the manual. A gust is what actually takes the aircraft.`,
        'Airframe manual', `${s.gust.toFixed(1)} / ${limit.toFixed(1)} m/s`));
    } else if (s.gust != null && s.gust >= limit * 0.75) {
      out.push(f('CAUTION', 'GUST_MARGIN_LOW', `Gust margin only ${Math.round((1 - s.gust / limit) * 100)}%`,
        `Gusts of ${s.gust.toFixed(1)} m/s against a ${limit.toFixed(1)} m/s limit. Fly only if the route has an easy abort.`,
        'Airframe manual', `${s.gust.toFixed(1)} m/s`));
    } else if (s.gust != null && s.wind != null) {
      out.push(f('PASS', 'WIND_OK', `Wind and gusts inside the airframe limit`,
        `Sustained ${s.wind.toFixed(1)} m/s, gusts ${s.gust.toFixed(1)} m/s, limit ${limit.toFixed(1)} m/s.`,
        'Airframe manual', `${s.gust.toFixed(1)} m/s`));
    }
    return out;
  }

  /**
   * Precipitation. The amount and the probability are two different numbers and the
   * finding has to say which one it used: 0.06 mm/h at a 4% chance is not "likely",
   * it is a trace, and calling it likely is how a desk loses a pilot's trust.
   */
  function precipitation(ctx, s) {
    const p = s.precipProb;
    const amt = s.precip;
    const pct = p == null ? null : Math.round(p);
    const mm = amt == null ? null : Math.round(amt * 100) / 100;
    if (mm != null && mm >= 0.1) {
      return [f('BLOCK', 'PRECIP', `Forecast rain ${mm} mm in this hour`,
        `No consumer airframe here is rated for rain; water ingress takes the motor before it takes the link. Forecast chance ${pct == null ? 'not given' : pct + '%'}.`,
        'Forecast (Open-Meteo)', `${mm} mm/h`)];
    }
    if (pct != null && pct >= 40) {
      return [f('BLOCK', 'PRECIP', `Precipitation likely (${pct}%)`,
        `Only ${mm == null ? 'no amount' : mm + ' mm'} forecast, but a 40% chance over the route is a gamble the airframe is not rated for.`,
        'Forecast (Open-Meteo)', `${pct}%`)];
    }
    if (mm != null && mm > 0.02) {
      return [f('CAUTION', 'PRECIP_TRACE', `Trace precipitation possible (${mm} mm, ${pct == null ? '—' : pct + '%'})`,
        'Under the 0.1 mm/h stop line, but a route with no shelter is a bad place to find out whether the forecast was right.',
        'Forecast (Open-Meteo)', `${mm} mm/h`)];
    }
    if (pct == null && mm == null) return [f('READ', 'PRECIP_UNKNOWN', 'Precipitation missing from the forecast',
      'No amount and no probability means no evidence. That is a check, not a pass.', 'Forecast (Open-Meteo)', '')];
    if (pct != null && pct >= 15) {
      return [f('CAUTION', 'PRECIP_RISK', `Small chance of precipitation (${pct}%)`,
        'Below the 40% stop line, but a route with no shelter is a bad place to test it.', 'Forecast (Open-Meteo)', `${pct}%`)];
    }
    return [f('PASS', 'PRECIP_CLEAR', 'No precipitation expected',
      `${mm == null ? 'No amount' : mm + ' mm'} and ${pct == null ? 'no probability' : pct + '%'} chance in this hour.`,
      'Forecast (Open-Meteo)', `${pct == null ? '0' : pct}%`)];
  }

  function temperature(ctx, s) {
    if (s.temp == null) return [];
    if (s.temp <= -10) return [f('BLOCK', 'TEMP_COLD', `${s.temp.toFixed(0)} °C is below the battery's operating floor`,
      'Cells lose usable capacity fast below −10 °C; the published voltage sag makes an early landing the only outcome.', 'Airframe manual', `${s.temp.toFixed(0)} °C`)];
    if (s.temp <= 0) return [f('CAUTION', 'TEMP_LOW', `${s.temp.toFixed(0)} °C — expect reduced endurance`,
      'Battery capacity falls in the cold and the reserve you planned is not there. Warm the packs first.', 'Airframe manual', `${s.temp.toFixed(0)} °C`)];
    if (s.temp >= 40) return [f('CAUTION', 'TEMP_HIGH', `${s.temp.toFixed(0)} °C — thermal risk`,
      'Hot cells and a hot link both derate. Shorten the leg and watch motor temperature.', 'Airframe manual', `${s.temp.toFixed(0)} °C`)];
    return [];
  }

  // ---------------------------------------------------------------- pack: FAA
  const faa107 = {
    key: 'faa107',
    name: 'FAA Part 107',
    notes: 'Title 14 CFR Part 107, small unmanned aircraft. Clause text quoted from the eCFR.',
    rules: [
      function altitude(ctx) {
        const ft = ctx.altitude / M_PER_FT;
        if (ft > 400) return [f('BLOCK', 'ALT_400', `Planned ${Math.round(ft)} ft AGL is above the 400 ft ceiling`,
          'A Part 107 flight may not exceed 400 ft above the ground, or above a structure within a 400 ft radius of it.',
          '§107.51(b)', `${Math.round(ft)} ft`)];
        return [f('PASS', 'ALT_OK', `Planned ${Math.round(ft)} ft AGL is inside the ceiling`, 'Ceiling is 400 ft AGL.', '§107.51(b)', `${Math.round(ft)} ft`)];
      },
      function visibility(ctx, s) {
        if (s.vis == null) return [f('READ', 'VIS_UNKNOWN', 'Visibility missing from the forecast',
          'The control station needs 3 statute miles. No value means no evidence, and no evidence is not a pass.', '§107.51(c)', '')];
        const sm = s.vis / SM;
        if (sm < 3) return [f('BLOCK', 'VIS_LOW', `Visibility ${sm.toFixed(1)} SM is under the 3 SM minimum`,
          'Flight visibility from the control station must be at least 3 statute miles.', '§107.51(c)', `${sm.toFixed(1)} SM`)];
        if (sm < 5) return [f('CAUTION', 'VIS_TIGHT', `Visibility ${sm.toFixed(1)} SM — legal but thin`,
          'Legal, yet a 3 SM horizon leaves little room to see and avoid at 400 ft.', '§107.51(c)', `${sm.toFixed(1)} SM`)];
        return [f('PASS', 'VIS_OK', `Visibility ${sm.toFixed(1)} SM`, 'Above the 3 SM minimum.', '§107.51(c)', `${sm.toFixed(1)} SM`)];
      },
      function cloudClearance(ctx, s) {
        if (s.cloud == null) return [];
        if (ctx.declarations.cloud === 'yes') return [f('PASS', 'CLOUD_DECLARED', 'Cloud clearance confirmed by the pilot',
          `You stated 500 ft below and 2,000 ft horizontally from cloud. Cover here is ${Math.round(s.cloud)}%.`, '§107.51(d)', `${Math.round(s.cloud)}%`)];
        if (s.cloud >= 50) return [f('READ', 'CLOUD_CLEARANCE', `${Math.round(s.cloud)}% cloud cover — clearance not established`,
          'The rule is 500 ft below and 2,000 ft horizontally from any cloud. A cover percentage cannot show that; a METAR ceiling or your own eyes can.',
          '§107.51(d)', `${Math.round(s.cloud)}%`)];
        return [f('PASS', 'CLOUD_OK', 'Sky mostly clear for the 500 ft / 2,000 ft rule', `${Math.round(s.cloud)}% cover.`, '§107.51(d)', `${Math.round(s.cloud)}%`)];
      },
      function daylight(ctx, s) {
        const decl = ctx.declarations;
        if (s.sunEl == null) return [];
        if (s.sunEl < -6) {
          if (!decl.lights) return [f('BLOCK', 'NIGHT', 'Night operation with no anti-collision lighting',
            'After civil twilight a small UAS needs anti-collision lighting visible for 3 SM, and the remote pilot needs night training.',
            '§107.29', `${s.sunEl.toFixed(1)}° sun`)];
          return [f('CAUTION', 'NIGHT_LIT', 'Night operation — lighting and night training required',
            'Civil twilight has ended. Legal only with anti-collision lights and current night training.', '§107.29', `${s.sunEl.toFixed(1)}° sun`)];
        }
        if (s.sunEl < -0.833) {
          if (!decl.lights) return [f('BLOCK', 'TWILIGHT_NO_LIGHTS', 'Civil twilight without anti-collision lighting',
            'Between sunset and the end of civil twilight, lighting is what makes the flight legal.', '§107.29', `${s.sunEl.toFixed(1)}° sun`)];
          return [f('PASS', 'TWILIGHT_LIT', 'Civil twilight, lights fitted', `Sun ${s.sunEl.toFixed(1)}° below the horizon.`, '§107.29', `${s.sunEl.toFixed(1)}° sun`)];
        }
        return [f('PASS', 'DAYLIGHT', 'Daylight', `Sun ${s.sunEl.toFixed(0)}° above the horizon.`, '§107.29', `${s.sunEl.toFixed(1)}° sun`)];
      },
      function vlos(ctx) {
        if (ctx.declarations.vlos) return [f('PASS', 'VLOS', 'Visual line of sight declared', '', '§107.31', '')];
        return [f('BLOCK', 'VLOS_LOST', 'No visual line of sight',
          'The remote pilot must see the aircraft, the surrounding airspace and traffic for the whole flight — unaided eyes, no binoculars.',
          '§107.31', '')];
      },
      function airspace(ctx) {
        const a = ctx.declarations.airspace;
        if (a === 'yes') return [f('PASS', 'AIRSPACE_AUTH', 'Airspace authorization held', 'You confirmed authorization or that none is required.', '§107.41', '')];
        if (a === 'no') return [f('PASS', 'AIRSPACE_G', 'Class G — no authorization needed', '', '§107.41', '')];
        return [f('READ', 'AIRSPACE_UNVERIFIED', 'Controlled airspace not verified',
          'Class B, C, D or surface Class E needs an airspace authorization or LAANC. Until you check the grid for this point, this hour is not cleared.',
          '§107.41', '')];
      },
      function people(ctx) {
        const p = ctx.declarations.people;
        if (p === 'no') return [f('PASS', 'PEOPLE_NONE', 'Nobody under the route', '', '§107.39', '')];
        if (p === 'cat') return [f('PASS', 'PEOPLE_CAT', 'Category 1–3 aircraft or waiver covers people underneath', '', '§107.39', '')];
        if (p === 'yes') return [f('BLOCK', 'PEOPLE_OVER', 'People under the route without a category of operation',
          'Flying over people who are not part of the operation needs a Category 1–3 aircraft or a waiver.', '§107.39', '')];
        return [f('READ', 'PEOPLE_UNVERIFIED', 'People under the route not verified',
          'You have not said whether anyone is underneath. That is what §107.39 turns on.', '§107.39', '')];
      },
      function tfr(ctx) {
        if (ctx.declarations.tfr) return [f('PASS', 'TFR_CHECKED', 'NOTAMs and TFRs checked', '', '§107.43', '')];
        return [f('READ', 'TFR_UNCHECKED', 'NOTAM / TFR not checked',
          'A temporary flight restriction outranks every other green light here. Confirm none is active for this point and time.',
          '§107.43', '')];
      }
    ],
    reminders: [
      'Battery charged to the level you planned and packs warm in the cold.',
      'Registration marking on the airframe, remote pilot certificate in reach (§107.13, §107.65).',
      'Pre-flight inspection done and recorded (§107.49).',
      'No alcohol within 8 hours or 0.04% BAC (§107.27).'
    ]
  };

  // --------------------------------------------------------- pack: Korea
  const kr = {
    key: 'kr',
    name: '초경량비행장치 (Korea, summary)',
    notes: 'Summary of 국토교통부 드론 비행 안내 and 항공안전법 limits. Advisory: the operator must confirm with the competent authority.',
    rules: [
      function altitude(ctx) {
        if (ctx.altitude > 150) return [f('BLOCK', 'KR_ALT_150', `Planned ${Math.round(ctx.altitude)} m is above the 150 m limit`,
          '초경량비행장치 비행은 지표면으로부터 150 m 이하가 원칙이고, 초과하려면 사전 비행승인이 필요합니다.',
          '국토교통부 드론 비행 안내', `${Math.round(ctx.altitude)} m`)];
        return [f('PASS', 'KR_ALT_OK', `Planned ${Math.round(ctx.altitude)} m is inside the 150 m limit`, '', '국토교통부 드론 비행 안내', `${Math.round(ctx.altitude)} m`)];
      },
      function airspace(ctx) {
        const a = ctx.declarations.airspace;
        if (a === 'yes') return [f('PASS', 'KR_AIRSPACE_AUTH', '비행승인 / 신고 확인됨', '', '항공안전법', '')];
        if (a === 'no') return [f('PASS', 'KR_AIRSPACE_FREE', '비행금지구역·관제권 아님 (확인)', '', '항공안전법', '')];
        return [f('READ', 'KR_AIRSPACE_UNVERIFIED', '비행금지구역·관제권 확인 안 됨',
          '공항·군사시설 주변, 관제권, 인구밀집지역 상공은 승인·신고가 필요할 수 있습니다. 이 지점을 확인하기 전까지 이 시간은 확정이 아닙니다.',
          '항공안전법', '')];
      },
      function night(ctx, s) {
        if (s.sunEl == null) return [];
        if (s.sunEl < -0.833) return [f('CAUTION', 'KR_NIGHT', '일몰 후 — 야간비행 신고·장비 확인 필요',
          '야간에 비행하려면 사전 신고와 야간 비행에 필요한 장비·교육이 갖춰져야 합니다.', '항공안전법', `${s.sunEl.toFixed(1)}° sun`)];
        return [];
      },
      function people(ctx) {
        const p = ctx.declarations.people;
        if (p === 'yes') return [f('CAUTION', 'KR_PEOPLE', '인구밀집지역 상공 — 승인·안전조치 필요',
          '사람이 모인 곳 위 비행은 별도 승인과 안전조치가 필요합니다.', '항공안전법', '')];
        if (p === 'unknown') return [f('READ', 'KR_PEOPLE_UNVERIFIED', '하부 인원 미확인', '지상에 사람이 있는지 확인되지 않았습니다.', '항공안전법', '')];
        return [f('PASS', 'KR_PEOPLE_NONE', '하부 인원 없음 (확인)', '', '항공안전법', '')];
      },
      function vlos(ctx) {
        if (ctx.declarations.vlos) return [f('PASS', 'KR_VLOS', '육안 가시거리 내 비행', '', '항공안전법', '')];
        return [f('BLOCK', 'KR_VLOS_LOST', '비가시거리 비행', '육안으로 확인할 수 없는 비행은 원칙적으로 금지됩니다.', '항공안전법', '')];
      },
      function tfr(ctx) {
        if (ctx.declarations.tfr) return [f('PASS', 'KR_NOTAM', '공역 공지 확인', '', '항공정보', '')];
        return [f('READ', 'KR_NOTAM_UNCHECKED', '공역 공지(NOTAM) 미확인', '당일 임시 공역 제한을 확인하지 않았습니다.', '항공정보', '')];
      }
    ],
    reminders: [
      '기체 신고(또는 등록)와 비행 전 점검 기록.',
      '배터리 잔량과 복귀 계획(바람 상승분 포함).',
      '음주 후 비행 금지, 조종 자격·교육 이수 확인.'
    ]
  };

  const packs = { faa107, kr };

  /**
   * One honest line per purpose. These are not computed and do not touch a verdict:
   * they say what the pilot should look at more carefully for this kind of flight.
   */
  const purposeNotes = {
    survey: 'Survey lines: hold one altitude and check the wind at the downwind end of the line — the margin shown here is at this point only.',
    inspection: 'Inspection: the useful leg is usually a hover. A hover needs more margin than cruise, and the abort route matters more than the schedule.',
    delivery: 'Delivery: the drop point is where §107.39 and the people declaration bite. A prepared landing pad is an easier answer than a crowd.',
    public_safety: 'Public safety: night rules and the TFR are the two that carry a callout. Re-check both immediately before launch, not the night before.',
    recreation: 'Recreation: the cheapest margin to protect is the one you add yourself — fly the middle of the window, not its edge.'
  };
  const purposeLabels = { survey: 'Survey / mapping', inspection: 'Inspection', delivery: 'Delivery', public_safety: 'Public safety', recreation: 'Recreation' };

  /** Weather-derived rules shared by every pack. */
  const shared = [airframeWind, precipitation, temperature];

  /**
   * Evaluate one 15-minute step.
   * ctx: {windLimit, altitude, declarations:{...}, packKey}
   * step: {wind, gust, temp, precipProb, precip, vis, cloud, sunEl}
   */
  function evaluateStep(ctx, step) {
    const pack = packs[ctx.packKey] || faa107;
    const findings = [];
    for (const r of shared) findings.push(...r(ctx, step));
    for (const r of pack.rules) findings.push(...r(ctx, step));
    let verdict = 'FLY';
    for (const x of findings) {
      if (x.kind === 'BLOCK') { verdict = 'GROUND'; break; }
      if (x.kind === 'CAUTION' || x.kind === 'READ') verdict = 'WATCH';
    }
    return { findings, verdict };
  }

  /** Worst-first ordering for display. */
  function sortFindings(list) {
    return list.slice().sort((a, b) => order[b.kind] - order[a.kind]);
  }

  function worstFindings(list, maxPass) {
    const sorted = sortFindings(list);
    const out = [];
    let pass = 0;
    for (const x of sorted) {
      if (x.kind === 'PASS') { if (pass++ >= (maxPass == null ? 3 : maxPass)) continue; }
      out.push(x);
    }
    return out;
  }

  window.Rules = { packs, evaluateStep, sortFindings, worstFindings, order, SM, M_PER_FT, purposeNotes, purposeLabels };
})();
