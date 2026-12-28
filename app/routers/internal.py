import asyncio
import hmac
import logging
import os
from datetime import datetime, timezone, timedelta
from typing import cast

from fastapi import APIRouter, Header, HTTPException
from sqlalchemy import CursorResult, delete, func, or_, select, update

from ..core.clock import local_today
from ..core.config import settings
from ..core.database import AsyncSessionLocal
from ..models.db_models import Patient, Recommendation, WeeklyCombo
from ..services.refresh_token_service import delete_expired as delete_expired_refresh_tokens
from ..services.weekly_summary_service import compute_weekly_summary, COMBO_RETENTION_DAYS

_log = logging.getLogger(__name__)

router = APIRouter(prefix="/internal/cron", tags=["internal"])


def _check_secret(x_cron_secret: str | None) -> None:
    """Reject 401 if secret is unconfigured or wrong. Constant-time compare prevents timing attacks."""
    if not settings.CRON_SECRET or not x_cron_secret or \
            not hmac.compare_digest(x_cron_secret, settings.CRON_SECRET):
        raise HTTPException(status_code=401, detail="Unauthorized")


# dead-code-scan: external-trigger — invoked by Cloud Scheduler, not by any
# in-repo caller. Job definition: infra/cloud_scheduler_jobs.sh — deployed and reconciled with
# the live staging jobs (names/schedule/timezone match as of 2026-08-06).
@router.post("/flag-expiring-patients")
async def flag_expiring_patients(x_cron_secret: str | None = Header(default=None)):
    """
    Mark patients whose token_1_expiry is within 4 days as expiring_soon=True.
    Atomic UPDATE...RETURNING closes the SELECT-before-UPDATE FCM race: only the caller
    that wins the row lock gets patient IDs back; a concurrent caller sees 0 rows and
    sends 0 FCM pushes. Idempotent: WHERE expiring_soon=False eliminates re-runs.
    """
    _check_secret(x_cron_secret)
    from ..services.notification_service import notify_sub_expiring
    now = datetime.now(timezone.utc)
    warning_cutoff = now + timedelta(days=4)
    async with AsyncSessionLocal() as session:
        try:
            # Atomic: winner gets rows back; concurrent loser gets 0 → no duplicate FCM
            flagged_result = await session.execute(
                update(Patient)
                .where(
                    Patient.token_1_active == True,
                    Patient.token_1_expiry != None,
                    Patient.token_1_expiry <= warning_cutoff,
                    Patient.token_1_expiry > now,
                    Patient.expiring_soon == False,
                )
                .values(expiring_soon=True)
                .returning(Patient.id, Patient.token_1_expiry)
            )
            newly_flagged = flagged_result.fetchall()  # [(id, expiry), ...]

            await session.execute(
                update(Patient)
                .where(
                    Patient.token_1_active == True,
                    Patient.token_1_expiry > warning_cutoff,
                    Patient.expiring_soon == True,
                )
                .values(expiring_soon=False)
            )
            # TEST-ONLY: widen UPDATE→commit window so concurrent callers provably contend.
            # Set TEST_RACE_DELAY_SECONDS=0.1 in env; no-op (0) in production.
            _rd = float(os.environ.get("TEST_RACE_DELAY_SECONDS", "0"))
            if _rd > 0:
                await asyncio.sleep(_rd)
            await session.commit()
            _log.info("[cron] expiring_soon flags updated")

            if newly_flagged:
                patient_ids = [row[0] for row in newly_flagged]
                expiry_map = {row[0]: row[1] for row in newly_flagged}
                pat_result = await session.execute(
                    select(Patient).where(Patient.id.in_(patient_ids))
                )
                for pat in pat_result.scalars().all():
                    try:
                        days_left = max(0, (expiry_map[pat.id] - now).days)
                        notify_sub_expiring(pat, days_left)
                    except Exception:
                        pass

            return {"flagged": len(newly_flagged)}
        except Exception as exc:
            await session.rollback()
            _log.error("[cron] flag_expiring_patients failed: %s", exc, exc_info=True)
            raise HTTPException(status_code=500, detail="Cron job failed") from exc


# dead-code-scan: external-trigger — invoked by Cloud Scheduler, not by any
# in-repo caller. Job definition: infra/cloud_scheduler_jobs.sh — deployed and reconciled with
# the live staging jobs (names/schedule/timezone match as of 2026-08-06).
@router.post("/deactivate-expired-patients")
async def deactivate_expired_patients(x_cron_secret: str | None = Header(default=None)):
    """
    End the subscription of patients whose time has passed.
    Idempotent at DB level: a second call finds no active rows.
    PostgreSQL row-level locking on UPDATE ensures concurrent calls don't double-write:
    the second transaction waits, then sees already-False rows and exits cleanly.
    """
    _check_secret(x_cron_secret)
    now = datetime.now(timezone.utc)
    async with AsyncSessionLocal() as session:
        try:
            result = await session.execute(
                update(Patient)
                .where(
                    # Rows this job handled before it also set the status are still "active".
                    or_(Patient.token_1_active.is_(True), Patient.subscription_status == "active"),
                    # The later of the two: old admin overrides only moved subscription_end_date.
                    func.greatest(Patient.token_1_expiry, Patient.subscription_end_date) <= now,
                )
                .values(token_1_active=False, subscription_status="inactive", expiring_soon=False)
                .returning(Patient.id)
            )
            deactivated = result.fetchall()
            await session.commit()
            count = len(deactivated)
            _log.info("[cron] expired patients deactivated: %d", count)
            return {"deactivated": count}
        except Exception as exc:
            await session.rollback()
            _log.error("[cron] deactivate_expired_patients failed: %s", exc, exc_info=True)
            raise HTTPException(status_code=500, detail="Cron job failed") from exc


# dead-code-scan: external-trigger — invoked by Cloud Scheduler, not by any
# in-repo caller. Job definition: infra/cloud_scheduler_jobs.sh — deployed and reconciled with
# the live staging jobs (names/schedule/timezone match as of 2026-08-06).
# Scheduled Mondays only: last_monday below depends on the run day.
@router.post("/complete-expired-plans")
async def complete_expired_plans_endpoint(x_cron_secret: str | None = Header(default=None)):
    """
    Snapshot weekly summaries for the plans whose 7 days ended last week (Mon–Sun). A plan starts on
    the day it was made, so its week can start on any day.
    compute_weekly_summary is idempotent: re-running for same patient/week overwrites.
    """
    _check_secret(x_cron_secret)
    today = local_today()
    last_monday = today - timedelta(days=today.weekday() + 7)

    async with AsyncSessionLocal() as session:
        try:
            result = await session.execute(
                select(Recommendation.patient_id, Recommendation.week_start_date)
                .where(
                    Recommendation.generation_version == 2,
                    Recommendation.week_start_date.between(last_monday - timedelta(days=6), last_monday),
                )
                .distinct()
            )
            weeks = result.all()
            _log.info("[cron] complete_expired_plans: %d plans that ended in the week of %s", len(weeks), last_monday)

            ok, failed = 0, 0
            for pid, week_start in weeks:
                try:
                    await compute_weekly_summary(session, pid, week_start)
                    ok += 1
                except Exception as exc:
                    await session.rollback()  # or every later patient would fail too
                    _log.error("[cron] complete_expired_plans: patient %s failed: %s", pid, exc, exc_info=True)
                    failed += 1

            return {"week": str(last_monday), "processed": ok, "failed": failed}
        except Exception as exc:
            _log.error("[cron] complete_expired_plans: outer failure: %s", exc, exc_info=True)
            raise HTTPException(status_code=500, detail="Cron job failed") from exc


# dead-code-scan: external-trigger — invoked by Cloud Scheduler. Job definition: infra/cloud_scheduler_jobs.sh
@router.post("/prune-old-combos")
async def prune_old_combos(x_cron_secret: str | None = Header(default=None)):
    """
    Delete weekly_combos of inactive plans older than 8 weeks. The learned signal lives in
    weekly_patient_summary, so the 84 option rows per patient-week are disposable after that.
    Never touches an active plan. Also deletes refresh-token records that expired over a day ago.
    Idempotent.
    """
    _check_secret(x_cron_secret)
    cutoff = datetime.now(timezone.utc).date() - timedelta(days=COMBO_RETENTION_DAYS)
    async with AsyncSessionLocal() as session:
        try:
            old_recs = select(Recommendation.id).where(
                Recommendation.week_start_date < cutoff,
                Recommendation.is_active == False,  # noqa: E712
            )
            result = cast(CursorResult, await session.execute(
                delete(WeeklyCombo).where(WeeklyCombo.recommendation_id.in_(old_recs))))
            tokens_deleted = await delete_expired_refresh_tokens(session)
            await session.commit()
            _log.info(
                "[cron] prune_old_combos: deleted %d rows older than %s, %d expired refresh tokens",
                result.rowcount, cutoff, tokens_deleted,
            )
            return {"cutoff": str(cutoff), "deleted": result.rowcount, "refresh_tokens_deleted": tokens_deleted}
        except Exception as exc:
            await session.rollback()
            _log.error("[cron] prune_old_combos failed: %s", exc, exc_info=True)
            raise HTTPException(status_code=500, detail="Cron job failed") from exc
