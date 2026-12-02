# 0002. A static project site with a lint playground

Date: 2026-12-02  
Status: accepted

## Context

The repository is public, but the README is the only way to understand what the toolkit does. For a toolkit about social posts, the link preview and first impression matter, and the drafts-only promise is easier to trust when it is shown rather than described. The language packs are also hard to judge from their JSON: you only see what they catch when you run them on a post.

The repository has no build tooling or npm dependencies, and anything added here has to stay cheap to maintain.

## Decision

Publish a single static page from `site/` to GitHub Pages:

- It explains the cycle and the drafts-only rule, and links to the repository for detail instead of copying text from `references/`.
- It has a lint playground that loads `references/language/*.lint.json` at the commit it was built from and applies them the way `scripts/check-package.mjs` applies warning W1. No copy of the rules lives in the site.
- `scripts/build-site.sh` copies the page and the rule files into `_site/` and checks the page's local links. `validate.sh` runs it, and `.github/workflows/pages.yml` deploys its output.
- No framework, build step, web fonts, analytics, cookies or other third-party requests. The theme follows the operating system's light or dark setting, with no switch.
- The logo is "Draft tag": a hashtag drawn in dashes with one solid coral stroke. Coral (`#D9392E`, `#FF7B6E` on dark) is the brand accent; green stays reserved for the owner's publishing step and amber for lint warnings. The SVG sources for the icons and the social card are in `site/assets/`, next to their rendered PNGs.

## Alternatives considered

- **README only, with a logo and a Mermaid diagram.** Almost no upkeep and most of the first impression, but no way to try the lint rules.
- **Serving Pages from `/docs`.** That folder holds the specification and decision records; mixing a site into it would publish them as pages and blur what is documentation.
- **Embedding a copy of the rules in the page.** Works without a build step but drifts as soon as a rule changes.
- **Google Fonts.** Matches the mockup's type more closely, but sends every visitor's IP address to a third party. System fonts were chosen instead; self-hosted font files can be added later.

## Consequences

The site must be kept in step when skills, check IDs or the install steps change; `validate.sh` only catches broken local links, not stale wording. The PNG icons and social card are rendered by hand from their SVGs and must be re-rendered when those change. GitHub Pages has to be enabled once with "GitHub Actions" as the source, and the social preview image uploaded once in the repository settings. Revisit if the site grows beyond one page or needs a build step.
