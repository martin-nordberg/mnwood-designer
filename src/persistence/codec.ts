/**
 * Reading and writing .mnwd bytes [FILE-01..04, FILE-09, R-4]: gzip detection, JSON parsing,
 * the version check, migrations and Valibot validation. No I/O here; see files.ts.
 */

import * as v from "valibot";
import { FORMAT_VERSION } from "../model/factory.ts";
import { type JsonObject, migrate } from "../model/migrations/index.ts";
import { envelopeSchema, validateFile } from "../model/schema.ts";
import type { MnwdFile } from "../model/types.ts";

export type DecodeResult =
  | { ok: true; file: MnwdFile; gzipped: boolean; bytes: number; migratedFrom?: number }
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
  if (!envelope.success) {
    return fail(
      "This is not an Emmenwood Designer model.",
      envelope.issues.map((i) => `${v.getDotPath(i) ?? ""}: ${i.message}`),
    );
  }
  if (envelope.output.formatVersion > FORMAT_VERSION) {
    return fail(
      `This model was saved by a newer version of Emmenwood Designer (${envelope.output.appVersion}). ` +
        "Reload the app to update it, then open the model again.",
    );
  }

  const migrated = migrate(json as JsonObject);
  if (!migrated.ok)
    return fail("The model file could not be upgraded to this version.", [migrated.message]);

  const valid = validateFile(migrated.file);
  if (!valid.ok) return fail("The model file is damaged or incomplete.", valid.issues);
  return {
    ok: true,
    file: valid.file,
    gzipped,
    bytes: bytes.length,
    ...(migrated.from < FORMAT_VERSION ? { migratedFrom: migrated.from } : {}),
  };
}

/** Encode a model file. Plain, readable JSON unless `compress` is set (R-4). */
export async function encodeFile(file: MnwdFile, compress: boolean): Promise<Uint8Array> {
  const bytes = new TextEncoder().encode(`${JSON.stringify(file, null, compress ? 0 : 2)}\n`);
  return compress ? gzip(bytes) : bytes;
}
