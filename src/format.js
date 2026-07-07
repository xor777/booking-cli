export function formatHotelLine(hotel) {
  const parts = [hotel.name];

  if (hotel.price?.amount && hotel.price?.currency) {
    parts.push(`${hotel.price.currency} ${hotel.price.amount}`);
  }

  if (hotel.rating?.score) {
    parts.push(`score ${hotel.rating.score}`);
  }

  if (hotel.rating?.stars) {
    parts.push(`${hotel.rating.stars} stars`);
  }

  if (hotel.rating?.reviews) {
    parts.push(`${hotel.rating.reviews} reviews`);
  }

  if (hotel.location) {
    parts.push(hotel.location);
  }

  return parts.join(" | ");
}

export function formatSourceWarning(warning) {
  return `[${warning.source}] ${warning.message}`;
}

export function formatRoomOptionLine(option) {
  const parts = [option.label ?? "Room option"];

  if (option.rooms) {
    parts.push(`${option.rooms} room${option.rooms === 1 ? "" : "s"}`);
  }

  if (option.price) {
    parts.push(option.price);
  }

  for (const policy of option.policies ?? []) {
    parts.push(policy);
  }

  if (option.recommended) {
    parts.push("recommended");
  }

  return parts.join(" | ");
}
