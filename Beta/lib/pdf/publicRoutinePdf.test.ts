import { describe, expect, it } from "vitest";

import { publicRoutinePdfThemeError, type PublicRoutineSnapshot } from "@/lib/data/publicRoutine";
import {
  generatePublicRoutinePdf,
  PDF_BRAND_SIGNATURE,
  trainerMonogram,
} from "@/lib/pdf/publicRoutinePdf";
import { tinyPng } from "../../test/helpers/pngFixture";

function snapshot(overrides: Partial<PublicRoutineSnapshot> = {}): PublicRoutineSnapshot {
  return {
    schemaVersion: 2,
    trainer: {
      name: "Coach Ana",
      logoUrl: null,
      primaryColor: "#123456",
      secondaryColor: "#f1f5f9",
    },
    pdfTheme: {
      primaryColor: "#17243A",
      secondaryColor: "#E9E2D5",
      accentColor: "#B8794A",
    },
    routine: {
      sourceRoutineId: "33333333-3333-4333-8333-333333333333",
      name: "Fuerza base",
      goal: "Hipertrofia",
      estimatedMinutes: 45,
      startDate: "2026-12-01",
      endDate: null,
      days: 2,
      startWeekday: 1,
    },
    exercises: [
      {
        dayNumber: 2,
        orderIndex: 0,
        name: "Remo con barra",
        sets: 2,
        reps: 12,
        time: null,
        restSeconds: 45,
        intensityPercent: 65,
        setsDetail: [],
      },
      {
        dayNumber: 1,
        orderIndex: 0,
        name: "Sentadilla",
        sets: 3,
        reps: 10,
        time: null,
        restSeconds: 60,
        intensityPercent: 70,
        setsDetail: [
          { setNumber: 1, reps: 10, weightKg: 40, unit: "reps", durationSeconds: null },
          { setNumber: 2, reps: null, weightKg: null, unit: "time", durationSeconds: 45 },
        ],
      },
    ],
    ...overrides,
  };
}

function expectValidPdf(bytes: Buffer): void {
  expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(bytes.subarray(-6).toString("latin1").trim()).toBe("%%EOF");
  expect(bytes.toString("latin1")).toContain("startxref");
}

describe("public routine PDF", () => {
  it("renders a valid PDF carrying the frozen trainer branding and metadata", async () => {
    const bytes = await generatePublicRoutinePdf(snapshot());
    const raw = bytes.toString("latin1");

    expectValidPdf(bytes);
    expect(raw).toContain("Coach Ana");
    expect(raw).toContain("Fuerza base");
    expect(raw).toContain("Rutina de entrenamiento");
    expect(raw).toContain("EntrenaMos");
  });

  it("requires readable primary and accent colors while allowing a white page", () => {
    expect(publicRoutinePdfThemeError({
      primaryColor: "#17243A",
      secondaryColor: "#E9E2D5",
      accentColor: "#B8794A",
    })).toBeNull();
    expect(publicRoutinePdfThemeError({
      primaryColor: "#E9E2D5",
      secondaryColor: "#FFFFFF",
      accentColor: "#B8794A",
    })).toContain("color principal");
    expect(publicRoutinePdfThemeError({
      primaryColor: "#17243A",
      secondaryColor: "#E9E2D5",
      accentColor: "#E9E2D5",
    })).toContain("color de acento");
  });

  it("renders a valid PDF for a routine without exercises", async () => {
    const bytes = await generatePublicRoutinePdf(
      snapshot({ exercises: [], routine: { ...snapshot().routine, days: 1, estimatedMinutes: 0 } }),
    );

    expectValidPdf(bytes);
  });

  it("renders a routine-only instructional exercise without prescription metrics", async () => {
    const bytes = await generatePublicRoutinePdf(
      snapshot({
        exercises: [{
          dayNumber: 1,
          orderIndex: 0,
          name: "Respiración diafragmática",
          description: "Acostate boca arriba y expandí el abdomen al inhalar.",
          sets: 0,
          reps: null,
          time: null,
          restSeconds: 0,
          intensityPercent: null,
          setsDetail: [],
        }],
      }),
    );

    expectValidPdf(bytes);
  });

  it("renders dataset combinations of reps, time, weight and intensity without failing", async () => {
    const bytes = await generatePublicRoutinePdf(
      snapshot({
        exercises: [
          {
            dayNumber: 1,
            orderIndex: 0,
            name: "Plancha",
            sets: 1,
            reps: null,
            time: "45s",
            restSeconds: 0,
            intensityPercent: null,
            setsDetail: [{ setNumber: 1, reps: null, weightKg: null, unit: "time", durationSeconds: 45 }],
          },
        ],
      }),
    );

    expectValidPdf(bytes);
  });

  it("keeps exercise instructions together with their selected series format", async () => {
    const bytes = await generatePublicRoutinePdf(
      snapshot({
        exercises: [{
          dayNumber: 1,
          orderIndex: 0,
          name: "Sentadilla pausada",
          description: "Descendé en tres segundos y sostené abajo.",
          sets: 2,
          reps: 8,
          time: null,
          restSeconds: 60,
          intensityPercent: null,
          setsDetail: [
            { setNumber: 1, reps: 8, weightKg: 20, unit: "reps", durationSeconds: null },
            { setNumber: 2, reps: 8, weightKg: 22, unit: "reps", durationSeconds: null },
          ],
        }],
      }),
    );

    expectValidPdf(bytes);
  });

  it("paginates a long free-text exercise instead of overflowing the page", async () => {
    const description = Array.from({ length: 700 }, () => "Mantené una postura estable y controlá cada movimiento.").join(" ");
    const bytes = await generatePublicRoutinePdf(
      snapshot({
        exercises: [{
          dayNumber: 1,
          orderIndex: 0,
          name: "Indicaciones extensas",
          description,
          sets: 0,
          reps: null,
          time: null,
          restSeconds: 0,
          intensityPercent: null,
          setsDetail: [],
        }],
      }),
    );
    const pageCount = Number(/\/Count (\d+)/.exec(bytes.toString("latin1"))?.[1] ?? "0");

    expectValidPdf(bytes);
    expect(pageCount).toBeGreaterThan(1);
  });

  it("handles accented and emoji content through the Unicode font path", async () => {
    const bytes = await generatePublicRoutinePdf(
      snapshot({
        trainer: { ...snapshot().trainer, name: "Entrenador Ñandú 💪" },
        routine: { ...snapshot().routine, name: "Rutina de miércoles · alta intensidad" },
      }),
    );

    expectValidPdf(bytes);
  });

  it("reuses the provided font instead of resolving the bundled one", async () => {
    const bundledFont = await generatePublicRoutinePdf(snapshot());
    expectValidPdf(bundledFont);

    // Any non-TTF bytes must be rejected by PDFKit, proving options.font is used.
    await expect(generatePublicRoutinePdf(snapshot(), { font: Buffer.from("not-a-font") })).rejects.toBeDefined();
  });
});

describe("public routine PDF branding", () => {
  it("prints the brand signature the product asks for", () => {
    expect(PDF_BRAND_SIGNATURE).toBe("Powered by EntrenaMOS | SIMos");
  });

  it("derives a monogram from the trainer name", () => {
    expect(trainerMonogram("Coach Ana")).toBe("CA");
    expect(trainerMonogram("Ana")).toBe("AN");
    expect(trainerMonogram("  ")).toBe("?");
  });

  it("embeds the trainer logo as an image object", async () => {
    const bytes = await generatePublicRoutinePdf(snapshot(), { logo: tinyPng() });

    expectValidPdf(bytes);
    expect(bytes.toString("latin1")).toContain("/Subtype /Image");
  });

  it("falls back to the monogram when the logo bytes are unusable", async () => {
    const bytes = await generatePublicRoutinePdf(snapshot(), { logo: Buffer.from("not an image") });

    expectValidPdf(bytes);
    expect(bytes.toString("latin1")).not.toContain("/Subtype /Image");
  });

  it("embeds the logo once instead of duplicating it on every page", async () => {
    const longRoutine = snapshot({
      exercises: Array.from({ length: 40 }, (_, index) => ({
        dayNumber: index + 1,
        orderIndex: 0,
        name: `Ejercicio ${index + 1}`,
        sets: 3,
        reps: 10,
        time: null,
        restSeconds: 60,
        intensityPercent: 70,
        setsDetail: [],
      })),
    });
    const imageObjects = (pdf: Buffer) => pdf.toString("latin1").match(/\/Subtype \/Image/g)?.length ?? 0;

    const onePage = await generatePublicRoutinePdf(snapshot(), { logo: tinyPng() });
    const manyPages = await generatePublicRoutinePdf(longRoutine, { logo: tinyPng() });

    expectValidPdf(manyPages);
    const pageCount = Number(/\/Count (\d+)/.exec(manyPages.toString("latin1"))?.[1] ?? "0");
    expect(pageCount).toBeGreaterThan(1);
    expect(imageObjects(manyPages)).toBeGreaterThan(0);
    expect(imageObjects(manyPages)).toBe(imageObjects(onePage));
  });
});
