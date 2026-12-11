import { Controller, ForbiddenException, Get, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/supabase-auth.guard';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import { SupabaseRequestClient } from '../database/supabase-request-client.service';

@Controller('faculty')
@UseGuards(SupabaseAuthGuard)
export class FacultyController {
  constructor(private readonly db: SupabaseRequestClient) {}

  @Get()
  async list(@Req() request: AuthenticatedRequest) {
    const client = this.db.forRequest(request);
    const userId = request.authUser!.id;
    const { data: actor, error: actorError } = await client.from('profiles')
      .select('institution_id,status').eq('user_id', userId).maybeSingle();
    if (actorError) throw actorError;
    if (!actor || actor.status !== 'active') throw new ForbiddenException('Active institutional access is required');

    const { data: assignments, error: assignmentsError } = await client.from('role_assignments')
      .select('user_id,department_id,role').eq('institution_id', actor.institution_id)
      .in('role', ['faculty', 'hod']).eq('status', 'active');
    if (assignmentsError) throw assignmentsError;
    let facultyAssignments = assignments ?? [];
    const { data: hodAssignments, error: hodError } = await client.from('role_assignments')
      .select('department_id').eq('user_id', userId).eq('role', 'hod').eq('status', 'active').limit(1);
    if (hodError) throw hodError;
    if (hodAssignments?.length && !hodAssignments[0].department_id) throw new ForbiddenException('An active HOD department assignment is required');
    const hodDepartmentId = hodAssignments?.[0]?.department_id ?? null;
    if (hodDepartmentId) facultyAssignments = facultyAssignments.filter((row) => row.department_id === hodDepartmentId);
    const facultyIds = [...new Set(facultyAssignments.map((row) => row.user_id))];
    if (!facultyIds.length) return { data: [], count: 0 };

    const { data: profiles, error: profilesError } = await client.from('profiles')
      .select('user_id,institution_id,email,full_name,title,phone,department_id,status')
      .eq('institution_id', actor.institution_id).eq('status', 'active')
      .in('user_id', facultyIds).order('full_name', { ascending: true }).limit(500);
    if (profilesError) throw profilesError;

    const profileRows = profiles ?? [];
    const departmentIds = [...new Set(profileRows
      .map((profile) => profile.department_id || facultyAssignments.find((row) => row.user_id === profile.user_id)?.department_id)
      .filter(Boolean))];
    const departmentById = new Map<string, { name: string; code: string }>();
    if (departmentIds.length) {
      const { data: departments, error: departmentsError } = await client.from('departments')
        .select('id,name,code').eq('institution_id', actor.institution_id).in('id', departmentIds);
      if (departmentsError) throw departmentsError;
      for (const department of departments ?? []) {
        departmentById.set(department.id, { name: department.name, code: department.code });
      }
    }

    const rows = profileRows.map((profile) => {
      const assignment = facultyAssignments.find((row) => row.user_id === profile.user_id);
      const departmentId = assignment?.department_id || profile.department_id || null;
      const department = departmentId ? departmentById.get(departmentId) ?? null : null;
      return {
        id: profile.user_id,
        email: profile.email ?? '',
        name: profile.full_name,
        title: profile.title,
        designation: profile.title || 'Faculty',
        phone: profile.phone,
        department_id: departmentId,
        department,
        dept: department?.name || '',
        role: facultyAssignments.some((row) => row.user_id === profile.user_id && row.role === 'hod') ? 'HOD' : 'Faculty',
        roleAssignmentDepartmentId: assignment?.department_id ?? null,
      };
    });
    rows.sort((a, b) => (a.department?.name || '').localeCompare(b.department?.name || '', 'en', { sensitivity: 'base' }) || (a.name || '').localeCompare(b.name || '', 'en', { sensitivity: 'base' }));
    return { data: rows, count: rows.length };
  }
}
