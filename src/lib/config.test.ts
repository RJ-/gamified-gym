import { describe, expect, it } from "vitest";
import { supabaseOrigin } from "./config";

describe("supabaseOrigin", () => {
  it.each([
    ["https://abc.supabase.co", "https://abc.supabase.co"],
    ["https://abc.supabase.co/", "https://abc.supabase.co"],
    [" https://abc.supabase.co/rest/v1 ", "https://abc.supabase.co"],
    ["https://abc.supabase.co/rest/v1/", "https://abc.supabase.co"],
    ["http://localhost:54321", "http://localhost:54321"],
    ["abc.supabase.co", null],
    ["", null],
    [undefined, null],
  ])("%j -> %j", (input, expected) => {
    expect(supabaseOrigin(input)).toBe(expected);
  });
});
