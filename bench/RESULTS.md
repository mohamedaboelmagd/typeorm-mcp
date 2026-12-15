# Benchmark results, December 2026

Two rounds of 45 runs each: the five basic tasks (t1 to t5) and five harder tasks (t6 to t10).

## Basic tasks

45 runs: 3 setups × 5 tasks × 3 runs each. Raw answers are in `bench/results/agents/` when you run
it yourself; this file is the committed summary.

| Setup | Correct | Median tool calls | Median seconds | Median input tokens |
|---|---|---|---|---|
| `json` (snapshot file only) | 15/15 | 1 | 9.2 | 165,351 |
| `mcp` (typeorm-mcp tools only) | 15/15 | 2 | 11.2 | 148,939 |
| `source` (entity source only) | 15/15 | 11 | 19.3 | 151,653 |

Every task was answered correctly 3 times out of 3 in every setup.

## What this shows

- On these five tasks, the setups don't differ in accuracy. The tasks are not hard enough to
  separate them for this model.
- They differ in effort. With the source code, agents read 9 to 15 files per question and took
  about twice as long. With the snapshot or the tools, they needed one or two calls.
- The `json` setup reads the whole snapshot at once, so it used about 14k more input tokens than
  `mcp`, which only pulls the entities it asks about. On a larger schema that gap grows.
- Token counts include each agent's base prompt, so only the differences between rows mean much.

## A bug the benchmark found

Three agents noticed that both columns of a many-to-many junction table pointed at the far entity
(for example `book_genres.books_id` showed `FK -> Genre.id`). They wrote correct SQL anyway, from
the column names. The bug is fixed in 0.1.0 and covered by a test.

## How it was run

- Each run was a fresh agent on Claude Opus 5.5, given one question and one setup.
- The `mcp` setup used the `list`, `describe` and `path` CLI commands, which return the same text
  as the MCP tools, not the MCP protocol itself.
- Tool limits per setup were given in the prompt, not enforced by the runner.
- All runs used the snapshot from before the junction fix, so all 45 saw the same input.
- In t1, a few agents first wrote a wrong query and then corrected it. Scoring takes the last
  ` ```sql ` block, as `check.mjs` documents.
- The same model family wrote the tasks and answered them. Results with other models or harder
  tasks may differ.

## Harder tasks

After the first round showed no accuracy difference, the example schema got the TypeORM features
that are easiest to get wrong from the outside, and five new questions use them:

| Task | What it tests |
|---|---|
| `t6-subject-loans` | a closure-table tree, every depth under each top-level node, a renamed join column (`subject_ref`), loans of soft-deleted books |
| `t7-workshop-bookings` | single-table inheritance and its discriminator values, host vs partner library, registration status |
| `t8-suspended-referrers` | a self-reference that joins on `card_number`, not `id`; an embedded column with a prefix (`contact_phone`) |
| `t9-talk-audience` | a child entity's own relation (`speaker_id`), status filters on two tables, keeping zeros |
| `t10-big-collections` | a `@VirtualColumn` that is not a real column, an embedded postal address next to a plain `city` column |

45 runs, same setups and same model:

| Setup | Correct | Median tool calls | Median seconds | Median input tokens |
|---|---|---|---|---|
| `json` (snapshot file only) | 15/15 | 1 | 12.8 | 179,537 |
| `mcp` (typeorm-mcp tools only) | 15/15 | 2 | 11.7 | 149,954 |
| `source` (entity source only) | 15/15 | 11 | 21.5 | 152,456 |

### What this shows

- The harder tasks still don't separate the setups on accuracy for this model. Every setup got
  every task right 3 times out of 3.
- The effort gap stayed the same: the source code took about 11 file reads and nearly twice the
  time of the other two.
- The snapshot grew with the new features, and the `json` setup now costs about 30k more input
  tokens per question than `mcp`, up from 14k. Reading the whole file is the part that doesn't scale.
- No agent used the closure table in t6. All nine walked `parent_id` with a recursive CTE, which
  gives the same answer here.

### Caveats

- **Two accepted readings in t7 and t9.** The questions don't say whether soft-deleted members
  count, and one deleted member attended a workshop. `tasks.json` accepts both readings
  (`alsoAccepted`). All 9 t7 answers and 7 of 9 t9 answers left deleted members out; without the
  second reading every setup would have scored 0 on t7. That was a gap in the question, not in the
  answers.
- **The tools were improved before this round, after looking at the new schema.** While adding the
  features, three things showed up in the snapshot and were fixed before any agent ran: virtual
  columns were listed as real columns, closure tables had no foreign-key information, and
  single-table inheritance children were not listed under their parent. The `json` and `mcp`
  setups both had the fixed output; the `source` setup was not affected.
- Several `source` and `json` agents reported that Glob and Grep weren't available and used Read
  only. That may have added calls in the `source` setup.
- These runs used fresh Claude Opus 5.5 sub-agents, and the `mcp` setup called the CLI commands
  (same text as the MCP tools) rather than the MCP protocol, as in the first round.

To run it yourself with the `claude` CLI, see [README.md](README.md). `--set basic` or
`--set hard` runs one group of tasks.
