// 로그인한 사람의 기본 정보 (マイページ 하위 화면들이 함께 쓴다)
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { getUniversityInfo, findUniversityByEmail, getUniversityLinks } from '../utils/university';
import { supportsManaba } from '../constants/manaba';

// Apple 심사용 데모 계정은 학적번호가 APPREVIEW 로 보이므로 화면 표시만 바꾼다 (자격증명과 무관)
const DEMO_EMAIL = 'appreview@kokushikan.ac.jp';

export function displayEmailOf(email) {
  return email === DEMO_EMAIL ? 's2433015@kokushikan.ac.jp' : email;
}

export function useMyAccount() {
  const [userId, setUserId] = useState(null);
  const [userEmail, setUserEmail] = useState('');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getUser().then(({ data }) => {
      if (!mounted) return;
      setUserId(data?.user?.id ?? null);
      setUserEmail(data?.user?.email ?? '');
      setReady(true);
    }).catch(() => mounted && setReady(true));
    return () => { mounted = false; };
  }, []);

  // ⚠️ getUniversityInfo 는 모르는 도메인을 国士舘으로 폴백하므로 manaba 여부·링크는 findUniversityByEmail 로 본다
  const links = getUniversityLinks(findUniversityByEmail(userEmail)?.id) ?? {};
  const displayEmail = displayEmailOf(userEmail);
  const studentId = displayEmail.split('@')[0]?.toUpperCase() ?? '';
  return {
    ready,
    userId,
    userEmail,
    displayEmail,
    studentId,
    universityName: userEmail ? getUniversityInfo(userEmail).name : '',
    links,
    usesManaba: supportsManaba(links.manabaUrl),
  };
}
