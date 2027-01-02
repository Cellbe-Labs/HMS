import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { patientsApi } from "../api/patients-api";
import { consentSchema } from "../schemas/consent-schemas";
import type { Consent } from "../types";
import { ConsentsTab } from "./consents-tab";

const given: Consent = {
  id: "consent-1",
  type: "PROCEDURE",
  details: "Appendectomy",
  nature: null,
  risks: "Bleeding, infection",
  alternatives: null,
  benefits: null,
  givenBy: "GUARDIAN",
  signerName: "Ravi Rao",
  signerRelation: "SPOUSE",
  guardianIdProof: null,
  signedWith: "SIGNATURE",
  witnessName: "Nurse Joy",
  witnessRelation: null,
  doctorName: "Dr Mehta",
  doctorRegistrationNumber: null,
  language: "Hindi",
  interpreterName: null,
  place: null,
  hasSignature: true,
  document: null,
  status: "GIVEN",
  givenAt: "2026-10-30T04:11:00Z",
  recordedBy: { id: "user-1", name: "Nurse Joy" },
  withdrawnAt: null,
  withdrawnReason: null,
  withdrawnBy: null,
  version: 1,
};

const form = {
  type: "PROCEDURE",
  details: "",
  nature: "",
  risks: "",
  alternatives: "",
  benefits: "",
  givenBy: "GUARDIAN",
  signerName: "Ravi Rao",
  signerRelation: "",
  guardianIdType: "",
  guardianIdNumber: "",
  signedWith: "SIGNATURE",
  witnessName: "",
  witnessRelation: "",
  doctorName: "",
  doctorRegistrationNumber: "",
  language: "",
  byInterpreter: false,
  interpreterName: "",
  place: "",
  declarationAccepted: false,
  signaturePng: null,
  documentId: "",
} as const;

describe("consentSchema", () => {
  it("needs details for a procedure, a relation for a guardian, and a signature or form", () => {
    const issues = Object.fromEntries((consentSchema.safeParse(form).error?.issues ?? []).map((i) => [i.path.join("."), i.message]));
    expect(issues).toEqual({
      details: "Say what the consent is for",
      risks: "Write down the risks explained",
      doctorName: "Name the doctor who explained it",
      signerRelation: "Say how the guardian is related",
      declarationAccepted: "The signer must confirm this",
      signaturePng: "Have them sign, or choose the scanned form",
    });
    const ok = { ...form, details: "Appendectomy", risks: "Bleeding", doctorName: "Dr Mehta", signerRelation: "SPOUSE", declarationAccepted: true, documentId: "doc-1" } as const;
    expect(consentSchema.parse({ ...ok, guardianIdType: "PAN", guardianIdNumber: "ABCDE1234F" })).toMatchObject({
      documentId: "doc-1",
      signaturePng: null,
      witnessName: null,
      declarationAccepted: true,
      guardianIdProof: { type: "PAN", number: "ABCDE1234F" },
    });
  });

  it("needs a witness for a thumb impression and a name for an interpreter", () => {
    const ok = { ...form, type: "GENERAL_TREATMENT", signerRelation: "FATHER", declarationAccepted: true, documentId: "doc-1" } as const;
    const issues = (consentSchema.safeParse({ ...ok, signedWith: "THUMB_IMPRESSION", byInterpreter: true }).error?.issues ?? []).map((i) => i.path.join("."));
    expect(issues).toEqual(["witnessName", "interpreterName"]);
    expect(consentSchema.parse({ ...ok, interpreterName: "Left over" })).toMatchObject({ interpreterName: null, guardianIdProof: null });
  });
});

describe("ConsentsTab", () => {
  it("lists consents with who signed and how, and records a withdrawal with a reason", async () => {
    vi.spyOn(patientsApi, "listConsents").mockResolvedValue([given]);
    const withdraw = vi.spyOn(patientsApi, "withdrawConsent").mockResolvedValue({ ...given, status: "WITHDRAWN" });
    renderWithApp(<ConsentsTab patientId="patient-1" patientName="Asha Rao" />, { permissions: ["patients.read", "patients.consents.record"] });
    const row = await screen.findByRole("row", { name: /Appendectomy/ });
    expect(within(row).getByText(/Ravi Rao \(Spouse\)/)).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "View signature" })).toHaveAttribute("href", "/api/v1/patients/patient-1/consents/consent-1/signature");

    const user = userEvent.setup();
    await user.click(within(row).getByRole("button", { name: "Withdraw" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Reason/), "Wants a second opinion");
    await user.click(within(dialog).getByRole("button", { name: "Record withdrawal" }));
    await vi.waitFor(() => expect(withdraw).toHaveBeenCalledWith("patient-1", "consent-1", { reason: "Wants a second opinion", version: 1 }, expect.any(String)));
  });

  it("records a thumb-impression consent explained through an interpreter", async () => {
    vi.spyOn(patientsApi, "listConsents").mockResolvedValue([]);
    vi.spyOn(patientsApi, "listDocuments").mockResolvedValue([{ id: "doc-1", kind: "CONSENT_FORM", title: "Signed form" } as never]);
    const record = vi.spyOn(patientsApi, "recordConsent").mockResolvedValue(given);
    renderWithApp(<ConsentsTab patientId="patient-1" patientName="Asha Rao" />, { permissions: ["patients.read", "patients.consents.record"] });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Record consent/ }));
    const dialog = screen.getByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText(/Consent for/), "GENERAL_TREATMENT");
    await user.selectOptions(within(dialog).getByLabelText(/Explained in/), "Marathi");
    await user.click(within(dialog).getByLabelText("Explained by an interpreter"));
    await user.type(within(dialog).getByLabelText(/Interpreter.s name/), "Sunita Patil");
    await user.selectOptions(within(dialog).getByLabelText(/Signed with/), "THUMB_IMPRESSION");
    await vi.waitFor(() => expect(within(dialog).getByRole("option", { name: "Signed form" })).toBeInTheDocument());
    await user.selectOptions(within(dialog).getByLabelText(/signed paper form/), "doc-1");
    await user.click(within(dialog).getByRole("button", { name: "Record consent" }));
    expect(await within(dialog).findByText("A thumb impression needs a witness")).toBeInTheDocument();
    expect(within(dialog).getByText("The signer must confirm this")).toBeInTheDocument();
    expect(record).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText(/^Witness \*?$/), "Nurse Joy");
    await user.click(within(dialog).getByLabelText(/in a language I understand/));
    await user.click(within(dialog).getByRole("button", { name: "Record consent" }));
    await vi.waitFor(() =>
      expect(record).toHaveBeenCalledWith(
        "patient-1",
        expect.objectContaining({ type: "GENERAL_TREATMENT", signedWith: "THUMB_IMPRESSION", witnessName: "Nurse Joy", language: "Marathi", byInterpreter: true, interpreterName: "Sunita Patil", declarationAccepted: true }),
        expect.any(String),
      ),
    );
  });

  it("does not say no forms were uploaded while the documents are still loading", async () => {
    vi.spyOn(patientsApi, "listConsents").mockResolvedValue([]);
    vi.spyOn(patientsApi, "listDocuments").mockReturnValue(new Promise(() => {}));
    renderWithApp(<ConsentsTab patientId="patient-1" patientName="Asha Rao" />, { permissions: ["patients.read", "patients.consents.record"] });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Record consent/ }));
    const select = within(screen.getByRole("dialog")).getByLabelText(/signed paper form/);
    expect(select).toBeDisabled();
    expect(within(select).getByRole("option", { name: "Checking uploaded forms…" })).toBeInTheDocument();
  });

  it("uploads the scanned form from the consent window and uses it", async () => {
    vi.spyOn(patientsApi, "listConsents").mockResolvedValue([]);
    vi.spyOn(patientsApi, "listDocuments").mockResolvedValue([]);
    const upload = vi.spyOn(patientsApi, "uploadDocument").mockResolvedValue({ id: "doc-9", kind: "CONSENT_FORM", title: "signed" } as never);
    renderWithApp(<ConsentsTab patientId="patient-1" patientName="Asha Rao" />, { permissions: ["patients.read", "patients.consents.record", "patients.documents.upload"] });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Record consent/ }));
    const dialog = screen.getByRole("dialog");
    await user.upload(dialog.querySelector<HTMLInputElement>("input[type=file]")!, new File(["x"], "signed.pdf", { type: "application/pdf" }));
    expect(upload).toHaveBeenCalledWith("patient-1", expect.objectContaining({ kind: "CONSENT_FORM", title: "signed" }), expect.any(String));
    expect(await within(dialog).findByText("Uploaded and chosen for this consent.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/signed paper form$/)).toHaveValue("doc-9");
  });

  it("shows no actions without the permission", async () => {
    vi.spyOn(patientsApi, "listConsents").mockResolvedValue([given]);
    renderWithApp(<ConsentsTab patientId="patient-1" patientName="Asha Rao" />, { permissions: ["patients.read"] });
    await screen.findByRole("row", { name: /Appendectomy/ });
    expect(screen.queryByRole("button", { name: /Record consent|Withdraw/ })).not.toBeInTheDocument();
  });
});
