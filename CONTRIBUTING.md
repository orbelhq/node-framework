# Contributing to Orbel for Node.js

Thank you for helping. These rules keep the core small, predictable and easy for humans and AI agents to read.

## Your first contribution

You need no access to the organization: work on your own fork.

```bash
# 1. Fork orbelhq/node-framework on GitHub, then:
git clone https://github.com/<you>/node-framework.git && cd node-framework
git remote add upstream https://github.com/orbelhq/node-framework.git
git switch -c fix/route-slug upstream/1.x   # one branch per change, from the default branch

# 2. Install the packages and the git hooks once, work, then check
bun install
bun run check

# 3. One commit, then open the pull request against 1.x
git commit -m "fix(router): accept dashes in slug parameters"
git push -u origin fix/route-slug
```

Keep your branch up to date with `git fetch upstream && git rebase upstream/1.x`, then
`git push --force-with-lease`. Never merge `1.x` into your branch.

## Before you code

- Read [AGENTS.md](AGENTS.md): the limits, the architecture and what the review refuses.
- Bug: open an issue with a failing example on [orbelhq/php-framework](https://github.com/orbelhq/php-framework/issues),
  the tracker of every Orbel repository, or send a pull request with a failing test and its fix.
- New feature: open an issue titled `RFC: ...` there first. Orbel behaves the same in PHP, Go, Node.js and Rust, so
  describe how the feature reads in each language.

## Definition of done

- `bun run check` passes.
- Tests cover the change.
- `CHANGELOG.md` is updated under `Unreleased`.
- One commit, following [Conventional Commits](https://www.conventionalcommits.org/). A code owner reviews it, then it is
  merged by squash.
