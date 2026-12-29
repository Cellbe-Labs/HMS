"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { BedDouble, DoorOpen, RefreshCw, Settings } from "lucide-react";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { ContentSkeleton } from "@/shared/components/skeleton";
import { StatusPill, type Tone } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { toast } from "@/shared/lib/toast";
import { useBedBoardSummary, useBeds, useFloors, useUpdateBedStatus } from "../hooks/use-beds";
import { BED_STATUS_INFO, BED_TYPE_LABELS, type BedStatus, type BedSummary } from "../types";
import { groupByFloor } from "./bed-picker";

// What a tile shows: the bed's status, or "Out of use" for a bed switched off in setup.
type BoardState = BedStatus | "BLOCKED";
const STATE_INFO: Record<BoardState, { label: string; tone: Tone; hint: string }> = {
  FREE: { ...BED_STATUS_INFO.FREE, hint: "Ready for a patient" },
  OCCUPIED: { ...BED_STATUS_INFO.OCCUPIED, hint: "Patient in the bed" },
  CLEANING: { ...BED_STATUS_INFO.CLEANING, hint: "Being cleaned" },
  RESERVED: { ...BED_STATUS_INFO.RESERVED, hint: "Held for a planned admission" },
  BLOCKED: { label: "Out of use", tone: "neutral", hint: "Switched off in setup" },
};
const STATES: BoardState[] = ["FREE", "OCCUPIED", "CLEANING", "RESERVED", "BLOCKED"];
const stateOf = (b: BedSummary): BoardState => (b.isActive ? b.status : "BLOCKED");

// Tile frame per state: a coloured left edge and soft fill, the status word inside carries the meaning.
const TILE: Record<BoardState, string> = {
  FREE: "border-l-success bg-success-soft",
  OCCUPIED: "border-l-primary bg-primary-soft",
  CLEANING: "border-l-warning bg-warning-soft",
  RESERVED: "border-l-info bg-info-soft",
  BLOCKED: "border-l-border-strong bg-surface-sunken",
};

const DAY_MS = 24 * 3600_000;
const daysIn = (admittedAt: string, now: number) => Math.max(1, Math.ceil((now - new Date(admittedAt).getTime()) / DAY_MS));

interface BedBoardPageProps {
  // The admit flow, opened on a free bed (from the page: the IPD admit dialog with the bed chosen).
  renderAdmit?: (props: { bedId: string; onClose: () => void }) => ReactNode;
}

export function BedBoardPage({ renderAdmit }: BedBoardPageProps = {}) {
  const [search, setSearch] = useState("");
  const [floorFilter, setFloorFilter] = useState<string>("ALL");
  const [wardFilter, setWardFilter] = useState<string>("ALL");
  const [stateFilter, setStateFilter] = useState<BoardState | "ALL">("ALL");
  const [now] = useState(() => Date.now());

  const [activeBed, setActiveBed] = useState<BedSummary | null>(null);
  const [targetStatus, setTargetStatus] = useState<"FREE" | "RESERVED" | "CLEANING">("FREE");
  const [statusNotes, setStatusNotes] = useState("");
  const [admitBedId, setAdmitBedId] = useState<string | null>(null);

  // The whole branch in one list, so the counts stay whole while filters narrow the view.
  const { data: bedsData, isLoading, error: bedsError, refetch, isRefetching } = useBeds({ search: search.trim() || undefined });
  const floorsQuery = useFloors();
  const boardSummary = useBedBoardSummary().data?.data;
  const freeOnFloor = (key: string) => boardSummary?.floors.find((f) => f.key === key)?.free ?? 0;
  const updateStatusMutation = useUpdateBedStatus();
  // Ward and bed setup is for admins; bed status changes for nursing and housekeeping. Others see the board only.
  const canManageBeds = usePermission("beds.manage");
  const canUpdateStatus = usePermission("beds.status.update");
  const canAdmit = usePermission("ipd.admit") && Boolean(renderAdmit);

  const beds = useMemo(() => bedsData?.data ?? [], [bedsData?.data]);
  const floors = useMemo(() => groupByFloor(beds, floorsQuery.data?.data).filter((f) => f.beds.length > 0), [beds, floorsQuery.data?.data]);

  const counts: Record<BoardState, number> = {
    FREE: boardSummary?.free ?? 0,
    OCCUPIED: boardSummary?.occupied ?? 0,
    CLEANING: boardSummary?.cleaning ?? 0,
    RESERVED: boardSummary?.reserved ?? 0,
    BLOCKED: boardSummary?.blocked ?? 0,
  };

  const onFloor = floorFilter === "ALL" ? beds : (floors.find((f) => f.key === floorFilter)?.beds ?? []);
  const wardOptions = [...new Map(onFloor.map((b) => [b.wardId, b.wardName])).entries()];
  const shown = onFloor.filter((b) => (wardFilter === "ALL" || b.wardId === wardFilter) && (stateFilter === "ALL" || stateOf(b) === stateFilter));

  // Floor, then ward, then room cards, in building order.
  const sections = floors
    .filter((f) => floorFilter === "ALL" || f.key === floorFilter)
    .map((f) => {
      const inFloor = shown.filter((b) => f.beds.includes(b));
      const wards = [...new Map(inFloor.map((b) => [b.wardId, b.wardName])).entries()].map(([wardId, wardName]) => {
        const inWard = inFloor.filter((b) => b.wardId === wardId);
        const rooms = [...new Map(inWard.map((b) => [b.roomId, b])).values()].map((r) => ({
          id: r.roomId,
          name: r.roomName,
          type: r.roomType ?? null,
          beds: inWard.filter((b) => b.roomId === r.roomId),
        }));
        return { wardId, wardName, gender: inWard[0]?.wardGender ?? null, rooms };
      });
      return { key: f.key, name: f.name, free: f.beds.filter((b) => stateOf(b) === "FREE").length, total: f.beds.length, wards };
    })
    .filter((s) => s.wards.length > 0);

  const openStatus = (bed: BedSummary, next: "FREE" | "RESERVED" | "CLEANING") => {
    setActiveBed(bed);
    setTargetStatus(next);
    setStatusNotes("");
  };

  const confirmStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBed) return;
    try {
      await updateStatusMutation.mutateAsync({ id: activeBed.id, input: { status: targetStatus, notes: statusNotes.trim() || null } });
      toast(`Bed ${activeBed.code} marked ${BED_STATUS_INFO[targetStatus].label.toLowerCase()}`);
      setActiveBed(null);
    } catch {
      // Shown in the dialog from the mutation's error.
    }
  };

  const chip = (on: boolean) =>
    `inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-pill border px-3 text-label ${
      on ? "border-primary bg-primary-soft font-medium text-primary" : "border-border bg-surface text-ink hover:border-border-strong"
    }`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Live bed board"
        description="Every bed by floor, ward and room. Refreshes on its own."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => refetch()} disabled={isRefetching}>
              <RefreshCw size={16} aria-hidden className={isRefetching ? "animate-spin" : ""} />
              Refresh board
            </Button>
            {canManageBeds && (
              <Link href="/beds/setup" className={buttonClass("secondary", "sm")}>
                <Settings size={16} aria-hidden />
                Set up floors and beds
              </Link>
            )}
          </div>
        }
      />

      {/* Summary: one tile per state; a tile also filters the board to that state. */}
      <div role="group" aria-label="Beds by status" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {STATES.map((s) => {
          const on = stateFilter === s;
          return (
            <button
              key={s}
              type="button"
              aria-pressed={on}
              onClick={() => setStateFilter(on ? "ALL" : s)}
              className={`flex cursor-pointer flex-col gap-1 rounded-md border border-l-4 p-3 text-left ${TILE[s]} ${on ? "border-primary ring-2 ring-primary" : "border-border"}`}
            >
              <StatusPill tone={STATE_INFO[s].tone}>{STATE_INFO[s].label}</StatusPill>
              <span className="font-mono text-[28px] leading-[34px] font-medium text-ink">{counts[s]}</span>
              <span className="text-caption text-ink-muted">{STATE_INFO[s].hint}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4">
        <div role="group" aria-label="Floor" className="flex flex-wrap items-center gap-2">
          <button type="button" aria-pressed={floorFilter === "ALL"} className={chip(floorFilter === "ALL")} onClick={() => { setFloorFilter("ALL"); setWardFilter("ALL"); }}>
            All floors <span className="font-mono text-caption">{boardSummary?.total ?? 0}</span>
          </button>
          {floors.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={floorFilter === f.key}
              className={chip(floorFilter === f.key)}
              onClick={() => {
                setFloorFilter(f.key);
                setWardFilter("ALL");
              }}
            >
              {f.name} <span className="font-mono text-caption">{freeOnFloor(f.key)} free</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput label="Search beds" value={search} onChange={setSearch} placeholder="Bed code, room or ward" />
          <Select aria-label="Ward" className="w-56" value={wardFilter} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setWardFilter(e.target.value)}>
            <option value="ALL">All wards</option>
            {wardOptions.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
          {(stateFilter !== "ALL" || wardFilter !== "ALL" || floorFilter !== "ALL") && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setStateFilter("ALL");
                setWardFilter("ALL");
                setFloorFilter("ALL");
              }}
            >
              Clear filters
            </Button>
          )}
        </div>
      </div>

      {isLoading ? (
        <ContentSkeleton />
      ) : bedsError && !bedsData ? (
        <Alert tone="critical" title="Beds could not load">
          {bedsError.message}{" "}
          <Button variant="secondary" size="sm" onClick={() => refetch()}>
            Try again
          </Button>
        </Alert>
      ) : beds.length === 0 && !search ? (
        <div className="rounded-md border border-border bg-surface p-10 text-center text-ink-muted">
          No beds are set up yet.{canManageBeds ? " Add floors, rooms and beds in setup." : " Ask an admin to add them."}
        </div>
      ) : sections.length === 0 ? (
        <div className="rounded-md border border-border bg-surface p-10 text-center text-ink-muted">No bed matches these filters.</div>
      ) : (
        sections.map((section) => (
          <section key={section.key} aria-label={section.name} className="flex flex-col gap-4">
            <div className="flex items-baseline justify-between gap-2 border-b border-border pb-2">
              <h2 className="text-section-title text-ink">{section.name}</h2>
              <span className="text-label text-ink-muted">
                <span className="font-mono">{section.free}</span> of <span className="font-mono">{section.total}</span> beds free
              </span>
            </div>
            {section.wards.map((ward) => (
              <div key={ward.wardId} className="flex flex-col gap-3">
                <h3 className="flex items-center gap-2 text-label font-semibold text-ink-muted">
                  {ward.wardName}
                  {ward.gender && <StatusPill tone="neutral">{ward.gender === "MALE" ? "Men only" : "Women only"}</StatusPill>}
                </h3>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {ward.rooms.map((room) => (
                    <article key={room.id} aria-label={room.name} className="flex flex-col gap-3 rounded-md border border-border bg-surface p-3">
                      <header className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 font-medium text-ink">
                          <DoorOpen size={20} aria-hidden className="text-ink-muted" />
                          {room.name}
                        </span>
                        <span className="text-caption text-ink-muted">
                          {room.type ? `${room.type}, ` : ""}
                          {room.beds.filter((b) => stateOf(b) === "FREE").length} of {room.beds.length} free
                        </span>
                      </header>
                      <ul className="grid grid-cols-2 gap-2">
                        {room.beds.map((bed) => {
                          const st = stateOf(bed);
                          return (
                            <li key={bed.id} className={`flex min-h-24 flex-col gap-1.5 rounded-sm border border-l-4 border-border p-2 ${TILE[st]}`}>
                              <div className="flex items-center justify-between gap-1">
                                <span className="flex items-center gap-1 font-mono font-medium text-ink">
                                  <BedDouble size={16} aria-hidden className="text-ink-muted" />
                                  {bed.code}
                                </span>
                                <StatusPill tone={STATE_INFO[st].tone}>{STATE_INFO[st].label}</StatusPill>
                              </div>
                              {bed.occupant ? (
                                <p className="text-label text-ink">
                                  <span className="line-clamp-1 font-medium">{bed.occupant.patientName}</span>
                                  <span className="text-caption text-ink-muted">
                                    Day <span className="font-mono">{daysIn(bed.occupant.admittedAt, now)}</span>
                                  </span>
                                </p>
                              ) : (
                                <span className="text-caption text-ink-muted line-clamp-2">{bed.notes || BED_TYPE_LABELS[bed.bedType]}</span>
                              )}
                              <div className="mt-auto flex flex-wrap gap-1">
                                {canAdmit && st === "FREE" && (
                                  <Button size="sm" onClick={() => setAdmitBedId(bed.id)} aria-label={`Admit to bed ${bed.code}`}>
                                    Admit to this bed
                                  </Button>
                                )}
                                {canUpdateStatus && st === "FREE" && (
                                  <Button variant="ghost" size="sm" onClick={() => openStatus(bed, "CLEANING")} aria-label={`Send bed ${bed.code} to cleaning`}>
                                    Send to cleaning
                                  </Button>
                                )}
                                {canUpdateStatus && st === "CLEANING" && (
                                  <Button variant="secondary" size="sm" onClick={() => openStatus(bed, "FREE")} aria-label={`Mark bed ${bed.code} ready`}>
                                    Mark ready
                                  </Button>
                                )}
                                {canUpdateStatus && st === "RESERVED" && (
                                  <Button variant="secondary" size="sm" onClick={() => openStatus(bed, "FREE")} aria-label={`Release bed ${bed.code}`}>
                                    Release bed
                                  </Button>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </article>
                  ))}
                </div>
              </div>
            ))}
          </section>
        ))
      )}

      <Dialog
        open={Boolean(activeBed)}
        onClose={() => setActiveBed(null)}
        title={`Bed ${activeBed?.code ?? ""}: ${BED_STATUS_INFO[targetStatus].label.toLowerCase()}`}
        description="The change is recorded with your name."
        footer={
          <>
            <Button variant="secondary" onClick={() => setActiveBed(null)}>
              Cancel
            </Button>
            <Button type="submit" form="bed-status-form" disabled={updateStatusMutation.isPending}>
              {updateStatusMutation.isPending ? "Saving…" : `Mark ${BED_STATUS_INFO[targetStatus].label.toLowerCase()}`}
            </Button>
          </>
        }
      >
        <form id="bed-status-form" onSubmit={confirmStatus} className="flex flex-col gap-4">
          {updateStatusMutation.error && (
            <Alert tone="critical" title="Not changed">
              {updateStatusMutation.error.message}
            </Alert>
          )}
          <Field label="Note (optional)" htmlFor="bed-status-note">
            <Input
              id="bed-status-note"
              maxLength={500}
              value={statusNotes}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setStatusNotes(e.target.value)}
              placeholder="For example: cleaned and linen changed"
            />
          </Field>
        </form>
      </Dialog>

      {admitBedId && renderAdmit?.({ bedId: admitBedId, onClose: () => setAdmitBedId(null) })}
    </div>
  );
}
