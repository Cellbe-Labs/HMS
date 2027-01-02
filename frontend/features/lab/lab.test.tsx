import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { implausible, rowsFor } from "./components/results-entry-form";
import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/lib/api-client";
import { renderWithApp } from "@/shared/test/render";
import { SessionContext, type SessionInfo } from "@/shared/lib/session-context";
import { patientsApi } from "@/features/patients";
import { labApi } from "./api/lab-api";
import { LabOrdersTable, nextAction } from "./components/lab-orders-table";
import { LabReportPrintPage } from "./components/lab-report-print-page";
import { LabWorklistPage } from "./components/lab-worklist-page";
import { OrderDetailPage } from "./components/order-detail-page";
import {
  FIXTURE_LAB_ORDER_COLLECTED,
  FIXTURE_LAB_ORDER_SUMMARY,
  FIXTURE_LAB_ORDER_VERIFIED,
} from "./test-fixtures";

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: pushMock }) }));

const hospital = {
  id: "h1",
  name: "City Hospital",
  legalName: null,
  logoUrl: "/api/v1/public/hospital/logo/logo-1.png",
  addressLine1: null,
  addressLine2: null,
  city: null,
  state: null,
  postalCode: null,
  phone: null,
  email: null,
  website: null,
  taxNumber: null,
  registrationNumber: null,
};
vi.mock("@/features/settings", () => ({
  useHospital: () => ({ isPending: false, isError: false, data: hospital }),
}));

const mockSession: SessionInfo = {
  userId: "user-1",
  userName: "Lab Technician",
  roleName: "Lab",
  roleKeys: ["lab"],
  permissions: new Set([
    "patients.read",
    "lab.read",
    "lab.tests.manage",
    "lab.orders.create",
    "lab.samples.collect",
    "lab.results.enter",
    "lab.results.verify",
  ]),
  hospital: {
    name: "City Care Hospital",
    timezone: "Asia/Kolkata",
    currency: "INR",
  },
};

function Wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return (
    <SessionContext.Provider value={mockSession}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </SessionContext.Provider>
  );
}

describe("Lab Feature Components", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("LabOrdersTable", () => {
    it("renders lab orders with number, patient, and status pill", () => {
      render(
        <Wrapper>
          <LabOrdersTable orders={[FIXTURE_LAB_ORDER_SUMMARY]} />
        </Wrapper>,
      );

      // The order opens from its date; no order number or MRN in the list.
      expect(document.querySelector('a[href="/lab/orders/ord-1"]')).not.toBeNull();
      expect(screen.queryByText("LAB-2026-0001")).not.toBeInTheDocument();
      expect(screen.getByText("Aarav Sharma")).toBeInTheDocument();
      expect(screen.getByText("Ordered")).toBeInTheDocument();
    });
  });

  describe("OrderDetailPage", () => {
    it("renders order details, specimen information, and action buttons", async () => {
      vi.spyOn(labApi, "getOrder").mockResolvedValue(FIXTURE_LAB_ORDER_COLLECTED);
      vi.spyOn(patientsApi, "get").mockResolvedValue({
        id: "pat-1",
        mrn: "MRN-0001",
        fullName: "Aarav Sharma",
        gender: "MALE",
        allergies: [{ allergen: "Penicillin", severity: "SEVERE" }],
        noKnownAllergies: false,
      } as never);

      render(
        <Wrapper>
          <OrderDetailPage orderId="ord-1" />
        </Wrapper>,
      );

      expect(await screen.findByRole("heading", { name: "Lab order" })).toBeInTheDocument();
      expect(screen.getByText(/LAB-2026-0001/)).toBeInTheDocument();
      // The patient banner, with allergies, as on every patient screen.
      expect(await screen.findByText("Aarav Sharma")).toBeInTheDocument();
      expect(screen.getByText(/Penicillin/)).toBeInTheDocument();
      expect(screen.getByText("SMP-2026-0001")).toBeInTheDocument();
      expect(screen.getByText("Enter results")).toBeInTheDocument();
    });
  });

  describe("LabReportPrintPage", () => {
    it("renders printable report layout with patient demographics and results", async () => {
      vi.spyOn(labApi, "getOrder").mockResolvedValue(FIXTURE_LAB_ORDER_VERIFIED);

      const { container } = render(
        <Wrapper>
          <LabReportPrintPage orderId="ord-1" />
        </Wrapper>,
      );

      expect(await screen.findByRole("heading", { name: "City Hospital" })).toBeInTheDocument();
      expect(container.querySelector("img")).toHaveAttribute("src", hospital.logoUrl);
      const titleElements = await screen.findAllByText("Laboratory report");
      expect(titleElements.length).toBeGreaterThan(0);
      expect(screen.getByText("Aarav Sharma")).toBeInTheDocument();
      expect(screen.getByText("Hemoglobin")).toBeInTheDocument();
      expect(screen.getByText("6.8")).toBeInTheDocument();
      expect(screen.getByText("12.0 – 15.5 g/dL")).toBeInTheDocument();
    });
  });

  describe("Verifying", () => {
    const resultEntered = {
      ...FIXTURE_LAB_ORDER_VERIFIED,
      status: "RESULT_ENTERED" as const,
      verifiedAt: null,
    };

    it("asks in the app, not a browser pop-up, before releasing results", async () => {
      vi.spyOn(labApi, "getOrder").mockResolvedValue(resultEntered);
      const verify = vi.spyOn(labApi, "verifyOrder").mockResolvedValue(FIXTURE_LAB_ORDER_VERIFIED);
      const confirmSpy = vi.spyOn(window, "confirm");
      renderWithApp(<OrderDetailPage orderId="ord-1" />, {
        permissions: ["lab.read", "lab.results.verify"],
      });

      await userEvent.click(await screen.findByRole("button", { name: "Verify results" }));
      expect(verify).not.toHaveBeenCalled();
      await userEvent.click(
        within(screen.getByRole("dialog")).getByRole("button", { name: "Verify and release" }),
      );

      await vi.waitFor(() =>
        expect(verify).toHaveBeenCalledWith("ord-1", resultEntered.version, expect.any(String)),
      );
      expect(confirmSpy).not.toHaveBeenCalled();
    });

    it("shows why the API refused when the same person entered the results", async () => {
      vi.spyOn(labApi, "getOrder").mockResolvedValue(resultEntered);
      const verify = vi.spyOn(labApi, "verifyOrder").mockRejectedValue(
        new ApiError(422, {
          code: "SAME_PERSON_VERIFY",
          message: "You entered results on this order, so someone else in the lab must verify it.",
          details: null,
        }),
      );
      renderWithApp(<OrderDetailPage orderId="ord-1" />, {
        permissions: ["lab.read", "lab.results.verify"],
      });

      await userEvent.click(await screen.findByRole("button", { name: "Verify results" }));
      await userEvent.click(
        within(screen.getByRole("dialog")).getByRole("button", { name: "Verify and release" }),
      );

      await vi.waitFor(() =>
        expect(verify).toHaveBeenCalledWith("ord-1", resultEntered.version, expect.any(String)),
      );
      const title = await screen.findByText("Someone else must verify these results");
      expect(title.closest('[role="alert"]')).toHaveTextContent(
        "someone else in the lab must verify it",
      );
    });

    it("shows the value a correction replaced", async () => {
      const corrected = structuredClone(FIXTURE_LAB_ORDER_VERIFIED);
      corrected.hasCritical = false;
      corrected.items[0]!.results[0] = {
        ...corrected.items[0]!.results[0]!,
        value: "13.2",
        flag: "NORMAL",
        isCorrected: true,
        correctionReason: "Clerical error",
        previousValue: "6.8",
      };
      vi.spyOn(labApi, "getOrder").mockResolvedValue(corrected);
      renderWithApp(<OrderDetailPage orderId="ord-1" />, { permissions: ["lab.read"] });

      expect(
        await screen.findByText(/Corrected from 6.8 \(Reason: Clerical error\)/),
      ).toBeInTheDocument();
    });
  });

  describe("LabWorklistPage barcode scan", () => {
    it("opens the matched order when scanning a sample or order barcode", async () => {
      pushMock.mockReset();
      const listOrders = vi.spyOn(labApi, "listOrders").mockResolvedValue({
        data: [FIXTURE_LAB_ORDER_SUMMARY],
        meta: { page: 1, pageSize: 25, total: 1 },
      });

      const user = userEvent.setup();
      renderWithApp(<LabWorklistPage />, { permissions: ["lab.read", "lab.samples.collect"] });

      const scanBox = await screen.findByLabelText("Search or scan lab barcode");
      await user.type(scanBox, `${FIXTURE_LAB_ORDER_SUMMARY.orderNumber}{Enter}`);

      await vi.waitFor(() =>
        expect(listOrders).toHaveBeenCalledWith({
          page: 1,
          pageSize: 5,
          search: FIXTURE_LAB_ORDER_SUMMARY.orderNumber,
        }),
      );
      await vi.waitFor(() =>
        expect(pushMock).toHaveBeenCalledWith(`/lab/orders/${FIXTURE_LAB_ORDER_SUMMARY.id}`),
      );
    });
  });

  describe("worklist flow", () => {
    it("asks for pending orders, oldest first, by default", async () => {
      const listOrders = vi.spyOn(labApi, "listOrders").mockResolvedValue({
        data: [FIXTURE_LAB_ORDER_SUMMARY],
        meta: { page: 1, pageSize: 25, total: 1 },
      });
      renderWithApp(<LabWorklistPage />, { permissions: ["lab.read", "lab.samples.collect"] });
      await vi.waitFor(() =>
        expect(listOrders).toHaveBeenCalledWith(
          expect.objectContaining({ pending: true, sort: "createdAt", status: undefined }),
        ),
      );
      expect(await screen.findByRole("link", { name: "Collect sample" })).toBeInTheDocument();
    });

    it("picks one next action per status and hides it without permission", () => {
      const all = { collect: true, enter: true, verify: true };
      expect(nextAction({ id: "a", status: "ORDERED" }, all)?.label).toBe("Collect sample");
      expect(nextAction({ id: "a", status: "COLLECTED" }, all)).toEqual({ label: "Enter results", href: "/lab/orders/a/results" });
      expect(nextAction({ id: "a", status: "RESULT_ENTERED" }, all)?.label).toBe("Verify");
      expect(nextAction({ id: "a", status: "VERIFIED" }, all)).toBeNull();
      expect(nextAction({ id: "a", status: "ORDERED" }, { ...all, collect: false })).toBeNull();
    });
  });
});

describe("result entry rows", () => {
  it("offers boxes only for tests whose sample is in", () => {
    const item = (id: string, status: string) => ({ id, testId: "t1", testName: id, status, results: [] });
    const order = { items: [item("collected", "COLLECTED"), item("waiting", "ORDERED")] } as never;
    const tests = [{ id: "t1", parameters: [{ id: "p1", name: "Sugar", position: 0 }] }] as never;
    expect(rowsFor(order, tests).map((r) => r.orderItemId)).toEqual(["collected"]);
  });
});

describe("implausible results", () => {
  it("asks about values ten times outside the usual range, such as a wrong unit", () => {
    expect(implausible({ value: "180000", low: 1.5, high: 4.5 })).toBe(true);
    expect(implausible({ value: "1.8", low: 1.5, high: 4.5 })).toBe(false);
    expect(implausible({ value: "9", low: 1.5, high: 4.5 })).toBe(false);
    expect(implausible({ value: "Positive", low: null, high: null })).toBe(false);
  });
});
