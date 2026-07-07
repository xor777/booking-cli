import test from "node:test";
import assert from "node:assert/strict";
import { normalizeHotel } from "../src/sources/rapidapi.js";

const options = {
  checkin: "2026-08-10",
  checkout: "2026-08-12",
  adults: 2,
  rooms: 1,
  children: 0,
  childrenAges: [],
  currency: "USD",
};

const destination = {
  dest_id: "-1456928",
  search_type: "city",
};

test("normalizeHotel uses direct Booking.com hotel URL when present", () => {
  const hotel = normalizeHotel({
    hotel_id: 26730,
    property: {
      name: "Pullman Paris Tour Eiffel",
      reviewScore: 8.1,
      reviewCount: 5237,
      propertyClass: 4,
      wishlistName: "Paris",
      url: "https://www.booking.com/hotel/fr/tour-eiffel.html",
    },
    priceBreakdown: {
      grossPrice: { value: 669.4, currency: "USD" },
    },
  }, destination, options);

  assert.equal(hotel.name, "Pullman Paris Tour Eiffel");
  assert.equal(hotel.bookingUrl, "https://www.booking.com/hotel/fr/tour-eiffel.html?checkin=2026-08-10&checkout=2026-08-12&no_rooms=1&group_adults=2&group_children=0&selected_currency=USD");
  assert.deepEqual(hotel.price, { amount: 669.4, currency: "USD" });
  assert.deepEqual(hotel.rating, { score: 8.1, stars: 4, reviews: 5237 });
});

test("normalizeHotel falls back to highlighted hotel URL by hotel_id", () => {
  const hotel = normalizeHotel({
    hotel_id: 270355,
    property: { name: "Angleterre Hotel" },
  }, destination, options);

  const url = new URL(hotel.bookingUrl);
  assert.equal(url.pathname, "/searchresults.html");
  assert.equal(url.searchParams.get("highlighted_hotels"), "270355");
  assert.equal(url.searchParams.get("checkin"), "2026-08-10");
});
