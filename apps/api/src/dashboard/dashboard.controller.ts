import { Controller, ForbiddenException, Get, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/supabase-auth.guard';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import { SupabaseRequestClient } from '../database/supabase-request-client.service';

export function summarizeVerifiedMarks(
  rows: Array<{ student_id: string | null; marks_obtained: number | string | null; max_marks: number | string | null }>,
) {
  const scoredRows = rows.map((row) => {
    const hasMarks = row.marks_obtained !== null && row.marks_obtained !== undefined && row.marks_obtained !== "";
    const hasMaximum = row.max_marks !== null && row.max_marks !== undefined && row.max_marks !== "";
    const obtained = Number(row.marks_obtained);
    const maximum = Number(row.max_marks);
    return {
      studentId: row.student_id,
      percentage: hasMarks && hasMaximum && Number.isFinite(obtained) && Number.isFinite(maximum) && maximum > 0
        ? (obtained / maximum) * 100
        : null,
    };
  }).filter((row) => row.percentage !== null);
  const averageScore = scoredRows.length
    ? Math.round((scoredRows.reduce((sum, row) => sum + row.percentage!, 0) / scoredRows.length) * 10) / 10
    : null;
  const lowScoreStudents = new Set(scoredRows.filter((row) => row.percentage! < 40 && row.studentId).map((row) => row.studentId)).size;
  return { averageScore, lowScoreStudents };
}

@Controller('dashboard')
@UseGuards(SupabaseAuthGuard)
export class DashboardController {
  constructor(private readonly db: SupabaseRequestClient) {}

  @Get('summary')
  async summary(@Req() request: AuthenticatedRequest) {
    const client = this.db.forRequest(request);

    // Resolve each HOD's department from the caller's trusted active assignment.
    const { data: callerHodRoles, error: callerHodRolesError } = await client.from('role_assignments')
      .select('department_id').eq('user_id', request.authUser!.id).eq('role', 'hod').eq('status', 'active').limit(1);
    if (callerHodRolesError) throw callerHodRolesError;
    const isHod = (callerHodRoles ?? []).length > 0;
    const assignedDepartmentId = callerHodRoles?.[0]?.department_id ?? null;

    const { data: department, error: departmentError } = assignedDepartmentId
      ? await client.from('departments').select('id,institution_id,code,name,status')
          .eq('id', assignedDepartmentId).eq('status', 'active').maybeSingle()
      : { data: null, error: null };

    const { data: profile, error: profileError } = await client.from('profiles')
      .select('institution_id,status').eq('user_id', request.authUser!.id).maybeSingle();
    if (profileError) throw profileError;

    const { data: hodAssignment, error: assignmentError } = department
      ? await client.from('role_assignments').select('id')
          .eq('user_id', request.authUser!.id).eq('role', 'hod')
          .eq('status', 'active').eq('department_id', department.id).maybeSingle()
      : { data: null, error: null };
    if (assignmentError) throw assignmentError;

    if (isHod && (
      !department || profile?.status !== 'active' ||
      profile.institution_id !== department.institution_id || !hodAssignment
    )) {
      throw new ForbiddenException('The HOD dashboard is not configured for the caller’s active department assignment');
    }

    if (isHod) {
      // Explicitly narrow the nullable Supabase result before using it below.
      if (!department) {
        throw new ForbiddenException('The HOD dashboard is not configured for the caller’s active department assignment');
      }
      const departmentId = department.id;
      const count = async (table: string, filters: Record<string, unknown> = {}) => {
        let query: any = client.from(table).select('id', { count: 'exact', head: true }).eq('department_id', departmentId);
        for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
        const { count: total, error } = await query;
        if (error) throw error;
        return total ?? 0;
      };

      const [
        studentsResult, facultyResult, classes, subjects, assignments, pendingApprovals,
        pendingTasks, publishedSessionsResult, verifiedMarksResult,
      ] = await Promise.all([
        client.from('academic_students').select('id', { count: 'exact', head: true })
          .eq('department_id', departmentId).eq('status', 'active'),
        client.from('role_assignments').select('user_id')
          .eq('department_id', departmentId).eq('role', 'faculty').eq('status', 'active').limit(5000),
        count('academic_classes', { status: 'active' }),
        count('academic_subjects', { status: 'active' }),
        count('assignment_records'),
        count('workflow_requests', { status: 'pending' }),
        count('faculty_workspace_records', { status: 'draft', resource: 'tasks' }),
        client.from('attendance_sessions').select('id,session_date')
          .eq('department_id', departmentId).in('status', ['submitted', 'verified'])
          .order('session_date', { ascending: true }).limit(1000),
        client.from('marks_records').select('student_id,marks_obtained,max_marks')
          .eq('department_id', departmentId).in('status', ['verified', 'locked'])
          .not('marks_obtained', 'is', null).limit(10000),
      ]);
      if (studentsResult.error) throw studentsResult.error;
      if (facultyResult.error) throw facultyResult.error;
      if (publishedSessionsResult.error) throw publishedSessionsResult.error;
      if (verifiedMarksResult.error) throw verifiedMarksResult.error;

      const facultyIds = [...new Set((facultyResult.data ?? []).map((row) => row.user_id).filter(Boolean))];
      const { data: activeFacultyProfiles, error: facultyProfilesError } = facultyIds.length
        ? await client.from('profiles').select('user_id').in('user_id', facultyIds).eq('status', 'active')
        : { data: [], error: null };
      if (facultyProfilesError) throw facultyProfilesError;
      const faculty = new Set((activeFacultyProfiles ?? []).map((row) => row.user_id)).size;

      const sessions = publishedSessionsResult.data ?? [];
      const sessionIds = sessions.map((row) => row.id);
      const attendanceRecordsResult = sessionIds.length
        ? await client.from('attendance_records').select('session_id,attendance_status')
            .in('session_id', sessionIds).eq('department_id', departmentId).limit(20000)
        : { data: [], error: null };
      if (attendanceRecordsResult.error) throw attendanceRecordsResult.error;

      const sessionDateById = new Map(sessions.map((row) => [row.id, row.session_date]));
      const weeklyAttendance = new Map<string, { date: Date; present: number; total: number }>();
      let presentAttendance = 0;
      let totalAttendance = 0;
      for (const row of attendanceRecordsResult.data ?? []) {
        const sessionDate = sessionDateById.get(row.session_id);
        if (!sessionDate) continue;
        const date = new Date(`${sessionDate}T00:00:00Z`);
        const monday = new Date(date);
        monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
        const key = monday.toISOString().slice(0, 10);
        const bucket = weeklyAttendance.get(key) ?? { date: monday, present: 0, total: 0 };
        bucket.total += 1;
        if (['present', 'late'].includes(row.attendance_status)) {
          bucket.present += 1;
          presentAttendance += 1;
        }
        totalAttendance += 1;
        weeklyAttendance.set(key, bucket);
      }
      const attendanceTrend = [...weeklyAttendance.entries()].slice(-8).map(([key, bucket]) => ({
        week: bucket.date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' }),
        attendance: bucket.total ? Math.round((bucket.present / bucket.total) * 1000) / 10 : 0,
      }));
      const { averageScore, lowScoreStudents } = summarizeVerifiedMarks(verifiedMarksResult.data ?? []);

      return {
        department: { id: department.id, code: department.code, name: department.name },
        students: studentsResult.count ?? 0,
        faculty,
        departments: 1,
        classes,
        subjects,
        assignments,
        pendingApprovals,
        pendingTasks,
        attendanceSessions: sessions.length,
        attendanceRate: totalAttendance ? Math.round((presentAttendance / totalAttendance) * 1000) / 10 : null,
        attendanceTrend,
        averageScore,
        lowScoreStudents,
        // CGPA is not currently stored on the active student records or marks schema.
        // Keep it null until verified CGPA records are available; never infer a CGPA
        // from raw marks percentages.
        averageCgpa: null,
        backlogStudents: null,
        averageBacklogs: null,
        notices: null,
        examSessionsPublished: null,
        applicationsUnderReview: null,
        openAdmissionCampaigns: null,
      };
    }

    const count = async (table: string, filters: Record<string, unknown> = {}) => {
      let query: any = client.from(table).select('id', { count: 'exact', head: true });
      for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
      const { count: total, error } = await query;
      if (error) throw error;
      return total ?? 0;
    };

    const [
      students, departments, classes, subjects, pendingApprovals, pendingTasks,
      notices, submittedSessions, totalAttendance, presentAttendance, lateAttendance,
      assignmentCount, examSessionsPublished, applicationsUnderReview, openAdmissionCampaigns, roleRows, markRows, studentDepartmentRows, departmentRows,
    ] = await Promise.all([
      count('academic_students', { status: 'active' }),
      count('departments', { status: 'active' }),
      count('academic_classes', { status: 'active' }),
      count('academic_subjects', { status: 'active' }),
      count('workflow_requests', { status: 'pending' }),
      count('faculty_workspace_records', { status: 'draft', resource: 'tasks' }),
      count('circulars', { status: 'published' }),
      count('attendance_sessions', { status: 'submitted' }),
      count('attendance_records'),
      count('attendance_records', { attendance_status: 'present' }),
      count('attendance_records', { attendance_status: 'late' }),
      count('assignment_records'),
      count('examination_sessions', { status: 'published' }),
      count('admission_applications', { status: 'under_review' }),
      count('admission_campaigns', { status: 'open' }),
      client.from('role_assignments').select('user_id').eq('role', 'faculty').eq('status', 'active').limit(5000),
      client.from('marks_records').select('student_id,marks_obtained,max_marks').not('marks_obtained', 'is', null).in('status', ['verified', 'locked']).limit(10000),
      client.from('academic_students').select('department_id').eq('status', 'active').limit(20000),
      client.from('departments').select('id,code,name').eq('status', 'active').order('name').limit(200),
    ]);
    if (roleRows.error) throw roleRows.error;
    if (markRows.error) throw markRows.error;
    if (studentDepartmentRows.error) throw studentDepartmentRows.error;
    if (departmentRows.error) throw departmentRows.error;
    const faculty = new Set((roleRows.data ?? []).map((row) => row.user_id)).size;
    const { averageScore, lowScoreStudents } = summarizeVerifiedMarks(markRows.data ?? []);
    const attendanceRate = totalAttendance ? Math.round(((presentAttendance + lateAttendance) / totalAttendance) * 1000) / 10 : null;
    const strengthByDepartment = new Map<string, number>();
    for (const row of studentDepartmentRows.data ?? []) {
      if (row.department_id) strengthByDepartment.set(row.department_id, (strengthByDepartment.get(row.department_id) ?? 0) + 1);
    }
    const departmentStrength = (departmentRows.data ?? []).map((department) => ({
      department: department.code || department.name,
      name: department.name,
      students: strengthByDepartment.get(department.id) ?? 0,
    }));

    return {
      students, faculty, departments, classes, subjects, assignments: assignmentCount, departmentStrength,
      mentees: null, pendingApprovals, pendingTasks, notices, attendanceSessions: submittedSessions,
      attendanceRate, averageScore, lowScoreStudents,
      examSessionsPublished, applicationsUnderReview, openAdmissionCampaigns,
      averageCgpa: null, backlogStudents: null, averageBacklogs: null,
    };
  }
}
