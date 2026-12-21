# 0003. Who owns a finding, and what an acknowledgement covers

Date: 2026-12-21  
Status: accepted

## Context

A package is checked many times: after writing, after rendering, after every edit. The correctness audit of 2026-12-21 found that these repeats lost or hid information. A manual blocker saved without a `source`, as the documentation showed it, was deleted by the next run. A reason once given for one W1 marked every later W1 on that post as acknowledged. And malformed packages could pass C1, because it checked fewer fields than the package schema requires.

## Decision

- **Each finding has one owner, named in `source`,** and only the owner removes it. The checker replaces `toolkit` findings on every run and touches nothing else. The project's checker does the same with `project`. A `manual` finding is removed by whoever applies that check again to the final post and finds it resolved.
- **A finding without a `source` counts as manual.** The checker has set `toolkit` on its own findings since the first version, so somebody else wrote it.
- **An acknowledgement covers one finding:** same `id`, `network`, `rule` and `message`. The three new fields are optional in `social-package/1`. Older entries that name only the ID stay as history, are shown beside the open warning, and cover nothing.
- **C1 reads the package schema** through a small validator that supports only the keywords the schema uses. The self-test fails when the schema gains another one.

## Alternatives considered

- **Clear manual findings when the copy hash changes.** Automatic, but a changed text does not mean the problem is gone, and the hash ignores media and alt text.
- **A `--clear-manual` option.** One command would remove findings nobody had looked at again.
- **Tie an acknowledgement to the post's content hash.** Every typo fix would reopen every warning, and owners would stop reading them.
- **Let an older acknowledgement cover a single matching warning.** Convenient, but nothing in the entry says which warning the owner saw.
- **Extend the hand-written C1 checks.** They had already drifted from the schema once. A schema library would be the first dependency.

## Consequences

- An unresolved manual blocker keeps the exit code at 1 until someone rechecks it. A project checker that saves findings without `source: "project"` leaves them behind as manual ones.
- Rewording a toolkit message, or a message that carries a changing number (W11's hours, W6's percentage), reopens the warning. That is the safe direction.
- If the acknowledged words move to another sentence of the same text, the acknowledgement still covers them.
- Tightening the schema now tightens C1 at once, so it needs the same care as a change to the checker.
