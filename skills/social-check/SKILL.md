---
name: social-check
description: Check a social package before drafting - run the toolkit's mechanical checks and the project's own checks, apply the manual blockers, fix every blocker and list warnings with reasons for the owner. Use after social-write, before social-draft, and before the owner schedules a post.
---

# Social check

Make the package safe to draft. Blockers are fixed, never overridden; warnings go to the owner with their reasons.

## Method

1. **Read** `../../references/checks.md` and the project's `docs/social/review-checklist.md`.
2. **Run the generic checker** with the project's config and its package history:

   ```sh
   node <toolkit>/scripts/check-package.mjs --config docs/social/config.json --history <package folder> --write <package.json>
   ```

   `<toolkit>` is this skill folder's physical path resolved through any symlink, two levels up. It writes `checks` into the package and exits 1 while a blocker is open.
3. **Run the project's own check** if `config.json` names `projectCheck` (it may need `--revalidate` for fresh project data). Its findings are merged into the same `checks` objects with `source: "project"`. When it rechecks project data, it also sets each post's `freshness`; never set `state` to `valid` by hand to clear S4. If it changed `freshness`, run step 2 again.
4. **Apply the manual checks** the scripts cannot: F1 (every statement in the copy has a source, including details that arrived with a rewrite), F2, F4 (no third-party wording or close paraphrase), F5, F7, W8 and W9. Record each finding on its post with `source: "manual"`. The checker never removes these, so first reread each manual finding already there, and each one without a `source`, against the final post: remove it only when you have applied that check again and it is resolved.
5. **Review the media** of every post that has any, once the files exist. Open each file next to the final text of each network that uses it:
   - text and image complete each other and agree (`../../references/editorial.md`, "Text and image"); fix a clash, and put a doubt you cannot settle in `review.notes` for the owner;
   - the alt text describes this file, in the post's language (M2 only checks that there is one);
   - the rights record belongs to this file, and a required credit is in the caption (F6 only checks that there is a record; `../../references/images-and-rights.md`);
   - each network accepts the format and size (P2, `list-content-types-tool`).

   Media still to be rendered cannot pass: report the post's media review as open and do it after rendering. A post planned without media needs none.
6. **Fix blockers** by changing the copy, the media or the plan, never by editing a check result (a resolved manual finding is removed as in step 4) or the project data. Rerun until no blocker is open, and run the generic checker once more after steps 4 and 5, so that its exit code counts the manual blockers too. After any later change to a post's copy, media, alt text or rights, repeat steps 2–5 for it, so the stored `checks` describe the final post. When the image shows wording or facts that changed, render it again first. A post whose blocker cannot be fixed (a stale item, a missing source) is dropped from this period and the reason recorded.
7. **Do not acknowledge warnings yourself.** Only the owner decides; when they give a reason, record it for that exact warning (`../../references/checks.md`, "Acknowledgements"). Never remove or rewrite an older entry. List each open warning with its reason, and mention an earlier acknowledgement the checker shows beside it.

## Output

The package with up-to-date `checks`, zero open blockers on every post that will be drafted, a short table of open warnings per post, and the posts whose media review is still open.
