# Phase 2 — Re-index

The canonical corpus under `data/canonical/` is the source of truth. The
re-index command recursively discovers all canonical JSON corpora, validates
them, embeds every `text_for_embedding` value with the existing Ollama
`bge-m3` / 1024-dimensional provider, validates the resulting artifacts, and
writes them under `data/embeddings/reindex-v3.3.0/` while preserving the
canonical directory structure.

## Commands

From the repository root:

```bash
npm --workspace @egyptian-law/ingestion run reindex
```

After the embedding artifacts have been generated and integrity-checked:

```bash
npm --workspace @egyptian-law/ingestion run reindex:db
```

## Database re-index safety

The corpus loader is authoritative: the database must end up with exactly the
document and chunk IDs named in `data/embeddings/reindex-v3.3.0/manifest.json`,
and every one of those chunks must have an embedding.

`reindex:db` performs these steps in order:

1. Validate every canonical corpus and the manifest artifact it names. Derive
   the expected document/chunk ID sets from the manifest, not from row counts.
2. Compare the expected ID sets with the database (read-only).
3. Preflight any stale chunk (in the database but not the manifest) for saved
   citations. If one is cited, the command exits non-zero, names the count and
   affected document, and writes **nothing** — `rag_citations.chunk_id` is
   `ON DELETE RESTRICT`, and clearing citations would break old source links.
4. Upsert documents, chunks and embeddings by stable ID. No document or chunk
   is deleted before it has been loaded.
5. Prune only unreferenced stale chunks and documents, in a single transaction.
6. Verify the final document IDs, chunk IDs and embedding chunk IDs as sets,
   and fail if any expected chunk lacks an embedding.

Running the command twice is idempotent: the same IDs remain, and no unrelated
application data (conversations, messages, citations, users, feedback,
suggestions) is touched. A full destructive rebuild — deleting every corpus row
before reloading — is a separate, explicit maintenance command:

```bash
npm --workspace @egyptian-law/ingestion run reindex:db:rebuild
```

It refuses to run while any saved citation exists. It is never part of the
normal `reindex:db` path.


### Required database migration

Before running the database re-index after installing this version, apply the new Prisma migration:

```bash
npm --workspace @egyptian-law/db run prisma:migrate
```

For a non-interactive deployment against an existing database, use `prisma migrate deploy` with the same schema.


`article_number` is intentionally **not unique** per document. Some Egyptian
legal corpora are compilations containing a wrapper instrument and an attached
instrument; both can legitimately contain, for example, Article 1. The canonical
chunk ID is the chunk identity, while `article_number` is metadata/searchable
legal numbering. The migration `20260904180000_allow_duplicate_article_numbers`
removes the old `(document_id, article_number)` unique index.
