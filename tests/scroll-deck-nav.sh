#!/bin/sh
# Browser regression test for the scroll deck's keyboard navigation (#50):
# builds a deck from scroll-deck-skeleton.md with slides up to 5x the viewport
# and drives its key handler in headless Chrome. No dependency beyond a Chrome
# binary; skipped where there is none.
# shortcut: --dump-dom produces no frames, so observers and scroll events never
# fire and wheel/touch scrolling is not covered; use a CDP driver if it must be.
# Discovered by the reusable skill-check workflow's tests/*.sh convention.
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
chrome=""
for c in google-chrome google-chrome-stable chromium chromium-browser; do
  if command -v "$c" >/dev/null 2>&1; then chrome=$c; break; fi
done
if [ -z "$chrome" ]; then
  printf '[SKIP] scroll-deck-nav: no Chrome/Chromium binary\n'
  exit 0
fi
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# The first html block of the skeleton, filled with six bare slides (no
# webfont link: the test must not depend on the network).
awk '
  /^```html/ { if (!seen++) on = 1; next }
  /^```/ { on = 0 }
  !on { next }
  /YOUR SLIDES HERE/ {
    n = split("1 1.1 1 2.6 1 5", h, " ")
    for (i = 1; i <= n; i++)
      printf "<section class=\"slide\" id=\"s%d\" style=\"height:calc(%s*100vh)\"><p class=\"reveal\">%d</p></section>\n", i, h[i], i
    next
  }
  /cdn.jsdelivr.net/ { next }
  { gsub(/#SECOND-SLUG/, "#s1"); print }
' "$root/skills/md-to-scrolldeck/references/scroll-deck-skeleton.md" >"$tmp/deck.html"

cat >>"$tmp/deck.html" <<'HTML'
<script>
addEventListener("load", async () => {
  const errors = [];
  const slides = [...document.querySelectorAll(".slide")];
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const active = () => document.querySelector(".slide[data-active]");
  const check = (label, ok) => { if (!ok) errors.push(label + " y=" + scrollY + " active=" + active()?.id); };
  const invariant = (label) => {
    const centre = slides.find((s) => {
      const r = s.getBoundingClientRect();
      return r.top <= innerHeight / 2 && r.bottom > innerHeight / 2;
    });
    check(label, centre === active() && centre?.dataset.seen === "true");
  };
  const press = async (key, init = {}, target = document.body) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    await wait(60);
    return event.defaultPrevented;
  };
  try {
    await wait(200);
    // Forward: every key scrolls, never past unread content, to the very end.
    const end = document.documentElement.scrollHeight - innerHeight;
    for (let i = 0; i < 60 && scrollY < end - 1; i++) {
      const before = scrollY;
      check("forward key not owned", await press("ArrowDown"));
      check("forward step", scrollY > before && scrollY - before <= innerHeight + 1);
      invariant("forward invariant");
    }
    check("end not reached", scrollY >= end - 1);
    const last = scrollY;
    await press("ArrowDown");
    check("moved past the end", Math.abs(scrollY - last) <= 1);
    for (let i = 0; i < 60 && scrollY > 0; i++) {
      const before = scrollY;
      await press("ArrowUp");
      check("backward step", scrollY < before);
      invariant("backward invariant");
    }
    check("top not reached", scrollY === 0);
    check("no slide goes blank again", slides.every((s) => s.dataset.seen === "true"));
    // Two keys through a slightly tall slide: bottom edge, then the next slide.
    document.querySelector('.next-cue').click();
    await wait(60);
    invariant("cue invariant");
    check("cue target and focus", active().id === "s1" && document.activeElement.id === "s1" && location.hash === "#s1");
    await press("PageDown", {}, document.activeElement);
    check("tall slide top", active().id === "s2" && Math.abs(active().getBoundingClientRect().top) <= 1);
    await press("PageDown");
    check("tall slide bottom", active().id === "s2" && Math.abs(active().getBoundingClientRect().bottom - innerHeight) <= 1);
    await press("PageDown");
    check("after tall slide", active().id === "s3");
    await press("End");
    check("End", active().id === "s6");
    await press("Home");
    check("Home", active().id === "hero" && scrollY === 0);
    // Guards: what the script must leave to the browser.
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true }])
      check("modifier left native " + JSON.stringify(init), !(await press("ArrowDown", init)));
    const input = document.body.appendChild(document.createElement("input"));
    check("input left native", !(await press("ArrowDown", {}, input)));
  } catch (error) {
    errors.push(String(error));
  }
  document.title = errors.length ? "NAV-FAIL " + errors.slice(0, 5).join(" | ") : "NAV-OK";
});
</script>
HTML

fails=0
for size in 1280,800 1280,600 500,667; do
  out=$("$chrome" --headless=new --no-sandbox --disable-gpu --user-data-dir="$tmp/p" \
    --window-size="$size" --virtual-time-budget=60000 --dump-dom "file://$tmp/deck.html" 2>/dev/null || true)
  got=$(printf '%s\n' "$out" | sed -n 's/.*<title>\(NAV-[^<]*\)<.*/\1/p')
  if [ "$got" = NAV-OK ]; then
    printf '[OK] scroll-deck-nav at %s\n' "$size"
  else
    printf '[FAIL] scroll-deck-nav at %s: %s\n' "$size" "${got:-no result from $chrome}" >&2
    fails=$((fails + 1))
  fi
done
[ "$fails" -eq 0 ]
