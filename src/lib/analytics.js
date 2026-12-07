// 이용 상황 분석 (Google アナリティクス) — 2026-12 1.0.5
//   방식: 앱 → 우리 서버(Edge Function `track`) → Google Analytics(Measurement Protocol)
//     처음엔 Firebase 네이티브 부품을 넣었으나 iOS 빌드가 막혀(SPM 전용 + dynamic 링크 + Xcode fmt 오류) 이 방식으로 바꿨다.
//     장점: 네이티브 변경 없음(OTA 가능), Google 비밀 열쇠는 서버에만.
//   보내는 것: 화면 이름, 기능 사용 이벤트(이름 + 숫자·짧은 구분값), 설치마다 무작위로 만든 번호(client_id)
//   보내지 않는 것: 이름·메일·학번·계정 ID·글/댓글·시간표·課題 내용 (sanitizeParams 가 긴 글자·메일 모양 값을 버린다)
//   マイページ › アプリ 「利用状況の分析」 스위치로 끌 수 있다 (기기에 저장, 기본 켜짐)
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { supabase } from './supabase';

export const ANALYTICS_ENABLED_KEY = 'analytics_enabled';
const CLIENT_ID_KEY = 'analytics_client_id';
const FLUSH_MS = 15000;
const MAX_BATCH = 20;
const SESSION_GAP_MS = 30 * 60 * 1000; // 30분 쉬었다 오면 새 세션 (GA 기본과 같게)

let enabled = true;
let clientId = null;
let sessionId = null;
let lastActive = 0;
let queue = [];
let timer = null;
let lastScreen = null;

// 메일 모양·긴 글·긴 숫자는 버린다 — 실수로 개인정보가 섞여 나가지 않게
export function sanitizeParams(params) {
  const out = {};
  Object.entries(params ?? {}).forEach(([k, v]) => {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(k)) return;
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v ? 1 : 0;
    else if (typeof v === 'string' && v.length <= 40 && !/@|\d{6,}/.test(v)) out[k] = v;
  });
  return out;
}

function makeId() {
  // 개인과 연결되지 않는 무작위 번호 (설치마다 새로)
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function touchSession() {
  const now = Date.now();
  if (!sessionId || now - lastActive > SESSION_GAP_MS) sessionId = Math.floor(now / 1000);
  lastActive = now;
}

async function flush() {
  clearTimeout(timer);
  timer = null;
  if (!enabled || !clientId || queue.length === 0) { queue = []; return; }
  const events = queue.splice(0, MAX_BATCH);
  try {
    await supabase.functions.invoke('track', { body: { client_id: clientId, events } });
  } catch {
    // 분석은 실패해도 앱 동작에 영향 없게 — 다시 보내지 않고 버린다
  }
  if (queue.length) timer = setTimeout(flush, FLUSH_MS);
}

function enqueue(name, params) {
  if (!enabled) return;
  touchSession();
  queue.push({ name, params: { ...sanitizeParams(params), session_id: sessionId } });
  if (queue.length >= MAX_BATCH) flush();
  else if (!timer) timer = setTimeout(flush, FLUSH_MS);
}

let appStateSub = null;
export async function initAnalytics() {
  try { enabled = (await AsyncStorage.getItem(ANALYTICS_ENABLED_KEY)) !== '0'; } catch { enabled = true; }
  try {
    clientId = await AsyncStorage.getItem(CLIENT_ID_KEY);
    if (!clientId) {
      clientId = makeId();
      await AsyncStorage.setItem(CLIENT_ID_KEY, clientId);
    }
  } catch {
    clientId = clientId || makeId();
  }
  // 앱을 내릴 때 남은 기록을 보낸다
  if (!appStateSub) {
    appStateSub = AppState.addEventListener('change', (s) => { if (s !== 'active') flush(); });
  }
}

export async function setAnalyticsEnabled(next) {
  enabled = !!next;
  if (!enabled) { queue = []; clearTimeout(timer); timer = null; }
  try { await AsyncStorage.setItem(ANALYTICS_ENABLED_KEY, enabled ? '1' : '0'); } catch {}
}

export async function isAnalyticsEnabled() {
  try { return (await AsyncStorage.getItem(ANALYTICS_ENABLED_KEY)) !== '0'; } catch { return true; }
}

export function logScreen(name) {
  if (!name || name === lastScreen) return;
  lastScreen = name;
  enqueue('screen_view', { screen_name: name });
}

export function logEvent(name, params) {
  if (!name || !/^[a-z][a-z0-9_]{0,39}$/.test(name)) return;
  enqueue(name, params);
}

// 테스트용
export function _peekQueue() { return queue; }
