import { NextResponse } from "next/server";

import { downloadActivePublicRoutinePdf } from "@/lib/data/publicRoutineStorage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ token: string }>;
};

function notFoundResponse(): NextResponse {
  return new NextResponse("PDF no encontrado", { status: 404 });
}

function safeFilename(token: string): string {
  return `rutina-${token.slice(0, 12)}.pdf`;
}

export async function GET(_request: Request, context: RouteContext): Promise<NextResponse> {
  const { token } = await context.params;

  // Tokens are generated as 48 lowercase hexadecimal characters. Reject malformed
  // values before touching Supabase and keep all invalid states indistinguishable.
  if (!/^[a-f0-9]{48}$/.test(token)) return notFoundResponse();

  try {
    const pdfBytes = await downloadActivePublicRoutinePdf(token);
    if (!pdfBytes) return notFoundResponse();

    // Convert the Node Buffer to an exact ArrayBuffer so NextResponse receives
    // a standards-compliant BodyInit without changing the PDF bytes.
    const body = pdfBytes.buffer.slice(
      pdfBytes.byteOffset,
      pdfBytes.byteOffset + pdfBytes.byteLength,
    ) as ArrayBuffer;

    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeFilename(token)}"`,
        "Cache-Control": "public, no-cache, must-revalidate",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new NextResponse("No se pudo obtener el PDF", { status: 500 });
  }
}
