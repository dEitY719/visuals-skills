#!/usr/bin/env node
// Optional render checks for the visualize and md-to-scrolldeck skills: the
// rules lib/verify-html.sh cannot see because they need a real browser -
// computed styles, layout at three widths, JS results, console errors.
// Ported from careerhackeralex/visualize 0.4.0 eval/pipeline (Layers 1-2,
// render-requiring checks only; thresholds unchanged). Runs AFTER
// verify-html.sh, never instead of it.
//
//   node render-check.mjs --profile viz|deck <file.html>
//
// Exit 0 = every check OK, 1 = a check failed, 2 = usage/file error,
// 3 = Node, global playwright or its Chromium missing - nothing was checked.
// It never installs anything: the one-time global install is a human call.
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

var USAGE = 'usage: render-check.mjs --profile viz|deck <file.html>';

function usage(msg) {
  if (msg) console.error('render-check: ' + msg);
  console.error(USAGE);
  process.exit(2);
}

function missing(what) {
  console.log('[MISSING] ' + what);
  console.log('Render check skipped (exit 3). Install once, then re-run:');
  console.log('  npm install -g playwright');
  console.log('  npx playwright install chromium');
  console.log('Behind a corporate proxy: check `npm config get registry` and the browser download mirror (PLAYWRIGHT_DOWNLOAD_HOST) first.');
  process.exit(3);
}

var args = process.argv.slice(2);
var profile = '';
var target = '';
for (var i = 0; i < args.length; i++) {
  if (args[i] === '-h' || args[i] === '--help') { console.log(USAGE); process.exit(0); }
  else if (args[i] === '--profile') profile = args[++i] || '';
  else if (args[i].startsWith('-') || target) usage('unexpected argument: ' + args[i]);
  else target = args[i];
}
if (profile !== 'viz' && profile !== 'deck') usage('--profile must be viz or deck');
if (!target) usage('no file given');
try { if (!statSync(target).isFile()) throw new Error(); } catch (e) { usage('cannot read file: ' + target); }

if (Number(process.versions.node.split('.')[0]) < 18) {
  missing('Node >= 18 (found ' + process.version + '); install a current Node from https://nodejs.org');
}

// `import 'playwright'` resolves from this file's directory, never from the
// global prefix, so find the global node_modules and require from there. An
// npm_config_prefix in the environment is what npm itself obeys first; it is
// read directly because npm 11 prints UUID-like path segments as "***".
var chromium;
try {
  var prefix = process.env.npm_config_prefix || process.env.NPM_CONFIG_PREFIX;
  var root = prefix ? join(prefix, process.platform === 'win32' ? '' : 'lib', 'node_modules')
    : execFileSync('npm', ['root', '-g'], { encoding: 'utf8', shell: process.platform === 'win32' }).trim();
  chromium = createRequire(import.meta.url)(join(root, 'playwright')).chromium;
} catch (e) {
  missing('global playwright package (not under `npm root -g`)');
}
var browser;
try {
  browser = await chromium.launch();
} catch (e) {
  missing('Chromium browser for playwright (' + String(e.message).split('\n')[0] + ')');
}

var failed = 0;
var passed = 0;
// A check that throws (a page script failing mid-toggle, say) is a FAIL.
async function check(id, fn) {
  try {
    var r = await fn();
    report(id, r[0], r[1]);
  } catch (e) {
    report(id, false, 'threw: ' + String(e.message).split('\n')[0]);
  }
}
function report(id, ok, reason) {
  if (ok === null) { console.log('[SKIP] ' + id + ': ' + reason); return; }
  if (ok) { passed++; console.log('[OK] ' + id); return; }
  failed++;
  console.log('[FAIL] ' + id + ': ' + reason);
}

// ignoreHTTPSErrors: a TLS-inspecting corporate proxy re-signs every CDN
// response with a CA Chromium's own store does not hold, so each Chart.js and
// webfont load would fail. This throwaway browser holds no session or
// credentials for certificate checks to protect.
var page = await browser.newPage({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true });
var errors = [];
page.on('console', function (m) { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', function (e) { errors.push(e.message); });
try {
  await page.goto(pathToFileURL(resolve(target)).href, { waitUntil: 'networkidle', timeout: 30000 });
} catch (e) {
  await browser.close();
  console.error('render-check: cannot load ' + target + ': ' + e.message.split('\n')[0]);
  process.exit(2);
}
await page.waitForTimeout(1000);

// Layer 1, trimmed to what the report needs: the dominant format by DOM signal.
var detected = await page.evaluate(function () {
  var q = function (s) { return document.querySelectorAll(s).length; };
  var b = document.body.getBoundingClientRect();
  if (q('.slide, [data-slide]') >= 2) return ['slide-deck', b.width];
  // The fixed-dimension sizes of type-rules.md § Single-Screen / Fixed-Dimension.
  var fixed = [[1080, 1080], [1080, 1350], [1080, 1920], [1920, 1080]].some(function (d) {
    return Math.abs(b.width - d[0]) < 80 && Math.abs(b.height - d[1]) < 80;
  });
  if (fixed) return ['poster', b.width];
  if (q('canvas') >= 1 && q('.card, [class*="card"]') >= 3) return ['dashboard', b.width];
  if (q('[class*="timeline"]')) return ['timeline', b.width];
  if (q('section') >= 3) return ['infographic', b.width];
  return ['generic', b.width];
});
var format = detected[0];
var posterWidth = Math.round(detected[1]);
console.log('format: ' + format);

// Ends at 1440x900: the last pass, or the untouched viewport when a wide poster skips them all.
for (var width of [375, 768, 1440]) {
  // A fixed-dimension poster is exempt below its own width (SKILL.md principle 5).
  if (format === 'poster' && width < posterWidth) {
    report('no-overflow-' + width, null, 'fixed ' + posterWidth + 'px poster');
    continue;
  }
  await page.setViewportSize({ width: width, height: 900 });
  await page.waitForTimeout(200);
  await check('no-overflow-' + width, function () {
    return page.evaluate(function (vw) {
      var sw = document.documentElement.scrollWidth;
      if (sw <= vw) return [true];
      // Name the element reaching furthest right outside any clipping box,
      // so the fix has somewhere to start.
      var worst = null;
      var right = 0;
      for (var el of document.body.querySelectorAll('*')) {
        var r = el.getBoundingClientRect().right;
        if (r <= right) continue;
        var a = el.parentElement;
        while (a && a !== document.body && getComputedStyle(a).overflowX === 'visible') a = a.parentElement;
        if (!a || a === document.body) { right = r; worst = el; }
      }
      var name = worst ? worst.tagName.toLowerCase() + (worst.id ? '#' + worst.id : '') +
        (worst.classList.length ? '.' + [...worst.classList].join('.') : '') : '?';
      return [false, 'scrollWidth ' + sw + 'px > ' + vw + 'px (widest: ' + name + ' to ' + Math.round(right) + 'px)'];
    }, width);
  });
}

if (profile === 'viz') {
  // Transitions would let the next getComputedStyle read the old theme.
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
  var TOGGLE = '[onclick*="cycleTheme"], .theme-toggle';
  var hasToggle = await page.evaluate(function (sel) {
    return typeof window.cycleTheme === 'function' || !!document.querySelector(sel);
  }, TOGGLE);
  if (!hasToggle) {
    // verify-html.sh already fails a viz page with no cycleTheme(); do not count it twice.
    report('theme-toggle-works', null, 'no cycleTheme() or theme button');
    report('theme-colors-distinct', null, 'no theme toggle');
  } else {
    await check('theme-toggle-works', function () {
      return page.evaluate(function (sel) {
        var html = document.documentElement;
        var before = html.className;
        var toggle = typeof window.cycleTheme === 'function' ? window.cycleTheme : function () {
          document.querySelector(sel).click();
        };
        toggle();
        var after = html.className;
        toggle();
        return [before !== after, 'html class unchanged after cycleTheme(): "' + before + '"'];
      }, TOGGLE);
    });
    await check('theme-colors-distinct', function () {
      return page.evaluate(function () {
        var html = document.documentElement;
        var start = html.className;
        // Strip every theme-* class (a three-state toggle can leave theme-auto).
        var base = start.replace(/(^|\s)theme-\S+/g, ' ');
        var c = {};
        for (var th of ['light', 'dark']) {
          html.className = (base + ' theme-' + th).trim();
          var bg = getComputedStyle(document.body).backgroundColor;
          if (bg === 'rgba(0, 0, 0, 0)') bg = getComputedStyle(html).backgroundColor;
          c[th] = { bg: bg, text: getComputedStyle(document.body).color };
        }
        html.className = start;
        var same = ['light', 'dark'].filter(function (th) { return c[th].bg === c[th].text; });
        if (same.length) return [false, same.join('+') + ' theme background equals its text color (' + c[same[0]].text + ')'];
        return [c.light.bg !== c.dark.bg, 'theme-light and theme-dark backgrounds are both ' + c.light.bg];
      });
    });
  }

  await check('chart-container-dimensions', function () {
    return page.evaluate(function () {
      if (typeof Chart === 'undefined' || !Chart.getChart) return [null, 'no Chart.js'];
      var charts = [...document.querySelectorAll('canvas')].map(function (cv) { return Chart.getChart(cv); }).filter(Boolean);
      if (!charts.length) return [null, 'no Chart.js charts'];
      var small = [];
      charts.forEach(function (ch, i) {
        var box = ch.canvas.parentElement;
        // display:none (an inactive slide or tab) has no box to measure.
        if (box.getClientRects().length && box.getBoundingClientRect().height < 300) {
          small.push('chart ' + (i + 1) + ' container ' + Math.round(box.getBoundingClientRect().height) + 'px');
        }
      });
      return [small.length === 0, small.join('; ') + ' (need >= 300px)'];
    });
  });
  await check('chart-tooltips-enabled', function () {
    return page.evaluate(function () {
      if (typeof Chart === 'undefined' || !Chart.getChart) return [null, 'no Chart.js'];
      var charts = [...document.querySelectorAll('canvas')].map(function (cv) { return Chart.getChart(cv); }).filter(Boolean);
      if (!charts.length) return [null, 'no Chart.js charts'];
      var off = charts.filter(function (ch) {
        return ch.options.plugins && ch.options.plugins.tooltip && ch.options.plugins.tooltip.enabled === false;
      }).length;
      return [off === 0, off + ' of ' + charts.length + ' charts disable tooltips'];
    });
  });

  await check('section-spacing', function () {
    return page.evaluate(function () {
      var sections = [...document.querySelectorAll('section')];
      if (sections.length < 2) return [null, 'fewer than 2 <section> elements'];
      var gaps = [];
      for (var i = 1; i < sections.length; i++) {
        gaps.push(Math.round(sections[i].getBoundingClientRect().top - sections[i - 1].getBoundingClientRect().bottom));
      }
      if (gaps.every(function (g) { return g >= 48; })) return [true];
      // 0.4.0's fallback: a section's own margin + padding counts as spacing.
      // Apply it to both sections around each short gap, so two touching
      // unpadded sections cannot pass on an empty list.
      var thin = sections.filter(function (el, i) {
        if (!(gaps[i - 1] < 48 || gaps[i] < 48)) return false;
        var st = getComputedStyle(el);
        return parseFloat(st.marginTop) + parseFloat(st.paddingTop) +
          parseFloat(st.marginBottom) + parseFloat(st.paddingBottom) < 48;
      });
      return [thin.length === 0, 'gaps ' + gaps.join('px, ') + 'px (need >= 48px)'];
    });
  });

  await check('card-padding', function () {
    return page.evaluate(function () {
      var cards = [...document.querySelectorAll('.card')];
      if (!cards.length) return [null, 'no .card elements'];
      var min = Infinity;
      cards.forEach(function (el) {
        var st = getComputedStyle(el);
        min = Math.min(min, parseFloat(st.paddingTop), parseFloat(st.paddingRight),
          parseFloat(st.paddingBottom), parseFloat(st.paddingLeft));
      });
      return [min >= 24, cards.length + ' cards, minimum padding ' + Math.round(min) + 'px (need >= 24px)'];
    });
  });
} else {
  // The render-only items of md-to-scrolldeck's checklist.md (Scroll chrome,
  // Print); the token presence of each is verify-html.sh's job.
  await check('slides-full-height', function () {
    return page.evaluate(function () {
      var slides = [...document.querySelectorAll('.slide')];
      if (!slides.length) return [false, 'no .slide elements'];
      var short = slides.filter(function (el) { return el.offsetHeight < innerHeight - 1; });
      return [short.length === 0, short.length + ' slide(s) shorter than the viewport: ' +
        short.slice(0, 5).map(function (el) { return '#' + el.id; }).join(', ')];
    });
  });
  await check('scroll-snap-desktop', function () {
    return page.evaluate(function () {
      var snap = getComputedStyle(document.documentElement).scrollSnapType;
      var loose = [...document.querySelectorAll('.slide')].filter(function (el) {
        return getComputedStyle(el).scrollSnapAlign.indexOf('start') !== 0;
      }).length;
      return [/mandatory/.test(snap) && loose === 0,
        'html scroll-snap-type "' + snap + '", ' + loose + ' slide(s) not aligned to start'];
    });
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(200);
  await check('scroll-snap-off-mobile', function () {
    return page.evaluate(function () {
      var snap = getComputedStyle(document.documentElement).scrollSnapType;
      return [snap === 'none', 'html scroll-snap-type at 375px is "' + snap + '" (snap must be off under 767px)'];
    });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ media: 'print' });
  await check('print-hides-chrome', function () {
    return page.evaluate(function () {
      var shown = ['.progress', '.deck-header', '.deck-nav', '.next-cue'].filter(function (s) {
        return [...document.querySelectorAll(s)].some(function (el) { return getComputedStyle(el).display !== 'none'; });
      });
      var snap = getComputedStyle(document.documentElement).scrollSnapType;
      return [shown.length === 0 && snap === 'none', 'in print: visible ' + (shown.join(', ') || 'none') +
        ', scroll-snap-type "' + snap + '"'];
    });
  });
}

// Reported last so errors thrown during the checks (an onThemeChange rebuild in
// a timer, a resize handler) are counted, not just those on load.
await page.waitForTimeout(300);
report('zero-console-errors', errors.length === 0, errors.length + ' error(s): ' + errors.slice(0, 3).join('; '));

await browser.close();
var total = passed + failed;
if (failed === 0) {
  console.log('[OK] render-check ' + profile + ': ' + passed + '/' + total + ' passed');
  process.exit(0);
}
console.log('[FAIL] render-check ' + profile + ': ' + failed + ' of ' + total + ' failed');
process.exit(1);
