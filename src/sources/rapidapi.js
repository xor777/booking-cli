import { buildHighlightedHotelUrl, withStayParams } from "../url.js";

const HOST = "booking-com15.p.rapidapi.com";
const BASE_URL = `https://${HOST}/api/v1`;

export async function searchRapidApi(options) {
  const apiKey = process.env.RAPIDAPI_KEY;
  if (!apiKey) {
    throw new Error("RAPIDAPI_KEY is required for the rapidapi backend");
  }

  const destination = await searchDestination(options.destination, apiKey);
  const hotels = await searchHotels(destination, options, apiKey);

  return hotels.slice(0, options.limit).map((hotel) => normalizeHotel(hotel, destination, options));
}

async function searchDestination(query, apiKey) {
  const json = await rapidApiGet("/hotels/searchDestination", { query }, apiKey);
  const destinations = Array.isArray(json.data) ? json.data : [];
  const destination = destinations[0];

  if (!destination) {
    throw new Error(`RapidAPI returned no destination for "${query}"`);
  }

  const destId = destination.dest_id ?? destination.destId ?? destination.id;
  const searchType = destination.search_type ?? destination.dest_type ?? destination.type;

  if (destId == null || searchType == null) {
    throw new Error("RapidAPI destination response did not include dest_id/search_type");
  }

  return {
    ...destination,
    dest_id: String(destId),
    search_type: String(searchType),
  };
}

async function searchHotels(destination, options, apiKey) {
  const params = {
    dest_id: destination.dest_id,
    search_type: destination.search_type,
    arrival_date: options.checkin,
    departure_date: options.checkout,
    adults: String(options.adults),
    room_qty: String(options.rooms),
    languagecode: "en-us",
  };

  if (options.currency) {
    params.currency_code = options.currency;
  }

  if (options.childrenAges.length > 0) {
    params.children_age = options.childrenAges.join(",");
  }

  const json = await rapidApiGet("/hotels/searchHotels", params, apiKey);
  const hotels = json.data?.hotels ?? json.data?.result ?? json.hotels ?? [];

  if (!Array.isArray(hotels)) {
    throw new Error("RapidAPI searchHotels response did not include a hotels array");
  }

  return hotels;
}

async function rapidApiGet(path, params, apiKey) {
  const url = new URL(`${BASE_URL}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const response = await fetch(url, {
    headers: {
      "X-RapidAPI-Key": apiKey,
      "X-RapidAPI-Host": HOST,
      "accept": "application/json",
    },
  });

  const text = await response.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`RapidAPI returned non-JSON HTTP ${response.status}`);
  }

  if (!response.ok) {
    const message = json.message ?? json.error ?? text.slice(0, 300) ?? response.statusText;
    throw new Error(`RapidAPI HTTP ${response.status}: ${message}`);
  }

  if (json.status === false) {
    throw new Error(`RapidAPI error: ${json.message ?? "request failed"}`);
  }

  return json;
}

export function normalizeHotel(rawHotel, destination, options) {
  const property = rawHotel.property ?? rawHotel;
  const hotelId = rawHotel.hotel_id ?? rawHotel.hotelId ?? rawHotel.id ?? property.id;
  const directUrl = findBookingUrl(rawHotel);
  const propertyUrl = directUrl
    ? withStayParams(directUrl, options)
    : buildHighlightedHotelUrl({
      hotelId,
      destId: destination.dest_id,
      destType: destination.search_type,
      options,
    });

  if (hotelId == null && !directUrl) {
    throw new Error("RapidAPI hotel response did not include hotel_id or a Booking.com URL");
  }

  return {
    id: hotelId == null ? undefined : String(hotelId),
    name: property.name ?? rawHotel.name ?? `Hotel ${hotelId}`,
    source: "rapidapi",
    propertyUrl,
    bookingUrl: propertyUrl,
    price: normalizePrice(rawHotel),
    rating: normalizeRating(property, rawHotel),
    location: normalizeLocation(property, rawHotel),
  };
}

function normalizePrice(rawHotel) {
  const price = rawHotel.priceBreakdown?.grossPrice
    ?? rawHotel.priceBreakdown?.strikethroughPrice
    ?? rawHotel.compositePriceBreakdown?.gross_amount
    ?? rawHotel.price;

  const amount = price?.value ?? price?.amount ?? price?.grossPrice;
  const currency = price?.currency ?? rawHotel.currency;

  if (amount == null || currency == null) {
    return undefined;
  }

  return {
    amount: Number(amount),
    currency: String(currency).toUpperCase(),
  };
}

function normalizeRating(property, rawHotel) {
  const score = property.reviewScore ?? rawHotel.reviewScore ?? rawHotel.rating?.score;
  const stars = property.propertyClass ?? rawHotel.propertyClass ?? rawHotel.rating?.stars;
  const reviews = property.reviewCount ?? rawHotel.reviewCount ?? rawHotel.rating?.reviews;

  if (score == null && stars == null && reviews == null) {
    return undefined;
  }

  return {
    score: score == null ? undefined : Number(score),
    stars: stars == null ? undefined : Number(stars),
    reviews: reviews == null ? undefined : Number(reviews),
  };
}

function normalizeLocation(property, rawHotel) {
  return property.wishlistName
    ?? property.city
    ?? property.location
    ?? rawHotel.location
    ?? rawHotel.cityName
    ?? undefined;
}

function findBookingUrl(value, seen = new Set()) {
  if (value == null) {
    return undefined;
  }

  if (typeof value === "string") {
    return isBookingHotelUrl(value) ? value : undefined;
  }

  if (typeof value !== "object" || seen.has(value)) {
    return undefined;
  }

  seen.add(value);

  for (const key of ["url", "hotel_url", "hotelUrl", "bookingUrl", "deepLinkUrl", "deep_link_url"]) {
    const candidate = value[key];
    if (typeof candidate === "string" && isBookingHotelUrl(candidate)) {
      return candidate;
    }
  }

  for (const child of Object.values(value)) {
    const candidate = findBookingUrl(child, seen);
    if (candidate) {
      return candidate;
    }
  }

  return undefined;
}

function isBookingHotelUrl(value) {
  try {
    const url = new URL(value);
    return url.hostname.endsWith("booking.com") && url.pathname.includes("/hotel/");
  } catch {
    return false;
  }
}
