import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSchedulingService } from '../../supabase/functions/scheduled-calls/service.ts';

const env = { SUPABASE_URL: 'https://test.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_ANON_KEY: 'anon', OPENAI_API_KEY: 'speech', TWILIO_ACCOUNT_SID: 'AC' + 'a'.repeat(32), TWILIO_AUTH_TOKEN: 'provider', TWILIO_FROM_NUMBER: '+12025550123', SCHEDULER_SECRET: 'cron', SCHEDULED_CALLS_ENABLED: 'true' };
const jobId = '11111111-1111-4111-8111-111111111111';
const scheduleId = '22222222-2222-4222-8222-222222222222';

for (const cancellation of ['during-speech', 'during-upload', 'before-save']) {
  test(`audio preparation does not leave a file after account cancellation ${cancellation}`, async () => {
    let active = true;
    const uploaded = []; const removed = [];
    const job = { id: jobId, schedule_id: scheduleId, status: 'preparing', script_chunks: ['A short test narration.'], audio_paths: [], failures: 0 };
    const service = createSchedulingService(env, async (url, init) => {
      if (url.endsWith('/rpc/lesson_enqueue')) return Response.json(null);
      if (url.endsWith('/rpc/lesson_claim_preparation')) return Response.json([job]);
      if (url.includes('/lesson_schedules?')) return Response.json([{ id: scheduleId, active, voice: 'marin' }]);
      if (url.includes('/lesson_jobs?') && init.method === 'GET') return Response.json([{ ...job, status: active ? 'preparing' : 'cancelled' }]);
      if (url === 'https://api.openai.com/v1/audio/speech') {
        if (cancellation === 'during-speech') active = false;
        return new Response(new Uint8Array(200), { headers: { 'Content-Type': 'audio/mpeg' } });
      }
      if (url.includes('/storage/v1/object/') && init.method === 'POST') {
        uploaded.push(url);
        if (cancellation === 'during-upload') active = false;
        return Response.json({});
      }
      if (url.includes('/storage/v1/object/') && init.method === 'DELETE') { removed.push(...JSON.parse(init.body).prefixes); return Response.json([]); }
      if (url.includes('/lesson_jobs?') && init.method === 'PATCH') {
        if (cancellation === 'before-save') return Response.json([]);
        throw Error('A cancelled job must not be saved');
      }
      if (url.includes('/lesson_runtime?')) return Response.json([]);
      throw Error(`Unexpected ${init.method} ${url}`);
    });
    const response = await service(new Request(`${env.SUPABASE_URL}/functions/v1/scheduled-calls/prepare`, { method: 'POST', headers: { 'x-scheduler-secret': 'cron' } }));
    assert.equal(response.status, 200);
    if (cancellation === 'during-speech') { assert.equal(uploaded.length, 0); assert.deepEqual(removed, []); }
    else { assert.equal(uploaded.length, 1); assert.deepEqual(removed, [`${jobId}/0.mp3`]); }
  });
}

test('a failed parallel chunk cannot release its lease while another upload is unfinished', async () => {
  let finishUpload;
  let startedUpload;
  const uploadStarted = new Promise(resolve => { startedUpload = resolve; });
  const uploadFinished = new Promise(resolve => { finishUpload = resolve; });
  const events = [];
  const job = { id: jobId, schedule_id: scheduleId, status: 'preparing', script_chunks: ['fail', 'complete'], audio_paths: [], failures: 0 };
  const service = createSchedulingService(env, async (url, init) => {
    if (url.endsWith('/rpc/lesson_enqueue')) return Response.json(null);
    if (url.endsWith('/rpc/lesson_claim_preparation')) return Response.json([job]);
    if (url.includes('/lesson_schedules?')) return Response.json([{ id: scheduleId, active: true, voice: 'marin' }]);
    if (url.includes('/lesson_jobs?') && init.method === 'GET') return Response.json([job]);
    if (url === 'https://api.openai.com/v1/audio/speech') {
      if (JSON.parse(init.body).input === 'fail') { await uploadStarted; return Response.json({}, { status: 503 }); }
      return new Response(new Uint8Array(200), { headers: { 'Content-Type': 'audio/mpeg' } });
    }
    if (url.includes('/storage/v1/object/') && init.method === 'POST') { startedUpload(); await uploadFinished; events.push('uploaded'); return Response.json({}); }
    if (url.includes('/storage/v1/object/') && init.method === 'DELETE') { events.push('removed'); assert.deepEqual(JSON.parse(init.body).prefixes, [`${jobId}/1.mp3`]); return Response.json([]); }
    if (url.includes('/lesson_jobs?') && init.method === 'PATCH') { events.push('lease-released'); return Response.json([job]); }
    if (url.includes('/lesson_runtime?')) return Response.json([]);
    throw Error(`Unexpected ${url}`);
  });
  const running = service(new Request(`${env.SUPABASE_URL}/functions/v1/scheduled-calls/prepare`, { method: 'POST', headers: { 'x-scheduler-secret': 'cron' } }));
  await uploadStarted;
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, []);
  finishUpload();
  assert.equal((await running).status, 200);
  assert.deepEqual(events, ['uploaded', 'removed', 'lease-released']);
});
