"""The calendar day for patients and doctors. The server runs on UTC, which is still "yesterday"
in India until 05:30, so date.today() must not be used for anything a person sees."""
from datetime import date, datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))


def local_today() -> date:
    return datetime.now(IST).date()


def age_on(dob: date | None) -> int:
    """Age in full years; 30 when the birth date isn't known yet."""
    if dob is None:
        return 30
    today = local_today()
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
