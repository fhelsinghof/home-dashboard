// Pure decision logic for the dashboard page. ES5 only (runs on Safari 10).
var DashLogic = (function () {
  var MINUS = '−';
  var STALE_MINUTES = 180;

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  // Date -> '2026-12-11T11:00' from the device's local clock
  function hourKey(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate()) +
      'T' + pad2(date.getHours()) + ':00';
  }

  // Slice of hours starting at nowKey; empty when nowKey is not present
  function visibleHours(hours, nowKey, count) {
    for (var i = 0; i < hours.length; i++) {
      if (hours[i].t === nowKey) {
        return hours.slice(i, i + count);
      }
    }
    return [];
  }

  // Official price wins; forecast fills the gaps and is flagged
  function mergePrices(hours) {
    var prices = [];
    var isForecast = [];
    for (var i = 0; i < hours.length; i++) {
      var p = hours[i].price;
      var f = hours[i].forecast;
      if (p !== null && p !== undefined) {
        prices.push(p);
        isForecast.push(false);
      } else if (f !== null && f !== undefined) {
        prices.push(f);
        isForecast.push(true);
      } else {
        prices.push(null);
        isForecast.push(false);
      }
    }
    return { prices: prices, isForecast: isForecast };
  }

  // Tercile boundaries of the non-null values
  function levels(values) {
    var sorted = [];
    for (var i = 0; i < values.length; i++) {
      if (values[i] !== null && values[i] !== undefined) {
        sorted.push(values[i]);
      }
    }
    sorted.sort(function (a, b) { return a - b; });
    var n = sorted.length;
    if (n === 0) {
      return { q1: null, q2: null };
    }
    return { q1: sorted[Math.floor(n / 3)], q2: sorted[Math.floor(2 * n / 3)] };
  }

  function levelOf(v, lv) {
    if (lv.q1 === null || lv.q2 === null) {
      return 'warn';
    }
    if (v <= lv.q1) {
      return 'good';
    }
    if (v >= lv.q2) {
      return 'crit';
    }
    return 'warn';
  }

  // Cheapest run of len consecutive non-null prices; earliest wins ties
  function bestWindow(prices, len) {
    if (len < 1) {
      return null;
    }
    var best = null;
    for (var start = 0; start + len <= prices.length; start++) {
      var sum = 0;
      var ok = true;
      for (var j = start; j < start + len; j++) {
        if (prices[j] === null || prices[j] === undefined) {
          ok = false;
          break;
        }
        sum += prices[j];
      }
      if (ok && (best === null || sum < best.sum)) {
        best = { start: start, len: len, sum: sum };
      }
    }
    return best;
  }

  function ageMinutes(generatedIso, nowMs) {
    return Math.floor((nowMs - Date.parse(generatedIso)) / 60000);
  }

  function isStale(generatedIso, nowMs) {
    var age = ageMinutes(generatedIso, nowMs);
    return isNaN(age) || age > STALE_MINUTES;
  }

  // 1.972 -> '1,97' ; -0.41 -> minus sign + '0,41'
  function fmtKr(v) {
    var s = Math.abs(v).toFixed(2).replace('.', ',');
    return (v < 0 && s !== '0,00' ? MINUS : '') + s;
  }

  // Whole degrees; never shows a negative zero
  function fmtDeg(v) {
    var r = Math.round(v);
    if (r === 0) {
      return '0°';
    }
    return (r < 0 ? MINUS : '') + Math.abs(r) + '°';
  }

  // Wind FROM dir degrees -> CSS rotation of an up arrow
  function arrowRotation(dir) {
    return (dir + 180) % 360;
  }

  // Top of the price axis: at least 1, rounded up to the next 0.5
  function axisMax(values) {
    var max = 1;
    for (var i = 0; i < values.length; i++) {
      if (values[i] !== null && values[i] !== undefined && values[i] > max) {
        max = values[i];
      }
    }
    return Math.ceil(max * 2) / 2;
  }

  // Index after the last non-null price; 0 when all are null or the list is empty
  function trailingGapStart(prices) {
    for (var i = prices.length - 1; i >= 0; i--) {
      if (prices[i] !== null && prices[i] !== undefined) {
        return i + 1;
      }
    }
    return 0;
  }

  return {
    hourKey: hourKey,
    visibleHours: visibleHours,
    mergePrices: mergePrices,
    levels: levels,
    levelOf: levelOf,
    bestWindow: bestWindow,
    ageMinutes: ageMinutes,
    isStale: isStale,
    fmtKr: fmtKr,
    fmtDeg: fmtDeg,
    arrowRotation: arrowRotation,
    axisMax: axisMax,
    trailingGapStart: trailingGapStart
  };
})();

if (typeof module !== 'undefined') { module.exports = DashLogic; }
