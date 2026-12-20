import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DataTable, toSortParam, type Column } from "./data-table";

interface Row {
  id: string;
  name: string;
  stock: number;
}

const rows: Row[] = [
  { id: "1", name: "Gauze", stock: 40 },
  { id: "2", name: "Bandage", stock: 5 },
  { id: "3", name: "Cotton", stock: 120 },
];

const columns: Column<Row>[] = [
  { key: "name", header: "Item", sortKey: "name", sortValue: (r) => r.name, cell: (r) => r.name },
  { key: "stock", header: "Stock", numeric: true, sortKey: "stock", sortValue: (r) => r.stock, cell: (r) => r.stock },
];

// The first cell of each body row, top to bottom.
const names = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[0]!.textContent);

describe("DataTable", () => {
  it("shows the rows, or the empty message when there are none", () => {
    const { rerender } = render(<DataTable caption="Items" columns={columns} rows={rows} rowKey={(r) => r.id} />);
    expect(screen.getByRole("table", { name: "Items" })).toBeInTheDocument();
    expect(names()).toEqual(["Gauze", "Bandage", "Cotton"]);

    rerender(<DataTable caption="Items" columns={columns} rows={[]} rowKey={(r) => r.id} emptyMessage="No items yet." />);
    expect(screen.getByText("No items yet.")).toBeInTheDocument();
  });

  it("sorts on screen: A to Z, Z to A, then the usual order", async () => {
    const user = userEvent.setup();
    render(<DataTable caption="Items" columns={columns} rows={rows} rowKey={(r) => r.id} />);
    const header = screen.getByRole("button", { name: "Stock" });

    await user.click(header);
    expect(names()).toEqual(["Bandage", "Gauze", "Cotton"]);
    expect(screen.getByRole("columnheader", { name: "Stock" })).toHaveAttribute("aria-sort", "ascending");

    await user.click(header);
    expect(names()).toEqual(["Cotton", "Gauze", "Bandage"]);

    await user.click(header);
    expect(names()).toEqual(["Gauze", "Bandage", "Cotton"]);
    // The caller's array is never sorted in place.
    expect(rows.map((r) => r.name)).toEqual(["Gauze", "Bandage", "Cotton"]);
  });

  it("asks the API to sort when the list is sorted on the server", async () => {
    const user = userEvent.setup();
    const onSortChange = vi.fn();
    render(<DataTable caption="Items" columns={columns} rows={rows} rowKey={(r) => r.id} sort={{ key: "name", direction: "asc" }} onSortChange={onSortChange} />);
    await user.click(screen.getByRole("button", { name: "Item" }));
    expect(onSortChange).toHaveBeenCalledWith({ key: "name", direction: "desc" });
    // The rows stay in the order the API sent.
    expect(names()).toEqual(["Gauze", "Bandage", "Cotton"]);
  });

  it("gives each row its actions", async () => {
    const user = userEvent.setup();
    const edit = vi.fn();
    render(<DataTable caption="Items" columns={columns} rows={rows} rowKey={(r) => r.id} actions={(r) => <button onClick={() => edit(r.id)}>Edit {r.name}</button>} />);
    await user.click(screen.getByRole("button", { name: "Edit Bandage" }));
    expect(edit).toHaveBeenCalledWith("2");
  });

  it("shows the error instead of rows", () => {
    render(<DataTable caption="Items" columns={columns} rows={undefined} rowKey={(r) => r.id} error="Items could not load" />);
    expect(screen.getByText("Items could not load")).toBeInTheDocument();
  });
});

describe("DataTable recovery", () => {
  it("offers Try again under the error", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<DataTable caption="Items" columns={columns} rows={undefined} rowKey={(r) => r.id} error="Items could not load" onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Items could not load");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("moves to the last page when the current one is past the end", () => {
    const onPageChange = vi.fn();
    const table = (page: number, busy = false) => (
      <DataTable caption="Items" columns={columns} rows={[]} rowKey={(r) => r.id} busy={busy} pagination={{ page, pageSize: 25, total: 30, onPageChange }} />
    );
    const { rerender } = render(table(3, true));
    // Not while the next page is still loading.
    expect(onPageChange).not.toHaveBeenCalled();
    rerender(table(3));
    expect(onPageChange).toHaveBeenCalledWith(2);
    onPageChange.mockClear();
    rerender(table(2));
    expect(onPageChange).not.toHaveBeenCalled();
  });
});

describe("toSortParam", () => {
  it("writes the API's sort parameter", () => {
    expect(toSortParam({ key: "name", direction: "asc" })).toBe("name");
    expect(toSortParam({ key: "name", direction: "desc" })).toBe("-name");
    expect(toSortParam(null)).toBeUndefined();
  });
});
