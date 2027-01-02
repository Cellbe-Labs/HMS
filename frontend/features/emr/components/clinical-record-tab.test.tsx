import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { describe, expect, it } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { ClinicalRecordTab, type ClinicalEpisode, type ClinicalEpisodeSourceProps } from "./clinical-record-tab";

const visit: ClinicalEpisode = {
  kind: "OPD",
  id: "v1",
  at: "2027-01-02T04:00:00Z",
  title: "OPD-2027-000001",
  summary: "Dr. Sharma · New visit",
  status: { label: "Completed", tone: "success" },
  href: "/opd/visits/v1",
  detail: <p>Fever and cough</p>,
};
const stay: ClinicalEpisode = {
  kind: "ADMISSION",
  id: "a1",
  at: "2027-01-03T04:00:00Z",
  title: "IPD-2027-000003",
  summary: "Dr. Sharma · Ward 2, bed 4 · Pneumonia",
  status: { label: "Admitted now", tone: "info" },
  href: "/ipd/a1",
  detail: <p>Rounds and medicines</p>,
};

const Source = (episodes: ClinicalEpisode[] | null) =>
  function Fake({ onEpisodes }: ClinicalEpisodeSourceProps) {
    useEffect(() => onEpisodes(episodes), [onEpisodes]);
    return null;
  };

describe("ClinicalRecordTab", () => {
  it("lists visits and stays newest first and opens the newest", async () => {
    renderWithApp(<ClinicalRecordTab patientId="p1" sources={[Source([visit]), Source([stay])]} />);
    const items = await screen.findAllByRole("listitem");
    expect(within(items[0]!).getByText("IPD-2027-000003")).toBeInTheDocument();
    expect(within(items[1]!).getByText("OPD-2027-000001")).toBeInTheDocument();
    expect(screen.getByText("Rounds and medicines")).toBeInTheDocument();
    expect(screen.queryByText("Fever and cough")).not.toBeInTheDocument();
  });

  it("opens another card when it is clicked", async () => {
    const user = userEvent.setup();
    renderWithApp(<ClinicalRecordTab patientId="p1" sources={[Source([visit]), Source([stay])]} />);
    const card = (await screen.findByRole("link", { name: /OPD-2027-000001/ })).closest("li")!;
    await user.click(within(card).getByRole("button", { name: "Show the details" }));
    expect(screen.getByText("Fever and cough")).toBeInTheDocument();
    expect(screen.queryByText("Rounds and medicines")).not.toBeInTheDocument();
  });

  it("opens the visit or the stay page when the card is clicked", async () => {
    renderWithApp(<ClinicalRecordTab patientId="p1" sources={[Source([visit]), Source([stay])]} />);
    expect(await screen.findByRole("link", { name: /OPD-2027-000001/ })).toHaveAttribute("href", "/opd/visits/v1");
    expect(screen.getByRole("link", { name: /IPD-2027-000003/ })).toHaveAttribute("href", "/ipd/a1");
  });

  it("says so when there is nothing yet", async () => {
    renderWithApp(<ClinicalRecordTab patientId="p1" sources={[Source([]), Source([])]} />);
    expect(await screen.findByText("No visits or stays yet")).toBeInTheDocument();
  });
});
