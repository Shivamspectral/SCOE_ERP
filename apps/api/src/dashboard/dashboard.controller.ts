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
        pendingTasks, publishedSessionsResult, verifiedMarksResult, classesForChart, studentsForChart,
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
        client.from('marks_records').select('student_id,assessment_name,marks_obtained,max_marks')
          .eq('department_id', departmentId).in('status', ['verified', 'locked'])
          .not('marks_obtained', 'is', null).limit(10000),
        client.from('academic_classes').select('id,name,division,year_of_study')
          .eq('department_id', departmentId).eq('status', 'active').order('year_of_study', { ascending: true }).limit(500),
        client.from('academic_students').select('class_id')
          .eq('department_id', departmentId).eq('status', 'active').limit(20000),
      ]);
      if (studentsResult.error) throw studentsResult.error;
      if (facultyResult.error) throw facultyResult.error;
      if (publishedSessionsResult.error) throw publishedSessionsResult.error;
      if (verifiedMarksResult.error) throw verifiedMarksResult.error;
      if (classesForChart.error) throw classesForChart.error;
      if (studentsForChart.error) throw studentsForChart.error;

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
      const studentCountsByClass = new Map<string, number>();
      for (const row of studentsForChart.data ?? []) {
        const key = row.class_id ?? 'unassigned';
        studentCountsByClass.set(key, (studentCountsByClass.get(key) ?? 0) + 1);
      }
      const studentStrengthByClass = (classesForChart.data ?? []).map((academicClass) => ({
        label: academicClass.division ? `${academicClass.name} · ${academicClass.division}` : academicClass.name,
        students: studentCountsByClass.get(academicClass.id) ?? 0,
      }));
      const unassignedStudents = studentCountsByClass.get('unassigned') ?? 0;
      if (unassignedStudents) studentStrengthByClass.push({ label: 'Unassigned class', students: unassignedStudents });
      const marksByAssessment = new Map<string, { total: number; records: number }>();
      for (const row of verifiedMarksResult.data ?? []) {
        const maximum = Number(row.max_marks);
        const obtained = Number(row.marks_obtained);
        if (!Number.isFinite(maximum) || maximum <= 0 || !Number.isFinite(obtained)) continue;
        const label = String(row.assessment_name || 'Assessment');
        const bucket = marksByAssessment.get(label) ?? { total: 0, records: 0 };
        bucket.total += obtained / maximum * 100;
        bucket.records += 1;
        marksByAssessment.set(label, bucket);
      }
      const marksTrend = [...marksByAssessment.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([assessment, bucket]) => ({
        assessment,
        averageScore: Math.round(bucket.total / bucket.records * 10) / 10,
        records: bucket.records,
      }));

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
        studentStrengthByClass,
        marksTrend,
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


    const { data: facultyAssignments, error: facultyAssignmentsError } = await client.from('role_assignments')
      .select('department_id').eq('user_id', request.authUser!.id).eq('role', 'faculty').eq('status', 'active');
    if (facultyAssignmentsError) throw facultyAssignmentsError;
    const isFaculty = (facultyAssignments ?? []).length > 0;

    if (isFaculty) {
      if (profile?.status !== 'active') throw new ForbiddenException('Active faculty access is required');
      const departmentIds = [...new Set((facultyAssignments ?? []).map((row) => row.department_id).filter(Boolean))];
      if (!departmentIds.length) throw new ForbiddenException('An active faculty department assignment is required');

      const [timetableResult, classesResult, ownedSessionsResult, ownedMarksResult, ownedAssignmentsResult, ownedLecturesResult, ownedStudyPlanResult] = await Promise.all([
        client.from('timetable_entries').select('department_id,subject,cohort').eq('faculty_id', request.authUser!.id).eq('status', 'active').in('department_id', departmentIds).limit(3000),
        client.from('academic_classes').select('id,department_id,name,division,year_of_study,academic_year,status').in('department_id', departmentIds).eq('status', 'active').limit(3000),
        client.from('attendance_sessions').select('id,class_id,department_id,session_date,status').eq('faculty_user_id', request.authUser!.id).in('department_id', departmentIds).limit(3000),
        client.from('marks_records').select('class_id,department_id,student_id,marks_obtained,max_marks,status').eq('faculty_user_id', request.authUser!.id).in('department_id', departmentIds).not('class_id', 'is', null).limit(12000),
        client.from('assignment_records').select('class_id,department_id').eq('owner_user_id', request.authUser!.id).in('department_id', departmentIds).not('class_id', 'is', null).limit(5000),
        client.from('faculty_lecture_executions').select('class_id,department_id').eq('faculty_user_id', request.authUser!.id).in('department_id', departmentIds).not('class_id', 'is', null).limit(5000),
        client.from('faculty_study_plan_items').select('class_id,department_id').eq('faculty_user_id', request.authUser!.id).in('department_id', departmentIds).not('class_id', 'is', null).limit(5000),
      ]);
      if (timetableResult.error) throw timetableResult.error;
      if (classesResult.error) throw classesResult.error;
      if (ownedSessionsResult.error) throw ownedSessionsResult.error;
      if (ownedMarksResult.error) throw ownedMarksResult.error;
      if (ownedAssignmentsResult.error) throw ownedAssignmentsResult.error;
      if (ownedLecturesResult.error) throw ownedLecturesResult.error;
      if (ownedStudyPlanResult.error) throw ownedStudyPlanResult.error;

      const normalizeCohort = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const yearAliases: Record<number, string[]> = { 1: ['fe', 'fy', 'firstyear', '1styear', 'year1'], 2: ['se', 'sy', 'secondyear', '2ndyear', 'year2'], 3: ['te', 'ty', 'thirdyear', '3rdyear', 'year3'], 4: ['be', 'by', 'fourthyear', '4thyear', 'year4'] };
      const timetableRows = timetableResult.data ?? [];
      const activeClasses = classesResult.data ?? [];
      const cohortMatchesClass = (cohortValue: unknown, academicClass: any) => {
        const cohort = normalizeCohort(cohortValue);
        if (!cohort) return false;
        const className = normalizeCohort(academicClass.name);
        if (className && (cohort.includes(className) || className.includes(cohort))) return true;
        const division = normalizeCohort(academicClass.division);
        const yearOptions = yearAliases[Number(academicClass.year_of_study)] || [];
        return Boolean(division && cohort.includes(division) && yearOptions.some((yearLabel) => cohort.includes(yearLabel)));
      };

      const explicitlyLinkedClassIds = [
        ...(ownedSessionsResult.data ?? []).map((row) => row.class_id),
        ...(ownedMarksResult.data ?? []).map((row) => row.class_id),
        ...(ownedAssignmentsResult.data ?? []).map((row) => row.class_id),
        ...(ownedLecturesResult.data ?? []).map((row) => row.class_id),
        ...(ownedStudyPlanResult.data ?? []).map((row) => row.class_id),
      ].filter(Boolean);
      const timetableClassIds = activeClasses.filter((academicClass) =>
        timetableRows.some((entry) => entry.department_id === academicClass.department_id && cohortMatchesClass(entry.cohort, academicClass)),
      ).map((academicClass) => academicClass.id);
      const classIds = [...new Set([...timetableClassIds, ...explicitlyLinkedClassIds])]
        .filter((id) => activeClasses.some((academicClass) => academicClass.id === id));
      const scopedClasses = activeClasses.filter((academicClass) => classIds.includes(academicClass.id));

      const studentsResult = classIds.length
        ? await client.from('academic_students').select('id,class_id,metadata').in('class_id', classIds).eq('status', 'active').limit(20000)
        : { data: [], error: null };
      if (studentsResult.error) throw studentsResult.error;
      const studentRows = studentsResult.data ?? [];
      const studentsByClass = new Map<string, number>();
      for (const row of studentRows) studentsByClass.set(row.class_id, (studentsByClass.get(row.class_id) ?? 0) + 1);

      const sessions = (ownedSessionsResult.data ?? []).filter((row) => classIds.includes(row.class_id) && ['submitted', 'verified'].includes(row.status));
      const sessionIds = sessions.map((row) => row.id);
      const attendanceResult = sessionIds.length
        ? await client.from('attendance_records').select('session_id,attendance_status').in('session_id', sessionIds).limit(30000)
        : { data: [], error: null };
      if (attendanceResult.error) throw attendanceResult.error;
      const attendanceRows = attendanceResult.data ?? [];
      let presentCount = 0;
      let totalAttendance = 0;
      const weeklyAttendance = new Map<string, { present: number; total: number }>();
      const sessionDateById = new Map(sessions.map((row) => [row.id, row.session_date]));
      for (const row of attendanceRows) {
        totalAttendance += 1;
        if (['present', 'late'].includes(row.attendance_status)) presentCount += 1;
        const sessionDate = sessionDateById.get(row.session_id);
        if (sessionDate) {
          const date = new Date(String(sessionDate) + 'T00:00:00Z');
          const monday = new Date(date);
          monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
          const key = monday.toISOString().slice(0, 10);
          const bucket = weeklyAttendance.get(key) ?? { present: 0, total: 0 };
          bucket.total += 1;
          if (['present', 'late'].includes(row.attendance_status)) bucket.present += 1;
          weeklyAttendance.set(key, bucket);
        }
      }
      const attendanceTrend = [...weeklyAttendance.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-8).map(([key, bucket]) => ({
        week: new Date(key + 'T00:00:00Z').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' }),
        attendance: bucket.total ? Math.round(bucket.present / bucket.total * 1000) / 10 : 0,
      }));

      const metadataRows = studentRows.map((row) => row.metadata && typeof row.metadata === 'object' ? row.metadata as Record<string, unknown> : {});
      const cgpaValues = metadataRows.map((metadata) => Number(metadata.cgpa ?? metadata.current_cgpa ?? metadata.currentCgpa ?? metadata.cumulative_cgpa ?? metadata.cumulativeCgpa))
        .filter((value) => Number.isFinite(value) && value > 0 && value <= 10);
      const backlogKeys = ['backlogs', 'backlog_count', 'active_backlogs', 'activeBacklogs', 'has_backlog', 'hasBacklog'];
      const backlogDataAvailable = metadataRows.some((metadata) => backlogKeys.some((key) => metadata[key] !== undefined && metadata[key] !== null));
      const backlogStudents = backlogDataAvailable
        ? metadataRows.filter((metadata) => {
            const value = metadata.active_backlogs ?? metadata.activeBacklogs ?? metadata.backlog_count ?? metadata.backlogs ?? metadata.has_backlog ?? metadata.hasBacklog;
            return value === true || Number(value) > 0;
          }).length
        : null;

      const verifiedMarks = (ownedMarksResult.data ?? []).filter((row) =>
        classIds.includes(row.class_id) && ['verified', 'locked'].includes(row.status) && row.marks_obtained !== null,
      );
      const { averageScore } = summarizeVerifiedMarks(verifiedMarks);
      const resultStudentIds = new Set(verifiedMarks.map((row) => row.student_id).filter(Boolean));
      const classSummaries = scopedClasses.map((academicClass) => {
        const matchingTimetable = timetableRows.filter((entry) =>
          entry.department_id === academicClass.department_id && cohortMatchesClass(entry.cohort, academicClass),
        );
        const subjects = [...new Set(matchingTimetable.map((entry) => String(entry.subject || '').trim()).filter(Boolean))];
        return {
          id: academicClass.id,
          name: academicClass.name,
          division: academicClass.division,
          students: studentsByClass.get(academicClass.id) ?? 0,
          subjects,
        };
      }).sort((a, b) => String(a.name).localeCompare(String(b.name)) || String(a.division || '').localeCompare(String(b.division || '')));

      return {
        students: studentRows.length,
        classes: scopedClasses.length,
        subjects: new Set(timetableRows.map((row) => row.subject).filter(Boolean)).size,
        attendanceSessions: sessions.length,
        attendanceRate: totalAttendance ? Math.round(presentCount / totalAttendance * 1000) / 10 : null,
        attendanceTrend,
        averageScore,
        resultStudents: resultStudentIds.size,
        resultRecords: verifiedMarks.length,
        averageCgpa: cgpaValues.length ? Math.round(cgpaValues.reduce((sum, value) => sum + value, 0) / cgpaValues.length * 100) / 100 : null,
        backlogStudents,
        classSummaries,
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
      client.from('marks_records').select('department_id,student_id,marks_obtained,max_marks').not('marks_obtained', 'is', null).in('status', ['verified', 'locked']).limit(10000),
      client.from('academic_students').select('department_id').eq('status', 'active').limit(20000),
      client.from('departments').select('id,code,name').eq('status', 'active').order('name').limit(200),
    ]);
    if (roleRows.error) throw roleRows.error;
    if (markRows.error) throw markRows.error;
    if (studentDepartmentRows.error) throw studentDepartmentRows.error;
    if (departmentRows.error) throw departmentRows.error;
    const faculty = new Set((roleRows.data ?? []).map((row) => row.user_id)).size;
    const { averageScore, lowScoreStudents } = summarizeVerifiedMarks(markRows.data ?? []);
    const resultBuckets = new Map<string, { totalPercent: number; recordCount: number; students: Set<string> }>();
    for (const row of markRows.data ?? []) {
      if (!row.department_id) continue;
      const obtained = Number(row.marks_obtained);
      const maximum = Number(row.max_marks);
      if (!Number.isFinite(obtained) || !Number.isFinite(maximum) || maximum <= 0) continue;
      const bucket = resultBuckets.get(row.department_id) ?? { totalPercent: 0, recordCount: 0, students: new Set<string>() };
      bucket.totalPercent += (obtained / maximum) * 100;
      bucket.recordCount += 1;
      if (row.student_id) bucket.students.add(row.student_id);
      resultBuckets.set(row.department_id, bucket);
    }
    const resultComparison = (departmentRows.data ?? []).map((department) => {
      const bucket = resultBuckets.get(department.id);
      return {
        department: department.code || department.name,
        name: department.name,
        averageScore: bucket?.recordCount ? Math.round((bucket.totalPercent / bucket.recordCount) * 10) / 10 : null,
        resultRecords: bucket?.recordCount ?? 0,
        studentsWithResults: bucket?.students.size ?? 0,
      };
    });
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
      students, faculty, departments, classes, subjects, assignments: assignmentCount, departmentStrength, resultComparison,
      mentees: null, pendingApprovals, pendingTasks, notices, attendanceSessions: submittedSessions,
      attendanceRate, averageScore, lowScoreStudents,
      examSessionsPublished, applicationsUnderReview, openAdmissionCampaigns,
      averageCgpa: null, backlogStudents: null, averageBacklogs: null,
    };
  }
}
