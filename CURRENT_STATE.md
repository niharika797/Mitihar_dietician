# Current State

_Last updated: 2026-12-28. Overwritten each session, no history here. Full narrative in docs/BUILD_TRACKER_ARCHIVE.md._

## Done this session
- Patient app redesigned: splash (locked, no more changes), Home, Meals, meal details, Progress with a scrolling weight wheel, pantry, shopping list, your doctor, find a doctor, enter a code, notifications, all of Profile.
- Development build runs on two Android phones through Metro. JS changes need no rebuild.
- All of it is uncommitted on `main`. Type check: 7 old errors, none new.

## Blockers / pending
- `docs/planning/ISSUES_AFTER_REDESIGN.md` lists every known bug, limit and unchecked item. Start with P1 to P3 (security and privacy).
- P1: `forgot_password` in `app/routers/auth.py` logs a working reset link and sends no email.
- Not tested for real: saving a weight or profile, doctor request, activation, log out, account deletion, iOS.
- Old look remains on login, register, onboarding, plan history and the `log/*` screens.
- Carried over from 2026-09-11, not rechecked: `AUDIT_REPORT.md` findings.

## Next action
Fix P1, then S1 to S5 (wrong calories, streak and macros), then the rest of the issues note.
