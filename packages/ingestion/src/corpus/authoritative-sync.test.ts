import { mkdir, mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { dirname, join } from "path";

import type { CanonicalCorpus } from "@egyptian-law/core";
import { afterEach, describe, expect, it } from "vitest";

import type { EmbeddingArtifact } from "../embeddings/integrity";

import {
  reindexDatabase,
  StaleCitedChunksError,
  type CorpusIds,
  type CorpusStore,
  type StaleCitationRef,
} from "./authoritative-sync";

const DEFAULT_EMBEDDING = Array.from({ length: 1024 }, () => 0);

function makeCorpus(documentId: string, chunkIds: string[]): CanonicalCorpus {
  return {
    schema_version: "1.0",
    document: {
      id: documentId,
      law_name: "Test Law",
      law_number: "1",
      year: "2020",
      jurisdiction: "EG",
      language: "ar",
      source_file: "test.pdf",
      metadata: {
        parser_version: "parser-v3.3.0",
        normalization_version: "parser-v3.3.0",
      },
    },
    chunks: chunkIds.map((id, index) => ({
      id,
      document_id: documentId,
      law_name: "Test Law",
      law_number: "1",
      year: "2020",
      article_number: String(index + 1),
      article_title: null,
      source_order: index + 1,
      hierarchy: [],
      text: "original text",
      text_for_embedding: "نص",
      provenance: {
        source_file: "test.pdf",
        page_start: 1,
        page_end: 1,
      },
      metadata: {
        parser_version: "parser-v3.3.0",
        normalization_version: "parser-v3.3.0",
        ocr_confidence: null,
      },
    })),
  };
}

function makeArtifact(corpus: CanonicalCorpus): EmbeddingArtifact {
  return {
    schema_version: "1.0",
    model: "bge-m3",
    dimensions: 1024,
    records: corpus.chunks.map((chunk) => ({
      chunk_id: chunk.id,
      embedding: DEFAULT_EMBEDDING,
    })),
  };
}

const createdRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    createdRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function makeFixture(
  corpora: Array<{ path: string; documentId: string; chunkIds: string[] }>,
  options: { wrongManifestDocumentId?: boolean } = {},
): Promise<{ canonicalDir: string; embeddingsDir: string }> {
  const root = await mkdtemp(join(tmpdir(), "authoritative-sync-"));
  createdRoots.push(root);

  const canonicalDir = join(root, "canonical");
  const embeddingsDir = join(root, "embeddings");

  await mkdir(canonicalDir, { recursive: true });
  await mkdir(embeddingsDir, { recursive: true });

  let chunkCount = 0;

  for (const entry of corpora) {
    const corpus = makeCorpus(entry.documentId, entry.chunkIds);
    const artifact = makeArtifact(corpus);
    chunkCount += entry.chunkIds.length;

    await writeFile(
      join(canonicalDir, entry.path),
      JSON.stringify(corpus),
      "utf8",
    );
    await writeFile(
      join(embeddingsDir, entry.path),
      JSON.stringify(artifact),
      "utf8",
    );
  }

  const manifest = {
    schema_version: "1.0",
    index_version: "test-v1",
    source: {
      canonical_directory: "data/canonical",
      document_count: corpora.length,
      chunk_count: chunkCount,
    },
    embedding: { model: "bge-m3", dimensions: 1024 },
    corpora: corpora.map((entry) => ({
      path: entry.path,
      document_id: options.wrongManifestDocumentId
        ? "wrong-document-id"
        : entry.documentId,
      law_name: "Test Law",
      law_number: "1",
      year: "2020",
      chunk_count: entry.chunkIds.length,
      parser_version: "parser-v3.3.0",
      normalization_version: "parser-v3.3.0",
      embedding_path: entry.path,
    })),
  };

  await writeFile(
    join(embeddingsDir, "manifest.json"),
    JSON.stringify(manifest),
    "utf8",
  );

  return { canonicalDir, embeddingsDir };
}

/**
 * In-memory stand-in for the Prisma store. It models the two properties the
 * orchestrator relies on: stable-ID upserts, and RESTRICT-like refusal to
 * delete a cited chunk. It is intentionally NOT a substitute for the real
 * Postgres tests of the FK behavior.
 */
class MemoryCorpusStore implements CorpusStore {
  documents = new Map<string, string>();
  chunks = new Map<string, { documentId: string; text: string }>();
  embeddings = new Map<string, string>();
  citations = new Map<string, string>();
  skippedEmbeddings = new Set<string>();
  pruneCalls = 0;

  async getIds(): Promise<CorpusIds> {
    return {
      documentIds: new Set(this.documents.keys()),
      chunkIds: new Set(this.chunks.keys()),
      embeddingChunkIds: new Set(this.embeddings.keys()),
    };
  }

  async upsertCorpus(corpus: CanonicalCorpus): Promise<void> {
    this.documents.set(corpus.document.id, corpus.document.law_name);
    for (const chunk of corpus.chunks) {
      this.chunks.set(chunk.id, {
        documentId: corpus.document.id,
        text: chunk.text,
      });
    }
  }

  async upsertEmbeddings(artifact: EmbeddingArtifact): Promise<void> {
    for (const record of artifact.records) {
      if (!this.skippedEmbeddings.has(record.chunk_id)) {
        this.embeddings.set(record.chunk_id, artifact.model);
      }
    }
  }

  async findCitationsByChunkIds(
    chunkIds: string[],
  ): Promise<StaleCitationRef[]> {
    return chunkIds
      .filter((id) => this.citations.has(id))
      .map((id) => {
        const chunk = this.chunks.get(id);
        const documentId = chunk?.documentId ?? "stale-document";

        return {
          chunkId: id,
          documentId,
          lawName: this.documents.get(documentId) ?? "Stale Law",
        };
      });
  }

  async prune(input: {
    documentIds: string[];
    chunkIds: string[];
  }): Promise<void> {
    this.pruneCalls += 1;

    for (const id of input.chunkIds) {
      if (this.citations.has(id)) {
        throw new Error("Simulated ON DELETE RESTRICT violation");
      }
    }

    for (const id of input.chunkIds) {
      this.chunks.delete(id);
      this.embeddings.delete(id);
    }

    for (const id of input.documentIds) {
      this.documents.delete(id);
    }
  }

  snapshot(): string {
    return JSON.stringify({
      documents: [...this.documents.entries()].sort(),
      chunks: [...this.chunks.entries()].sort(),
      embeddings: [...this.embeddings.entries()].sort(),
      citations: [...this.citations.entries()].sort(),
    });
  }
}

describe("reindexDatabase orchestration", () => {
  it("leaves the same rows when run twice", async () => {
    const paths = await makeFixture([
      { path: "one.json", documentId: "doc-1", chunkIds: ["chunk-1", "chunk-2"] },
    ]);
    const store = new MemoryCorpusStore();

    const first = await reindexDatabase({ ...paths, store });
    const afterFirst = store.snapshot();

    const second = await reindexDatabase({ ...paths, store });

    expect(store.snapshot()).toBe(afterFirst);
    expect(first.documentIds).toEqual(["doc-1"]);
    expect(first.chunkIds).toEqual(["chunk-1", "chunk-2"]);
    expect(second.documentIds).toEqual(first.documentIds);
    expect(second.chunkIds).toEqual(first.chunkIds);
    expect(second.embeddingChunkIds).toEqual(first.chunkIds);
  });

  it("prunes unreferenced stale documents and chunks", async () => {
    const paths = await makeFixture([
      { path: "one.json", documentId: "doc-1", chunkIds: ["chunk-1"] },
    ]);
    const store = new MemoryCorpusStore();

    store.documents.set("stale-doc", "Stale Law");
    store.chunks.set("stale-chunk", {
      documentId: "stale-doc",
      text: "old",
    });
    store.embeddings.set("stale-chunk", "bge-m3");

    const report = await reindexDatabase({ ...paths, store });

    expect(store.chunks.has("stale-chunk")).toBe(false);
    expect(store.embeddings.has("stale-chunk")).toBe(false);
    expect(store.documents.has("stale-doc")).toBe(false);
    expect(store.pruneCalls).toBe(1);
    expect(report.prunedChunkIds).toEqual(["stale-chunk"]);
    expect(report.prunedDocumentIds).toEqual(["stale-doc"]);
  });

  it("fails before any write when a stale chunk is still cited", async () => {
    const paths = await makeFixture([
      { path: "one.json", documentId: "doc-1", chunkIds: ["chunk-1"] },
    ]);
    const store = new MemoryCorpusStore();

    store.documents.set("doc-1", "Old Law Name");
    store.chunks.set("chunk-1", { documentId: "doc-1", text: "old text" });
    store.documents.set("stale-doc", "Stale Law");
    store.chunks.set("stale-chunk", {
      documentId: "stale-doc",
      text: "stale",
    });
    store.citations.set("stale-chunk", "citation-1");

    const before = store.snapshot();

    await expect(reindexDatabase({ ...paths, store })).rejects.toThrow(
      StaleCitedChunksError,
    );

    await expect(
      reindexDatabase({ ...paths, store }),
    ).rejects.toThrow(/1 stale chunk\(s\) are still cited/);
    await expect(
      reindexDatabase({ ...paths, store }),
    ).rejects.toThrow(/document "Stale Law" \(stale-doc\)/);

    expect(store.snapshot()).toBe(before);
    expect(store.pruneCalls).toBe(0);
    expect(store.chunks.get("chunk-1")?.text).toBe("old text");
  });

  it("rejects a manifest that disagrees with the canonical corpus", async () => {
    const paths = await makeFixture(
      [{ path: "one.json", documentId: "doc-1", chunkIds: ["chunk-1"] }],
      { wrongManifestDocumentId: true },
    );

    await expect(
      reindexDatabase({ ...paths, store: new MemoryCorpusStore() }),
    ).rejects.toThrow(/does not match canonical document/);
  });

  it("verifies by ID set that every expected chunk has an embedding", async () => {
    const paths = await makeFixture([
      { path: "one.json", documentId: "doc-1", chunkIds: ["chunk-1"] },
    ]);
    const store = new MemoryCorpusStore();
    store.skippedEmbeddings.add("chunk-1");

    await expect(reindexDatabase({ ...paths, store })).rejects.toThrow(
      /embedding ID verification failed: 1 missing/,
    );
  });
});
