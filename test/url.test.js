import test from "node:test";
import assert from "node:assert/strict";
import { buildBookingDestSearchUrl, buildBookingSearchUrl, buildHighlightedHotelUrl, withStayParams } from "../src/url.js";

const options = {
  destination: "Paris, France",
  checkin: "2026-08-10",
  checkout: "2026-08-12",
  adults: 2,
  rooms: 1,
  children: 2,
  childrenAges: [5, 8],
  currency: "USD",
};

test("buildBookingSearchUrl includes stay params", () => {
  const url = new URL(buildBookingSearchUrl(options));
  assert.equal(url.hostname, "www.booking.com");
  assert.equal(url.pathname, "/searchresults.html");
  assert.equal(url.searchParams.get("ss"), "Paris, France");
  assert.equal(url.searchParams.get("checkin"), "2026-08-10");
  assert.equal(url.searchParams.get("checkout"), "2026-08-12");
  assert.equal(url.searchParams.get("group_adults"), "2");
  assert.equal(url.searchParams.get("no_rooms"), "1");
  assert.deepEqual(url.searchParams.getAll("age"), ["5", "8"]);
});

test("buildBookingDestSearchUrl uses dest_id and dest_type", () => {
  const url = new URL(buildBookingDestSearchUrl({
    ...options,
    destId: "-1456928",
    destType: "city",
  }));

  assert.equal(url.hostname, "www.booking.com");
  assert.equal(url.pathname, "/searchresults.html");
  assert.equal(url.searchParams.get("dest_id"), "-1456928");
  assert.equal(url.searchParams.get("dest_type"), "city");
  assert.equal(url.searchParams.get("checkin"), "2026-08-10");
  assert.equal(url.searchParams.get("checkout"), "2026-08-12");
});

test("withStayParams builds property booking URL", () => {
  const url = new URL(withStayParams("https://www.booking.com/hotel/fr/tour-eiffel.html?utm_source=x", options));
  assert.equal(url.pathname, "/hotel/fr/tour-eiffel.html");
  assert.equal(url.searchParams.get("selected_currency"), "USD");
  assert.equal(url.searchParams.get("group_children"), "2");
  assert.equal(url.searchParams.get("utm_source"), "x");
});

test("buildHighlightedHotelUrl builds Booking.com hotel landing URL by hotel_id", () => {
  const url = new URL(buildHighlightedHotelUrl({
    hotelId: 270355,
    destId: "-1456928",
    destType: "city",
    options,
  }));

  assert.equal(url.hostname, "www.booking.com");
  assert.equal(url.pathname, "/searchresults.html");
  assert.equal(url.searchParams.get("highlighted_hotels"), "270355");
  assert.equal(url.searchParams.get("dest_id"), "-1456928");
  assert.equal(url.searchParams.get("dest_type"), "city");
  assert.equal(url.searchParams.get("source"), "hotel");
  assert.equal(url.searchParams.get("checkin"), "2026-08-10");
});
