# Checks

Two kinds, with different weight (see [method.md](method.md#five-principles)). IDs are stable across projects; a project adds its own with a prefix of its choice (Kultomat uses `S` for screenings, `T` for same-day posts) and lists them in `docs/social/review-checklist.md`.

`scripts/check-package.mjs` runs the checks marked **auto** and writes the results into the package with `--write`. It exits 1 while any blocker is open. Checks marked **manual** are applied by Claude while writing, or once the file exists for those about media (P2), and by the owner in review. A project's own checks run as its `config.json` → `projectCheck` command.

## Blockers

A post with a blocker does not reach TryPost. There is no override; the cause is fixed.

| ID | Blocks when | Run |
| --- | --- | --- |
| C1 | The package or a post lacks a field that [`package.schema.json`](../templates/package.schema.json) requires, required text is blank, or a value has the wrong type or format | auto |
| S1 | A post names a `subjectRef` that is not in `sources.items` | auto |
| S2 | A post's `intendedDate` is outside the package period, or after a named item's `validUntil` | auto |
| S3 | A weekday name does not match its date (*čtvrtek 19. 11.* must be a Thursday; *Monday 16 November* a Monday) | auto (cs, en) |
| S4 | The project's recheck found that the data behind a post changed, was cancelled or is gone (`freshness.state` is `invalid`). Only a recheck that passes sets the state back to `valid` | auto |
| F1 | A post's `claimIds` names a claim that does not exist; or (manual) a statement in the copy has no source at all | auto + manual |
| F2 | A `conflicting` claim is stated as plain fact | manual (auto raises W4) |
| F3 | A claim's source is on the project's excluded list (`sources.excludedDomains`) | auto |
| F4 | Copy repeats third-party wording: eight or more consecutive words matching a page used in research, ignoring names, titles and marked quotations; or close paraphrase | manual |
| F5 | A quotation has no attribution | manual |
| F6 | A media item has no rights record (`rights.basis`, and `holder` + `recordedAt` unless the basis is `own`) | auto |
| F7 | Personal data about users, or admin-only data, appears in copy | manual |
| M1 | A network variant lacks a link where the project's config requires one (`networks.<n>.requireLink`) | auto |
| M2 | A media item has no alt text | auto |
| L1 | A link does not start with one of `links.allowedPrefixes` | auto |
| P1 | A text exceeds the network's limit (the account's `max_content_length` from TryPost wins over the default), or Instagram has more than 5 hashtags. Both count the tags in the [`hashtags` list](channels.md#hashtags) | auto |
| P2 | A media item's format or size is not accepted by its network (TryPost's `list-content-types-tool`) | manual |
| D1 | A post ID is used twice in the package or exists in an earlier package (`--history <dir>`) | auto |
| D2 | The record of a post's TryPost drafts is not safe to write from: a `trypost.contentHash` without `trypost.posts`, a record without a `postId` or a network, two records for one network, or one `postId` recorded twice. See [recovery](trypost.md#recovery) | auto |

## Warnings

Shown to the owner with the reason; the owner keeps the post, changes it or drops it. Keeping a post despite a warning needs a one-line reason in [`checks.acknowledged`](#acknowledgements); it informs next week's choices and is not a gate.

| ID | Warns when | Run |
| --- | --- | --- |
| W1 | A language-pack lint rule matches (the finding names the rule, e.g. `cs.gender-slash`, `en.ai-cliche`) | auto |
| W2 | More than one emoji, or more than one exclamation mark, in a text | auto |
| W3 | A `single-source` claim is used | auto |
| W4 | A `conflicting` claim is used: check it is told as told (F2) | auto |
| W5 | A hashtag is not on the project's allowed list, or the count is outside the network's preferred range | auto |
| W6 | Two network variants of one post are nearly identical | auto |
| W7 | A word from the project's "avoid" list appears (`lint.avoid.<lang>`) | auto |
| W8 | A phrase reads translated, stiff or machine-written; the wrong form of address; a forced joke or idiom; a question added only for engagement | manual (Claude flags its own doubts) |
| W9 | Humour on a topic the brand voice marks as "none", or the same [joke mechanism](editorial.md#humour-that-comes-from-the-material) in two posts of the period | manual |
| W10 | The same subject dominates the period: in more than two posts, or on consecutive days | auto |
| W11 | A post's `freshness.validatedAt` (or the package's `sources.exportedAt`) is missing or older than the project's freshness window (`freshness.maxAgeHours`), or `freshness.state` is `needs-revalidation` | auto |
| W12 | A draft is behind the package: its copy, media, alt text or date changed, or it was never recorded as complete. `social-draft` will compare and update it | auto |

`node scripts/check-package.mjs --hash <package.json>` prints each post's content hash (text and links, without the separate `hashtags` list), the value `social-draft` stores in `trypost.contentHash`. `--drafts` prints what each network's draft needs and its `draftHash`, which also covers the `hashtags` list, media, alt text and the intended date; it exits 1 when a network must be left alone ([draft flow](trypost.md#draft-flow)).

## Where results go

Findings about one post go on that post (`posts[].checks`); findings about the package go in the package's own `checks`. Each finding is `{ "id", "message", "source", "rule"?, "network"?, "lang"? }`. `source` names its owner, and only the owner removes it:

| `source` | Written by | Removed when |
| --- | --- | --- |
| `toolkit` | `scripts/check-package.mjs` | Every run replaces all of them |
| `project` | The project's own checker | Its next run replaces them. It must set this `source` and leave other findings alone |
| `manual` | Claude or the owner, for the manual checks | Someone applied that check again to the final post and it is resolved; a changed text alone is not enough |

A finding without a `source` is kept and treated as manual. A blocker from any source keeps the exit code at 1.

C1 differs from the schema in three places: an optional field may be `null`, a missing `checks` is created rather than reported, and missing alt text or rights are reported once, as M2 and F6. Unusable input (not JSON, not an object, a package of another contract, a config value of the wrong type, or an unknown form of address or English variant) is exit 2, and the package is not rewritten.

## Acknowledgements

An acknowledgement covers one warning. Copy `id`, `message` and, where present, `network` and `rule` from the warning, then add the owner's `reason`, `by` and `at`:

```json
{ "id": "W1", "network": "facebook", "rule": "en.em-dash", "message": "<copied from the warning>", "reason": "Quoting the original title", "by": "owner", "at": "2026-11-21" }
```

A different warning with the same ID stays open: another network, another rule, another word. Entries are never removed or rewritten. One that no longer matches, or an older one with only an `id`, is history: the checker shows its reason beside the open warning, and the owner decides whether it still holds. An acknowledgement never applies to a blocker. Why: [decision 0003](../docs/decisions/0003-finding-lifecycle.md).
