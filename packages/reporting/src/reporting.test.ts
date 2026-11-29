// Tests for Qodex Reporting

import { describe, expect, it } from "vitest";
import {
  createFinding,
  createMetric,
  createSection,
  type ExecutionMetadata,
  type Finding,
  type Metric,
  type Report,
  type Section,
  type Status,
} from "./index.js";

describe("createMetric", () => {
  it("creates a metric with label, value, and unit", () => {
    const metric = createMetric("Test", 42, "items");
    expect(metric).toEqual({ label: "Test", value: 42, unit: "items" });
  });

  it("creates a metric without unit", () => {
    const metric = createMetric("Test", 42);
    expect(metric).toEqual({ label: "Test", value: 42 });
  });
});

describe("createFinding", () => {
  it("creates a finding with all fields", () => {
    const finding = createFinding({
      id: "test-1",
      category: "vulnerability",
      severity: "high",
      title: "Test finding",
      description: "A test finding",
      package: "test-package",
      file: "test.ts",
      line: 10,
      evidence: [],
      recommendation: "Fix it",
      references: ["https://example.com"],
    });
    expect(finding.id).toBe("test-1");
    expect(finding.severity).toBe("high");
  });

  it("creates a finding with minimal fields", () => {
    const finding = createFinding({
      id: "test-2",
      category: "configuration",
      severity: "info",
      title: "Minimal finding",
    });
    expect(finding.id).toBe("test-2");
    expect(finding.description).toBeUndefined();
  });
});

describe("createSection", () => {
  it("creates a section with heading, level, and content", () => {
    const section = createSection("Test Section", 2, "Content here");
    expect(section).toEqual({ heading: "Test Section", level: 2, content: "Content here" });
  });
});

describe("Type exports", () => {
  it("exports Metric type", () => {
    const metric: Metric = { label: "Test", value: 1, unit: "count" };
    expect(metric.label).toBe("Test");
  });

  it("exports Finding type", () => {
    const finding: Finding = {
      id: "test",
      category: "vulnerability",
      severity: "moderate",
      title: "Test",
    };
    expect(finding.severity).toBe("moderate");
  });

  it("exports Section type", () => {
    const section: Section = { heading: "Test", level: 3, content: "Content" };
    expect(section.level).toBe(3);
  });

  it("exports Report type", () => {
    const execution: ExecutionMetadata = {
      version: "1.0.0",
      startTime: new Date().toISOString(),
      durationMs: 1000,
      mode: "test",
    };
    const report: Report = {
      title: "Test Report",
      status: "passed",
      summary: [],
      sections: [],
      findings: [],
      execution,
    };
    expect(report.status).toBe("passed");
  });

  it("exports Status type", () => {
    const status: Status = "passed-with-warnings";
    expect(status).toBe("passed-with-warnings");
  });
});
