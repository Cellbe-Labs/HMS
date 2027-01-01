import { describe, expect, it } from "vitest";
import { ApiError } from "./api-client";

describe("error reference", () => {
  it("adds the request reference to an unexpected server error", () => {
    const e = new ApiError(500, { code: "INTERNAL_ERROR", message: "Something went wrong.", details: { requestId: "ccfd45bf-dc81-40ea-8462-a8fbec3caf2f" } });
    expect(e.message).toBe("Something went wrong. Reference: ccfd45bf");
  });
  it("leaves other errors as they are", () => {
    expect(new ApiError(422, { code: "WARD_GENDER", message: "Wrong ward.", details: null }).message).toBe("Wrong ward.");
  });
});
