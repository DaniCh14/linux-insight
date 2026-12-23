from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

type Bytes = Annotated[int, Field(ge=0)]
type Rate = Annotated[float, Field(ge=0)]


class Response(BaseModel):
    model_config = ConfigDict(from_attributes=True, strict=True, allow_inf_nan=False)
