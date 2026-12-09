import { describe, expect, it } from "vitest";
import { centerSquare, googleAvatarUrl, initials, photoIdOrNull, sniffPhotoType } from "./photo";

const bytes = (...b: (number | string)[]) =>
  new Uint8Array(b.flatMap((x) => (typeof x === "string" ? Array.from(x, (c) => c.charCodeAt(0)) : [x])));

describe("sniffPhotoType", () => {
  it.each([
    ["JPEG", bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0), "image/jpeg"],
    ["WebP", bytes("RIFF", 0, 0, 0, 0, "WEBP", "VP8 "), "image/webp"],
    ["PNG", bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0), null],
    ["SVG", bytes("<svg xmlns="), null],
    ["RIFF but WAV", bytes("RIFF", 0, 0, 0, 0, "WAVE"), null],
    ["too short", bytes(0xff, 0xd8), null],
    ["empty", bytes(), null],
  ])("%s", (_label, input, want) => {
    expect(sniffPhotoType(input)).toBe(want);
  });
});

describe("centerSquare", () => {
  it.each([
    [4000, 3000, { sx: 500, sy: 0, size: 3000 }],
    [3000, 4000, { sx: 0, sy: 500, size: 3000 }],
    [256, 256, { sx: 0, sy: 0, size: 256 }],
    [101, 100, { sx: 0, sy: 0, size: 100 }],
  ])("%i x %i", (w, h, want) => {
    expect(centerSquare(w, h)).toEqual(want);
  });
});

describe("initials", () => {
  it.each([
    ["Juan dela Cruz", "JC"],
    ["jay", "J"],
    ["  Ñora   Íñiguez ", "ÑÍ"],
    ["", "?"],
    [null, "?"],
  ])("%s -> %s", (name, want) => {
    expect(initials(name)).toBe(want);
  });
});

describe("photoIdOrNull", () => {
  it("accepts a uuid and lowercases it", () => {
    expect(photoIdOrNull("C6D2158B-AA66-4242-ABC2-1FC0F7B2B62D")).toBe("c6d2158b-aa66-4242-abc2-1fc0f7b2b62d");
  });
  it.each([null, undefined, 42, "", "../etc", "c6d2158b-aa66-4242-abc2-1fc0f7b2b62d/x"])("rejects %s", (v) => {
    expect(photoIdOrNull(v)).toBeNull();
  });
});

describe("googleAvatarUrl", () => {
  it("reads avatar_url, then picture", () => {
    expect(googleAvatarUrl({ user_metadata: { avatar_url: "https://lh3.googleusercontent.com/a/x" } })).toBe(
      "https://lh3.googleusercontent.com/a/x",
    );
    expect(googleAvatarUrl({ user_metadata: { picture: "https://lh3.googleusercontent.com/a/y" } })).toBe(
      "https://lh3.googleusercontent.com/a/y",
    );
  });
  it.each([
    [null],
    [{}],
    [{ user_metadata: "x" }],
    [{ user_metadata: { avatar_url: "http://example.com/a.png" } }],
    [{ user_metadata: { avatar_url: "javascript:alert(1)" } }],
    [{ user_metadata: { avatar_url: "not a url" } }],
  ])("ignores %j", (claims) => {
    expect(googleAvatarUrl(claims as Record<string, unknown> | null)).toBeNull();
  });
});
