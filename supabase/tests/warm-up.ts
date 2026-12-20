import { execFileSync } from 'node:child_process';
import { newPlayer } from './local.ts';

/**
 * A new Realtime server confirms subscriptions before it forwards messages from
 * the database; what is sent in between is lost. The app copes by checking the
 * game every ten seconds, but tests of delivery must start after this moment.
 */
export default async function warmUp(): Promise<void> {
  const { id, client } = await newPlayer();
  await client.realtime.setAuth();
  const heard: true[] = [];
  const channel = client.channel(`user:${id}`, { config: { private: true } })
    .on('broadcast', { event: 'warm-up' }, () => { heard.push(true); });
  await new Promise<void>((resolve) => { channel.subscribe((s) => { if (s === 'SUBSCRIBED') resolve(); }); });
  let sent = 0;
  const end = Date.now() + 60_000;
  while (heard.length === 0) {
    if (Date.now() > end) throw new Error('Realtime forwards no messages from the database');
    execFileSync('docker', ['exec', 'supabase_db_chess-ish', 'psql', '-q', '-U', 'postgres', '-o', '/dev/null', '-c',
      `select realtime.send('{}'::jsonb, 'warm-up', 'user:${id}', true)`]);
    sent++;
    await new Promise((resolve) => { setTimeout(resolve, 500); });
  }
  await client.removeAllChannels();
  console.log(`Realtime is ready. Messages needed: ${sent}`);
}
