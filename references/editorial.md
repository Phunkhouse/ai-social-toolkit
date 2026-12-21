# Editorial craft

How a correct draft becomes one worth reading. The [checks](checks.md) find what is wrong; this page is about what is dull. It is guidance, not a set of checks: nothing here is automated or blocks a post, and the project's playbook wins where it differs.

All examples are invented. Learn the reasoning, do not reuse the sentences.

## Look for stories in the project's data

Before choosing subjects one by one, read the period's `sources.items` for relationships between them. Often the angle is there, and nobody outside the project can see it.

| Look for | Example |
| --- | --- |
| Two things that clash or compete | Two talks at the same hour for the same audience |
| Two things that belong together | Two releases that fix the same annoyance from different ends |
| A contrast with the season or the day | A museum's poison exhibition on Valentine's weekend |
| History that meets the present | A feature first requested five years ago ships this week |
| An opening for one particular audience | An afternoon workshop that parents can bring children to |

- **An opportunity, not a quota.** A period without one is normal, and a forced link is worse than none.
- **Each half needs a source:** project data or a claim. An idea from memory goes into the plan marked *to verify*.
- **"The only", "the first", "the last chance"** need complete data. When a source is stale or missing, leave the claim out.
- **Let angles rest.** The same kind of angle every week becomes a format.

## Decide each network's purpose first

Before writing any variant, say in half a sentence what each network's reader gets from this post ([usual purposes](channels.md#how-networks-differ)). Then write each one from the claims, in any order. A master text shortened for the rest gives near-copies, even when nobody meant to cut it.

One release, saved filters, on four networks:

| Network | What the reader gets |
| --- | --- |
| Facebook | What changes for them in the morning, step by step |
| Bluesky | Why it took until version 3.4 |
| Threads | A question users can answer: which filter do you build again every day? |
| X | Version, the change, link |

- Someone who follows the project on three networks should have a reason to read all three.
- Variants may use different claims from the same research; `claimIds` lists all of them.
- Practical details repeat, and two networks may share the strongest line. Do not invent differences: five unrelated facts are worse than an overlap.

## Humour that comes from the material

The project's brand voice decides how much humour a topic takes, and where it takes none. When there is room for it, find the joke in the subject, the data or the history; do not attach one.

| Mechanism | Invented example |
| --- | --- |
| Unexpected juxtaposition | *A wedding cake, a birthday cake and a divorce cake. Quiet Saturday.* |
| A fact, then a short payoff | *The feature took three days. Naming it took eleven.* |
| History meets the present | *Dark mode was first requested in June. It ships on the shortest day of the year.* |
| The occasion against the content | *Valentine's weekend at the museum: poisons, siege engines and a gift shop.* |
| Playful wording, no joke | *The library is moving. Most of the books are coming quietly.* |

- **Give the punchline room:** its own sentence, sometimes its own paragraph. Never explain it afterwards.
- **When the fact is funny, stop at the fact.**
- **One mechanism, in one post per period.** Two holiday chores that "can wait" are the same joke in different words.
- **Question seasonal jokes.** If the line would fit any project that week, it is about the season and not about this post.

## Self-review

A second reading after the first draft of the whole period, before the checks and before the owner sees anything. Read the texts in the order a follower would meet them, aloud in your head.

**Each text**

- [ ] The opening gives a reason to read on, and could not stand above a different subject.
- [ ] It helps the reader decide or do something, or is worth reading without that.
- [ ] No fact is there mainly because it took time to find.
- [ ] No sentence can be removed without losing something.
- [ ] It sounds natural aloud, in rhythm as well as grammar ([language packs](language/)).
- [ ] A punchline works with nothing after it.

**Each post**

- [ ] Every network has its own purpose.
- [ ] An image that already exists completes the text ([text and image](#text-and-image)). One still to be rendered is not judged here: leave it to the media review in `social-check` and say that it is open.

**The period**

- [ ] No two posts share a joke mechanism or a way of opening.
- [ ] No good relationship in the data was overlooked.

**Facts, last,** because the points above change sentences

- [ ] Every detail is supported, including those that arrived with a rewrite ([typical slips](claims-and-sources.md#facts-that-slip-in-while-rewriting)).
- [ ] Practical details are confirmed for this item, not assumed from similar ones.

Fix what you find. Do not hand over the filled-in list; pass on only real doubts, as W8 or W9.

## Text and image

Compare the two only when both exist: during the self-review for a photo or screenshot chosen in advance, otherwise in the media review after rendering. A post without media skips this. Open the file itself; the template, the render data or the alt text is not enough.

- **They complete each other.** The caption's first line does not repeat the headline in the image, and each still makes sense beside the other. Compare every network's variant that uses the image.
- **They agree.** Names, dates, times and prices in the image match the final text and the package.
- **They share a tone.** A joke in one does not land on a serious picture in the other, and the image does not give the punchline away.

When they clash, change whichever is weaker, then check again: a changed text needs its checks, and a changed image needs its media review.

## Revisions

- **Compare** with the previous version and with what the owner actually said. Change what the feedback names, and keep what works word for word.
- **Suggested wording is a suggestion.** Check it against the claims like your own. When you depart from it, say so and why.
- **Run the checks again** after the last change to the copy or the media, so that `checks` describes the final post. A changed text is compared with its image again, and an image that shows changed wording or facts is rendered again.
- **Stop** when the remaining changes would not matter to a reader. Different is not better.
