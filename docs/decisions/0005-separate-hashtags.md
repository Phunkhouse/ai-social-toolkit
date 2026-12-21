# 0005. Separate hashtags are published after the text

Date: 2026-12-21  
Status: accepted

## Context

`copy.networks.<n>.hashtags` has been in `social-package/1` from the start, but nothing said whether its tags are published. The checker read tags from the text only, so listed tags escaped the length limit, Instagram's maximum and the project's allowed list, and changing them did not update a draft.

## Decision

- A listed tag that the text does not contain is published after the text: a blank line, then the tags with spaces between them. A tag already in the text, in any letter case, is not repeated.
- P1, W5 and `draftHash` use that combined text. `--drafts` prints it when it differs from `text`, so the agent sends exactly what was checked.
- `contentHash` stays as it is: text and links only.

## Alternatives considered

- **Treat the list as a note that is never published.** No change to drafts, but a list called `hashtags` beside the text reads as copy, and the tags would be lost without a word.
- **Block a listed tag that is missing from the text.** Explicit, but it stops packages that are valid today and makes the list redundant.

## Consequences

- Packages with an empty list, or whose tags are already in the text, keep their draft hashes.
- A recorded draft whose list adds tags gets one W12 and one `update`.
- Tags that must sit inside a sentence belong in the text.
