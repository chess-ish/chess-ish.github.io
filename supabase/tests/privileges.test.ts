import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

/** The whole list of what browsers may do. Whoever adds something has to add it here. */
it('gives visitors nothing and players only what is listed', () => {
  const audit: unknown = JSON.parse(execFileSync(
    'docker', ['exec', '-i', 'supabase_db_chess-ish', 'psql', '-U', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1'],
    { input: readFileSync(new URL('privileges.sql', import.meta.url)), encoding: 'utf8' },
  ));
  expect(audit).toEqual({
    tablesWithoutRowSecurity: [],
    openToVisitors: [],
    definersWithoutSearchPath: [],
    privateOpen: false,
    playerFunctions: [
      'cancel_friend_request', 'cancel_invitation', 'claim_abandoned', 'decline_draw', 'find_match', 'game_heartbeat',
      'get_friends', 'get_game', 'get_history', 'get_lobby', 'get_profile', 'leave_queue', 'offer_draw', 'remove_friend',
      'report_offline', 'report_online', 'resign_game', 'respond_friend_request', 'respond_invitation', 'search_users',
      'send_friend_request', 'send_invitation',
    ],
    playerWrites: [
      'public.profiles.avatar update',
      'public.user_settings.settings insert', 'public.user_settings.settings update',
      'public.user_settings.tutorial insert', 'public.user_settings.tutorial update',
      'public.user_settings.updated_at update', 'public.user_settings.user_id insert',
    ],
  });
});
