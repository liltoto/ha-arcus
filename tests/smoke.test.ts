import { expect, test } from "vitest";
import "../src/main";
import { ARCUS_VERSION } from "../src/version";

test("version is the Marketplace version", () => {
  expect(ARCUS_VERSION).toBe("0.7.3");
});

test("custom elements can be created the way Home Assistant creates them", () => {
  for (const tag of [
    "arcus-card",
    "arcus-config-editor",
    "arcus-strategy-editor",
  ]) {
    // A constructor that sets attributes makes document.createElement throw in
    // real browsers; happy-dom tolerates it, so assert the contract directly.
    const element = document.createElement(tag);
    expect(element.attributes, tag).toHaveLength(0);
  }
});

test("the bundle registers every Arcus custom element", () => {
  for (const tag of [
    "arcus-card",
    "arcus-config-editor",
    "arcus-strategy-editor",
    "ll-strategy-dashboard-arcus",
  ]) {
    expect(customElements.get(tag), tag).toBeDefined();
  }

  expect(window.customCards?.some((card) => card.type === "arcus-card")).toBe(
    true,
  );
  expect(
    window.customStrategies?.some((strategy) => strategy.type === "arcus"),
  ).toBe(true);
});
