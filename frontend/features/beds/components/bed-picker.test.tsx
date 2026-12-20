import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithApp } from '@/shared/test/render';
import { bedsApi } from '../api/beds-api';
import type { BedFloor, BedSummary } from '../types';
import { BedPicker } from './bed-picker';

const bed = (over: Partial<BedSummary>): BedSummary => ({
  id: 'b',
  code: 'B',
  bedType: 'GENERAL',
  status: 'FREE',
  wardId: 'w-gen',
  wardName: 'General ward',
  wardGender: null,
  wardFloor: '1st Floor',
  roomId: 'r-101',
  roomName: 'Room 101',
  isActive: true,
  ...over,
});

const twoFloors = [
  bed({ id: 'bed-1', code: 'G-01' }),
  bed({ id: 'bed-2', code: 'G-02', status: 'OCCUPIED' }),
  bed({ id: 'bed-3', code: 'M-01', wardId: 'w-male', wardName: 'Male ward', wardGender: 'MALE', roomId: 'r-102', roomName: 'Room 102' }),
  bed({ id: 'bed-4', code: 'ICU-01', bedType: 'ICU', wardId: 'w-icu', wardName: 'ICU', wardFloor: null, roomId: 'r-icu', roomName: 'ICU bay' }),
];

function setup(beds: BedSummary[], gender?: string, floors: BedFloor[] = []) {
  vi.spyOn(bedsApi, 'listBeds').mockResolvedValue({ data: beds });
  vi.spyOn(bedsApi, 'listFloors').mockResolvedValue({ data: floors });
  const onChange = vi.fn();
  function Host() {
    const [value, setValue] = useState('');
    return (
      <BedPicker
        label="Bed"
        value={value}
        gender={gender}
        onChange={(id) => {
          setValue(id);
          onChange(id);
        }}
      />
    );
  }
  renderWithApp(<Host />, { permissions: ['beds.read'] });
  return { user: userEvent.setup(), onChange };
}

describe('BedPicker', () => {
  it('goes floor, room, bed and returns the bed id', async () => {
    const { user, onChange } = setup(twoFloors);
    // Floors with their free counts; a ward with no floor is listed last.
    expect(await screen.findByRole('button', { name: /1st Floor.*2 free/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /No floor set/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /1st Floor/ }));
    await user.click(screen.getByRole('button', { name: /Room 101.*1 of 2 free/ }));
    await user.click(screen.getByRole('radio', { name: /G-01/ }));

    expect(onChange).toHaveBeenLastCalledWith('bed-1');
    expect(screen.getByRole('radio', { name: /G-01/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(/Chosen bed/)).toHaveTextContent('G-01');
  });

  it('shows busy and other-gender beds with a word, and does not let them be chosen', async () => {
    const { user } = setup(twoFloors, 'FEMALE');
    await user.click(await screen.findByRole('button', { name: /1st Floor/ }));
    await user.click(screen.getByRole('button', { name: /Room 101/ }));
    expect(screen.getByRole('radio', { name: /G-02.*Occupied/ })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: '1st Floor' }));
    await user.click(screen.getByRole('button', { name: /Room 102.*No free bed/ }));
    expect(screen.getByRole('radio', { name: /M-01.*Other gender ward/ })).toBeDisabled();
  });

  it('skips the floor step when there is only one floor', async () => {
    setup(twoFloors.slice(0, 3));
    expect(await screen.findByRole('button', { name: /Room 101/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /All floors/ })).not.toBeInTheDocument();
  });

  it('lists set-up floors in the admin order, with floors that have no beds greyed out', async () => {
    const floors: BedFloor[] = [
      { id: 'fl-g', name: 'Ground floor', sortOrder: 0, isActive: true, wardCount: 0, version: 1 },
      { id: 'fl-1', name: '1st floor', sortOrder: 1, isActive: true, wardCount: 1, version: 1 },
      { id: 'fl-x', name: 'Old wing', sortOrder: 2, isActive: false, wardCount: 0, version: 1 },
    ];
    const beds = [
      bed({ id: 'bed-1', code: 'A-01', wardFloorId: 'fl-1', wardFloor: '1st floor' }),
      bed({ id: 'bed-2', code: 'I-01', wardFloorId: null, wardFloor: null, roomId: 'r-i', roomName: 'ICU bay' }),
    ];
    setup(beds, undefined, floors);
    const grid = await screen.findByRole('group', { name: 'Floor' });
    const names = [...grid.querySelectorAll('button')].map((b) => b.textContent);
    expect(names).toEqual([expect.stringMatching(/^Ground floor/), expect.stringMatching(/^1st floor/), expect.stringMatching(/^No floor set/)]);
    expect(screen.getByRole('button', { name: /Ground floor.*No beds set up/ })).toBeDisabled();
  });
});
