import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The PDF renderer reads Next.js' bundled Geist font at runtime through a
  // dynamic path that the tracer cannot see. Include it in every server bundle.
  outputFileTracingIncludes: {
    // PDFKit loads its built-in AFM metrics and color profile from disk at runtime.
    "/*": [
      "./node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf",
      "./node_modules/pdfkit/js/data/**/*",
    ],
  },
};

export default nextConfig;
