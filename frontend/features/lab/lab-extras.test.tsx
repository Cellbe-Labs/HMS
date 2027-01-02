import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { patientsApi } from "@/features/patients";
import { renderWithApp } from "@/shared/test/render";
import { labApi } from "./api/lab-api";
import { LabOrdersTable } from "./components/lab-orders-table";
import { OrderDetailPage } from "./components/order-detail-page";
import { WalkInOrderPage } from "./components/walk-in-order-page";
import { createWalkInOrderSchema, labPackageSchema, outsourceSchema, toOutsourceBody } from "./schemas/lab-schemas";
import { FIXTURE_LAB_ORDER_COLLECTED, FIXTURE_LAB_ORDER_SUMMARY, FIXTURE_LAB_PACKAGE, FIXTURE_LAB_TEST_SUMMARY } from "./test-fixtures";
import type { LabOrderDetail } from "./types";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/lab/orders/new" }));
vi.mock("@/features/settings", () => ({ useServices: () => ({ isPending: false, data: { data: [] } }) }));

const page = <T,>(data: T[]) => ({ data, meta: { page: 1, pageSize: 100, total: data.length, totalPages: 1 } });
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("lab extras schemas", () => {
  it("a walk-in order needs a test or a package", () => {
    expect(createWalkInOrderSchema.safeParse({ patientId: uuid(1), testIds: [], packageIds: [] }).success).toBe(false);
    expect(createWalkInOrderSchema.safeParse({ patientId: uuid(1), packageIds: [uuid(2)] }).success).toBe(true);
    // Walk-in unless the patient is admitted, when the tests go on the stay's running bill.
    expect(createWalkInOrderSchema.parse({ patientId: uuid(1), testIds: [uuid(2)] }).source).toBe("WALK_IN");
    expect(createWalkInOrderSchema.parse({ patientId: uuid(1), testIds: [uuid(2)], source: "IPD" }).source).toBe("IPD");
    expect(createWalkInOrderSchema.safeParse({ patientId: uuid(1), testIds: [uuid(2)], source: "OPD" }).success).toBe(false);
  });

  it("a package needs a service and at least two tests", () => {
    expect(labPackageSchema.safeParse({ serviceId: uuid(1), testIds: [uuid(2)] }).success).toBe(false);
    expect(labPackageSchema.safeParse({ serviceId: uuid(1), testIds: [uuid(2), uuid(3)] }).success).toBe(true);
  });

  it("outsourcing needs the lab name and an expected date after sending", () => {
    expect(outsourceSchema.safeParse({ orderItemIds: [uuid(1)], labName: " " }).success).toBe(false);
    expect(
      outsourceSchema.safeParse({ orderItemIds: [uuid(1)], labName: "City Lab", sentAt: "2026-12-02T10:00", expectedAt: "2026-12-01T10:00" }).success,
    ).toBe(false);
    const body = toOutsourceBody({ orderItemIds: [uuid(1)], labName: " City Lab ", sentAt: "", expectedAt: "", reference: "" });
    expect(body).toEqual({ orderItemIds: [uuid(1)], labName: "City Lab", expectedAt: null, reference: null });
  });
});

describe("WalkInOrderPage with packages", () => {
  beforeEach(() => vi.clearAllMocks());

  it("orders a package at its one price and does not charge its tests again", async () => {
    vi.spyOn(patientsApi, "search").mockResolvedValue(page([{ id: uuid(9), fullName: "Asha Rao", mrn: "MRN-1", phone: null }]) as never);
    const cbc = { ...FIXTURE_LAB_TEST_SUMMARY, id: FIXTURE_LAB_PACKAGE.tests[0]!.testId };
    vi.spyOn(labApi, "listTests").mockResolvedValue(page([cbc]) as never);
    vi.spyOn(labApi, "listPackages").mockResolvedValue(page([FIXTURE_LAB_PACKAGE]) as never);
    const create = vi.spyOn(labApi, "createOrder").mockResolvedValue({ ...FIXTURE_LAB_ORDER_COLLECTED, id: "ord-9" });
    const user = userEvent.setup();

    renderWithApp(<WalkInOrderPage />, { permissions: ["lab.orders.create", "patients.read"] });

    await user.type(screen.getByRole("searchbox", { name: "Find the patient" }), "Asha");
    await user.click(await screen.findByRole("button", { name: /Asha Rao/ }));
    await user.click(await screen.findByRole("checkbox", { name: /Full Body Checkup/ }));

    expect(screen.getByText("In the package")).toBeInTheDocument();
    expect(screen.getByTestId("walk-in-total")).toHaveTextContent("900");

    await user.click(screen.getByRole("button", { name: "Place order" }));
    await vi.waitFor(() =>
      expect(create).toHaveBeenCalledWith({ patientId: uuid(9), source: "WALK_IN", testIds: [], packageIds: [FIXTURE_LAB_PACKAGE.id] }, expect.any(String)),
    );
    expect(push).toHaveBeenCalledWith("/lab/orders/ord-9");
  });

  it("keeps a picked test in the total after the search hides it", async () => {
    vi.spyOn(patientsApi, "search").mockResolvedValue(page([{ id: uuid(9), fullName: "Asha Rao", mrn: "MRN-1", phone: null }]) as never);
    const cbc = { ...FIXTURE_LAB_TEST_SUMMARY, id: uuid(20), name: "CBC", basePrice: 300 };
    const lft = { ...FIXTURE_LAB_TEST_SUMMARY, id: uuid(21), name: "LFT", basePrice: 500 };
    vi.spyOn(labApi, "listTests").mockImplementation(async (q) => page(q.search ? [lft] : [cbc, lft]) as never);
    vi.spyOn(labApi, "listPackages").mockResolvedValue(page([]) as never);
    const create = vi.spyOn(labApi, "createOrder").mockResolvedValue({ ...FIXTURE_LAB_ORDER_COLLECTED, id: "ord-9" });
    const user = userEvent.setup();

    renderWithApp(<WalkInOrderPage />, { permissions: ["lab.orders.create", "patients.read"] });
    await user.type(screen.getByRole("searchbox", { name: "Find the patient" }), "Asha");
    await user.click(await screen.findByRole("button", { name: /Asha Rao/ }));
    await user.click(await screen.findByText("CBC"));
    await user.type(screen.getByPlaceholderText(/Filter tests/), "LFT");
    await vi.waitFor(() => expect(within(screen.getByRole("list", { name: "Lab tests" })).queryByText("CBC")).not.toBeInTheDocument());
    await user.click(screen.getByText("LFT"));

    expect(screen.getByTestId("walk-in-total")).toHaveTextContent("800");
    await user.click(screen.getByRole("button", { name: "Place order" }));
    await vi.waitFor(() => expect(create).toHaveBeenCalledWith({ patientId: uuid(9), source: "WALK_IN", testIds: [uuid(20), uuid(21)], packageIds: [] }, expect.any(String)));
  });
});

describe("OrderDetailPage outsourced tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(patientsApi, "get").mockResolvedValue({ id: "pat-1", mrn: "MRN-0001", fullName: "Aarav Sharma", gender: "MALE", allergies: [], noKnownAllergies: true } as never);
  });

  it("sends a collected test to an outside lab with the version it loaded", async () => {
    const collected: LabOrderDetail = { ...FIXTURE_LAB_ORDER_COLLECTED, items: [{ ...FIXTURE_LAB_ORDER_COLLECTED.items[0]!, id: uuid(5) }] };
    vi.spyOn(labApi, "getOrder").mockResolvedValue(collected);
    const outsource = vi.spyOn(labApi, "outsource").mockResolvedValue(collected);
    const user = userEvent.setup();

    renderWithApp(<OrderDetailPage orderId="ord-1" />, { permissions: ["lab.read", "lab.outsource.manage", "patients.read"] });

    await user.click(await screen.findByRole("button", { name: "Send to outside lab" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Outside lab/), "City Reference Lab");
    await user.type(within(dialog).getByLabelText(/Their reference/), "CRL-77");
    await user.click(within(dialog).getByRole("button", { name: "Mark as sent" }));

    await vi.waitFor(() =>
      expect(outsource).toHaveBeenCalledWith(
        "ord-1",
        { orderItemIds: [uuid(5)], labName: "City Reference Lab", expectedAt: null, reference: "CRL-77", version: collected.version },
        expect.any(String),
      ),
    );
  });

  it("shows where an outsourced test is, says when it is overdue, and offers receiving it", async () => {
    const sent: LabOrderDetail = {
      ...FIXTURE_LAB_ORDER_COLLECTED,
      outsourcedCount: 1,
      outsourceOverdue: true,
      items: [
        {
          ...FIXTURE_LAB_ORDER_COLLECTED.items[0]!,
          packageId: FIXTURE_LAB_PACKAGE.id,
          packageName: "Full Body Checkup",
          outsource: {
            labName: "City Reference Lab",
            sentAt: "2026-12-01T09:00:00Z",
            expectedAt: "2026-12-03T09:00:00Z",
            reference: "CRL-77",
            receivedAt: null,
            overdue: true,
          },
        },
      ],
    };
    vi.spyOn(labApi, "getOrder").mockResolvedValue(sent);

    renderWithApp(<OrderDetailPage orderId="ord-1" />, { permissions: ["lab.read", "lab.outsource.manage", "patients.read"] });

    expect(await screen.findByText("Outside lab overdue")).toBeInTheDocument();
    expect(screen.getByText("City Reference Lab")).toBeInTheDocument();
    expect(screen.getByText("CRL-77")).toBeInTheDocument();
    expect(screen.getByText("Part of Full Body Checkup")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Record report received" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send to outside lab" })).not.toBeInTheDocument();
  });

  it("hides the outside lab actions without the permission", async () => {
    vi.spyOn(labApi, "getOrder").mockResolvedValue(FIXTURE_LAB_ORDER_COLLECTED);
    renderWithApp(<OrderDetailPage orderId="ord-1" />, { permissions: ["lab.read", "patients.read"] });
    expect(await screen.findByRole("heading", { name: "Lab order" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send to outside lab" })).not.toBeInTheDocument();
  });
});

describe("outside lab report upload", () => {
  const received: LabOrderDetail = {
    ...FIXTURE_LAB_ORDER_COLLECTED,
    items: [
      {
        ...FIXTURE_LAB_ORDER_COLLECTED.items[0]!,
        id: uuid(5),
        outsource: { labName: "City Reference Lab", sentAt: "2026-12-01T09:00:00Z", receivedAt: "2026-12-02T09:00:00Z", overdue: false, report: null },
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(patientsApi, "get").mockResolvedValue({ id: "pat-1", mrn: "MRN-0001", fullName: "Aarav Sharma", gender: "MALE", allergies: [], noKnownAllergies: true } as never);
  });

  it("attaches the chosen file to the received test", async () => {
    vi.spyOn(labApi, "getOrder").mockResolvedValue(received);
    const upload = vi.spyOn(labApi, "uploadOutsideReport").mockResolvedValue(received);
    const user = userEvent.setup();
    renderWithApp(<OrderDetailPage orderId="ord-1" />, { permissions: ["lab.read", "lab.outsource.manage", "patients.read"] });

    await user.click(await screen.findByRole("button", { name: "Attach outside report" }));
    const dialog = screen.getByRole("dialog");
    const file = new File(["%PDF-1.7"], "crl.pdf", { type: "application/pdf" });
    await user.upload(within(dialog).getByLabelText(/Report file/), file);
    await user.click(within(dialog).getByRole("button", { name: "Attach report" }));

    await vi.waitFor(() => expect(upload).toHaveBeenCalledWith("ord-1", uuid(5), file, expect.any(String)));
  });

  it("asks for a file before uploading", async () => {
    vi.spyOn(labApi, "getOrder").mockResolvedValue(received);
    const upload = vi.spyOn(labApi, "uploadOutsideReport").mockResolvedValue(received);
    const user = userEvent.setup();
    renderWithApp(<OrderDetailPage orderId="ord-1" />, { permissions: ["lab.read", "lab.outsource.manage", "patients.read"] });

    await user.click(await screen.findByRole("button", { name: "Attach outside report" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Attach report" }));
    expect(await screen.findByText("Choose a file to upload.")).toBeInTheDocument();
    expect(upload).not.toHaveBeenCalled();
  });

  it("offers no upload before the report is received, and links an attached report", async () => {
    const pending: LabOrderDetail = { ...received, items: [{ ...received.items[0]!, outsource: { ...received.items[0]!.outsource!, receivedAt: null } }] };
    vi.spyOn(labApi, "getOrder").mockResolvedValueOnce(pending);
    const first = renderWithApp(<OrderDetailPage orderId="ord-1" />, { permissions: ["lab.read", "lab.outsource.manage", "patients.read"] });
    expect(await screen.findByRole("button", { name: "Record report received" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Attach outside report" })).not.toBeInTheDocument();
    first.unmount();

    const attached: LabOrderDetail = {
      ...received,
      items: [
        {
          ...received.items[0]!,
          outsource: { ...received.items[0]!.outsource!, report: { fileName: "crl.pdf", mimeType: "application/pdf", sizeBytes: 2048, uploadedAt: "2026-12-02T10:00:00Z" } },
        },
      ],
    };
    vi.spyOn(labApi, "getOrder").mockResolvedValue(attached);
    renderWithApp(<OrderDetailPage orderId="ord-1" />, { permissions: ["lab.read", "patients.read"] });
    expect(await screen.findByRole("button", { name: /Open outside lab report/ })).toBeInTheDocument();
  });
});

describe("LabOrdersTable links by permission", () => {
  it("shows the patient and bill as plain text without patients.read or billing.read", () => {
    renderWithApp(<LabOrdersTable orders={[FIXTURE_LAB_ORDER_SUMMARY]} />, { permissions: ["lab.read"] });
    expect(screen.getByText("Aarav Sharma").closest("a")).toBeNull();
    expect(screen.getByText("Billed").closest("a")).toBeNull();
  });

  it("links them with the permissions", () => {
    renderWithApp(<LabOrdersTable orders={[FIXTURE_LAB_ORDER_SUMMARY]} />, { permissions: ["lab.read", "patients.read", "billing.read"] });
    expect(screen.getByRole("link", { name: "Aarav Sharma" })).toHaveAttribute("href", "/patients/pat-1");
    expect(screen.getByRole("link", { name: "Billed" })).toHaveAttribute("href", "/billing/bill-1");
  });
});
