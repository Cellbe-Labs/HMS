import { screen } from '@testing-library/react';
import { renderWithApp } from '@/shared/test/render';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from "@testing-library/user-event";
import { AdmissionListPage } from './components/admission-list-page';
import * as useIpdModule from './hooks/use-ipd';

const myStaff = vi.hoisted(() => ({ data: null as unknown }));
vi.mock("@/features/staff", () => ({ useMyStaffProfile: () => ({ data: myStaff.data, isPending: false }) }));
vi.mock('./hooks/use-ipd', () => ({
  useAdmissions: vi.fn(),
  useAdmissionsSummary: () => ({ summary: { admitted: 1, discharged: 0 }, loading: false }),
}));

describe('IPD Frontend Module', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders admission list page with inpatient records', async () => {
    vi.spyOn(useIpdModule, 'useAdmissions').mockReturnValue({
      admissions: [
        {
          id: 'adm-1',
          admissionNumber: 'IPD-000001',
          patientId: 'pat-1',
          patientName: 'Ramesh Patel',
          uhid: 'MRN000101',
          admittingDoctorId: 'doc-1',
          admittingDoctorName: 'Dr. Sharma',
          bedId: 'bed-1',
          bedCode: 'ICU-01',
          wardName: 'ICU Ward',
          roomName: 'Critical Care',
          status: 'ADMITTED',
          reason: 'Severe pneumonia',
          admittedAt: '2026-11-09T08:00:00.000Z',
          dischargedAt: null,
        },
      ],
      total: 1,
      busy: false,
      loading: false,
      error: null,
      refresh: vi.fn(),
    });

    myStaff.data = null;
    renderWithApp(<AdmissionListPage />, { permissions: ['ipd.read', 'ipd.admit'] });

    expect(screen.getByText('Admitted patients')).toBeDefined();
    // The patient's name opens the stay; record numbers are not shown in the list.
    expect(screen.getByRole('link', { name: 'Ramesh Patel' })).toHaveAttribute('href', '/ipd/adm-1');
    expect(screen.queryByText('IPD-000001')).toBeNull();
    expect(screen.queryByText('MRN000101')).toBeNull();
    expect(screen.getByText('ICU-01')).toBeDefined();
    expect(screen.getByText('Admit patient')).toBeDefined();
  });

  it("shows a doctor their own patients first, with a switch to all", async () => {
    myStaff.data = { id: "staff-9", staffType: "DOCTOR" };
    const list = vi.mocked(useIpdModule.useAdmissions);
    list.mockReturnValue({ admissions: [], total: 0, busy: false, loading: false, error: null, refresh: vi.fn() } as never);
    renderWithApp(<AdmissionListPage />, { permissions: ["ipd.read"] });

    const mineBtn = await screen.findByRole("button", { name: "My patients" });
    expect(mineBtn).toHaveAttribute("aria-pressed", "true");
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ doctorId: "staff-9" }), expect.anything());

    await userEvent.setup().click(screen.getByRole("button", { name: "All patients" }));
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ doctorId: undefined }), expect.anything());
  });
});
