/**
 * Reading and writing .mnwd bytes [FILE-01..04, FILE-09, R-4]: gzip detection, JSON parsing,
 * Valibot validation and the version check. No I/O here; see files.ts.
 */

import * as v from "valibot";
import { CURRENT_FORMAT_VERSION, envelopeSchema, fileSchemaV1, type MnwdFileV1 } from "./schema.ts";

export type DecodeResult =
  | { ok: true; file: MnwdFileV1; gzipped: boolean; bytes: number }
  | { ok: false; message: string; details: string[] };

const GZIP_MAGIC = [0x1f, 0x8b] as const;

export function isGzip(bytes: Uint8Array): boolean {
  return bytes[0] === GZIP_MAGIC[0] && bytes[1] === GZIP_MAGIC[1];
}

async function pipeThrough(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export const gunzip = (bytes: Uint8Array) => pipeThrough(bytes, new DecompressionStream("gzip"));
export const gzip = (bytes: Uint8Array) => pipeThrough(bytes, new CompressionStream("gzip"));

const fail = (message: string, details: string[] = []): DecodeResult => ({
  ok: false,
  message,
  details,
});

/** Decode a file's bytes. Never throws; a failure explains itself [NFR-22]. */
export async function decodeFile(bytes: Uint8Array): Promise<DecodeResult> {
  const gzipped = isGzip(bytes);
  let text: string;
  try {
    const raw = gzipped ? await gunzip(bytes) : bytes;
    text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    return fail(
      gzipped ? "The file is damaged: it could not be decompressed." : "The file is not text.",
    );
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return fail("This is not an Emmenwood Designer model: the file is not valid JSON.", [
      String(e),
    ]);
  }

  const envelope = v.safeParse(envelopeSchema, json);
  if (!envelope.success)
    return fail("This is not an Emmenwood Designer model.", issues(envelope.issues));
  if (envelope.output.formatVersion > CURRENT_FORMAT_VERSION) {
    return fail(
      `This model was saved by a newer version of Emmenwood Designer (${envelope.output.appVersion}). ` +
        "Reload the app to update it, then open the model again.",
    );
  }
  // Migrations from older versions run here, step by step (design §15.1). None exist yet.

  const parsed = v.safeParse(fileSchemaV1, json);
  if (!parsed.success)
    return fail("The model file is damaged or incomplete.", issues(parsed.issues));
  return { ok: true, file: parsed.output, gzipped, bytes: bytes.length };
}

function issues(list: readonly v.BaseIssue<unknown>[]): string[] {
  return list.slice(0, 10).map((i) => {
    const path = v.getDotPath(i);
    return path ? `${path}: ${i.message}` : i.message;
  });
}

/** Encode a model file. Plain, readable JSON unless `compress` is set (R-4). */
export async function encodeFile(file: MnwdFileV1, compress: boolean): Promise<Uint8Array> {
  const bytes = new TextEncoder().encode(`${JSON.stringify(file, null, compress ? 0 : 2)}\n`);
  return compress ? gzip(bytes) : bytes;
}
