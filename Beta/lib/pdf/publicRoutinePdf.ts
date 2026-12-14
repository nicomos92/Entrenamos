import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import PDFDocument from "pdfkit/js/pdfkit.standalone.js";

import type {
  PublicRoutineExercise,
  PublicRoutineSnapshot,
  PublicRoutineSet,
} from "@/lib/data/publicRoutine";

const PAGE_MARGIN = 48;
const CONTENT_WIDTH = 499;
const LOGO_BOX = 64;
const BODY_COLOR = "#243047";
const MUTED_COLOR = "#64748b";
const BORDER_COLOR = "#e2e8f0";
const require = createRequire(path.join(process.cwd(), "package.json"));

/** Brand signature printed at the bottom of every generated page. */
export const PDF_BRAND_SIGNATURE = "Powered by EntrenaMOS | SIMos";

export interface PublicRoutinePdfOptions {
  /** Optional absolute path or bytes for a Unicode-capable TrueType font. */
  font?: string | Buffer;
  /**
   * Logo bytes already fetched by the caller. The snapshot only stores the URL,
   * so the caller resolves it once per publication to keep this module pure.
   */
  logo?: Buffer | null;
}

/** Initials drawn in place of the logo so the header never looks unfinished. */
export function trainerMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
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
  let pageNumber = 0;

  return new Promise((resolve, reject) => {
    document.on("data", (chunk) => chunks.push(chunk));
    document.on("error", reject);
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("pageAdded", () => {
      pageNumber += 1;
      drawPageFooter(document, pageNumber);
    });

    const font = options.font ?? resolveUnicodeFont();
    if (font) document.font(font);

    document.addPage();
    drawHeader(document, snapshot, options.logo ?? null);
    drawRoutineMetadata(document, snapshot);

    for (const [dayNumber, exercises] of groupExercisesByDay(snapshot.exercises)) {
      ensureSpace(document, 72);
      drawDayHeading(document, dayNumber);
      for (const exercise of exercises) drawExercise(document, exercise);
    }

    document.end();
  });
}

function resolveUnicodeFont(): Buffer {
  const nextEntry = require.resolve("next");
  const bundledFont = path.resolve(
    path.dirname(nextEntry),
    "../compiled/@vercel/og/Geist-Regular.ttf",
  );

  if (!fs.existsSync(bundledFont)) {
    throw new Error("No se encontró la fuente Unicode incluida con Next.js.");
  }

  return fs.readFileSync(bundledFont);
}

function drawHeader(
  document: PDFDocument,
  snapshot: PublicRoutineSnapshot,
  logo: Buffer | null,
): void {
  const primaryColor = snapshot.trainer.primaryColor ?? "#2563eb";
  const secondaryColor = snapshot.trainer.secondaryColor ?? "#eff6ff";
  const logoX = PAGE_MARGIN + CONTENT_WIDTH - 20 - LOGO_BOX;
  const logoY = PAGE_MARGIN + 14;
  const textWidth = CONTENT_WIDTH - 20 - 20 - LOGO_BOX - 12;

  document.roundedRect(PAGE_MARGIN, PAGE_MARGIN, CONTENT_WIDTH, 92, 12).fillColor(secondaryColor).fill();
  document.fillColor(primaryColor).fontSize(20).text(snapshot.trainer.name, PAGE_MARGIN + 20, PAGE_MARGIN + 18, {
    width: textWidth,
    ellipsis: true,
  });
  document.fillColor(BODY_COLOR).fontSize(26).text(snapshot.routine.name, PAGE_MARGIN + 20, PAGE_MARGIN + 47, {
    width: textWidth,
    ellipsis: true,
  });
  document.fillColor(MUTED_COLOR).fontSize(9).text("Rutina p\u00fablica \u00b7 EntrenaMos", PAGE_MARGIN + 20, PAGE_MARGIN + 78);
  drawTrainerLogo(document, snapshot, logo, logoX, logoY, primaryColor);
}

function drawTrainerLogo(
  document: PDFDocument,
  snapshot: PublicRoutineSnapshot,
  logo: Buffer | null,
  x: number,
  y: number,
  primaryColor: string,
): void {
  if (logo) {
    try {
      const mimeType = logo[0] === 0xff && logo[1] === 0xd8
        ? "image/jpeg"
        : logo[0] === 0x89 && logo.toString("ascii", 1, 4) === "PNG"
          ? "image/png"
          : null;
      if (!mimeType) throw new Error("Unsupported logo image format.");
      const dataUrl = `data:${mimeType};base64,${logo.toString("base64")}`;
      document.image(dataUrl, x, y, { fit: [LOGO_BOX, LOGO_BOX], align: "center", valign: "center" });
      return;
    } catch {
      // Corrupt or unsupported image bytes must never break a publication.
    }
  }

  document.save();
  document.roundedRect(x, y, LOGO_BOX, LOGO_BOX, 10).fillColor(primaryColor).fill();
  document
    .fillColor("#ffffff")
    .fontSize(22)
    .text(trainerMonogram(snapshot.trainer.name), x, y + 21, { width: LOGO_BOX, align: "center" });
  document.restore();
}

function drawPageFooter(document: PDFDocument, pageNumber: number): void {
  const { x, y } = document;
  const footerY = document.page.height - 34;
  const bottomMargin = document.page.margins.bottom;
  // The footer lives below the content box on purpose. Without this the text
  // wrapper thinks it overflows and adds another page, recursing forever.
  document.page.margins.bottom = 0;

  document
    .moveTo(PAGE_MARGIN, footerY - 8)
    .lineTo(PAGE_MARGIN + CONTENT_WIDTH, footerY - 8)
    .lineWidth(0.5)
    .strokeColor(BORDER_COLOR)
    .stroke();
  document.fillColor(MUTED_COLOR).fontSize(8).text(PDF_BRAND_SIGNATURE, PAGE_MARGIN, footerY, {
    width: 320,
    lineBreak: false,
  });
  document.fillColor(MUTED_COLOR).fontSize(8).text(`P\u00e1gina ${pageNumber}`, PAGE_MARGIN + 320, footerY, {
    width: CONTENT_WIDTH - 320,
    align: "right",
    lineBreak: false,
  });

  document.page.margins.bottom = bottomMargin;
  // Footer drawing must not move the flow origin used by the content below it.
  document.x = x;
  document.y = y;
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
  const instructional = Boolean(exercise.description);
  const descriptionLines = instructional ? Math.max(1, Math.ceil((exercise.description?.length ?? 0) / 90)) : 0;
  const detailLines = exercise.setsDetail.length || exercise.sets;
  const blockHeight = instructional ? 48 + descriptionLines * 13 : 34 + detailLines * lineHeight;
  ensureSpace(document, blockHeight);

  const startY = document.y;
  document.lineWidth(1).roundedRect(PAGE_MARGIN, startY, CONTENT_WIDTH, blockHeight, 8).strokeColor(BORDER_COLOR).stroke();
  document.fillColor(BODY_COLOR).fontSize(12).text(exercise.name, PAGE_MARGIN + 14, startY + 12, { width: 340 });
  if (instructional) {
    document.fillColor(MUTED_COLOR).fontSize(9).text(exercise.description ?? "", PAGE_MARGIN + 14, startY + 31, { width: 460 });
    document.y = startY + blockHeight + 12;
    return;
  }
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
