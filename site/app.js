// Dashboard page: draws data.json into #root. ES5 only (runs on Safari 10).
var C = { good: '#0aac23', warn: '#fbb315', crit: '#dc3c3d', blue: '#338ced', amber: '#d28e05',
          ink: '#efefef', sec: '#9c9c9c', grid: '#303030', base: '#474747' };
var X0 = 56, COLW = 26, BARW = 20;
var DAYS = ['søn', 'man', 'tir', 'ons', 'tor', 'fre', 'lør'];
var MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
var LEVELNAME = { good: 'Billig', warn: 'Middel', crit: 'Dyr' };

var lastData = null;
var firstVersion = null;
var loadFailed = false;

function el(parent, style, text, cls) {
  var d = document.createElement('div');
  if (cls) { d.className = cls; }
  for (var k in style) {
    if (style.hasOwnProperty(k)) {
      d.style[k] = (typeof style[k] === 'number' && k !== 'opacity') ? style[k] + 'px' : style[k];
    }
  }
  if (text !== undefined && text !== null) { d.textContent = text; }
  parent.appendChild(d);
  return d;
}
function pad2(n) { return (n < 10 ? '0' : '') + n; }
function hourOf(h) { return parseInt(h.t.substr(11, 2), 10); }
function dateOfKey(s) {
  return new Date(parseInt(s.substr(0, 4), 10), parseInt(s.substr(5, 2), 10) - 1, parseInt(s.substr(8, 2), 10));
}
function dayLabel(d) { return DAYS[d.getDay()] + ' ' + d.getDate() + '. ' + MONTHS[d.getMonth()]; }
function clock(d) { return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
function isNum(v) { return v !== null && v !== undefined; }
function mm(v) { return v.toFixed(1).replace('.', ','); }
function isSnow(code) { return (code >= 71 && code <= 77) || code === 85 || code === 86; }
function icon(code, isDay) {
  if (code === 0) { return isDay ? '☀️' : '🌙'; }
  if (code === 1 || code === 2) { return isDay ? '⛅' : '☁️'; }
  if (code === 3) { return '☁️'; }
  if (code === 45 || code === 48) { return '🌫️'; }
  if (isSnow(code)) { return '❄️'; }
  if (code >= 95) { return '⛈️'; }
  if (code >= 51) { return '🌧️'; }
  return '☁️';
}
function rotate(deg) {
  return { transform: 'rotate(' + deg + 'deg)', webkitTransform: 'rotate(' + deg + 'deg)' };
}
function withRotation(style, dir) {
  var r = rotate(DashLogic.arrowRotation(dir));
  style.transform = r.transform;
  style.webkitTransform = r.webkitTransform;
  return style;
}
// Every second hour is labelled: column 0, then even hours from column 2 on.
function labelled(hours, i) { return i === 0 || (i > 1 && hourOf(hours[i]) % 2 === 0); }

// The screen is dimmed from 22:00 up to (not including) 06:00.
function isNightHour(hour) { return hour >= 22 || hour < 6; }

function stamp(root, data, now) {
  var gen = new Date(Date.parse(data.generated));
  var stale = DashLogic.isStale(data.generated, now.getTime());
  var text = stale
    ? 'Data er gamle: opdateret ' + dayLabel(gen) + ' kl. ' + clock(gen)
    : 'Opdateret kl. ' + clock(gen);
  el(root, { right: 24, top: 742, fontSize: 12, color: stale ? C.warn : C.sec, textAlign: 'right', whiteSpace: 'nowrap' }, text);
}

function header(root, data, now, h0) {
  el(root, { left: 24, top: 14, fontSize: 20, color: C.sec }, dayLabel(now));
  el(root, { left: 150, top: 6, fontSize: 32 }, clock(now));
  var line = data.place;
  if (h0 && isNum(h0.temp)) {
    el(root, { right: 24, top: 6, fontSize: 32, textAlign: 'right', whiteSpace: 'nowrap' },
       icon(h0.code, h0.day) + ' ' + DashLogic.fmtDeg(h0.temp));
    if (isNum(h0.feels)) { line += ' · føles som ' + DashLogic.fmtDeg(h0.feels); }
    if (isNum(h0.wind)) { line += ' · vind ' + Math.round(h0.wind) + ' m/s'; }
    el(root, { right: 150, top: 16, fontSize: 18, color: C.sec, textAlign: 'right', whiteSpace: 'nowrap' }, line);
  } else {
    el(root, { right: 24, top: 16, fontSize: 18, color: C.sec, textAlign: 'right', whiteSpace: 'nowrap' }, line);
  }
  el(root, { left: 24, top: 54, width: 976 }, null, 'grid');
}

// Builds the whole screen into a detached fragment; the caller swaps it in.
function build(data, now) {
  var root = document.createDocumentFragment();
  var hours = DashLogic.visibleHours(data.hours, DashLogic.hourKey(now), 36);
  var N = hours.length, i, j;

  header(root, data, now, N > 0 ? hours[0] : null);
  if (N === 0) {
    el(root, { left: 0, top: 340, width: 1024, textAlign: 'center', fontSize: 36, color: C.sec }, 'Ingen aktuelle data');
    stamp(root, data, now);
    return root;
  }

  var merged = DashLogic.mergePrices(hours);
  var prices = merged.prices, isForecast = merged.isForecast;
  var lv = DashLogic.levels(prices);
  var missing = false;
  for (i = 0; i < N; i++) { if (prices[i] === null) { missing = true; break; } }

  // ---------- hero + charging ----------
  el(root, { left: 24, top: 64, fontSize: 14, color: C.sec }, 'Strøm lige nu');
  var nowPrice = prices[0];
  el(root, { left: 24, top: 78, fontSize: 60, lineHeight: '68px' }, nowPrice === null ? '–' : DashLogic.fmtKr(nowPrice));
  el(root, { left: 172, top: 112, fontSize: 18, color: C.sec }, 'kr/kWh');
  if (nowPrice !== null) {
    var nowLevel = DashLogic.levelOf(nowPrice, lv);
    el(root, { left: 172, top: 86, width: 14, height: 14, borderRadius: '7px', background: C[nowLevel] });
    el(root, { left: 192, top: 81, fontSize: 18 }, LEVELNAME[nowLevel]);
  }

  var kw = data.charge.kw;
  function chargeRow(top, cw) {
    var w = DashLogic.bestWindow(prices, cw.hours);
    el(root, { left: 330, top: top, fontSize: 14, color: C.sec, width: 260 },
       cw.name + ' · ' + cw.hours + ' timer · ca. +' + cw.pct + ' %');
    if (!w) {
      el(root, { left: 330, top: top + 18, fontSize: 20 }, 'Ikke nok kendte timer endnu');
      return null;
    }
    var s = hours[w.start], e = (hourOf(s) + w.len) % 24;
    var d = dateOfKey(s.t), today = dateOfKey(hours[0].t);
    var when = (d.getTime() === today.getTime()) ? 'i dag' : DAYS[d.getDay()];
    var usesForecast = false;
    for (j = 0; j < w.len; j++) { if (isForecast[w.start + j]) { usesForecast = true; } }
    el(root, { left: 330, top: top + 17, fontSize: 22, whiteSpace: 'nowrap' },
       w.start === 0 ? 'Start nu' : 'Start kl. ' + pad2(hourOf(s)) + ' ' + when);
    el(root, { left: 530, top: top + 20, fontSize: 18, color: C.sec, whiteSpace: 'nowrap' },
       'til kl. ' + pad2(e) + ' · snit ' + DashLogic.fmtKr(w.sum / w.len) + ' kr · ca. ' + Math.round(w.sum * kw) + ' kr'
       + (usesForecast ? ' · prognose' : ''));
    return w;
  }
  el(root, { left: 310, top: 66, width: 1, height: 84, background: C.grid });
  var windows = data.charge.windows;
  var found = [];
  for (i = 0; i < windows.length; i++) { found.push(chargeRow(58 + i * 48, windows[i])); }

  // legend for price colours
  var lx = 812;
  var levelKeys = ['good', 'warn', 'crit'];
  for (i = 0; i < 3; i++) {
    el(root, { left: lx, top: 64, width: 10, height: 10, borderRadius: '2px', background: C[levelKeys[i]] });
    el(root, { left: lx + 14, top: 60, fontSize: 12, color: C.sec }, LEVELNAME[levelKeys[i]]);
    lx += 62;
  }

  // ---------- price chart ----------
  var PT = 184, PH = 158, pMax = DashLogic.axisMax(prices);
  el(root, { left: 14, top: 160, fontSize: 12, color: C.sec }, 'kr/kWh');
  var step = pMax > 3 ? 1 : 0.5;
  for (var v = 0; v <= pMax + 0.001; v += step) {
    var gy = PT + PH - (v / pMax) * PH;
    el(root, { left: X0, top: gy, width: N * COLW }, null, v === 0 ? 'base' : 'grid');
    el(root, { left: 14, top: gy - 8, width: 34, fontSize: 12, color: C.sec, textAlign: 'right' },
       v.toFixed(step < 1 ? 1 : 0).replace('.', ','), 'num');
  }
  var firstMissing = -1, fcStart = -1;
  for (i = 0; i < N; i++) {
    if (isForecast[i] && fcStart < 0) { fcStart = i; }
    if (prices[i] === null) { if (firstMissing < 0) { firstMissing = i; } continue; }
    var bh = prices[i] <= 0 ? 2 : Math.max(2, Math.round((prices[i] / pMax) * PH));
    el(root, { left: X0 + i * COLW + 3, top: PT + PH - bh, width: BARW, height: bh,
               background: C[DashLogic.levelOf(prices[i], lv)], borderRadius: '4px 4px 0 0', opacity: isForecast[i] ? 0.45 : 1 });
    if (labelled(hours, i)) {
      el(root, { left: X0 + i * COLW - 10, top: PT + PH + 3, width: COLW + 20, textAlign: 'center', fontSize: 13,
                 color: isForecast[i] ? C.sec : C.ink }, DashLogic.fmtKr(prices[i]), 'num');
    }
  }
  el(root, { left: 14, top: PT + PH + 4, fontSize: 12, color: C.sec }, 'kr');
  if (firstMissing >= 0) {
    var mx = X0 + firstMissing * COLW + 3, mw = (N - firstMissing) * COLW - 6;
    el(root, { left: mx, top: PT + 30, width: mw, height: PH - 30, border: '1px dashed ' + C.base, borderRadius: '6px' });
    el(root, { left: mx, top: PT + 30 + (PH - 30) / 2 - 22, width: mw, textAlign: 'center', fontSize: 16, color: C.sec, lineHeight: '22px' },
       'Morgendagens priser kommer ca. kl. 13');
  }
  if (fcStart >= 0) {
    var fx = X0 + fcStart * COLW;
    var fcLabel = 'Prognose herfra (svage søjler er skøn)';
    if (fx + 110 + 240 > 1000) {
      var dayFlipped = fcStart > 0 && hourOf(hours[fcStart]) === 0 && fx + 6 + 80 > 1000;
      el(root, { left: fx - 6 - (dayFlipped ? 90 : 0) - 240, top: PT - 22, width: 240, fontSize: 12, color: C.sec,
                 textAlign: 'right', whiteSpace: 'nowrap' }, fcLabel);
    } else {
      el(root, { left: fx + 110, top: PT - 22, fontSize: 12, color: C.sec, whiteSpace: 'nowrap' }, fcLabel);
    }
  }

  // charging brackets under the bars
  function bracket(w, top, name) {
    if (!w) { return; }
    var bx = X0 + w.start * COLW + 3, bw = w.len * COLW - 6;
    el(root, { left: bx, top: top + 5, width: bw, height: 4, borderRadius: '2px', background: C.ink });
    var label = name + ' ' + pad2(hourOf(hours[w.start])) + '–' + pad2((hourOf(hours[w.start]) + w.len) % 24);
    var right = (bx + bw + 150 < 1010);
    el(root, { left: right ? bx + bw + 8 : bx - 158, top: top - 2, width: 150, fontSize: 12, color: C.ink,
               textAlign: right ? 'left' : 'right', whiteSpace: 'nowrap' }, label);
  }
  for (i = 0; i < windows.length; i++) { bracket(found[i], PT + PH + 23 + i * 15, windows[i].short); }

  // ---------- shared hour axis ----------
  var AT = 403;
  el(root, { left: X0 + 3, top: AT - 4, width: BARW, height: 26, borderRadius: '4px', background: '#303030' });
  for (i = 0; i < N; i++) {
    var hr = hourOf(hours[i]);
    if (i === 0 || hr % 2 === 0) {
      el(root, { left: X0 + i * COLW - 7, top: AT, width: COLW + 14, textAlign: 'center', fontSize: 14,
                 color: i === 0 ? C.ink : C.sec }, pad2(hr), 'num');
    }
    if (hr === 0 && i > 0) {
      el(root, { left: X0 + i * COLW - 1, top: PT - 10, width: 1, height: 480, background: C.base });
      var dlx = X0 + i * COLW;
      if (dlx + 6 + 80 > 1000) {
        el(root, { left: dlx - 6 - 80, top: PT - 22, width: 80, fontSize: 12, color: C.sec, textAlign: 'right', whiteSpace: 'nowrap' },
           dayLabel(dateOfKey(hours[i].t)));
      } else {
        el(root, { left: dlx + 6, top: PT - 22, fontSize: 12, color: C.sec, whiteSpace: 'nowrap' }, dayLabel(dateOfKey(hours[i].t)));
      }
    }
  }
  el(root, { left: 14, top: AT, fontSize: 12, color: C.sec }, 'kl.');

  // ---------- weather icons ----------
  var IT = 428;
  for (i = 0; i < N; i++) {
    if (labelled(hours, i) && isNum(hours[i].temp)) {
      el(root, { left: X0 + i * COLW - 7, top: IT, width: COLW + 14, textAlign: 'center', fontSize: 18 }, icon(hours[i].code, hours[i].day));
    }
  }

  // ---------- temperature: numbers row, then bars (up above zero, down below zero) ----------
  var NT = 456, TT = 474, TH = 108, LAB = 4;
  var tMin = 0, tMax = 0;
  for (i = 0; i < N; i++) {
    if (!isNum(hours[i].temp)) { continue; }
    tMin = Math.min(tMin, hours[i].temp);
    tMax = Math.max(tMax, hours[i].temp);
    if (isNum(hours[i].feels)) {
      tMin = Math.min(tMin, hours[i].feels);
      tMax = Math.max(tMax, hours[i].feels);
    }
  }
  if (tMax - tMin < 4) { tMax = tMin + 4; }
  var plotH = TH - 2 * LAB;
  function ty(t) { return TT + LAB + (tMax - t) / (tMax - tMin) * plotH; }
  var zeroY = ty(0);
  el(root, { left: 14, top: NT, fontSize: 12, color: C.sec }, '°C');
  el(root, { left: X0, top: zeroY, width: N * COLW }, null, 'base');
  el(root, { left: 14, top: zeroY - 8, width: 34, fontSize: 12, color: C.sec, textAlign: 'right' }, '0°', 'num');
  for (i = 0; i < N; i++) {
    var t = hours[i].temp;
    if (!isNum(t)) { continue; }
    var yy = ty(t), bx2 = X0 + i * COLW + 3;
    if (t >= 0) {
      el(root, { left: bx2, top: yy, width: BARW, height: Math.max(2, zeroY - yy), background: C.amber, borderRadius: '4px 4px 0 0' });
    } else {
      el(root, { left: bx2, top: zeroY + 1, width: BARW, height: Math.max(2, yy - zeroY), background: C.blue, borderRadius: '0 0 4px 4px' });
    }
    if (isNum(hours[i].feels)) {
      el(root, { left: bx2 - 2, top: ty(hours[i].feels) - 1, width: BARW + 4, height: 2, background: C.ink, opacity: 0.85 });
    }
    if (labelled(hours, i)) {
      el(root, { left: bx2 - 10, top: NT - 2, width: BARW + 20, textAlign: 'center', fontSize: 14, color: C.ink }, DashLogic.fmtDeg(t), 'num');
    }
  }

  // ---------- rain ----------
  var RT = 592, RH = 34, rMax = 2, rPeak = -1;
  for (i = 0; i < N; i++) { if (isNum(hours[i].rain) && hours[i].rain > rMax) { rMax = hours[i].rain; } }
  for (i = 0; i < N; i++) {
    if (isNum(hours[i].rain) && hours[i].rain > 0 && (rPeak < 0 || hours[i].rain > hours[rPeak].rain)) { rPeak = i; }
  }
  el(root, { left: 14, top: RT + RH - 14, fontSize: 12, color: C.sec }, 'regn');
  el(root, { left: X0, top: RT + RH, width: N * COLW }, null, 'base');
  for (i = 0; i < N; i++) {
    if (!isNum(hours[i].rain) || hours[i].rain <= 0) { continue; }
    var rh = Math.max(3, Math.round(hours[i].rain / rMax * RH));
    el(root, { left: X0 + i * COLW + 3, top: RT + RH - rh, width: BARW, height: rh,
               background: isSnow(hours[i].code) ? '#cce3fd' : C.blue, borderRadius: '4px 4px 0 0' });
  }
  if (rPeak >= 0) {
    var ph = Math.max(3, Math.round(hours[rPeak].rain / rMax * RH));
    el(root, { left: X0 + rPeak * COLW - 17, top: RT + RH - ph - 16, width: BARW + 40, textAlign: 'center', fontSize: 12, color: C.ink },
       mm(hours[rPeak].rain) + ' mm', 'num');
  } else {
    el(root, { left: X0 + 6, top: RT + RH - 20, fontSize: 13, color: C.sec }, 'Ingen regn eller sne i udsigt');
  }
  el(root, { right: 152, top: RT + RH - 11, width: 24, height: 2, background: C.ink });
  el(root, { right: 34, top: RT + RH - 19, fontSize: 12, color: C.sec, whiteSpace: 'nowrap' }, 'hvid streg = føles som');

  // ---------- wind ----------
  var WT = 634;
  el(root, { left: 14, top: WT, fontSize: 12, color: C.sec }, 'vind');
  for (i = 0; i < N; i++) {
    if (!labelled(hours, i) || !isNum(hours[i].temp) || !isNum(hours[i].wind)) { continue; }
    if (isNum(hours[i].dir)) {
      el(root, withRotation({ left: X0 + i * COLW - 6, top: WT - 3, width: 18, height: 18, textAlign: 'center', fontSize: 15,
                              lineHeight: '18px', color: C.ink }, hours[i].dir), '↑');
    }
    el(root, { left: X0 + i * COLW + 13, top: WT - 1, width: 22, textAlign: 'left', fontSize: 13,
               color: hours[i].wind >= 10 ? C.ink : C.sec }, Math.round(hours[i].wind), 'num');
  }
  el(root, { left: 996, top: WT, fontSize: 12, color: C.sec }, 'm/s');

  // ---------- footer: coming days ----------
  el(root, { left: 24, top: 662, width: 976 }, null, 'grid');
  var dx = 24;
  for (i = 0; i < data.days.length; i++) {
    var dd = data.days[i];
    el(root, { left: dx, top: 670, fontSize: 14, color: C.sec, whiteSpace: 'nowrap' }, dayLabel(dateOfKey(dd.date)));
    el(root, { left: dx, top: 692, fontSize: 28 }, icon(dd.code, 1));
    el(root, { left: dx + 44, top: 690, fontSize: 24, whiteSpace: 'nowrap' }, DashLogic.fmtDeg(dd.max));
    el(root, { left: dx + 44, top: 720, fontSize: 14, color: C.sec, whiteSpace: 'nowrap' }, 'min. ' + DashLogic.fmtDeg(dd.min));
    el(root, { left: dx + 112, top: 696, fontSize: 14, color: C.sec, whiteSpace: 'nowrap' },
       dd.rain >= 0.1 ? 'regn ' + mm(dd.rain) + ' mm' : 'tørt');
    el(root, withRotation({ left: dx + 112, top: 718, width: 18, height: 18, textAlign: 'center', fontSize: 15,
                            lineHeight: '18px', color: C.ink }, dd.dir), '↑');
    el(root, { left: dx + 134, top: 718, fontSize: 14, color: C.sec, whiteSpace: 'nowrap' }, Math.round(dd.wind) + ' m/s');
    if (i > 0) { el(root, { left: dx - 16, top: 672, width: 1, height: 68, background: C.grid }); }
    dx += 244;
  }
  stamp(root, data, now);
  return root;
}

function swapIn(fragment) {
  var root = document.getElementById('root');
  root.innerHTML = '';
  root.appendChild(fragment);
}

// Draws data; on any exception the previous screen is left untouched. Returns true on success.
function draw(data, now) {
  var fragment;
  try {
    fragment = build(data, now);
  } catch (e) {
    return false;
  }
  swapIn(fragment);
  return true;
}

function showMessage(text) {
  var fragment = document.createDocumentFragment();
  el(fragment, { left: 0, top: 340, width: 1024, textAlign: 'center', fontSize: 28, color: C.sec }, text);
  swapIn(fragment);
}

// ---------- fit, night overlay, loading ----------
function fit() {
  var s = Math.min(window.innerWidth / 1024, window.innerHeight / 768);
  var root = document.getElementById('root');
  var t = 'scale(' + s + ')';
  root.style.transform = t;
  root.style.webkitTransform = t;
  root.style.left = Math.max(0, (window.innerWidth - 1024 * s) / 2) + 'px';
}

var nightEl = null;
function applyNight(now) {
  if (!nightEl) {
    nightEl = document.createElement('div');
    nightEl.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;background:#000;opacity:0.45;pointer-events:none;display:none';
    document.body.appendChild(nightEl);
  }
  nightEl.style.display = isNightHour(now.getHours()) ? 'block' : 'none';
}

function redraw() {
  var now = new Date();
  if (lastData === null) {
    showMessage(loadFailed ? 'Ingen aktuelle data' : 'Henter data…');
  } else {
    draw(lastData, now);
  }
  applyNight(now);
}

function load() {
  var xhr = new XMLHttpRequest();
  xhr.onreadystatechange = function () {
    if (xhr.readyState !== 4 || xhr.status !== 200) { return; }
    var data;
    try { data = JSON.parse(xhr.responseText); } catch (e) { return; }
    if (!data || !data.hours || !data.days || !data.charge) { return; }
    if (firstVersion === null) {
      firstVersion = data.version;
    } else if (data.version !== firstVersion) {
      location.reload();
      return;
    }
    var now = new Date();
    if (draw(data, now)) {
      lastData = data;
    } else if (lastData === null) {
      loadFailed = true;
      showMessage('Ingen aktuelle data');
    }
    applyNight(now);
  };
  try {
    xhr.open('GET', 'data.json?t=' + Date.now());
    xhr.send();
  } catch (e2) { return; }
}

window.addEventListener('resize', fit);
window.addEventListener('orientationchange', fit);
fit();
redraw();
load();
setInterval(load, 300000);
setInterval(redraw, 30000);
