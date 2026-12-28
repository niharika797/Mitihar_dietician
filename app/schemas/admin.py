from pydantic import BaseModel, EmailStr, Field, field_validator
from typing import Optional
from datetime import datetime

class CreateDoctorRequest(BaseModel):
    email:          EmailStr
    password:       str           = Field(..., min_length=8)
    name:           str           = Field(..., min_length=1, max_length=100)
    phone:          Optional[str] = Field(
        default=None,
        max_length=20,
        pattern=r"^\+?[\d\s\-\(\)]{7,20}$",
    )
    specialization: Optional[str] = Field(default=None, max_length=100)
    clinic_name:    Optional[str] = Field(default=None, max_length=200)
    city:           Optional[str] = Field(default=None, max_length=100)

    @field_validator("name", "phone", "specialization", "clinic_name", "city", mode="before")
    @classmethod
    def strip_text_fields(cls, v):
        if isinstance(v, str):
            return v.strip() or None  # an empty form field means "not given"
        return v

    @field_validator("password")
    @classmethod
    def password_strength(cls, v: str) -> str:
        if not any(c.isalpha() for c in v):
            raise ValueError("Password must contain at least one letter")
        if not any(c.isdigit() for c in v):
            raise ValueError("Password must contain at least one digit")
        return v

class DoctorAdminView(BaseModel):
    id: int
    email: str
    name: str
    phone: Optional[str]
    specialization: Optional[str]
    clinic_name: Optional[str]
    city: Optional[str]
    is_active: bool
    created_at: datetime
    patient_count: Optional[int] = None   # set by the doctor list only
    model_config = {"from_attributes": True}

class UpdateDoctorRequest(BaseModel):
    name:           Optional[str] = Field(default=None, min_length=1, max_length=100)
    specialization: Optional[str] = Field(default=None, max_length=100)
    clinic_name:    Optional[str] = Field(default=None, max_length=200)
    city:           Optional[str] = Field(default=None, max_length=100)
    phone:          Optional[str] = Field(default=None, max_length=20, pattern=r"^\+?[\d\s\-\(\)]{7,20}$")

    @field_validator("name", "phone", "specialization", "clinic_name", "city", mode="before")
    @classmethod
    def strip_text_fields(cls, v):
        if isinstance(v, str):
            return v.strip() or None  # an empty form field means "not given"
        return v


class PlatformStats(BaseModel):
    total_patients: int
    active_subscriptions: int
    total_doctors: int
    total_plans_generated: int
    expiring_soon_count: int = 0
    pending_renewals_count: int = 0
    total_consultations_this_month: int = 0


class DoctorDetailView(DoctorAdminView):
    """Full doctor view with patient count."""
    patient_count: int = 0
    mfa_enabled: bool
    model_config = {"from_attributes": True}


class AuditLogEntry(BaseModel):
    id: int
    actor_id: int
    actor_role: str
    action: str
    entity_type: Optional[str]
    entity_id: Optional[int]
    detail: dict
    ip_address: Optional[str]
    created_at: datetime
    model_config = {"from_attributes": True}


class PaginatedAuditLogs(BaseModel):
    logs: list[AuditLogEntry]
    total: int
    page: int
    page_size: int


class GenerateCodesAdminRequest(BaseModel):
    doctor_id: int = Field(..., gt=0)
    count: int = Field(..., ge=1, le=100)
    expires_in_days: int = Field(default=30, ge=1, le=365)


class CodeAdminView(BaseModel):
    id: int
    doctor_id: int
    code: str
    is_used: bool
    used_by_patient_id: Optional[int]
    expires_at: Optional[datetime]
    created_at: datetime
    model_config = {"from_attributes": True}


class FoodAdminView(BaseModel):
    id: int
    recipe_name: str
    slot_type: str
    diet_type: str
    source: str
    is_verified: bool
    cal_per_serving: float
    created_at: datetime
    # What the admin must check before approving. contains=None: nobody has said.
    ingredients: list[str] = []
    contains: Optional[list[str]] = None


class AdminPatientView(BaseModel):
    id: int
    name: str
    email: str
    gender: str
    subscription_status: str
    user_type: str
    doctor_id: Optional[int]
    bmi: Optional[float]
    token_1: Optional[str]
    token_1_active: Optional[bool]
    token_1_expiry: Optional[datetime]
    created_at: datetime
    model_config = {"from_attributes": True}


class PaginatedAdminPatients(BaseModel):
    patients: list[AdminPatientView]
    total: int
    page: int
    page_size: int
