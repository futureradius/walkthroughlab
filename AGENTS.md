## Agent skills

### Issue tracker

Issues live in GitHub Issues for `futureradius/walkthroughlab` (via the `gh` CLI). See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Committing

Commit by name: `git commit -- <files>`, listing only the files you changed. Parallel sessions share this checkout and its git index, so anything else staged may be theirs. When a file you changed also holds changes you did not make, ask before committing it.
