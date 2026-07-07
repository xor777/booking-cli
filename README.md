# booking-cli

Research CLI for reverse engineering a Booking.com hotel search and booking-form
flow.

This is not an official Booking.com SDK and not a production integration. The
project explores whether a command-line flow can:

1. Resolve a destination.
2. Search live Booking.com hotel results.
3. Store the latest search locally.
4. Select a hotel in a follow-up command.
5. Extract room options from the property page.
6. Return the final Booking.com form URL for the selected room option.

## Flow

```bash
node ./bin/booking-cli.js search Bali \
  --checkin 2026-08-10 \
  --checkout 2026-08-12 \
  --adults 2 \
  --rooms 1 \
  --currency USD

node ./bin/booking-cli.js rooms 2
node ./bin/booking-cli.js book 1
```

`search` writes local workflow state to `.booking-cli/latest.json`. `rooms` and
`book` continue from that state, so the user does not need to pass Booking.com
internal URLs, destination ids, room block ids, or WAF/session details between
commands.

## Useful Commands

```bash
node ./bin/booking-cli.js show
node ./bin/booking-cli.js reset
node ./bin/booking-cli.js probe
npm run check
```

## Notes

- Default search backend is the live reverse-engineered Booking.com path.
- `--backend fixture` is available for deterministic offline smoke tests.
- Official Booking.com Demand API remains the cleaner production path, but it
  requires partner credentials.
- Generated state, local dependencies, and raw research captures are intentionally
  not committed.
