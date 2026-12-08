// 이용 상황 분석 중계 — 앱이 모은 화면 이름·이벤트를 Google Analytics(Measurement Protocol)로 넘긴다
//   Google 비밀 열쇠(GA_API_SECRET)는 이 서버에만 둔다 (앱에 넣으면 누구나 가짜 기록을 보낼 수 있다)
//   개인정보 방지: 이벤트 이름·값을 여기서 한 번 더 거른다 (앱 lib/analytics.js 와 같은 규칙)
//   계정 ID·IP 는 Google 에 넘기지 않는다 (client_id 는 설치마다 앱이 만든 무작위 번호)
//   필요한 Secret: GA_MEASUREMENT_ID (G-…), GA_API_SECRET — 없으면 조용히 아무것도 안 한다
// 붙여 넣을 때 앞뒤에 따라 들어간 공백·줄바꿈은 잘라 낸다 (2026-12-08: 공백 하나 때문에 Google 이 기록을 조용히 버렸다)
const MID = (Deno.env.get('GA_MEASUREMENT_ID') ?? '').trim();
const SECRET = (Deno.env.get('GA_API_SECRET') ?? '').trim();
const NAME = /^[a-z][a-z0-9_]{0,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function clean(params: Record<string, unknown>) {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(params ?? {})) {
    if (!NAME.test(k)) continue;
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'string' && v.length <= 40 && !/@|\d{6,}/.test(v)) out[k] = v;
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return new Response('method', { status: 405, headers: cors });
  try {
    const raw = await req.text();
    if (raw.length > 20000) return new Response('too large', { status: 413, headers: cors });
    const { client_id, events } = JSON.parse(raw);
    if (typeof client_id !== 'string' || !UUID.test(client_id) || !Array.isArray(events)) {
      return new Response('bad', { status: 400, headers: cors });
    }
    if (!MID || !SECRET) return new Response(null, { status: 204, headers: cors });

    const list = events.slice(0, 25).filter((e) => e && NAME.test(e.name)).map((e) => {
      const p = clean(e.params);
      // 웹 데이터 스트림이라 화면은 page_view 로 보낸다 → GA 「ページとスクリーン」 보고서에 화면 이름이 나온다
      if (e.name === 'screen_view' && typeof p.screen_name === 'string') {
        return {
          name: 'page_view',
          params: { ...p, page_title: p.screen_name, page_location: `https://app.unipas.app/${p.screen_name}`, engagement_time_msec: 100 },
        };
      }
      return { name: e.name, params: { ...p, engagement_time_msec: 100 } };
    });
    if (list.length === 0) return new Response(null, { status: 204, headers: cors });

    const res = await fetch(
      `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(MID)}&api_secret=${encodeURIComponent(SECRET)}`,
      { method: 'POST', body: JSON.stringify({ client_id, non_personalized_ads: true, events: list }) },
    );
    return new Response(null, { status: res.ok ? 204 : 502, headers: cors });
  } catch {
    return new Response('error', { status: 400, headers: cors });
  }
});
