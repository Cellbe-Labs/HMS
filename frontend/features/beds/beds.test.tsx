import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithApp } from '@/shared/test/render';
import { bedsApi } from './api/beds-api';
import { BedBoardPage } from './components/bed-board-page';
import { BedSetupPage } from './components/bed-setup-page';
import type { BedFloor, BedSummary } from './types';
import {
  mockBedSummaryCleaning,
  mockBedSummaryFree,
  mockBedSummaryOccupied,
  mockTariffSummary,
  mockWardSummary,
} from './test-fixtures';

const FLOORS: BedFloor[] = [
  { id: 'fl-0', name: 'Ground floor', sortOrder: 0, isActive: true, wardCount: 1, version: 1 },
  { id: 'fl-1', name: '1st floor', sortOrder: 1, isActive: true, wardCount: 1, version: 3 },
];
const onFloor = (b: BedSummary, floorId: string, wardFloor: string): BedSummary => ({ ...b, wardFloorId: floorId, wardFloor });
const BEDS = [
  onFloor(mockBedSummaryFree, 'fl-1', '1st floor'),
  onFloor(mockBedSummaryOccupied, 'fl-1', '1st floor'),
  onFloor(mockBedSummaryCleaning, 'fl-0', 'Ground floor'),
  { ...onFloor(mockBedSummaryFree, 'fl-0', 'Ground floor'), id: 'bed-off', code: 'ICU-09', roomId: 'room-2', roomName: 'ICU Main', wardId: 'ward-2', wardName: 'Intensive Care Unit', isActive: false },
];

function board(permissions: string[], renderAdmit?: NonNullable<Parameters<typeof BedBoardPage>[0]>['renderAdmit']) {
  vi.spyOn(bedsApi, 'listBeds').mockResolvedValue({ data: BEDS });
  vi.spyOn(bedsApi, 'listFloors').mockResolvedValue({ data: FLOORS });
  vi.spyOn(bedsApi, 'boardSummary').mockResolvedValue({
    data: {
      total: 4,
      free: 1,
      occupied: 1,
      cleaning: 1,
      reserved: 0,
      blocked: 1,
      floors: [
        { key: 'fl-0', name: 'Ground floor', free: 0, total: 1, wards: [] },
        { key: 'fl-1', name: '1st floor', free: 1, total: 3, wards: [] },
      ],
    },
  });
  renderWithApp(<BedBoardPage renderAdmit={renderAdmit} />, { permissions });
  return userEvent.setup();
}

beforeEach(() => vi.restoreAllMocks());

describe('BedBoardPage', () => {
  it('counts beds by status in words, groups them by floor in building order, and shows days admitted', async () => {
    board(['beds.read']);
    expect(await screen.findByText('Ramesh Sharma')).toBeInTheDocument();
    const counts = screen.getByRole('group', { name: 'Beds by status' });
    expect(within(counts).getByRole('button', { name: /Free.*1/ })).toBeInTheDocument();
    expect(within(counts).getByRole('button', { name: /Out of use.*1/ })).toBeInTheDocument();

    const sections = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'));
    expect(sections.indexOf('Ground floor')).toBeLessThan(sections.indexOf('1st floor'));
    expect(screen.getByText('Ramesh Sharma')).toBeInTheDocument();
    expect(screen.getByText(/Day/)).toBeInTheDocument();
    expect(screen.queryByText('UHID-2026-0042')).not.toBeInTheDocument();
  });

  it('filters by floor chip and by a status tile', async () => {
    const user = board(['beds.read']);
    await user.click(await screen.findByRole('button', { name: /^Ground floor/ }));
    expect(screen.queryByText('B-101')).not.toBeInTheDocument();
    expect(screen.getByText('ICU-01')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^All floors/ }));
    await user.click(within(screen.getByRole('group', { name: 'Beds by status' })).getByRole('button', { name: /Occupied/ }));
    expect(screen.getByText('B-102')).toBeInTheDocument();
    expect(screen.queryByText('B-101')).not.toBeInTheDocument();
  });

  it('hides setup, status and admit buttons from staff who only view beds', async () => {
    board(['beds.read', 'beds.reserve'], () => null);
    expect(await screen.findByText('B-101')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Set up floors and beds/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mark bed .* ready/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Admit to bed/ })).not.toBeInTheDocument();
  });

  it('marks a cleaned bed ready with a note', async () => {
    const user = board(['beds.read', 'beds.status.update']);
    const update = vi.spyOn(bedsApi, 'updateStatus').mockResolvedValue({ data: { ...mockBedSummaryCleaning, status: 'FREE', version: 2 } });
    await user.click(await screen.findByRole('button', { name: 'Mark bed ICU-01 ready' }));
    await user.type(screen.getByLabelText(/Note/), 'Linen changed');
    await user.click(screen.getByRole('button', { name: 'Mark free' }));
    expect(update).toHaveBeenCalledWith('bed-3', { status: 'FREE', notes: 'Linen changed' });
  });

  it('opens the admit flow on a free bed for staff who can admit', async () => {
    const renderAdmit = vi.fn(({ bedId }: { bedId: string }) => <p>Admitting to {bedId}</p>);
    const user = board(['beds.read', 'ipd.admit'], renderAdmit);
    await user.click(await screen.findByRole('button', { name: 'Admit to bed B-101' }));
    expect(screen.getByText('Admitting to bed-1')).toBeInTheDocument();
    // Only free beds offer it.
    expect(screen.queryByRole('button', { name: 'Admit to bed B-102' })).not.toBeInTheDocument();
  });
});

describe('BedSetupPage', () => {
  function setup() {
    vi.spyOn(bedsApi, 'listFloors').mockResolvedValue({ data: FLOORS });
    vi.spyOn(bedsApi, 'listWards').mockResolvedValue({ data: [{ ...mockWardSummary, floorId: 'fl-1', floor: '1st floor' }] });
    vi.spyOn(bedsApi, 'listBeds').mockResolvedValue({ data: BEDS });
    vi.spyOn(bedsApi, 'listTariffs').mockResolvedValue({ data: [mockTariffSummary] });
    renderWithApp(<BedSetupPage />, { permissions: ['beds.read', 'beds.manage'] });
    return userEvent.setup();
  }

  it('shows floors, then the wards and rooms on each floor, then tariffs', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'Floors, rooms and beds' })).toBeInTheDocument();
    const floors = await screen.findByRole('list', { name: 'Floors' });
    expect(within(floors).getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringMatching(/^Ground floor/), expect.stringMatching(/^1st floor/)]);
    const first = screen.getByRole('region', { name: '1st floor' });
    expect(within(first).getByText('Male Medical Ward')).toBeInTheDocument();
    expect(within(first).getByRole('list', { name: 'Beds in Room 101' })).toHaveTextContent('B-101');
    expect(await screen.findByText('₹1,500.00')).toBeInTheDocument();
  });

  it('adds a floor', async () => {
    const user = setup();
    const create = vi.spyOn(bedsApi, 'createFloor').mockResolvedValue({ data: { ...FLOORS[0]!, id: 'fl-2', name: '2nd floor' } });
    await user.click(await screen.findByRole('button', { name: 'Add floor' }));
    await user.type(screen.getByLabelText(/Floor name/), '2nd floor');
    await user.click(screen.getAllByRole('button', { name: 'Add floor' }).at(-1)!);
    expect(create).toHaveBeenCalledWith({ name: '2nd floor' }, expect.any(String));
  });

  it('reorders floors at the version loaded, and switches one off', async () => {
    const user = setup();
    const update = vi.spyOn(bedsApi, 'updateFloor').mockResolvedValue({ data: FLOORS[0]! });
    await user.click(await screen.findByRole('button', { name: 'Move 1st floor earlier' }));
    expect(update).toHaveBeenCalledWith('fl-1', { version: 3, sortOrder: 0 });
    expect(update).toHaveBeenCalledWith('fl-0', { version: 1, sortOrder: 1 });

    update.mockClear();
    const ground = within(screen.getByRole('list', { name: 'Floors' })).getAllByRole('listitem')[0]!;
    await user.click(within(ground).getByRole('button', { name: 'Switch off' }));
    expect(update).toHaveBeenCalledWith('fl-0', { version: 1, isActive: false });
  });

  it('adds several beds to a room at once, coded from the prefix', async () => {
    const user = setup();
    const bulk = vi.spyOn(bedsApi, 'createBedsBulk').mockResolvedValue({ data: [] });
    await user.click(await screen.findByRole('button', { name: 'Add beds to Room 101' }));
    const count = screen.getByLabelText(/How many/);
    await user.clear(count);
    await user.type(count, '4');
    const prefix = screen.getByLabelText(/Code prefix/);
    await user.clear(prefix);
    await user.type(prefix, '101');
    expect(screen.getByText(/New codes/)).toHaveTextContent('101-A, 101-B, 101-C, 101-D');
    await user.click(screen.getByRole('button', { name: 'Add 4 beds' }));
    expect(bulk).toHaveBeenCalledWith({ roomId: 'room-1', count: 4, prefix: '101', bedType: 'GENERAL' }, expect.any(String));
  });

  it('sends the daily rate as whole paise and refuses a rate that is not money', async () => {
    const user = setup();
    const create = vi.spyOn(bedsApi, 'createTariff').mockResolvedValue({ data: mockTariffSummary });
    await user.click(await screen.findByRole('button', { name: /Set bed tariff/ }));
    await user.selectOptions(screen.getByLabelText(/Bed type/), 'ICU');
    const rate = screen.getByLabelText(/Per day/);
    await user.clear(rate);
    await user.type(rate, '12.3.4');
    await user.click(screen.getByRole('button', { name: 'Save tariff' }));
    expect(await screen.findByText(/Enter the daily rate in rupees/)).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();

    await user.clear(rate);
    await user.type(rate, '1234.57');
    await user.click(screen.getByRole('button', { name: 'Save tariff' }));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ bedType: 'ICU', dailyRateMinor: 123457, taxPercent: 5 }));
  });
});
