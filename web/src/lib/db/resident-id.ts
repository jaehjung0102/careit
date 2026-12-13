// Team resident IDs are text (1–100 characters), not necessarily UUIDs.
export const isStoredResidentId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 100 && value.trim().length > 0;
