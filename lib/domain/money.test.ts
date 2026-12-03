import { test } from "node:test";
import assert from "node:assert/strict";
import { extractAmounts, formatInr, normalizeDigits } from "./money.ts";

const amt = (t: string) => extractAmounts(t).amounts;

test("money: every common way of writing a rupee amount", () => {
  for (const [t, v] of [
    ["12k", 12000], ["12K", 12000], ["12,000", 12000], ["Rs 12,000", 12000], ["Rs. 12000", 12000], ["₹12000", 12000], ["INR 12000", 12000],
    ["12000/-", 12000], ["1.5 lakh", 150000], ["1.2L", 120000], ["1.5k", 1500], ["9.5k", 9500], ["twelve thousand", 12000], ["12 thousand", 12000],
    ["rupees 9500", 9500], ["12,50,000", 1250000], ["post on 15th at 12k", 12000], ["12k, final", 12000], ["१२,०००", 12000], ["०१२०००", 12000],
  ] as const) assert.deepEqual(amt(t), [v], t);
});

test("money: things that are NOT a usable single amount", () => {
  for (const t of ["", "   ", "yes", "0", "-500", "1e5", "my number is 9876543210", "12 000", "99999999999"]) assert.deepEqual(amt(t), [], t);
});

test("money: ranges, either-or, tax, per-unit, foreign currency and barter are flagged", () => {
  assert.equal(extractAmounts("15k-20k").range, true);
  assert.equal(extractAmounts("10000 to 12000").range, true);
  assert.deepEqual(amt("12k or 13k"), [12000, 13000]);
  assert.equal(extractAmounts("12000 + GST").tax, true);
  assert.equal(extractAmounts("12k plus tax").tax, true);
  assert.equal(extractAmounts("12k per reel").perUnit, true);
  assert.equal(extractAmounts("$200").foreignCurrency, true);
  assert.equal(extractAmounts("200 USD").foreignCurrency, true);
  assert.equal(extractAmounts("a free hamper instead").barter, true);
  assert.equal(extractAmounts("12k").tax || extractAmounts("12k").range || extractAmounts("12k").perUnit, false);
});

test("money: hostile or odd input never throws", () => {
  for (const t of ["\u0000\u0001", "9".repeat(5000), "k".repeat(5000), "₹".repeat(1000), "1,".repeat(2000), "<script>12k</script>", "12k\n".repeat(300)]) assert.doesNotThrow(() => extractAmounts(t));
  assert.equal(normalizeDigits("१२३"), "123");
});

test("money: INR formatting uses Indian grouping", () => {
  assert.equal(formatInr(12000), "12,000");
  assert.equal(formatInr(1250000), "12,50,000");
  assert.equal(formatInr(0), "0");
});

test("money: a pasted phone number is ambiguous, never a single amount", () => {
  assert.notEqual(amt("call 022 2345 6789").length, 1);
});
