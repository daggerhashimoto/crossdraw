import { expect, it } from "vitest";
import { Requests } from "../src/server/requests";
import { defaults } from "../src/pricing/recorded";

it("requires two different approvals of the exact reviewed request", () => {
  const desk = new Requests();
  const { id, messageHash } = desk.create("dry", defaults);
  expect(() => desk.sign(id, "borrower", "bad")).toThrow(/exact message/);
  expect(() => desk.sign(id, "third", messageHash)).toThrow(/role/);
  expect(desk.sign(id, "borrower", messageHash).receipt).toBeUndefined();
  expect(() => desk.sign(id, "borrower", messageHash)).toThrow(/Already/);
  const view = desk.sign(id, "lender", messageHash);
  expect(view.receipt?.messageHash).toBe(messageHash);
  expect(view.receipt?.delta.debtUSDC).toBe(view.quote.u);
  expect(view.receipt?.post.lenderUSDC).toBe(view.quote.u);
  expect(() => desk.sign(id, "lender", messageHash)).toThrow(/Already/);
});
it("expires an unmatched signed request without resubmission", () => {
  const desk = new Requests();
  const { id, messageHash, expires } = desk.create("seeded", defaults, "loop");
  desk.sign(id, "lender", messageHash);
  expect(() => desk.sign(id, "borrower", messageHash, expires)).toThrow(
    /Expired/,
  );
  expect(desk.get(id).receipt).toBeUndefined();
  expect(() => desk.create("dry", { ...defaults, minUsd: "16000" })).toThrow(
    /No overlap/,
  );
  expect(() => desk.create("dry", defaults, "loop")).toThrow(/seed/);
  expect(() => desk.get("missing")).toThrow(/Unknown/);
});
it("binds even identical fills to distinct request and scenario commitments", () => {
  const desk = new Requests();
  const first = desk.create("dry", defaults);
  const second = desk.create("dry", defaults);
  const third = desk.create("seeded", defaults);
  expect(new Set([first, second, third].map((v) => v.messageHash)).size).toBe(
    3,
  );
  expect(() => desk.sign(second.id, "lender", first.messageHash)).toThrow(
    /exact message/,
  );
});
