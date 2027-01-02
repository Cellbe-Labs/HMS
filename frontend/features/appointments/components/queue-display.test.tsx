import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/lib/api-client";
import { renderWithApp } from "@/shared/test/render";
import { appointmentsApi } from "../api/appointments-api";
import type { QueueBoard } from "../types";
import { groupByDepartment, onlyActive, paginate, QueueDisplay } from "./queue-display";

type Column = QueueBoard["doctors"][number];

const column = (id: string, department: string | null, overrides: Partial<Column> = {}): Column => ({
  doctor: { id, name: `Dr ${id}`, specialty: null, department },
  room: "4",
  now: null,
  next: [],
  waiting: 0,
  sessionStatus: "IN_PROGRESS",
  delayMinutes: null,
  delayReason: null,
  ...overrides,
});

const board = (doctors: Column[]): QueueBoard => ({ hospitalName: "City Hospital", date: "2026-12-20", updatedAt: "2026-12-20T04:11:00Z", doctors });

describe("QueueDisplay", () => {
  it("groups doctors under their department and shows tokens with first name and initial", async () => {
    vi.spyOn(appointmentsApi, "queueBoard").mockResolvedValue(
      board([
        column("Rao", "Paediatrics", { now: { tokenNumber: 12, name: "Asha R.", since: null }, next: [{ tokenNumber: 14, name: "Ravi K." }], waiting: 3 }),
        column("Mehta", "Cardiology"),
        column("Shah", null),
      ]),
    );
    renderWithApp(<QueueDisplay />);
    const headings = await screen.findAllByRole("heading", { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual(["Cardiology", "Paediatrics", "Other doctors"]);
    const paeds = screen.getByRole("region", { name: "Paediatrics" });
    const card = within(paeds).getByRole("region", { name: "Dr Rao" });
    expect(within(card).getByLabelText("Token 12")).toBeInTheDocument();
    expect(within(card).getByText("Asha R.")).toBeInTheDocument();
    expect(within(card).getByText("Ravi K.")).toBeInTheDocument();
    expect(card).toHaveTextContent("3 waiting");
    expect(within(card).getByText("Room")).toBeInTheDocument();
  });

  it("names every OPD state in words, with the delay and its reason", async () => {
    vi.spyOn(appointmentsApi, "queueBoard").mockResolvedValue(
      board([
        column("A", "OPD", { delayMinutes: 20, delayReason: "In surgery" }),
        column("B", "OPD", { sessionStatus: "PAUSED", waiting: 1 }),
        column("C", "OPD", { sessionStatus: "NOT_STARTED", waiting: 1 }),
        column("D", "OPD", { sessionStatus: "ENDED", delayMinutes: 15, waiting: 1 }),
      ]),
    );
    renderWithApp(<QueueDisplay />);
    const a = await screen.findByRole("region", { name: "Dr A" });
    expect(a).toHaveTextContent("Running");
    expect(a).toHaveTextContent("Delayed by 20 min");
    expect(a).toHaveTextContent("In surgery");
    expect(screen.getByRole("region", { name: "Dr B" })).toHaveTextContent("Paused");
    expect(screen.getByRole("region", { name: "Dr C" })).toHaveTextContent("Not started");
    const d = screen.getByRole("region", { name: "Dr D" });
    expect(d).toHaveTextContent("Ended for today");
    expect(d).not.toHaveTextContent("Delayed");
  });

  it("keeps the last board with when it was fetched when a refresh fails, and never logs out", async () => {
    const spy = vi.spyOn(appointmentsApi, "queueBoard").mockResolvedValueOnce(board([column("Rao", "Paediatrics", { now: { tokenNumber: 7, name: "Asha R.", since: null } })]));
    const { queryClient } = renderWithApp(<QueueDisplay />);
    await screen.findByLabelText("Token 7");
    expect(screen.getByRole("status")).toHaveTextContent("Last updated 09:41");
    spy.mockRejectedValue(new ApiError(401, { code: "SESSION_EXPIRED", message: "Your session has ended.", details: null }));
    await queryClient.refetchQueries();
    expect(await screen.findByText(/needs logging in again/)).toHaveTextContent("Last updated 09:41");
    expect(screen.getByLabelText("Token 7")).toBeInTheDocument();
  });

  it("shows every doctor on one page under reduced motion instead of rotating", async () => {
    // vitest.setup reports reduced motion; 30 doctors would need several pages otherwise.
    vi.spyOn(appointmentsApi, "queueBoard").mockResolvedValue(board(Array.from({ length: 30 }, (_, i) => column(`D${i}`, "General"))));
    renderWithApp(<QueueDisplay />);
    expect(await screen.findAllByRole("region", { name: /^Dr D/ })).toHaveLength(30);
    expect(screen.queryByText(/Page 1 of/)).not.toBeInTheDocument();
  });
});

describe("paginate", () => {
  it("fills screens with whole rows and marks a split department as continued", () => {
    const groups = groupByDepartment([...Array.from({ length: 7 }, (_, i) => column(`G${i}`, "General")), column("K", "Kids")]);
    // 1080p: 3 columns, room for two rows of cards.
    const pages = paginate(groups, 3, 78);
    expect(pages.map((p) => p.map((g) => `${g.department}${g.continued ? "+" : ""}:${g.doctors.length}`))).toEqual([["General:6"], ["General+:1", "Kids:1"]]);
  });

  it("puts doctors whose OPD ended after those still seeing patients", () => {
    const [group] = groupByDepartment([column("A", "X", { sessionStatus: "ENDED" }), column("B", "X")]);
    expect(group!.doctors.map((d) => d.doctor.id)).toEqual(["B", "A"]);
  });
});

describe("onlyActive", () => {
  it("keeps running clinics and doctors with patients, drops idle ones", () => {
    const list = [
      column("Idle", "X", { sessionStatus: "NOT_STARTED" }),
      column("Running", "X"),
      column("Waiting", "X", { sessionStatus: "PAUSED", waiting: 2 }),
      column("Ended", "X", { sessionStatus: "ENDED" }),
    ];
    expect(onlyActive(list).map((c) => c.doctor.id)).toEqual(["Running", "Waiting"]);
  });
});
