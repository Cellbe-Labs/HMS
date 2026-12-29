import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { staffApi } from "../api/staff-api";
import { DoctorPicker } from "./doctor-picker";

const page = (data: object[]) => ({ data, meta: { page: 1, pageSize: 20, total: data.length } }) as never;

describe("DoctorPicker", () => {
  it("fetches nothing until opened, then searches doctors 20 at a time", async () => {
    const list = vi.spyOn(staffApi, "list").mockResolvedValue(
      page([
        { id: "s1", fullName: "Dr. Meera Rao", specialty: "Medicine", userId: "u1" },
        { id: "s2", fullName: "Dr. No Login", specialty: null, userId: null },
      ]),
    );
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderWithApp(<DoctorPicker id="d" aria-label="Doctor" valueKind="user" value="" onChange={onChange} />);
    expect(list).not.toHaveBeenCalled();
    await user.click(screen.getByRole("combobox"));
    await waitFor(() => expect(list).toHaveBeenCalledWith(expect.objectContaining({ pageSize: 20, staffType: "DOCTOR", isActive: true })));
    expect(screen.queryByRole("option", { name: /No Login/ })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("option", { name: /Meera Rao/ }));
    expect(onChange).toHaveBeenCalledWith("u1");
  });
});
