import test from "node:test";
import assert from "node:assert/strict";
import { extractBookingBlockId, parseBookingFormUrl, parseBookingRoomOptions, parseHotelAnchors } from "../src/html.js";

test("parseHotelAnchors prefers Booking availability CTA URL inside property cards", () => {
  const html = `
    <div data-testid="property-card">
      <a data-testid="property-card-desktop-single-image" href="https://www.booking.com/hotel/fr/example.html?image=1">
        <img alt="" />
      </a>
      <a data-testid="title-link" href="https://www.booking.com/hotel/fr/example.html?aid=304142">
        Hotel Example Opens in new window
      </a>
      <div data-testid="availability-cta">
        <a data-testid="availability-cta-btn" href="https://www.booking.com/hotel/fr/example.html?checkin=2026-08-10&amp;checkout=2026-08-12&amp;dest_id=-1456928&amp;dest_type=city&amp;all_sr_blocks=1_2_3&amp;highlighted_blocks=1_2_3&amp;matching_block_id=1_2_3&amp;sr_pri_blocks=1_2_3__9999&amp;from=searchresults">
          See availability
        </a>
      </div>
    </div>
  `;

  const [hotel] = parseHotelAnchors(html, "booking-direct");

  assert.equal(hotel.name, "Hotel Example");
  assert.equal(hotel.propertyUrl, "https://www.booking.com/hotel/fr/example.html");
  assert.equal(new URL(hotel.bookingUrl).searchParams.get("all_sr_blocks"), "1_2_3");
  assert.equal(new URL(hotel.bookingUrl).searchParams.get("from"), "searchresults");
});

test("parseBookingFormUrl builds secure booking URL for selected room block", () => {
  const html = `
    <form id="hprt-form" action="https://secure.booking.com/book.html" method="get">
      <input type="hidden" name="hotel_id" value="218193">
      <input type="hidden" name="aid" value="304142" />
      <input type="hidden" name="room1" value="A,A" />
      <input type="hidden" name="stage" value="1" />
      <input type="hidden" name="checkin" value="2026-08-10" />
      <select name="nr_rooms_18464_91467188_2_0_0" data-block-id="18464_91467188_2_0_0">
        <option value="0">0</option>
        <option value="1">1</option>
      </select>
    </form>
  `;

  const form = parseBookingFormUrl(html, {
    availabilityUrl: "https://www.booking.com/hotel/fr/example.html?matching_block_id=18464_91467188_2_0_0",
    rooms: 1,
  });
  const url = new URL(form.bookingUrl);

  assert.equal(url.origin + url.pathname, "https://secure.booking.com/book.html");
  assert.equal(url.searchParams.get("hotel_id"), "218193");
  assert.equal(url.searchParams.get("room1"), "A,A");
  assert.equal(url.searchParams.get("nr_rooms_18464_91467188_2_0_0"), "1");
  assert.equal(form.hotelId, "218193");
  assert.equal(form.roomBlockId, "18464_91467188_2_0_0");
});

test("parseBookingRoomOptions builds options from room table rows", () => {
  const html = `
    <form id="hprt-form" action="https://secure.booking.com/book.html" method="get">
      <input type="hidden" name="hotel_id" value="218193">
      <input type="hidden" name="aid" value="304142" />
      <input type="hidden" name="room1" value="A,A" />
      <tr data-block-id="18464_91467188_2_0_0">
        <a class="hprt-roomtype-link" data-room-id="18464" id="room_type_id_18464">
          <span>Twin Room</span>
        </a>
        <div class="bui-price-display__value"><span>US$198</span></div>
        <li data-testid="cancellation-subtitle"><strong>Non-refundable</strong></li>
        <li data-testid="prepayment-subtitle">Pay online</li>
        <select name="nr_rooms_18464_91467188_2_0_0" data-room-id="18464" data-block-id="18464_91467188_2_0_0">
          <option value="0">0</option>
          <option value="1">1 (US$198)</option>
        </select>
      </tr>
      <tr data-block-id="18464_91467188_2_1_0">
        <div class="bui-price-display__value"><span>US$242</span></div>
        <li data-testid="rt-rate-breakfast-included">Breakfast included</li>
        <select name="nr_rooms_18464_91467188_2_1_0" data-room-id="18464" data-block-id="18464_91467188_2_1_0">
          <option value="0">0</option>
          <option value="1">1 (US$242)</option>
        </select>
      </tr>
    </form>
  `;

  const options = parseBookingRoomOptions(html, {
    availabilityUrl: "https://www.booking.com/hotel/fr/example.html?matching_block_id=18464_91467188_2_1_0",
    rooms: 1,
  });

  assert.equal(options.length, 2);
  assert.equal(options[0].label, "Twin Room");
  assert.deepEqual(options[0].policies, ["non-refundable", "pay online"]);
  assert.equal(options[1].label, "Twin Room");
  assert.equal(options[1].price, "US$242");
  assert.equal(options[1].recommended, true);
  assert.equal(new URL(options[1].bookingUrl).searchParams.get("nr_rooms_18464_91467188_2_1_0"), "1");
});

test("extractBookingBlockId accepts sr_pri_blocks values", () => {
  assert.equal(
    extractBookingBlockId("https://www.booking.com/hotel/fr/example.html?sr_pri_blocks=18464_91467188_2_0_0__17412"),
    "18464_91467188_2_0_0",
  );
});
