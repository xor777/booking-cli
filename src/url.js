export function buildBookingSearchUrl(options) {
  const url = new URL("https://www.booking.com/searchresults.html");
  url.searchParams.set("ss", options.destination);
  applyStayParams(url, options);
  return url.toString();
}

export function buildBookingDestSearchUrl(options) {
  const url = new URL("https://www.booking.com/searchresults.html");
  url.searchParams.set("dest_id", String(options.destId));
  url.searchParams.set("dest_type", String(options.destType));
  applyStayParams(url, options);
  return url.toString();
}

export function withStayParams(propertyUrl, options) {
  const url = new URL(propertyUrl);
  url.hash = "";
  applyStayParams(url, options);
  return url.toString();
}

export function buildHighlightedHotelUrl({ hotelId, destId, destType, options }) {
  if (hotelId == null) {
    throw new Error("hotelId is required to build a highlighted Booking.com URL");
  }

  const url = new URL("https://www.booking.com/searchresults.html");
  url.searchParams.set("dest_id", String(destId));
  url.searchParams.set("dest_type", String(destType));
  url.searchParams.set("highlighted_hotels", String(hotelId));
  url.searchParams.set("hlrd", "with_dates");
  url.searchParams.set("keep_landing", "1");
  url.searchParams.set("redirected", "1");
  url.searchParams.set("source", "hotel");
  applyStayParams(url, options);
  return url.toString();
}

function applyStayParams(url, options) {
  url.searchParams.set("checkin", options.checkin);
  url.searchParams.set("checkout", options.checkout);
  url.searchParams.set("no_rooms", String(options.rooms));
  url.searchParams.set("group_adults", String(options.adults));
  url.searchParams.set("group_children", String(options.children));

  url.searchParams.delete("age");
  for (const age of options.childrenAges) {
    url.searchParams.append("age", String(age));
  }

  if (options.currency) {
    url.searchParams.set("selected_currency", options.currency);
  }
}
