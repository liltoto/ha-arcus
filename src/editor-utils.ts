/** Shared helpers for the card and strategy configuration editors. */

export type ConfigRecord = Record<string, unknown>;

/** True for non-null objects that are not arrays. */
export const isRecord = (value: unknown): value is ConfigRecord => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

/** Deep copy through the structured clone algorithm; `undefined` is preserved as-is. */
export const clone = <T>(value: T): T => {
  if (value === undefined) return value;
  return structuredClone(value);
};
