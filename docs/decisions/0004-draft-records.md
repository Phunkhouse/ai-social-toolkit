# 0004. A draft record saved step by step

Date: 2026-12-21  
Status: accepted

## Context

`social-draft` skipped a post when its content hash matched. That hash covers text and links, so a new image, alt text or date never reached the draft. It was also saved before media was uploaded, so an interrupted run looked finished. The note that identifies a draft was written last, which left an interrupted draft impossible to recognise. Nothing recorded what TryPost held after our write, so an owner's edit could not be told from our own.

TryPost offers no idempotency key that we know of, and the toolkit has no code that talks to it: the agent makes the calls.

## Decision

- **`contentHash` keeps its meaning.** A separate `draftHash` per network covers everything the draft is made of, and is saved only when the draft is complete.
- **The record is written before the create call.** A record without a `postId` means "unknown result" and blocks the post (D2) until the draft is found or the owner confirms there is none.
- **`sent` stores what TryPost returned after our last write.** A draft that matches neither `sent` nor the package was edited by somebody else and is left alone.
- **`--drafts` works out the action per network from the package.** The agent does the remote half, following `references/trypost.md`, which says which half guarantees what.

All new fields are optional in `social-package/1`.

## Alternatives considered

- **Extend `contentHash`.** Smaller, but every stored hash would stop matching, and one hash per post cannot describe a half-finished set of networks.
- **Create again when the search finds nothing.** Works unattended, but a draft that arrived late or lost its label becomes a duplicate.
- **A script that calls TryPost's REST API.** Would make the remote half testable, at the price of a stored API key and a second way in beside the permission list.
- **Compare a remote `updated_at`.** Simpler than `sent`, but we have not verified what changes it.

## Consequences

- An interruption between attaching an image and saving its ID leaves an image that `sent.media` does not list. It is reported, not repaired.
- Packages drafted before this change get W12 until `social-draft` has compared their drafts once.
- Packages now hold a copy of the sent text; they were already private working files.
- Revisit when TryPost offers an idempotency key, or when the flow has run against a live instance.
