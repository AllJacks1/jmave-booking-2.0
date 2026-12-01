# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Staff of J-MaVe Cars, a car rental business in Davao City, Philippines. Four roles (`super_admin`, `admin`, `sales`, `operations`; see `docs/PLAN.md` §2).

- **Sales** create quick and formal quotations, convert them to bookings and record payments, usually while chatting with the client on Messenger in another window.
- **Admins** review the team's quotations and bookings, void payments, manage users and read the audit log.
- **Operations** work the Daily Movement board: release and return check-ins (time, odometer, fuel).

Staff use the app on office desktops/laptops and on phones about equally. Both must work well.

The public booking page (`/book`) and the shared quotation link (`/q/[token]`) are seen by clients.

## Product Purpose

One system for quotations, bookings, payments, fleet calendar, daily vehicle movement, rewards and public booking requests. It replaces a Google Sheets workbook and Google Calendar. Success: a quotation is priced correctly, read correctly by staff and client, and becomes a booking without a double-booked car.

## Positioning

Built around J-MaVe's own pricing rules (rate cards, holidays, new-client discount, reservation fee, deposit, With Driver rules) and numbering (`QTN-2026-929`, `QTN-WD2026-119`), so staff do not re-calculate anything by hand.

## Operating Context

- Money is pesos (₱), stored as centavos. Time is Asia/Manila.
- A priced quotation carries several totals that are easy to confuse: rental total, refundable deposit, reservation fee, balance on release, total contract value. Lines can be negative (discounts, redeemed points).
- Confirmed risk areas for human error (user, 2026-12-01), all four:
  1. which total is which (rental total vs total contract value vs balance on release vs deposit);
  2. discounts and fees missed (5% new-client discount, reservation fee, carwash, negative lines);
  3. dates, days and times (release/return date and time, day count);
  4. wrong car or service (Self-Drive vs With Driver, vehicle, body type, category).
- Quotations are shared as PDF, as copy-paste text for Messenger, and as a share link.

## Capabilities and Constraints

Stack is fixed (Next.js App Router, Tailwind, shadcn/ui, lucide-react; see `CLAUDE.md`). All price math stays in `src/lib/pricing/`; the UI only displays results. Every action is permission-checked on the server. Light and dark themes exist.

## Brand Commitments

- Name: **J-MaVe Cars**, tagline "Convenience & Quality Combined".
- Logo: yellow/gold location pin with a steering wheel and "M", black outlined lettering, on white. The app's colours must follow the logo: **yellow/gold, black, white** (user, 2026-12-01).

## Evidence on Hand

- User-guide screenshots with invented data: `docs/user-guide/*.png`.
- Quote document layout and terms: `docs/reference/quote-documents.md`.
- Real client data exists only in `migration/source/` (gitignored). Never use it in UI, tests or docs.

## Product Principles

1. A number must never be misread. Every amount says what it is, and the amount that matters most is the most visible.
2. Show what the system decided (service, car, dates, days, discount applied) next to the price, so staff can check it at a glance before issuing.
3. The same thing looks the same everywhere: a status, a total, a negative line.
4. Works on a phone as well as on a desk.

## Accessibility & Inclusion

Text contrast at least WCAG AA (Phase 5 fixed muted text to 4.5:1). Colour is never the only signal for status or for negative amounts.
