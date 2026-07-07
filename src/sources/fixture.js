import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { withStayParams } from "../url.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = join(here, "../../fixtures/paris-france.json");

export async function searchFixture(options) {
  if (!/paris/i.test(options.destination)) {
    return [];
  }

  const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
  return fixture.hotels.slice(0, options.limit).map((hotel) => ({
    ...hotel,
    source: "fixture",
    bookingUrl: withStayParams(hotel.propertyUrl, options),
  }));
}

export async function getFixtureRoomOptions(hotel, options) {
  const url = new URL(withStayParams(hotel.bookingUrl ?? hotel.propertyUrl, options));
  url.searchParams.set("stage", "1");
  url.searchParams.set("nr_rooms_fixture", String(options.rooms));

  return [{
    source: "fixture",
    hotelName: hotel.name,
    label: "Fixture room",
    price: hotel.price?.amount && hotel.price?.currency
      ? `${hotel.price.currency} ${hotel.price.amount}`
      : undefined,
    policies: ["fixture"],
    rooms: options.rooms,
    bookingUrl: url.toString(),
    roomBlockId: "fixture",
    hotelId: hotel.id,
    recommended: true,
  }];
}
