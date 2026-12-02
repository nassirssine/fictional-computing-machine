-- Shared hospital shift schedules and bilingual on-duty doctor names.
CREATE TABLE IF NOT EXISTS shift_settings (
  shift_key TEXT PRIMARY KEY,
  from_time TEXT NOT NULL DEFAULT '',
  to_time TEXT NOT NULL DEFAULT '',
  days TEXT NOT NULL DEFAULT '[]',
  overrides TEXT NOT NULL DEFAULT '{}'
);
ALTER TABLE doctors ADD COLUMN shift_key TEXT DEFAULT '';
ALTER TABLE doctors ADD COLUMN morning_doctor_name_ar TEXT DEFAULT '';
ALTER TABLE doctors ADD COLUMN morning_doctor_name_en TEXT DEFAULT '';
ALTER TABLE doctors ADD COLUMN evening_doctor_name_ar TEXT DEFAULT '';
ALTER TABLE doctors ADD COLUMN evening_doctor_name_en TEXT DEFAULT '';
