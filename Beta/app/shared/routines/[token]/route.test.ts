import { beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeSupabase, type FakeSupabase } from "../../../../test/helpers/fakeSupabase";

const { state } = vi.hoisted(() => ({ state: { client: null as unknown } }));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => state.client,
}));

import { GET } from "./route";
import {
  createOrReplacePublicRoutinePdf,
  revokePublicRoutinePublication,
} from "@/lib/data/publicRoutineStorage";

const TRAINER_ID = "11111111-1111-4111-8111-111111111111";
const ROUTINE_ID = "33333333-3333-4333-8333-333333333333";
const EXERCISE_ROW_ID = "44444444-4444-4444-8444-444444444444";
const MALFORMED_TOKENS = ["", "not-a-token", "A".repeat(48), "a".repeat(47), "a".repeat(64), "z".repeat(48)];

function seedWorld(): FakeSupabase {
  return createFakeSupabase({
    routines: [
      {
        id: ROUTINE_ID,
        trainer_id: TRAINER_ID,
        name: "Fuerza base",
        goal: "Hipertrofia",
        estimated_minutes: 45,
        start_date: "2026-12-01",
        end_date: null,
        days: 2,
        start_weekday: 1,
      },
    ],
    profiles: [
      {
        id: TRAINER_ID,
        full_name: "Coach Ana",
        logo_url: null,
        brand_primary: "#123456",
        brand_secondary: "#f1f5f9",
      },
    ],
    routineExercises: [
      {
        id: EXERCISE_ROW_ID,
        routine_id: ROUTINE_ID,
        exercise_id: "exercise-1",
        order_index: 0,
        sets: 3,
        reps: 10,
        time: null,
        rest: 60,
        intensity_pct: 70,
        day_number: 1,
        exercises: { name: "Sentadilla" },
      },
    ],
    routineExerciseSets: [],
  });
}

async function request(token: string): Promise<Response> {
  return GET(new Request(`https://entrenamos.test/shared/routines/${token}`), {
    params: Promise.resolve({ token }),
  });
}

async function publishNewRoutine(fake: FakeSupabase) {
  state.client = fake.client;
  return createOrReplacePublicRoutinePdf({ routineId: ROUTINE_ID, trainerId: TRAINER_ID });
}

describe("GET /shared/routines/[token]", () => {
  beforeEach(() => {
    state.client = null;
  });

  it("serves the frozen PDF for an anonymous caller without assigning students", async () => {
    const fake = seedWorld();
    const publication = await publishNewRoutine(fake);
    const stored = fake.files.get(`${TRAINER_ID}/${publication.id}/v1.pdf`);

    const response = await request(publication.publicToken);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="rutina-${publication.publicToken.slice(0, 12)}.pdf"`,
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");

    const body = Buffer.from(await response.arrayBuffer());
    expect(body.equals(stored ?? Buffer.alloc(0))).toBe(true);
    expect(body.subarray(0, 5).toString("latin1")).toBe("%PDF-");

    // No student assignment or session is created by publishing or downloading.
    expect(fake.tables.routine_exercises).toHaveLength(1);
    expect(fake.publications).toHaveLength(1);
  });

  it("rejects malformed tokens before touching the database or storage", async () => {
    const fake = seedWorld();
    state.client = fake.client;

    for (const token of MALFORMED_TOKENS) {
      const response = await request(token);
      expect(response.status).toBe(404);
      expect(await response.text()).toBe("PDF no encontrado");
    }

    expect(fake.reads).toHaveLength(0);
    expect(fake.storageCalls).toHaveLength(0);
  });

  it("returns not found for an unknown token and exposes no routine content", async () => {
    const fake = seedWorld();
    state.client = fake.client;

    const response = await request("b".repeat(48));

    expect(response.status).toBe(404);
    const body = await response.text();
    expect(body).toBe("PDF no encontrado");
    expect(body).not.toContain("Fuerza base");
    expect(body).not.toContain("Sentadilla");
    expect(response.headers.get("content-type")).not.toBe("application/pdf");
  });

  it("returns not found for a publication that was never activated", async () => {
    const fake = seedWorld();
    state.client = fake.client;
    fake.publications.push({
      id: "66666666-6666-4666-8666-666666666666",
      routine_id: ROUTINE_ID,
      trainer_id: TRAINER_ID,
      public_token: "c".repeat(48),
      active_version_id: null,
    });

    const response = await request("c".repeat(48));

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("PDF no encontrado");
  });

  it("stops serving the stable URL immediately after deactivation", async () => {
    const fake = seedWorld();
    const publication = await publishNewRoutine(fake);
    expect((await request(publication.publicToken)).status).toBe(200);

    await revokePublicRoutinePublication(ROUTINE_ID, TRAINER_ID);
    const response = await request(publication.publicToken);

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("PDF no encontrado");
  });

  it("returns a generic error without routine content when storage fails", async () => {
    const fake = seedWorld();
    const publication = await publishNewRoutine(fake);
    fake.files.clear();

    const response = await request(publication.publicToken);

    expect(response.status).toBe(500);
    const body = await response.text();
    expect(body).toBe("No se pudo obtener el PDF");
    expect(body).not.toContain("Fuerza base");
  });
});
