# Egyptian Legislation RAG

Ask a question in Arabic about Egyptian labour, public-finance or personal-status law and get an answer that cites the article it came from.

![Arabic answer with citation cards naming the Egyptian labour law articles](docs/screenshots/answer-citations.png)

**Live:** [egyptian-legislation-rag.vercel.app](https://egyptian-legislation-rag.vercel.app/). Answers come back in a few seconds. No account is needed for up to 5 questions an hour per IP address. An account, created with a shared access code, keeps your conversations and raises the budget to 20 questions an hour.

**Demo video:** <https://youtu.be/AQzdPt-Wy4I>

**Stack:** Next.js 16 on Vercel, Postgres 16 with pgvector on Neon, embeddings from Cloudflare Workers AI (`@cf/baai/bge-m3`), generation from Gemini, Prisma 7, TypeScript monorepo, Node 22\. Ollama with `bge-m3` and `gemma4` stays the default when you run it locally, offline, with no hosted account.

This started as my master's thesis and is now deployed and running on hosted providers.

The hard part was citations. The model does not reliably write the markers the prompt asks for: it puts an article number, a page number or Arabic-Indic digits where the index of the retrieved source belongs, sometimes inside brackets of its own. A parser that only accepts `[n]` throws real citations away, so a correct answer arrives looking unsourced. The pipeline now reads what the model actually wrote, resolves every marker against the retrieved chunks, drops the ones it cannot resolve, refuses outright when nothing survives, and marks the answer as degraded when only some markers dropped, keeping the sentence the model wrote. That state is stored with the answer, so the notice survives a reload.

Clicking a citation card opens the article it came from:

<img src="docs/screenshots/citation-modal.png" alt="Citation modal showing the law, article and page, the full article text and its Official Gazette reference" width="576">

## What it does

- Retrieves over 802 article-level chunks from 16 documents: the labour law (No. 14 of 2025), the unified public finance law (No. 6 of 2022), and 14 personal-status statutes covering inheritance, wills, guardianship and the litigation rules around them.
- Answers in Arabic with citation cards that name the law, the article number and the page it came from.
- Keeps conversation history and per-answer feedback for signed-in users, and gives admins a review queue for suggested corpus edits, with an audit log.
- Answers guests too. A guest question is not stored: no conversation, message, run or citation row is written for it.

| Desktop                                                                                                                                                                      | Mobile                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/landing-desktop.png" alt="Desktop landing page of the Egyptian legal assistant with the Arabic question box and suggested questions" width="640"> | <img src="docs/screenshots/landing-mobile.png" alt="Mobile view of the Egyptian legal assistant home page" width="180"> |

## How it works

**Request path.** `POST /api/chat` → rate limit → `RagService` → embed the query → pgvector cosine search, top 10 → numbered context `[1]…[n]` → generate → sanitize → resolve citations → persist `Message`, `RagRun` and `RagCitation`. A saved answer therefore keeps its citations, its timing and its degraded state, which is what the citation cards and the admin quality view read.

**Retrieval is vector-only.** `bge-m3` puts questions and articles in one 1024-dimension space, and pgvector ranks by cosine distance. BM25 and hybrid RRF remain in `packages/db/src/repositories/` for experiments but are not on the request path. A reranker (0.45 exact phrase, 0.35 term coverage, 0.20 retrieval score) is in `packages/ingestion/src/retrieval/reranker.ts` and was measured; it scored below plain vector search on the Financial set (MRR 0.7600 against 0.8928) and stayed out of the runtime.

**Corpus loading is one command, and it verifies itself.** `reindex:db` upserts chunks and embeddings by stable id, diffs the database ids against `data/embeddings/reindex-v3.3.0/manifest.json`, preflights every chunk that an existing citation points at, prunes stale rows in a single transaction, and then re-checks the id set rather than the row count. It refuses to touch anything when a stale chunk is still cited. A destructive rebuild is a separate command (`reindex:db:rebuild`). Because a load against a remote database moves every chunk over the network, the transaction timeout is configurable: `CORPUS_LOAD_TRANSACTION_TIMEOUT_MS` (default 60000\) and `CORPUS_LOAD_TRANSACTION_MAX_WAIT_MS` (default 10000).

**Personal status is 14 instruments, not one law.** The source PDF is a compilation issued between 1920 and 2000: among them Law 25 of 1920 on alimony, Decree-Law 25 of 1929, Inheritance Law 77 of 1943, Wills Law 71 of 1946, Decree-Laws 118 and 119 of 1952, Litigation Law 1 of 2000, and Ministerial Decisions 3269 of 1985 and 1086 to 1090 of 2000\. The first corpus treated it as one document with 92 chunks and article numbers as unique, so Article 2 from different instruments could merge into one chunk and a retrieved provision could be attributed to the wrong law. Instrument-aware parsing and a canonicalizer that emits one canonical document per instrument fixed it: 14 documents, 426 chunks, each bound to its own instrument and chapter where the parser has one, with a test asserting the 14 document ids and the chunk total. Extraction was also incomplete: 390 records reconstructed into 384 articles, then a targeted recovery pass found 42 more, and those are flagged as recovery OCR for review rather than merged silently.

**Citations are a policy, not a prompt detail.** `packages/rag/src/citation-rule.ts` holds the single format instruction every prompt interpolates; a second copy of the rule drifted out of sync once and made the server discard real citations. On the way out, `resolveCitations` matches each marker to a retrieved chunk, and `RagService` decides the outcome: all markers unresolved and the answer becomes a refusal ("the available information is not enough"), some unresolved and the answer keeps its text with `citationsDegraded`, `droppedCitationCount` and the dropped ids stored on the run. Brackets that follow the Arabic words for article or number are read as article numbers, not citation markers.

**Providers resolve from env, and fail loudly.** `packages/rag/src/model-config.ts` turns `GENERATION_PROVIDER` and `EMBEDDING_PROVIDER` into a validated config, collects every problem instead of the first, and refuses the Ollama path when `VERCEL=1`, because local Ollama is not reachable from Vercel. The same check runs at boot (`apps/web/instrumentation.ts`), so a misconfigured deployment fails to start or fails `/api/health` rather than failing on someone's first question. `AUTH_SECRET` and `DATABASE_URL` are validated at boot in production.

**Auth and abuse control.** Username and password with scrypt hashing. The session cookie is HMAC-SHA256 signed, lasts 7 days, and is backed by a row that stores only the token's SHA-256 hash, so deleting the row ends a stolen cookie immediately. Sign-up is gated by one shared access code checked on the server, and fails closed when the code is unset. Limits are counted in Postgres, so they hold across serverless instances: sign-up 5 an hour per IP, sign-in 10 an hour per IP plus email with a 50 an hour per-IP ceiling, chat 20 an hour per user and 5 an hour per IP for guests. A nightly job deletes expired sessions and rate-limit rows. With no trusted source for the client IP in production the IP-scoped routes return 503 instead of running unprotected; on Vercel the platform's own header is the source.

**Secrets stay server-side.** The modules that read them import `server-only`. A test fails the build if `NEXT_PUBLIC_` appears anywhere in the web app, if a client component reads any env var other than `NODE_ENV`, or if a secret-reading module loses its `server-only` import. No env var carries a `NEXT_PUBLIC_` prefix.

**The UI says what the model is.** Every conversation shows that questions go to a free AI model, may be reviewed by humans, and that personal data should not be entered. The home page's corpus line (three laws, 802 indexed articles, 200 evaluation questions, 200 verified citations) is read from the live database and from the gold datasets, and the page still renders when the database is down.

## Run it locally

Prerequisites: Node 22, Docker (for Postgres), and [Ollama](https://ollama.com/download).

```sh
git clone https://github.com/I-Maged/egyptian-legislation-RAG-v3.git
cd egyptian-legislation-RAG-v3
npm ci

# Generate the Prisma client. It is gitignored and there is no prepare hook,
# so nothing imports @egyptian-law/db until this runs.
npm run prisma:generate --workspace @egyptian-law/db

# Postgres 16 + pgvector
docker compose -f packages/db/docker-compose.yml up -d

export DATABASE_URL="postgresql://postgres:postgres@localhost:5432/egyptian_law_rag_v3?schema=public"

# Schema, then the corpus: 16 documents, 802 chunks, 802 embeddings, loaded
# from the canonical data and the embedding files committed in this repo.
(cd packages/db && npm exec -- prisma migrate deploy --schema ./prisma/schema.prisma)
npm run reindex:db --workspace @egyptian-law/ingestion

# Local models, no account needed
ollama pull bge-m3
ollama pull gemma4

cp .env.example .env    # set AUTH_SECRET (openssl rand -hex 32) and OLLAMA_HOST
npm run dev --workspace web
```

Open [http\://localhost:3000](http://localhost:3000). Liveness is `/api/health`; it checks the model configuration, not the database.

`.env` is read by the web app through `apps/web/next.config.ts`, which loads the root `.env` and then the root `.env.local`. Keep `AUTH_SECRET` in one place: a second copy in `.env.local` silently changes the signing key between processes. For a laptop Ollama set `OLLAMA_HOST=http://127.0.0.1:11434`, since the example value targets Docker. A `.env.local` inside `apps/web` is loaded by Next.js before `next.config.ts` and silently wins over the root file, which is why it is not used here.

Local generation runs on CPU and is slow, which is why the deployed version exists. Set `GENERATION_MODEL=gemma4:cloud` only if you have an Ollama account and internet; local `gemma4` needs neither.

`docker compose up --build -d` runs the whole thing in containers instead. That path starts from an empty database and expects a corpus dump at `packages/db/seed/data/corpus.dump` (`packages/db/seed/data/` is gitignored), so either load the corpus with `reindex:db` against the container's database or bring your own dump.

## Tests and CI

```sh
npm run typecheck            # regenerates the Prisma client, then type-checks the root and web tsconfigs
CI=1 npm test                # unit suite; model-gated suites skip themselves
npm run test:db              # database suites: real pgvector, no model
npm run build --workspace web
```

The GitHub Actions `check` job runs on every push: install from the lockfile, generate the Prisma client, migrate a `pgvector/pgvector:0.8.0-pg16` service from empty, load the corpus into it, typecheck, run the suite, and build the web app with a placeholder `DATABASE_URL`. The typecheck runs both the root `tsconfig.json` for the packages and `apps/web/tsconfig.json` for the web app, so `.tsx` components are checked using the same configuration as Next's build.

Two more workflows run nightly and on demand. `integration.yml` repeats the from-empty-database path and runs the database suites that need no model, and is where the model-gated suites will go. `cleanup.yml` posts to `/api/cron/cleanup` with `CRON_SECRET` to delete expired sessions and rate-limit rows; the route fails closed when the secret is missing.

Model-dependent suites (three real-model smoke runs and five benchmarks) are gated behind `RUN_*=1` flags and never run in CI. Run them through the npm scripts, which keep the gates intact (`scripts/run-gated.mjs`); calling `vitest` directly skips the gate.

## Deploy

The deployed instance runs on Vercel with Neon Postgres, Cloudflare Workers AI embeddings and Gemini generation.

**Build Command override.** The Prisma client is gitignored and `npm ci` has no prepare hook, so the build has to generate it first. The Vercel Root Directory is `apps/web`, so the command steps up to the repository root first. Set the project's Build Command to:

```sh
cd ../.. && npm run prisma:generate --workspace @egyptian-law/db && npm run build --workspace web
```

Without it the build fails on the first import of `@egyptian-law/db`. This is the step most likely to cost you an hour.

**Environment variables** (all server-side, none prefixed `NEXT_PUBLIC_`):

| Variable                                            | Value on Vercel                                                                         |
| :-------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                      | Neon pooled connection string (host contains `-pooler`)                                 |
| `AUTH_SECRET`                                       | `openssl rand -hex 32`                                                                  |
| `SIGNUP_ACCESS_CODE`                                | the shared code you hand out; sign-up fails closed without it                           |
| `CRON_SECRET`                                       | `openssl rand -hex 32`, also a GitHub Actions secret                                    |
| `GENERATION_PROVIDER`                               | `gemini` (required: `VERCEL=1` refuses Ollama)                                          |
| `GENERATION_MODEL`                                  | a Gemini model id from Google AI Studio; must start with `gemini`                       |
| `GEMINI_API_KEY`                                    | Google AI Studio key                                                                    |
| `EMBEDDING_PROVIDER`                                | `cloudflare`                                                                            |
| `EMBEDDING_MODEL`                                   | `@cf/baai/bge-m3`                                                                       |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`     | Workers AI account and token                                                            |
| `SENTRY_DSN`                                        | Sentry project DSN (errors only, never questions or answers)                            |
| `SENTRY_ENVIRONMENT`                                | optional; defaults to the Vercel environment (`production`, `preview` or `development`) |
| `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | Sentry build credentials for source-map upload; Vercel only                             |

**Error tracking (Sentry).** Server-side only: `apps/web/sentry.server.config.ts` is initialised from `apps/web/instrumentation.ts` after the existing config validation, and Next's `onRequestError` hook captures route handler and server action errors without per-route try/catch blocks. Only errors are sent, never questions or answers: performance tracing, logs, Session Replay, PII, request headers/cookies/query strings/bodies, user identity, console breadcrumbs and breadcrumbs carrying request or response bodies are disabled or stripped. These safeguards are tested in `apps/web/lib/sentry-before-send.test.ts`. There is no client-side Sentry SDK in this change. Set up a Sentry email alert for new issues (in Sentry: **Alerts → Create Alert → Issues → When a new issue is created → Email → your address**); the free tier includes 5,000 errors a month, so keep event volume in mind. `SENTRY_DSN` and `SENTRY_ENVIRONMENT` are runtime variables for Vercel; `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` are build-time credentials for source-map upload and belong only in Vercel, never in a local `.env`. A local build without those three credentials succeeds and simply skips source-map upload.

**Load the corpus once**, from a machine that has the repo, against the Neon database:

```sh
DATABASE_URL="<neon-url>" CORPUS_LOAD_TRANSACTION_TIMEOUT_MS=600000 CORPUS_LOAD_TRANSACTION_MAX_WAIT_MS=60000 \
  npm run reindex:db --workspace @egyptian-law/ingestion
```

Every chunk is upserted over the network, so the 60-second default is too short for a remote load. `.env.example` documents the rest.

**Cleanup.** Add `CLEANUP_URL` (your deployment plus `/api/cron/cleanup`) and `CRON_SECRET` as repository secrets for `cleanup.yml`. Nothing breaks without it except table growth; the limiter keeps working.

## Evaluation

200 questions across all three bodies of law, one code path: the same chunking, embeddings, prompts and retrieval settings as production. Gold answers are corrected overlays over the draft sets (`packages/evaluation/src/datasets/*-gold-corrections.ts`).

The numbers below are copied from the committed artifacts in `data/evaluation/<law>-v3/`. Retrieval and internal generation come from `experiment-results.json`, RAGAS from `ragas-results.json`.

| Law             | Queries | R@1    | R@10   | MRR    | Citation correctness | Pass rate      |
| :-------------- | :------ | :----- | :----- | :----- | :------------------- | :------------- |
| Financial       | 65      | 0.8231 | 1.0000 | 0.8928 | 1.0000               | 0.9538 (62/65) |
| Labour          | 65      | 0.8308 | 0.9923 | 0.9044 | 1.0000               | 1.0000         |
| Personal status | 70      | 0.8714 | 1.0000 | 0.9333 | 1.0000               | 1.0000         |

Internal generation, judged by the same model that generated the answers:

| Law             | Correctness | Faithfulness | Citation correctness | Pass rate |
| :-------------- | :---------- | :----------- | :------------------- | :-------- |
| Financial       | 0.9785      | 0.9846       | 1.0000               | 0.9538    |
| Labour          | 1.0000      | 1.0000       | 1.0000               | 1.0000    |
| Personal status | 0.9957      | 0.9986       | 1.0000               | 1.0000    |

RAGAS 0.4.3, top 10 retrieval, 40 candidates:

| Law             | Faithfulness | Answer relevancy | Context precision | Context relevance |
| :-------------- | :----------- | :--------------- | :---------------- | :---------------- |
| Financial       | 0.9821       | 0.8713           | 0.7959            | 0.9808            |
| Labour          | 0.9765       | 0.8588           | 0.8531            | 0.9654            |
| Personal status | 0.9833       | 0.8140           | 0.8954            | 1.0000            |

**Provenance, because it changes how you read these.** Every figure above was produced with `gemma4:cloud` as both generator and judge, `bge-m3` embeddings and RAGAS 0.4.3, before the project moved to hosted providers. A rerun today with no overrides uses the local `gemma4` model, so it will not reproduce these exact numbers. The deployed app answers with Gemini, and no evaluation has been run against the deployed Gemini answers. The judged metrics were scored by the same model that wrote the answers, so they measure gemma4:cloud grading its own work: read them as a comparison between pipeline versions, not as an estimate of the deployed system. Published Labour rows come from `data/evaluation/labour-v3/`, not `labour-law-v3/`. The answer prompt has also changed since these runs: a cross-reference rule was added that refuses questions whose only link to the retrieved text is a reference to a law outside the corpus.

To rerun: `npm run evaluation:financial:full` (or `:personal:full`), which chains the internal benchmark, the RAGAS export, the evaluation, the claim-level faithfulness diagnostic and the inspection report. The Python evaluator lives in `evaluation/ragas/` and is not containerized.

BM25 and hybrid retrieval are implemented and were benchmarked, but their result tables are not here: those runs are not committed under `data/evaluation/`, and a number nobody can regenerate is worse than no number. The comparison code is in `packages/db/src/repositories/` and `packages/ingestion/src/retrieval/`.

**Live quality view.** Evaluation is offline and fixed; the deployed app also records every answer as a `RagRun`, and `/admin` reads those rows back as corpus counts, latency percentiles and citation quality for the window you pick. The capture below is production traffic over seven days, not the evaluation set.

![Admin dashboard showing corpus counts, retrieval and generation latency percentiles, and citation quality from production traffic](docs/screenshots/admin-quality.png)

## Limitations

- **Three bodies of law, 16 documents, a fixed snapshot.** No commercial law, no Official Gazette sync, no amendment tracking. A question about a law outside the corpus gets an honest "the context is not enough" rather than a guess, which is the right behaviour and also the visible edge of the corpus.
- **200 questions is a small evaluation set.** One gold set, no human relevance judging, no adversarial or multi-article questions yet.
- **Answer relevancy is the weakest metric** (0.81 to 0.87). Answers are faithful and correctly cited more often than they are direct; context sizing and prompt work are the obvious next step.
- **No approximate nearest-neighbour index.** The corpus is small enough for an exact scan over 802 vectors, and at this size that is simpler to reason about. It is the first thing to change at a larger corpus.
- **Guests get no history**, and accounts are gated by a shared code with no email verification and no password reset. Opening sign-up to strangers needs both, plus a domain.
- **Arabic only.** The UI, the prompts and the corpus are Arabic; there is no English answer path.
- **Free tiers are visible to the user.** Generation runs on a free Gemini tier that can be rate limited, which is why the app tells people their questions go to a free model that may be reviewed by humans.
- **No error tracking or uptime monitoring** beyond `/api/health` and server logs.
- **Local generation on CPU is slow**, which is the reason the hosted providers exist at all.

## Repository map

| Path                             | What is in it                                                                                                                        |
| :------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`                       | Next.js app: chat UI, `/api/chat`, `/api/cron/cleanup`, auth actions, admin review pages, the corpus line, the sidebar drawer        |
| `packages/core`                  | Canonical `LawDocument` / `LawChunk` types, zod schemas, citation parsing, typed errors                                              |
| `packages/db`                    | Prisma schema and migrations, pgvector and BM25 repositories, session and rate-limit tables, the corpus transaction helper           |
| `packages/ingestion`             | PDF parsing and Arabic normalisation, canonicalisation, embedding providers (Ollama and Cloudflare), the authoritative corpus loader |
| `packages/rag`                   | `RagService`, retrieval, context building, prompt, model configuration, citation resolution                                          |
| `packages/generation`            | Generation providers (Ollama, Gemini), the Arabic legal prompt, answer sanitising                                                    |
| `packages/evaluation`            | Gold datasets, retrieval metrics, the internal LLM-judge benchmark, the RAGAS export                                                 |
| `data/canonical`                 | 16 canonicalised documents, the input to embedding and loading                                                                       |
| `data/embeddings/reindex-v3.3.0` | 802 committed embeddings plus `manifest.json`, the source of truth for corpus counts                                                 |
| `data/evaluation`                | Committed evaluation artifacts behind every number above                                                                             |
| `evaluation/`                    | Evaluation pipeline notes and the Python RAGAS evaluator                                                                             |
| `.github/workflows`              | `check` on every push, `integration` nightly, `cleanup` nightly                                                                      |

## Disclaimer

Experimental prototype, not legal advice. Answers are grounded in the ingested corpus and cite the article they came from; verify against the governing text before relying on one.
