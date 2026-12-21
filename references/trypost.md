# TryPost contract

How the toolkit uses a self-hosted [TryPost](https://github.com/trypost-it/trypost) instance through its MCP server. The contract is the same in every project: **TryPost receives drafts only.**

## Two guards

1. **In TryPost:** Claude connects as a non-admin workspace member whose posts require approval. Even a mistaken call cannot publish.
2. **In Claude Code:** the project's `.claude/settings.json` allows only the tools below and denies the rest. [`templates/trypost-permissions.json`](../templates/trypost-permissions.json) is the snippet `social-setup` merges in. The MCP server name is assumed to be `trypost`; if a project names it differently, rename the prefix.

Neither guard covers fields inside an allowed call: `update-post-tool` can change a status or a date. The `social-draft` skill therefore never sends a status other than `draft`, never a queue slot, and never changes a post that is no longer a draft or that the owner has edited.

## Allowed tools

| Tool | Used for |
| --- | --- |
| `get-workspace-tool` | Confirm the workspace |
| `list-social-accounts-tool` | Account IDs and each account's `max_content_length` |
| `list-content-types-tool` | Accepted media formats (P2) |
| `list-labels-tool` | The project's labels (labels are created by the owner) |
| `list-posts-tool`, `get-post-tool` | Find existing drafts (D2), read a draft before and after every write |
| `create-post-tool`, `create-posts-tool` | Create drafts |
| `update-post-tool` | Update an unscheduled draft's text, media or suggested date. A `media` list replaces all of the draft's media |
| `request-media-upload-tool`, `attach-media-from-upload-tool` | Upload rendered images with alt text. Attaching adds to the media already there |
| `preview-post-tool` | Read the network preview back before handing over |
| `create-post-note-tool`, `list-post-notes-tool` | Leave the reasoning, warnings and sources for the reviewer |

## Denied tools

Publishing and approval (`publish-post-tool`, `approve-post-tool`, `reject-post-tool`, `delete-post-tool`), queues and schedules (`move-post-to-slot-tool`, `reorder-queue-tool`, `list-free-slots-tool`, `get-posting-schedule-tool`, `update-posting-schedule-tool`, `generate-posting-schedule-tool`, `copy-posting-schedule-tool`, `set-post-recurrence-tool`, `clear-post-recurrence-tool`), repurposing (`*-repurpose-tool`), API keys and webhooks (`*-api-key-tool`, `*-webhook-*`), label management (`create-label-tool`, `update-label-tool`, `delete-label-tool`), editing or deleting notes (`update-post-note-tool`, `delete-post-note-tool`) and `attach-media-from-url-tool` (media must be a local file with a rights record and a hash, not an arbitrary URL).

## Draft flow

1. Read the accounts and labels; match each package network to an account. A network with no connected account gets a manual export instead (see below) and no draft record.
2. Ask the package what is due, for posts without blockers:

   ```sh
   node <toolkit>/scripts/check-package.mjs --config docs/social/config.json --drafts <package.json>
   ```

   | `action` | Do |
   | --- | --- |
   | `create` | [Look for an existing draft](#look-before-creating) first. Create only when there is none |
   | `finish` | The draft exists but was never recorded as complete: compare it, then add only what is missing |
   | `update` | The package changed: compare, then update the same draft |
   | `unchanged` | Write nothing |
   | `leave` | The post was dropped or the network removed, but a draft exists: tell the owner |
   | `stop` | Write nothing for this network; the reason says why. For an unknown draft ID, see [recovery](#recovery) |

   When a variant has tags in its separate `hashtags` list, the action also gives `text`: the text with those tags. Wherever this contract speaks of the package's text, use that one, exactly as printed.

3. Before every write to an existing draft, read it with `get-post-tool` and apply [the owner's edits come first](#the-owners-edits-come-first).
4. Write in the [recorded order](#recorded-order). One draft per network per post, status `draft`, dated with the suggested slot (`intendedDate` and `intendedTime` in the package's time zone, sent as UTC), with the project label.
5. Upload media from local files only. Pass alt text every time a media item is sent, also when reusing its ID: the ID alone does not carry it.
6. Read the preview back; a preview that differs from the package is reported, not silently fixed.

Run one `social-draft` at a time per package. Two runs cannot see each other's unfinished work.

### Recorded order

Save the package file after each step, not at the end. An interrupted run can then be continued, whatever step it reached.

1. **Before the create call,** add the record to `trypost.posts[]`: `network`, `accountId`, `attemptedAt` and `sent` with the text and date about to be sent. It has no `postId` yet. When one call creates several networks' drafts, add all their records first.
2. **After the response,** save each returned `postId`, and `postGroupId` if there is one. A network missing from the response keeps its record without an ID. Remove a record only when TryPost clearly refused that draft (a validation error, for example); a timeout or a lost connection is not a refusal.
3. **Add the note** at once: it holds the post's `id`, which is how a later run recognises the draft. It also gives the package ID, the pillar, the reason for the choice, the claims with their status, the open warnings and the freshness time. Check `list-post-notes-tool` first, so that a repeated run does not add it twice.
4. **Attach media** the draft does not have yet, and save each item's `id`, `sha256` and `altText` in `sent.media` as it is attached.
5. **Read the draft back.** When text, date, media and alt text are all there, save what TryPost returned as `sent`, and the `draftHash` that `--drafts` printed. Only then is the draft complete. If something differs, save no `draftHash` and report it.
6. **When every connected network of the post is complete,** save `trypost.contentHash` (`--hash`).

**An update** replaces steps 1 to 4 with one `update-post-tool` call on the same `postId`, then follows steps 5 and 6. The old `draftHash` stays until the new one replaces it. In the call:

- Send only what changed (text, date, media) and no `status`. What is left out stays as it is.
- When any media changed, including alt text or order, send the complete `media` list as the draft should have it: a kept image by its TryPost `id`, a new one by its `upload_token`, each with its alt text, and an empty list when none is left. Never use `attach-media-from-upload-tool` to replace an image: the old one would stay beside it.
- Save `sent.media` from the response at once.

### The owner's edits come first

Write to a draft only when all of this is true:

- it still exists, and its status is exactly `draft`. Approved, waiting for approval, scheduled, published or deleted: leave it. A deleted draft is never created again;
- its text, date, media and alt text each match either `sent` (nobody changed it) or the current package (an interrupted update already did). Anything else counts as the owner's edit, including an image that `sent.media` does not list.

Otherwise change nothing, not even the parts the owner did not touch, and report the draft with the differences. The owner decides whether the package or the draft is right.

A record without `sent` comes from an earlier toolkit version. If the draft matches the package in all four, save `sent` and `draftHash` without writing to TryPost. If not, nobody can say who changed it: report it.

### Look before creating

Search `list-posts-tool` with the project label, every page and every status, for this network and account. A draft is a match when its note holds the post's `id`, or, when no note names a post, when its text is the package's text or the record's `sent.text`.

- **No match:** create, unless a record without an ID exists (see recovery).
- **One match:** save its ID as the record and continue as `finish`. Do not create.
- **Several matches, or an unreadable list:** create nothing and report them.

### Recovery

A record without a `postId` (D2) means that a create call was about to be sent and its result is unknown. Only the search above is allowed while D2 is open; nothing is written to TryPost for that post.

- **One match:** save its `postId`, run `social-check` again, and continue as `finish`.
- **No match does not prove that nothing was created:** the draft may be in another workspace, without its label, or still arriving. Ask the owner to look in TryPost. When they confirm there is none, remove the record (and set `contentHash` to `null` if no record is left), check again and create. Unattended, leave it and report it.
- **Several matches, or the same ID in two records:** report it; the owner decides which draft stays. Claude deletes none.

### What is guaranteed, and by what

| | Ensured by |
| --- | --- |
| A record without an ID, a repeated ID or a second record for a network blocks the post (D2) | The checker, from the package alone |
| A change to text, hashtags, link, media file, alt text, date, time or time zone is noticed (`update`, W12) | The checker, from the package and the local files |
| A publish, approve, schedule or delete tool cannot be called | The Claude Code deny list and the TryPost member's role |
| The search before creating, saving after each step, comparing with `sent`, leaving non-drafts alone, never sending a status other than `draft` through an allowed tool | This contract only. No script talks to TryPost |

## Networks TryPost does not post to

When a network is not connected, `social-draft` writes a Markdown file beside the package with each post's text (with its `hashtags`, as `--drafts` gives it), suggested day and time, character count, media and alt text, for posting by hand. It is generated, never edited.
