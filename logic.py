"""ส่วนตัดสินใจล้วน ๆ ไม่ยุ่งกับเบราว์เซอร์ จึงทดสอบแยกได้"""
import re

STATS = ("str", "agi", "vit", "int", "dex", "luk")
ARCHER = "ar_bowmastery:10, gale:10, ar_owl:10, ar_concentrate:5, shower:10"     # ลำดับอัปสกิลของนักธนู

DEFAULT = {"url": "https://play.nightcamp.app/",
           "stats": "dex, agi, luk, vit",
           "skills": ARCHER,
           "min_red_potions": 20,
           "max_deaths": 2,
           "stuck_minutes": 10,
           "owner_idle_seconds": 30}

# ข้อความที่สคริปต์ในหน้าเกมพิมพ์ตอนหยุดเอง -> เหตุผล
STOPS = (("ยาแดงเหลือ", "potions"), ("ตายครบกำหนด", "deaths"), ("เควสไม่ขยับ", "stuck"),
         ("มีหน้าตรวจว่าเป็นมนุษย์", "human"), ("ผิดพลาด:", "error"))
WAITING = {"deaths": "ตายหลายครั้ง เติมยาหรือเก็บเลเวลก่อน", "stuck": "เควสไม่ขยับ อาจต้องทำเอง",
           "human": "เกมขอตรวจว่าเป็นมนุษย์ ต้องทำเอง", "error": "สคริปต์ผิดพลาด ส่ง log.txt ให้คนดูแล"}


def parse_skills(text):
    """'gale:10, ar_owl:5' -> [['gale', 10], ['ar_owl', 5]] เว้นว่าง = ไม่อัปสกิล"""
    out = []
    for part in filter(None, (p.strip() for p in text.split(","))):
        m = re.fullmatch(r"([A-Za-z0-9_]+)\s*:\s*(\d+)", part)
        if not m:
            raise ValueError(f"ลำดับสกิล '{part}' ต้องเป็นรูปแบบ รหัส:เลเวล เช่น gale:10")
        out.append([m[1], int(m[2])])
    return out


def parse_stats(text):
    """'dex, agi' -> ['dex', 'agi'] เว้นว่าง = ไม่ลงสเตตัส"""
    out = [p.strip().lower() for p in text.split(",") if p.strip()]
    for k in out:
        if k not in STATS:
            raise ValueError(f"ลำดับสเตตัส '{k}' ต้องเป็น {' '.join(STATS)}")
    return out


def validate(cfg):
    errors = []
    for parse, key in ((parse_stats, "stats"), (parse_skills, "skills")):
        try:
            parse(cfg.get(key, ""))
        except ValueError as e:
            errors.append(str(e))
    for key, label, low, high in (("min_red_potions", "หยุดเมื่อยาแดงต่ำกว่า", 0, 9999), ("max_deaths", "หยุดเมื่อตายครบ", 1, 99),
                                  ("stuck_minutes", "ถือว่าเควสค้างเมื่อนิ่งครบ", 1, 999), ("owner_idle_seconds", "ทำต่อเมื่อไม่มีคนกดจอ", 3, 3600)):
        v = cfg.get(key)
        if not isinstance(v, int) or isinstance(v, bool) or not low <= v <= high:
            errors.append(f"{label}: ใส่ตัวเลข {low:,} ถึง {high:,}")
    return errors


def script_config(cfg):
    """แปลงการตั้งค่าของโปรแกรม เป็น CONFIG ของสคริปต์ในหน้าเกม"""
    stats, skills = parse_stats(cfg["stats"]), parse_skills(cfg["skills"])
    return {"statOrder": stats, "skillOrder": skills, "autoPoints": bool(stats or skills),
            "minRedPotions": cfg["min_red_potions"], "maxDeaths": cfg["max_deaths"], "stuckMinutes": cfg["stuck_minutes"]}


def fresh(old, new):
    """บรรทัดใน new ที่ยังไม่เคยเห็นใน old (สคริปต์เก็บบันทึกแค่ช่วงท้าย จึงเทียบจากส่วนที่ซ้อนกัน)"""
    for k in range(min(len(old), len(new)), 0, -1):
        if old[-k:] == new[:k]:
            return new[k:]
    return list(new)


def message(line):
    """ตัดเวลาที่สคริปต์ใส่ไว้หน้าบรรทัดออก"""
    return re.sub(r"^\d{1,2}[:.]\d{2}\s+", "", line)


def stop_reason(line):
    text = message(line)
    return next((why for start, why in STOPS if text.startswith(start)), None)


def gate(quest):
    """เลเวลที่เกมบังคับให้ถึงก่อนทำเควสต่อ ไม่มีคืน None"""
    m = re.search(r"(?:ฝึก|ฟาร์ม)ให้ถึง\s*Lv\s*(\d+)\s*ก่อน", quest or "")
    return int(m[1]) if m else None


def quest_name(quest):
    """ชื่อเควสกับความคืบหน้า ตัดปุ่มและเวลากลางวันกลางคืนออก"""
    text = re.sub(r"^พาไป\s*", "", quest or "")
    parts = [p.strip() for p in text.split("·") if p.strip()]
    if not parts:
        return "-"
    count = next((p for p in parts[1:] if re.search(r"\d+\s*/\s*\d+", p)), "")
    return parts[0] + (f" · {count}" if count else "")
