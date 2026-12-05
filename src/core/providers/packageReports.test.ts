import { describe, expect, it } from "vitest";
import { isMajorUpdate, majorOf, parseJson, severityOf, toolFailed } from "./packageReports";

describe("versions", () => {
  it("reads the major version", () => {
    expect(majorOf("1.2.3")).toBe(1);
    expect(majorOf("v18")).toBe(18);
    expect(majorOf("^20.1")).toBe(20);
    expect(majorOf("latest")).toBeNull();
    expect(majorOf(null)).toBeNull();
  });

  it("knows a new major version, and counts the minor version of 0.x", () => {
    expect(isMajorUpdate("4.9.5", "7.0.2")).toBe(true);
    expect(isMajorUpdate("4.17.20", "4.18.1")).toBe(false);
    expect(isMajorUpdate("0.3.1", "0.4.0")).toBe(true);
    expect(isMajorUpdate("0.3.1", "0.3.9")).toBe(false);
    expect(isMajorUpdate(null, "1.0.0")).toBe(false);
  });
});

describe("tool output", () => {
  it("maps severities and keeps unknown ones", () => {
    expect(
      ["info", "Low", "MODERATE", "medium", "High", "critical", "odd", 3].map(severityOf),
    ).toEqual(["low", "low", "moderate", "moderate", "high", "critical", "unknown", "unknown"]);
  });

  it("parses JSON or gives undefined", () => {
    expect(parseJson(' {"a":1}\n')).toEqual({ a: 1 });
    expect(parseJson("")).toBeUndefined();
    expect(parseJson("npm ERR!")).toBeUndefined();
  });

  it("keeps what the tool said, shortened", () => {
    const report = toolFailed("Failed.", { exitCode: null, stdout: "x".repeat(5_000), stderr: "" });
    expect(report.ok).toBe(false);
    if (!report.ok) {
      expect(report.detail).toBe(`${"x".repeat(4_000)}\nIt was stopped.`);
    }
  });
});
