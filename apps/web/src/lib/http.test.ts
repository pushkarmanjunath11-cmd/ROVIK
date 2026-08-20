import { afterEach, describe, expect, it, vi } from "vitest";

import { requestOrigin } from "./http";

function request(url: string, headers: Record<string, string> = {}): Request {
  return new Request(url, { headers });
}

describe("requestOrigin", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("prefers the Origin header when present", () => {
    const req = request("http://0.0.0.0:3000/api/v1/billing/checkout", {
      origin: "https://app.apexlab.example",
    });
    expect(requestOrigin(req)).toBe("https://app.apexlab.example");
  });

  it("falls back to the Host header, not the request URL's own origin — the actual bug", () => {
    // server.ts binds HOST=0.0.0.0 by default, and Next's custom-server integration
    // echoes that into request.url; a GET navigation never sends an Origin header, so this
    // is the exact shape of the real request that produced http://0.0.0.0:3000 redirects.
    const req = request("http://0.0.0.0:3000/api/v1/auth/oauth/google", {
      host: "localhost:3000",
    });
    expect(requestOrigin(req)).toBe("http://localhost:3000");
  });

  it("prefers X-Forwarded-Host over Host, for behind a reverse proxy", () => {
    const req = request("http://0.0.0.0:3000/x", {
      host: "0.0.0.0:3000",
      "x-forwarded-host": "app.apexlab.example",
    });
    expect(requestOrigin(req)).toBe("http://app.apexlab.example");
  });

  it("uses https when X-Forwarded-Proto says so", () => {
    const req = request("http://0.0.0.0:3000/x", {
      host: "app.apexlab.example",
      "x-forwarded-proto": "https",
    });
    expect(requestOrigin(req)).toBe("https://app.apexlab.example");
  });

  it("defaults to https in production when no proto header is present", () => {
    vi.stubEnv("NODE_ENV", "production");
    const req = request("http://0.0.0.0:3000/x", { host: "app.apexlab.example" });
    expect(requestOrigin(req)).toBe("https://app.apexlab.example");
  });

  it("defaults to http outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    const req = request("http://0.0.0.0:3000/x", { host: "localhost:3000" });
    expect(requestOrigin(req)).toBe("http://localhost:3000");
  });

  it("falls back to the request URL's origin only when neither header is present", () => {
    // The Fetch API's Request constructor does not synthesise a Host header the way a
    // real HTTP client does, so a bare Request genuinely has none here.
    const req = new Request("http://192.168.1.1:3000/x");
    expect(requestOrigin(req)).toBe("http://192.168.1.1:3000");
  });
});
