---
name: FestiOps
description: Event plans that repair only what broke, drawn as a circuit on charcoal.
colors:
  coal: "#24231f"
  coal-grid: "#2b2a25"
  rule: "#3b3a34"
  wire: "#76736a"
  ivory: "#efe9db"
  stone: "#c9c3b3"
  dim: "#b7b3a6"
  forest: "#4e9369"
  leaf: "#8fcca3"
  ember: "#c96a37"
  flame: "#e69062"
typography:
  display:
    fontFamily: "Jost, Segoe UI, sans-serif"
    fontSize: "clamp(1.6rem, 3.6vw, 3.2rem)"
    fontWeight: 600
    lineHeight: 1.04
    letterSpacing: "0.05em"
  headline:
    fontFamily: "Jost, Segoe UI, sans-serif"
    fontSize: "clamp(1.6rem, 3vw, 2.4rem)"
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: "0.14em"
  title:
    fontFamily: "Jost, Segoe UI, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 500
    lineHeight: 1.55
    letterSpacing: "0.14em"
  body:
    fontFamily: "Jost, Segoe UI, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
    fontFeature: "tnum"
  label:
    fontFamily: "Jost, Segoe UI, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: "0.08em"
  wordmark:
    fontFamily: "Jost, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: "0.3em"
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.625
    letterSpacing: "0em"
rounded:
  none: "0px"
spacing:
  gutter: "20px"
  gutter-sm: "32px"
  column-gap: "32px"
  section-top: "80px"
  section-top-lg: "112px"
  section-bottom: "96px"
  grid: "48px"
components:
  button-solid:
    backgroundColor: "{colors.ivory}"
    textColor: "{colors.coal}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "12px 20px"
    height: "44px"
  button-solid-hover:
    backgroundColor: "{colors.stone}"
    textColor: "{colors.coal}"
  button-line:
    backgroundColor: "transparent"
    textColor: "{colors.ivory}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "12px 20px"
    height: "44px"
  switch:
    backgroundColor: "transparent"
    textColor: "{colors.ivory}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "10px 16px"
    height: "44px"
  switch-active:
    backgroundColor: "{colors.ivory}"
    textColor: "{colors.coal}"
  node-lit-narrow:
    backgroundColor: "{colors.leaf}"
    textColor: "{colors.coal}"
    rounded: "{rounded.none}"
---

# Design System: FestiOps

Scope: this system covers the landing page at `/` (`frontend/src/landing/`, stylesheet `landing.css`). The dashboard at `/demo` (`frontend/src/Dashboard.tsx`, `frontend/src/styles.css`) keeps its older, separate styling and is not part of this system. Each page loads its own stylesheet through a full page load, so the two never mix; do not borrow dashboard values here or landing values there until the dashboard is deliberately brought into this world.

## Overview

**Creative North Star: "Circuit on Charcoal"**

The plan is a circuit. Facts and decisions are square terminals joined by orthogonal wires, laid on a charcoal board with a faint drafting grid, and a disruption sends current only along the wires it reaches. Everything on the page is an instrument reading of that one idea: ivory type and single rules frame panels the way a schematic frames a sheet, forest green is current, and muted orange is the one thing that changed. The world is translated from the Kraftwerk "Man-Machine" catalogue world into a pinned palette of warm ivory, charcoal, deep forest and muted orange.

Restraint carries the drama. Space around the circuit is charged and left empty, the evaluation is a tight tabular field, and hovering a decision isolates its wires by dimming the rest. The page refuses the category default of a glowing dark SaaS hero, a dashboard screenshot and a grid of rounded cards: no glow, no colour gradients, no pills, no lifted cards.

**Key Characteristics:**
- Charcoal ground with a faint 48px construction grid.
- Square nodes, orthogonal wires, panels divided by single 1px rules.
- Forest green means current: rerun, lit, passed.
- One orange element lit at a time: the changed fact or the hazard.
- Jost in tracked capitals for display and labels; sentence case for reading.
- Zero corner radius and zero shadow everywhere.
- One authored motion: current travelling along the wires.

## Colors

A warm, low-chroma board (charcoal, ivory, warm greys) with exactly two signal colours, each in a fill tone and a text tone.

### Primary
- **Forest Current** (#4e9369): Lit wires, lit nodes and junctions on the wide circuit, the step rail in "How it repairs", filled task cells, passed-check squares, list bullets, text selection.
- **Leaf** (#8fcca3): Forest's legible tone. Text that reports current ("rerun", the final hero line, step records) and the fill of lit nodes on narrow screens.

### Secondary
- **Ember** (#c96a37): The changed fact's node and wire, the 4px hazard rule under the hero, the logo's source terminal, failed-check squares, the refused publish node.
- **Flame** (#e69062): Ember's legible tone. The changed fact's label, "Refused before publication", and the focus ring.

### Neutral
- **Coal** (#24231f): The ground for everything; also the fill of unlit nodes and text on ivory or leaf.
- **Coal Grid** (#2b2a25): The 1px lines of the construction grid only.
- **Rule** (#3b3a34): Every divider, frame and table line.
- **Wire** (#76736a): Unlit wires, unlit junctions, empty task cells, outline-button borders, scrollbar thumb. 3.3:1 on coal.
- **Ivory** (#efe9db): Primary type, the solid button, the active switch, the publish glyph.
- **Stone** (#c9c3b3): Secondary text beside reading text: table cells, captions, nav links, muted copy, solid-button hover. Prose read in sentences (ledes, section intros, feature bodies, FAQ answers) is Ivory.
- **Dim** (#b7b3a6): Field labels, captions, kept/unlit node states, source notes, file paths. 7.5:1 on coal.

### Named Rules
**The One Ember Rule.** Only one orange element is lit at a time: the changed fact and its wire. The hero hazard rule and the logo's terminal are the only standing orange. The active control is an ivory inversion, never orange; the flame focus ring is the sole interaction state allowed to be orange.

**The Readable Wire Rule.** Unlit wires use Wire (#76736a), never Rule (#3b3a34): a wire is a graphic that carries meaning and must hold at least 3:1 on Coal.

**The Current Is Green Rule.** Forest and Leaf mean one thing: this was rerun, is live, or passed. Never use them for decoration or for kept state.

## Typography

**Display and Label Font:** Jost (self-hosted variable woff2, 100 to 900), fallback Segoe UI, sans-serif. A geometric face that reads as engineered signage in tracked capitals.
**Body Font:** Jost, sentence case, with tabular numerals on by default (`font-variant-numeric: tabular-nums` on body).
**Mono Font:** JetBrains Mono (self-hosted variable woff2, 100 to 800), fallback ui-monospace, monospace.

### Hierarchy
- **Display** (600, clamp(1.6rem, 3.6vw, 3.2rem), line-height 1.04, 0.05em, caps, balanced): The hero headline only, one statement per line, the last line in Leaf.
- **Headline** (500, clamp(1.6rem, 3vw, 2.4rem), line-height 1.25, 0.14em, caps): Section titles (`h2`) and the footer call.
- **Title** (500, 1.125rem, 0.14em, caps): Step names and pricing tiers (`h3`); 15px for definition terms.
- **Body** (400, 1.0625rem, line-height 1.6, sentence case): All reading text, capped at 42 to 62ch. Ledes run 1rem to 1.125rem in Stone; readout prose runs 15px.
- **Label** (600 or inherited, 13px, 0.08em, the `caps` utility): Nav links, buttons, switches, table heads, readout field names, circuit node names and states.
- **Wordmark** (600, 15px, 0.3em, caps): The FestiOps mark in the top band only.
- **Mono** (400, 13 to 14px): Fact names and versions, commands, repository paths and measured counts.

### Named Rules
**The Tracked Caps Rule.** Display and label type is Jost in tracked capitals; anything meant to be read as a sentence is sentence case, never caps. Headings and buttons track at 0.14em (the `caps-head`, `btn` and `tab` utilities); 13px labels track at 0.08em (`caps`), because wide tracking at that size slows reading.

**The Mono Is Evidence Rule.** Mono is only for fact versions, commands, code paths and measured figures. Never for headings, labels or decoration.

## Layout

One container, `max-width: 1344px`, centred, with 20px side gutters rising to 32px from 640px. Sections are separated by a single top rule and open with a 12-column grid at 1024px and above (32px gap): the title spans 6 columns, the intro sits in columns 8 to 12. Section content starts 80px below the rule (112px at 1024px) and ends 96px above the next.

The body carries a 48px construction grid (1px Coal Grid lines, offset by -1px). It is intentional: it is the drafting sheet the circuit sits on, and the space around the circuit is left empty on purpose.

The circuit has two authored layouts rather than a scaled one: a wide 1200x480 board at 820px and above, and a tall 360x545 board below it with larger nodes that hold their labels inside. The readout panel sits beside the board at 1024px (fixed 22rem column) and below it otherwise. Breakpoints are Tailwind's defaults (640, 768, 1024) plus the circuit's own 820px switch. The header is a sticky top band; below 768px its anchors move to a second scrolling row.

## Elevation & Depth

Flat. There are no shadows anywhere; depth comes only from rules, frames and the fill contrast between Coal and the signal colours. The sticky header is Coal at 95% with a small backdrop blur so content does not show through its text; this is the only translucency and it is not a material to reuse.

**Shadow Vocabulary:** none.

### Named Rules
**The No Glow Rule.** Nothing glows, lifts or blurs to signal state. A lit element changes fill; that is all.

## Shapes

Every corner is square (0px). Nodes are squares (48px on the wide board, 150x50 boxes on the narrow board, 36px fact node), junctions are 10px squares, task cells are 12px squares, bullets are 8px squares. Wires are 3px strokes routed orthogonally with right-angle turns only. Frames are 1px Rule lines; the step rail and step markers use 2 to 3px Forest strokes. The one icon drawn on the page is a plus that rotates 45 degrees to become a cross (FAQ toggle, refused publish).

## Components

### Buttons
Engineered, square and quiet. Shared anatomy (`btn`): inline-flex, 44px minimum height, 12px by 20px padding, 1px border, 14px Jost 600 in tracked caps, 0px radius, colour transitions at 200ms.
- **Solid** (`btn-solid`): Ivory fill, Coal text, Ivory border. Hover: Stone fill and border. The primary action, "Open live demo".
- **Line** (`btn-line`): Transparent, Ivory text, Wire border. Hover: Ivory border. Secondary actions.
- **Focus:** a 2px Flame outline offset 3px, from the global `:focus-visible` rule.

### Disruption switches
A segmented row of square buttons sharing borders (-1px overlap), 44px minimum height, 13px caps 600. Rest: Wire border, Ivory text; hover: Ivory border. Active (`aria-pressed`): Ivory fill, Coal text, raised above its neighbours. Grouped in a `fieldset` with a caps legend.

### Circuit (signature component)
The live plan as a schematic SVG. The changed fact is an Ember square with a Flame caps label and a Dim state word; its wire is Ember. Decision nodes are squares: unlit nodes are Coal with a Dim 2px stroke and a Dim "kept" state; lit nodes are Forest on the wide board, and Leaf fill with Coal text on narrow screens. Lit wires are Forest, unlit wires Wire. When the follow-up change is refused, the fact wire turns dashed (6 6), no wire is lit, and the publish node takes an Ember stroke with a rotated cross. Hovering a decision dims unrelated wires to 0.18 and unrelated nodes to 0.45 opacity. Every state is also written in words in the readout and the SVG `title`/`desc`.

### Readout
A ruled side panel (`aria-live="polite"`) beside or below the circuit: caps Dim field labels over mono fact values, a definition grid of Rerun (Leaf label), Kept and Full rerun counts, and the outcome in Ivory sentence case.

### Tables and task cells
Full-width, ruled top and bottom with 1px Rule row lines, caps Dim headings, 15px body. Task counts are a row of five 12px squares (Forest filled, Wire outline empty) followed by the mono count.

### Step rail
Four steps on a 3px Forest rail (vertical below 768px, horizontal above), each marked by a 44px square with a 2px Forest border and a mono numeral, then a caps title, Stone body, and a ruled record line in Leaf.

### Disclosure (FAQ)
`details` rows divided by Rule lines, 56px minimum height, 18px question, an Ivory plus that rotates 45 degrees over 300ms when open, answer in Stone at 62ch.

## Do's and Don'ts

### Do:
- **Do** keep every element on Coal (#24231f) over the 48px Coal Grid (#2b2a25) construction grid.
- **Do** light exactly one orange element at a time: the changed fact and its Ember (#c96a37) wire.
- **Do** show the active control as an ivory inversion (Ivory #efe9db fill, Coal text).
- **Do** draw unlit wires in Wire (#76736a), at least 3:1 on Coal.
- **Do** fill lit nodes with Leaf (#8fcca3) and set their labels in Coal on narrow screens.
- **Do** keep every corner square (0px), including buttons.
- **Do** set display type in Jost tracked caps (`caps-head`, 0.14em), labels in `caps` (0.08em) and reading text in sentence case.
- **Do** write every state in words as well as colour.
- **Do** make the single authored motion the current travelling along lit wires (900ms, cubic-bezier(0.16, 1, 0.3, 1), staggered 260ms and 520ms), and stop it under `prefers-reduced-motion`.

### Don't:
- **Don't** use orange for active, selected or hover states; the focus ring is the only interactive orange.
- **Don't** use mono for anything but fact versions, commands, code paths and measured figures.
- **Don't** put eyebrow labels or kickers above section headings; caps field labels belong only inside the readout, table heads and form legends.
- **Don't** use colour gradients as fills or backgrounds, and don't add glow or shadows. (The grid's hard-stop 1px lines and the mobile nav's overflow fade mask are functional, not decoration.)
- **Don't** round corners, use pills, or lift panels into cards.
- **Don't** add a second animation language; state changes are colour and opacity transitions only.
- **Don't** apply this system to the `/demo` dashboard or pull dashboard styles into the landing page without a deliberate migration.
