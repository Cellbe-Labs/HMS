"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowLeft, ArrowUp, BedDouble, Building2, DoorOpen, Pencil, Plus } from "lucide-react";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { DataTable } from "@/shared/components/data-table";
import { DatePicker } from "@/shared/components/date-picker";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { ContentSkeleton } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { formatDay, formatMoney, parseMoneyToMinor, todayIn } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import {
  useBeds,
  useCreateBedsBulk,
  useCreateFloor,
  useCreateRoom,
  useCreateTariff,
  useCreateWard,
  useFloors,
  useTariffs,
  useUpdateBed,
  useUpdateFloor,
  useUpdateRoom,
  useUpdateWard,
  useWards,
} from "../hooks/use-beds";
import {
  BED_TYPE_LABELS,
  BED_TYPES,
  type BedFloor,
  type BedSummary,
  type BedTariffSummary,
  type BedType,
  type RoomSummary,
  type WardGender,
  type WardSummary,
} from "../types";

const WARD_GENDER_LABELS: Record<WardGender | "", string> = { "": "Anyone", MALE: "Men only", FEMALE: "Women only" };
const NO_FLOOR = "";

type Open =
  | { kind: "floor"; floor?: BedFloor }
  | { kind: "ward"; floorId: string; ward?: WardSummary }
  | { kind: "room"; ward: WardSummary; room?: RoomSummary }
  | { kind: "beds"; room: RoomSummary }
  | { kind: "tariff" }
  | null;

const onChange =
  <T,>(set: (fn: (v: T) => T) => void, key: keyof T) =>
  (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    set((v) => ({ ...v, [key]: e.target.value }));

// ---- Dialogs ----

function FloorDialog({ floor, onClose }: { floor?: BedFloor; onClose: () => void }) {
  const create = useCreateFloor();
  const update = useUpdateFloor();
  const [name, setName] = useState(floor?.name ?? "");
  const m = floor ? update : create;
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const done = () => {
      toast(floor ? "Floor renamed" : "Floor added");
      onClose();
    };
    if (floor) update.mutate({ id: floor.id, input: { version: floor.version, name: name.trim() } }, { onSuccess: done });
    else create.mutate({ name: name.trim() }, { onSuccess: done });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={floor ? `Rename ${floor.name}` : "Add floor"}
      description="A floor of the building. New floors go after the last one; reorder them with the arrows."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="floor-form" disabled={m.isPending || !name.trim()}>
            {m.isPending ? "Saving…" : floor ? "Save floor" : "Add floor"}
          </Button>
        </>
      }
    >
      <form id="floor-form" onSubmit={save} className="flex flex-col gap-4">
        {m.error && (
          <Alert tone="critical" title="Floor not saved">
            {m.error.message}
          </Alert>
        )}
        <Field label="Floor name" htmlFor="floor-name" required hint="As staff say it, for example Ground floor or 1st floor.">
          <Input id="floor-name" maxLength={50} value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}

function WardDialog({ floorId, ward, floors, onClose }: { floorId: string; ward?: WardSummary; floors: BedFloor[]; onClose: () => void }) {
  const create = useCreateWard();
  const update = useUpdateWard();
  const m = ward ? update : create;
  const [form, setForm] = useState({
    name: ward?.name ?? "",
    code: ward?.code ?? "",
    floorId: ward ? (ward.floorId ?? NO_FLOOR) : floorId,
    description: ward?.description ?? "",
    gender: (ward?.gender ?? "") as WardGender | "",
  });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const done = () => {
      toast(ward ? "Ward saved" : "Ward added");
      onClose();
    };
    const common = { name: form.name.trim(), floorId: form.floorId || null, description: form.description.trim() || null, gender: form.gender || null };
    if (ward) update.mutate({ id: ward.id, input: common }, { onSuccess: done });
    else create.mutate({ ...common, code: form.code.trim().toUpperCase() }, { onSuccess: done });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={ward ? `Edit ${ward.name}` : "Add ward"}
      description="A ward is a nursing unit on a floor. It holds rooms, and rooms hold beds."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="ward-form" disabled={m.isPending}>
            {m.isPending ? "Saving…" : ward ? "Save ward" : "Add ward"}
          </Button>
        </>
      }
    >
      <form id="ward-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        {m.error && (
          <div className="sm:col-span-2">
            <Alert tone="critical" title="Ward not saved">
              {m.error.message}
            </Alert>
          </div>
        )}
        <Field label="Ward name" required htmlFor="ward-name">
          <Input id="ward-name" maxLength={100} required value={form.name} onChange={onChange(setForm, "name")} placeholder="For example Female surgical ward" />
        </Field>
        <Field label="Code" required hint="Short and unique, for example FSW." htmlFor="ward-code">
          <Input
            id="ward-code"
            maxLength={20}
            required
            disabled={Boolean(ward)}
            value={form.code}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setForm((v) => ({ ...v, code: e.target.value.toUpperCase() }))}
          />
        </Field>
        <Field label="Floor" htmlFor="ward-floor">
          <Select id="ward-floor" value={form.floorId} onChange={onChange(setForm, "floorId")}>
            <option value={NO_FLOOR}>No floor set</option>
            {floors
              .filter((f) => f.isActive || f.id === form.floorId)
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Takes" htmlFor="ward-gender" hint="A ward for one gender refuses admissions of the other.">
          <Select id="ward-gender" value={form.gender} onChange={onChange(setForm, "gender")}>
            {Object.entries(WARD_GENDER_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Description (optional)" htmlFor="ward-desc" className="sm:col-span-2">
          <Input id="ward-desc" maxLength={500} value={form.description} onChange={onChange(setForm, "description")} placeholder="For example Nursing station by the lift" />
        </Field>
      </form>
    </Dialog>
  );
}

function RoomDialog({ ward, room, onClose }: { ward: WardSummary; room?: RoomSummary; onClose: () => void }) {
  const create = useCreateRoom();
  const update = useUpdateRoom();
  const bulk = useCreateBedsBulk();
  const m = room ? update : create;
  const [form, setForm] = useState({ name: room?.name ?? "", code: room?.code ?? "", roomType: room?.roomType ?? "", beds: "0", bedType: "GENERAL" as BedType });
  const count = Number(form.beds);
  const badCount = !/^\d{1,2}$/.test(form.beds) || count > 26;
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (room) {
      update.mutate({ id: room.id, input: { name: form.name.trim(), roomType: form.roomType.trim() || null } }, { onSuccess: () => (toast("Room saved"), onClose()) });
      return;
    }
    if (badCount) return;
    const code = form.code.trim().toUpperCase();
    create.mutate(
      { wardId: ward.id, name: form.name.trim(), code, roomType: form.roomType.trim() || null },
      {
        onSuccess: (res) => {
          if (count === 0) {
            toast("Room added");
            onClose();
            return;
          }
          bulk.mutate(
            { roomId: res.data.id, count, prefix: code, bedType: form.bedType },
            { onSuccess: (b) => (toast(`Room added with ${b.data.length} beds`), onClose()) },
          );
        },
      },
    );
  };
  const error = m.error ?? bulk.error;
  return (
    <Dialog
      open
      onClose={onClose}
      title={room ? `Edit ${room.name}` : `Add room to ${ward.name}`}
      description={room ? "Rename the room or change its kind." : "Its beds can be added now, coded from the room code: 101-A, 101-B…"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="room-form" disabled={m.isPending || bulk.isPending}>
            {m.isPending || bulk.isPending ? "Saving…" : room ? "Save room" : "Add room"}
          </Button>
        </>
      }
    >
      <form id="room-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        {error && (
          <div className="sm:col-span-2">
            <Alert tone="critical" title="Room not saved">
              {error.message}
            </Alert>
          </div>
        )}
        <Field label="Room name" required htmlFor="room-name">
          <Input id="room-name" maxLength={100} required value={form.name} onChange={onChange(setForm, "name")} placeholder="For example Room 101" />
        </Field>
        <Field label="Room number" required htmlFor="room-code" hint="Bed codes start with it.">
          <Input
            id="room-code"
            maxLength={15}
            required
            disabled={Boolean(room)}
            value={form.code}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setForm((v) => ({ ...v, code: e.target.value.toUpperCase() }))}
            placeholder="101"
          />
        </Field>
        <Field label="Kind of room (optional)" htmlFor="room-type" className="sm:col-span-2">
          <Input id="room-type" maxLength={50} value={form.roomType} onChange={onChange(setForm, "roomType")} placeholder="For example General, Deluxe, Isolation" />
        </Field>
        {!room && (
          <>
            <Field label="Beds in the room" htmlFor="room-beds" error={badCount ? "Enter 0 to 26 beds" : undefined}>
              <Input id="room-beds" inputMode="numeric" value={form.beds} onChange={onChange(setForm, "beds")} />
            </Field>
            <Field label="Bed type" htmlFor="room-bed-type" hint="Sets the daily charge.">
              <Select id="room-bed-type" value={form.bedType} onChange={onChange(setForm, "bedType")}>
                {BED_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {BED_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        )}
      </form>
    </Dialog>
  );
}

function BedsDialog({ room, onClose }: { room: RoomSummary; onClose: () => void }) {
  const bulk = useCreateBedsBulk();
  const [form, setForm] = useState({ count: "1", prefix: room.code, bedType: "GENERAL" as BedType });
  const count = Number(form.count);
  const bad = !/^\d{1,2}$/.test(form.count) || count < 1 || count > 26;
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (bad || !form.prefix.trim()) return;
    bulk.mutate(
      { roomId: room.id, count, prefix: form.prefix.trim().toUpperCase(), bedType: form.bedType },
      { onSuccess: (res) => (toast(`Added ${res.data.map((b) => b.code).join(", ")}`), onClose()) },
    );
  };
  const preview = bad ? "" : Array.from({ length: Math.min(count, 4) }, (_, i) => `${form.prefix.toUpperCase()}-${String.fromCharCode(65 + i)}`).join(", ") + (count > 4 ? "…" : "");
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Add beds to ${room.name}`}
      description="Beds are coded from the prefix, A, B, C… Codes already used are skipped."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="beds-form" disabled={bulk.isPending || bad}>
            {bulk.isPending ? "Adding…" : bad ? "Add beds" : `Add ${count} ${count === 1 ? "bed" : "beds"}`}
          </Button>
        </>
      }
    >
      <form id="beds-form" onSubmit={save} className="grid gap-4 sm:grid-cols-3">
        {bulk.error && (
          <div className="sm:col-span-3">
            <Alert tone="critical" title="Beds not added">
              {bulk.error.message}
            </Alert>
          </div>
        )}
        <Field label="How many" htmlFor="beds-count" required error={bad ? "Enter 1 to 26" : undefined}>
          <Input id="beds-count" inputMode="numeric" value={form.count} onChange={onChange(setForm, "count")} />
        </Field>
        <Field label="Code prefix" htmlFor="beds-prefix" required>
          <Input
            id="beds-prefix"
            maxLength={15}
            value={form.prefix}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setForm((v) => ({ ...v, prefix: e.target.value.toUpperCase() }))}
          />
        </Field>
        <Field label="Bed type" htmlFor="beds-type">
          <Select id="beds-type" value={form.bedType} onChange={onChange(setForm, "bedType")}>
            {BED_TYPES.map((t) => (
              <option key={t} value={t}>
                {BED_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        {preview && (
          <p className="text-label text-ink-muted sm:col-span-3">
            New codes: <span className="font-mono text-ink">{preview}</span>
          </p>
        )}
      </form>
    </Dialog>
  );
}

function TariffDialog({ onClose }: { onClose: () => void }) {
  const { timezone } = useSessionInfo().hospital;
  const create = useCreateTariff();
  const [form, setForm] = useState({ bedType: "GENERAL" as BedType, dailyRate: "1500", taxPercent: "5", effectiveFrom: todayIn(timezone) });
  const [error, setError] = useState<string | null>(null);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    // Rupees typed by staff become whole paise, never a float times 100.
    const dailyRateMinor = parseMoneyToMinor(form.dailyRate);
    const tax = form.taxPercent.trim();
    const taxPercent = /^\d{1,2}$/.test(tax) ? Number(tax) : null;
    if (dailyRateMinor === null) return setError("Enter the daily rate in rupees, for example 1500 or 1500.50.");
    if (taxPercent === null || taxPercent > 28) return setError("Enter GST as a whole percent from 0 to 28.");
    setError(null);
    create.mutate({ bedType: form.bedType, dailyRateMinor, taxPercent, effectiveFrom: form.effectiveFrom }, { onSuccess: () => (toast("Tariff saved"), onClose()) });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Set bed tariff"
      description="The charge per day for this bed type, from the date you choose. Bills already made keep their old rate."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="tariff-form" disabled={create.isPending}>
            {create.isPending ? "Saving…" : "Save tariff"}
          </Button>
        </>
      }
    >
      <form id="tariff-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        {(error || create.error) && (
          <div className="sm:col-span-2">
            <Alert tone="critical" title="Tariff not saved">
              {error ?? create.error?.message}
            </Alert>
          </div>
        )}
        <Field label="Bed type" required htmlFor="tariff-type" className="sm:col-span-2">
          <Select id="tariff-type" value={form.bedType} onChange={onChange(setForm, "bedType")}>
            {BED_TYPES.map((type) => (
              <option key={type} value={type}>
                {BED_TYPE_LABELS[type]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Per day (₹)" required htmlFor="tariff-rate">
          <Input id="tariff-rate" inputMode="decimal" required value={form.dailyRate} onChange={onChange(setForm, "dailyRate")} />
        </Field>
        <Field label="GST (%)" required htmlFor="tariff-tax">
          <Input id="tariff-tax" inputMode="numeric" required value={form.taxPercent} onChange={onChange(setForm, "taxPercent")} />
        </Field>
        <Field label="From" required htmlFor="tariff-date">
          <DatePicker id="tariff-date" required value={form.effectiveFrom} onChange={onChange(setForm, "effectiveFrom")} />
        </Field>
      </form>
    </Dialog>
  );
}

// ---- Page ----

export function BedSetupPage() {
  const floorsQuery = useFloors();
  const wardsQuery = useWards();
  const bedsQuery = useBeds();
  const tariffsQuery = useTariffs();
  const updateFloor = useUpdateFloor();
  const updateWard = useUpdateWard();
  const updateRoom = useUpdateRoom();
  const updateBed = useUpdateBed();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);

  const floors = floorsQuery.data?.data ?? [];
  const wards = wardsQuery.data?.data ?? [];
  const beds = bedsQuery.data?.data ?? [];
  const tariffs = tariffsQuery.data?.data ?? [];
  const bedsIn = (roomId: string) => beds.filter((b) => b.roomId === roomId);

  // Swap a floor with its neighbour in building order. Orders are rewritten 0, 1, 2… so they stay distinct.
  const move = (index: number, by: -1 | 1) => {
    const list = [...floors];
    const other = index + by;
    if (other < 0 || other >= list.length) return;
    [list[index], list[other]] = [list[other]!, list[index]!];
    list.forEach((f, i) => {
      if (f.sortOrder !== i) updateFloor.mutate({ id: f.id, input: { version: f.version, sortOrder: i } });
    });
  };

  const groups: { key: string; floor?: BedFloor; wards: WardSummary[] }[] = ([
    ...floors.map((f) => ({ key: f.id, floor: f, wards: wards.filter((w) => w.floorId === f.id) })),
    { key: NO_FLOOR, floor: undefined, wards: wards.filter((w) => !w.floorId) },
  ] as { key: string; floor?: BedFloor; wards: WardSummary[] }[]).filter((g) => g.floor || g.wards.length > 0);

  const loading = floorsQuery.isPending || wardsQuery.isPending;
  const loadError = floorsQuery.error ?? wardsQuery.error;
  const actionError = updateFloor.error ?? updateWard.error ?? updateRoom.error ?? updateBed.error;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/beds" className={buttonClass("ghost", "sm")}>
          <ArrowLeft size={16} aria-hidden />
          Back to the bed board
        </Link>
      </div>
      <PageHeader
        title="Floors, rooms and beds"
        description="The building as the bed board and admission desk see it: floors, the wards and rooms on each, and the beds in each room."
        actions={
          <Button onClick={() => setOpen({ kind: "floor" })}>
            <Plus size={16} aria-hidden />
            Add floor
          </Button>
        }
      />

      {actionError && (
        <Alert tone="critical" title="Not saved">
          {actionError.message}
        </Alert>
      )}

      <Card title="1. Floors" description="In building order, lowest first. A switched-off floor stays on old records but takes no new wards.">
        {loading ? (
          <ContentSkeleton />
        ) : loadError ? (
          <Alert tone="critical" title="Setup could not load">
            {loadError.message}
          </Alert>
        ) : floors.length === 0 ? (
          <p className="text-ink-muted">No floors yet. Add the first floor, for example Ground floor.</p>
        ) : (
          <ul aria-label="Floors" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {floors.map((f, i) => (
              <li key={f.id} className={`flex flex-col gap-2 rounded-md border p-3 ${f.isActive ? "border-border-strong bg-surface" : "border-border bg-surface-sunken"}`}>
                <div className="flex items-start justify-between gap-2">
                  <span className="flex items-center gap-2 font-medium">
                    <Building2 size={20} aria-hidden className="text-primary" />
                    {f.name}
                  </span>
                  <StatusPill tone={f.isActive ? "success" : "neutral"}>{f.isActive ? "In use" : "Switched off"}</StatusPill>
                </div>
                <span className="text-caption text-ink-muted">
                  {f.wardCount} {f.wardCount === 1 ? "ward" : "wards"}
                </span>
                <div className="flex flex-wrap gap-1">
                  <Button variant="ghost" size="sm" aria-label={`Move ${f.name} earlier`} disabled={i === 0 || updateFloor.isPending} onClick={() => move(i, -1)}>
                    <ArrowUp size={16} aria-hidden />
                  </Button>
                  <Button variant="ghost" size="sm" aria-label={`Move ${f.name} later`} disabled={i === floors.length - 1 || updateFloor.isPending} onClick={() => move(i, 1)}>
                    <ArrowDown size={16} aria-hidden />
                  </Button>
                  <Button variant="ghost" size="sm" aria-label={`Rename ${f.name}`} onClick={() => setOpen({ kind: "floor", floor: f })}>
                    <Pencil size={16} aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={updateFloor.isPending}
                    onClick={() =>
                      updateFloor.mutate(
                        { id: f.id, input: { version: f.version, isActive: !f.isActive } },
                        { onSuccess: () => toast(`${f.name} ${f.isActive ? "switched off" : "switched on"}`) },
                      )
                    }
                  >
                    {f.isActive ? "Switch off" : "Switch on"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="2. Wards and rooms on each floor" description="A ward is a nursing unit; its rooms hold the beds. A room's beds are added in one go.">
        {loading ? (
          <ContentSkeleton />
        ) : groups.length === 0 ? (
          <p className="text-ink-muted">Add a floor first, then its wards.</p>
        ) : (
          <div className="flex flex-col gap-6">
            {groups.map((g) => (
              <section key={g.key || "none"} aria-label={g.floor?.name ?? "No floor set"} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                  <h3 className="flex items-center gap-2 font-semibold">
                    <Building2 size={20} aria-hidden className="text-ink-muted" />
                    {g.floor?.name ?? "No floor set"}
                  </h3>
                  {g.floor?.isActive && (
                    <Button variant="secondary" size="sm" onClick={() => setOpen({ kind: "ward", floorId: g.floor!.id })}>
                      <Plus size={16} aria-hidden />
                      Add ward on {g.floor.name}
                    </Button>
                  )}
                </div>
                {g.wards.length === 0 && <p className="text-label text-ink-muted">No ward on this floor yet.</p>}
                {g.wards.map((w) => (
                  <div key={w.id} className="flex flex-col gap-3 rounded-md border border-border p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium">
                          {w.name} <span className="font-mono text-label text-ink-muted">{w.code}</span>
                        </p>
                        <p className="text-caption text-ink-muted">
                          {WARD_GENDER_LABELS[w.gender ?? ""]} · {w.roomCount} rooms · {w.bedCount} beds{w.description ? ` · ${w.description}` : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {!w.isActive && <StatusPill tone="neutral">Switched off</StatusPill>}
                        <Button variant="ghost" size="sm" onClick={() => setOpen({ kind: "ward", floorId: w.floorId ?? NO_FLOOR, ward: w })}>
                          Edit ward
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={updateWard.isPending}
                          onClick={() => updateWard.mutate({ id: w.id, input: { isActive: !w.isActive } }, { onSuccess: () => toast(`${w.name} ${w.isActive ? "switched off" : "switched on"}`) })}
                        >
                          {w.isActive ? "Switch off" : "Switch on"}
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => setOpen({ kind: "room", ward: w })}>
                          <Plus size={16} aria-hidden />
                          Add room
                        </Button>
                      </div>
                    </div>
                    {w.rooms.length > 0 && (
                      <ul aria-label={`Rooms in ${w.name}`} className="grid grid-cols-1 gap-2 md:grid-cols-2">
                        {w.rooms.map((r) => (
                          <RoomRow
                            key={r.id}
                            room={r}
                            beds={bedsIn(r.id)}
                            busy={updateRoom.isPending || updateBed.isPending}
                            onEdit={() => setOpen({ kind: "room", ward: w, room: r })}
                            onAddBeds={() => setOpen({ kind: "beds", room: r })}
                            onToggle={() => updateRoom.mutate({ id: r.id, input: { isActive: !r.isActive } }, { onSuccess: () => toast(`${r.name} ${r.isActive ? "switched off" : "switched on"}`) })}
                            onToggleBed={(b) =>
                              updateBed.mutate({ id: b.id, input: { isActive: !b.isActive } }, { onSuccess: () => toast(`Bed ${b.code} ${b.isActive ? "taken out of use" : "back in use"}`) })
                            }
                          />
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </section>
            ))}
          </div>
        )}
      </Card>

      <Card
        title="3. Daily bed charges"
        description="Added to an inpatient's running bill for each midnight in a bed of that type."
        action={
          <Button variant="secondary" size="sm" onClick={() => setOpen({ kind: "tariff" })}>
            <Plus size={16} aria-hidden />
            Set bed tariff
          </Button>
        }
      >
        <DataTable<BedTariffSummary>
          rows={tariffs}
          rowKey={(r) => r.id}
          loading={tariffsQuery.isPending}
          emptyMessage="No bed tariffs yet."
          columns={[
            { key: "bedType", header: "Bed type", cell: (row) => <span className="font-medium text-ink">{BED_TYPE_LABELS[row.bedType]}</span> },
            { key: "dailyRate", header: "Per day", cell: (row) => <span className="font-mono font-medium">{formatMoney(row.dailyRateMinor)}</span> },
            { key: "taxPercent", header: "GST %", cell: (row) => <span className="font-mono">{row.taxPercent}%</span> },
            { key: "effectiveFrom", header: "From", cell: (row) => <span className="font-mono text-ink-muted">{formatDay(row.effectiveFrom)}</span> },
            {
              key: "status",
              header: "Status",
              cell: (row) => (row.effectiveTo ? <StatusPill tone="neutral">Ended {formatDay(row.effectiveTo)}</StatusPill> : <StatusPill tone="success">In use</StatusPill>),
            },
          ]}
        />
      </Card>

      {open?.kind === "floor" && <FloorDialog floor={open.floor} onClose={close} />}
      {open?.kind === "ward" && <WardDialog floorId={open.floorId} ward={open.ward} floors={floors} onClose={close} />}
      {open?.kind === "room" && <RoomDialog ward={open.ward} room={open.room} onClose={close} />}
      {open?.kind === "beds" && <BedsDialog room={open.room} onClose={close} />}
      {open?.kind === "tariff" && <TariffDialog onClose={close} />}
    </div>
  );
}

function RoomRow({
  room,
  beds,
  busy,
  onEdit,
  onAddBeds,
  onToggle,
  onToggleBed,
}: {
  room: RoomSummary;
  beds: BedSummary[];
  busy: boolean;
  onEdit: () => void;
  onAddBeds: () => void;
  onToggle: () => void;
  onToggleBed: (b: BedSummary) => void;
}) {
  return (
    <li className={`flex flex-col gap-2 rounded-sm border p-3 ${room.isActive ? "border-border bg-surface" : "border-border bg-surface-sunken"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-medium">
          <DoorOpen size={20} aria-hidden className="text-ink-muted" />
          {room.name}
          {room.roomType && <span className="text-caption text-ink-muted">{room.roomType}</span>}
          {!room.isActive && <StatusPill tone="neutral">Switched off</StatusPill>}
        </span>
        <div className="flex flex-wrap gap-1">
          <Button variant="ghost" size="sm" aria-label={`Edit ${room.name}`} onClick={onEdit}>
            <Pencil size={16} aria-hidden />
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onToggle} aria-label={`${room.isActive ? "Switch off" : "Switch on"} ${room.name}`}>
            {room.isActive ? "Switch off" : "Switch on"}
          </Button>
          {room.isActive && (
            <Button variant="secondary" size="sm" onClick={onAddBeds} aria-label={`Add beds to ${room.name}`}>
              <BedDouble size={16} aria-hidden />
              Add beds
            </Button>
          )}
        </div>
      </div>
      {beds.length === 0 ? (
        <p className="text-caption text-ink-muted">No beds yet.</p>
      ) : (
        <ul aria-label={`Beds in ${room.name}`} className="flex flex-wrap gap-1.5">
          {beds.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                disabled={busy || (b.isActive && b.status === "OCCUPIED")}
                onClick={() => onToggleBed(b)}
                title={b.isActive ? (b.status === "OCCUPIED" ? "A patient is in this bed" : "Take out of use") : "Put back in use"}
                aria-label={`Bed ${b.code}, ${BED_TYPE_LABELS[b.bedType]}, ${b.isActive ? "in use" : "out of use"}. ${b.isActive ? "Take out of use" : "Put back in use"}`}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-sm border px-2 py-1 font-mono text-label disabled:cursor-not-allowed ${
                  b.isActive ? "border-border-strong bg-surface text-ink hover:border-primary" : "border-border bg-surface-sunken text-ink-muted line-through"
                }`}
              >
                {b.code}
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
