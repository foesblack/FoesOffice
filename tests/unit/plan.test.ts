import { test } from "node:test";
import assert from "node:assert/strict";
import { validatePlan, type RawPlan } from "../../src/lib/plan";
import type { AgentRole } from "../../src/lib/types";

const agents: AgentRole[] = [
  { id: "1", roleKey: "penulis", name: "Penulis", description: "", instructions: "", position: 0 },
  { id: "2", roleKey: "reviewer", name: "Reviewer", description: "", instructions: "", position: 1 },
];
const step = (peran: string, terima: number | null = null) => ({ peran, instruksi: "kerjakan", terima_hasil_dari: terima });
const plan = (langkah: RawPlan["langkah"], extra: Partial<RawPlan> = {}): RawPlan => ({
  ringkasan_brief: "brief",
  perlu_info: false,
  pertanyaan: "",
  langkah,
  ...extra,
});

test("menerima rencana satu agen", () => {
  const r = validatePlan(plan([step("penulis")]), agents);
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.plan.steps[0].agentName, "Penulis");
});

test("menerima penerusan hasil ke reviewer", () => {
  const r = validatePlan(plan([step("penulis"), step("reviewer", 1)]), agents);
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.plan.steps[1].receivesFrom, 1);
});

test("menolak peran yang tidak ada di ruang", () => {
  const r = validatePlan(plan([step("editor_video")]), agents);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /tidak ada di ruang ini/);
});

test("menolak lebih dari 5 langkah", () => {
  const r = validatePlan(plan(Array.from({ length: 6 }, () => step("penulis"))), agents);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /maksimal 5/);
});

test("menolak penerusan dari langkah yang belum terjadi (agen tidak memanggil agen lain)", () => {
  for (const bad of [2, 3, 0]) {
    const r = validatePlan(plan([step("penulis"), step("reviewer", bad)]), agents);
    assert.equal(r.ok, false, `terima_hasil_dari=${bad}`);
  }
});

test("perlu_info harus punya pertanyaan dan tanpa langkah", () => {
  assert.ok(validatePlan(plan([], { perlu_info: true, pertanyaan: "Untuk siapa?" }), agents).ok);
  assert.equal(validatePlan(plan([], { perlu_info: true, pertanyaan: "" }), agents).ok, false);
  assert.equal(validatePlan(plan([step("penulis")], { perlu_info: true, pertanyaan: "?" }), agents).ok, false);
});

test("menolak rencana kosong", () => {
  assert.equal(validatePlan(plan([]), agents).ok, false);
});
