---
name: md-to-scrolldeck
description: >-
  Markdown 문서를 리더 보고용 세로 스크롤스냅 HTML 덱(scrollytelling) 한 파일로
  변환한다. Use for /visuals:md-to-scrolldeck, "이 md를
  프레젠테이션으로 만들어줘", "turn this report into slides", 또는 .md 를
  가리키며 슬라이드/덱 요청 시. 대시보드·인포그래픽·가로 덱은 visuals:visualize.
disable-model-invocation: true
license: MIT
allowed-tools: Bash, Read, Edit, Write, Grep, Glob
metadata:
  version: 0.1.0
  category: document-creation
  model_recommendation:
    tier: sonnet
    reason: "Editorial compression + bounded HTML generation from a fixed skeleton"
    claude: prefer
    non_claude: advisory-only
  tags: [presentation, html, scrollytelling, markdown, slides]
---

# visuals:md-to-scrolldeck — Markdown → vertical scroll-snap deck

## Help

If arg #1 is `-h`, `--help`, or `help`, read `references/help.md` and
output its content verbatim, then stop. **No file reads, no file writes.**

## Step 1: Parse Args + Validate Input

Required positional: exactly one `<input.md>`. Flags: `--out <path>`,
`--slides <n>`, `--outline-only`, `--lang <code>`, `--offline-font`,
`--no-open` — full table in `references/help.md`.

Missing/unreadable path → `[FAIL] visuals:md-to-scrolldeck: input not found:
<path>` + exit 1. Two+ positionals → `[FAIL] one Markdown file per run`. Non-`.md`
extension → `[WARN]`, not a stop.

Output path: `--out <path>` if given, else input's dir + basename with
`.html` (`docs/vision.md` → `docs/vision.html`); overwrite silently if it
already exists, but say so in the final report.

## Step 2: Read + Outline (do not skip)

Read the **entire** document first — you need the ending to know what the
opening should set up. Then apply `references/slide-curation.md` to compress
it into narrative beats (citation links kept as a source strip, `●` tables as
a matrix); this is the main quality lever, not a 1:1 heading→slide `map()`.

Print the **nav-dot outline** (id, label, archetype, `data-phase`, source
lines, plus what was cut — format in `slide-curation.md` → Step C) before
writing any HTML. First run that Step C's line-count check on the source
ranges; a range past the end of the file is `[FAIL]` — fix the outline.

- `--outline-only` → stop here.
- Fewer than 5 beats → `[WARN] too short — visuals:visualize one-pager fits better` and ask before continuing.
- More than 20 beats → propose a scope cut, don't silently build 30 slides.
- Otherwise → continue without waiting for approval; the printed outline is what lets the user interrupt, not a blocking prompt.

## Step 3: Build, Write, Verify, Deliver

Copy `references/scroll-deck-skeleton.md` and replace its `YOUR ... HERE`
tokens — **never write this HTML from scratch**. The chrome is load-bearing —
`references/checklist.md` enumerates every piece (the shared verifier greps
most of it); don't drop any.

Per-slide: pick the archetype from the outline, vary the slide treatment so no
three are identical, write real content only (never placeholder text or
invented figures). Keep the CDN webfont link; base64-embed only behind
`--offline-font`, after warning — see `references/font-and-bedrock-safety.md`.
`references/checklist.md` also lists what never to add back (out of scope here).

Then, in this order: (1) **one `Write` call** for the whole file — see
`font-and-bedrock-safety.md` § 2 for why one call, no chat echo; (2) run
`bash "$_skill/lib/vendor/verify-html.sh" --profile deck <out>.html`
(`$_skill`: guard block atop `references/checklist.md`); it must exit 0 —
fix and rewrite every `[FAIL]` first, never report a broken dot rail as `[OK]`.
Optional: `node "$_skill/lib/vendor/render-check.mjs" --profile deck <out>.html`
(exit 1: fix and re-run; exit 3: skipped, relay its `[MISSING]`/`[SKIP]` lines).
Then the judgement items in `references/checklist.md`; (3) auto-open unless
`--no-open` (`xdg-open` Linux/WSL, `open` macOS; never `wslview`, it errors on HTML).

Report:

```
[OK] visuals:md-to-scrolldeck slides=<n> out=<path>
file://<absolute-path>
```

Follow with the slide-id list and what was cut. Waived checklist items are
`[WARN] <item>: <reason>`, never silent.

Next: `Review the deck, or re-run with --slides <n> / --outline-only to
adjust the curation before another build.`

## Related Skills

`visuals:visualize` — the general-purpose sibling for dashboards, infographics,
posters, and horizontal decks; this skill owns the vertical scroll deck only ·
`visuals:excalidraw-diagram` — when the deliverable is a diagram, not a deck.
