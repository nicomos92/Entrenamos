import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import PDFDocument from "pdfkit";

import type {
  PublicRoutineExercise,
  PublicRoutineSnapshot,
  PublicRoutineSet,
} from "@/lib/data/publicRoutine";

const PAGE_MARGIN = 48;
const BODY_COLOR = "#243047";
const MUTED_COLOR = "#64748b";
const BORDER_COLOR = "#e2e8f0";
const require = createRequire(path.join(process.cwd(), "package.json"));

export interface PublicRoutinePdfOptions {
  /** Optional absolute path or bytes for a Unicode-capable TrueType font. */
  font?: string | Buffer;
}

/** Generates a PDF from one immutable, privacy-safe public routine snapshot. */
export function generatePublicRoutinePdf(
  snapshot: PublicRoutineSnapshot,
  options: PublicRoutinePdfOptions = {},
): Promise<Buffer> {
  const document = new PDFDocument({
    autoFirstPage: false,
    bufferPages: true,
    margin: PAGE_MARGIN,
    size: "A4",
    info: {
      Author: snapshot.trainer.name,
      Creator: "EntrenaMos",
      Title: snapshot.routine.name,
      Subject: "Rutina de entrenamiento",
    },
  });
  const chunks: Buffer[] = [];

  return new Promise((resolve, reject) => {
    document.on("data", (chunk) => chunks.push(chunk));
    document.on("error", reject);
    document.on("end", () => resolve(Buffer.concat(chunks)));

    const font = options.font ?? resolveUnicodeFont();
    if (font) document.font(font);

    document.addPage();
    drawHeader(document, snapshot);
    drawRoutineMetadata(document, snapshot);

    for (const [dayNumber, exercises] of groupExercisesByDay(snapshot.exercises)) {
      ensureSpace(document, 72);
      drawDayHeading(document, dayNumber);
      for (const exercise of exercises) drawExercise(document, exercise);
    }

    document.end();
  });
}

function resolveUnicodeFont(): string {
  const nextEntry = require.resolve("next");
  const bundledFont = path.resolve(
    path.dirname(nextEntry),
    "../compiled/@vercel/og/Geist-Regular.ttf",
  );

  if (!fs.existsSync(bundledFont)) {
    throw new Error("No se encontró la fuente Unicode incluida con Next.js.");
  }

  return bundledFont;
}

function drawHeader(document: PDFDocument, snapshot: PublicRoutineSnapshot): void {
  const primaryColor = snapshot.trainer.primaryColor ?? "#2563eb";
  const secondaryColor = snapshot.trainer.secondaryColor ?? "#eff6ff";

  document.roundedRect(PAGE_MARGIN, PAGE_MARGIN, 499, 92, 12).fillColor(secondaryColor).fill();
  document.fillColor(primaryColor).fontSize(20).text(snapshot.trainer.name, PAGE_MARGIN + 20, PAGE_MARGIN + 18);
  document.fillColor(BODY_COLOR).fontSize(26).text(snapshot.routine.name, PAGE_MARGIN + 20, PAGE_MARGIN + 47, {
    width: 455,
    ellipsis: true,
  });
  document.fillColor(MUTED_COLOR).fontSize(9).text("Rutina p\u00fablica \u00b7 EntrenaMos", PAGE_MARGIN + 20, PAGE_MARGIN + 78);
}

function drawRoutineMetadata(document: PDFDocument, snapshot: PublicRoutineSnapshot): void {
  document.moveDown(2);
  document.fillColor(BODY_COLOR).fontSize(11).text(snapshot.routine.goal || "Objetivo no especificado");
  document.fillColor(MUTED_COLOR).fontSize(10).text([
    `${snapshot.routine.days} ${snapshot.routine.days === 1 ? "d\u00eda" : "d\u00edas"}`,
    `${snapshot.routine.estimatedMinutes} min estimados`,
    formatDateRange(snapshot.routine.startDate, snapshot.routine.endDate),
  ].filter(Boolean).join("  \u00b7  "));
  document.moveDown(1.5);
}

function drawDayHeading(document: PDFDocument, dayNumber: number): void {
  document.fillColor("#2563eb").fontSize(15).text(`D\u00eda ${dayNumber}`);
  document.moveDown(0.4);
}

function drawExercise(document: PDFDocument, exercise: PublicRoutineExercise): void {
  const lineHeight = 16;
  const detailLines = exercise.setsDetail.length || exercise.sets;
  const blockHeight = 34 + detailLines * lineHeight;
  ensureSpace(document, blockHeight);

  const startY = document.y;
  document.lineWidth(1).roundedRect(PAGE_MARGIN, startY, 499, blockHeight, 8).strokeColor(BORDER_COLOR).stroke();
  document.fillColor(BODY_COLOR).fontSize(12).text(exercise.name, PAGE_MARGIN + 14, startY + 12, { width: 340 });
  document.fillColor(MUTED_COLOR).fontSize(9).text(formatExerciseSummary(exercise), PAGE_MARGIN + 14, startY + 28, { width: 460 });
  exercise.setsDetail.forEach((set, index) => {
    document.fillColor(BODY_COLOR).fontSize(9).text(formatSet(set, index), PAGE_MARGIN + 24, startY + 48 + index * lineHeight, { width: 450 });
  });
  document.y = startY + blockHeight + 12;
}

function ensureSpace(document: PDFDocument, requiredHeight: number): void {
  const bottom = document.page.height - document.page.margins.bottom;
  if (document.y + requiredHeight > bottom) document.addPage();
}

function groupExercisesByDay(exercises: PublicRoutineExercise[]): Map<number, PublicRoutineExercise[]> {
  const grouped = new Map<number, PublicRoutineExercise[]>();
  for (const exercise of [...exercises].sort((a, b) => a.dayNumber - b.dayNumber || a.orderIndex - b.orderIndex)) {
    const dayExercises = grouped.get(exercise.dayNumber) ?? [];
    dayExercises.push(exercise);
    grouped.set(exercise.dayNumber, dayExercises);
  }
  return grouped;
}

function formatExerciseSummary(exercise: PublicRoutineExercise): string {
  return [
    `${exercise.sets} ${exercise.sets === 1 ? "serie" : "series"}`,
    exercise.reps === null ? null : `${exercise.reps} repeticiones`,
    exercise.time,
    exercise.restSeconds ? `${exercise.restSeconds}s descanso` : null,
    exercise.intensityPercent === null ? null : `${exercise.intensityPercent}% intensidad`,
  ].filter(Boolean).join("  \u00b7  ");
}

function formatSet(set: PublicRoutineSet, index: number): string {
  const prescription = set.unit === "time"
    ? `${set.durationSeconds ?? "\u2014"} segundos`
    : `${set.reps ?? "\u2014"} repeticiones`;
  const weight = set.weightKg === null ? null : `${set.weightKg} kg`;
  return `Serie ${index + 1}: ${prescription}${weight ? `  \u00b7  ${weight}` : ""}`;
}

function formatDateRange(startDate: string | null, endDate: string | null): string | null {
  if (!startDate && !endDate) return null;
  return [startDate, endDate].filter(Boolean).join(" \u2192 ");
}
