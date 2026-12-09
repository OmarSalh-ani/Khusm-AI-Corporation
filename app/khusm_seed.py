"""Seed Khusm AI Corporation departments and demo identity (idempotent)."""

KHUSM_DEPARTMENTS = [
    ("Executive Office", "مكتب الرئيس التنفيذي", "👔", "#087F70", "CEO Elmistro & executive leadership"),
    ("Reception", "الاستقبال", "🛎️", "#10283F", "Welcome desk and visitor waiting area"),
    ("Claims", "المطالبات", "📋", "#087F70", "Insurance claims processing"),
    ("Medical Approvals", "الموافقات الطبية", "🏥", "#10B981", "Clinical authorization workflows"),
    ("Call Center", "مركز الاتصال", "📞", "#06b6d4", "Customer voice operations"),
    ("Provider Network", "شبكة مقدمي الخدمة", "🌐", "#6366f1", "Provider relations"),
    ("Account Management", "إدارة الحسابات", "💼", "#8b5cf6", "Client account stewardship"),
    ("Human Resources", "الموارد البشرية", "🤝", "#f59e0b", "People operations"),
    ("Pricelist Management", "إدارة قوائم الأسعار", "💰", "#eab308", "Pricing catalogs"),
    ("Research and Development", "البحث والتطوير", "🔬", "#14b8a6", "Innovation lab"),
    ("Software Engineering", "هندسة البرمجيات", "💻", "#22c55e", "Product engineering"),
    ("Medicard", "ميديكارد", "💳", "#ec4899", "Medicard program office"),
    ("Cafeteria", "الكافتيريا", "☕", "#d97706", "Dining and coffee breaks"),
    ("Prayer Room", "مصلى", "🕌", "#64748b", "Prayer and ablution facilities"),
]


def ensure_khusm_departments(conn) -> None:
    for name, name_ar, icon, accent, desc in KHUSM_DEPARTMENTS:
        conn.execute(
            "INSERT OR IGNORE INTO halls (name, name_ar, icon, accent_color, description) VALUES (?,?,?,?,?)",
            (name, name_ar, icon, accent, desc),
        )


def ensure_khusm_commander(conn) -> None:
    conn.execute(
        "UPDATE commander_profile SET name = ?, title = ? "
        "WHERE id = 1 AND (name = 'القائد الأعلى' OR name = 'Supreme Commander' OR title = 'Supreme Commander')",
        ("Elmistro", "Chief Executive Officer — Khusm AI Corporation"),
    )


def ensure_company_settings(conn) -> None:
    conn.execute(
        "INSERT OR IGNORE INTO company_settings (id, company_name, ceo_name, demo_seed_version) "
        "VALUES (1, 'Khusm AI Corporation', 'Elmistro', 1)"
    )