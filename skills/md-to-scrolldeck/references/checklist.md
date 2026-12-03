# Pre-Flight Checklist — verify before reporting the deck done

Every mechanical item below is coded in the shared verifier — run it first,
and fix every `[FAIL]` before reading further:

```sh
if [ -n "${CLAUDE_PLUGIN_ROOT:-}" ]; then _skill="$CLAUDE_PLUGIN_ROOT/skills/md-to-scrolldeck"; else _skill="${HERMES_SKILL_DIR}"; fi
if [ -n "$_skill" ] && [ -f "$_skill/lib/vendor/verify-html.sh" ]; then
  bash "$_skill/lib/vendor/verify-html.sh" --profile deck <output>.html
else
  printf '[FAIL] skill dir unresolved — export CLAUDE_PLUGIN_ROOT=<plugin dir> or HERMES_SKILL_DIR=<skill dir>\n' >&2; false
fi
```

It prints its own labels, and it covers the two cross-checks a plain `grep`
cannot do: every dot `href` resolving to a real slide id in slide order, and
each `.next-cue` pointing at the *next* slide rather than any slide. Getting
the cue chain off by one is the most common wiring bug and it is the one
thing a count-only pass will always call `[OK]`.

### Optional render check (`--profile deck`)

When `verify-html.sh` exits 0, run
`node "$_skill/lib/vendor/render-check.mjs" --profile deck <output>.html` in the
same guard block. It loads the deck in headless Chromium and checks the
items in this list that need a real render. `verify-html.sh` only finds
their tokens in the text:

| Check | Pass condition |
|-------|----------------|
| `zero-console-errors` | No console error or uncaught exception on load or during the checks (reported last) |
| `no-overflow-375` / `-768` / `-1440` | No horizontal overflow at each width |
| `slides-full-height` | Every `.slide` is at least one viewport tall at 1440x900 |
| `scroll-snap-desktop` | Computed `html` `scroll-snap-type` is `y mandatory` (or `block mandatory`; `x`/`both` fail) and every slide aligns to `start` |
| `scroll-snap-off-mobile` | At 375px the computed `scroll-snap-type` is `none` |
| `print-hides-chrome` | Under print media, `.progress`, `.deck-header`, `.deck-nav` and `.next-cue` are `display: none` and snap is off |

Fix every `[FAIL]` (exit 1) and run it again. Exit 3 means nothing was
checked: Node, a global `playwright` or its Chromium is missing or will not
launch, or the deck's CDN font could not be fetched here (`[SKIP] network`;
see visualize's `references/render-checks.md` for the opt-in TLS mode).
Tell the user the render check was skipped and pass on its `[MISSING]` /
`[SKIP]` lines exactly as printed. Never install anything yourself. Continue with delivery, and check those items by
hand. Keyboard stepping is covered by the repo's `tests/scroll-deck-nav.sh`,
not here.

The remaining items need a human. Verify them by inspection of the file, not
from memory.

## Curation

- [ ] The nav-dot outline was produced and shown to the user **before** any
      HTML was written?
- [ ] Slide count is between 5 and 20, and matches the outline?
- [ ] Slides are narrative beats, not a 1:1 copy of the source headings?
- [ ] Reference lists / link dumps / appendices were cut, and the cuts were
      reported? (A kept paragraph's trailing citation links are not a dump:
      they sit in that slide's `.slide__sources` strip, not in the body.)
- [ ] Every slide traces to a source line range — nothing invented — and the
      ranges passed the line-count check in `slide-curation.md` → Step C
      before any HTML was written?
- [ ] Every `.slide__sources` link opens in a new tab with
      `rel="noopener noreferrer"`, and a relative source URL was kept as plain
      text with a `[WARN]`? (The verifier checks absolute href, `target`, `rel`.)
- [ ] A source table of only `●` / blank cells became a matrix slide whose
      list replaces the table at 390px; a table with any other cell value
      stayed an ordinary table?
- [ ] Reading the headlines in order tells a coherent story?
- [ ] One idea per slide, headline <= ~10 words, body <= ~40 words?
- [ ] Slide variants alternate — no three consecutive identical treatments?

## Scroll chrome

- [ ] `scroll-snap-type: y mandatory` on `html` and
      `scroll-snap-align: start` on `.slide`, with **no**
      `scroll-behavior: smooth` and **no** `scroll-snap-stop: always`?
- [ ] `.progress__bar` present and wired — `updateProgress()` sets its
      `scaleX` from scroll position, on `scroll` and `resize`?
- [ ] `.deck-header` counter reads `01 / NN` with the real slide count, and
      `data-phase` on every slide feeds `.deck-header__phase`?
- [ ] `IntersectionObserver` sets the active slide — the one on the viewport's
      centre line — and moves `aria-current="step"` across the dots?
- [ ] `.reveal` is shown by `data-seen`, which is never removed, so a slide
      once shown cannot go blank again?
- [ ] `ArrowDown` / `ArrowUp` (plus PageDown/PageUp/Space) call `step()` and
      Home/End call `goTo()`, always with `preventDefault()`? `step()` shows a
      tall slide's overflow (`alignActiveSlide()`) before it moves on, and
      `goTo()` uses `scrollIntoView` with `behavior: "auto"`.
- [ ] A click on `a[href^="#"]` goes through `goTo()` and moves focus to the
      target slide?

## Accessibility and resilience

- [ ] `@media (prefers-reduced-motion: reduce)` present, disabling
      animations, transitions, and the `.reveal` transform?
- [ ] Content is visible without JS — `.reveal` hiding is scoped to `.js`,
      and a `<noscript>` note is present?
- [ ] Every `<section class="slide">` has `aria-labelledby` matching its own
      heading id, and every dot has a descriptive `aria-label`?
- [ ] `<html lang>` matches the source document's language, and Korean text
      keeps `word-break: keep-all`?
- [ ] No horizontal overflow at 375px; snap is disabled under 767px?

## Print

- [ ] `@media print` turns scroll-snap **off** (`scroll-snap-type: none`)?
- [ ] Print hides `.progress`, `.deck-header`, `.deck-nav`, `.next-cue`?
- [ ] Every slide breaks onto its own page
      (`break-after: page` / `page-break-after: always`) so all slides
      stack instead of only the first one printing?
- [ ] `.reveal` forced visible in print?
- [ ] Dark slides set `print-color-adjust: exact`?

## Explicitly out of scope (fail if present)

This format deliberately diverges from `visuals:visualize`. Do not "fix" these
back by copying that skill's skeleton — the omissions are intentional.

- [ ] **No** `.viz-menu` hamburger, no `toggleMenu()`?
- [ ] **No** theme toggle / `cycleTheme()` / `.theme-dark` / `.theme-light`
      classes — this deck is a single designed light-paper theme with dark
      slide variants used as *editorial* contrast, not as a user setting?
- [ ] **No** PNG export, no `html-to-image` CDN script?
- [ ] **No** base64 `@font-face` data URI, unless the user explicitly asked
      for offline operation and was warned (see
      `font-and-bedrock-safety.md`)?

## Delivery

- [ ] Every rule in [font-and-bedrock-safety.md](font-and-bedrock-safety.md)
      § 2 met? (That file is the owner; do not restate its rules here.)
- [ ] Output path is the input's directory + basename with `.html`, unless
      the user specified a path?
