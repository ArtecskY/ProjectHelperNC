"""หน้าต่างควบคุมและหน้าตั้งค่า"""
import json
import os
import tkinter as tk
import webbrowser
from tkinter import messagebox

from logic import ARCHER, validate

FONT = ("Tahoma", 10)


def save(path, cfg):
    """เขียนไฟล์ใหม่ให้เสร็จก่อนค่อยแทนของเดิม กันไฟล์เสียถ้าดับกลางคัน"""
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf8")
    tmp.replace(path)


class Settings(tk.Toplevel):
    def __init__(self, root, cfg, on_save):
        super().__init__(root)
        self.title("ตั้งค่าบอท")
        self.attributes("-topmost", True)
        self.resizable(False, False)
        self.cfg, self.on_save = cfg, on_save

        f = self.group("ลงแต้มให้เมื่อเลเวลขึ้น")
        self.stats = self.text(f, 0, "ลำดับสเตตัส", cfg["stats"])
        self.skills = self.text(f, 1, "ลำดับอัปสกิล (รหัส:เลเวล)", cfg["skills"])
        tk.Label(f, font=("Tahoma", 8), justify="left", text="สเตตัส: ลงตัวแรกก่อน พอชนเพดานของเลเวลจึงลงตัวถัดไป (str agi vit int dex luk) เว้นว่าง = ไม่ลง\n"
                 "สกิล: เว้นว่าง = ไม่อัป · ค่าตั้งต้นเป็นของนักธนู อาชีพอื่นให้เว้นว่างไว้ก่อน").grid(row=2, column=0, columnspan=2, sticky="w")
        tk.Button(f, text="ใช้ค่าของนักธนู", font=("Tahoma", 8), command=lambda: self.skills.set(ARCHER)).grid(row=3, column=1, sticky="e", padx=8)

        f = self.group("หยุดเองเมื่อไร")
        self.red = self.number(f, 0, "ยาแดงเหลือต่ำกว่า (ขวด)", cfg["min_red_potions"])
        self.deaths = self.number(f, 1, "ตายครบ (ครั้ง)", cfg["max_deaths"])
        self.stuck = self.number(f, 2, "เควสไม่ขยับครบ (นาที)", cfg["stuck_minutes"])

        f = self.group("ใช้จอร่วมกับเจ้าของ")
        self.idle = self.number(f, 0, "ทำต่อเมื่อไม่มีคนกดจอ (วินาที)", cfg["owner_idle_seconds"])

        row = tk.Frame(self)
        row.pack(pady=10)
        tk.Button(row, text="บันทึก", bg="#7fc97f", width=14, font=FONT, command=self.submit).pack(side="left", padx=5)
        tk.Button(row, text="ยกเลิก", width=10, font=FONT, command=self.destroy).pack(side="left", padx=5)

    def group(self, title):
        f = tk.LabelFrame(self, text=title, font=("Tahoma", 10, "bold"), padx=8, pady=4)
        f.pack(fill="x", padx=12, pady=(8, 0))
        return f

    def text(self, f, row, label, value):
        tk.Label(f, text=label, font=FONT).grid(row=row, column=0, sticky="w", pady=1)
        var = tk.StringVar(self, value)
        tk.Entry(f, textvariable=var, width=52, font=FONT).grid(row=row, column=1, padx=8)
        return var

    def number(self, f, row, label, value):
        tk.Label(f, text=label, font=FONT).grid(row=row, column=0, sticky="w", pady=1)
        var = tk.StringVar(self, f"{value:,}")
        tk.Entry(f, textvariable=var, width=12, font=FONT, justify="right").grid(row=row, column=1, padx=8, sticky="w")

        def read():
            text = var.get().replace(",", "").strip()
            if not text.isdigit():
                raise ValueError(f"{label}: ใส่ตัวเลขเท่านั้น")
            return int(text)
        read.var = var
        return read

    def read(self):
        return {**self.cfg, "configured": True, "stats": self.stats.get().strip(), "skills": self.skills.get().strip(),
                "min_red_potions": self.red(), "max_deaths": self.deaths(), "stuck_minutes": self.stuck(),
                "owner_idle_seconds": self.idle()}

    def submit(self):
        try:
            cfg = self.read()
            errors = validate(cfg)
        except ValueError as e:
            errors = [str(e)]
        if errors:
            return messagebox.showerror("ยังบันทึกไม่ได้", "\n".join(errors), parent=self)
        self.on_save(cfg)
        self.destroy()


class Panel:
    def __init__(self, cfg, ctl, start, path):
        """start(cfg) เริ่มบอทและคืนเธรดของบอท"""
        self.cfg, self.ctl, self.start, self.path = cfg, ctl, start, path
        self.worker = self.settings = None
        r = self.root = tk.Tk()
        r.title("บอทช่วยทำเควส Night Camp")
        r.attributes("-topmost", True)
        self.status, self.quest = tk.StringVar(r), tk.StringVar(r)
        tk.Label(r, textvariable=self.status, font=("Tahoma", 12, "bold"), wraplength=520).pack(padx=12, pady=(10, 2))
        tk.Label(r, textvariable=self.quest, font=FONT, wraplength=520).pack()
        row = tk.Frame(r)
        row.pack(pady=8)
        self.buttons = {}
        for name, text, cmd, color in (("pause", "ฉันจะใช้จอ", ctl.paused.set, "#f3c14b"),
                                       ("resume", "ให้บอททำต่อ", self.resume, "#7fc97f"),
                                       ("settings", "ตั้งค่า", self.open_settings, "#a9c7e8"),
                                       ("log", "เปิด log", self.open_log, "#f0b48a"),
                                       ("stop", "หยุด", ctl.stop.set, "#e57373")):
            b = self.buttons[name] = tk.Button(row, text=text, command=cmd, bg=color, width=10, height=2)
            b.pack(side="left", padx=4)
        self.box = tk.Text(r, width=64, height=14, font=("Tahoma", 9), state="disabled")
        self.box.pack(padx=10, pady=(0, 10))
        r.protocol("WM_DELETE_WINDOW", self.quit)
        if cfg.get("configured") and not validate(cfg):
            self.worker = start(cfg)
        else:
            ctl.status = "ตั้งค่าแล้วกดบันทึกเพื่อเริ่ม"
            r.after(200, self.open_settings)
        self.refresh()

    def resume(self):
        self.ctl.paused.clear()
        self.ctl.resume.set()

    def open_log(self):
        log = self.path.with_name("log.txt")
        if not log.exists():
            return messagebox.showinfo("log", "ยังไม่มี log.txt", parent=self.root)
        if hasattr(os, "startfile"):
            os.startfile(log)                    # เปิดด้วยโปรแกรมอ่านข้อความของ Windows
        else:
            webbrowser.open(log.as_uri())

    def open_settings(self):
        if self.settings and self.settings.winfo_exists():
            return self.settings.lift()
        self.settings = Settings(self.root, self.cfg, self.saved)

    def saved(self, cfg):
        save(self.path, cfg)
        self.cfg = cfg
        if self.worker:
            self.ctl.new_cfg = cfg          # บอทหยิบไปใช้เองในรอบถัดไป
        else:
            self.worker = self.start(cfg)

    def refresh(self):
        self.ctl.editing = bool(self.settings and self.settings.winfo_exists())
        if self.ctl.restart.is_set() and not (self.worker and self.worker.is_alive()):
            return self.root.destroy()           # ตัวเปิดโปรแกรมจะอัปเดตแล้วเปิดใหม่
        self.status.set(self.ctl.status)
        self.quest.set(f"เควส: {self.ctl.quest}")
        while not self.ctl.lines.empty():
            line, alert = self.ctl.lines.get()
            self.box.config(state="normal")
            self.box.insert("end", ("[!] " if alert else "") + line + "\n")
            self.box.see("end")
            self.box.config(state="disabled")
            if alert:
                self.root.bell()
        self.root.after(300, self.refresh)

    def quit(self):
        self.ctl.stop.set()
        if self.worker:
            self.worker.join(5)
        self.root.destroy()
