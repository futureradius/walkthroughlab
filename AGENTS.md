## Agent skills

### Issue tracker

Issues live in GitHub Issues for `futureradius/walkthroughlab` (via the `gh` CLI). See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Committing

Commit by name: `git commit -- <files>`, listing only the files you changed. Parallel sessions share this checkout and its git index, so anything else staged may be theirs. When a file you changed also holds changes you did not make, ask before committing it.

Two cases the rule does not cover by itself:

- **A new file** must be `git add`ed first; until then `git commit -- <file>` stops with "did not match any file(s) known to git".
- **Stopping tracking a file you keep on disk** (`git rm --cached <file>`) cannot be committed by name: `git commit -- <file>` takes the file as it is on disk and finds nothing to commit. Commit it with a plain `git commit`, after `git diff --cached --stat` shows that everything staged is yours.
