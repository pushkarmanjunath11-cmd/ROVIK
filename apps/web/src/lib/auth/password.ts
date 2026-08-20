import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/**
 * Password hashing.
 *
 * scrypt from Node's own crypto module rather than argon2. Argon2id is marginally
 * preferable cryptographically, but it is a native addon: it needs a toolchain at install
 * time and is a recurring source of broken deploys on new Node versions. scrypt with these
 * parameters (N=2^16, r=8, p=1 — roughly 64 MB and ~100 ms per hash) is a NIST-recommended
 * memory-hard KDF and ships in the runtime. If argon2id is later required for compliance,
 * `PARAMS.version` lets both formats coexist while hashes are upgraded on next login.
 */
const PARAMS = {
  version: "s1",
  N: 1 << 16,
  r: 8,
  p: 1,
  keylen: 64,
  maxmem: 128 * 1024 * 1024,
};

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize("NFKC"), salt, PARAMS.keylen, {
    N: PARAMS.N,
    r: PARAMS.r,
    p: PARAMS.p,
    maxmem: PARAMS.maxmem,
  });
  return [PARAMS.version, PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "s1") return false;
  const [, nRaw, rRaw, pRaw, saltB64, keyB64] = parts;
  const salt = Buffer.from(saltB64!, "base64");
  const expected = Buffer.from(keyB64!, "base64");
  const derived = await scrypt(password.normalize("NFKC"), salt, expected.length, {
    N: Number(nRaw),
    r: Number(rRaw),
    p: Number(pRaw),
    maxmem: PARAMS.maxmem,
  });
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/** Constant-ish work even for unknown accounts, so timing does not leak enumeration. */
export async function dummyVerify(): Promise<void> {
  await hashPassword(randomBytes(12).toString("hex"));
}
