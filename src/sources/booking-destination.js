import { DEFAULT_HEADERS, fetchText } from "../http.js";

const AUTOCOMPLETE_ENDPOINT = "https://accommodations.booking.com/dml/graphql";

const AUTOCOMPLETE_QUERY = `
query AutoComplete($input: AutoCompleteRequestInput!) {
  autoCompleteSuggestions(input: $input) {
    results {
      destination {
        countryCode
        destId
        destType
        latitude
        longitude
      }
      displayInfo {
        label
        title
        subTitle
      }
      metaData {
        autocompleteResultId
        autocompleteResultSource
        resultType
      }
    }
  }
}
`;

export async function discoverBookingDestination(destination, { limit = 5 } = {}) {
  const { response, body } = await fetchText(AUTOCOMPLETE_ENDPOINT, {
    method: "POST",
    timeoutMs: 20000,
    headers: {
      ...DEFAULT_HEADERS,
      accept: "application/json,*/*",
      "content-type": "application/json",
      origin: "https://www.booking.com",
      referer: "https://www.booking.com/",
    },
    body: JSON.stringify({
      operationName: "AutoComplete",
      query: AUTOCOMPLETE_QUERY,
      variables: {
        input: {
          prefixQuery: destination,
          nbSuggestions: limit,
        },
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`Booking destination autocomplete returned HTTP ${response.status}`);
  }

  const payload = JSON.parse(body);
  if (payload.errors?.length) {
    const message = payload.errors.map((error) => error.message).join("; ");
    throw new Error(`Booking destination autocomplete failed: ${message}`);
  }

  const results = payload.data?.autoCompleteSuggestions?.results ?? [];
  const selected = selectDestinationResult(results, destination);
  if (!selected) {
    throw new Error(`Booking destination autocomplete returned no usable result for "${destination}"`);
  }

  return normalizeDestinationResult(selected);
}

function selectDestinationResult(results, destination) {
  const normalizedQuery = normalizeText(destination);
  return results.find((result) => {
    const type = result.destination?.destType;
    const title = normalizeText(result.displayInfo?.title);
    const label = normalizeText(result.displayInfo?.label);
    return type === "CITY" && (title === normalizedQuery || label.startsWith(normalizedQuery));
  }) ?? results.find((result) => result.destination?.destId && result.destination?.destType);
}

function normalizeDestinationResult(result) {
  return {
    destId: String(result.destination.destId),
    destType: String(result.destination.destType).toLowerCase(),
    countryCode: result.destination.countryCode,
    latitude: result.destination.latitude,
    longitude: result.destination.longitude,
    title: result.displayInfo?.title,
    subTitle: result.displayInfo?.subTitle,
    label: result.displayInfo?.label,
    autocompleteResultId: result.metaData?.autocompleteResultId,
    autocompleteResultSource: result.metaData?.autocompleteResultSource,
  };
}

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}
