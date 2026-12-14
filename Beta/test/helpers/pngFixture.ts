/**
 * 1x1 transparent PNG used to exercise the logo embedding path without
 * checking a binary fixture into the repository.
 */
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

export function tinyPng(): Buffer {
  return Buffer.from(TINY_PNG_BASE64, "base64");
}

export function pngResponse(): Response {
  return new Response(new Uint8Array(tinyPng()), {
    status: 200,
    headers: { "content-type": "image/png" },
  });
}
