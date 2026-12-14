import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit/js/pdfkit.standalone.js";

import type {
  PublicRoutineExercise,
  PublicRoutinePdfTheme,
  PublicRoutineSnapshot,
  PublicRoutineSet,
} from "@/lib/data/publicRoutine";
import { DEFAULT_PUBLIC_ROUTINE_PDF_THEME } from "@/lib/data/publicRoutine";

const PAGE_MARGIN = 48;
const CONTENT_WIDTH = 499;
const LOGO_BOX = 64;
const BODY_COLOR = "#243047";
const MUTED_COLOR = "#64748b";
const BORDER_COLOR = "#e2e8f0";
const DEFAULT_PRIMARY_COLOR = DEFAULT_PUBLIC_ROUTINE_PDF_THEME.primaryColor;
const DEFAULT_SECONDARY_COLOR = DEFAULT_PUBLIC_ROUTINE_PDF_THEME.secondaryColor;
const DEFAULT_ACCENT_COLOR = DEFAULT_PUBLIC_ROUTINE_PDF_THEME.accentColor;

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
      drawDayHeading(document, dayNumber, snapshot);
      for (const exercise of exercises) drawExercise(document, exercise, snapshot);
    }

    document.end();
  });
}

function resolveUnicodeFont(): Buffer {
  const bundledFont = path.join(
    process.cwd(),
    "node_modules",
    "next",
    "dist",
    "compiled",
    "@vercel",
    "og",
    "Geist-Regular.ttf",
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
  const theme = resolvePdfTheme(snapshot);
  const primaryColor = theme.primaryColor;
  const secondaryColor = safeBackgroundColor(theme.secondaryColor);
  const accentColor = theme.accentColor;
  const logoX = PAGE_MARGIN + CONTENT_WIDTH - 20 - LOGO_BOX;
  const logoY = PAGE_MARGIN + 14;
  const textWidth = CONTENT_WIDTH - 20 - 20 - LOGO_BOX - 12;

  document.roundedRect(PAGE_MARGIN, PAGE_MARGIN, CONTENT_WIDTH, 104, 12).fillColor(secondaryColor).fill();
  document.save();
  document.roundedRect(PAGE_MARGIN, PAGE_MARGIN, 7, 104, 3).fillColor(primaryColor).fill();
  document.roundedRect(PAGE_MARGIN + 7, PAGE_MARGIN + 14, 3, 76, 1).fillColor(accentColor).fill();
  document.restore();
  document.fillColor(primaryColor).fontSize(9).text("PLAN DE ENTRENAMIENTO", PAGE_MARGIN + 20, PAGE_MARGIN + 14, {
    width: textWidth,
    ellipsis: true,
  });
  document.fillColor(BODY_COLOR).fontSize(22).text(snapshot.routine.name, PAGE_MARGIN + 20, PAGE_MARGIN + 31, {
    width: textWidth,
    ellipsis: true,
  });
  document.fillColor(MUTED_COLOR).fontSize(10).text(`Preparada por ${snapshot.trainer.name}`, PAGE_MARGIN + 20, PAGE_MARGIN + 62, {
    width: textWidth,
    ellipsis: true,
  });
  document.fillColor(MUTED_COLOR).fontSize(8).text("ENTRENAMIENTO · SALUD · BIENESTAR", PAGE_MARGIN + 20, PAGE_MARGIN + 83);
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
  const secondaryColor = safeBackgroundColor(resolvePdfTheme(snapshot).secondaryColor);
  const startY = document.y + 18;
  const metadata = [
    `${snapshot.routine.days} ${snapshot.routine.days === 1 ? "d\u00eda" : "d\u00edas"}`,
    `${snapshot.routine.estimatedMinutes} min estimados`,
    formatDateRange(snapshot.routine.startDate, snapshot.routine.endDate),
  ].filter((value): value is string => Boolean(value));

  document.fillColor(BODY_COLOR).fontSize(11).text(snapshot.routine.goal || "Objetivo no especificado", PAGE_MARGIN, startY);
  document.fillColor(MUTED_COLOR).fontSize(9).text(metadata.join("  \u00b7  "), PAGE_MARGIN, startY + 17, {
    width: CONTENT_WIDTH,
    ellipsis: true,
  });
  document.moveTo(PAGE_MARGIN, startY + 39).lineTo(PAGE_MARGIN + CONTENT_WIDTH, startY + 39)
    .lineWidth(1).strokeColor(secondaryColor).stroke();
  document.y = startY + 52;
}

function drawDayHeading(document: PDFDocument, dayNumber: number, snapshot: PublicRoutineSnapshot): void {
  const theme = resolvePdfTheme(snapshot);
  const primaryColor = theme.primaryColor;
  const secondaryColor = safeBackgroundColor(theme.secondaryColor);
  const headingY = document.y + 2;
  document.roundedRect(PAGE_MARGIN, headingY, CONTENT_WIDTH, 25, 5).fillColor(secondaryColor).fill();
  document.roundedRect(PAGE_MARGIN, headingY, 4, 25, 2).fillColor(theme.accentColor).fill();
  document.fillColor(primaryColor).fontSize(11).text(`D\u00cdA ${String(dayNumber).padStart(2, "0")}`, PAGE_MARGIN + 10, headingY + 7);
  document.y = headingY + 35;
}

function drawExercise(
  document: PDFDocument,
  exercise: PublicRoutineExercise,
  snapshot: PublicRoutineSnapshot,
): void {
  const theme = resolvePdfTheme(snapshot);
  const primaryColor = theme.primaryColor;
  const secondaryColor = safeBackgroundColor(theme.secondaryColor);
  const contentX = PAGE_MARGIN + 14;
  const contentWidth = CONTENT_WIDTH - 28;
  const freeText = isFreeTextExercise(exercise);
  const hasPrescription = exercise.setsDetail.length > 0 || exercise.sets > 0;
  const description = exercise.description?.trim() ?? "";
  const summary = hasPrescription ? formatExerciseSummary(exercise) : "";
  drawExerciseHeading(document, exercise.name, summary, primaryColor, secondaryColor, theme.accentColor);

  if (description) {
    drawInstructionPages(document, exercise.name, description, primaryColor, secondaryColor, theme.accentColor, contentX, contentWidth);
  } else if (freeText) {
    document.fillColor(MUTED_COLOR).fontSize(9).text("Indicaci\u00f3n libre", contentX, document.y);
    document.y += 16;
  }

  if (!freeText) {
    drawSetRows(document, exercise, primaryColor, secondaryColor, theme.accentColor, contentX, contentWidth);
  }
  document.y += 7;
}

function drawExerciseHeading(
  document: PDFDocument,
  name: string,
  summary: string,
  primaryColor: string,
  secondaryColor: string,
  accentColor: string,
  continuation = false,
): void {
  ensureSpace(document, 42);
  const y = document.y;
  document.roundedRect(PAGE_MARGIN, y, CONTENT_WIDTH, 38, 6).fillColor(secondaryColor).fill();
  document.save();
  document.roundedRect(PAGE_MARGIN, y, 3, 38, 2).fillColor(primaryColor).fill();
  document.roundedRect(PAGE_MARGIN + 4, y + 7, 2, 24, 1).fillColor(accentColor).fill();
  document.restore();
  document.fillColor(BODY_COLOR).fontSize(10).text(
    continuation ? `${name} (continuaci\u00f3n)` : name,
    PAGE_MARGIN + 14,
    y + (summary ? 6 : 12),
    { width: CONTENT_WIDTH - 28, ellipsis: true },
  );
  if (summary) {
    document.fillColor(primaryColor).fontSize(8).text(summary, PAGE_MARGIN + 14, y + 23, {
      width: CONTENT_WIDTH - 28,
      ellipsis: true,
    });
  }
  document.y = y + 45;
}

function drawInstructionPages(
  document: PDFDocument,
  name: string,
  description: string,
  primaryColor: string,
  secondaryColor: string,
  accentColor: string,
  contentX: number,
  contentWidth: number,
): void {
  const lines = wrapTextLines(document, description, contentWidth - 14, 9);
  let lineIndex = 0;

  while (lineIndex < lines.length) {
    if (ensureSpace(document, 48)) {
      drawExerciseHeading(document, name, "", primaryColor, secondaryColor, accentColor, true);
    }
    const availableHeight = document.page.height - document.page.margins.bottom - document.y - 14;
    const maxLines = Math.max(1, Math.floor((availableHeight - 10) / 13));
    const pageLines = lines.slice(lineIndex, lineIndex + maxLines);
    const boxHeight = pageLines.length * 13 + 10;
    const y = document.y;
    document.roundedRect(contentX, y, contentWidth, boxHeight, 4).fillColor(secondaryColor).fill();
    document.fillColor(BODY_COLOR).fontSize(9).text(pageLines.join("\n"), contentX + 7, y + 5, {
      width: contentWidth - 14,
      lineGap: 2,
    });
    document.y = y + boxHeight + 8;
    lineIndex += pageLines.length;
  }
}

function drawSetRows(
  document: PDFDocument,
  exercise: PublicRoutineExercise,
  primaryColor: string,
  secondaryColor: string,
  accentColor: string,
  contentX: number,
  contentWidth: number,
): void {
  for (const sets of chunk(exercise.setsDetail, 3)) {
    if (ensureSpace(document, 28)) {
      drawExerciseHeading(document, exercise.name, "", primaryColor, secondaryColor, accentColor, true);
    }
    const rowY = document.y;
    const gap = 7;
    const cellWidth = (contentWidth - gap * 2) / 3;
    sets.forEach((set, columnIndex) => {
      const cellX = contentX + columnIndex * (cellWidth + gap);
      document.roundedRect(cellX, rowY, cellWidth, 21, 4).fillColor(secondaryColor).fill();
      document.fillColor(MUTED_COLOR).fontSize(7).text(`SERIE ${set.setNumber}`, cellX + 6, rowY + 3, {
        width: cellWidth - 12,
        ellipsis: true,
      });
      document.fillColor(BODY_COLOR).fontSize(8).text(formatSet(set, set.setNumber - 1), cellX + 6, rowY + 11, {
        width: cellWidth - 12,
        ellipsis: true,
      });
    });
    document.y = rowY + 28;
  }
}

function resolvePdfTheme(snapshot: PublicRoutineSnapshot): PublicRoutinePdfTheme {
  return {
    primaryColor: safeHexColor(snapshot.pdfTheme?.primaryColor ?? null, DEFAULT_PRIMARY_COLOR),
    secondaryColor: safeHexColor(snapshot.pdfTheme?.secondaryColor ?? null, DEFAULT_SECONDARY_COLOR),
    accentColor: safeHexColor(snapshot.pdfTheme?.accentColor ?? null, DEFAULT_ACCENT_COLOR),
  };
}

function wrapTextLines(document: PDFDocument, value: string, width: number, fontSize: number): string[] {
  const lines: string[] = [];
  for (const paragraph of value.split(/\r?\n/)) {
    let currentLine = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (document.widthOfString(candidate, { fontSize }) <= width) {
        currentLine = candidate;
      } else if (!currentLine) {
        let fragment = "";
        for (const character of word) {
          if (fragment && document.widthOfString(fragment + character, { fontSize }) > width) {
            lines.push(fragment);
            fragment = character;
          } else {
            fragment += character;
          }
        }
        currentLine = fragment;
      } else {
        lines.push(currentLine);
        currentLine = word;
      }
    }
    if (currentLine) lines.push(currentLine);
  }
  return lines.length ? lines : [""];
}

function isFreeTextExercise(exercise: PublicRoutineExercise): boolean {
  return exercise.sets === 0 && exercise.reps === null && !exercise.time && exercise.setsDetail.length === 0;
}

function safeHexColor(value: string | null, fallback: string): string {
  return value && /^#[\da-f]{6}$/i.test(value) ? value : fallback;
}

function safeBackgroundColor(color: string): string {
  const channels = color.slice(1).match(/[\da-f]{2}/gi)?.map((channel) => Number.parseInt(channel, 16)) ?? [];
  if (channels.length !== 3) return DEFAULT_SECONDARY_COLOR;
  const luminance = channels.reduce((total, channel) => total + channel / 255, 0) / 3;
  if (luminance >= 0.82) return color;
  const tinted = channels.map((channel) => Math.round(channel + (255 - channel) * 0.9));
  return `#${tinted.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function chunk<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

function ensureSpace(document: PDFDocument, requiredHeight: number): boolean {
  const bottom = document.page.height - document.page.margins.bottom;
  if (document.y + requiredHeight > bottom) {
    document.addPage();
    return true;
  }
  return false;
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
