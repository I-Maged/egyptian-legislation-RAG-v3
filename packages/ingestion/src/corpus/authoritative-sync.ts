import { readFile } from "fs/promises";
import { join } from "path";

import type { CanonicalCorpus } from "@egyptian-law/core";

import {
  assertEmbeddingIntegrity,
  type EmbeddingArtifact,
} from "../embeddings/integrity";

import {
  loadCanonicalCorpora,
  type LoadedCanonicalCorpus,
} from "./load-canonical";

export interface ReindexManifestCorpus {
  path: string;
  document_id: string;
  law_name: string;
  law_number: string | null;
  year: string | null;
  chunk_count: number;
  parser_version: string | null;
  normalization_version: string | null;
  embedding_path: string;
}

export interface ReindexManifest {
  schema_version: string;
  index_version: string;
  source: {
    canonical_directory: string;
    document_count: number;
    chunk_count: number;
  };
  embedding: {
    model: string;
    dimensions: number;
  };
  corpora: ReindexManifestCorpus[];
}

/** The ID sets the database must end up with after a normal reindex. */
export interface CorpusIds {
  documentIds: Set<string>;
  chunkIds: Set<string>;
  embeddingChunkIds: Set<string>;
}

/** A citation that would block pruning of a stale chunk. */
export interface StaleCitationRef {
  chunkId: string;
  documentId: string;
  lawName: string;
}

/**
 * Everything the orchestrator needs from the database. Production supplies a
 * Prisma-backed store; unit tests supply an in-memory one so step ordering and
 * ID-set verification can be checked without a shared database.
 */
export interface CorpusStore {
  getIds(): Promise<CorpusIds>;
  upsertCorpus(corpus: CanonicalCorpus): Promise<void>;
  upsertEmbeddings(artifact: EmbeddingArtifact): Promise<void>;
  findCitationsByChunkIds(chunkIds: string[]): Promise<StaleCitationRef[]>;
  prune(input: {
    documentIds: string[];
    chunkIds: string[];
  }): Promise<void>;
}

export interface ExpectedCorpus {
  manifest: ReindexManifest;
  loaded: LoadedCanonicalCorpus[];
  artifacts: EmbeddingArtifact[];
  documentIds: Set<string>;
  chunkIds: Set<string>;
}

export interface ReindexReport {
  documentIds: string[];
  chunkIds: string[];
  embeddingChunkIds: string[];
  prunedDocumentIds: string[];
  prunedChunkIds: string[];
}

/** Thrown when a stale chunk is still referenced by a saved citation. */
export class StaleCitedChunksError extends Error {
  readonly refs: StaleCitationRef[];

  constructor(refs: StaleCitationRef[]) {
    super(formatStaleCitationError(refs));
    this.name = "StaleCitedChunksError";
    this.refs = refs;
  }
}

function formatStaleCitationError(refs: StaleCitationRef[]): string {
  const byDocument = new Map<string, { lawName: string; chunkIds: string[] }>();

  for (const ref of refs) {
    const entry = byDocument.get(ref.documentId) ?? {
      lawName: ref.lawName,
      chunkIds: [],
    };
    entry.chunkIds.push(ref.chunkId);
    byDocument.set(ref.documentId, entry);
  }

  const details = [...byDocument.entries()]
    .map(
      ([documentId, entry]) =>
        `document "${entry.lawName}" (${documentId})` +
        `: ${entry.chunkIds.join(", ")}`,
    )
    .join("; ");

  return (
    `Refusing to prune: ${refs.length} stale chunk(s) are still cited by ` +
    `saved answers (${details}). No changes were made.`
  );
}

export async function readManifest(path: string): Promise<ReindexManifest> {
  const manifest = JSON.parse(await readFile(path, "utf8")) as ReindexManifest;

  if (manifest.schema_version !== "1.0") {
    throw new Error(
      `Unsupported manifest schema version: ${manifest.schema_version}`,
    );
  }

  if (!manifest.source || !manifest.embedding || !Array.isArray(manifest.corpora)) {
    throw new Error(`Malformed manifest: ${path}`);
  }

  return manifest;
}

/**
 * Load the canonical corpora and the embedding artifacts named by the
 * manifest, and derive the exact document/chunk ID sets the manifest expects.
 * No database access happens here.
 */
export async function loadExpectedCorpus(
  canonicalDirectory: string,
  embeddingsDirectory: string,
): Promise<ExpectedCorpus> {
  const loaded = await loadCanonicalCorpora(canonicalDirectory);
  const manifest = await readManifest(join(embeddingsDirectory, "manifest.json"));
  const loadedByPath = new Map(
    loaded.corpora.map((item) => [item.relativePath, item]),
  );

  const artifacts: EmbeddingArtifact[] = [];
  const documentIds = new Set<string>();
  const chunkIds = new Set<string>();

  for (const entry of manifest.corpora) {
    const item = loadedByPath.get(entry.path);

    if (!item) {
      throw new Error(
        `Manifest corpus "${entry.path}" has no matching canonical corpus.`,
      );
    }

    if (item.corpus.document.id !== entry.document_id) {
      throw new Error(
        `Manifest document ID ${entry.document_id} does not match canonical ` +
          `document ${item.corpus.document.id} for "${entry.path}".`,
      );
    }

    const artifactPath = join(embeddingsDirectory, entry.embedding_path);
    const artifact = JSON.parse(
      await readFile(artifactPath, "utf8"),
    ) as EmbeddingArtifact;

    assertEmbeddingIntegrity(item.corpus, artifact);

    if (
      artifact.model !== manifest.embedding.model ||
      artifact.dimensions !== manifest.embedding.dimensions
    ) {
      throw new Error(
        `Embedding artifact "${entry.embedding_path}" does not match the ` +
          `manifest model/dimensions.`,
      );
    }

    artifacts.push(artifact);
    documentIds.add(entry.document_id);

    for (const record of artifact.records) {
      if (chunkIds.has(record.chunk_id)) {
        throw new Error(
          `Duplicate chunk ID in manifest artifacts: ${record.chunk_id}`,
        );
      }
      chunkIds.add(record.chunk_id);
    }
  }

  if (loaded.corpora.length !== manifest.corpora.length) {
    throw new Error(
      `Canonical corpus count (${loaded.corpora.length}) does not match ` +
        `manifest count (${manifest.corpora.length}).`,
    );
  }

  if (documentIds.size !== manifest.source.document_count) {
    throw new Error(
      `Manifest document count (${manifest.source.document_count}) does not ` +
        `match its corpora (${documentIds.size}).`,
    );
  }

  if (chunkIds.size !== manifest.source.chunk_count) {
    throw new Error(
      `Manifest chunk count (${manifest.source.chunk_count}) does not match ` +
        `its artifacts (${chunkIds.size}).`,
    );
  }

  return {
    manifest,
    loaded: loaded.corpora,
    artifacts,
    documentIds,
    chunkIds,
  };
}

function assertSameIds(
  label: string,
  actual: Set<string>,
  expected: Set<string>,
): void {
  const missing = [...expected].filter((id) => !actual.has(id));
  const unexpected = [...actual].filter((id) => !expected.has(id));

  if (missing.length === 0 && unexpected.length === 0) {
    return;
  }

  throw new Error(
    `${label} ID verification failed: ${missing.length} missing, ` +
      `${unexpected.length} unexpected. ` +
      (missing.length > 0 ? `Missing: ${missing.join(", ")}. ` : "") +
      (unexpected.length > 0 ? `Unexpected: ${unexpected.join(", ")}.` : ""),
  );
}

/**
 * Make the database match the manifest by ID, not by row count:
 *
 * 1. Load and validate every canonical corpus and manifest artifact.
 * 2. Compare the manifest ID sets with the database (read-only).
 * 3. Preflight citations for stale chunks and abort with no writes if any are
 *    still referenced (rag_citations.chunk_id is ON DELETE RESTRICT).
 * 4. Upsert documents, chunks and embeddings by stable ID — never delete a
 *    document before loading it.
 * 5. Prune only unreferenced stale rows, in one transaction.
 * 6. Verify the final ID sets and that every chunk has an embedding.
 */
export async function reindexDatabase(options: {
  canonicalDir: string;
  embeddingsDir: string;
  store: CorpusStore;
}): Promise<ReindexReport> {
  const expected = await loadExpectedCorpus(
    options.canonicalDir,
    options.embeddingsDir,
  );

  const before = await options.store.getIds();
  const staleChunkIds = [...before.chunkIds]
    .filter((id) => !expected.chunkIds.has(id))
    .sort();
  const staleDocumentIds = [...before.documentIds]
    .filter((id) => !expected.documentIds.has(id))
    .sort();

  // Preflight before any write so a cited stale chunk changes nothing.
  if (staleChunkIds.length > 0) {
    const refs = await options.store.findCitationsByChunkIds(staleChunkIds);
    if (refs.length > 0) {
      throw new StaleCitedChunksError(refs);
    }
  }

  for (const item of expected.loaded) {
    await options.store.upsertCorpus(item.corpus);
  }

  for (const artifact of expected.artifacts) {
    await options.store.upsertEmbeddings(artifact);
  }

  await options.store.prune({
    documentIds: staleDocumentIds,
    chunkIds: staleChunkIds,
  });

  const after = await options.store.getIds();
  assertSameIds("document", after.documentIds, expected.documentIds);
  assertSameIds("chunk", after.chunkIds, expected.chunkIds);
  assertSameIds("embedding", after.embeddingChunkIds, expected.chunkIds);

  return {
    documentIds: [...after.documentIds].sort(),
    chunkIds: [...after.chunkIds].sort(),
    embeddingChunkIds: [...after.embeddingChunkIds].sort(),
    prunedDocumentIds: staleDocumentIds,
    prunedChunkIds: staleChunkIds,
  };
}
