import { Controller, ForbiddenException, Get, Query, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/supabase-auth.guard';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import { SupabaseRequestClient } from '../database/supabase-request-client.service';

@Controller('departments')
@UseGuards(SupabaseAuthGuard)
export class DepartmentsController {
  constructor(private readonly db: SupabaseRequestClient) {}

  @Get()
  async list(@Req() request: AuthenticatedRequest, @Query('status') status?: string) {
    const client = this.db.forRequest(request);
    const { data: hodAssignments, error: hodError } = await client.from('role_assignments')
      .select('department_id').eq('user_id', request.authUser!.id)
      .eq('role', 'hod').eq('status', 'active').limit(1);
    if (hodError) throw hodError;
    const hodDepartmentId = hodAssignments?.[0]?.department_id ?? null;
    if (hodAssignments?.length && !hodDepartmentId) {
      throw new ForbiddenException('An active HOD department assignment is required');
    }

    let query = client.from('departments')
      .select('id,institution_id,code,name,description,hod_user_id,status,created_at,updated_at')
      .order('name', { ascending: true }).limit(200);
    if (hodDepartmentId) query = query.eq('id', hodDepartmentId);
    if (status === 'active' || status === 'archived') query = query.eq('status', status);
    const { data: departments, error } = await query;
    if (error) throw error;

    const rows = departments ?? [];
    if (!rows.length) return { data: [], count: 0 };

    const departmentIds = rows.map((department) => department.id);
    const hodUserIds = rows.map((department) => department.hod_user_id).filter(Boolean);

    const [studentsResult, profilesResult, assignmentsResult, hodProfilesResult] = await Promise.all([
      client.from('academic_students')
        .select('department_id,status')
        .in('department_id', departmentIds)
        .eq('status', 'active')
        .limit(20000),
      client.from('profiles')
        .select('user_id,department_id,full_name,status')
        .in('department_id', departmentIds)
        .eq('status', 'active')
        .limit(5000),
      client.from('role_assignments')
        .select('user_id,department_id,role,status')
        .in('department_id', departmentIds)
        .eq('status', 'active')
        .limit(5000),
      hodUserIds.length
        ? client.from('profiles').select('user_id,full_name').in('user_id', hodUserIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    for (const result of [studentsResult, profilesResult, assignmentsResult, hodProfilesResult]) {
      if (result.error) throw result.error;
    }

    const studentCounts = new Map<string, number>();
    for (const student of studentsResult.data ?? []) {
      if (student.department_id) studentCounts.set(student.department_id, (studentCounts.get(student.department_id) ?? 0) + 1);
    }

    const staffCounts = new Map<string, number>();
    for (const profile of profilesResult.data ?? []) {
      if (profile.department_id) staffCounts.set(profile.department_id, (staffCounts.get(profile.department_id) ?? 0) + 1);
    }

    const facultyCounts = new Map<string, number>();
    const hodNamesByDepartment = new Map<string, string>();
    const profileNames = new Map([...(profilesResult.data ?? []), ...(hodProfilesResult.data ?? [])].map((profile) => [profile.user_id, profile.full_name]));
    for (const assignment of assignmentsResult.data ?? []) {
      if (!assignment.department_id) continue;
      if (assignment.role === 'faculty') {
        facultyCounts.set(assignment.department_id, (facultyCounts.get(assignment.department_id) ?? 0) + 1);
      }
      if (assignment.role === 'hod' && assignment.user_id) {
        const name = profileNames.get(assignment.user_id);
        if (name) hodNamesByDepartment.set(assignment.department_id, name);
      }
    }

    const enriched = rows.map((department) => ({
      ...department,
      hod: (department.hod_user_id && profileNames.get(department.hod_user_id)) || hodNamesByDepartment.get(department.id) || null,
      studentCount: studentCounts.get(department.id) ?? 0,
      facultyCount: facultyCounts.get(department.id) ?? 0,
      staffCount: staffCounts.get(department.id) ?? 0,
    }));

    return { data: enriched, count: enriched.length };
  }
}
