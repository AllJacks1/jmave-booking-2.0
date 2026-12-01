---
version: 1
slug: "src-app-staff-quotes"
primary_target: "src/app/(staff)/quotes"
related_targets: ["src/app/(staff)","src/components"]
---

# Staff app (quotations deepest)

Scope: whole staff app shell and shared components; deep hierarchy rework of quick quote, new/edit quotation, quotation view. Mode: Operate.
Audience: sales, admin, operations staff; desktop and phone equally; Messenger open beside the app.
Task: price, check and issue quotations without misreading a number; then book, pay, release and return.
Constraints: brand yellow/black/white from the logo; price math stays in src/lib/pricing; shadcn/Tailwind stack; light and dark themes; AA contrast; colour never the only signal.
Memorable moment: the payable figure on a full yellow field at the foot of a size-ranked total ladder.
Unresolved: public /book and /q pages inherit tokens only in this pass.

## Direction contract

THESIS: A quotation is a Swiss price sheet: one grid, flush-right tabular figures, every total ranked by a fixed size step. Refuses the category default of same-weight white cards where totals differ only by bold.

OWN-WORLD: Logo yellow #F9C900 as full fields (active nav marker, Self-Drive band, payable block, primary focus), ink black #111 rail and rules, white work surfaces on a cool light-grey ground. Archivo grotesk with width axis: condensed 75% heavy for record numbers and display, normal width for UI, tabular figures everywhere. Square corners, rules in three weights (hairline line, 2px black subtotal rule, yellow field). Negative amounts red with a LESS tag and a minus sign. Codes (QTN, JMV, plates) in one code style.

STORY: Staff see what is being quoted (service, car, dates, days, discount) in a check strip, read each line in one right-aligned column, and know which total is which by its size step and label; they issue with confidence.

FIRST VIEWPORT: Black left rail (brand pin + wordmark, yellow active bar), light top bar with breadcrumb, page head with condensed record number or title and status. Desktop two columns: form sections left; sticky price sheet right: service band, check strip, lines, subtotal rule, total ladder (Rental total L, deposit/fee/balance M), Total contract value on yellow field XL, actions below. Phone: single column, price sheet after form with a sticky bottom summary showing the payable figure.

FORM: International Typographic Style price sheet; candidate 6 of 7 on my ordered list; seed:2e9d69edd05a5e4f. Raises: scale-only total hierarchy (specimen); service band (acetate tab board); right-aligned sum check (j-card); record number as headline (catalog sleeve); codes as keys (event catalog).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
