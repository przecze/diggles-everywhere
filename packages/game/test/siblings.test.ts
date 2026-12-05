// How fast fondness grows between relatives (z_spare_reprod.tcl sparetime_reprod_find_partner, its mother read as meant).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fondStep } from "../src/jungle/family.ts";

test("family: strangers 16, half siblings 4, full siblings 2, parent and child 1", () => {
  const mum = { id: 1 };
  const dad = { id: 2 };
  const other = { id: 3 };
  const a = { id: 10, mother: 1, father: 2 };
  const b = { id: 11, mother: 1, father: 2 };
  const half = { id: 12, mother: 1, father: 3 };
  assert.equal(fondStep(a, { id: 20 }), 16);
  assert.equal(fondStep(a, b), 2);
  assert.equal(fondStep(a, half), 4);
  assert.equal(fondStep(half, a), 4);
  assert.equal(fondStep(a, mum), 1, "son and mother (the script's slip made them strangers)");
  assert.equal(fondStep(mum, a), 1);
  assert.equal(fondStep(dad, a), 1);
  assert.equal(fondStep(a, other), 16);
});
