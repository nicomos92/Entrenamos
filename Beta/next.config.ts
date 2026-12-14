import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The standalone PDFKit build embeds its standard font metrics. The Unicode
  // Geist font is still loaded from Next.js at runtime through a dynamic path.
  outputFileTracingIncludes: {
    "/*": [
      "./node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf",
    ],
  },
};

export default nextConfig;
