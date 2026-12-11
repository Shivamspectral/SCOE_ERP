-- Attendance is binary across the ERP: present or absent only.
-- A legacy "late" entry still means the student attended, so preserve it as present.
-- Other legacy exception states are normalized to absent before enforcing the constraint.
update public.attendance_records
set attendance_status = case when attendance_status = 'late' then 'present' else 'absent' end
where attendance_status not in ('present', 'absent');

alter table public.attendance_records
  drop constraint if exists attendance_records_attendance_status_check;

alter table public.attendance_records
  add constraint attendance_records_attendance_status_check
  check (attendance_status in ('present', 'absent'));
