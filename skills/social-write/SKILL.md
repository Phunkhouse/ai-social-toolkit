---
name: social-write
description: Write social post copy natively for each network and language from a package's project data and research claims, following the project's brand voice and the toolkit's Czech and English language packs. Use after social-research, or to rewrite a post after review.
---

# Social write

Fill `posts[].copy` in the package. Write from the package only: its source items, its claims, the owner's notes and the project's approved texts. Close every research page first.

## Method

1. **Read, in this order:** the project's `docs/social/brand-voice.md`, `pillars.md` and, when it exists, `editorial-examples.md`; `../../references/editorial.md`; the language pack for each language the post uses (`../../references/language/cs.md`, `../../references/language/en.md`); `../../references/channels.md`; the project's `config.json` (form of address, variant, networks, hashtags, links). Where the project and the toolkit differ, the project wins, unless it would loosen a principle in `../../references/method.md`.
2. **Decide each network's purpose first:** half a sentence on what its reader gets from this post. Then write each variant from the claims, in any order. No network's text is a master for the others (W6).
3. **Each language natively.** A post has one `language`. In a bilingual project, each language is its own post (linked by `siblingOf`), written from the same facts and claims in that language, never from the other post's text.
4. **Every statement has a source** in the package. A fact that is not in a claim or in project data does not go in (F1). Rewording never strengthens a claim. A `conflicting` claim is left out or told as told (F2). Quotations carry attribution (F5).
5. **Per network:** stay within the limit, put the link where the network takes one, use hashtags only from the project's list within the preferred range, and write alt text from the package for every media item that already exists. For media rendered later, alt text follows with the file.
6. **Self-review before handing over,** once the whole period is drafted. First the list in `../../references/editorial.md` ("Self-review"), facts last. Compare text and image only where the image exists; a visual still to be rendered waits for the media review in `social-check`. Then read each text aloud in your head against the language pack: robotic openings, gender slashes, wrong form of address, calques, empty praise, engagement-bait questions, forced jokes, more than one emoji or exclamation mark. Fix what you can; for any phrase you are unsure about, add a W8 warning with the phrase and your doubt instead of guessing.
7. **When revising after feedback,** follow "Revisions" in `../../references/editorial.md`: keep what works, check suggested wording against the claims, explain departures, and stop when the changes no longer matter to a reader.
8. Set `copy.author` (`claude`) and `copy.humour` (from the brand voice's humour-by-topic table).

## Output

`posts[].copy` for every planned post, a list of W8 doubts for the owner, and the posts whose media review is still open because the image does not exist yet.
