import re
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    SecretStr,
    StringConstraints,
    model_validator,
)
from pydantic_settings import BaseSettings, SettingsConfigDict

DISCLAIMER = (
    "For informational and clinical reference purposes; consult a registered "
    "dietitian or physician before making medical dietary changes"
)
SOURCE = "Nutrition data sourced from USDA FoodData Central"
TITLE = "Personalized Nutrition & Diet Plan"
ACTIVITY = {
    "sedentary": 1.2,
    "light": 1.375,
    "moderate": 1.55,
    "active": 1.725,
    "very_active": 1.9,
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", extra="ignore", hide_input_in_errors=True
    )
    fdc_api_key: SecretStr = Field(min_length=5)
    plan_signing_key: SecretStr = Field(min_length=32)
    auth_mode: Literal["service", "supabase"] = "service"
    service_token: SecretStr = SecretStr("")
    nutrition_gateway_key: SecretStr = SecretStr("")
    supabase_url: str = ""
    supabase_anon_key: SecretStr = SecretStr("")
    edamam_app_id: SecretStr = SecretStr("")
    edamam_app_key: SecretStr = SecretStr("")
    cache_ttl_seconds: int = Field(default=3600, ge=10, le=86400)
    fdc_calls_per_hour: int = Field(default=900, ge=1, le=1000)

    @model_validator(mode="after")
    def configured(self):
        token = self.service_token.get_secret_value()
        if self.auth_mode == "service":
            if (
                len(token) < 32
                or not token.isascii()
                or token == self.plan_signing_key.get_secret_value()
            ):
                raise ValueError("Set separate random signing and service secrets")
        elif (
            not re.fullmatch(r"https://[a-z0-9.-]+", self.supabase_url)
            or not self.supabase_anon_key
        ):
            raise ValueError("Set the HTTPS Supabase origin and public key")
        if self.auth_mode == "supabase":
            key = self.nutrition_gateway_key.get_secret_value()
            if (
                not re.fullmatch(r"[a-f0-9]{64}", key)
                or key == self.plan_signing_key.get_secret_value()
            ):
                raise ValueError("Set a separate random 32-byte hex gateway secret")
        if bool(self.edamam_app_id) != bool(self.edamam_app_key):
            raise ValueError("Configure both Edamam credentials or neither")
        return self


class Strict(BaseModel):
    model_config = ConfigDict(
        extra="forbid", strict=True, allow_inf_nan=False, hide_input_in_errors=True
    )


Text = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=80,
        pattern=r"^[^\x00-\x1f\x7f<>\ufffe\uffff\u202a-\u202e\u2066-\u2069]+$",
    ),
]


class Profile(Strict):
    name: Text
    age: int = Field(ge=19, le=78)
    gender: Text
    equation_sex: Literal["male", "female"] | None = None
    weight_kg: float = Field(ge=20, le=400)
    height_cm: float = Field(ge=90, le=250)
    activity_level: Literal["sedentary", "light", "moderate", "active", "very_active"]
    medical_conditions: list[Text] = Field(default_factory=list, max_length=10)
    allergies: list[Text] = Field(default_factory=list, max_length=12)
    dietary_preference: Text = "unspecified"

    @model_validator(mode="after")
    def equation(self):
        if self.equation_sex is None and self.gender.lower() not in ("male", "female"):
            raise ValueError("Specify equation_sex for the selected equation")
        return self


class Item(Strict):
    fdc_id: int | None = Field(default=None, gt=0, le=99999999)
    name: Text | None = None
    grams: float = Field(gt=0, le=3000)

    @model_validator(mode="after")
    def selector(self):
        if (self.fdc_id is None) == (self.name is None):
            raise ValueError("Provide either fdc_id or name")
        return self


class Meal(Strict):
    slot: Literal["breakfast", "lunch", "dinner", "snacks"]
    foods: list[Item] = Field(min_length=1, max_length=8)


class PlanRequest(Strict):
    patient_profile: Profile
    meals: list[Meal] = Field(min_length=1, max_length=4)

    @model_validator(mode="after")
    def limits(self):
        if len({m.slot for m in self.meals}) != len(self.meals):
            raise ValueError("Merge duplicate meal slots")
        if sum(len(m.foods) for m in self.meals) > 16:
            raise ValueError("Maximum 16 items per day")
        return self


class SignedPlan(Strict):
    plan: dict
    signature: str = Field(pattern=r"^[0-9a-f]{64}$")
