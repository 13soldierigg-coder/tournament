// Integration test. No URL/key from the application environment is used.
import { execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const cli = process.platform === 'win32' ? 'supabase.cmd' : 'supabase';
const output = execFileSync(cli, ['status', '--workdir', '.next-dev/vt-integration', '-o', 'env'], {
  encoding: 'utf8',
  shell: process.platform === 'win32',
});
const env = Object.fromEntries(
  [...output.matchAll(/^(\w+)="([^"]+)"/gm)].map(([, k, v]) => [k, v])
);
assert.equal(env.API_URL, 'http://127.0.0.1:54321');
const connect = (key = env.ANON_KEY) =>
  createClient(env.API_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
const root = connect(env.SERVICE_ROLE_KEY);
const run = randomUUID();
async function ok(request) {
  const { error, data } = await request;
  if (error) throw Error(JSON.stringify(error));
  return data;
}
async function account(i) {
  const email = 'test-' + run + '-' + i + '@example.com',
    password = randomUUID();
  const { user } = await ok(root.auth.admin.createUser({ email, password, email_confirm: true }));
  const db = connect();
  await ok(db.auth.signInWithPassword({ email, password }));
  return { db, id: user.id, email };
}
const owner = await account('org'),
  outside = await account('other');
const org = await ok(
  root.from('organizers').insert({ user_id: owner.id, name: 'Test' }).select().single()
);
const tour = await ok(
  owner.db
    .from('tournaments')
    .insert({
      slug: run,
      organizer_id: org.id,
      name: 'Test Cup',
      start_date: '2027-01-09',
      end_date: '2027-01-10',
      status: 'registration_open',
      rules_config: {
        courts_count: 2,
        bank_account: { accountHolder: 'Test', accountNumber: '123456', bankId: 'TEST' },
      },
    })
    .select()
    .single()
);
const [event, free] = await ok(
  owner.db
    .from('tournament_events')
    .insert(
      [
        ['md', 500000],
        ['ws', 0],
      ].map(([event_type, registration_fee]) => ({
        event_type,
        registration_fee,
        tournament_id: tour.id,
        name: event_type,
        format: event_type === 'ws' ? 'group_knockout' : 'knockout',
        max_entries: 4,
        stage_configs: {
          group_scoring: { pointsPerGame: 3, gamesPerMatch: 1, isSuddenDeath: true },
          knockout_scoring: { pointsPerGame: 3, gamesPerMatch: 1, isSuddenDeath: true },
        },
      }))
    )
    .select()
);
const review = (id, p_paid = true, p_note = null, db = owner.db) =>
  db.rpc('review_vt_registration', { p_registration: id, p_paid, p_note });
const players = [];
for (let i = 0; i < 4; i++) {
  const player = await account(i);
  players.push(player);
  if (i !== 3)
    await ok(
      root
        .from('athletes')
        .upsert(
          { full_name: 'Player ' + i, user_id: player.id, club: 'Test ' + i },
          { onConflict: 'user_id' }
        )
    );
  const checkout = (ev, fee = ev.registration_fee) =>
    player.db.rpc('athlete_checkout', {
      p_event: ev.id,
      p_name: 'Player ' + i,
      p_phone: '0900000000',
      p_partner: 'Partner ' + i,
      p_fee: fee,
      p_club: 'Test ' + i,
    });
  if (i < 2) {
    const f = await ok(checkout(free));
    assert.equal(f.state, 'submitted');
    assert.equal((await ok(review(f.id))).payment_status, 'waived');
    assert.equal((await ok(checkout(free))).state, 'approved');
  }
  assert.ok((await checkout(event, 0)).error);
  const reg = await ok(checkout(event));
  assert.equal(reg.state, 'pending');
  assert.ok((await review(reg.id)).error);
  assert.ok(
    (
      await owner.db
        .from('tournament_registrations')
        .update({ status: 'approved' })
        .eq('id', reg.id)
    ).error
  );
  assert.ok((await review(reg.id, true, null, outside.db)).error);
  const submit = async () => {
    const path = [player.id, reg.id, randomUUID() + '.png'].join('/');
    await ok(
      player.db.storage
        .from('vt-receipts')
        .upload(
          path,
          Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aancAAAAASUVORK5CYII=',
            'base64'
          ),
          { contentType: 'image/png' }
        )
    );
    await ok(player.db.rpc('submit_vt_receipt', { p_registration: reg.id, p_path: path }));
    assert.ok((await outside.db.storage.from('vt-receipts').createSignedUrl(path, 60)).error);
    const { signedUrl } = await ok(owner.db.storage.from('vt-receipts').createSignedUrl(path, 60));
    assert.equal((await fetch(signedUrl)).status, 200);
  };
  await submit();
  if (!i) {
    assert.ok((await review(reg.id, false)).error);
    await ok(review(reg.id, false, 'Ảnh mờ'));
    const denied = await ok(checkout(event));
    assert.equal(denied.reason, 'Ảnh mờ');
    assert.equal(denied.id, reg.id);
    await submit();
  }
  const [a, b] = await Promise.all([ok(review(reg.id)), ok(review(reg.id))]);
  assert.equal(a.entry_id, b.entry_id);
  assert.equal((await ok(checkout(event))).state, 'paid');
}
console.log('PASS checkout, free, storage, permissions, rejection, resubmit, concurrent approval');
const entries = await ok(
  owner.db
    .from('tournament_entries')
    .select('id,event_id,club,tournament_entry_members(athlete_id)')
    .eq('tournament_id', tour.id)
);
assert.equal(entries.length, 6);
assert.equal(entries.flatMap((x) => x.tournament_entry_members).length, 10);
const api = (ev, type, data, db = owner.db) =>
  db.rpc('vt_compete', { p_event: ev.id, p_action: type, p_data: data });
const list = (ev) =>
  ok(owner.db.from('tournament_matches').select('*').eq('event_id', ev.id).order('match_number'));
const ref = await account('referee');
await ok(api(event, 'referee', { court: 1, email: ref.email }));
const medals = [];
for (const ev of [event, free]) {
  const teams = entries.filter((t) => t.event_id === ev.id);
  const matches = teams
    .filter((_, i) => i % 2 === 0)
    .map((_, i) => ({
      number: i + 1,
      round: 1,
      position: i,
      a: teams[2 * i].id,
      b: teams[2 * i + 1].id,
      label: teams.length === 2 ? 'Chung kết' : 'Bán kết',
    }));
  if (teams.length === 4) matches.push({ number: 3, round: 2, position: 0, label: 'Chung kết' });
  const grouped = ev.id === free.id;
  const final = { ...matches[0], number: 2 };
  if (grouped) Object.assign(matches[0], { group: 'A', label: 'Bảng A · Vòng 1' });
  const plan = { entries: teams.map((t, i) => ({ ...t, seed: i + 1 })), matches };
  assert.ok((await api(ev, 'draw', plan, outside.db)).error);
  await ok(api(ev, 'draw', plan));
  assert.equal(
    (
      await ok(
        owner.db.from('tournament_entries').select('seed_number').eq('id', teams[0].id).single()
      )
    ).seed_number,
    1
  );
  assert.ok((await api(ev, 'draw', plan)).error);
  assert.ok((await api(ev, 'publish', { medals: [] })).error);
  if (grouped) {
    assert.match(
      (await api(ev, 'advance', { matches: [final] })).error.message,
      /GROUPS_INCOMPLETE/
    );
    matches.push(final);
  }
  for (let i = 0; i < matches.length; i++) {
    if (grouped && i === 1) {
      assert.ok((await api(ev, 'publish', { medals })).error);
      await ok(api(ev, 'advance', { matches: [final] }));
    }
    const m = (await list(ev))[i];
    assert.equal(m.status, 'ready');
    const data = {
      id: m.id,
      version: m.version,
      court: 1,
      time: '2027-01-09T08:00:00+07:00',
      minutes: 30,
    };
    await ok(api(ev, 'schedule', data));
    if (!i && matches.length === 3) {
      const next = (await list(ev))[1];
      assert.match((await api(ev, 'schedule', { ...data, id: next.id })).error.message, /CONFLICT/);
    }
    data.version++;
    assert.ok((await api(ev, 'start', data, outside.db)).error);
    await ok(api(ev, 'start', data, ref.db));
    assert.ok((await api(ev, 'point', { ...data, side: 'a' })).error);
    for (let p = 0; p < 3; p++)
      await ok(api(ev, 'point', { id: m.id, version: ++data.version, side: 'a' }, ref.db));
    const ended = (await list(ev))[i];
    assert.equal(ended.winner_id, m.entry1_id);
    if (i === matches.length - 1)
      medals.push({ id: m.entry1_id, place: 1 }, { id: m.entry2_id, place: 2 });
    else if (!grouped) medals.push({ id: m.entry2_id, place: 3 });
  }
}
await ok(api(event, 'publish', { medals }));
const guest = connect();
const clubs = await ok(guest.rpc('calculate_club_rankings', { p_tournament_id: tour.id }));
for (const club of new Set(entries.map((e) => e.club))) {
  const row = clubs.find((c) => c.club_name === club);
  const awarded = medals.filter((m) => entries.some((t) => t.id === m.id && t.club === club));
  assert.ok(row);
  for (const [idx, field] of ['gold_medals', 'silver_medals', 'bronze_medals'].entries())
    assert.equal(row[field], awarded.filter((m) => m.place === idx + 1).length);
  assert.equal(
    row.total_points,
    row.gold_medals * 10 + row.silver_medals * 6 + row.bronze_medals * 3
  );
}
assert.ok((await ok(guest.rpc('vt_athlete_rankings', {}))).length >= 8);
console.log('PASS referee, athlete & club standings');
assert.equal(
  (
    await ok(
      guest.from('tournament_entries').select('medal').eq('tournament_id', tour.id).eq('medal', 1)
    )
  ).length,
  2
);
assert.equal(
  (
    await ok(
      guest
        .from('tournament_matches')
        .select('id')
        .eq('tournament_id', tour.id)
        .eq('status', 'completed')
    )
  ).length,
  5
);
assert.equal(
  (await ok(guest.from('tournaments').select('status').eq('id', tour.id).single())).status,
  'completed'
);
console.log(
  'PASS seeded roster, draw, group to knockout, scheduling conflicts, live scores, advancement, publication'
);
