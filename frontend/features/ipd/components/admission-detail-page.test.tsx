import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { bedsApi } from "@/features/beds";
import { renderWithApp } from "@/shared/test/render";
import { ipdApi } from "../api/ipd-api";
import { admission } from "../test-fixtures";
import type { IpdMedicationOrderDetail, IpdNoteDetail } from "../types";
import { AdmissionDetailPage, stayTabFrom } from "./admission-detail-page";

vi.mock("@/features/patients", () => ({ PatientHeader: () => null }));
vi.mock("@/features/billing", async (orig) => ({
  ...(await orig<typeof import("@/features/billing")>()),
  ServicePicker: ({ onPick }: { onPick: (l: { serviceId: string; name: string }) => void }) => (
    <button type="button" onClick={() => onPick({ serviceId: "svc-1", name: "Doctor visit" })}>
      Pick Doctor visit
    </button>
  ),
}));

const note: IpdNoteDetail = {
  id: "note-1",
  admissionId: "adm-1",
  kind: "ROUND",
  note: "Fever settling",
  authorId: "doc-1",
  authorName: "Dr. Rao",
  isEnteredInError: false,
  errorReason: null,
  createdAt: "2026-11-02T05:00:00.000Z",
};

const order = {
  id: "ord-1",
  admissionId: "adm-1",
  medicine: "Amoxicillin",
  dose: "500 mg",
  route: "Oral",
  frequency: "TDS",
  instructions: null,
  startDate: "2026-11-01",
  stopDate: null,
  isStopped: false,
  stopReason: null,
  doses: [],
} as unknown as IpdMedicationOrderDetail;

function setup(permissions: string[], over: Parameters<typeof admission>[0] = {}) {
  vi.spyOn(ipdApi, "getAdmission").mockResolvedValue({ data: admission(over) });
  vi.spyOn(ipdApi, "listNotes").mockResolvedValue({ data: [note] });
  vi.spyOn(ipdApi, "listMedications").mockResolvedValue({ data: [order] });
  renderWithApp(<AdmissionDetailPage id="adm-1" />, { permissions: ["ipd.read", "ipd.clinical.read", ...permissions] });
  return userEvent.setup();
}

describe("AdmissionDetailPage", () => {
  it("asks why a note is wrong before marking it entered in error", async () => {
    const user = setup(["ipd.notes.write"]);
    const mark = vi.spyOn(ipdApi, "markNoteError").mockResolvedValue({ data: { ...note, isEnteredInError: true, errorReason: "Wrong patient" } });

    await user.click(await screen.findByRole("tab", { name: "Notes" }));
    await user.click(await screen.findByRole("button", { name: "Mark entered in error" }));
    const dialog = await screen.findByRole("dialog", { name: "Mark this note entered in error?" });
    await user.click(screen.getAllByRole("button", { name: "Mark entered in error" }).at(-1)!);
    expect(await screen.findByText("Give the reason")).toBeInTheDocument();
    expect(mark).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/Why is the note wrong/), "Wrong patient");
    await user.click(screen.getAllByRole("button", { name: "Mark entered in error" }).at(-1)!);

    expect(mark).toHaveBeenCalledWith("adm-1", "note-1", { reason: "Wrong patient" }, expect.any(String));
    expect(dialog).not.toBeInTheDocument();
  });

  it("sends the chosen service and quantity with a round note", async () => {
    const user = setup(["ipd.notes.write", "billing.bills.create"]);
    const add = vi.spyOn(ipdApi, "addNote").mockResolvedValue({ data: note });

    await user.click(await screen.findByRole("tab", { name: "Notes" }));
    await user.click(await screen.findByRole("button", { name: "Add note" }));
    await user.click(screen.getByRole("button", { name: "Pick Doctor visit" }));
    await user.clear(screen.getByLabelText("Quantity"));
    await user.type(screen.getByLabelText("Quantity"), "2");
    await user.type(screen.getByRole("textbox", { name: /^Note/ }), "Seen today");
    await user.click(screen.getByRole("button", { name: "Save note" }));

    expect(add).toHaveBeenCalledWith("adm-1", { kind: "ROUND", note: "Seen today", chargeServiceId: "svc-1", chargeQuantity: 2 }, expect.any(String));
  });

  it("offers no service picker for a progress note or without the billing permission", async () => {
    const user = setup(["ipd.notes.write", "billing.bills.create"]);
    await user.click(await screen.findByRole("tab", { name: "Notes" }));
    await user.click(await screen.findByRole("button", { name: "Add note" }));
    expect(screen.getByRole("button", { name: "Pick Doctor visit" })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Kind of note"), "PROGRESS");
    expect(screen.queryByRole("button", { name: "Pick Doctor visit" })).not.toBeInTheDocument();
  });

  it("asks why a medicine is stopped before stopping it", async () => {
    const user = setup(["ipd.medications.order"]);
    const stop = vi.spyOn(ipdApi, "stopMedicationOrder").mockResolvedValue({ data: { ...order, isStopped: true, stopReason: "Rash" } });

    await user.click(await screen.findByRole("tab", { name: "Medicines" }));
    await user.click(await screen.findByRole("button", { name: "Stop medicine" }));
    expect(await screen.findByRole("dialog", { name: "Stop Amoxicillin?" })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Why is it stopped/), "Rash");
    await user.click(screen.getAllByRole("button", { name: "Stop medicine" }).at(-1)!);

    expect(stop).toHaveBeenCalledWith("adm-1", "ord-1", { reason: "Rash" }, expect.any(String));
  });

  it("makes the desk choose the new bed instead of moving to the first free one", async () => {
    const bed = { bedType: "GENERAL", status: "FREE", wardId: "w-1", wardName: "General", wardGender: null, wardFloor: null, roomId: "r-1", roomName: "Room 1", isActive: true } as const;
    vi.spyOn(bedsApi, "listBeds").mockResolvedValue({ data: [{ ...bed, id: "bed-7", code: "G-07" }, { ...bed, id: "bed-9", code: "G-09" }] });
    const user = setup(["ipd.transfer"]);
    const transfer = vi.spyOn(ipdApi, "transferBed").mockResolvedValue({ data: admission() });

    await user.click(await screen.findByRole("button", { name: "Move to another bed" }));
    expect(screen.queryByText(/Chosen bed/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Move patient" }));
    expect(transfer).not.toHaveBeenCalled();

    await user.click(await screen.findByRole("button", { name: /Room 1/ }));
    await user.click(screen.getByRole("radio", { name: /G-09/ }));
    await user.type(screen.getByLabelText(/Reason for the move/), " Needs isolation ");
    await user.click(screen.getByRole("button", { name: "Move patient" }));
    expect(transfer).toHaveBeenCalledWith("adm-1", { toBedId: "bed-9", notes: "Needs isolation" }, expect.any(String));
  });

  it("links to a ward indent for this admission only with the indent permission", async () => {
    const user = setup(["pharmacy.indents.create"]);
    await user.click(await screen.findByRole("tab", { name: "Orders" }));
    const link = await screen.findByRole("link", { name: "Order medicines" });
    expect(link).toHaveAttribute("href", "/pharmacy/indents/new?admissionId=adm-1");
  });

  it("hides the indent link without the permission", async () => {
    const user = setup([]);
    await user.click(await screen.findByRole("tab", { name: "Orders" }));
    expect(screen.queryByRole("link", { name: "Order medicines" })).not.toBeInTheDocument();
  });
});

describe("stay header and links", () => {
  it("shows a title, breadcrumb and a Back button that returns to the previous page", async () => {
    setup([]);
    expect(await screen.findByRole("heading", { name: "Asha Patel" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Admitted patients" })).toHaveAttribute("href", "/ipd");
  });

  it("links the ICU chart when the bed is an ICU bed", async () => {
    setup(["icu.read"], { bedType: "ICU" });
    expect(await screen.findByRole("link", { name: "Open ICU chart" })).toHaveAttribute("href", "/icu/adm-1");
  });

  it("shows the Order medicine button and order slot only while admitted", async () => {
    const user = setup(["ipd.medications.order"], { status: "DISCHARGED" });
    await user.click(await screen.findByRole("tab", { name: "Orders" }));
    expect(screen.queryByRole("group", { name: "Orders" })).not.toBeInTheDocument();
  });
});

describe("dose chart corrections", () => {
  it("marks a charted dose entered in error with a reason", async () => {
    const dose = { id: "dose-1", orderId: "ord-1", dueTime: "2026-11-02T05:00:00.000Z", status: "GIVEN", givenAt: null, givenBy: "n-1", givenByName: "Nurse Joy", notes: null, isEnteredInError: false, errorReason: null };
    vi.spyOn(ipdApi, "getAdmission").mockResolvedValue({ data: admission() });
    vi.spyOn(ipdApi, "listNotes").mockResolvedValue({ data: [] });
    vi.spyOn(ipdApi, "listMedications").mockResolvedValue({ data: [{ ...order, doses: [dose] } as IpdMedicationOrderDetail] });
    const mark = vi.spyOn(ipdApi, "markDoseError").mockResolvedValue({ data: { ...dose, isEnteredInError: true, errorReason: "Wrong patient" } as never });
    renderWithApp(<AdmissionDetailPage id="adm-1" />, { permissions: ["ipd.read", "ipd.clinical.read", "ipd.medications.give"] });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("tab", { name: "Medicines" }));
    await user.click(await screen.findByRole("button", { name: "Mark entered in error" }));
    await user.type(await screen.findByLabelText(/Why is the dose record wrong/), "Wrong patient");
    await user.click(screen.getAllByRole("button", { name: "Mark entered in error" }).at(-1)!);

    expect(mark).toHaveBeenCalledWith("adm-1", "ord-1", "dose-1", { reason: "Wrong patient" }, expect.any(String));
  });
});

describe("AdmissionDetailPage investigations tab", () => {
  it("shows a Results tab with the slot the page passes in", async () => {
    vi.spyOn(ipdApi, "getAdmission").mockResolvedValue({ data: admission() });
    renderWithApp(<AdmissionDetailPage id="adm-1" investigations={() => <p>Lab and imaging here</p>} />, { permissions: ["ipd.read", "ipd.clinical.read"] });
    await userEvent.setup().click(await screen.findByRole("tab", { name: "Results" }));
    expect(await screen.findByText("Lab and imaging here")).toBeInTheDocument();
  });
});

describe("AdmissionDetailPage vitals tab", () => {
  it("shows a Vitals tab with the slot the page passes in", async () => {
    vi.spyOn(ipdApi, "getAdmission").mockResolvedValue({ data: admission() });
    renderWithApp(<AdmissionDetailPage id="adm-1" vitals={() => <p>Ward vitals here</p>} />, { permissions: ["ipd.read", "ipd.clinical.read"] });
    await userEvent.setup().click(await screen.findByRole("tab", { name: "Vitals" }));
    expect(await screen.findByText("Ward vitals here")).toBeInTheDocument();
  });
});

describe("one tab row", () => {
  it("lists the tabs in ward-round order, Summary first", async () => {
    vi.spyOn(ipdApi, "getAdmission").mockResolvedValue({ data: admission() });
    renderWithApp(<AdmissionDetailPage id="adm-1" vitals={() => null} investigations={() => null} />, { permissions: ["ipd.read", "ipd.clinical.read"] });
    await screen.findByRole("heading", { name: "Asha Patel" });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Summary", "Notes", "Vitals", "Orders", "Results", "Medicines", "Bill", "Discharge"]);
    expect(screen.getByRole("tab", { name: "Summary" })).toHaveAttribute("aria-selected", "true");
  });

  it("opens on the tab it is told to", async () => {
    vi.spyOn(ipdApi, "getAdmission").mockResolvedValue({ data: admission() });
    renderWithApp(<AdmissionDetailPage id="adm-1" initialTab="results" investigations={() => <p>Lab and imaging here</p>} />, { permissions: ["ipd.read", "ipd.clinical.read"] });
    expect(await screen.findByText("Lab and imaging here")).toBeInTheDocument();
  });

  it("reads a tab from the address and ignores unknown ones", () => {
    expect(stayTabFrom("results")).toBe("results");
    expect(stayTabFrom("medicines")).toBe("medications");
    expect(stayTabFrom("handover")).toBe("handover");
    expect(stayTabFrom("intake")).toBe("intake");
    expect(stayTabFrom("diet")).toBe("diet");
    expect(stayTabFrom("nope")).toBe("summary");
    expect(stayTabFrom(undefined)).toBe("summary");
  });

  it("shows Handover, Intake/output and Diet tabs before Bill only when a slot is given", async () => {
    vi.spyOn(ipdApi, "getAdmission").mockResolvedValue({ data: admission() });
    renderWithApp(
      <AdmissionDetailPage id="adm-1" initialTab="handover" handover={() => <p>Handover here</p>} intake={() => <p>Chart here</p>} diet={() => <p>Diet here</p>} />,
      { permissions: ["ipd.read", "ipd.clinical.read"] },
    );
    expect(await screen.findByText("Handover here")).toBeInTheDocument();
    const names = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(names.slice(names.indexOf("Medicines") + 1)).toEqual(["Handover", "Intake/output", "Diet", "Bill", "Discharge"]);
    expect(screen.queryByRole("link", { name: /Open shift handover|Open intake and output|Open diet orders/ })).toBeNull();
  });

  it("hides the tabs when no slot is given", async () => {
    setup([]);
    await screen.findByRole("heading", { name: "Asha Patel" });
    expect(screen.queryByRole("tab", { name: "Handover" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Diet" })).toBeNull();
  });
});
