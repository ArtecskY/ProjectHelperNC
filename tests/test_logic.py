import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parents[1]))
from logic import *

class T(unittest.TestCase):
    def test_skills(self):
        self.assertEqual(parse_skills(" gale:10 ,ar_owl : 5,"), [["gale", 10], ["ar_owl", 5]]); self.assertEqual(parse_skills(""), [])
        for bad in ("gale", "gale:x", "ธนู:3", "a:1;b:2"):
            with self.assertRaises(ValueError): parse_skills(bad)
    def test_validate(self):
        self.assertEqual(validate(DEFAULT), [])
        for change in ({"stats": "dex, hp"}, {"skills": "gale"}, {"max_deaths": 0}, {"min_red_potions": "20"}, {"owner_idle_seconds": True}, {"stuck_minutes": 1000}):
            self.assertEqual(len(validate({**DEFAULT, **change})), 1, change)
    def test_script_config(self):
        c = script_config(DEFAULT)
        self.assertEqual((c["statOrder"], c["skillOrder"][1], c["autoPoints"], c["minRedPotions"], c["maxDeaths"], c["stuckMinutes"]), (["dex", "agi", "luk", "vit"], ["gale", 10], True, 20, 2, 10))
        self.assertFalse(script_config({**DEFAULT, "stats": "", "skills": ""})["autoPoints"])
        self.assertTrue(script_config({**DEFAULT, "stats": " ", "skills": "gale:3"})["autoPoints"])
    def test_fresh(self):
        self.assertEqual(fresh([], ["a", "b"]), ["a", "b"]); self.assertEqual(fresh(["a", "b"], ["a", "b"]), [])
        self.assertEqual(fresh(["a", "b"], ["a", "b", "b"]), ["b"]); self.assertEqual(fresh(["a", "b", "c"], ["b", "c", "d"]), ["d"])     # บันทึกเลื่อนไปแล้ว
        self.assertEqual(fresh(["a", "b"], ["x"]), ["x"])               # ใส่สคริปต์ใหม่ บันทึกเริ่มใหม่
    def test_lines(self):
        self.assertEqual(message("01:49 ยาแดงเหลือ 19 ขวด"), "ยาแดงเหลือ 19 ขวด"); self.assertEqual(message("กด ต่อไป"), "กด ต่อไป")
        self.assertEqual([stop_reason(x) for x in ("01:49 ยาแดงเหลือ 19 ขวด กลับไปเติมก่อน", "01:57 ตายครบกำหนด ลองเติมยา", "02:00 เควสไม่ขยับ อาจต้องทำเอง",
                                                  "03:00 มีหน้าตรวจว่าเป็นมนุษย์ กรุณาทำเอง", "03:01 ผิดพลาด: x", "01:44 พักให้เจ้าของใช้จอ", "01:42 หมดแรง ครั้งที่ 1 กลับค่าย")],
                         ["potions", "deaths", "stuck", "human", "error", None, None])
        self.assertEqual(set(WAITING), {w for _, w in STOPS} - {"potions"})
    def test_quest(self):
        real = "พาไปความเมตตาของหมอ ทำเควสเนื้อเรื่องก่อน: ห้องทดลองใต้ดิน · มอนแรงเกินไป ฝึกให้ถึง Lv 26 ก่อน"
        self.assertEqual((gate(real), gate("ห้องทดลองใต้ดิน · ฟาร์มให้ถึง Lv 32 ก่อน"), gate("ประกายแดด 8/20"), gate("")), (26, 32, None, None))
        self.assertEqual(quest_name("พาไปแสงแดดในขวด กลางวันแล้ว · อีก 24 นาทีจะมืด · เควสเนื้อเรื่อง · ซิสเตอร์เมล (ค่ายกลางป่า) · ประกายแดด 8/20 (จากซอมบี้ชาวนา กลางวัน)"),
                         "แสงแดดในขวด กลางวันแล้ว · ประกายแดด 8/20 (จากซอมบี้ชาวนา กลางวัน)")
        self.assertEqual(quest_name(""), "-")
unittest.main()
