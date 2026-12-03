#!/bin/sh
# Regression test for lib/render-check.mjs (#55). POSIX sh, like the other
# tests here. The CI runner has no global playwright, so the part that must
# always pass is the "missing" path: exit 3, the install guidance, and no
# install attempt. Where a global playwright with Chromium IS reachable, the
# real checks also run on two self-contained fixtures (no network needed).
# Discovered by the reusable skill-check workflow's tests/*.sh convention.
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
checker="$root/lib/render-check.mjs"
if ! command -v node >/dev/null 2>&1; then
  printf '[SKIP] render-check: no node binary\n'
  exit 0
fi
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
fails=0
ok() { printf '[OK] render-check: %s\n' "$1"; }
bad() { printf '[FAIL] render-check: %s\n' "$1" >&2; fails=$((fails + 1)); }
# expect <label> <want-rc> <want-substring|-> <args...>
expect() {
  label=$1 want=$2 grepfor=$3
  shift 3
  rc=0
  out=$("$@" 2>&1) || rc=$?
  if [ "$rc" -ne "$want" ]; then
    bad "$label: exit $rc, expected $want"
  elif [ "$grepfor" != - ] && ! printf '%s\n' "$out" | grep -qF -- "$grepfor"; then
    bad "$label: output lacks '$grepfor'"
  else
    ok "$label"
  fi
}

cat >"$tmp/good.html" <<'HTML'
<!DOCTYPE html>
<html lang="en" class="theme-dark"><head><meta charset="utf-8"><style>
html.theme-dark { --bg: #030712; --text: #f9fafb; }
html.theme-light { --bg: #f8fafc; --text: #0f172a; }
body { margin: 0; background: var(--bg); color: var(--text); }
section { padding: 48px 24px; }
</style></head><body><main id="main-content">
<section><h1>One</h1></section><section><p>Two</p></section>
</main><script>
var current = 'dark';
function cycleTheme() { current = current === 'dark' ? 'light' : 'dark'; document.documentElement.className = 'theme-' + current; }
</script></body></html>
HTML
# The same page broken twice: a 600px block that overflows a 375px phone,
# and an error on load.
sed -e 's|<p>Two</p>|<div style="width:600px">Two</div>|' \
    -e 's|^var current|console.error("boom"); var current|' "$tmp/good.html" >"$tmp/bad.html"

expect "no arguments exits 2" 2 usage node "$checker"
expect "bad profile exits 2" 2 usage node "$checker" --profile bogus "$tmp/good.html"
expect "missing file exits 2" 2 "cannot read file" node "$checker" --profile viz "$tmp/nope.html"

# An empty global prefix: nothing to find, so exit 3 with the guidance, and
# the prefix must still be empty afterwards (no install was attempted).
mkdir "$tmp/prefix"
rc=0
env npm_config_prefix="$tmp/prefix" node "$checker" --profile viz "$tmp/good.html" >"$tmp/miss" 2>&1 || rc=$?
if [ "$rc" -eq 3 ]; then ok "no global playwright exits 3"; else bad "no global playwright: exit $rc, expected 3"; fi
for want in "[MISSING] global playwright" "npx playwright install chromium"; do
  if grep -qF -- "$want" "$tmp/miss"; then ok "guidance has '$want'"; else bad "guidance lacks '$want'"; fi
done
if [ -z "$(ls -A "$tmp/prefix")" ]; then ok "nothing installed into the prefix"; else bad "the checker wrote into the global prefix"; fi

rc=0
node "$checker" --profile viz "$tmp/good.html" >"$tmp/out" 2>&1 || rc=$?
if [ "$rc" -eq 3 ]; then
  printf '[SKIP] render-check: real checks - no global playwright/Chromium here\n'
else
  if [ "$rc" -eq 0 ]; then ok "clean fixture passes"; else bad "clean fixture: exit $rc"; cat "$tmp/out" >&2; fi
  rc=0
  node "$checker" --profile viz "$tmp/bad.html" >"$tmp/out" 2>&1 || rc=$?
  if [ "$rc" -eq 1 ]; then ok "broken fixture exits 1"; else bad "broken fixture: exit $rc, expected 1"; fi
  for want in "[FAIL] no-overflow-375" "[FAIL] zero-console-errors"; do
    if grep -qF -- "$want" "$tmp/out"; then ok "caught: $want"; else bad "broken fixture output lacks '$want'"; fi
  done
  # Two touching, unpadded sections: the fallback must not pass them vacuously.
  sed 's|section { padding: 48px 24px; }|section { padding: 0; }|' "$tmp/good.html" >"$tmp/flush.html"
  expect "touching sections caught" 1 "[FAIL] section-spacing" node "$checker" --profile viz "$tmp/flush.html"
fi
[ "$fails" -eq 0 ]
