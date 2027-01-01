import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { billingApi } from '../../billing/api/billing-api';
import { renderWithApp } from '@/shared/test/render';
import { payment } from '../../billing/test-fixtures';
// eslint-disable-next-line no-restricted-imports -- the test replaces the settings API the picker reads through
import { settingsApi } from '@/features/settings/api/settings-api';
import { ipdApi } from '../api/ipd-api';
import { stayBill } from '../test-fixtures';
import { StayBillPanel } from './stay-bill-panel';

function setup(bill = stayBill(), permissions = ['ipd.read', 'billing.payments.record', 'billing.read']) {
  vi.spyOn(ipdApi, 'getRunningBill').mockResolvedValue({ data: bill });
  vi.spyOn(billingApi, 'listPayments').mockResolvedValue({ data: [payment({ kind: 'DEPOSIT', bill: null })], meta: { page: 1, pageSize: 10, total: 1 } });
  renderWithApp(<StayBillPanel admissionId="adm-1" />, { permissions });
  return userEvent.setup();
}

describe('StayBillPanel record payment', () => {
  it('takes money on a running bill as a deposit for this patient', async () => {
    const user = setup();
    const record = vi.spyOn(billingApi, 'recordPayment').mockResolvedValue(payment({ kind: 'DEPOSIT', bill: null }));
    await user.click(await screen.findByRole('button', { name: /Record payment \(deposit\)/ }));
    const dialog = screen.getByRole('dialog', { name: 'Take an advance deposit' });
    await user.type(within(dialog).getByLabelText(/Amount/), '5000');
    await user.click(within(dialog).getByRole('button', { name: 'Take deposit' }));
    await vi.waitFor(() =>
      expect(record).toHaveBeenCalledWith(expect.objectContaining({ kind: 'DEPOSIT', patientId: 'pat-1', billId: null, amountMinor: 500000 }), expect.any(String)),
    );
  });

  it('takes a payment on the final bill, up to what is due', async () => {
    const user = setup(stayBill({ billStatus: 'FINAL', billNumber: 'BILL-1', balanceDueMinor: 50000, paidMinor: 400000 }));
    await user.click(await screen.findByRole('button', { name: 'Record payment' }));
    const dialog = screen.getByRole('dialog', { name: 'Take payment on BILL-1' });
    expect(within(dialog).getByLabelText(/Amount/)).toHaveValue('500.00');
  });

  it('is hidden without the permission, and once a final bill is settled', async () => {
    setup(stayBill(), ['ipd.read']);
    await screen.findByText('Running bill');
    expect(screen.queryByRole('button', { name: /Record payment/ })).not.toBeInTheDocument();
  });

  it('is not offered on a settled final bill', async () => {
    setup(stayBill({ billStatus: 'FINAL', billNumber: 'BILL-1', balanceDueMinor: 0 }));
    await screen.findByText('Bill BILL-1');
    expect(screen.queryByRole('button', { name: /Record payment/ })).not.toBeInTheDocument();
  });
});

describe('StayBillPanel receipts', () => {
  it('lists the receipts of the patient, each with a print link', async () => {
    setup();
    expect(await screen.findByText('RCPT-26-27-000001')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Print receipt RCPT-26-27-000001' })).toHaveAttribute('href', '/billing/payments/pay-1/print');
  });
});

describe('StayBillPanel add a charge', () => {
  it('adds a service of the master to the running bill', async () => {
    const user = setup(stayBill(), ['ipd.read', 'billing.bills.create']);
    vi.spyOn(settingsApi, 'listServices').mockResolvedValue({ data: [{ id: 'svc-visit', code: 'DRVISIT', name: 'Doctor visit', priceMinor: 50000, tax: null, isActive: true, category: 'CONSULTATION' }], meta: { page: 1, pageSize: 20, total: 1 } } as never);
    const add = vi.spyOn(ipdApi, 'addCharge').mockResolvedValue({ data: stayBill() });
    await user.click(await screen.findByRole('combobox', { name: /add a service/i }));
    await user.click(await screen.findByRole('option', { name: /Doctor visit/ }));
    await vi.waitFor(() => expect(add).toHaveBeenCalledWith('adm-1', expect.objectContaining({ serviceId: 'svc-visit', quantity: 1 }), expect.any(String)));
  });

  it('is hidden without the billing permission', async () => {
    setup(stayBill(), ['ipd.read']);
    await screen.findByText('Running bill');
    expect(screen.queryByRole('combobox', { name: /add a service/i })).not.toBeInTheDocument();
  });
});
