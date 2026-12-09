"""Pydantic schemas for the Unified Agent Office API."""
from typing import Optional

from pydantic import BaseModel, Field


TASK_STATUS_RE = "^(backlog|new|in_progress|waiting_for_review|blocked|completed|cancelled)$"


class AgentCreate(BaseModel):
    name: str
    role: str = "assistant"
    job_title: str = ""
    employee_type: str = "simulated"
    provider: str = "demo"
    model: str = ""
    api_key: str = ""
    system_prompt: str = ""
    personality: str = ""
    telegram_bot_token: str = ""
    telegram_username: str = ""
    fallback_provider: str = ""
    fallback_model: str = ""
    custom_base_url: str = ""
    rank: str = "Captain"
    hall_id: Optional[int] = None


class AgentUpdate(BaseModel):
    name: Optional[str] = None
    role: Optional[str] = None
    job_title: Optional[str] = None
    employee_type: Optional[str] = None
    appearance_json: Optional[str] = None
    provider: Optional[str] = None
    model: Optional[str] = None
    api_key: Optional[str] = None
    system_prompt: Optional[str] = None
    personality: Optional[str] = None
    telegram_bot_token: Optional[str] = None
    telegram_username: Optional[str] = None
    fallback_provider: Optional[str] = None
    fallback_model: Optional[str] = None
    custom_base_url: Optional[str] = None
    rank: Optional[str] = None
    hall_id: Optional[int] = None
    status: Optional[str] = None


class HallCreate(BaseModel):
    name: str
    name_ar: str = ""
    icon: str = "🏛️"
    accent_color: str = "#22c55e"
    description: str = ""


class TelegramAccountCreate(BaseModel):
    label: str
    phone: str
    username: str = ""
    encrypted_session: str = ""


class TelegramBotCreate(BaseModel):
    name: str
    username: str = ""
    encrypted_token: str
    account_id: Optional[int] = None
    agent_id: Optional[int] = None
    group_chat_id: str = ""
    auto_reply: bool = True


class HubSettingsUpdate(BaseModel):
    telegram_api_id: Optional[str] = None
    telegram_api_hash: Optional[str] = None
    broadcast_delay_sec: Optional[float] = None
    default_group_id: Optional[str] = None


class ToolConnectionCreate(BaseModel):
    tool_id: str
    name: str
    auth_type: str = "api_key"
    secret_value: str = ""
    base_url: str = ""


class CommanderUpdate(BaseModel):
    name: Optional[str] = None
    title: Optional[str] = None


class CommanderAvatarUpload(BaseModel):
    data_url: str


class TaskCreate(BaseModel):
    title: str
    description: str = ""
    assignee_agent_id: Optional[int] = None
    status: str = Field(default="backlog", pattern=TASK_STATUS_RE)
    priority: str = "normal"
    due_date: str = ""
    department: str = ""
    project: str = ""
    required_deliverable: str = ""


class TaskStatus(BaseModel):
    status: str = Field(pattern=TASK_STATUS_RE)


class TaskUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    status: Optional[str] = Field(default=None, pattern=TASK_STATUS_RE)
    assignee_agent_id: Optional[int] = None
    result: Optional[str] = None
    priority: Optional[str] = None
    due_date: Optional[str] = None
    department: Optional[str] = None
    project: Optional[str] = None
    required_deliverable: Optional[str] = None


class TaskHandoverCreate(BaseModel):
    to_agent_id: int
    delivered_output: str = ""
    next_action: str = ""


class CompanySettingsUpdate(BaseModel):
    company_name: Optional[str] = None
    ceo_name: Optional[str] = None
    logo_url: Optional[str] = None
    timezone: Optional[str] = None
    office_time_mode: Optional[str] = None
    office_time_offset_sec: Optional[int] = None
    office_time_speed: Optional[float] = None
    graphics_quality: Optional[str] = None


class TelegramSendRequest(BaseModel):
    agent_id: int
    text: str


class LogCreate(BaseModel):
    agent_id: Optional[int] = None
    session_id: Optional[int] = None
    channel: str = "dashboard"
    role: str = "system"
    content: str


class ApprovalCreate(BaseModel):
    title: str
    description: str = ""
    agent_id: Optional[int] = None


class MemoryCreate(BaseModel):
    content: str
    scope: str = Field(default="global", pattern="^(global|agent|session)$")
    agent_id: Optional[int] = None
    category: str = "general"
    tags: str = ""
    importance: int = Field(default=1, ge=1, le=5)


class MemoryUpdate(BaseModel):
    content: Optional[str] = None
    scope: Optional[str] = Field(default=None, pattern="^(global|agent|session)$")
    agent_id: Optional[int] = None
    category: Optional[str] = None
    tags: Optional[str] = None
    importance: Optional[int] = Field(default=None, ge=1, le=5)


class ChatRequest(BaseModel):
    message: str
    agent_id: Optional[int] = None  # None = leader
    channel: str = "dashboard"
    session_id: Optional[int] = None
    verify: bool = False
