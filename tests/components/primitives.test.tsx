import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { SampleBadge, SeverityBadge, StatusBadge } from "@/components/ui/primitives";

describe("Accessible status & severity badges", () => {
  it("renders status with explicit text labels (never color alone)", () => {
    render(<StatusBadge status="escalated" escalationLevel={2} />);
    expect(screen.getByText("Escalated L2")).toBeInTheDocument();
  });

  it("renders severity and sample badges clearly", () => {
    render(
      <div>
        <SeverityBadge severity="critical" />
        <SampleBadge />
      </div>
    );
    expect(screen.getByText("Critical")).toBeInTheDocument();
    expect(screen.getByText("Sample")).toBeInTheDocument();
  });
});
