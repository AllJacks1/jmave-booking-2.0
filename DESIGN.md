---
name: J-MaVe Booking
description: Staff quotation, booking and fleet system for J-MaVe Cars, set as a Swiss price sheet in logo yellow, ink and white.
colors:
  logo-yellow: "oklch(0.865 0.176 92)"
  logo-yellow-soft: "oklch(0.965 0.06 95)"
  ink: "oklch(0.17 0 0)"
  sheet-white: "oklch(1 0 0)"
  cool-ground: "oklch(0.948 0.004 250)"
  muted-field: "oklch(0.955 0.002 95)"
  muted-text: "oklch(0.45 0.005 95)"
  hairline: "oklch(0.885 0.003 95)"
  input-edge: "oklch(0.62 0.005 95)"
  negative-red: "oklch(0.5 0.19 27)"
  negative-soft: "oklch(0.96 0.025 25)"
  positive-green: "oklch(0.48 0.12 150)"
  positive-soft: "oklch(0.955 0.04 150)"
  warning-amber: "oklch(0.5 0.12 65)"
  warning-soft: "oklch(0.96 0.05 85)"
  rail-hover: "oklch(0.25 0 0)"
  rail-muted: "oklch(0.72 0 0)"
typography:
  display:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.005em"
    fontVariation: "'wdth' 75"
  headline:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.005em"
    fontVariation: "'wdth' 75"
  title:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.375
  body:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.43
    fontFeature: "'tnum' 1"
  label:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1rem
    letterSpacing: "0.08em"
  code:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontWeight: 700
    letterSpacing: "0.02em"
    fontFeature: "'tnum' 1"
    fontVariation: "'wdth' 85"
rounded:
  none: "0px"
spacing:
  row: "10px"
  card-sm: "12px"
  gutter: "20px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.sheet-white}"
    rounded: "{rounded.none}"
    height: "36px"
    padding: "0 12px"
  button-brand:
    backgroundColor: "{colors.logo-yellow}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    height: "36px"
    padding: "0 12px"
  button-outline:
    backgroundColor: "{colors.sheet-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    height: "36px"
    padding: "0 12px"
  input:
    backgroundColor: "{colors.sheet-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    height: "40px"
    padding: "4px 12px"
  service-band-self-drive:
    backgroundColor: "{colors.logo-yellow}"
    textColor: "{colors.ink}"
    typography: "{typography.headline}"
    padding: "10px 20px"
  service-band-with-driver:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.sheet-white}"
    typography: "{typography.headline}"
    padding: "10px 20px"
  payable-field:
    backgroundColor: "{colors.logo-yellow}"
    textColor: "{colors.ink}"
    typography: "{typography.display}"
    padding: "16px 20px"
  nav-item-active:
    backgroundColor: "{colors.logo-yellow}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    height: "32px"
  badge-status:
    rounded: "{rounded.none}"
    height: "20px"
    padding: "2px 6px"
---

# Design System: J-MaVe Booking

## Overview

**Creative North Star: "The Davao Grid"**

A quotation is a Swiss price sheet. The staff app is set in the International Typographic Style: one grid, flush-right tabular figures, square corners, and totals that are told apart by a fixed size step rather than by bold alone. The palette is the logo's three colours and nothing else carries brand: logo yellow, ink black, white. Yellow is never a decorative tint; it is a whole field that marks the one thing that matters on the surface (the active nav item, the Self-Drive service, the amount the client pays in full, the current selection).

Density is operational. Staff work desktop and phone equally with Messenger open beside the app, so the sheet is compact (20px gutter, 10px row rhythm) and every figure lines up in one column. White work sheets sit on a cool light-grey ground; an ink rail runs down the left. The dark theme is the same world inverted: ink grounds, white ink, and yellow taking over the primary action.

The quotation PDF (react-pdf) was not restyled in this world and still follows its own layout.

**Key Characteristics:**
- Logo yellow as full fields only, ink as the second voice, white sheets on cool grey.
- Archivo with its width axis: condensed 75% heavy for record numbers, titles and the payable figure; normal width for UI.
- Tabular figures on every element, app-wide.
- Square corners everywhere (radius 0).
- Three rule weights: 1px hairline, 2px ink rule, yellow field.
- Negative money carries a true minus sign, red, and a LESS tag.

## Colors

Three brand colours from the logo, a cool neutral ground, and three meaning colours that always travel with a word or sign.

### Primary
- **Logo Yellow** (oklch(0.865 0.176 92), about #F9C900): a field, never a text colour on white. Active nav item fill, Self-Drive service band and tag, selected Self-Drive segment, the payable row (Total contract value, Grand total) on the price sheet and the quotation document, the phone sticky total bar, text selection, focus ring in dark theme, and the 4px rule under the quotation document head.
- **Logo Yellow Soft** (oklch(0.965 0.06 95)): pale yellow wash reserved for yellow-family backgrounds that must not compete with a real field.

### Secondary
- **Ink** (oklch(0.17 0 0)): body text, the left rail, the 2px money rules, With Driver band and tag, Issued status badge, primary buttons and the focus ring in light theme. In dark theme ink inverts to near-white (oklch(0.96 0 0)) so With Driver stays the high-contrast opposite of yellow.

### Neutral
- **Sheet White** (oklch(1 0 0)): cards, tables, inputs, popovers; the paper the price sheet is printed on.
- **Cool Ground** (oklch(0.948 0.004 250)): page background, slightly blue so white sheets read as sheets.
- **Muted Field** (oklch(0.955 0.002 95)): the check strip (SheetFacts), table footers, card footers, hover rows.
- **Muted Text** (oklch(0.45 0.005 95)): labels, notes, minor money tiers; at least 4.5:1 on white and on Muted Field.
- **Hairline** (oklch(0.885 0.003 95)): 1px dividers between lines.
- **Input Edge** (oklch(0.62 0.005 95)): input and outline-button borders, at least 3:1 on white.
- **Rail Hover / Rail Muted** (oklch(0.25 0 0) / oklch(0.72 0 0)): nav hover fill and secondary rail text.

### Meaning colours
- **Negative Red** (oklch(0.5 0.19 27)) on **Negative Soft** (oklch(0.96 0.025 25)): discounts, credits, refunds, Lost status, destructive buttons.
- **Positive Green** (oklch(0.48 0.12 150)) on **Positive Soft** (oklch(0.955 0.04 150)): Accepted status.
- **Warning Amber** (oklch(0.5 0.12 65)) on **Warning Soft** (oklch(0.96 0.05 85)): Expired status.

### Named Rules
**The Field Rule.** Yellow is a field, never text on white. If yellow appears, it fills a block and ink sits on it.

**The One Payable Rule.** On any priced surface exactly one figure sits on yellow: the amount the client pays in full (Total contract value for Self-Drive, Grand total for With Driver). Yellow money fields exist only on the price-sheet payable row, the quotation document's payable row, and the phone total bar.

**The Service Pair Rule.** Self-Drive is yellow, With Driver is ink, in every band, tag and segmented control.

**The Sign Rule.** A negative amount always has the true minus sign (U+2212) and red; a reducing line also gets the LESS tag. Colour is never the only signal.

## Typography

**Display Font:** Archivo, condensed (wdth 75), weight 800
**Body Font:** Archivo, normal width
**Label/Mono Font:** Archivo for labels and codes; Geist Mono only for raw technical values (audit paths, hashes, UUIDs, temporary passwords)

**Character:** One grotesk family stretched along its width axis. Condensed heavy Archivo is the poster voice for numbers people quote aloud; normal-width Archivo does the reading. Tabular figures are set on `html`, so every amount, date and plate lines up.

### Hierarchy
- **Display** (800, wdth 75, 36px, line-height 1): the payable figure on the yellow field; page titles at desktop width.
- **Headline** (800, wdth 75, 30px, line-height 1): page titles on phone, the brand name; 24px for the quotation number on the document, and 24px uppercase in the service band and phone total bar.
- **Title** (700, 16px, 1.375): card titles, the Rental total label tier.
- **Body** (500, 14px): charge lines, table cells, form text; inputs at 16px on phone to prevent zoom.
- **Label** (600, 11px, 0.08em, uppercase): field labels in the check strip, table column heads, ledger stat labels, price-sheet group heads.
- **Code** (700, wdth 85, 0.02em, tabular): record numbers (QTN, JMV) and references wherever they appear as links.

### The total ladder
Money on the price sheet ranks by size, and each total says what it is:
- Charge line: 14px semibold figure.
- Minor (subtotal, card fee): 14px muted.
- Payment (refundable deposit, due today, balance on release): 18px bold.
- Major (Rental total): 24px bold.
- Payable: 36px condensed heavy on the yellow field.

### Named Rules
**The Size Step Rule.** Totals differ by size tier, not by weight alone. Do not add a total that shares a tier with a different kind of total.

**The One Code Rule.** Every record code uses the code style; a code is a key, not a sentence.

## Layout

Desktop quotation surfaces run two columns: form sections on the left, a sticky price sheet on the right. On phone the sheet follows the form in a single column and a fixed bottom bar on yellow keeps the payable figure on screen, with a Breakdown link back to the full sheet.

The shell is a black left rail (brand pin, condensed wordmark, grouped nav) that collapses to icons, and a light top bar with a breadcrumb (section / sub-page). Page heads put the condensed title or record number on the left and actions on the right, bottom-aligned.

Spacing rhythm: 20px sheet and card gutter (12px for small cards), 10px vertical padding on money rows, 16px between check-strip rows. Money columns are right-aligned with a 12px left pad so the figure column stays flush.

## Elevation & Depth

Flat. Depth comes from the ground-to-sheet contrast (white on cool grey), a 1px ring around cards, and rules. There are no ambient shadows in the staff app.

### Named Rules
**The Rule-Not-Shadow Rule.** Separate with a rule weight or a field, never a shadow: hairline (1px) between lines, ink rule (2px) above a new money tier, yellow field for the payable block.

## Shapes

Square corners throughout: `--radius` is 0, so every radius step resolves to 0px, including buttons, inputs, badges, tags and cards. The only silhouette with character is the brand pin image in the rail and document head. Borders do the shaping: 1px hairline, 2px ink, and the segmented control's 2px edge.

## Components

### Buttons
Compact and square.
- **Shape:** square (0px), 36px tall, 12px side padding, 14px semibold; 44px tall at the large size.
- **Primary:** ink fill, white text in light theme; yellow fill, ink text in dark theme. Hover drops to 85% opacity.
- **Brand:** yellow fill, ink text, hover 8% darker. Use where the action sits on a dark ground or is the single yellow field of its area.
- **Outline:** white fill, Input Edge border; hover to Muted Field.
- **Destructive:** white fill, red text and red 40% border; hover to Negative Soft.
- **Focus:** 2px ring in the ring colour with a 2px offset. Press nudges 1px down.

### Service segmented control
Two square cells, 44px tall, 2px edge, condensed uppercase 18px. The selected cell fills yellow (Self-Drive) or ink (With Driver) with a 2px ink border; the unselected cell is white with muted text.

### Chips: service tag and status badge
- **Service tag:** 20px tall, 11px bold uppercase, 0.06em; yellow for Self-Drive, ink for With Driver.
- **Status badge:** 20px tall, 12px semibold. Draft is a dashed outline, Issued is ink, Accepted green on green soft, Expired amber on amber soft, Lost red on red soft, Cancelled outline with strikethrough. Quick estimates use a dashed outline "Estimate". The word always carries the meaning.

### Cards / Containers
- **Corner Style:** square.
- **Background:** Sheet White on Cool Ground.
- **Shadow Strategy:** none; a 1px Hairline ring.
- **Internal Padding:** 20px (12px small). Footers on Muted Field with a top rule.

### Tables
Column heads use the label style with a ruled bottom edge; rows divide by hairlines and hover to Muted Field; footers carry a 2px ink rule over Muted Field, semibold. Amount columns are right-aligned. Reducing rows sit on Negative Soft with a LESS tag.

### Inputs / Fields
- **Style:** 40px tall, white, 1px Input Edge border, square, 500 weight text.
- **Focus:** border and 1px ring switch to the ring colour (ink light, yellow dark).
- **Error / Disabled:** red border with a soft red ring; disabled at 50% opacity.

### Navigation
Ink rail, 14px items with 16px lucide icons. Hover fills Rail Hover; the active item fills yellow with ink text and semibold weight. Group labels use the label style. Count badges sit at the item's right. The top bar breadcrumb shows the section in muted text, a slash, then the sub-page in semibold.

### Price sheet (signature)
The quotation's sticky right column, in order: service band (yellow or ink, condensed uppercase service name, quote kind at right); check strip on Muted Field (car, release, return, duration, client) in a two-column label/value grid; charge lines in one right-aligned column; the total ladder with its rule weights; the payable block on the yellow field with its own equation note ("Equals due today + balance on release"). It reads the pricing engine's result and never computes an amount.

### Money and the LESS tag
Every amount renders through one Money element: no-wrap, tabular, true minus sign and red when negative. The LESS tag is a 16px tall, 10px bold uppercase red outline label placed before a reducing line.

### Ledger stats
Label-over-figure stats on a booking's payments card, all on white. Rental balance due and Deposit held are strong figures (20px bold); the balance carries the note "Deposit not included". No ledger figure sits on yellow.

## Do's and Don'ts

### Do:
- **Do** put yellow only as a filled block with ink on it (oklch(0.865 0.176 92) under oklch(0.17 0 0)).
- **Do** give each priced surface exactly one payable figure on yellow, in condensed 800 at 36px (24px in the phone bar).
- **Do** pair Self-Drive with yellow and With Driver with ink in every band, tag and control.
- **Do** render every amount through Money: tabular, true minus (U+2212), red when negative, LESS tag on reducing lines.
- **Do** separate money tiers with a 2px ink rule and lines with a 1px hairline.
- **Do** set record numbers (QTN, JMV) and plates in the one code style.
- **Do** keep corners square (0px) on every component.

### Don't:
- **Don't** set yellow text on white or use yellow as a tint behind ordinary content.
- **Don't** separate totals by bold alone; use the size tiers of the total ladder.
- **Don't** add shadows to staff surfaces; depth is ground, ring and rule.
- **Don't** let colour be the only signal: status needs its word, a negative needs its sign.
- **Don't** use a second display family; condensed Archivo is the display voice.
