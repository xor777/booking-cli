import { finalizeBookingDirectHotel, getBookingDirectRoomOptions, searchBookingDirect } from "./booking-direct.js";
import { getFixtureRoomOptions, searchFixture } from "./fixture.js";
import { searchRapidApi } from "./rapidapi.js";

const BACKENDS = {
  "booking-direct": searchBookingDirect,
  "rapidapi": searchRapidApi,
  "fixture": searchFixture,
};

export async function searchAccommodations(options) {
  const backendOrder = [options.backend];

  const warnings = [];

  for (const backend of backendOrder) {
    try {
      const hotels = await BACKENDS[backend](options);
      if (hotels.length > 0) {
        return { source: backend, hotels, warnings };
      }
      warnings.push({ source: backend, message: "No results" });
    } catch (error) {
      warnings.push({
        source: backend,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { source: undefined, hotels: [], warnings };
}

export async function finalizeAccommodation(hotel, options) {
  if (hotel.source === "booking-direct") {
    return finalizeBookingDirectHotel(hotel, options);
  }

  return hotel;
}

export async function getAccommodationRoomOptions(hotel, options) {
  if (hotel.source === "booking-direct") {
    return getBookingDirectRoomOptions(hotel, options);
  }

  return getFixtureRoomOptions(hotel, options);
}
