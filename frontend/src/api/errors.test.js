import axios from "axios";
import { describe, expect, it } from "vitest";
import { ApiError, toApiError } from "./errors";

const failure = (status, data) => ({ response: { status, data } });

describe("fieldErrors", () => {
  it("flattens the backend's validation details", () => {
    const e = new ApiError({ code: "validation_error", details: { email: ["Taken."], password: ["Too short.", "Too common."] } });
    expect(e.fieldErrors).toEqual({ email: "Taken.", password: "Too short. Too common." });
  });
  it("handles nested fields and non-field errors", () => {
    expect(new ApiError({ details: { profile: { currency: ["Invalid."] } } }).fieldErrors).toEqual({ "profile.currency": "Invalid." });
    expect(new ApiError({ details: { non_field_errors: ["Mismatch."] } }).fieldErrors).toEqual({ form: "Mismatch." });
    expect(new ApiError({ details: ["Something."] }).fieldErrors).toEqual({ form: "Something." });
  });
  it("is empty when there are no details", () => {
    expect(new ApiError({ message: "x" }).fieldErrors).toEqual({});
  });
});

describe("toApiError", () => {
  it("reads the API's error envelope", () => {
    const e = toApiError(failure(400, { error: { code: "validation_error", message: "Invalid input.", details: { email: ["Bad."] } } }));
    expect(e).toBeInstanceOf(ApiError);
    expect([e.code, e.status, e.message]).toEqual(["validation_error", 400, "Invalid input."]);
    expect(e.fieldErrors).toEqual({ email: "Bad." });
  });
  it("replaces technical throttling and network messages with plain ones", () => {
    expect(toApiError(failure(429, { error: { code: "throttled", message: "Request was throttled. Expected available in 41 seconds." } })).message)
      .toMatch(/Too many attempts/);
    const offline = toApiError({ message: "Network Error" });
    expect([offline.code, offline.status]).toEqual(["network_error", 0]);
    expect(offline.message).toMatch(/Can't reach SpendWise/);
  });
  it("never leaks server internals for 5xx responses", () => {
    const e = toApiError(failure(500, "<html>Traceback ...</html>"));
    expect(e.message).toBe("Something went wrong on our side. Try again in a moment.");
  });
  it("passes ApiErrors and cancellations through unchanged", () => {
    const own = new ApiError({ message: "x" });
    expect(toApiError(own)).toBe(own);
    const cancel = new axios.CanceledError("cancelled");
    expect(toApiError(cancel)).toBe(cancel);
  });
});
