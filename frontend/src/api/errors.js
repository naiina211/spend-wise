import axios from "axios";

/** Every failed API call surfaces as an ApiError, whatever went wrong underneath. */
export class ApiError extends Error {
  constructor({ message, code = "error", status = 0, details = null }) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }

  /** {field: "message(s)"} built from the backend's validation details (nested fields use dots). */
  get fieldErrors() {
    const out = {};
    const walk = (node, prefix) => {
      if (Array.isArray(node)) {
        if (node.every((n) => typeof n === "string")) out[prefix || "form"] = node.join(" ");
        else node.forEach((n) => walk(n, prefix));
      } else if (node && typeof node === "object") {
        Object.entries(node).forEach(([key, value]) => walk(value, key === "non_field_errors" ? prefix : prefix ? `${prefix}.${key}` : key));
      }
    };
    walk(this.details, "");
    return out;
  }
}

const FRIENDLY = {
  throttled: "Too many attempts. Wait a minute, then try again.",
  network_error: "Can't reach SpendWise. Check your connection and try again.",
};

export function toApiError(err) {
  if (err instanceof ApiError || axios.isCancel(err)) return err;
  const res = err?.response;
  if (!res) return new ApiError({ message: FRIENDLY.network_error, code: "network_error" });
  const body = res.data?.error;
  if (body) {
    return new ApiError({ message: FRIENDLY[body.code] || body.message, code: body.code, status: res.status, details: body.details });
  }
  const message = res.status >= 500 ? "Something went wrong on our side. Try again in a moment." : "The request could not be completed.";
  return new ApiError({ message, code: "error", status: res.status });
}
