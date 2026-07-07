import { discoverBookingDestination } from "./booking-destination.js";
import { parseBookingRoomOptions, parseHotelAnchors } from "../html.js";
import { DEFAULT_HEADERS, fetchText, isBookingChallenge } from "../http.js";
import { buildBookingDestSearchUrl, withStayParams } from "../url.js";
import { getAwsWafTokenForUrl } from "../waf-token.js";

export async function searchBookingDirect(options) {
  const destination = options.destId && options.destType
    ? { destId: options.destId, destType: options.destType }
    : await discoverBookingDestination(options.destination);
  const searchOptions = {
    ...options,
    destId: destination.destId,
    destType: destination.destType,
  };

  const searchUrl = buildBookingDestSearchUrl(searchOptions);
  const token = options.wafToken || process.env.BOOKING_WAF_TOKEN || (await getAwsWafTokenForUrl(searchUrl)).token;
  const { response, body } = await fetchText(searchUrl, {
    timeoutMs: 30000,
    headers: {
      ...DEFAULT_HEADERS,
      ...bookingCookieHeader(token),
      referer: "https://www.booking.com/",
    },
  });

  if (isBookingChallenge(response, body)) {
    throw new Error(`Booking.com returned challenge after token; HTTP ${response.status}`);
  }

  if (!response.ok) {
    throw new Error(`Booking.com search returned HTTP ${response.status}`);
  }

  return parseHotelAnchors(body, "booking-direct")
    .slice(0, options.limit)
    .map((hotel) => ({
      ...hotel,
      source: "booking-direct",
      bookingUrl: withStayParams(hotel.bookingUrl, searchOptions),
      availabilityUrl: withStayParams(hotel.availabilityUrl ?? hotel.bookingUrl, searchOptions),
      destination,
    }));
}

export async function finalizeBookingDirectHotel(hotel, options) {
  const [roomOption] = await getBookingDirectRoomOptions(hotel, options);
  if (!roomOption) {
    throw new Error("Booking property page did not include selectable room options");
  }

  return {
    ...hotel,
    availabilityUrl: hotel.availabilityUrl ?? hotel.bookingUrl,
    bookingUrl: roomOption.bookingUrl,
    bookingForm: {
      hotelId: roomOption.hotelId,
      roomBlockId: roomOption.roomBlockId,
    },
  };
}

export async function getBookingDirectRoomOptions(hotel, options) {
  const availabilityUrl = hotel.availabilityUrl ?? hotel.bookingUrl;
  const token = options.wafToken || process.env.BOOKING_WAF_TOKEN || (await getAwsWafTokenForUrl(availabilityUrl)).token;
  const { response, body } = await fetchText(availabilityUrl, {
    timeoutMs: 30000,
    headers: {
      ...DEFAULT_HEADERS,
      ...bookingCookieHeader(token),
      referer: "https://www.booking.com/searchresults.html",
    },
  });

  if (isBookingChallenge(response, body)) {
    throw new Error(`Booking.com property page returned challenge after token; HTTP ${response.status}`);
  }

  if (!response.ok) {
    throw new Error(`Booking.com property page returned HTTP ${response.status}`);
  }

  return parseBookingRoomOptions(body, {
    availabilityUrl,
    rooms: options.rooms,
  }).map((option) => ({
    ...option,
    source: "booking-direct",
    hotelName: hotel.name,
    availabilityUrl,
  }));
}

function bookingCookieHeader(token) {
  return token ? { cookie: `aws-waf-token=${token}` } : {};
}
