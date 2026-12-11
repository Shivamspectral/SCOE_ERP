import { BadRequestException, Controller, ForbiddenException, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/supabase-auth.guard';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import { SupabaseRequestClient } from '../database/supabase-request-client.service';

const REPORT_KINDS = ['overview','academic','attendance','examinations','mentoring','admissions','operations','accreditation','library','hr'] as const;
type ReportKind = typeof REPORT_KINDS[number];

@Controller('reports')
@UseGuards(SupabaseAuthGuard)
export class ReportsController {
  constructor(private readonly db: SupabaseRequestClient) {}

  @Get('department')
  async departmentReport(@Req() req: AuthenticatedRequest, @Query('from') from?: string, @Query('to') to?: string) {
    const client = this.db.forRequest(req);
    const userId = req.authUser!.id;
    const { data: profile, error: profileError } = await client.from('profiles').select('institution_id,status').eq('user_id', userId).maybeSingle();
    if (profileError) throw profileError;
    if (!profile || profile.status !== 'active') throw new ForbiddenException('Active institutional access is required');
    const { data: assignment, error: assignmentError } = await client.from('role_assignments').select('department_id').eq('user_id', userId).eq('role', 'hod').eq('status', 'active').limit(1).maybeSingle();
    if (assignmentError) throw assignmentError;
    if (!assignment?.department_id) throw new ForbiddenException('An active HOD department assignment is required');
    const { data: department, error: departmentError } = await client.from('departments').select('id,code,name,institution_id,status').eq('id', assignment.department_id).eq('institution_id', profile.institution_id).eq('status', 'active').maybeSingle();
    if (departmentError) throw departmentError;
    if (!department) throw new ForbiddenException('The assigned department is not active or is outside your institution');
    const parsedFrom = from ? new Date(from) : null;
    const parsedTo = to ? new Date(to) : null;
    if (parsedFrom && Number.isNaN(parsedFrom.getTime())) throw new BadRequestException('Invalid report start date');
    if (parsedTo && Number.isNaN(parsedTo.getTime())) throw new BadRequestException('Invalid report end date');
    if (parsedFrom && parsedTo && parsedFrom > parsedTo) throw new BadRequestException('Report start date must not be after end date');
    const toUpper = parsedTo && /^\d{4}-\d{2}-\d{2}$/.test(to || '') ? new Date(parsedTo.getTime() + 86400000 - 1) : parsedTo;
    const applyCreatedRange = (query: any) => { if (parsedFrom) query = query.gte('created_at', parsedFrom.toISOString()); if (toUpper) query = query.lte('created_at', toUpper.toISOString()); return query; };
    const count = async (table: string, filters: Record<string, string> = {}) => {
      let query: any = client.from(table).select('id', { count: 'exact', head: true }).eq('department_id', department.id);
      query = applyCreatedRange(query);
      for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
      const { count: total, error } = await query; if (error) throw error; return total ?? 0;
    };
    const [studentsResult, facultyRows, classes, subjects, attendanceSessionsResult, verifiedMarksResult, assignments, examSessions, courseOutcomes, programOutcomes, mentorAssignments, openFollowUps] = await Promise.all([
      client.from('academic_students').select('id', { count: 'exact', head: true }).eq('department_id', department.id).eq('status', 'active'),
      client.from('role_assignments').select('user_id').eq('department_id', department.id).eq('role', 'faculty').eq('status', 'active').limit(5000),
      count('academic_classes', { status: 'active' }), count('academic_subjects', { status: 'active' }),
      (() => { let q: any = client.from('attendance_sessions').select('id,session_date,status').eq('department_id', department.id).in('status', ['submitted', 'verified']).order('session_date', { ascending: true }).limit(2000); if (from) q = q.gte('session_date', from); if (to) q = q.lte('session_date', to); return q; })(),
      (() => { let q: any = client.from('marks_records').select('student_id,marks_obtained,max_marks').eq('department_id', department.id).in('status', ['verified', 'locked']).not('marks_obtained', 'is', null).limit(10000); return applyCreatedRange(q); })(),
      count('assignment_records'), count('examination_sessions'), count('course_outcomes', { status: 'active' }), count('program_outcomes', { status: 'active' }),
      count('faculty_mentoring_assignments', { status: 'active' }), count('faculty_mentoring_meetings', { status: 'open' }),
    ]);
    if (studentsResult.error) throw studentsResult.error; if (facultyRows.error) throw facultyRows.error; if (attendanceSessionsResult.error) throw attendanceSessionsResult.error; if (verifiedMarksResult.error) throw verifiedMarksResult.error;
    const facultyIds = [...new Set((facultyRows.data ?? []).map((row: { user_id: string }) => row.user_id).filter(Boolean))];
    const { data: activeFacultyProfiles, error: facultyProfilesError } = facultyIds.length ? await client.from('profiles').select('user_id').in('user_id', facultyIds).eq('status', 'active') : { data: [], error: null };
    if (facultyProfilesError) throw facultyProfilesError;
    const sessions = attendanceSessionsResult.data ?? []; const sessionIds = sessions.map((row: { id: string }) => row.id);
    const attendanceResult = sessionIds.length ? await client.from('attendance_records').select('session_id,attendance_status').eq('department_id', department.id).in('session_id', sessionIds).limit(20000) : { data: [], error: null };
    if (attendanceResult.error) throw attendanceResult.error;
    const attendanceRows = attendanceResult.data ?? [];
    const present = attendanceRows.filter((row: { attendance_status: string }) => ['present', 'late'].includes(row.attendance_status)).length;
    const attendanceRatePercent = attendanceRows.length ? Math.round(present / attendanceRows.length * 1000) / 10 : null;
    const scored = (verifiedMarksResult.data ?? []).filter((row: { marks_obtained: number | string | null; max_marks: number | string | null }) => row.marks_obtained !== null && Number(row.max_marks) > 0 && Number.isFinite(Number(row.marks_obtained)));
    const averageVerifiedMarksPercent = scored.length ? Math.round(scored.reduce((sum: number, row: { marks_obtained: number | string; max_marks: number | string }) => sum + Number(row.marks_obtained) / Number(row.max_marks) * 100, 0) / scored.length * 10) / 10 : null;
    const sessionDateById = new Map(sessions.map((row: { id: string; session_date: string }) => [row.id, row.session_date]));
    const months = new Map<string, { present: number; total: number }>();
    for (const row of attendanceRows) { const date = sessionDateById.get(row.session_id); if (!date) continue; const month = String(date).slice(0, 7); const bucket = months.get(month) ?? { present: 0, total: 0 }; bucket.total += 1; if (['present', 'late'].includes(row.attendance_status)) bucket.present += 1; months.set(month, bucket); }
    const attendanceTrend = [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-8).map(([month, value]) => ({ month, attendanceRate: Math.round(value.present / value.total * 1000) / 10 }));
    return { data: { department: { id: department.id, code: department.code, name: department.name }, generatedAt: new Date().toISOString(), filters: { from: from || null, to: to || null }, metrics: {
      activeStudents: studentsResult.count ?? 0, activeFaculty: new Set((activeFacultyProfiles ?? []).map((row: { user_id: string }) => row.user_id)).size,
      activeClasses: classes, activeSubjects: subjects, attendanceSessions: sessions.length, attendanceRecords: attendanceRows.length, attendanceRatePercent,
      averageVerifiedMarksPercent, verifiedMarksRecords: scored.length, assignments, examinationSessions: examSessions, activeCourseOutcomes: courseOutcomes,
      activeProgramOutcomes: programOutcomes, activeMentorAssignments: mentorAssignments, openMentoringFollowUps: openFollowUps
    }, attendanceTrend } };
  }
  @Get(':kind')
  async generate(@Req() req: AuthenticatedRequest, @Param('kind') kind: string, @Query('from') from?: string, @Query('to') to?: string, @Query('departmentId') departmentId?: string) {
    return this.buildReport(req, kind, from, to, departmentId);
  }

  private async buildReport(req: AuthenticatedRequest, kind: string, from?: string, to?: string, departmentId?: string) {
    if (!REPORT_KINDS.includes(kind as ReportKind)) throw new BadRequestException('Unsupported report kind');
    const client = this.db.forRequest(req);
    const { data: profile, error: profileError } = await client.from('profiles').select('institution_id,status').eq('user_id', req.authUser!.id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile || profile.status !== 'active') throw new BadRequestException('Active institutional access is required');

    const parsedFrom = from ? new Date(from) : null;
    const parsedTo = to ? new Date(to) : null;
    if (parsedFrom && Number.isNaN(parsedFrom.getTime())) throw new BadRequestException('Invalid report start date');
    if (parsedTo && Number.isNaN(parsedTo.getTime())) throw new BadRequestException('Invalid report end date');
    if (parsedFrom && parsedTo && parsedFrom > parsedTo) throw new BadRequestException('Report start date must not be after end date');
    const parsedToUpperBound = parsedTo && /^\d{4}-\d{2}-\d{2}$/.test(to || '')
      ? new Date(parsedTo.getTime() + 24 * 60 * 60 * 1000 - 1)
      : parsedTo;

    const count = async (table: string, filters: Record<string, string> = {}) => {
      let query: any = client.from(table).select('id', { count: 'exact', head: true });
      if (departmentId && ['academic_classes','academic_subjects','academic_students','attendance_sessions','marks_records','assignment_records','academic_programmes','finance_budgets','hr_employees','research_projects','examination_sessions','faculty_mentoring_assignments','faculty_mentoring_meetings'].includes(table)) query = query.eq('department_id', departmentId);
      if (parsedFrom) query = query.gte('created_at', parsedFrom.toISOString());
      if (parsedTo) {
        const upperBound = /^\d{4}-\d{2}-\d{2}$/.test(to || '') ? new Date(parsedTo.getTime() + 24 * 60 * 60 * 1000 - 1) : parsedTo;
        query = query.lte('created_at', upperBound.toISOString());
      }
      for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
      const { count: total, error } = await query;
      if (error) throw error;
      return total ?? 0;
    };

    const definitions: Record<ReportKind, Array<[string, string, Record<string, string>?]>> = {
      overview: [
        ['activeStudents','academic_students',{status:'active'}], ['activeDepartments','departments',{status:'active'}],
        ['activeClasses','academic_classes',{status:'active'}], ['activeSubjects','academic_subjects',{status:'active'}],
        ['pendingApprovals','workflow_requests',{status:'pending'}], ['publishedNotices','circulars',{status:'published'}],
        ['activeEmployees','hr_employees',{employment_status:'active'}], ['openWorkOrders','campus_work_orders',{status:'open'}],
      ],
      academic: [
        ['activeProgrammes','academic_programmes',{status:'active'}], ['activeClasses','academic_classes',{status:'active'}],
        ['activeSubjects','academic_subjects',{status:'active'}], ['verifiedMarks','marks_records',{status:'verified'}],
        ['lockedMarks','marks_records',{status:'locked'}], ['courseOutcomes','course_outcomes',{status:'active'}],
        ['programOutcomes','program_outcomes',{status:'active'}],
        ['assignmentsPublished','assignment_records',{status:'published'}],
        ['assignmentsDraft','assignment_records',{status:'draft'}],
        ['assignmentsClosed','assignment_records',{status:'closed'}],
      ],
      attendance: [
        ['sessionsDraft','attendance_sessions',{status:'draft'}], ['sessionsSubmitted','attendance_sessions',{status:'submitted'}],
        ['sessionsVerified','attendance_sessions',{status:'verified'}], ['totalAttendanceRecords','attendance_records',{}],
        ['presentRecords','attendance_records',{attendance_status:'present'}], ['absentRecords','attendance_records',{attendance_status:'absent'}],
        ['lateRecords','attendance_records',{attendance_status:'late'}], ['excusedRecords','attendance_records',{attendance_status:'excused'}],
      ],
      examinations: [
        ['examSessionsDraft','examination_sessions',{status:'draft'}],
        ['examSessionsScheduled','examination_sessions',{status:'scheduled'}],
        ['examSessionsPublished','examination_sessions',{status:'published'}],
        ['examSessionsInProgress','examination_sessions',{status:'in_progress'}],
        ['examSessionsCompleted','examination_sessions',{status:'completed'}],
        ['examSessionsCancelled','examination_sessions',{status:'cancelled'}],
        ['timetableSlotsScheduled','examination_timetable',{status:'scheduled'}],
        ['timetableSlotsPublished','examination_timetable',{status:'published'}],
        ['timetableSlotsCompleted','examination_timetable',{status:'completed'}],
      ],
      mentoring: [
        ['activeMentorAssignments','faculty_mentoring_assignments',{status:'active'}],
        ['inactiveMentorAssignments','faculty_mentoring_assignments',{status:'inactive'}],
        ['completedMentorAssignments','faculty_mentoring_assignments',{status:'completed'}],
        ['openCounsellingFollowUps','faculty_mentoring_meetings',{status:'open'}],
        ['resolvedCounsellingFollowUps','faculty_mentoring_meetings',{status:'resolved'}],
      ],
      admissions: [
        ['campaignsOpen','admission_campaigns',{status:'open'}], ['applicationsSubmitted','admission_applications',{status:'submitted'}],
        ['applicationsUnderReview','admission_applications',{status:'under_review'}], ['applicationsOffered','admission_applications',{status:'offered'}],
        ['applicationsAccepted','admission_applications',{status:'accepted'}], ['applicationsRejected','admission_applications',{status:'rejected'}],
      ],
      operations: [
        ['pendingLeave','hr_leave_requests',{status:'pending'}], ['submittedProcurement','procurement_requests',{status:'submitted'}],
        ['openWorkOrders','campus_work_orders',{status:'open'}], ['assetsActive','campus_assets',{status:'active'}],
        ['vehiclesActive','transport_vehicles',{status:'active'}], ['activeHostelRooms','hostel_rooms',{status:'available'}],
        ['activeCommittees','institution_committees',{status:'active'}], ['visitorsCurrentlyOnCampus','visitor_register',{status:'checked_in'}],
        ['activeHostelAllocations','hostel_allocations',{status:'active'}], ['activeTransportRoutes','transport_routes',{status:'active'}],
        ['activeTransportAssignments','student_transport_assignments',{status:'active'}], ['openStaffGrievances','staff_grievances',{status:'submitted'}],
      ],
      accreditation: [
        ['evidenceDraft','accreditation_evidence',{status:'draft'}], ['evidenceInProgress','accreditation_evidence',{status:'in_progress'}],
        ['evidenceUnderReview','accreditation_evidence',{status:'submitted_for_review'}], ['evidenceApproved','accreditation_evidence',{status:'approved'}],
        ['attainmentCyclesDraft','outcome_attainment_cycles',{status:'draft'}], ['attainmentCyclesUnderReview','outcome_attainment_cycles',{status:'submitted_for_review'}],
        ['attainmentCyclesApproved','outcome_attainment_cycles',{status:'approved'}],
      ],
      library: [
        ['catalogueItems','library_catalogue_items',{status:'active'}], ['activeLoans','library_loans',{status:'issued'}],
        ['issuedLoans','library_loans',{status:'issued'}],
      ],
      hr: [
        ['activeEmployees','hr_employees',{employment_status:'active'}], ['employeesOnLeave','hr_employees',{employment_status:'on_leave'}],
        ['pendingLeaveRequests','hr_leave_requests',{status:'pending'}], ['approvedLeaveRequests','hr_leave_requests',{status:'approved'}],
        ['rejectedLeaveRequests','hr_leave_requests',{status:'rejected'}],
      ],
    };

    const metrics = await Promise.all(definitions[kind as ReportKind].map(async ([label, table, filters]) => [label, await count(table, filters)] as const));
    const summary: Record<string, number | null> = Object.fromEntries(metrics);

    if (kind === 'attendance') {
      let query: any = client.from('attendance_records').select('attendance_status').limit(10000);
      if (parsedFrom) query = query.gte('created_at', parsedFrom.toISOString());
      if (parsedTo) query = query.lte('created_at', parsedToUpperBound!.toISOString());
      const { data, error } = await query;
      if (error) throw error;
      const rows = data ?? [];
      const present = rows.filter((row: { attendance_status: string }) => ['present','late'].includes(row.attendance_status)).length;
      summary.attendanceRatePercent = rows.length ? Math.round((present / rows.length) * 1000) / 10 : null;
    }

    if (kind === 'academic') {
      let query: any = client.from('marks_records').select('student_id,marks_obtained,max_marks').in('status', ['verified','locked']).not('marks_obtained', 'is', null).limit(10000);
      if (departmentId) query = query.eq('department_id', departmentId);
      if (parsedFrom) query = query.gte('created_at', parsedFrom.toISOString());
      if (parsedTo) query = query.lte('created_at', parsedTo.toISOString());
      const { data, error } = await query;
      if (error) throw error;
      const rows = (data ?? []).filter((row: { marks_obtained: number | string | null; max_marks: number | string | null }) => Number(row.max_marks) > 0 && Number.isFinite(Number(row.marks_obtained)));
      summary.averageVerifiedMarksPercent = rows.length ? Math.round(rows.reduce((sum: number, row: { marks_obtained: number | string; max_marks: number | string }) => sum + (Number(row.marks_obtained) / Number(row.max_marks)) * 100, 0) / rows.length * 10) / 10 : null;
    }

    if (kind === 'accreditation') {
      let query: any = client.from('outcome_attainment_results').select('attained_percent').not('attained_percent', 'is', null).limit(10000);
      if (parsedFrom) query = query.gte('created_at', parsedFrom.toISOString());
      if (parsedTo) query = query.lte('created_at', parsedTo.toISOString());
      const { data, error } = await query;
      if (error) throw error;
      const values = (data ?? []).map((row: { attained_percent: number | string }) => Number(row.attained_percent)).filter((value: number) => Number.isFinite(value));
      summary.averageOutcomeAttainmentPercent = values.length ? Math.round(values.reduce((sum: number, value: number) => sum + value, 0) / values.length * 10) / 10 : null;
    }

    return { data: { kind, generatedAt: new Date().toISOString(), filters: { from: from || null, to: to || null, departmentId: departmentId || null }, metrics: summary } };
  }
}
