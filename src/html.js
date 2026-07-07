const ENTITIES = new Map([
  ["amp", "&"],
  ["quot", "\""],
  ["apos", "'"],
  ["#x27", "'"],
  ["#39", "'"],
  ["lt", "<"],
  ["gt", ">"],
  ["nbsp", " "],
]);

export function decodeHtml(value) {
  return String(value)
    .replace(/<[^>]*>/g, "")
    .replace(/&([^;]+);/g, (match, entity) => {
      if (ENTITIES.has(entity)) {
        return ENTITIES.get(entity);
      }
      if (entity.startsWith("#x")) {
        return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
      }
      if (entity.startsWith("#")) {
        return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
      }
      return match;
    })
    .replace(/\s+/g, " ")
    .trim();
}

export function parseHotelAnchors(html, source) {
  const propertyCardHotels = parsePropertyCards(html, source);
  if (propertyCardHotels.length > 0) {
    return propertyCardHotels;
  }

  const hotels = [];
  const seen = new Set();
  const anchorPattern = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of html.matchAll(anchorPattern)) {
    const href = decodeHtml(match[1]);
    if (!href) {
      continue;
    }

    const url = toBookingHotelUrl(href);
    if (!url) {
      continue;
    }

    const key = `${url.hostname}${url.pathname.replace(/\.(en-gb|en-us|fr|de|es|it)\.html$/i, ".html")}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    const rawTitle = decodeHtml(match[2]);
    const name = cleanHotelTitle(rawTitle, url);
    hotels.push({
      name,
      source,
      propertyUrl: `${url.origin}${url.pathname}`,
      bookingUrl: `${url.origin}${url.pathname}`,
      availabilityUrl: `${url.origin}${url.pathname}`,
    });
  }

  return hotels;
}

function parsePropertyCards(html, source) {
  const hotels = [];
  const seen = new Set();

  for (const card of splitPropertyCards(html)) {
    const anchors = [...card.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)]
      .map((match) => {
        const href = extractAttribute(match[1], "href");
        const url = href ? toBookingHotelUrl(decodeHtml(href)) : undefined;
        return {
          attrs: match[1],
          html: match[2],
          text: decodeHtml(match[2]),
          url,
        };
      })
      .filter((anchor) => anchor.url);

    if (anchors.length === 0) {
      continue;
    }

    const ctaAnchor = anchors.find((anchor) => hasAttributeValue(anchor.attrs, "data-testid", "availability-cta-btn"));
    const titleAnchor = anchors.find((anchor) => {
      if (hasAttributeValue(anchor.attrs, "data-testid", "availability-cta-btn")) return false;
      if (hasAttributeValue(anchor.attrs, "data-testid", "property-card-desktop-single-image")) return false;
      return cleanHotelTitle(anchor.text, anchor.url) !== fallbackHotelName(anchor.url);
    }) ?? anchors.find((anchor) => !hasAttributeValue(anchor.attrs, "data-testid", "availability-cta-btn")) ?? ctaAnchor;

    const propertyUrl = titleAnchor?.url ?? ctaAnchor?.url;
    if (!propertyUrl) {
      continue;
    }

    const key = canonicalHotelKey(propertyUrl);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    hotels.push({
      name: cleanHotelTitle(titleAnchor?.text ?? "", propertyUrl),
      source,
      propertyUrl: `${propertyUrl.origin}${propertyUrl.pathname}`,
      bookingUrl: ctaAnchor ? ctaAnchor.url.toString() : `${propertyUrl.origin}${propertyUrl.pathname}`,
      availabilityUrl: ctaAnchor ? ctaAnchor.url.toString() : `${propertyUrl.origin}${propertyUrl.pathname}`,
    });
  }

  return hotels;
}

export function parseBookingRoomOptions(html, { availabilityUrl, rooms = 1 } = {}) {
  const form = findFormById(html, "hprt-form");
  if (!form) {
    throw new Error("Booking property page did not include hprt-form");
  }

  const action = extractAttribute(form.attrs, "action");
  if (!action) {
    throw new Error("Booking hprt-form did not include an action URL");
  }

  const preferredBlockId = extractBookingBlockId(availabilityUrl);
  const roomOptions = parseRoomOptionRows(form.html, {
    action,
    rooms,
    preferredBlockId,
  });

  if (roomOptions.length === 0) {
    const blockId = preferredBlockId ?? findFirstRoomBlockId(form.html);
    if (!blockId) {
      throw new Error("Booking room block id was not found");
    }
    const roomSelect = findRoomSelect(form.html, blockId);
    const roomCount = String(rooms);
    if (roomSelect && !roomSelect.optionValues.has(roomCount)) {
      throw new Error(`Booking room block ${blockId} does not allow ${roomCount} room(s)`);
    }
    return [buildRoomOption({
      action,
      formHtml: form.html,
      blockId,
      selectName: roomSelect?.name ?? `nr_rooms_${blockId}`,
      roomCount,
      label: "Recommended room",
      recommended: true,
    })];
  }

  return roomOptions;
}

export function parseBookingFormUrl(html, { availabilityUrl, rooms = 1 } = {}) {
  const options = parseBookingRoomOptions(html, { availabilityUrl, rooms });
  const blockId = extractBookingBlockId(availabilityUrl);
  const selected = options.find((option) => option.roomBlockId === blockId) ?? options[0];
  if (!selected) {
    throw new Error("Booking room block id was not found");
  }

  return {
    bookingUrl: selected.bookingUrl,
    roomBlockId: selected.roomBlockId,
    hotelId: selected.hotelId,
  };
}

function parseRoomOptionRows(formHtml, { action, rooms, preferredBlockId }) {
  const roomCount = String(rooms);
  const roomTitles = collectRoomTitles(formHtml);
  const options = [];

  for (const match of formHtml.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/gi)) {
    const attrs = match[1];
    const blockId = extractAttribute(attrs, "data-block-id") ?? normalizeBlockId(extractAttribute(attrs, "name"));
    if (!blockId) {
      continue;
    }

    const rowHtml = extractRowContext(formHtml, match.index ?? 0);
    const roomSelect = parseRoomSelect(attrs, match[2], blockId);
    if (!roomSelect || !roomSelect.optionValues.has(roomCount)) {
      continue;
    }

    options.push(buildRoomOption({
      action,
      formHtml,
      blockId,
      selectName: roomSelect.name,
      roomCount,
      label: extractRoomTitle(rowHtml) ?? roomTitles.get(roomSelect.roomId) ?? `Room block ${blockId}`,
      price: extractRoomPrice(rowHtml, roomSelect, roomCount),
      policies: extractRoomPolicies(rowHtml),
      recommended: blockId === preferredBlockId,
    }));
  }

  return options;
}

function buildRoomOption({ action, formHtml, blockId, selectName, roomCount, label, price, policies = [], recommended = false }) {
  const url = new URL(decodeHtml(action));
  for (const match of formHtml.matchAll(/<input\b([^>]*)>/gi)) {
    const attrs = match[1];
    const name = extractAttribute(attrs, "name");
    if (!name) {
      continue;
    }

    const value = extractAttribute(attrs, "value") ?? "";
    url.searchParams.append(decodeHtml(name), decodeHtml(value));
  }

  url.searchParams.set("stage", "1");
  url.searchParams.set(selectName, roomCount);

  return {
    label,
    price,
    policies,
    rooms: Number.parseInt(roomCount, 10),
    bookingUrl: url.toString(),
    roomBlockId: blockId,
    hotelId: url.searchParams.get("hotel_id") ?? undefined,
    recommended,
  };
}

function splitPropertyCards(html) {
  const marker = 'data-testid="property-card"';
  const cards = [];
  let cursor = 0;

  while (true) {
    const markerIndex = html.indexOf(marker, cursor);
    if (markerIndex === -1) {
      break;
    }

    const start = Math.max(0, html.lastIndexOf("<div", markerIndex));
    const nextMarker = html.indexOf(marker, markerIndex + marker.length);
    const end = nextMarker === -1 ? html.length : Math.max(markerIndex + marker.length, html.lastIndexOf("<div", nextMarker));
    cards.push(html.slice(start, end));
    cursor = markerIndex + marker.length;
  }

  return cards;
}

function findFormById(html, id) {
  for (const match of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    if (extractAttribute(match[1], "id") === id) {
      return { attrs: match[1], html: match[2] };
    }
  }
  return undefined;
}

export function extractBookingBlockId(bookingUrl) {
  if (!bookingUrl) {
    return undefined;
  }

  try {
    const params = new URL(bookingUrl).searchParams;
    for (const name of ["matching_block_id", "highlighted_blocks", "all_sr_blocks", "sr_pri_blocks"]) {
      const blockId = normalizeBlockId(params.get(name));
      if (blockId) {
        return blockId;
      }
    }
  } catch {
    return undefined;
  }

  return undefined;
}

function normalizeBlockId(value) {
  const match = String(value ?? "").match(/\d+_\d+_\d+_\d+_\d+/);
  return match?.[0];
}

function findFirstRoomBlockId(formHtml) {
  const select = findRoomSelect(formHtml);
  return select?.blockId;
}

function findRoomSelect(formHtml, blockId) {
  for (const match of formHtml.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/gi)) {
    const attrs = match[1];
    const name = extractAttribute(attrs, "name");
    const selectBlockId = extractAttribute(attrs, "data-block-id") ?? normalizeBlockId(name);
    if (!name || !selectBlockId) {
      continue;
    }
    if (blockId && selectBlockId !== blockId) {
      continue;
    }
    return parseRoomSelect(attrs, match[2], selectBlockId);
  }
  return undefined;
}

function parseRoomSelect(attrs, optionsHtml, blockId) {
  const name = extractAttribute(attrs, "name");
  if (!name) {
    return undefined;
  }

  return {
    name: decodeHtml(name),
    blockId,
    roomId: extractAttribute(attrs, "data-room-id") ?? undefined,
    optionValues: new Set([...optionsHtml.matchAll(/<option\b([^>]*)>/gi)]
      .map((optionMatch) => extractAttribute(optionMatch[1], "value"))
      .filter((value) => value != null)
      .map((value) => decodeHtml(value))),
    optionLabels: new Map([...optionsHtml.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)]
      .map((optionMatch) => [extractAttribute(optionMatch[1], "value"), decodeHtml(optionMatch[2])])
      .filter(([value]) => value != null)
      .map(([value, label]) => [decodeHtml(value), label])),
  };
}

function extractRowContext(html, index) {
  const rowStart = html.lastIndexOf("<tr", index);
  const rowEnd = html.indexOf("</tr>", index);
  if (rowStart !== -1 && rowEnd !== -1) {
    return html.slice(rowStart, rowEnd + "</tr>".length);
  }
  return html.slice(Math.max(0, index - 3000), Math.min(html.length, index + 3000));
}

function collectRoomTitles(formHtml) {
  const titles = new Map();
  for (const match of formHtml.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attrs = match[1];
    const roomId = extractAttribute(attrs, "data-room-id");
    if (!roomId || !/\bhprt-roomtype-link\b/i.test(attrs)) {
      continue;
    }
    const title = cleanRoomText(decodeHtml(match[2]));
    if (title) {
      titles.set(roomId, title);
    }
  }
  return titles;
}

function extractRoomTitle(rowHtml) {
  const link = rowHtml.match(/<a\b([^>]*)>([\s\S]*?)<\/a>/i);
  if (link && /\bhprt-roomtype-link\b/i.test(link[1])) {
    return cleanRoomText(decodeHtml(link[2]));
  }
  return undefined;
}

function extractRoomPrice(rowHtml, roomSelect, roomCount) {
  const priceMatch = rowHtml.match(/<div\b[^>]*class=(["'])[^"']*bui-price-display__value[^"']*\1[^>]*>([\s\S]*?)<\/div>/i);
  const price = priceMatch ? cleanRoomText(decodeHtml(priceMatch[2])) : undefined;
  if (price) {
    return price;
  }

  const optionPrice = roomSelect.optionLabels.get(roomCount)?.match(/\(([^)]+)\)/)?.[1];
  return optionPrice ? cleanRoomText(optionPrice) : undefined;
}

function extractRoomPolicies(rowHtml) {
  const text = decodeHtml(rowHtml);
  const policies = [];
  if (/free cancellation/i.test(text)) {
    policies.push("free cancellation");
  } else if (/non-refundable/i.test(text)) {
    policies.push("non-refundable");
  }
  if (/breakfast[^.]*included/i.test(text)) {
    policies.push("breakfast included");
  }
  if (/no prepayment/i.test(text)) {
    policies.push("no prepayment");
  } else if (/pay online/i.test(text)) {
    policies.push("pay online");
  }
  return [...new Set(policies)];
}

function cleanRoomText(value) {
  return String(value)
    .replace(/\s+/g, " ")
    .trim();
}

function toBookingHotelUrl(rawHref) {
  try {
    const url = new URL(rawHref);
    const hostname = url.hostname.toLowerCase();
    if (!hostname.endsWith("booking.com")) {
      return undefined;
    }
    if (!url.pathname.includes("/hotel/")) {
      return undefined;
    }
    if (!url.pathname.endsWith(".html")) {
      return undefined;
    }
    return url;
  } catch {
    return undefined;
  }
}

function canonicalHotelKey(url) {
  return `${url.hostname}${url.pathname.replace(/\.(en-gb|en-us|fr|de|es|it)\.html$/i, ".html")}`;
}

function extractAttribute(attrs, name) {
  const pattern = new RegExp(`\\b${name}=(["'])(.*?)\\1`, "i");
  return attrs.match(pattern)?.[2];
}

function hasAttributeValue(attrs, name, value) {
  return extractAttribute(attrs, name) === value;
}

function cleanHotelTitle(title, url) {
  const cleaned = title
    .replace(/\s*Opens in new window\s*$/i, "")
    .replace(/^See availability$/i, "")
    .replace(/\s+-\s+Booking\.com\s*$/i, "")
    .replace(/\s+\((updated prices|tarifs actualis[ée]s|precios actualizados|aktualisierte preise).*?\)\s*$/i, "")
    .trim();

  if (cleaned) {
    return cleaned;
  }

  return fallbackHotelName(url);
}

function fallbackHotelName(url) {
  const slug = url.pathname.split("/").pop()?.replace(/\.html$/i, "") ?? "hotel";
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}
