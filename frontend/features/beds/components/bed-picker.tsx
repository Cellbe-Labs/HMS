'use client';

import { BedDouble, Building2, ChevronRight, DoorOpen } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Skeleton } from '@/shared/components/skeleton';
import { StatusPill } from '@/shared/components/status-pill';
import { useBeds, useFloors } from '../hooks/use-beds';
import { BED_STATUS_INFO, BED_TYPE_LABELS, bedSuits, type BedFloor, type BedSummary } from '../types';

const NO_FLOOR = 'none';
const NO_FLOOR_NAME = 'No floor set';

// A bed's floor: its ward's floor record, else the ward's old text floor, else "No floor set".
export const floorKeyOf = (b: BedSummary) => b.wardFloorId ?? (b.wardFloor?.trim() ? `text:${b.wardFloor.trim()}` : NO_FLOOR);

export interface FloorGroup {
  key: string;
  name: string;
  beds: BedSummary[];
}

// Floors in building order (the admin's order), with every bed on them. Floors without beds are
// listed too when they are set up and switched on, so the grid shows the whole building.
export function groupByFloor(beds: BedSummary[], floors: BedFloor[] = []): FloorGroup[] {
  const groups = new Map<string, FloorGroup>();
  for (const f of floors) if (f.isActive) groups.set(f.id, { key: f.id, name: f.name, beds: [] });
  for (const b of beds) {
    const key = floorKeyOf(b);
    if (!groups.has(key)) groups.set(key, { key, name: key === NO_FLOOR ? NO_FLOOR_NAME : (floors.find((f) => f.id === key)?.name ?? b.wardFloor ?? NO_FLOOR_NAME), beds: [] });
    groups.get(key)!.beds.push(b);
  }
  return [...groups.values()].sort((a, b) => {
    if (a.key === NO_FLOOR) return 1;
    if (b.key === NO_FLOOR) return -1;
    return compareFloorNames(a.name, b.name);
  });
}

const FLOOR_WORDS: Record<string, number> = { basement: -1, ground: 0, first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };

// Building order: Basement, Ground, First...Fifth ("1st floor" too). Names not recognised come last.
export function floorRank(name: string): number | null {
  const word = name.trim().toLowerCase().replace(/\s*floor$/, '');
  if (word in FLOOR_WORDS) return FLOOR_WORDS[word]!;
  const digits = /^(\d+)(st|nd|rd|th)?$/.exec(word);
  return digits ? Number(digits[1]) : null;
}

export function compareFloorNames(a: string, b: string): number {
  const ra = floorRank(a);
  const rb = floorRank(b);
  if (ra !== null && rb !== null) return ra - rb;
  if (ra !== null) return -1;
  if (rb !== null) return 1;
  return a.localeCompare(b, undefined, { numeric: true });
}

export type BedPickerStage = 'floor' | 'room' | 'bed';

interface BedPickerProps {
  label: string;
  value: string;
  onChange: (bedId: string) => void;
  // The patient's gender: beds in a ward kept for the other gender cannot be chosen.
  gender?: string | null;
  error?: string;
  required?: boolean;
  // Told which step the desk is on (floor, room, bed), for a step list around the picker.
  onStageChange?: (stage: BedPickerStage) => void;
}

const tile = 'flex min-h-20 flex-col items-start gap-1 rounded-md border p-3 text-left transition-colors';
const live = 'cursor-pointer border-border-strong bg-surface hover:border-primary hover:bg-primary-soft';
const dead = 'cursor-not-allowed border-border bg-surface-sunken text-ink-muted';

// Fill bar for a tile: how many of its beds are free. The word next to it carries the meaning.
function FreeBar({ free, total }: { free: number; total: number }) {
  const pct = total === 0 ? 0 : Math.round((free / total) * 100);
  return (
    <span aria-hidden className="mt-1 block h-1.5 w-full overflow-hidden rounded-pill bg-surface-sunken">
      <span className="block h-full rounded-pill bg-success" style={{ width: `${pct}%` }} />
    </span>
  );
}

// Choose a bed like a seat map: floor (a calendar-like grid of the building's floors), then room,
// then a free bed in it. Busy beds stay visible with their status word but cannot be chosen.
export function BedPicker({ label, value, onChange, gender, error, required, onStageChange }: BedPickerProps) {
  // One call for the whole branch, the same list the bed board reads (not paginated).
  const beds = useBeds();
  const floorsQuery = useFloors();
  const all = (beds.data?.data ?? []).filter((b) => b.isActive);
  const canTake = (b: BedSummary) => b.status === 'FREE' && bedSuits(b, gender);
  const chosen = all.find((b) => b.id === value);

  // A bed that stopped fitting (the patient changed, the bed was taken) is dropped, not kept silently.
  const chosenFits = chosen ? canTake(chosen) : false;
  useEffect(() => {
    if (value && beds.data && !chosenFits) onChange('');
  }, [value, beds.data, chosenFits, onChange]);

  const floors = groupByFloor(all, floorsQuery.data?.data).filter((f) => f.beds.length > 0 || f.key !== NO_FLOOR);
  const withBeds = floors.filter((f) => f.beds.length > 0);
  const [pickedFloor, setFloor] = useState<string | null>(null);
  const [pickedRoom, setRoom] = useState<string | null>(null);
  // A bed chosen before the picker opened (from the bed board) opens on its room.
  const floor = withBeds.length === 1 ? withBeds[0]!.key : (pickedFloor ?? (chosen ? floorKeyOf(chosen) : null));
  const room = floor ? (pickedRoom ?? (chosen && floorKeyOf(chosen) === floor ? chosen.roomId : null)) : null;
  const stage: BedPickerStage = !floor ? 'floor' : !room ? 'room' : 'bed';
  useEffect(() => {
    onStageChange?.(stage);
  }, [stage, onStageChange]);

  const freeCount = (list: BedSummary[]) => list.filter(canTake).length;
  const floorGroup = floors.find((f) => f.key === floor);
  const onFloor = floorGroup?.beds ?? [];
  const rooms = [...new Map(onFloor.map((b) => [b.roomId, b])).values()];
  const wards = [...new Map(rooms.map((r) => [r.wardId, r.wardName])).entries()];
  const inRoom = onFloor.filter((b) => b.roomId === room);
  const roomName = inRoom[0] ? `${inRoom[0].roomName}, ${inRoom[0].wardName}` : '';

  const chooseFloor = (f: string | null) => {
    setFloor(f);
    setRoom(null);
  };

  return (
    <fieldset className="flex flex-col gap-3" aria-invalid={error ? true : undefined} aria-describedby={error ? 'bed-picker-error' : undefined}>
      <legend className="mb-1 text-label font-medium text-ink">
        {label}
        {required && <span className="text-critical"> *</span>}
      </legend>

      {beds.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : beds.error ? (
        <p className="text-caption text-critical">The beds could not load.</p>
      ) : all.length === 0 ? (
        <p className="text-caption text-ink-muted">No bed is set up yet. Add floors, wards and beds in Bed setup.</p>
      ) : (
        <>
          <nav aria-label="Bed steps" className="flex flex-wrap items-center gap-1 text-label">
            {withBeds.length > 1 ? (
              <button type="button" className="cursor-pointer text-primary underline-offset-2 hover:underline" onClick={() => chooseFloor(null)}>
                All floors
              </button>
            ) : (
              <span className="text-ink-muted">{floorGroup?.name}</span>
            )}
            {floor && withBeds.length > 1 && (
              <>
                <ChevronRight aria-hidden size={16} className="text-ink-muted" />
                <button type="button" className="cursor-pointer text-primary underline-offset-2 hover:underline" onClick={() => setRoom(null)}>
                  {floorGroup?.name}
                </button>
              </>
            )}
            {room && (
              <>
                <ChevronRight aria-hidden size={16} className="text-ink-muted" />
                <span className="text-ink-muted">{roomName}</span>
              </>
            )}
          </nav>

          {!floor ? (
            <div role="group" aria-label="Floor" className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
              {floors.map((f) => {
                const free = freeCount(f.beds);
                const empty = f.beds.length === 0;
                return (
                  <button
                    key={f.key}
                    type="button"
                    disabled={empty}
                    className={`${tile} ${empty ? dead : live}`}
                    onClick={() => chooseFloor(f.key)}
                  >
                    <Building2 aria-hidden size={20} className={empty ? 'text-ink-muted' : 'text-primary'} />
                    <span className="font-medium">{f.name}</span>
                    <span className="text-caption text-ink-muted">
                      {empty ? 'No beds set up' : free === 0 ? 'No free bed' : `${free} free`}
                    </span>
                    {!empty && <FreeBar free={free} total={f.beds.length} />}
                  </button>
                );
              })}
            </div>
          ) : !room ? (
            <div className="flex flex-col gap-3">
              {wards.map(([wardId, wardName]) => (
                <div key={wardId} role="group" aria-label={wardName} className="flex flex-col gap-2">
                  <p className="text-label font-medium text-ink-muted">{wardName}</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {rooms
                      .filter((r) => r.wardId === wardId)
                      .map((r) => {
                        const roomBeds = onFloor.filter((b) => b.roomId === r.roomId);
                        const free = freeCount(roomBeds);
                        const types = [...new Set(roomBeds.map((b) => BED_TYPE_LABELS[b.bedType]))].join(', ');
                        return (
                          <button key={r.roomId} type="button" className={`${tile} ${live}`} onClick={() => setRoom(r.roomId)}>
                            <DoorOpen aria-hidden size={20} className="text-primary" />
                            <span className="font-medium">{r.roomName}</span>
                            <span className="text-caption text-ink-muted">{free === 0 ? 'No free bed' : `${free} of ${roomBeds.length} free`}</span>
                            <span className="text-caption text-ink-muted">{types}</span>
                            <FreeBar free={free} total={roomBeds.length} />
                          </button>
                        );
                      })}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div role="radiogroup" aria-label={`Beds in ${roomName}`} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {inRoom.map((b) => {
                const ok = canTake(b);
                const selected = b.id === value;
                const status = ok || b.status !== 'FREE' ? BED_STATUS_INFO[b.status] : { label: 'Other gender ward', tone: 'neutral' as const };
                return (
                  <button
                    key={b.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={!ok}
                    onClick={() => onChange(b.id)}
                    className={`${tile} ${ok ? live : dead} ${selected ? 'border-2 border-primary bg-primary-soft' : ''}`}
                  >
                    <BedDouble aria-hidden size={20} className={ok ? 'text-primary' : 'text-ink-muted'} />
                    <span className="font-mono font-medium">{b.code}</span>
                    <StatusPill tone={selected ? 'primary' : status.tone}>{selected ? 'Chosen' : status.label}</StatusPill>
                    <span className="text-caption">{BED_TYPE_LABELS[b.bedType]}</span>
                  </button>
                );
              })}
            </div>
          )}

          {chosen && chosenFits && (
            <p className="text-label">
              Chosen bed <span className="font-mono font-medium">{chosen.code}</span>, {chosen.roomName}, {chosen.wardName} (
              {floors.find((f) => f.key === floorKeyOf(chosen))?.name ?? NO_FLOOR_NAME})
            </p>
          )}
        </>
      )}
      {error && (
        <p id="bed-picker-error" className="text-label font-medium text-critical">
          {error}
        </p>
      )}
    </fieldset>
  );
}
