-- Attendance is binary across the ERP: present or absent only.
-- Normalize legacy states before enforcing the new constraint.
update public.attendance_records
set attendance_status = 'absent'
where attendance_status not in ('present', 'absent');

alter table public.attendance_records
  drop constraint if exists attendance_records_attendance_status_check;

alter table public.attendance_records
  add constraint attendance_records_attendance_status_check
  check (attendance_status in ('present', 'absent'));
