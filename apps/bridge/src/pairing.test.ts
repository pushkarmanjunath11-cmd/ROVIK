import { afterEach, describe, expect, it, vi } from "vitest";

import { claimPairingCode, PairingError, toHttpBase } from "./pairing";

describe("toHttpBase", () => {
  it("maps ws:// to http:// and wss:// to https://", () => {
    expect(toHttpBase("ws://localhost:3000")).toBe("http://localhost:3000");
    expect(toHttpBase("wss://app.apexlab.example")).toBe("https://app.apexlab.example");
  });

  it("leaves an already-http(s) URL unchanged", () => {
    expect(toHttpBase("https://app.apexlab.example")).toBe("https://app.apexlab.example");
  });
});

describe("claimPairingCode", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts to /api/v1/devices/pair/claim and returns the claim on success", async () => {
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe("http://localhost:3000/api/v1/devices/pair/claim");
      const body = JSON.parse(init.body as string);
      expect(body).toMatchObject({ code: "ABCD1234", deviceKind: "windows", udpPort: 20777 });
      return new Response(
        JSON.stringify({
          deviceId: "dev_1",
          deviceToken: "tok_secret",
          displayName: "Gaming PC",
          wireVersion: 1,
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await claimPairingCode({
      server: "ws://localhost:3000",
      code: "abcd1234",
      deviceName: "Gaming PC",
      deviceKind: "windows",
      udpPort: 20777,
    });

    expect(result).toEqual({
      deviceId: "dev_1",
      deviceToken: "tok_secret",
      displayName: "Gaming PC",
      wireVersion: 1,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("raises a PairingError with the server's message on an invalid code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ error: "invalid_pairing_code", message: "That pairing code is not valid." }),
            { status: 400 },
          ),
      ),
    );

    await expect(
      claimPairingCode({
        server: "ws://localhost:3000",
        code: "WRONGCOD",
        deviceName: "Gaming PC",
        deviceKind: "windows",
        udpPort: 20777,
      }),
    ).rejects.toThrow(/not valid/);
  });

  it("raises a PairingError when the server is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }),
    );

    await expect(
      claimPairingCode({
        server: "ws://localhost:3000",
        code: "ABCD1234",
        deviceName: "Gaming PC",
        deviceKind: "windows",
        udpPort: 20777,
      }),
    ).rejects.toBeInstanceOf(PairingError);
  });

  it("rejects a wire version mismatch rather than silently connecting", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              deviceId: "dev_1",
              deviceToken: "tok_secret",
              displayName: "Gaming PC",
              wireVersion: 99,
            }),
            { status: 200 },
          ),
      ),
    );

    await expect(
      claimPairingCode({
        server: "ws://localhost:3000",
        code: "ABCD1234",
        deviceName: "Gaming PC",
        deviceKind: "windows",
        udpPort: 20777,
      }),
    ).rejects.toThrow(/wire version/);
  });
});
