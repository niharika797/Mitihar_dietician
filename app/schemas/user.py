from pydantic import AliasChoices, BaseModel, EmailStr, field_validator, ConfigDict, Field
from typing import Literal, Optional
from enum import Enum
from datetime import date
from ..core.clock import age_on
from . import BoundedStrList


def check_adult(dob: Optional[date]) -> Optional[date]:
    """The plans use adult energy formulas, so a birth date must make the patient 18 to 120."""
    if dob is not None and not 18 <= age_on(dob) <= 120:
        raise ValueError("You must be 18 or older to use Mityahar")
    return dob


class ActivityLevel(str, Enum):
    SEDENTARY = "S"
    LIGHTLY_ACTIVE = "LA"
    MODERATELY_ACTIVE = "MA"
    VERY_ACTIVE = "VA"
    SUPER_ACTIVE = "SA"


class DietType(str, Enum):
    VEGETARIAN = "Vegetarian"
    NON_VEGETARIAN = "Non-Vegetarian"
    EGGETARIAN = "Eggetarian"


class HealthCondition(str, Enum):
    HEALTHY = "Healthy"
    DIABETIC = "Diabetic-Friendly"
    GYM = "Gym-Friendly"


class UserCreate(BaseModel):
    """
    Registration schema — only email/name/password are required.
    Profile fields have sensible defaults for the DB's NOT NULL columns;
    real values are collected during the onboarding step.
    """
    email: EmailStr
    name: str = Field(..., min_length=1, max_length=100)
    password: str = Field(..., min_length=8)
    doctor_code: Optional[str] = Field(default=None)
    date_of_birth: Optional[date] = Field(default=None)
    gdpr_consent: bool = Field(..., description="User must explicitly accept data collection to register")
    gender: str = Field(default="Other", max_length=20)
    height: float = Field(default=0, ge=0, le=300)
    weight: float = Field(default=0, ge=0, le=500)
    activity_level: ActivityLevel = Field(default=ActivityLevel.LIGHTLY_ACTIVE)
    diet: DietType = Field(default=DietType.VEGETARIAN)
    health_condition: HealthCondition = Field(default=HealthCondition.HEALTHY)
    age: Optional[int] = Field(None, gt=0, le=120)
    diabetes_status: Optional[str] = Field(default=None, max_length=50)
    gym_goal: Optional[str] = Field(default=None, max_length=50)
    region: Optional[Literal["North", "South", "East", "West"]] = None

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, v):
        if isinstance(v, str):
            return v.strip()
        return v

    @field_validator("password")
    @classmethod
    def password_strength(cls, v: str) -> str:
        """
        Enforce minimum password security policy:
        - At least 8 characters
        - At least one letter
        - At least one digit
        This prevents trivially weak passwords like '12345678' or 'aaaaaaaa'.
        """
        if len(v) < 8:
            raise ValueError("Password must be at least 8 characters long")
        if not any(c.isalpha() for c in v):
            raise ValueError("Password must contain at least one letter")
        if not any(c.isdigit() for c in v):
            raise ValueError("Password must contain at least one digit")
        return v

class UserUpdate(BaseModel):
    email: Optional[EmailStr] = None
    current_password: Optional[str] = None  # needed to change the email
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    age: Optional[int] = Field(None, gt=0, le=120)
    height: Optional[float] = Field(None, ge=100, le=250)
    # the patient app sends weight_kg (as in PatientProfile); without the alias it was silently dropped
    weight: Optional[float] = Field(None, ge=25, le=300, validation_alias=AliasChoices("weight", "weight_kg"))
    activity_level: Optional[ActivityLevel] = None
    diet: Optional[DietType] = None
    health_condition: Optional[HealthCondition] = None
    diabetes_status: Optional[str] = Field(default=None, max_length=50)
    gym_goal: Optional[str] = Field(default=None, max_length=50)
    region: Optional[Literal["North", "South", "East", "West"]] = None
    # the patient app's Edit Profile screen sends both; without them they were silently dropped
    target_weight_kg: Optional[float] = Field(None, ge=25, le=300)
    phone: Optional[str] = Field(default=None, max_length=20, pattern=r"^\+?[\d\s\-\(\)]{7,20}$")
    date_of_birth: Optional[date] = None
    pace_preference: Optional[Literal["slow", "moderate", "fast"]] = None
    health_goals: Optional[BoundedStrList] = None
    medical_conditions: Optional[BoundedStrList] = None
    food_allergies: Optional[BoundedStrList] = None

    _adult = field_validator("date_of_birth")(check_adult)

    @field_validator("name", "diabetes_status", "gym_goal", "region", "phone", mode="before")
    @classmethod
    def strip_text_fields(cls, v):
        if isinstance(v, str):
            return v.strip()
        return v

class UserResponse(BaseModel):
    """Response model that maps Patient ORM fields to the API contract."""
    id: int
    email: EmailStr
    name: str
    gender: str
    height_cm: float
    weight_kg: float
    activity_level: str
    diet_type: str
    health_condition: Optional[str] = None
    region: Optional[str] = None
    is_active: bool = True

    model_config = ConfigDict(from_attributes=True)