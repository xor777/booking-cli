# Booking.com CLI go/no-go notes

Last evidence:

- `reports/raw/graphql-autocomplete-accommodations.booking.com-minimal-basic.txt`
- live smoke: `booking-direct` for Paris, London, Madrid on 2026-06-27

## What works

- Official Demand API OpenAPI spec is reachable.
- Demand API exposes the right product surface:
  - `/accommodations/search`
  - `/accommodations/availability`
  - `/accommodations/details`
  - `/orders/preview`
  - `/orders/create`
- URL builder and CLI selection flow are locally testable with fixture data.
- Booking-owned destination discovery works without partner credentials:
  `https://accommodations.booking.com/dml/graphql` accepts the
  `AutoComplete` query and returns `destId` / `destType`.
- AWS WAF token acquisition is working in a Node VM using the challenge page
  `gokuProps` and Booking's AWS WAF `challenge.js`.
- With a fresh `aws-waf-token`, direct `www.booking.com/searchresults.html`
  fetches return HTTP 200 and contain parseable hotel links.
- Search result cards expose Booking-generated availability URLs with
  `matching_block_id`, `all_sr_blocks`, and `sr_pri_blocks`.
- Property pages expose a native GET form:
  `https://secure.booking.com/book.html` with `hprt-form`.
- A synthesized GET URL using the form's hidden fields plus
  `nr_rooms_<blockId>=1` returned HTTP 200 and the title
  `Booking.com: Your Details`, with personal-data fields such as `firstname`
  and `lastname`.
- End-to-end `booking-direct` searches worked for:
  - Paris, France: `destId=-1456928`, `destType=city`
  - London: `destId=-2601889`, `destType=city`
  - Madrid: `destId=-390625`, `destType=city`

## What still needs hardening

- Demand API sandbox returns `401` without credentials. This is expected and
  confirms partner auth is required.
- `www.booking.com/searchresults.html` still returns CloudFront/AWS WAF `202`
  challenge before hotel data is returned. The prototype handles this by
  executing the challenge in a VM, not by opening a browser.
- `www.booking.com/dml/graphql` still returns WAF `202` without a token.
  The working destination discovery endpoint is the Booking-owned
  `accommodations.booking.com/dml/graphql`.
- Legacy `/autocomplete_csrf` is not currently useful: full context plus CSRF
  variants produced empty `400`, `403`, or `429` responses.
- Legacy `distribution-xml.booking.com` returns HTTP Basic auth requirement.
- HTML parsing is intentionally narrow: it extracts hotel links and the selected
  booking form URL, not full price, tax, or cancellation semantics.
- The WAF-token runner is a research implementation. It needs expiry handling,
  retry strategy, telemetry, and drift tests before any production decision.

## Current interpretation

The no-key, no-browser, no-third-party path is now proven as a research
prototype:

1. Resolve user text to a Booking destination via
   `accommodations.booking.com/dml/graphql`.
2. Build `searchresults.html?dest_id=...&dest_type=...` with stay params.
3. Fetch the AWS WAF challenge page for that URL.
4. Execute `challenge.js` in a Node VM with browser-like primitives.
5. Send the resulting `aws-waf-token` as a cookie.
6. Parse hotel anchors from the returned Booking search HTML.
7. Preserve the Booking availability CTA URL for the selected hotel.
8. Fetch the selected property page and parse `hprt-form`.
9. Build `secure.booking.com/book.html` with hidden form fields and
   `nr_rooms_<matchingBlockId>=rooms`.

This is not yet a production stability claim. The remaining decision is whether
the maintenance cost and policy risk of the WAF-token layer are acceptable for
the product.

## Research directions

1. WAF-token hardening

   Add token expiry detection, retry-on-challenge, challenge script drift
   detection, and a small fixture corpus for the VM stubs.

2. Search result parsing

   Prefer structured embedded data if available, then fall back to anchors.
   Add tests around saved HTML for hotel names, URLs, and dedupe behavior.

3. Destination ranking

   The first autocomplete result is good for Paris, London, and Madrid. Add
   disambiguation for cities with multiple likely matches and expose destination
   candidates when needed.

4. Official/commercial path

   Booking.com Demand API remains the clean go path if partner credentials
   become available.

## Current go/no-go

- Go for local CLI UX and URL-building prototype.
- Go for the current no-browser research backend.
- Go for more hardening and drift testing.
- Go/no-go for production should be decided after WAF-token drift, parsing
  quality, and operational risk are measured over repeated runs.
