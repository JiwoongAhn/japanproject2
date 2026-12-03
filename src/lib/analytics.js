// 이용 상황 분석 (Firebase / Google アナリティクス) — 2026-12 1.0.5
//   보내는 것: 화면 이름, 기능 사용 이벤트(이름 + 숫자·짧은 구분값)
//   보내지 않는 것: 이름·메일·학번·글/댓글·시간표·課題 내용 (sanitizeParams 가 긴 글자·메일 모양 값을 버린다)
//   광고 식별자 수집·광고 개인화 끔 (firebase.json). 사용자 ID 도 설정하지 않는다
//   マイページ › アプリ 「利用状況の分析」 스위치로 끌 수 있다 (기기에 저장, 기본 켜짐)
//   네이티브 모듈이 없는 환경(Jest·옛 개발 빌드)에서는 조용히 아무것도 안 한다
import AsyncStorage from '@react-native-async-storage/async-storage';

export const ANALYTICS_ENABLED_KEY = 'analytics_enabled';

let mod = null;
function fa() {
  if (mod !== null) return mod || null;
  try {
    // eslint-disable-next-line global-require
    const lib = require('@react-native-firebase/analytics');
    mod = (lib.getAnalytics ? lib : { getAnalytics: () => lib.default() });
  } catch {
    mod = false;
  }
  return mod || null;
}
function instance() {
  try { return fa()?.getAnalytics?.() ?? null; } catch { return null; }
}

let enabled = true;

// 메일 모양·긴 글은 버린다 — 실수로 개인정보가 섞여 나가지 않게
export function sanitizeParams(params) {
  const out = {};
  Object.entries(params ?? {}).forEach(([k, v]) => {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v ? 1 : 0;
    else if (typeof v === 'string' && v.length <= 40 && !/@|\d{6,}/.test(v)) out[k] = v;
  });
  return out;
}

export async function initAnalytics() {
  let saved = null;
  try { saved = await AsyncStorage.getItem(ANALYTICS_ENABLED_KEY); } catch {}
  enabled = saved !== '0';
  try { await instance()?.setAnalyticsCollectionEnabled(enabled); } catch {}
}

export async function setAnalyticsEnabled(next) {
  enabled = !!next;
  try { await AsyncStorage.setItem(ANALYTICS_ENABLED_KEY, enabled ? '1' : '0'); } catch {}
  try { await instance()?.setAnalyticsCollectionEnabled(enabled); } catch {}
}

export async function isAnalyticsEnabled() {
  try { return (await AsyncStorage.getItem(ANALYTICS_ENABLED_KEY)) !== '0'; } catch { return true; }
}

let lastScreen = null;
export function logScreen(name) {
  if (!enabled || !name || name === lastScreen) return;
  lastScreen = name;
  try { instance()?.logScreenView({ screen_name: name, screen_class: name }); } catch {}
}

export function logEvent(name, params) {
  if (!enabled || !name) return;
  try { instance()?.logEvent(name, sanitizeParams(params)); } catch {}
}
