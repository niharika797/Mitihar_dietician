# Current state (2026-12-29)

Dashboard redesign (design A) is half built on `feat/dashboard-redesign`, local only. Done: colours, `Shell`, `PageHead`,
`ui/bits`, `Modal`, `lib/labels`, `lib/needs`, Patients page (not yet looked at in a browser). Every other page still needs rewriting.
Branch `fix/audit-2026-12`, local only, not pushed. Audit items are fixed, partly fixed, held or waiting for a decision; see the
Status column in `AUDIT.md` (local file, never commit it).

- Database head: `d5f9b3e7ca24`, applied to `mityahar_db`. Backup from before the changes: `mityahar_backup_20261228`.
- Checks: CI file `.github/workflows/ci.yml` lists them all. It has been rehearsed locally but has not run on GitHub yet.
- On hold: planned features (PL items, MI-24, MI-74), email sending (MA-45, the sign-up half of MI-05), everything on GCP.
- Owner decisions: one app name (MI-46), doctor fees shown to patients (MI-75), gram amounts (PL-06, MI-83).
- Needs an account or key: Firebase (MI-49), Sentry (MI-50), Google sign-in (MI-93). iOS build not run (MA-70).
- For a dietitian: hypertension and thyroid tags are thin; judgement calls in `docs/reference/ALLERGEN_MAP.md`.
- Before the next staging deploy: run the migrations there, then `scripts/correct_dish_data.py` and the steps in
  `db-backups/RESTORE.md`. Plans saved earlier keep their old calories until they are regenerated.
- Patients whose subscription ended are now really inactive (402 on meals and progress until renewed).
- Data scripts only show what they would do unless run with `--write`.
