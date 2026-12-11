import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/supabase-auth.guard';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import { SupabaseRequestClient } from '../database/supabase-request-client.service';
import { CreateStudentDto, UpdateStudentDto } from './student.dto';

@Controller('students')
@UseGuards(SupabaseAuthGuard)
export class StudentsController {
  constructor(private readonly db: SupabaseRequestClient) {}

  private async hodDepartmentId(client: any, userId: string): Promise<string | null> {
    const { data, error } = await client.from('role_assignments').select('department_id')
      .eq('user_id', userId).eq('role', 'hod').eq('status', 'active').limit(1);
    if (error) throw error;
    if (!data?.length) return null;
    if (!data[0].department_id) throw new ForbiddenException('An active HOD department assignment is required');
    return data[0].department_id;
  }


  private async facultyClassScope(client: any, userId: string): Promise<{ isFaculty: boolean; classIds: string[] }> {
    const { data: assignments, error: assignmentError } = await client.from('role_assignments')
      .select('department_id').eq('user_id', userId).eq('role', 'faculty').eq('status', 'active');
    if (assignmentError) throw assignmentError;
    if (!assignments?.length) return { isFaculty: false, classIds: [] };
    const departmentIds = [...new Set(assignments.map((row: any) => row.department_id).filter(Boolean))];
    if (!departmentIds.length) throw new ForbiddenException('An active faculty department assignment is required');

    const [timetableResult, classesResult, sessionsResult, marksResult, assignmentsResult, lecturesResult, studyPlanResult] = await Promise.all([
      client.from('timetable_entries').select('department_id,cohort').eq('faculty_id', userId).eq('status', 'active').in('department_id', departmentIds).limit(3000),
      client.from('academic_classes').select('id,department_id,name,division,year_of_study').in('department_id', departmentIds).eq('status', 'active').limit(3000),
      client.from('attendance_sessions').select('class_id').eq('faculty_user_id', userId).in('department_id', departmentIds).limit(3000),
      client.from('marks_records').select('class_id').eq('faculty_user_id', userId).in('department_id', departmentIds).not('class_id', 'is', null).limit(12000),
      client.from('assignment_records').select('class_id').eq('owner_user_id', userId).in('department_id', departmentIds).not('class_id', 'is', null).limit(5000),
      client.from('faculty_lecture_executions').select('class_id').eq('faculty_user_id', userId).in('department_id', departmentIds).not('class_id', 'is', null).limit(5000),
      client.from('faculty_study_plan_items').select('class_id').eq('faculty_user_id', userId).in('department_id', departmentIds).not('class_id', 'is', null).limit(5000),
    ]);
    for (const result of [timetableResult, classesResult, sessionsResult, marksResult, assignmentsResult, lecturesResult, studyPlanResult]) {
      if (result.error) throw result.error;
    }

    const normalize = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const yearAliases: Record<number, string[]> = {
      1: ['fe', 'fy', 'firstyear', '1styear', 'year1'],
      2: ['se', 'sy', 'secondyear', '2ndyear', 'year2'],
      3: ['te', 'ty', 'thirdyear', '3rdyear', 'year3'],
      4: ['be', 'by', 'fourthyear', '4thyear', 'year4'],
    };
    const timetableRows = timetableResult.data ?? [];
    const activeClasses = classesResult.data ?? [];
    const classMatches = (cohortValue: unknown, academicClass: any) => {
      const cohort = normalize(cohortValue);
      if (!cohort) return false;
      const name = normalize(academicClass.name);
      if (name && (cohort.includes(name) || name.includes(cohort))) return true;
      const division = normalize(academicClass.division);
      const years = yearAliases[Number(academicClass.year_of_study)] || [];
      return Boolean(division && cohort.includes(division) && years.some((year) => cohort.includes(year)));
    };
    const timetableClassIds = activeClasses.filter((academicClass: any) =>
      timetableRows.some((entry: any) => entry.department_id === academicClass.department_id && classMatches(entry.cohort, academicClass)),
    ).map((academicClass: any) => academicClass.id);
    const linkedClassIds = [
      ...(sessionsResult.data ?? []).map((row: any) => row.class_id),
      ...(marksResult.data ?? []).map((row: any) => row.class_id),
      ...(assignmentsResult.data ?? []).map((row: any) => row.class_id),
      ...(lecturesResult.data ?? []).map((row: any) => row.class_id),
      ...(studyPlanResult.data ?? []).map((row: any) => row.class_id),
    ].filter(Boolean);
    const activeClassIds = new Set(activeClasses.map((row: any) => row.id));
    return {
      isFaculty: true,
      classIds: [...new Set([...timetableClassIds, ...linkedClassIds])].filter((id) => activeClassIds.has(id)),
    };
  }

  @Get()
  async list(@Req() request: AuthenticatedRequest, @Query('limit') rawLimit?: string, @Query('offset') rawOffset?: string, @Query('classId') classId?: string, @Query('departmentId') departmentId?: string, @Query('status') status?: string, @Query('search') search?: string) {
    const client = this.db.forRequest(request);
    const limit = Math.min(200, Math.max(1, Number.parseInt(rawLimit ?? '100', 10) || 100));
    const offset = Math.max(0, Number.parseInt(rawOffset ?? '0', 10) || 0);
    let query = client.from('academic_students')
      .select('id,institution_id,department_id,class_id,roll_number,registration_number,full_name,email,status,metadata,created_at,updated_at,departments(name,code),academic_classes(name,year_of_study,division,academic_year)', { count: 'exact' })
      .order('full_name', { ascending: true }).range(offset, offset + limit - 1);
    const hodDepartmentId = await this.hodDepartmentId(client, request.authUser!.id);
    if (hodDepartmentId) {
      query = query.eq('department_id', hodDepartmentId);
    } else {
      const facultyScope = await this.facultyClassScope(client, request.authUser!.id);
      if (facultyScope.isFaculty) {
        if (!facultyScope.classIds.length) return { data: [], count: 0, limit, offset };
        query = query.in('class_id', facultyScope.classIds).eq('status', 'active');
      }
    }
    if (classId) query = query.eq('class_id', classId);
    if (departmentId) query = query.eq('department_id', departmentId);
    if (status && ['active','inactive','graduated','transferred'].includes(status)) query = query.eq('status', status);
    if (search?.trim()) {
      // Restrict the PostgREST filter grammar to ordinary identifier characters so
      // user input cannot inject commas, parentheses, or other filter operators.
      const term = search.trim().replace(/[^a-zA-Z0-9@.+ -]/g, '').slice(0, 80);
      if (term) {
        const pattern = `%${term}%`;
        query = query.or(
          `full_name.ilike.${pattern},roll_number.ilike.${pattern},registration_number.ilike.${pattern},email.ilike.${pattern}`,
        );
      }
    }
    const { data, count, error } = await query;
    if (error) throw error;
    return { data: data ?? [], count: count ?? data?.length ?? 0, limit, offset };
  }

  @Get(':id')
  async get(@Req() request: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string) {
    const client = this.db.forRequest(request);
    let query = client.from('academic_students')
      .select('id,institution_id,department_id,class_id,roll_number,registration_number,full_name,email,status,metadata,created_at,updated_at,departments(name,code),academic_classes(name,year_of_study,division,academic_year)')
      .eq('id', id);
    const hodDepartmentId = await this.hodDepartmentId(client, request.authUser!.id);
    if (hodDepartmentId) {
      query = query.eq('department_id', hodDepartmentId);
    } else {
      const facultyScope = await this.facultyClassScope(client, request.authUser!.id);
      if (facultyScope.isFaculty) {
        if (!facultyScope.classIds.length) throw new NotFoundException('Student record not found');
        query = query.in('class_id', facultyScope.classIds).eq('status', 'active');
      }
    }
    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    if (!data) throw new NotFoundException('Student record not found');
    return data;
  }

  @Post()
  async create(@Req() request: AuthenticatedRequest, @Body() body: CreateStudentDto) {
    const client = this.db.forRequest(request);
    const { data: profile, error: profileError } = await client.from('profiles')
      .select('institution_id,status').eq('user_id', request.authUser!.id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile || profile.status !== 'active') throw new BadRequestException('Active institutional access is required');

    const { data: department, error: departmentError } = await client.from('departments')
      .select('id,institution_id,status').eq('id', body.departmentId).maybeSingle();
    if (departmentError) throw departmentError;
    if (!department || department.institution_id !== profile.institution_id || department.status !== 'active') {
      throw new BadRequestException('Department is not available in your permitted scope');
    }
    if (body.classId) {
      const { data: academicClass, error: classError } = await client.from('academic_classes')
        .select('id,department_id,institution_id,status').eq('id', body.classId).maybeSingle();
      if (classError) throw classError;
      if (!academicClass || academicClass.institution_id !== profile.institution_id || academicClass.department_id !== department.id || academicClass.status !== 'active') {
        throw new BadRequestException('Class is not active in the selected department');
      }
    }

    const { data, error } = await client.from('academic_students').insert({
      institution_id: profile.institution_id,
      department_id: department.id,
      class_id: body.classId ?? null,
      roll_number: body.rollNumber.trim(),
      registration_number: body.registrationNumber?.trim() || null,
      full_name: body.fullName.trim(),
      email: body.email?.trim().toLowerCase() || null,
      metadata: body.metadata ?? {},
      created_by: request.authUser!.id,
    }).select('id,department_id,class_id,roll_number,registration_number,full_name,email,status,metadata,created_at').single();
    if (error) throw error;
    return data;
  }

  @Patch(':id')
  async update(@Req() request: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: UpdateStudentDto) {
    const client = this.db.forRequest(request);
    const patch: Record<string, unknown> = {};

    // Validate reassignment targets before writing. RLS independently enforces
    // the caller's institution and department permissions on the final update.
    const { data: current, error: currentError } = await client
      .from('academic_students')
      .select('id,institution_id,department_id,class_id')
      .eq('id', id)
      .maybeSingle();
    if (currentError) throw currentError;
    if (!current) throw new NotFoundException('Student record not found or not accessible');

    const targetDepartmentId = body.departmentId ?? current.department_id;
    const classWasProvided = body.classId !== undefined;
    const targetClassId = classWasProvided ? body.classId : current.class_id;

    if (body.departmentId !== undefined || classWasProvided) {
      const { data: department, error: departmentError } = await client
        .from('departments')
        .select('id,institution_id,status')
        .eq('id', targetDepartmentId)
        .maybeSingle();
      if (departmentError) throw departmentError;
      if (!department || department.institution_id !== current.institution_id || department.status !== 'active') {
        throw new BadRequestException('Department is not active in this institution');
      }
      if (targetClassId) {
        const { data: academicClass, error: classError } = await client
          .from('academic_classes')
          .select('id,institution_id,department_id,status')
          .eq('id', targetClassId)
          .maybeSingle();
        if (classError) throw classError;
        if (!academicClass || academicClass.institution_id !== current.institution_id ||
            academicClass.department_id !== targetDepartmentId || academicClass.status !== 'active') {
          throw new BadRequestException('Class must be active in the selected department');
        }
      }
      if (body.departmentId !== undefined) patch.department_id = targetDepartmentId;
      if (classWasProvided) patch.class_id = targetClassId;
      else if (body.departmentId !== undefined && current.department_id !== targetDepartmentId) patch.class_id = null;
    }

    if (body.fullName !== undefined) patch.full_name = body.fullName.trim();
    if (body.rollNumber !== undefined) patch.roll_number = body.rollNumber.trim();
    if (body.registrationNumber !== undefined) patch.registration_number = body.registrationNumber.trim() || null;
    if (body.email !== undefined) patch.email = body.email.trim().toLowerCase() || null;
    if (body.status !== undefined) patch.status = body.status;
    if (body.metadata !== undefined) patch.metadata = body.metadata;
    if (!Object.keys(patch).length) throw new BadRequestException('No supported fields were provided');
    const { data, error } = await client.from('academic_students').update(patch)
      .eq('id', id).select('id,department_id,class_id,roll_number,registration_number,full_name,email,status,metadata,updated_at').maybeSingle();
    if (error) throw error;
    if (!data) throw new NotFoundException('Student record not found or update is not permitted');
    return data;
  }
}
