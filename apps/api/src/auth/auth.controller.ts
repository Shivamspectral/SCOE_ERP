import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient } from '@supabase/supabase-js';
import type { AuthenticatedRequest } from './supabase-auth.guard';
import { SupabaseAuthGuard } from './supabase-auth.guard';
import { SupabaseRequestClient } from '../database/supabase-request-client.service';

const PASSWORD_RESET_CONFIRMATION = 'RESET_ALL_87_PASSWORDS_TO_SCOE123';
const EXPECTED_ACCOUNT_COUNT = 87;
const SHARED_INITIAL_PASSWORD = 'scoe123';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly db: SupabaseRequestClient,
    private readonly config: ConfigService,
  ) {}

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

  /**
   * One-time institutional password reset. The service-role client is created
   * only on the server. The caller must be an active Principal/Administrator,
   * and the explicit confirmation prevents accidental execution.
   */
  @Post('admin/reset-institution-passwords')
  @UseGuards(SupabaseAuthGuard)
  async resetInstitutionPasswords(
    @Req() request: AuthenticatedRequest,
    @Body() body: { confirmation?: string },
  ) {
    if (body?.confirmation !== PASSWORD_RESET_CONFIRMATION) {
      throw new BadRequestException('The required reset confirmation was not supplied');
    }

    const callerClient = this.db.forRequest(request);
    const callerId = request.authUser!.id;
    const { data: callerProfile, error: callerProfileError } = await callerClient
      .from('profiles')
      .select('institution_id')
      .eq('user_id', callerId)
      .maybeSingle();
    if (callerProfileError) throw callerProfileError;
    if (!callerProfile?.institution_id) {
      throw new ForbiddenException('An institutional staff profile is required');
    }

    const { data: callerRoles, error: callerRolesError } = await callerClient
      .from('role_assignments')
      .select('role')
      .eq('user_id', callerId)
      .eq('institution_id', callerProfile.institution_id)
      .eq('status', 'active');
    if (callerRolesError) throw callerRolesError;
    const allowed = (callerRoles ?? []).some((row) =>
      ['principal', 'administrator'].includes(String(row.role).toLowerCase()),
    );
    if (!allowed) throw new UnauthorizedException('Principal or Administrator access is required');

    const url = this.config.get<string>('SUPABASE_URL');
    const serviceRoleKey = this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !serviceRoleKey) {
      throw new ServiceUnavailableException('Server-side Supabase Admin credentials are not configured');
    }

    const admin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    const { data: profiles, error: profilesError } = await admin
      .from('profiles')
      .select('user_id')
      .eq('institution_id', callerProfile.institution_id);
    if (profilesError) throw new ServiceUnavailableException('Could not load institutional accounts');

    const userIds = [...new Set((profiles ?? []).map((profile) => profile.user_id).filter(Boolean))];
    if (userIds.length !== EXPECTED_ACCOUNT_COUNT) {
      throw new BadRequestException(
        `Safety check stopped: expected ${EXPECTED_ACCOUNT_COUNT} institutional profiles, found ${userIds.length}. No passwords were changed.`,
      );
    }

    const failures: string[] = [];
    let updated = 0;
    for (const userId of userIds) {
      const { error } = await admin.auth.admin.updateUserById(userId, {
        password: SHARED_INITIAL_PASSWORD,
      });
      if (error) failures.push(userId);
      else updated += 1;
    }

    return {
      expected: EXPECTED_ACCOUNT_COUNT,
      updated,
      failed: failures.length,
      failedUserIds: failures,
      complete: failures.length === 0 && updated === EXPECTED_ACCOUNT_COUNT,
    };
  }
}
