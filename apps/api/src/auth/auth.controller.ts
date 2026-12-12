import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from './supabase-auth.guard';
import { SupabaseAuthGuard } from './supabase-auth.guard';
import { SupabaseRequestClient } from '../database/supabase-request-client.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly db: SupabaseRequestClient) {}

  @Get('me')
  @UseGuards(SupabaseAuthGuard)
  async getMe(@Req() request: AuthenticatedRequest) {
    const client = this.db.forRequest(request);
    const user = request.authUser!;

    // Keep identity resolution independent of optional department metadata.
    // An embedded PostgREST relationship can fail the entire sign-in request
    // when the API schema cache does not resolve the relation.
    const { data: profile, error: profileError } = await client
      .from('profiles')
      .select('user_id,institution_id,full_name,title,phone,department_id,status,created_at,updated_at')
      .eq('user_id', user.id)
      .maybeSingle();
    if (profileError) throw profileError;

    // Department labels are display-only. Never let an unavailable label query
    // prevent an otherwise valid staff member from signing in.
    let department: { name?: string; code?: string } | null = null;
    if (profile?.department_id) {
      const { data } = await client
        .from('departments')
        .select('name,code')
        .eq('id', profile.department_id)
        .maybeSingle();
      department = data;
    }

    const { data: roles, error: roleError } = await client
      .from('role_assignments')
      .select('id,role,department_id,responsibility_id,status,created_at')
      .eq('user_id', user.id)
      .eq('status', 'active');
    if (roleError) throw roleError;

    return {
      identity: { id: user.id, email: user.email ?? null },
      profile: profile ? {
        ...profile,
        department_name: department?.name ?? null,
        department_code: department?.code ?? null,
      } : null,
      roles: roles ?? [],
      primaryRole: roles?.[0]?.role ?? null,
      accessStatus: profile?.status ?? 'profile_missing',
    };
  }
}
