import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { radiologyApi } from "../api/radiology-api";
import { OrderFilesCard } from "./order-files-card";

const file = { id: "f1", fileName: "chest.png", mimeType: "image/png", sizeBytes: 2048, uploadedAt: "2027-01-02T09:00:00Z", uploadedBy: { id: "u1", name: "Tech Rao" } };

describe("OrderFilesCard", () => {
  it("lists the files kept with the order", async () => {
    vi.spyOn(radiologyApi, "listFiles").mockResolvedValue([file]);
    renderWithApp(<OrderFilesCard orderId="o1" canUpload={false} />);
    expect(await screen.findByRole("button", { name: /chest\.png/ })).toBeInTheDocument();
    expect(screen.getByText(/Tech Rao/)).toBeInTheDocument();
    expect(screen.queryByText("Save an image or film")).not.toBeInTheDocument();
  });

  it("uploads a chosen file", async () => {
    vi.spyOn(radiologyApi, "listFiles").mockResolvedValue([]);
    const upload = vi.spyOn(radiologyApi, "uploadFile").mockResolvedValue([file]);
    renderWithApp(<OrderFilesCard orderId="o1" canUpload />);
    const user = userEvent.setup();
    await screen.findByText(/No image or film/);
    await user.upload(document.querySelector("input[type=file]") as HTMLInputElement, new File(["x"], "chest.png", { type: "image/png" }));
    await user.click(await screen.findByRole("button", { name: "Save file" }));
    await vi.waitFor(() => expect(upload).toHaveBeenCalledWith("o1", expect.any(File), expect.any(String)));
  });
});
