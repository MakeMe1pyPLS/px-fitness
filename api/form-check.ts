// Form check from a short video (Vercel edge function). PX Plus subscribers only.
// The app sends up to 8 small still frames from the clip (never the video), in order.
// Same gate as the other AI features: signed in → active PX Plus + daily AI allowance.
// Nothing is stored. Env: ANTHROPIC_API_KEY, SUPABASE_URL, SUPABASE_ANON_KEY; optional PX_FORM_MODEL.
import { env, fail, getUser, json } from './_shared';

export const config = { runtime: 'edge' };

const SYSTEM = `You are a calisthenics and strength coach for PX Fitness reviewing a member's exercise form from still frames of one short clip, in time order. Judge only what the frames actually show. Look at the things that matter for that exercise: range of motion, body line (hips, lower back, ribs), joint stacking (wrists, elbows, shoulders, knees over toes), scapula position, head/neck, tempo clues, and symmetry. Name at most 3 fixes, most important first, each with a short coaching cue the person can think about mid-rep (e.g. "Squeeze glutes, ribs down"). Say what's already good, honestly. If something risks injury (e.g. lower back sagging under load, knees caving hard, shrugged shoulders hanging in a pull-up), set verdict to unsafe and explain in safety. If the frames don't show the exercise clearly (wrong angle, too dark, body cut off, not an exercise), set verdict to unclear and use filming to say how to re-shoot. Never comment on the person's body shape, weight or looks. Plain words, no jargon without explaining it. Always call record_form.`;

const TOOL = {
  name: 'record_form',
  description: 'Record form feedback for the clip.',
  input_schema: {
    type: 'object',
    properties: {
      verdict: { type: 'string', enum: ['solid', 'needs_work', 'unsafe', 'unclear'] },
      summary: { type: 'string', maxLength: 220, description: 'One or two sentences overall.' },
      good: { type: 'array', maxItems: 3, items: { type: 'string', maxLength: 120 } },
      fixes: { type: 'array', maxItems: 3, items: { type: 'object', properties: { issue: { type: 'string', maxLength: 120 }, cue: { type: 'string', maxLength: 120 } }, required: ['issue', 'cue'] } },
      cue: { type: 'string', maxLength: 100, description: 'The single cue to focus on next set.' },
      safety: { type: 'string', maxLength: 200, description: 'Injury-risk note, or empty.' },
      filming: { type: 'string', maxLength: 160, description: 'How to film it better next time, or empty.' },
    },
    required: ['verdict', 'summary', 'good', 'fixes', 'cue'],
  },
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return fail('Method not allowed', 405);
  const key = env('ANTHROPIC_API_KEY');
  if (!key) return fail('Form check isn’t switched on yet.', 503, 'not_configured');
  const user = await getUser(req);
  if (!user) return fail('Sign in to check your form.', 401, 'signed_out');

  let body: { frames?: unknown; exercise?: string; note?: string };
  try { body = await req.json(); } catch { return fail('Bad JSON', 400); }
  const frames = (Array.isArray(body.frames) ? body.frames : []).map(String).slice(0, 8);
  if (frames.length < 2) return fail('Send a video with the whole rep in it.', 400, 'no_frames');
  if (frames.some((f) => !/^[A-Za-z0-9+/=]+$/.test(f.slice(0, 200)) || f.length > 600_000)) return fail('That video couldn’t be read. Try again.', 400, 'bad_frames');
  const exercise = String(body.exercise ?? 'Other').slice(0, 40);
  const note = String(body.note ?? '').slice(0, 200);

  const credit = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/use_ai_credit`, {
    method: 'POST',
    headers: { apikey: env('SUPABASE_ANON_KEY'), authorization: `Bearer ${user.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ daily_limit: Number(env('PX_AI_DAILY_LIMIT') || 30) }),
  }).then((r) => r.json()).catch(() => null);
  if (!credit) return fail('Couldn’t check your plan. Try again.', 502, 'plan_check_failed');
  if (!credit.allowed) {
    if (credit.reason === 'daily_limit') return fail('That’s today’s AI limit. Try again tomorrow.', 429, 'daily_limit');
    return fail('Form check is part of PX Plus.', 402, 'not_subscribed');
  }

  const content: unknown[] = frames.map((f) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f } }));
  content.push({ type: 'text', text: `Exercise: ${exercise}. These are ${frames.length} frames from one clip, in order.${note ? ` The member says: "${note}"` : ''}` });
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: env('PX_FORM_MODEL') || 'claude-sonnet-5-5',
      max_tokens: 900,
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      tools: [TOOL],
      tool_choice: { type: 'tool', name: 'record_form' },
      messages: [{ role: 'user', content }],
    }),
  });
  if (!res.ok) return fail('Form check is busy. Try again in a moment.', 502, 'ai_error');
  const data = await res.json();
  const tool = (data.content ?? []).find((b: { type: string; name?: string }) => b.type === 'tool_use' && b.name === 'record_form');
  if (!tool) return fail('Couldn’t read that clip. Try filming from the side.', 502, 'ai_error');
  return json(tool.input);
}
