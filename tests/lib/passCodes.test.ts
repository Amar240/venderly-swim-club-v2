import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createPassCode, hashPassCode, readPassCode } from "../../src/lib/passCodes";

describe("createPassCode", () => {
  it("makes SM1. followed by 24 random bytes in base64url", () => {
    const code = createPassCode();
    expect(code).toMatch(/^SM1\.[A-Za-z0-9_-]{32}$/);
    expect(Buffer.from(code.slice(4), "base64url")).toHaveLength(24);
  });

  it("never makes the same code twice", () => {
    expect(new Set(Array.from({ length: 500 }, createPassCode)).size).toBe(500);
  });
});

describe("hashPassCode", () => {
  it("is the SHA-256 of the whole code", () => {
    const code = createPassCode();
    expect(hashPassCode(code)).toBe(createHash("sha256").update(code).digest("hex"));
    expect(hashPassCode(code)).not.toContain(code.slice(4));
  });
});

describe("readPassCode", () => {
  const code = createPassCode();

  it.each([code, `  ${code}  `, `\n${code}\r\n`, `\t${code}`])("reads a code with spaces around it", (text) => {
    expect(readPassCode(text)).toBe(code);
  });

  it.each(["", "SM1.", code.slice(4), code.toLowerCase(), `${code}x`, code.slice(0, -1), `SM2${code.slice(3)}`, `https://example.com/${code}`])(
    "refuses text that is not a pass code",
    (text) => {
      expect(readPassCode(text)).toBeNull();
    }
  );
});
