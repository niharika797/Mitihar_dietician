# Current state (2026-12-28)

Branch `fix/audit-2026-12`, local only, not pushed. Work list: `AUDIT.md` (local, never commit). Step 6 of 11 is in progress.

- Done: allergy and condition safety, food data corrections, doctor recipe entry, and the sign-in part of step 6
  (CR-06, MA-38 to MA-43, MA-47 server side, MA-50, MI-05 except the sign-up 409, MI-06, MI-65; links are never logged).
- Database head: `d5f9b3e7ca24`, applied to `mityahar_db` and `mityahar_test`. Backup: `mityahar_backup_20261228`.
- Next in step 6, billing: one start/extend helper and one "cycle at date" lookup (MA-57, 58, 60 to 64, MI-09, 11, 66);
  never send `token_2` to doctors (MA-59).
- Then privacy: one erase service for self-delete, admin erase and hard delete (MA-51, MI-08), Google users delete with a
  fresh sign-in (MA-52), audit log on doctor patient routes (MA-56), doctor name in the profile (MI-76).
- Then platform: proxy address and limiter fallback (MA-44, MI-04), docs, HSTS, admin IP check (MI-01 to 03), error texts,
  recipe visibility and paging (MI-07, 13, 22, 23).
- Not wired in the dashboard yet: `GET /auth/me` (MFA state), `POST /auth/change-password`. The patient app must show a
  message when Google sign-in returns `password_removed`.
- After that: steps 7 to 11 (plan leftovers, dashboard and app fixes, scripts/CI/dependencies, browser checks, final checks).
- On hold: planned features (PL items, MI-24, MI-74, email sending) and everything on GCP.
- Checks: `tests/test_account_security_db.py` (needs `mityahar_test`), `tests/full_backend_test.py`, security suite, pytest.
