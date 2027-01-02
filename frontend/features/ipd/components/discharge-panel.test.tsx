import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/lib/api-client';
import { renderWithApp } from '@/shared/test/render';
import { ipdApi } from '../api/ipd-api';
import { admission, stayBill } from '../test-fixtures';
import { DischargePanel } from './discharge-panel';

const clearer = ['ipd.read', 'ipd.clinical.read', 'ipd.discharge.clear'];

// A stay whose summary is complete, so the checklist is not what these tests are about.
const complete = () =>
  admission({
    dischargeSummary: { ...admission().dischargeSummary!, medicinesAdvice: 'Amoxicillin', followUpAdvice: 'OPD in 7 days' },
  });

function setup(bill = stayBill(), adm = complete(), permissions = clearer) {
  vi.spyOn(ipdApi, 'getRunningBill').mockResolvedValue({ data: bill });
  renderWithApp(<DischargePanel admission={adm} />, { permissions });
  return userEvent.setup();
}

describe('DischargePanel', () => {
  it('shows the stay by bill head and what the patient still pays', async () => {
    setup(
      stayBill({
        payable: {
          totalMinor: 450000,
          payerShareMinor: 100000,
          creditedMinor: 0,
          patientShareMinor: 350000,
          depositAppliedMinor: 300000,
          otherPaidMinor: 0,
          patientPayableMinor: 50000,
        },
      }),
    );
    const heads = await screen.findByRole('table', { name: 'Charges by head' });
    expect(within(heads).getByText('Room charges').closest('tr')).toHaveTextContent('₹4,000.00');
    expect(within(heads).getByText('Laboratory').closest('tr')).toHaveTextContent('₹500.00');
    expect(within(heads).getByText('Total so far').closest('tr')).toHaveTextContent('₹4,500.00');
    const pays = screen.getByLabelText('Who pays');
    expect(within(pays).getByText('Payable by insurer or company').nextSibling).toHaveTextContent(
      '₹1,000.00',
    );
    expect(within(pays).getByText('From deposit, expected').nextSibling).toHaveTextContent(
      '₹3,000.00',
    );
    expect(within(pays).getByText('Payable by patient').nextSibling).toHaveTextContent('₹500.00');
  });

  it('shows the balance after the deposit and refuses to clear without a reason', async () => {
    const user = setup();
    const discharge = vi.spyOn(ipdApi, 'discharge');

    expect(await screen.findByText('₹1,500.00 is still unpaid')).toBeInTheDocument();
    expect(screen.getByText('Deposit to be used').nextSibling).toHaveTextContent('₹3,000.00');
    // The checklist holds the button back until the balance is paid or a reason is written.
    expect(screen.getByRole('button', { name: 'Discharge patient' })).toBeDisabled();
    expect(discharge).not.toHaveBeenCalled();
  });

  it('clears an unpaid balance with the reason and the admission version', async () => {
    const user = setup();
    const discharge = vi
      .spyOn(ipdApi, 'discharge')
      .mockResolvedValue({ data: admission({ status: 'DISCHARGED' }) });

    await user.type(
      await screen.findByLabelText(/Reason to clear with a balance unpaid/),
      'Insurance claim pending',
    );
    await user.click(screen.getByRole('button', { name: 'Discharge patient' }));

    expect(discharge).toHaveBeenCalledWith(
      'adm-1',
      {
        version: 3,
        unpaidReason: 'Insurance claim pending',
        disposition: 'NORMAL',
        referralTo: null,
        dispositionNote: null,
      },
      expect.any(String),
    );
  });

  it('lists other unpaid bills, adds them to the balance and links them with billing.read', async () => {
    const other = {
      id: 'bill-9',
      billNumber: 'BILL-26-27-00005',
      source: 'OPD' as const,
      note: 'Lab order LAB-1',
      dueMinor: 110000,
      createdAt: '2026-11-02T05:00:00Z',
    };
    setup(
      stayBill({
        billStatus: 'FINAL',
        billNumber: 'BILL-1',
        stayBalanceDueMinor: 0,
        otherUnpaidBills: [other],
        otherUnpaidMinor: 110000,
        balanceDueMinor: 110000,
      }),
      complete(),
      [...clearer, 'billing.read'],
    );
    const list = await screen.findByRole('region', { name: 'Other unpaid bills' });
    expect(within(list).getByRole('link', { name: 'BILL-26-27-00005' })).toHaveAttribute('href', '/billing/bill-9');
    expect(within(list).getByText('Walk-in lab order')).toBeInTheDocument();
    expect(within(list).getByText('₹1,100.00')).toBeInTheDocument();
    expect(screen.getByText('₹1,100.00 is still unpaid')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pay BILL-26-27-00005' })).toHaveAttribute('href', '/billing/bill-9');
    expect(screen.getByRole('button', { name: 'Discharge patient' })).toBeDisabled();
  });

  it('shows lines that add up to the balance due: stay bill balance plus each other unpaid bill', async () => {
    setup(
      stayBill({
        stayBalanceDueMinor: 150000,
        otherUnpaidBills: [{ id: 'bill-9', billNumber: 'BILL-9', source: 'OPD', note: 'Lab order LAB-1', dueMinor: 110000, createdAt: '2026-11-02T05:00:00Z' }],
        otherUnpaidMinor: 110000,
        balanceDueMinor: 260000,
      }),
    );
    expect(await screen.findByText('Stay bill so far')).toBeInTheDocument();
    expect(screen.getByText('Stay bill balance').nextSibling).toHaveTextContent('₹1,500.00');
    expect(screen.getByText(/Other unpaid bills \(1, listed below\)/).nextSibling).toHaveTextContent('₹1,100.00');
    expect(screen.getByText('Balance due').nextSibling).toHaveTextContent('₹2,600.00');
  });

  it('counts draft bills in the checklist, lists them with links and holds the button back', async () => {
    setup(
      stayBill({
        draftBills: [{ id: 'draft-1', source: 'OPD', note: 'OPD appointment a1', totalMinor: 75000, createdAt: '2026-11-02T05:00:00Z' }],
        draftBillsMinor: 75000,
      }),
      complete(),
      [...clearer, 'billing.read'],
    );
    const list = await screen.findByRole('region', { name: 'Draft bills' });
    expect(within(list).getByRole('link', { name: 'Draft bill' })).toHaveAttribute('href', '/billing/draft-1');
    expect(within(list).getByText('₹750.00')).toBeInTheDocument();
    expect(screen.getByText('1 open')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open draft/ })).toHaveAttribute('href', '/billing/draft-1');
    expect(screen.getByRole('button', { name: 'Discharge patient' })).toBeDisabled();
  });

  it('shows the other bill number without a link when the user cannot read billing', async () => {
    setup(
      stayBill({
        otherUnpaidBills: [{ id: 'bill-9', billNumber: 'BILL-9', source: 'PHARMACY', note: null, dueMinor: 5000, createdAt: '2026-11-02T05:00:00Z' }],
        otherUnpaidMinor: 5000,
        balanceDueMinor: 155000,
      }),
    );
    const list = await screen.findByRole('region', { name: 'Other unpaid bills' });
    expect(within(list).getByText('BILL-9')).toBeInTheDocument();
    expect(within(list).queryByRole('link')).not.toBeInTheDocument();
  });

  it('discharges a paid stay without asking for a reason', async () => {
    const user = setup(
      stayBill({
        billStatus: 'FINAL',
        billNumber: 'BILL-1',
        paidMinor: 450000,
        balanceDueMinor: 0,
      }),
    );
    const discharge = vi
      .spyOn(ipdApi, 'discharge')
      .mockResolvedValue({ data: admission({ status: 'DISCHARGED' }) });

    expect(await screen.findByText('Paid in full')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Reason to clear/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Discharge patient' }));

    expect(discharge).toHaveBeenCalledWith(
      'adm-1',
      {
        version: 3,
        unpaidReason: null,
        disposition: 'NORMAL',
        referralTo: null,
        dispositionNote: null,
      },
      expect.any(String),
    );
  });

  it('requires referral destination for REFERRED_OUT disposition and sends it on discharge', async () => {
    const user = setup(
      stayBill({
        billStatus: 'FINAL',
        billNumber: 'BILL-1',
        paidMinor: 450000,
        balanceDueMinor: 0,
      }),
    );
    const discharge = vi.spyOn(ipdApi, 'discharge').mockResolvedValue({
      data: admission({
        status: 'DISCHARGED',
        dischargeDisposition: 'REFERRED_OUT',
        referralTo: 'Apex Heart Centre',
      }),
    });

    await user.selectOptions(await screen.findByLabelText('Discharge disposition'), 'REFERRED_OUT');
    await user.click(screen.getByRole('button', { name: 'Discharge patient' }));
    expect(
      await screen.findByText('Enter the hospital or facility the patient is referred to'),
    ).toBeInTheDocument();
    expect(discharge).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/Referred to facility/), 'Apex Heart Centre');
    await user.type(screen.getByLabelText(/Disposition note/), 'Cardiology ICU transfer');
    await user.click(screen.getByRole('button', { name: 'Discharge patient' }));

    expect(discharge).toHaveBeenCalledWith(
      'adm-1',
      {
        version: 3,
        unpaidReason: null,
        disposition: 'REFERRED_OUT',
        referralTo: 'Apex Heart Centre',
        dispositionNote: 'Cardiology ICU transfer',
      },
      expect.any(String),
    );
  });

  it('asks for a reason when the API finds a balance the screen did not show', async () => {
    const user = setup(stayBill({ balanceDueMinor: 0, depositAppliedMinor: 450000 }));
    vi.spyOn(ipdApi, 'discharge').mockRejectedValue(
      new ApiError(422, {
        code: 'UNPAID_BALANCE',
        message: '₹200.00 is still unpaid on BILL-1.',
        details: { dueMinor: 20000 },
      }),
    );

    await user.click(await screen.findByRole('button', { name: 'Discharge patient' }));

    expect(await screen.findByText('₹200.00 is still unpaid')).toBeInTheDocument();
    expect(screen.getByLabelText(/Reason to clear with a balance unpaid/)).toBeInTheDocument();
  });

  it('makes the final bill with the admission version', async () => {
    const user = setup();
    const finalise = vi
      .spyOn(ipdApi, 'finaliseBill')
      .mockResolvedValue({ data: stayBill({ billStatus: 'FINAL', billNumber: 'BILL-1' }) });
    await user.click(await screen.findByRole('button', { name: 'Make final bill' }));
    // Irreversible, so nothing happens until it is confirmed.
    expect(finalise).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog', { name: 'Make the final bill?' })).getByRole('button', { name: 'Make final bill' }));
    expect(finalise).toHaveBeenCalledWith('adm-1', 3, expect.any(String));
  });

  it('needs the signed summary before the final bill or discharge', async () => {
    setup(stayBill(), admission({ dischargeSummary: undefined }));
    expect(await screen.findByText('Sign the discharge summary first')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Make final bill' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Discharge patient' })).toBeDisabled();
  });

  it('keeps Sign disabled and names the blank medicines and follow-up', async () => {
    setup(stayBill(), admission({ dischargeSummary: undefined }), [...clearer, 'ipd.discharge.summary']);
    expect(await screen.findByText('Fill in medicines to continue and follow-up advice to sign.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign summary' })).toBeDisabled();
    await userEvent.setup().click(screen.getByLabelText('No medicines needed at discharge'));
    expect(screen.getByText('Fill in follow-up advice to sign.')).toBeInTheDocument();
  });

  it('shows the bill but no clearance to someone without ipd.discharge.clear', async () => {
    setup(stayBill(), admission(), ['ipd.read', 'ipd.clinical.read']);
    expect(await screen.findByText('Balance due')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Discharge patient' })).not.toBeInTheDocument();
  });

  it('shows a discharged stay with the recorded clearance reason', () => {
    setup(
      stayBill(),
      admission({
        status: 'DISCHARGED',
        dischargedAt: '2026-11-05T08:00:00.000Z',
        dischargeReason: 'Insurance claim pending',
      }),
    );
    expect(
      screen.getByText('Cleared with a balance unpaid: Insurance claim pending'),
    ).toBeInTheDocument();
  });
});

describe('DischargePanel checklist', () => {
  const paid = stayBill({ billStatus: 'FINAL', billNumber: 'BILL-1', paidMinor: 450000, balanceDueMinor: 0 });
  const signedAdm = () =>
    admission({
      dischargeSummary: {
        ...admission().dischargeSummary!,
        medicinesAdvice: 'Amoxicillin',
        followUpAdvice: 'OPD in 7 days',
      },
    });

  it('keeps Discharge disabled with a pending test and offers a way to the results', async () => {
    vi.spyOn(ipdApi, 'getRunningBill').mockResolvedValue({ data: paid });
    const onJump = vi.fn();
    const user = userEvent.setup();
    renderWithApp(
      <DischargePanel admission={signedAdm()} usePendingTests={() => 2} onJump={onJump} />,
      { permissions: clearer },
    );
    expect(await screen.findByText('2 pending')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discharge patient' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Open results' }));
    expect(onJump).toHaveBeenCalledWith('investigations');
  });

  it('enables Discharge when every item is done', async () => {
    vi.spyOn(ipdApi, 'getRunningBill').mockResolvedValue({ data: paid });
    renderWithApp(<DischargePanel admission={signedAdm()} usePendingTests={() => 0} />, { permissions: clearer });
    expect(await screen.findByText('All resulted')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discharge patient' })).toBeEnabled();
  });

  it('flags blank medicines and follow-up, and offers both prints after discharge', async () => {
    vi.spyOn(ipdApi, 'getRunningBill').mockResolvedValue({ data: paid });
    renderWithApp(<DischargePanel admission={admission()} />, { permissions: clearer });
    expect(await screen.findAllByText('Missing')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Discharge patient' })).toBeDisabled();
  });

  it('shows Print summary and Print bill once discharged', async () => {
    vi.spyOn(ipdApi, 'getRunningBill').mockResolvedValue({ data: paid });
    renderWithApp(<DischargePanel admission={admission({ status: 'DISCHARGED' })} />, {
      permissions: [...clearer, 'billing.read'],
    });
    expect(await screen.findByRole('link', { name: 'Print bill' })).toHaveAttribute('href', '/billing/bill-1/print');
    expect(screen.getAllByRole('link', { name: 'Print summary' }).length).toBeGreaterThan(0);
  });
});
